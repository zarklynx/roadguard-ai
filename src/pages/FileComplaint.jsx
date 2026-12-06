import { useRef, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { collection, doc, getDocs, limit, query, serverTimestamp, where, writeBatch } from "firebase/firestore";
import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { db } from "../services/firebase";
import { useAuth } from "../context/AuthContext";
import { compressImage, getPosition } from "../services/image";
import { analyzePhoto, checkComplaint, hashPhoto } from "../services/aiDetection";
import { validateComplaintPhoto, aiConfigured } from "../services/aiValidation";
import { approvePhoto } from "../services/photoGate";
import { distanceMeters } from "../services/riskCalculator";
import { HAZARD_TYPES, STATUS, MAX_DISTANCE_M } from "../services/constants";

const pin = L.icon({ iconUrl: markerIcon, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41] });

const SEVERITY = ["Low", "Medium", "High"];
const FREQUENCY = ["Rarely", "Sometimes", "Daily"];
const TIMES = ["Morning", "Afternoon", "Evening", "Night"];

const MAX_PER_DAY = 5;                       // complaints per user per 24 hours
const MAX_PHOTO_AGE_MS = 24 * 60 * 60 * 1000; // a photo older than this was probably not taken just now

const card = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, marginTop: 12 };
const input = { width: "100%", padding: 8, borderRadius: 8, border: "1px solid #d1d5db", boxSizing: "border-box" };
const BADGE = {
  consistent: { color: "#16a34a", icon: "✓" },
  inconsistent: { color: "#dc2626", icon: "⚠" },
  unverified: { color: "#6b7280", icon: "•" },
  checking: { color: "#6b7280", icon: "…" },
};

function ClickToPlace({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function Select({ label, value, onChange, options }) {
  return (
    <div>
      <label style={{ fontSize: 13, color: "#374151" }}>{label}</label>
      <select style={input} value={value} onChange={onChange}>
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  );
}

export default function FileComplaint() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const startLat = parseFloat(params.get("lat"));
  const startLng = parseFloat(params.get("lng"));

  const [roadName, setRoadName] = useState("");
  const [pos, setPos] = useState(Number.isFinite(startLat) && Number.isFinite(startLng) ? [startLat, startLng] : null);
  const [form, setForm] = useState({ type: HAZARD_TYPES[0], severity: "Medium", frequency: "Sometimes", time: "Morning", description: "" });
  // { photo, hash, takenAt, old, counts?, remote?, checking, unavailable? }
  const [photo, setPhoto] = useState(null);
  const [status, setStatus] = useState("");
  const [done, setDone] = useState(null);
  const checkId = useRef(0); // ignore results of an older photo/type check
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const useMyLocation = async () => {
    const p = await getPosition();
    if (p) { setPos([p.lat, p.lng]); setStatus(""); }
    else setStatus("Could not get your location. Tap the map to place the pin instead.");
  };

  // Run the vision model first. If it is not configured or fails, fall back to the in-browser object detector.
  const runChecks = async (img, type) => {
    const remote = await validateComplaintPhoto(img, type);
    if (remote) return { remote };
    // The vision model is configured but did not answer: do not fall back to a weaker check
    if (aiConfigured()) return { unavailable: true };
    try {
      return { counts: await analyzePhoto(img) };
    } catch (err) {
      console.error(err);
      return { unavailable: true };
    }
  };

  const onPhoto = async (e) => {
    const file = e.target.files[0];
    setDone(null);
    if (!file) return setPhoto(null);
    try {
      const img = await compressImage(file);
      const hash = await hashPhoto(img);
      const old = file.lastModified ? Date.now() - file.lastModified > MAX_PHOTO_AGE_MS : false;
      const base = { photo: img, hash, old };
      const id = ++checkId.current;
      setPhoto({ ...base, checking: true, forType: form.type });
      const result = await runChecks(img, form.type);
      if (id === checkId.current) setPhoto({ ...base, ...result, forType: form.type });
    } catch {
      setStatus("Could not read that image.");
    }
  };

  // If the hazard type changes after the photo was checked, check the same photo again
  const onTypeChange = async (e) => {
    const type = e.target.value;
    setForm({ ...form, type });
    if (!photo) return;
    recheck(type);
  };

  // Run the AI check again on the current photo (type changed, or the first attempt failed)
  const recheck = async (type = form.type) => {
    if (!photo) return;
    const { photo: img, hash, old } = photo;
    const id = ++checkId.current;
    setPhoto({ photo: img, hash, old, checking: true, forType: type });
    const result = await runChecks(img, type);
    if (id === checkId.current) setPhoto({ photo: img, hash, old, ...result, forType: type });
  };

  const aiVerdict = () => {
    if (!photo) return null;
    if (photo.checking) return { status: "checking", note: "AI is checking your photo…" };
    if (photo.remote) return photo.remote;
    if (photo.unavailable) return { status: "unverified", unavailable: true, note: "AI check unavailable" };
    return { source: "coco", ...checkComplaint(form.type, photo.counts) };
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!user) return setStatus("Still connecting. Please try again in a moment.");
    if (!roadName.trim()) return setStatus("Please enter the road name.");
    if (!pos) return setStatus("Please set the location (use my location or tap the map).");
    const ai = aiVerdict();
    const gate = approvePhoto(ai, "complaint");
    if (!gate.ok) return setStatus(gate.reason);

    setStatus("Verifying your complaint...");
    try {
      // 1. Reject a photo that was already submitted
      const dup = await getDocs(query(collection(db, "reports"), where("photoHash", "==", photo.hash), limit(1)));
      if (!dup.empty) return setStatus("This photo has already been submitted. Please take a new photo of the problem.");

      // 2. Limit complaints per user per day
      const mine = await getDocs(query(collection(db, "reports"), where("uid", "==", user.uid)));
      const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
      const recent = mine.docs.filter((d) => (d.data().createdAt?.toMillis?.() ?? 0) > dayAgo).length;
      if (recent >= MAX_PER_DAY) return setStatus(`Daily limit reached (${MAX_PER_DAY} complaints). Please try again tomorrow.`);

      // 3. Is the reporter actually near the pin?
      const here = await getPosition();
      const distance = here ? Math.round(distanceMeters({ lat: pos[0], lng: pos[1] }, here)) : null;
      const locationVerified = distance !== null && distance <= MAX_DISTANCE_M;

      // 4. Anything that deserves a closer look by an inspector
      const needsReview = !locationVerified || ai.status === "inconsistent" || photo.old;

      // The photo lives in its own document so the public map never has to download images
      const reportRef = doc(collection(db, "reports"));
      const batch = writeBatch(db);
      batch.set(reportRef, {
        ...form,
        roadName: roadName.trim(),
        lat: pos[0],
        lng: pos[1],
        uid: user.uid,
        photoHash: photo.hash,
        photoOld: photo.old,
        reporterDistanceM: distance,
        locationVerified,
        aiStatus: ai.status,
        aiNote: ai.note,
        aiSource: ai.source || "none",
        aiAuthentic: ai.authentic || "unknown",
        needsReview,
        status: STATUS.PENDING,
        history: [{ status: STATUS.PENDING, at: new Date().toISOString(), by: "citizen", note: "Complaint filed" }],
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, "reportPhotos", reportRef.id), {
        uid: user.uid,
        before: photo.photo,
        beforeHash: photo.hash,
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      setDone({ locationVerified, distance, ai, needsReview, old: photo.old });
      setStatus("");
      setForm({ ...form, description: "" });
      setPhoto(null);
    } catch (err) {
      console.error(err);
      setStatus(
        err.code === "permission-denied"
          ? "Submit failed: Firestore rules blocked the save (publish firestore.rules and enable Anonymous sign-in)."
          : `Submit failed: ${err.code || err.message}`
      );
    }
  };

  const verdict = aiVerdict();
  const gate = approvePhoto(verdict, "complaint");

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: 0 }}>Report a Road Problem</h1>
      <p style={{ color: "#6b7280" }}>
        Take a photo of the problem and tell us where it is. Your photo is checked by AI to confirm it is real and matches the problem,
        then an inspector visits the road. You can follow progress under <Link to="/my-reports">My Reports</Link>.
        {!aiConfigured() && " (Advanced AI check is not configured; a basic check is used.)"}
      </p>

      <form onSubmit={submit}>
        <div style={card}>
          <label>Road name</label>
          <input style={input} value={roadName} onChange={(e) => setRoadName(e.target.value)} placeholder="e.g. Station Road" />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginTop: 12 }}>
            <Select label="What is the problem?" value={form.type} onChange={onTypeChange} options={HAZARD_TYPES} />
            <Select label="Severity" value={form.severity} onChange={set("severity")} options={SEVERITY} />
            <Select label="How often?" value={form.frequency} onChange={set("frequency")} options={FREQUENCY} />
            <Select label="Time of day" value={form.time} onChange={set("time")} options={TIMES} />
          </div>
          <label style={{ display: "block", marginTop: 12 }}>Description (optional)</label>
          <textarea style={{ ...input, minHeight: 70 }} value={form.description} onChange={set("description")} placeholder="Describe what you saw..." />

          <label style={{ display: "block", marginTop: 12 }}>Photo of the problem (required, take it on the spot)</label>
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} />
          {photo && <img src={photo.photo} alt="preview" style={{ display: "block", maxWidth: 220, marginTop: 8, borderRadius: 8 }} />}
          {photo?.old && (
            <div style={{ fontSize: 13, color: "#b45309", marginTop: 4 }}>⚠ This photo looks older than 24 hours; the complaint will be flagged for review.</div>
          )}
          {verdict && (
            <div style={{ fontSize: 13, color: BADGE[verdict.status].color, marginTop: 4 }}>
              {BADGE[verdict.status].icon} AI: {verdict.note}
              {gate.basic && " — the basic checker cannot confirm this problem type; an inspector will verify it on site."}
            </div>
          )}
          {photo && !gate.ok && !gate.pending && (
            <div style={{ fontSize: 13, color: "#dc2626", marginTop: 4 }}>
              {gate.reason}
              {gate.retry && (
                <button type="button" onClick={() => recheck()} style={{ marginLeft: 8, padding: "2px 10px", borderRadius: 8, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}>
                  Check again
                </button>
              )}
            </div>
          )}
        </div>

        <div style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <strong>Location: tap the map to drop a pin</strong>
            <button type="button" onClick={useMyLocation} style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}>
              Use my location
            </button>
          </div>
          <MapContainer key={pos ? pos.join() : "init"} center={pos || [12.9716, 77.5946]} zoom={pos ? 15 : 12} style={{ height: 300, borderRadius: 10 }}>
            <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <ClickToPlace onPick={(lat, lng) => setPos([lat, lng])} />
            {pos && <Marker position={pos} icon={pin} />}
          </MapContainer>
          {pos && <small style={{ color: "#6b7280" }}>Selected: {pos[0].toFixed(5)}, {pos[1].toFixed(5)}</small>}
        </div>

        <button
          type="submit"
          disabled={!gate.ok}
          style={{ marginTop: 16, padding: "12px 24px", background: gate.ok ? "#2563eb" : "#9ca3af", color: "#fff", border: 0, borderRadius: 10, fontSize: 16, cursor: gate.ok ? "pointer" : "not-allowed" }}
        >
          {gate.pending ? "Checking photo…" : "Submit complaint"}
        </button>
        {!gate.ok && !photo && <p style={{ color: "#6b7280", fontSize: 13, margin: "6px 0 0" }}>{gate.reason}</p>}
        {status && <p style={{ color: "#4b5563" }}>{status}</p>}
      </form>

      {done && (
        <div style={{ ...card, borderColor: done.needsReview ? "#f59e0b" : "#16a34a", borderWidth: 2 }}>
          <strong>Complaint submitted. An inspector will visit this road.</strong>
          <p style={{ margin: "6px 0", color: done.locationVerified ? "#16a34a" : "#b45309" }}>
            {done.distance === null
              ? "Your location could not be verified."
              : done.locationVerified
              ? `Location verified (${done.distance} m from the pin).`
              : `You were ${done.distance} m from the pin, so the complaint is marked for extra review.`}
          </p>
          <p style={{ margin: "6px 0", color: BADGE[done.ai.status].color }}>
            {BADGE[done.ai.status].icon} Photo check: {done.ai.note}
          </p>
          <p style={{ margin: "6px 0" }}>Track it under <Link to="/my-reports">My Reports</Link>.</p>
        </div>
      )}
    </div>
  );
}
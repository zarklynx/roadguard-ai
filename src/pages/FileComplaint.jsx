import { useState } from "react";
import { addDoc, collection, getDocs, limit, query, serverTimestamp, where } from "firebase/firestore";
import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { db } from "../services/firebase";
import { compressImage, getPosition } from "../services/image";
import { analyzePhoto, checkComplaint, hashPhoto } from "../services/aiDetection";
import { distanceMeters } from "../services/riskCalculator";

const pin = L.icon({ iconUrl: markerIcon, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41] });

const TYPES = ["Pothole", "Broken signal", "Dangerous turn", "Heavy traffic", "Poor lighting", "Near-miss"];
const SEVERITY = ["Low", "Medium", "High"];
const FREQUENCY = ["Rarely", "Sometimes", "Daily"];
const TIMES = ["Morning", "Afternoon", "Evening", "Night"];

const MAX_DISTANCE_M = 500;   // reporter must be this close to the pin, otherwise flagged
const MAX_PER_DAY = 5;        // complaints per device per 24 hours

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

// Anonymous per-device ID, used only to limit spam
function deviceId() {
  try {
    let id = localStorage.getItem("rg_device");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("rg_device", id);
    }
    return id;
  } catch {
    return "unknown";
  }
}

export default function FileComplaint() {
  const [roadName, setRoadName] = useState("");
  const [pos, setPos] = useState(null);
  const [form, setForm] = useState({ type: TYPES[0], severity: "Medium", frequency: "Sometimes", time: "Morning", description: "" });
  const [photo, setPhoto] = useState(null); // { photo, hash, counts, checking, aiError }
  const [status, setStatus] = useState("");
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const useMyLocation = async () => {
    const p = await getPosition();
    if (p) { setPos([p.lat, p.lng]); setStatus(""); }
    else setStatus("Could not get your location. Tap the map to place the pin instead.");
  };

  const onPhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return setPhoto(null);
    try {
      const img = await compressImage(file);
      const hash = await hashPhoto(img);
      setPhoto({ photo: img, hash, checking: true });
      try {
        const counts = await analyzePhoto(img);
        setPhoto({ photo: img, hash, counts });
      } catch (err) {
        console.error(err);
        setPhoto({ photo: img, hash, aiError: true });
      }
    } catch {
      setStatus("Could not read that image.");
    }
  };

  // AI verdict follows the chosen hazard type, so changing the type re-evaluates the same photo
  const aiVerdict = () => {
    if (!photo) return null;
    if (photo.checking) return { status: "checking", note: "AI is checking your photo…" };
    if (photo.aiError) return { status: "unverified", note: "AI unavailable; an inspector will check on site" };
    return checkComplaint(form.type, photo.counts);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!roadName.trim()) return setStatus("Please enter the road name.");
    if (!pos) return setStatus("Please set the location (use my location or tap the map).");
    if (!photo) return setStatus("A photo is required so the complaint can be verified.");
    if (photo.checking) return setStatus("Please wait: AI is still checking your photo.");

    setStatus("Verifying your complaint...");
    try {
      // 1. Reject a photo that was already submitted
      const dup = await getDocs(query(collection(db, "reports"), where("photoHash", "==", photo.hash), limit(1)));
      if (!dup.empty) return setStatus("This photo has already been submitted. Please take a new photo of the problem.");

      // 2. Limit complaints per device per day
      const id = deviceId();
      const mine = await getDocs(query(collection(db, "reports"), where("deviceId", "==", id)));
      const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
      const recent = mine.docs.filter((d) => (d.data().createdAt?.toMillis?.() ?? 0) > dayAgo).length;
      if (recent >= MAX_PER_DAY) return setStatus(`Daily limit reached (${MAX_PER_DAY} complaints). Please try again tomorrow.`);

      // 3. Is the reporter actually near the pin?
      const here = await getPosition();
      const distance = here ? Math.round(distanceMeters({ lat: pos[0], lng: pos[1] }, here)) : null;
      const locationVerified = distance !== null && distance <= MAX_DISTANCE_M;

      // 4. Does the photo match the hazard type?
      const ai = aiVerdict();
      const needsReview = !locationVerified || ai.status === "inconsistent";

      await addDoc(collection(db, "reports"), {
        ...form,
        roadName: roadName.trim(),
        lat: pos[0],
        lng: pos[1],
        photo: photo.photo,
        photoHash: photo.hash,
        deviceId: id,
        reporterDistanceM: distance,
        locationVerified,
        aiStatus: ai.status,
        aiNote: ai.note,
        needsReview,
        status: "Pending",
        createdAt: serverTimestamp(),
      });

      setDone({ locationVerified, distance, ai, needsReview });
      setStatus("");
      setForm({ ...form, description: "" });
      setPhoto(null);
    } catch (err) {
      console.error(err);
      setStatus("Submit failed. Check your Firebase config and rules.");
    }
  };

  const verdict = aiVerdict();

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ margin: 0 }}>File a Road Complaint</h1>
      <p style={{ color: "#6b7280" }}>
        Take a photo of the problem and tell us where it is. Complaints are checked for location and photo match, then an inspector visits the road.
      </p>

      <form onSubmit={submit}>
        <div style={card}>
          <label>Road name</label>
          <input style={input} value={roadName} onChange={(e) => setRoadName(e.target.value)} placeholder="e.g. Station Road" />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginTop: 12 }}>
            <Select label="What is the problem?" value={form.type} onChange={set("type")} options={TYPES} />
            <Select label="Severity" value={form.severity} onChange={set("severity")} options={SEVERITY} />
            <Select label="How often?" value={form.frequency} onChange={set("frequency")} options={FREQUENCY} />
            <Select label="Time of day" value={form.time} onChange={set("time")} options={TIMES} />
          </div>
          <label style={{ display: "block", marginTop: 12 }}>Description (optional)</label>
          <textarea style={{ ...input, minHeight: 70 }} value={form.description} onChange={set("description")} placeholder="Describe what you saw..." />

          <label style={{ display: "block", marginTop: 12 }}>Photo of the problem (required)</label>
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} />
          {photo && <img src={photo.photo} alt="preview" style={{ display: "block", maxWidth: 220, marginTop: 8, borderRadius: 8 }} />}
          {verdict && (
            <div style={{ fontSize: 13, color: BADGE[verdict.status].color, marginTop: 4 }}>
              {BADGE[verdict.status].icon} AI: {verdict.note}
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

        <button type="submit" style={{ marginTop: 16, padding: "12px 24px", background: "#2563eb", color: "#fff", border: 0, borderRadius: 10, fontSize: 16, cursor: "pointer" }}>
          Submit complaint
        </button>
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
        </div>
      )}
    </div>
  );
}
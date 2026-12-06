import { useEffect, useState } from "react";
import { addDoc, collection, doc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { db } from "../services/firebase";
import { compressImage } from "../services/image";
import { analyzePhoto, checkConsistency, hashPhoto, CHECKABLE } from "../services/aiDetection";
import { FIELDS, CATEGORY_LABELS, WEIGHTS, calculateRisk, reportsForRoad, distanceMeters } from "../services/riskCalculator";

// Demo passcode for the prototype. Real deployments should use Firebase Authentication.
const INSPECTOR_PASSCODE = "roadguard";

// "all"   = every answered parameter needs a photo
// "risky" = only parameters rated 3 or more (the ones that raise the risk score) need a photo
const REQUIRE_PHOTO_FOR = "all";

// Inspector must be within this distance of the road pin, otherwise the assessment is flagged
const MAX_DISTANCE_M = 500;

const pin = L.icon({ iconUrl: markerIcon, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41] });
const LEVEL_COLORS = { Low: "#16a34a", Moderate: "#f59e0b", High: "#ea580c", Critical: "#dc2626" };
const VERDICT = {
  Low: "Not accident-prone",
  Moderate: "Watch: some risk factors present",
  High: "Accident-prone",
  Critical: "Highly accident-prone: urgent action needed",
};

const card = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, marginTop: 12 };
const input = { width: "100%", padding: 8, borderRadius: 8, border: "1px solid #d1d5db", boxSizing: "border-box" };

function ClickToPlace({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function Gate({ onUnlock }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const submit = (e) => {
    e.preventDefault();
    if (code === INSPECTOR_PASSCODE) {
      sessionStorage.setItem("inspector", "1");
      onUnlock();
    } else setError("Wrong passcode.");
  };
  return (
    <div style={{ maxWidth: 420, margin: "60px auto", padding: 24, fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
      <h1>Inspector Access</h1>
      <p style={{ color: "#6b7280" }}>Only inspectors can assess roads. Enter the inspector passcode.</p>
      <form onSubmit={submit}>
        <input style={input} type="password" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Passcode" />
        <button type="submit" style={{ marginTop: 12, padding: "10px 24px", background: "#2563eb", color: "#fff", border: 0, borderRadius: 10, cursor: "pointer" }}>
          Unlock
        </button>
        {error && <p style={{ color: "#dc2626" }}>{error}</p>}
      </form>
      <small style={{ color: "#9ca3af" }}>Demo passcode: roadguard</small>
    </div>
  );
}

const getPosition = () =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { timeout: 8000 }
    );
  });

export default function InspectorAssessment() {
  const [unlocked, setUnlocked] = useState(sessionStorage.getItem("inspector") === "1");
  const [pending, setPending] = useState([]);
  const [roadName, setRoadName] = useState("");
  const [pos, setPos] = useState(null);
  const [survey, setSurvey] = useState({});
  const [evidence, setEvidence] = useState({}); // { fieldKey: { photo, capturedAt } }
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!unlocked) return;
    getDocs(collection(db, "reports"))
      .then((snap) =>
        setPending(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((r) => r.status !== "Inspected"))
      )
      .catch(() => {});
  }, [unlocked]);

  if (!unlocked) return <Gate onUnlock={() => setUnlocked(true)} />;

  const pickComplaint = (e) => {
    const c = pending.find((p) => p.id === e.target.value);
    if (!c) return;
    setRoadName(c.roadName || "");
    if (typeof c.lat === "number") setPos([c.lat, c.lng]);
  };

  const useMyLocation = async () => {
    const p = await getPosition();
    if (p) { setPos([p.lat, p.lng]); setStatus(""); }
    else setStatus("Could not get location. Tap the map to place the pin instead.");
  };

  const onEvidence = async (field, e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const photo = await compressImage(file);
      const hash = await hashPhoto(photo);
      const base = { photo, hash, capturedAt: new Date().toISOString() };

      if (!CHECKABLE.includes(field.key)) {
        setEvidence((ev) => ({ ...ev, [field.key]: base }));
        return;
      }
      setEvidence((ev) => ({ ...ev, [field.key]: { ...base, checking: true } }));
      try {
        const counts = await analyzePhoto(photo);
        setEvidence((ev) => ({ ...ev, [field.key]: { ...base, counts } }));
      } catch (err) {
        console.error(err);
        setEvidence((ev) => ({ ...ev, [field.key]: { ...base, aiError: true } }));
      }
    } catch {
      setStatus(`Could not read the photo for "${field.label}".`);
    }
  };

  // AI + duplicate verdict for one parameter's photo (recomputed so it follows answer changes)
  const evalPhoto = (field) => {
    const ev = evidence[field.key];
    const v = survey[field.key];
    if (!ev || v === "" || v === undefined) return null;
    if (ev.checking) return { status: "checking", note: "AI is checking this photo…" };
    const duplicate = Object.entries(evidence).some(
      ([k, other]) => k !== field.key && other.hash === ev.hash && survey[k] !== "" && survey[k] !== undefined
    );
    if (duplicate) return { status: "duplicate", note: "Same photo used for another parameter" };
    if (ev.aiError) return { status: "unverified", note: "AI model unavailable; needs manual review" };
    return checkConsistency(field.key, Number(v), ev.counts);
  };

  const BADGE = {
    consistent: { color: "#16a34a", icon: "✓" },
    inconsistent: { color: "#dc2626", icon: "⚠" },
    duplicate: { color: "#dc2626", icon: "⚠" },
    unverified: { color: "#6b7280", icon: "•" },
    checking: { color: "#6b7280", icon: "…" },
  };

  // Does this parameter need a photo given the current answer?
  const needsPhoto = (field) => {
    const v = survey[field.key];
    if (v === "" || v === undefined) return false;
    return REQUIRE_PHOTO_FOR === "all" || field.options[Number(v)][1] >= 3;
  };

  const submit = async (e) => {
    e.preventDefault();
    setResult(null);
    if (!roadName.trim()) return setStatus("Please enter the road name.");
    if (!pos) return setStatus("Please set the road location.");

    const missing = FIELDS.filter((f) => needsPhoto(f) && !evidence[f.key]);
    if (missing.length) {
      return setStatus(`Photo evidence is required for: ${missing.map((f) => f.label).join(", ")}.`);
    }

    // Collect the AI / duplicate verdict for every answered parameter
    const checks = {};
    FIELDS.forEach((f) => {
      const c = evalPhoto(f);
      if (c) checks[f.key] = c;
    });
    if (Object.values(checks).some((c) => c.status === "checking")) {
      return setStatus("Please wait: AI is still checking the photos.");
    }
    const aiSummary = { consistent: 0, inconsistent: 0, duplicate: 0, unverified: 0 };
    Object.values(checks).forEach((c) => { aiSummary[c.status] += 1; });

    setStatus("Checking your location...");
    const here = await getPosition();
    const distance = here ? Math.round(distanceMeters({ lat: pos[0], lng: pos[1] }, here)) : null;
    const flagged = distance === null || distance > MAX_DISTANCE_M;
    const needsReview = flagged || aiSummary.inconsistent > 0 || aiSummary.duplicate > 0;

    const r = calculateRisk(survey);
    setStatus("Saving...");
    try {
      const road = { roadName: roadName.trim(), lat: pos[0], lng: pos[1] };
      const ref = await addDoc(collection(db, "assessments"), {
        ...road,
        score: r.score, level: r.level, coverage: r.coverage,
        reasons: r.reasons, recommendations: r.recommendations,
        inputs: survey, notes,
        evidenceCount: Object.keys(evidence).length,
        verification: { inspectorDistanceM: distance, flagged, locationChecked: here !== null },
        aiSummary,
        needsReview,
        createdAt: serverTimestamp(),
      });

      // One evidence record per parameter (keeps each document well under Firestore's 1 MB limit)
      await Promise.all(
        FIELDS.filter((f) => evidence[f.key] && survey[f.key] !== "" && survey[f.key] !== undefined).map((f) =>
          setDoc(doc(db, "assessments", ref.id, "evidence", f.key), {
            field: f.key,
            label: f.label,
            answer: f.options[Number(survey[f.key])][0],
            photo: evidence[f.key].photo,
            capturedAt: evidence[f.key].capturedAt,
            photoHash: evidence[f.key].hash,
            aiStatus: checks[f.key]?.status || "unverified",
            aiNote: checks[f.key]?.note || "",
            aiCounts: evidence[f.key].counts || null,
          })
        )
      );

      const matched = reportsForRoad(road, pending);
      await Promise.all(matched.map((c) => updateDoc(doc(db, "reports", c.id), { status: "Inspected" })));
      setPending(pending.filter((p) => !matched.includes(p)));

      setResult({ ...r, flagged, distance, aiSummary, needsReview });
      setStatus(`Saved. ${matched.length} complaint(s) marked as inspected.`);
    } catch (err) {
      console.error(err);
      setStatus("Saving failed. Check your Firebase config and rules.");
    }
  };

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ margin: 0 }}>Inspector: Road Assessment</h1>
      <p style={{ color: "#6b7280" }}>
        Visit the road, answer each parameter and take a photo as proof. Leave a field as "Unknown" if you cannot judge it.
        {REQUIRE_PHOTO_FOR === "all" ? " Every answered parameter needs a photo." : " Parameters rated risky need a photo."}
      </p>

      <form onSubmit={submit}>
        <div style={card}>
          {pending.length > 0 && (
            <>
              <label>Inspect a pending complaint (optional)</label>
              <select style={{ ...input, marginBottom: 12 }} defaultValue="" onChange={pickComplaint}>
                <option value="">Choose a complaint to prefill road and location</option>
                {pending.map((p) => (
                  <option key={p.id} value={p.id}>{p.roadName}: {p.type} ({p.severity})</option>
                ))}
              </select>
            </>
          )}
          <label>Road name</label>
          <input style={input} value={roadName} onChange={(e) => setRoadName(e.target.value)} placeholder="e.g. MG Road Junction" />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "12px 0 8px" }}>
            <strong>Location: tap the map to drop a pin</strong>
            <button type="button" onClick={useMyLocation} style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}>
              Use my location
            </button>
          </div>
          <MapContainer key={pos ? pos.join() : "init"} center={pos || [12.9716, 77.5946]} zoom={pos ? 15 : 12} style={{ height: 260, borderRadius: 10 }}>
            <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <ClickToPlace onPick={(lat, lng) => setPos([lat, lng])} />
            {pos && <Marker position={pos} icon={pin} />}
          </MapContainer>
          {pos && <small style={{ color: "#6b7280" }}>Selected: {pos[0].toFixed(5)}, {pos[1].toFixed(5)}</small>}
        </div>

        {Object.keys(WEIGHTS).map((cat) => (
          <div key={cat} style={card}>
            <h3 style={{ marginTop: 0 }}>{CATEGORY_LABELS[cat]}</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
              {FIELDS.filter((f) => f.category === cat).map((f) => {
                const ev = evidence[f.key];
                const required = needsPhoto(f);
                return (
                  <div key={f.key}>
                    <label style={{ fontSize: 13, color: "#374151" }}>{f.label}</label>
                    <select
                      style={input}
                      value={survey[f.key] ?? ""}
                      onChange={(e) => setSurvey({ ...survey, [f.key]: e.target.value })}
                    >
                      <option value="">Unknown</option>
                      {f.options.map(([label], i) => <option key={label} value={i}>{label}</option>)}
                    </select>
                    {(required || ev) && (
                      <div style={{ marginTop: 6 }}>
                        <label style={{ fontSize: 12, color: ev ? "#16a34a" : "#dc2626" }}>
                          {ev ? "Photo attached" : "Photo evidence required"}
                        </label>
                        <input type="file" accept="image/*" capture="environment" onChange={(e) => onEvidence(f, e)} style={{ fontSize: 12 }} />
                        {ev && <img src={ev.photo} alt={f.label} style={{ display: "block", height: 70, marginTop: 4, borderRadius: 6 }} />}
                        {(() => {
                          const c = evalPhoto(f);
                          if (!c) return null;
                          const b = BADGE[c.status];
                          return <div style={{ fontSize: 12, color: b.color, marginTop: 2 }}>{b.icon} AI: {c.note}</div>;
                        })()}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        <div style={card}>
          <label>Inspector notes (optional)</label>
          <textarea style={{ ...input, minHeight: 60 }} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <button type="submit" style={{ marginTop: 16, padding: "12px 24px", background: "#2563eb", color: "#fff", border: 0, borderRadius: 10, fontSize: 16, cursor: "pointer" }}>
          Calculate and save assessment
        </button>
        {status && <p style={{ color: "#4b5563" }}>{status}</p>}
      </form>

      {result && (
        <div style={{ ...card, borderColor: LEVEL_COLORS[result.level], borderWidth: 2 }}>
          <div style={{ fontSize: 20, fontWeight: 700, color: LEVEL_COLORS[result.level] }}>{VERDICT[result.level]}</div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
            <span style={{ fontSize: 48, fontWeight: 800, color: LEVEL_COLORS[result.level] }}>{result.score}</span>
            <span style={{ fontSize: 18 }}>/ 100 road hazard risk score ({result.level})</span>
          </div>
          <p style={{ color: "#6b7280", margin: "4px 0" }}>
            Data coverage: {result.coverage}%. This classifies road conditions; it is not a prediction or probability of accidents.
          </p>
          <p style={{ color: result.flagged ? "#dc2626" : "#16a34a", margin: "4px 0" }}>
            {result.distance === null
              ? "Location could not be verified: this assessment is flagged for review."
              : result.flagged
              ? `You were ${result.distance} m from the road pin: this assessment is flagged for review.`
              : `Location verified (${result.distance} m from the road pin).`}
          </p>
          <p style={{ color: result.needsReview ? "#dc2626" : "#16a34a", margin: "4px 0" }}>
            Photo check: {result.aiSummary.consistent} consistent, {result.aiSummary.inconsistent} inconsistent,{" "}
            {result.aiSummary.duplicate} duplicate, {result.aiSummary.unverified} not verifiable.
            {result.needsReview ? " This assessment is flagged for human review." : ""}
          </p>
          <h4>Main reasons</h4>
          {result.reasons.length ? <ul>{result.reasons.map((r) => <li key={r}>{r}</li>)}</ul> : <p>No major hazards flagged.</p>}
          <h4>Recommended actions</h4>
          {result.recommendations.length ? <ul>{result.recommendations.map((r) => <li key={r}>{r}</li>)}</ul> : <p>None needed based on the data entered.</p>}
        </div>
      )}
    </div>
  );
}

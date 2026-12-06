import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { addDoc, arrayUnion, collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { db } from "../services/firebase";
import { useAuth } from "../context/AuthContext";
import { compressImage, getPosition } from "../services/image";
import { analyzePhoto, checkConsistency, hashPhoto, CHECKABLE } from "../services/aiDetection";
import { validateEvidencePhoto, aiConfigured } from "../services/aiValidation";
import { approvePhoto } from "../services/photoGate";
import { FIELDS, CATEGORY_LABELS, WEIGHTS, HAZARD_PARAMETERS, calculateRisk, reportsForRoad, distanceMeters } from "../services/riskCalculator";
import { LEVEL_COLORS, STATUS, MAX_DISTANCE_M, statusOf } from "../services/constants";

// "all"   = every answered parameter needs a photo
// "risky" = only parameters rated 3 or more (the ones that raise the risk score) need a photo
const REQUIRE_PHOTO_FOR = "all";

const MAX_PHOTO_AGE_MS = 24 * 60 * 60 * 1000;

const pin = L.icon({ iconUrl: markerIcon, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41] });
const VERDICT = {
  Low: "Not accident-prone",
  Moderate: "Watch: some risk factors present",
  High: "Accident-prone",
  Critical: "Highly accident-prone: urgent action needed",
};

const card = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, marginTop: 12 };
const input = { width: "100%", padding: 8, borderRadius: 8, border: "1px solid #d1d5db", boxSizing: "border-box" };
const BADGE = {
  consistent: { color: "#16a34a", icon: "✓" },
  inconsistent: { color: "#dc2626", icon: "⚠" },
  duplicate: { color: "#dc2626", icon: "⚠" },
  unverified: { color: "#6b7280", icon: "•" },
  checking: { color: "#6b7280", icon: "…" },
};

function ClickToPlace({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

// Inspector-only page (guarded in App.jsx)
export default function InspectorAssessment() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [pending, setPending] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [roadName, setRoadName] = useState("");
  const [pos, setPos] = useState(null);
  const [survey, setSurvey] = useState({});
  // { fieldKey: { photo, hash, capturedAt, old, checking, checkedFor, result } }
  const [evidence, setEvidence] = useState({});
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("");
  const [result, setResult] = useState(null);
  const [loadError, setLoadError] = useState("");

  // Complaints waiting for inspection
  useEffect(() => {
    getDocs(query(collection(db, "reports"), where("status", "==", STATUS.PENDING)))
      .then((snap) => setPending((old) => {
        const loaded = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        // keep a complaint opened by link even if it is not in this list
        return [...old.filter((o) => !loaded.some((l) => l.id === o.id)), ...loaded];
      }))
      .catch((err) => {
        console.error("Could not load pending complaints:", err);
        setLoadError(`Could not load the pending complaints (${err.code || err.message}). Check your Firestore rules and that you are signed in as an inspector.`);
      });
  }, []);

  const applyComplaint = (c) => {
    setSelectedId(c.id);
    setRoadName(c.roadName || "");
    if (typeof c.lat === "number") setPos([c.lat, c.lng]);
  };

  // Opened from the dashboard with ?report=ID: load that complaint directly, so the form follows its
  // problem type even if the pending list is slow, empty or failed to load
  useEffect(() => {
    const id = params.get("report");
    if (!id) return;
    getDoc(doc(db, "reports", id))
      .then((snap) => {
        if (!snap.exists()) return setLoadError("That complaint was not found. It may have been deleted.");
        const c = { id: snap.id, ...snap.data() };
        if (statusOf(c) !== STATUS.PENDING) {
          return setLoadError(`This complaint is already "${statusOf(c)}", so it cannot be inspected again from here.`);
        }
        setPending((old) => (old.some((o) => o.id === c.id) ? old : [c, ...old]));
        applyComplaint(c);
      })
      .catch((err) => {
        console.error("Could not open the complaint:", err);
        setLoadError(`Could not open the complaint (${err.code || err.message}). Check your Firestore rules.`);
      });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickComplaint = (e) => {
    const c = pending.find((p) => p.id === e.target.value);
    if (!c) return setSelectedId("");
    applyComplaint(c);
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
      const old = file.lastModified ? Date.now() - file.lastModified > MAX_PHOTO_AGE_MS : false;
      // The AI check runs automatically (see the effect below) once an answer is selected
      setEvidence((ev) => ({ ...ev, [field.key]: { photo, hash, old, capturedAt: new Date().toISOString() } }));
    } catch {
      setStatus(`Could not read the photo for "${field.label}".`);
    }
  };

  // Check one parameter's photo against the answer the inspector chose
  const runCheck = async (field, v, ev) => {
    setEvidence((all) => ({ ...all, [field.key]: { ...all[field.key], checking: true, checkedFor: String(v) } }));
    const answer = field.options[Number(v)][0];
    let counts = ev.counts;
    let res = await validateEvidencePhoto(ev.photo, field.label, answer);
    if (!res) {
      if (aiConfigured()) {
        // The vision model is configured but did not answer: do not fall back to a weaker check
        res = { status: "unverified", unavailable: true, note: "AI check did not complete" };
      } else if (CHECKABLE.includes(field.key)) {
        try {
          counts = counts || (await analyzePhoto(ev.photo));
          res = { source: "coco", ...checkConsistency(field.key, Number(v), counts) };
        } catch (err) {
          console.error(err);
          res = { status: "unverified", unavailable: true, note: "AI model unavailable" };
        }
      } else {
        res = { status: "unverified", note: "AI check is not available for this parameter" };
      }
    }
    setEvidence((all) =>
      all[field.key] ? { ...all, [field.key]: { ...all[field.key], checking: false, counts, result: res } } : all
    );
  };

  // Re-check whenever a photo is added or its answer changes
  useEffect(() => {
    FIELDS.forEach((f) => {
      const ev = evidence[f.key];
      const v = survey[f.key];
      if (!ev || v === "" || v === undefined || ev.checking) return;
      if (ev.checkedFor === String(v)) return;
      runCheck(f, v, ev);
    });
  }, [survey, evidence]); // eslint-disable-line react-hooks/exhaustive-deps

  // AI + duplicate verdict for one parameter's photo (recomputed so it follows answer changes)
  const evalPhoto = (field) => {
    const ev = evidence[field.key];
    const v = survey[field.key];
    if (!ev || v === "" || v === undefined) return null;
    if (ev.checking || ev.checkedFor !== String(v)) return { status: "checking", note: "AI is checking this photo…" };
    const duplicate = Object.entries(evidence).some(
      ([k, other]) => k !== field.key && other.hash === ev.hash && survey[k] !== "" && survey[k] !== undefined
    );
    if (duplicate) return { status: "duplicate", note: "Same photo used for another parameter" };
    if (complaint?.photoHash && complaint.photoHash === ev.hash) {
      return { status: "duplicate", note: "This is the citizen's original complaint photo, not a new photo from the site visit" };
    }
    return ev.result || { status: "unverified", note: "No AI result available" };
  };

  // Does this parameter need a photo given the current answer?
  const needsPhoto = (field) => {
    const v = survey[field.key];
    if (v === "" || v === undefined || field.noPhoto) return false;
    return REQUIRE_PHOTO_FOR === "all" || field.options[Number(v)][1] >= 3;
  };

  const answered = (key) => survey[key] !== "" && survey[key] !== undefined;
  const complaint = pending.find((p) => p.id === selectedId);
  const plan = complaint ? HAZARD_PARAMETERS[complaint.type] : null;

  // May this parameter be saved? Needs an AI-approved photo (except history/timing parameters)
  const fieldGate = (f) => {
    if (!answered(f.key) || f.noPhoto) return null;
    if (!evidence[f.key]) return { ok: false, reason: "Photo required" };
    return approvePhoto(evalPhoto(f), "answer");
  };

  // Everything that stops the assessment from being saved
  const blockers = [];
  if (plan) {
    plan.primary.filter((k) => !answered(k)).forEach((k) => {
      const f = FIELDS.find((x) => x.key === k);
      blockers.push({ key: k, label: f.label, reason: `Required for a "${complaint.type}" complaint: choose an answer` });
    });
  }
  if (!FIELDS.some((f) => answered(f.key))) {
    blockers.push({ key: "_empty", label: "Assessment", reason: "Answer at least one parameter (with a photo) before saving" });
  }
  FIELDS.forEach((f) => {
    const g = fieldGate(f);
    if (g && !g.ok) blockers.push({ key: f.key, label: f.label, reason: g.reason, pending: g.pending });
  });

  const submit = async (e) => {
    e.preventDefault();
    setResult(null);
    if (!roadName.trim()) return setStatus("Please enter the road name.");
    if (!pos) return setStatus("Please set the road location.");

    // Every answered parameter needs a photo that the AI has approved. There is no override.
    if (blockers.length) {
      return setStatus(`Cannot save yet: ${blockers.map((b) => `${b.label} (${b.reason})`).join("; ")}.`);
    }

    const checks = {};
    FIELDS.forEach((f) => {
      const c = evalPhoto(f);
      if (c && !f.noPhoto) checks[f.key] = c;
    });

    const aiSummary = { consistent: 0, inconsistent: 0, duplicate: 0, unverified: 0 };
    Object.values(checks).forEach((c) => { aiSummary[c.status] += 1; });
    const oldPhotos = FIELDS.filter((f) => evidence[f.key]?.old && survey[f.key] !== "" && survey[f.key] !== undefined).length;

    setStatus("Checking your location...");
    const here = await getPosition();
    const distance = here ? Math.round(distanceMeters({ lat: pos[0], lng: pos[1] }, here)) : null;
    const flagged = distance === null || distance > MAX_DISTANCE_M;
    const needsReview = flagged || aiSummary.inconsistent > 0 || aiSummary.duplicate > 0 || aiSummary.unverified > 0 || oldPhotos > 0;

    const r = calculateRisk(survey);
    setStatus("Saving...");
    try {
      const road = { roadName: roadName.trim(), lat: pos[0], lng: pos[1] };
      const ref = await addDoc(collection(db, "assessments"), {
        ...road,
        score: r.score, level: r.level, coverage: r.coverage,
        reasons: r.reasons, recommendations: r.recommendations,
        inputs: survey, notes,
        forComplaint: selectedId || null,
        hazardType: complaint?.type || null,
        inspectorUid: user?.uid || null,
        evidenceCount: FIELDS.filter((f) => evidence[f.key] && !f.noPhoto && answered(f.key)).length,
        verification: { inspectorDistanceM: distance, flagged, locationChecked: here !== null },
        aiSummary,
        needsReview,
        createdAt: serverTimestamp(),
      });

      // One evidence record per parameter (keeps each document well under Firestore's 1 MB limit)
      await Promise.all(
        FIELDS.filter((f) => evidence[f.key] && !f.noPhoto && answered(f.key)).map((f) =>
          setDoc(doc(db, "assessments", ref.id, "evidence", f.key), {
            field: f.key,
            label: f.label,
            answer: f.options[Number(survey[f.key])][0],
            photo: evidence[f.key].photo,
            capturedAt: evidence[f.key].capturedAt,
            photoHash: evidence[f.key].hash,
            aiStatus: checks[f.key]?.status || "unverified",
            aiNote: checks[f.key]?.note || "",
            aiSource: checks[f.key]?.source || "none",
            aiCounts: evidence[f.key].counts || null,
          })
        )
      );

      // Complaints for this road (by name or within 250 m) plus the one chosen at the top move to "Inspected"
      // A complaint counts as inspected only if the parameters for its problem type were assessed
      const covered = (c) => (HAZARD_PARAMETERS[c.type]?.primary || []).every(answered);
      const matched = pending.filter((c) => c.id === selectedId || (reportsForRoad(road, [c]).length > 0 && covered(c)));
      await Promise.all(
        matched.map((c) =>
          updateDoc(doc(db, "reports", c.id), {
            status: STATUS.INSPECTED,
            assessmentId: ref.id,
            history: arrayUnion({
              status: STATUS.INSPECTED, at: new Date().toISOString(), by: user?.uid || "inspector",
              note: `Inspected: risk score ${r.score}/100 (${r.level})`,
            }),
          })
        )
      );
      setPending(pending.filter((p) => !matched.includes(p)));
      setSelectedId("");

      setResult({ ...r, flagged, distance, aiSummary, needsReview });
      setStatus(`Saved. ${matched.length} complaint(s) marked as inspected.`);
    } catch (err) {
      console.error(err);
      setStatus("Saving failed. Check your Firebase config and rules.");
    }
  };

  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 };

  const renderField = (f) => {
    const ev = evidence[f.key];
    const required = needsPhoto(f);
    const c = evalPhoto(f);
    const g = fieldGate(f);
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
        {f.noPhoto && <div style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>No photo needed (cannot be shown in a picture).</div>}
        {!f.noPhoto && (required || ev) && (
          <div style={{ marginTop: 6 }}>
            <label style={{ fontSize: 12, color: ev ? "#16a34a" : "#dc2626" }}>
              {ev ? "Photo attached" : "Photo evidence required"}
            </label>
            <input type="file" accept="image/*" capture="environment" onChange={(e) => onEvidence(f, e)} style={{ fontSize: 12 }} />
            {ev && <img src={ev.photo} alt={f.label} style={{ display: "block", height: 70, marginTop: 4, borderRadius: 6 }} />}
            {ev?.old && <div style={{ fontSize: 12, color: "#b45309" }}>⚠ Photo looks older than 24 hours</div>}
            {c && (
              <div style={{ fontSize: 12, color: BADGE[c.status].color, marginTop: 2 }}>
                {BADGE[c.status].icon} AI: {c.note}
              </div>
            )}
            {g && !g.ok && !g.pending && ev && (
              <div style={{ fontSize: 12, color: "#dc2626", marginTop: 2 }}>
                {g.reason}
                {g.retry && (
                  <button
                    type="button"
                    onClick={() => setEvidence((all) => ({ ...all, [f.key]: { ...all[f.key], checkedFor: undefined, result: undefined } }))}
                    style={{ marginLeft: 6, padding: "1px 8px", borderRadius: 6, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}
                  >
                    Check again
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: 0 }}>Inspector: Road Assessment</h1>
      <p style={{ color: "#6b7280" }}>
        Visit the road, answer each parameter and take a photo as proof. Each photo is validated by AI against your answer,
        and the assessment cannot be saved until every photo is approved. Leave a field as "Unknown" if you cannot judge it.
        {REQUIRE_PHOTO_FOR === "all" ? " Every answered parameter needs a photo." : " Parameters rated risky need a photo."}
      </p>

      {!aiConfigured() && (
        <div style={{ ...card, background: "#fffbeb", borderColor: "#fcd34d", fontSize: 13 }}>
          The AI vision service is not configured (VITE_AI_API_URL). Only vehicle density, pedestrian density and traffic signal
          answers can be validated by the basic in-browser checker. Other photo-backed parameters cannot be saved until the vision service is set up.
        </div>
      )}

      {loadError && (
        <div style={{ ...card, background: "#fef2f2", borderColor: "#fca5a5", fontSize: 13, color: "#991b1b" }}>{loadError}</div>
      )}

      <form onSubmit={submit}>
        <div style={card}>
          {pending.length > 0 && (
            <>
              <label>Inspect a pending complaint (optional)</label>
              <select style={{ ...input, marginBottom: 12 }} value={selectedId} onChange={pickComplaint}>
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

        {complaint && !plan && (
          <div style={{ ...card, fontSize: 13, color: "#6b7280" }}>No parameter guide for "{complaint.type}"; assess whichever parameters apply.</div>
        )}
        {plan ? (
          <>
            <div style={{ ...card, background: "#eff6ff", borderColor: "#bfdbfe" }}>
              <strong>Inspecting: {complaint.type} on {complaint.roadName}</strong>
              <div style={{ fontSize: 13, color: "#374151", marginTop: 4 }}>
                Answer and photograph the required parameters. Related parameters raise or lower the risk score and are recommended.
                {plan.primary.every((k) => FIELDS.find((f) => f.key === k)?.noPhoto) &&
                  " This problem cannot be shown in a photo, so the required parameter is answered without one; the complaint photo was already AI-checked."}
              </div>
            </div>
            <div style={{ ...card, borderColor: "#2563eb", borderWidth: 2 }}>
              <h3 style={{ marginTop: 0 }}>Required for this complaint</h3>
              <div style={grid}>{plan.primary.map((k) => renderField(FIELDS.find((f) => f.key === k)))}</div>
            </div>
            <div style={card}>
              <h3 style={{ marginTop: 0 }}>Related parameters (recommended)</h3>
              <div style={grid}>{plan.related.map((k) => renderField(FIELDS.find((f) => f.key === k)))}</div>
            </div>
            <details style={card}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>All other parameters (optional)</summary>
              <div style={{ ...grid, marginTop: 12 }}>
                {FIELDS.filter((f) => ![...plan.primary, ...plan.related].includes(f.key)).map(renderField)}
              </div>
            </details>
          </>
        ) : (
          Object.keys(WEIGHTS).map((cat) => (
            <div key={cat} style={card}>
              <h3 style={{ marginTop: 0 }}>{CATEGORY_LABELS[cat]}</h3>
              <div style={grid}>{FIELDS.filter((f) => f.category === cat).map(renderField)}</div>
            </div>
          ))
        )}

        <div style={card}>
          <label>Inspector notes (optional)</label>
          <textarea style={{ ...input, minHeight: 60 }} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        {blockers.length > 0 && (
          <div style={{ ...card, borderColor: "#fca5a5", fontSize: 13 }}>
            <strong>Before you can save ({blockers.length}):</strong>
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              {blockers.map((b) => <li key={b.key} style={{ color: b.pending ? "#6b7280" : "#dc2626" }}>{b.label}: {b.reason}</li>)}
            </ul>
          </div>
        )}
        <button
          type="submit"
          disabled={blockers.length > 0}
          style={{ marginTop: 16, padding: "12px 24px", background: blockers.length ? "#9ca3af" : "#2563eb", color: "#fff", border: 0, borderRadius: 10, fontSize: 16, cursor: blockers.length ? "not-allowed" : "pointer" }}
        >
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
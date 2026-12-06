import { useState } from "react";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "../services/firebase";
import { FIELDS, CATEGORY_LABELS, WEIGHTS, calculateRisk } from "../services/riskCalculator";

const LEVEL_COLORS = { Low: "#16a34a", Moderate: "#f59e0b", High: "#ea580c", Critical: "#dc2626" };
const card = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, marginTop: 12 };
const input = { width: "100%", padding: 8, borderRadius: 8, border: "1px solid #d1d5db", boxSizing: "border-box" };

export default function RoadAssessment() {
  const [roadName, setRoadName] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [values, setValues] = useState({});
  const [result, setResult] = useState(null);
  const [status, setStatus] = useState("");

  const useMyLocation = () => {
    if (!navigator.geolocation) return setStatus("Geolocation not supported in this browser.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLat(p.coords.latitude.toFixed(5));
        setLng(p.coords.longitude.toFixed(5));
        setStatus("");
      },
      () => setStatus("Could not get location. Enter latitude and longitude manually.")
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!roadName.trim()) return setStatus("Please enter the road name.");
    if (lat === "" || lng === "") return setStatus("Please add the road location.");

    const r = calculateRisk(values);
    setResult(r);
    setStatus("Saving...");
    try {
      await addDoc(collection(db, "assessments"), {
        roadName: roadName.trim(),
        lat: Number(lat),
        lng: Number(lng),
        score: r.score,
        level: r.level,
        coverage: r.coverage,
        reasons: r.reasons,
        recommendations: r.recommendations,
        inputs: values,
        createdAt: serverTimestamp(),
      });
      setStatus("Saved. It will appear on the dashboard.");
    } catch (err) {
      console.error(err);
      setStatus("Score calculated, but saving failed. Check your Firebase config and rules.");
    }
  };

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ margin: 0 }}>Road Assessment</h1>
      <p style={{ color: "#6b7280" }}>
        Leave a field as "Unknown" if you are unsure. Missing data lowers data coverage instead of distorting the score.
      </p>

      <form onSubmit={handleSubmit}>
        <div style={card}>
          <label>Road name</label>
          <input style={input} value={roadName} onChange={(e) => setRoadName(e.target.value)} placeholder="e.g. MG Road Junction" />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, marginTop: 8 }}>
            <input style={input} value={lat} onChange={(e) => setLat(e.target.value)} placeholder="Latitude" type="number" step="any" />
            <input style={input} value={lng} onChange={(e) => setLng(e.target.value)} placeholder="Longitude" type="number" step="any" />
            <button type="button" onClick={useMyLocation} style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}>
              Use my location
            </button>
          </div>
        </div>

        {Object.keys(WEIGHTS).map((cat) => (
          <div key={cat} style={card}>
            <h3 style={{ marginTop: 0 }}>{CATEGORY_LABELS[cat]}</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
              {FIELDS.filter((f) => f.category === cat).map((f) => (
                <div key={f.key}>
                  <label style={{ fontSize: 13, color: "#374151" }}>{f.label}</label>
                  <select style={input} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
                    <option value="">Unknown</option>
                    {f.options.map(([label], i) => (
                      <option key={label} value={i}>{label}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        ))}

        <button type="submit" style={{ marginTop: 16, padding: "12px 24px", background: "#2563eb", color: "#fff", border: 0, borderRadius: 10, fontSize: 16, cursor: "pointer" }}>
          Calculate risk and save
        </button>
        {status && <p style={{ color: "#4b5563" }}>{status}</p>}
      </form>

      {result && (
        <div style={{ ...card, borderColor: LEVEL_COLORS[result.level], borderWidth: 2 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span style={{ fontSize: 48, fontWeight: 800, color: LEVEL_COLORS[result.level] }}>{result.score}</span>
            <span style={{ fontSize: 18 }}>/ 100 road hazard risk score</span>
            <strong style={{ color: LEVEL_COLORS[result.level] }}>{result.level}</strong>
          </div>
          <p style={{ color: "#6b7280", margin: "4px 0" }}>
            Data coverage: {result.coverage}%. This is a hazard score, not a probability of an accident.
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
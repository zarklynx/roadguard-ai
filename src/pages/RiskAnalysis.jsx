import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { collection, getDocs } from "firebase/firestore";
import { MapPin } from "lucide-react";
import { db } from "../services/firebase";
import { useAuth } from "../context/AuthContext";
import RoadMap from "../components/RoadMap";
import { scoreRoads } from "../services/riskCalculator";
import { STATUS, statusOf } from "../services/constants";

const chip = (on) => ({
  padding: "4px 12px", borderRadius: 999, fontSize: 13, cursor: "pointer",
  border: `1px solid ${on ? "#2563eb" : "#d1d5db"}`, background: on ? "#dbeafe" : "#fff", color: on ? "#1d4ed8" : "#374151",
});

// Public map: assessed roads (risk level) and citizen complaints (status). Anyone can drop a pin to report a problem.
export default function RiskAnalysis() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [roads, setRoads] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showRoads, setShowRoads] = useState(true);
  const [showComplaints, setShowComplaints] = useState(true);
  const [showResolved, setShowResolved] = useState(false);
  const [picked, setPicked] = useState(null);

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const [aSnap, rSnap] = await Promise.all([
          getDocs(collection(db, "assessments")),
          getDocs(collection(db, "reports")),
        ]);
        const data = aSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const reps = rSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setRoads(scoreRoads(data, reps));
        setReports(reps);
      } catch (err) {
        console.error(err);
        setError("Could not load map data. Check your connection and Firebase rules.");
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  const complaints = useMemo(
    () => reports.filter((r) => statusOf(r) !== STATUS.REJECTED && (showResolved || statusOf(r) !== STATUS.RESOLVED)),
    [reports, showResolved]
  );

  if (loading) return <p style={{ padding: 24 }}>Loading map…</p>;

  const openCount = reports.filter((r) => [STATUS.PENDING, STATUS.INSPECTED, STATUS.IN_PROGRESS].includes(statusOf(r))).length;
  const resolvedCount = reports.filter((r) => statusOf(r) === STATUS.RESOLVED).length;

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: 0 }}>Road Safety Map</h1>
      <p style={{ color: "#6b7280" }}>
        Large circles show inspected roads by risk level. Small dots are citizen complaints coloured by status.
        Tap anywhere on the map to report a problem there. Risk scores are hazard indicators, not accident probabilities.
      </p>

      {error && (
        <div style={{ background: "#fee2e2", border: "1px solid #fca5a5", padding: 8, borderRadius: 8, marginBottom: 12, fontSize: 13 }}>{error}</div>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <button style={chip(showRoads)} onClick={() => setShowRoads(!showRoads)}>Road risk ({roads.length})</button>
        <button style={chip(showComplaints)} onClick={() => setShowComplaints(!showComplaints)}>Complaints ({openCount} open)</button>
        <button style={chip(showResolved)} onClick={() => setShowResolved(!showResolved)}>Show resolved ({resolvedCount})</button>
      </div>

      <RoadMap
        roads={showRoads ? roads : []}
        complaints={showComplaints ? complaints : []}
        onPick={(lat, lng) => setPicked([lat, lng])}
        picked={picked}
      />

      {picked && (
        <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", background: "#eff6ff", border: "1px solid #bfdbfe", padding: 12, borderRadius: 10 }}>
          <MapPin size={18} color="#2563eb" />
          <span style={{ fontSize: 14 }}>Pin dropped at {picked[0].toFixed(5)}, {picked[1].toFixed(5)}</span>
          <button
            onClick={() => navigate(`/complaint?lat=${picked[0].toFixed(6)}&lng=${picked[1].toFixed(6)}`)}
            style={{ padding: "6px 14px", background: "#2563eb", color: "#fff", border: 0, borderRadius: 8, cursor: "pointer" }}
          >
            Report a problem here
          </button>
          <button onClick={() => setPicked(null)} style={{ padding: "6px 12px", background: "#fff", border: "1px solid #d1d5db", borderRadius: 8, cursor: "pointer" }}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}

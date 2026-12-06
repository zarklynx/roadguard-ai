import { useEffect, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { db } from "../services/firebase";
import RoadMap from "../components/RoadMap";
import { scoreRoads } from "../services/riskCalculator";

const DEMO_ROADS = [
  { id: "d1", roadName: "MG Road Junction", lat: 12.9756, lng: 77.6068, score: 82, coverage: 92, reasons: ["Faulty signal", "Heavy congestion"] },
  { id: "d2", roadName: "Ring Road Bend", lat: 12.9352, lng: 77.6245, score: 77, coverage: 85, reasons: ["Blind turns"] },
  { id: "d3", roadName: "Station Road", lat: 12.9784, lng: 77.5713, score: 64, coverage: 78, reasons: ["Potholes present"] },
  { id: "d4", roadName: "College Avenue", lat: 12.9141, lng: 77.6101, score: 44, coverage: 88, reasons: [] },
  { id: "d5", roadName: "Lake View Road", lat: 12.95, lng: 77.59, score: 25, coverage: 95, reasons: [] },
];

export default function RiskAnalysis() {
  const [roads, setRoads] = useState([]);
  const [demo, setDemo] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [aSnap, rSnap] = await Promise.all([
          getDocs(collection(db, "assessments")),
          getDocs(collection(db, "reports")),
        ]);
        const data = aSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const reports = rSnap.docs.map((d) => d.data());
        if (data.length === 0) throw new Error("empty");
        setRoads(scoreRoads(data, reports));
      } catch {
        setRoads(DEMO_ROADS);
        setDemo(true);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <p style={{ padding: 24 }}>Loading map…</p>;

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ margin: 0 }}>Road Risk Map</h1>
      <p style={{ color: "#6b7280" }}>
        Marker colour shows the risk level and size grows with the score. Click a marker for the reasons.
        Scores are hazard indicators, not accident probabilities.
      </p>
      {demo && (
        <div style={{ background: "#fef3c7", border: "1px solid #fcd34d", padding: 8, borderRadius: 8, marginBottom: 12, fontSize: 13 }}>
          Showing demo data. Save assessments with a location to see your own roads.
        </div>
      )}
      <RoadMap roads={roads} />
    </div>
  );
}
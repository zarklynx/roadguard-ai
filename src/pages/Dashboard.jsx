import { useEffect, useMemo, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import {
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from "recharts";
import { AlertTriangle, MapPin, Users, Gauge, Lightbulb } from "lucide-react";
import { db } from "../services/firebase";
import { scoreRoads } from "../services/riskCalculator";

/* ---------- constants ---------- */
const LEVELS = ["Low", "Moderate", "High", "Critical"];
const LEVEL_COLORS = {
  Low: "#16a34a",
  Moderate: "#f59e0b",
  High: "#ea580c",
  Critical: "#dc2626",
};

// Same thresholds as riskCalculator.js
export const levelFromScore = (s) =>
  s <= 30 ? "Low" : s <= 50 ? "Moderate" : s <= 75 ? "High" : "Critical";

// Hazard type -> recommended improvement
const RECOMMENDATIONS = {
  Pothole: "Resurface the damaged stretch and schedule regular pothole repair.",
  "Broken signal": "Repair or replace the traffic signal and add a backup power supply.",
  "Dangerous turn": "Add convex mirrors, warning signs and speed breakers before the turn.",
  "Heavy traffic": "Introduce signal timing optimisation and enforce no-parking zones.",
  "Poor lighting": "Install or repair streetlights, especially near crossings and turns.",
  "Near-miss": "Add a zebra crossing, speed limit signage and enforcement cameras.",
};

/* ---------- demo data (used when Firestore is empty/unreachable) ---------- */
const DEMO_ASSESSMENTS = [
  { id: "1", roadName: "MG Road Junction", score: 82, coverage: 92, reasons: ["Broken signal", "Heavy traffic", "Near-miss"] },
  { id: "2", roadName: "Ring Road Bend", score: 77, coverage: 85, reasons: ["Dangerous turn", "Poor lighting"] },
  { id: "3", roadName: "Station Road", score: 64, coverage: 78, reasons: ["Pothole", "Heavy traffic"] },
  { id: "4", roadName: "Market Street", score: 58, coverage: 70, reasons: ["Near-miss", "Heavy traffic"] },
  { id: "5", roadName: "College Avenue", score: 44, coverage: 88, reasons: ["Poor lighting"] },
  { id: "6", roadName: "Lake View Road", score: 29, coverage: 95, reasons: [] },
  { id: "7", roadName: "Temple Street", score: 51, coverage: 60, reasons: ["Pothole"] },
];
const DEMO_REPORTS = [
  { id: "r1", type: "Pothole", severity: "High", roadName: "Station Road" },
  { id: "r2", type: "Pothole", severity: "Medium", roadName: "Temple Street" },
  { id: "r3", type: "Broken signal", severity: "High", roadName: "MG Road Junction" },
  { id: "r4", type: "Heavy traffic", severity: "Medium", roadName: "MG Road Junction" },
  { id: "r5", type: "Poor lighting", severity: "Medium", roadName: "Ring Road Bend" },
  { id: "r6", type: "Dangerous turn", severity: "High", roadName: "Ring Road Bend" },
  { id: "r7", type: "Near-miss", severity: "High", roadName: "Market Street" },
  { id: "r8", type: "Near-miss", severity: "Low", roadName: "MG Road Junction" },
];

/* ---------- small UI pieces ---------- */
const card = {
  background: "#fff",
  border: "1px solid #e5e7eb",
  borderRadius: 12,
  padding: 16,
};

function Stat({ icon: Icon, label, value, color = "#2563eb" }) {
  return (
    <div style={{ ...card, display: "flex", alignItems: "center", gap: 12 }}>
      <div style={{ background: color + "1a", color, borderRadius: 10, padding: 10, display: "flex" }}>
        <Icon size={22} />
      </div>
      <div>
        <div style={{ fontSize: 13, color: "#6b7280" }}>{label}</div>
        <div style={{ fontSize: 26, fontWeight: 700 }}>{value}</div>
      </div>
    </div>
  );
}

function LevelBadge({ level }) {
  return (
    <span
      style={{
        background: LEVEL_COLORS[level] + "22",
        color: LEVEL_COLORS[level],
        padding: "2px 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
      }}
    >
      {level}
    </span>
  );
}

/* ---------- page ---------- */
export default function Dashboard() {
  const [assessments, setAssessments] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [usingDemo, setUsingDemo] = useState(false);
  const [viewing, setViewing] = useState(null); // road whose evidence is open
  const [evidence, setEvidence] = useState([]);
  const [evLoading, setEvLoading] = useState(false);

  const openEvidence = async (road) => {
    setViewing(road);
    setEvidence([]);
    setEvLoading(true);
    try {
      const snap = await getDocs(collection(db, "assessments", road.id, "evidence"));
      setEvidence(snap.docs.map((d) => d.data()));
    } catch {
      setEvidence([]);
    } finally {
      setEvLoading(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const [aSnap, rSnap] = await Promise.all([
          getDocs(collection(db, "assessments")),
          getDocs(collection(db, "reports")),
        ]);
        const a = aSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const r = rSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (a.length === 0 && r.length === 0) throw new Error("empty");
        setAssessments(scoreRoads(a, r)); // attaches each road's complaint count
        setReports(r);
      } catch {
        setAssessments(DEMO_ASSESSMENTS);
        setReports(DEMO_REPORTS);
        setUsingDemo(true);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const stats = useMemo(() => {
    const withLevel = assessments.map((a) => ({ ...a, level: a.level || levelFromScore(a.score) }));
    const distribution = LEVELS.map((l) => ({
      name: l,
      value: withLevel.filter((a) => a.level === l).length,
    }));
    const avg = withLevel.length
      ? Math.round(withLevel.reduce((s, a) => s + a.score, 0) / withLevel.length)
      : 0;
    const topRisk = [...withLevel].sort((a, b) => b.score - a.score).slice(0, 5);

    const typeCounts = {};
    reports.forEach((r) => (typeCounts[r.type] = (typeCounts[r.type] || 0) + 1));
    const reportsByType = Object.entries(typeCounts)
      .map(([type, count]) => ({ type, count }))
      .sort((x, y) => y.count - x.count);

    // Recommendations: hazard types ranked by how often reported, plus top road's reasons
    const recs = reportsByType
      .map((r) => ({ hazard: r.type, count: r.count, text: RECOMMENDATIONS[r.type] }))
      .filter((r) => r.text)
      .slice(0, 4);

    return {
      withLevel,
      distribution,
      avg,
      topRisk,
      reportsByType,
      recs,
      critical: withLevel.filter((a) => a.level === "Critical").length,
    };
  }, [assessments, reports]);

  if (loading) return <p style={{ padding: 24 }}>Loading dashboard…</p>;

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ margin: 0 }}>RoadGuard AI Dashboard</h1>
      <p style={{ color: "#6b7280", marginTop: 4 }}>
        Road hazard risk scores (0–100). These are design-stage indicators, not accident probabilities.
      </p>
      {usingDemo && (
        <div style={{ background: "#fef3c7", border: "1px solid #fcd34d", padding: 8, borderRadius: 8, marginBottom: 12, fontSize: 13 }}>
          Showing demo data. Add assessments and reports to see live results.
        </div>
      )}

      {/* KPI row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
        <Stat icon={MapPin} label="Roads assessed" value={assessments.length} />
        <Stat icon={AlertTriangle} label="Critical roads" value={stats.critical} color={LEVEL_COLORS.Critical} />
        <Stat icon={Users} label="Pending complaints" value={reports.filter((r) => r.status !== "Inspected").length} color="#7c3aed" />
        <Stat icon={Gauge} label="Average risk score" value={stats.avg} color={LEVEL_COLORS[levelFromScore(stats.avg)]} />
      </div>

      {/* Charts */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 12, marginTop: 12 }}>
        <div style={card}>
          <h3 style={{ marginTop: 0 }}>Risk distribution</h3>
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie data={stats.distribution} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} label>
                {stats.distribution.map((d) => (
                  <Cell key={d.name} fill={LEVEL_COLORS[d.name]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12 }}>
            {LEVELS.map((l) => (
              <span key={l} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 10, height: 10, borderRadius: 2, background: LEVEL_COLORS[l] }} />
                {l}
              </span>
            ))}
          </div>
        </div>

        <div style={card}>
          <h3 style={{ marginTop: 0 }}>Complaints by hazard type</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={stats.reportsByType} layout="vertical" margin={{ left: 20 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" allowDecimals={false} />
              <YAxis type="category" dataKey="type" width={110} />
              <Tooltip />
              <Bar dataKey="count" fill="#7c3aed" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Highest-risk locations */}
      <div style={{ ...card, marginTop: 12 }}>
        <h3 style={{ marginTop: 0 }}>Highest-risk locations</h3>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: "left", color: "#6b7280", borderBottom: "1px solid #e5e7eb" }}>
              <th style={{ padding: 8 }}>#</th>
              <th>Road</th>
              <th>Score</th>
              <th>Level</th>
              <th>Data coverage</th>
              <th>Complaints</th>
              <th>Evidence</th>
              <th>Main reasons</th>
            </tr>
          </thead>
          <tbody>
            {stats.topRisk.map((r, i) => (
              <tr key={r.id} style={{ borderBottom: "1px solid #f3f4f6" }}>
                <td style={{ padding: 8 }}>{i + 1}</td>
                <td style={{ fontWeight: 600 }}>{r.roadName}</td>
                <td>{r.score}/100</td>
                <td><LevelBadge level={r.level} /></td>
                <td>{r.coverage != null ? `${r.coverage}%` : "—"}</td>
                <td>{r.communityCount ?? 0}</td>
                <td>
                  {r.evidenceCount > 0 ? (
                    <button
                      onClick={() => openEvidence(r)}
                      style={{ border: "1px solid #d1d5db", background: "#f9fafb", borderRadius: 8, padding: "2px 8px", cursor: "pointer" }}
                    >
                      {r.evidenceCount} photos
                    </button>
                  ) : "—"}
                  {r.aiSummary && (
                    <div style={{ fontSize: 11, color: r.needsReview ? "#dc2626" : "#16a34a" }}>
                      AI: {r.aiSummary.consistent}✓ {r.aiSummary.inconsistent + r.aiSummary.duplicate}⚠
                      {r.needsReview ? " · needs review" : ""}
                    </div>
                  )}
                  {r.verification && (
                    <div style={{ fontSize: 11, color: r.verification.flagged ? "#dc2626" : "#16a34a" }}>
                      {r.verification.flagged ? "⚠ location flagged" : "✓ location verified"}
                    </div>
                  )}
                </td>
                <td style={{ color: "#4b5563" }}>{(r.reasons || []).join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Evidence viewer */}
      {viewing && (
        <div
          onClick={() => setViewing(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: "#fff", borderRadius: 12, padding: 20, maxWidth: 760, width: "100%", maxHeight: "85vh", overflowY: "auto" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0 }}>Photo evidence: {viewing.roadName}</h3>
              <button onClick={() => setViewing(null)} style={{ border: 0, background: "none", fontSize: 20, cursor: "pointer" }}>×</button>
            </div>
            {evLoading ? <p>Loading…</p> : evidence.length === 0 ? <p>No photos found.</p> : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 12, marginTop: 12 }}>
                {evidence.map((ev) => (
                  <div key={ev.field}>
                    <img src={ev.photo} alt={ev.label} style={{ width: "100%", borderRadius: 8 }} />
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{ev.label}</div>
                    <div style={{ fontSize: 12, color: "#6b7280" }}>
                      {ev.answer} · {new Date(ev.capturedAt).toLocaleString()}
                    </div>
                    {ev.aiNote && (
                      <div style={{ fontSize: 12, color: ev.aiStatus === "consistent" ? "#16a34a" : ev.aiStatus === "unverified" ? "#6b7280" : "#dc2626" }}>
                        AI: {ev.aiNote}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inspection queue */}
      <div style={{ ...card, marginTop: 12 }}>
        <h3 style={{ marginTop: 0 }}>Inspection queue (pending complaints)</h3>
        {reports.filter((r) => r.status !== "Inspected").length === 0 ? (
          <p style={{ color: "#6b7280" }}>No pending complaints.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#6b7280", borderBottom: "1px solid #e5e7eb" }}>
                <th style={{ padding: 8 }}>Road</th>
                <th>Problem</th>
                <th>Severity</th>
                <th>Verification</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {reports
                .filter((r) => r.status !== "Inspected")
                .sort((a, b) => ({ High: 3, Medium: 2, Low: 1 }[b.severity] || 0) - ({ High: 3, Medium: 2, Low: 1 }[a.severity] || 0))
                .slice(0, 8)
                .map((r) => (
                  <tr key={r.id} style={{ borderBottom: "1px solid #f3f4f6" }}>
                    <td style={{ padding: 8, fontWeight: 600 }}>{r.roadName}</td>
                    <td>{r.type}</td>
                    <td>{r.severity}</td>
                    <td style={{ fontSize: 12, color: r.needsReview ? "#dc2626" : r.locationVerified ? "#16a34a" : "#6b7280" }}>
                      {r.needsReview ? "⚠ needs review" : r.locationVerified ? "✓ location + photo checked" : "—"}
                    </td>
                    <td>Pending inspection</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Recommendations */}
      <div style={{ ...card, marginTop: 12 }}>
        <h3 style={{ marginTop: 0, display: "flex", alignItems: "center", gap: 8 }}>
          <Lightbulb size={18} /> Recommended improvements (from complaints)
        </h3>
        {stats.recs.length === 0 ? (
          <p style={{ color: "#6b7280" }}>No complaints yet.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            {stats.recs.map((r) => (
              <li key={r.hazard}>
                <strong>{r.hazard}</strong> ({r.count} report{r.count > 1 ? "s" : ""}): {r.text}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
} 
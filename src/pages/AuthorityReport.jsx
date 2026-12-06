import { useEffect, useMemo, useState } from "react";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "../services/firebase";
import { scoreRoads, levelFromScore } from "../services/riskCalculator";
import { LEVEL_COLORS, STATUS, statusOf } from "../services/constants";
import { EMPTY_FILTERS, filterReports, isoDate } from "../services/filters";
import { wardOf, WARDS } from "../services/wards";
import FilterBar from "../components/FilterBar";

const MAX_PHOTO_CASES = 12; // photos are large; keep the printed report readable
const h2 = { fontSize: 18, margin: "24px 0 8px", borderBottom: "2px solid #0f172a", paddingBottom: 4 };
const th = { textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #9ca3af", fontSize: 13 };
const td = { padding: "6px 8px", borderBottom: "1px solid #e5e7eb", fontSize: 13, verticalAlign: "top" };

const tally = (list, key) => {
  const m = {};
  list.forEach((x) => { const k = key(x) || "Unknown"; m[k] = (m[k] || 0) + 1; });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
};

// Print-friendly summary for municipal officers: use the browser's Print > Save as PDF.
export default function AuthorityReport() {
  const [roads, setRoads] = useState([]);
  const [reports, setReports] = useState([]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [photos, setPhotos] = useState({}); // reportId -> { before, after }

  useEffect(() => {
    (async () => {
      try {
        const [aSnap, rSnap] = await Promise.all([getDocs(collection(db, "assessments")), getDocs(collection(db, "reports"))]);
        const a = aSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const r = rSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setRoads(scoreRoads(a, r).map((x) => ({ ...x, level: x.level || levelFromScore(x.score) })));
        setReports(r);
      } catch (err) {
        console.error(err);
        setError("Could not load data. Check your connection, inspector login and Firestore rules.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Complaints filed in the chosen period / area
  const filed = useMemo(() => filterReports(reports, { ...EMPTY_FILTERS, from: filters.from, to: filters.to, area: filters.area }), [reports, filters]);

  // Complaints resolved in the period (by resolution date)
  const resolved = useMemo(() => {
    const inArea = reports.filter((r) => statusOf(r) === STATUS.RESOLVED && (!filters.area || wardOf(r) === filters.area));
    const ms = (r) => r.resolvedAt?.toMillis?.() ?? 0;
    const from = filters.from ? new Date(filters.from + "T00:00:00").getTime() : -Infinity;
    const to = filters.to ? new Date(filters.to + "T23:59:59.999").getTime() : Infinity;
    return inArea.filter((r) => ms(r) >= from && ms(r) <= to).sort((a, b) => ms(b) - ms(a));
  }, [reports, filters]);

  const topRoads = useMemo(
    () => roads.filter((r) => (!filters.area || wardOf(r) === filters.area) && (r.level === "High" || r.level === "Critical"))
      .sort((a, b) => b.score - a.score).slice(0, 10),
    [roads, filters.area]
  );

  const avgDays = useMemo(() => {
    const days = resolved
      .map((r) => (r.resolvedAt?.toMillis?.() - r.createdAt?.toMillis?.()) / 86400000)
      .filter((d) => Number.isFinite(d) && d >= 0);
    return days.length ? (days.reduce((s, d) => s + d, 0) / days.length).toFixed(1) : null;
  }, [resolved]);

  const cases = resolved.slice(0, MAX_PHOTO_CASES);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const out = {};
      for (const r of cases) {
        if (photos[r.id]) continue;
        try {
          const snap = await getDoc(doc(db, "reportPhotos", r.id));
          out[r.id] = snap.exists() ? snap.data() : {};
        } catch { out[r.id] = {}; }
      }
      if (!cancelled && Object.keys(out).length) setPhotos((p) => ({ ...p, ...out }));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved]);

  if (loading) return <p style={{ padding: 24 }}>Loading report…</p>;

  const period = filters.from || filters.to ? `${filters.from || "start"} to ${filters.to || "today"}` : "All dates";

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif", color: "#111827" }}>
      <div className="no-print" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Report for authorities</h1>
        <button onClick={() => window.print()} style={{ padding: "8px 16px", background: "#2563eb", color: "#fff", border: 0, borderRadius: 8, cursor: "pointer" }}>
          Print / Save as PDF
        </button>
      </div>
      <FilterBar filters={filters} onChange={setFilters} show={["date", "area"]} />
      {error && <p style={{ color: "#dc2626" }}>{error}</p>}

      <h1 className="print-only" style={{ fontSize: 24, margin: "0 0 4px" }}>RoadGuard AI - Road Safety Report</h1>
      <p style={{ color: "#4b5563", margin: "4px 0" }}>
        Period: {period}{filters.area ? ` · Area: ${filters.area}` : WARDS.length ? " · All areas" : ""} · Generated {new Date().toLocaleDateString()}
      </p>

      <h2 style={h2}>Summary</h2>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <tbody>
          <tr><td style={td}>Complaints filed</td><td style={td}><b>{filed.length}</b></td>
              <td style={td}>Resolved in period</td><td style={td}><b>{resolved.length}</b></td></tr>
          <tr><td style={td}>Still open (of those filed)</td>
              <td style={td}><b>{filed.filter((r) => [STATUS.PENDING, STATUS.INSPECTED, STATUS.IN_PROGRESS].includes(statusOf(r))).length}</b></td>
              <td style={td}>Average days to resolve</td><td style={td}><b>{avgDays ?? "n/a"}</b></td></tr>
          <tr><td style={td}>High / Critical roads</td><td style={td}><b>{topRoads.length}</b></td>
              <td style={td}>Roads assessed</td><td style={td}><b>{roads.length}</b></td></tr>
        </tbody>
      </table>
      <div style={{ display: "flex", gap: 32, flexWrap: "wrap", marginTop: 12 }}>
        <div><b style={{ fontSize: 13 }}>Filed complaints by status</b>
          {tally(filed, statusOf).map(([k, n]) => <div key={k} style={{ fontSize: 13 }}>{k}: {n}</div>)}</div>
        <div><b style={{ fontSize: 13 }}>Filed complaints by problem</b>
          {tally(filed, (r) => r.type).map(([k, n]) => <div key={k} style={{ fontSize: 13 }}>{k}: {n}</div>)}</div>
        <div><b style={{ fontSize: 13 }}>Filed complaints by severity</b>
          {tally(filed, (r) => r.severity).map(([k, n]) => <div key={k} style={{ fontSize: 13 }}>{k}: {n}</div>)}</div>
      </div>

      <h2 style={h2}>Highest-risk roads</h2>
      {topRoads.length === 0 ? <p style={{ fontSize: 13 }}>No High or Critical roads in this area.</p> : (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead><tr><th style={th}>#</th><th style={th}>Road</th><th style={th}>Score</th><th style={th}>Level</th><th style={th}>Complaints</th><th style={th}>Main reasons</th></tr></thead>
          <tbody>
            {topRoads.map((r, i) => (
              <tr key={r.id} style={{ breakInside: "avoid" }}>
                <td style={td}>{i + 1}</td><td style={{ ...td, fontWeight: 600 }}>{r.roadName}{WARDS.length ? ` (${wardOf(r)})` : ""}</td>
                <td style={td}>{r.score}/100</td>
                <td style={{ ...td, color: LEVEL_COLORS[r.level], fontWeight: 600 }}>{r.level}</td>
                <td style={td}>{r.communityCount ?? 0}</td><td style={td}>{(r.reasons || []).join(", ") || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p style={{ fontSize: 12, color: "#6b7280" }}>
        Scores are road hazard indicators from inspector assessments, not accident probabilities.
      </p>

      <h2 style={h2}>Resolved complaints: before and after</h2>
      {resolved.length === 0 && <p style={{ fontSize: 13 }}>No complaints were resolved in this period.</p>}
      {cases.map((r) => {
        const p = photos[r.id];
        return (
          <div key={r.id} style={{ breakInside: "avoid", marginBottom: 16 }}>
            <div style={{ fontSize: 14 }}>
              <b>{r.roadName}</b> · {r.type} · {r.severity} severity · filed {isoDate(r.createdAt)} · resolved {isoDate(r.resolvedAt)}
            </div>
            {p === undefined ? <p style={{ fontSize: 12, color: "#6b7280" }}>Loading photos…</p> : (
              <div style={{ display: "flex", gap: 12, marginTop: 4 }}>
                {[["Before", p.before], ["After", p.after]].map(([label, src]) => (
                  <figure key={label} style={{ margin: 0, flex: 1 }}>
                    {src ? <img src={src} alt={label} style={{ width: "100%", maxHeight: 240, objectFit: "cover", borderRadius: 6 }} />
                         : <div style={{ border: "1px dashed #9ca3af", padding: 24, fontSize: 12, color: "#6b7280" }}>No photo</div>}
                    <figcaption style={{ fontSize: 12, color: "#4b5563" }}>{label}</figcaption>
                  </figure>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {resolved.length > MAX_PHOTO_CASES && (
        <p style={{ fontSize: 12, color: "#6b7280" }}>Showing the {MAX_PHOTO_CASES} most recent of {resolved.length} resolved complaints. Use the CSV export on the Dashboard for the full list.</p>
      )}
    </div>
  );
}

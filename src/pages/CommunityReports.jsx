import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../context/AuthContext";
import StatusBadge from "../components/StatusBadge";
import { HAZARD_TYPES, OPEN_STATUSES, STATUS, LEVEL_COLORS, statusOf } from "../services/constants";

const card = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, marginTop: 12 };
const input = { padding: 8, borderRadius: 8, border: "1px solid #d1d5db", boxSizing: "border-box" };
const PAGE = 20;

const Fact = ({ label, children }) => (
  <div>
    <div style={{ fontSize: 12, color: "#6b7280" }}>{label}</div>
    <div style={{ fontSize: 14 }}>{children}</div>
  </div>
);

const fmt = (ts) => (ts?.toDate ? ts.toDate().toLocaleString() : ts ? new Date(ts).toLocaleString() : "—");

// Everything a citizen may see about one complaint (photos and reporter identity stay private)
function Details({ r, assessment }) {
  const res = r.resolution;
  const [photos, setPhotos] = useState(null); // null = loading, {} = none / failed

  // Photos are fetched only when the details are opened, so the list itself stays fast
  useEffect(() => {
    let alive = true;
    getDoc(doc(db, "reportPhotos", r.id))
      .then((snap) => alive && setPhotos(snap.exists() ? snap.data() : {}))
      .catch(() => alive && setPhotos({}));
    return () => { alive = false; };
  }, [r.id]);

  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #f3f4f6" }}>
      {photos === null ? (
        <div style={{ fontSize: 13, color: "#6b7280", marginBottom: 10 }}>Loading photos…</div>
      ) : (photos.before || photos.after) && (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          {photos.before && (
            <figure style={{ margin: 0 }}>
              <img src={photos.before} alt="Reported problem" style={{ height: 180, maxWidth: "100%", borderRadius: 8 }} />
              <figcaption style={{ fontSize: 12, color: "#6b7280" }}>Reported problem</figcaption>
            </figure>
          )}
          {photos.after && (
            <figure style={{ margin: 0 }}>
              <img src={photos.after} alt="After the fix" style={{ height: 180, maxWidth: "100%", borderRadius: 8 }} />
              <figcaption style={{ fontSize: 12, color: "#16a34a" }}>After the fix</figcaption>
            </figure>
          )}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
        <Fact label="Filed">{fmt(r.createdAt)}</Fact>
        <Fact label="How often">{r.frequency || "—"}</Fact>
        <Fact label="Time of day">{r.time || "—"}</Fact>
        <Fact label="Severity">{r.severity}</Fact>
        <Fact label="Location">
          {typeof r.lat === "number" ? (
            <a
              href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=17/${r.lat}/${r.lng}`}
              target="_blank" rel="noreferrer"
            >
              {r.lat.toFixed(5)}, {r.lng.toFixed(5)}
            </a>
          ) : "—"}
        </Fact>
        <Fact label="Checks on this report">
          {r.locationVerified ? "✓ Reporter was at the spot" : "• Location not confirmed"}
          <br />
          {r.aiStatus === "consistent" ? "✓ Photo matches the problem" : r.aiStatus === "inconsistent" ? "⚠ Photo needs review" : "• Photo not machine-verified"}
        </Fact>
      </div>

      {r.description && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12, color: "#6b7280" }}>Description</div>
          <div style={{ fontSize: 14 }}>{r.description}</div>
        </div>
      )}

      {r.history?.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12, color: "#6b7280" }}>Progress</div>
          <ol style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
            {r.history.map((h, i) => (
              <li key={i}>
                <strong>{h.status}</strong> · {new Date(h.at).toLocaleString()}
                {h.note ? ` · ${h.note}` : ""}
              </li>
            ))}
          </ol>
        </div>
      )}

      {assessment && (
        <div style={{ marginTop: 10, background: "#f9fafb", borderRadius: 8, padding: 10 }}>
          <div style={{ fontSize: 12, color: "#6b7280" }}>Inspector's road assessment</div>
          <div style={{ fontSize: 14 }}>
            Risk score{" "}
            <strong style={{ color: LEVEL_COLORS[assessment.level] }}>
              {assessment.score}/100 ({assessment.level})
            </strong>
            {assessment.coverage != null && ` · data coverage ${assessment.coverage}%`}
          </div>
          {assessment.reasons?.length > 0 && (
            <div style={{ fontSize: 13, marginTop: 4 }}>
              <strong>Main reasons:</strong> {assessment.reasons.join(", ")}
            </div>
          )}
          {assessment.recommendations?.length > 0 && (
            <div style={{ fontSize: 13, marginTop: 4 }}>
              <strong>Recommended actions:</strong>
              <ul style={{ margin: "2px 0 0", paddingLeft: 18 }}>
                {assessment.recommendations.map((x) => <li key={x}>{x}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {res && (
        <div style={{ marginTop: 10, fontSize: 13, color: "#166534" }}>
          Resolved {fmt(r.resolvedAt)}
          {res.note ? ` · ${res.note}` : ""}
          {res.aiStatus === "consistent" ? " · repair confirmed by photo check" : ""}
        </div>
      )}
    </div>
  );
}

// Public list of everyone's complaints, with photos shown in the details panel. The reporter's identity is not shown.
export default function CommunityReports() {
  const { user } = useAuth();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("Open");
  const [typeFilter, setTypeFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(PAGE);
  const [assessments, setAssessments] = useState({}); // id -> assessment, for inspected reports
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    if (!user) return;
    getDocs(collection(db, "assessments"))
      .then((snap) => setAssessments(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]))))
      .catch(() => {});
    getDocs(collection(db, "reports"))
      .then((snap) => setReports(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch((err) => {
        console.error(err);
        setError("Could not load reports. Check your connection and Firebase rules.");
      })
      .finally(() => setLoading(false));
  }, [user]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const ms = (r) => r.createdAt?.toMillis?.() ?? 0;
    return reports
      .filter((r) => {
        const s = statusOf(r);
        if (s === STATUS.REJECTED) return false;
        if (statusFilter === "Open" && !OPEN_STATUSES.includes(s)) return false;
        if (statusFilter !== "Open" && statusFilter !== "All" && s !== statusFilter) return false;
        if (typeFilter !== "All" && r.type !== typeFilter) return false;
        if (q && !(r.roadName || "").toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => ms(b) - ms(a));
  }, [reports, statusFilter, typeFilter, search]);

  if (loading) return <p style={{ padding: 24 }}>Loading reports…</p>;

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: 0 }}>Community Reports</h1>
      <p style={{ color: "#6b7280" }}>
        Road problems reported by people in your area, and what has been done about them. Seeing the same problem? Use "Report it too" so inspectors know it affects many people.
      </p>
      {error && <p style={{ color: "#dc2626" }}>{error}</p>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          style={{ ...input, flex: 1, minWidth: 160 }}
          placeholder="Search by road name"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setVisible(PAGE); }}
        />
        <select style={input} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setVisible(PAGE); }}>
          {["Open", "All", STATUS.PENDING, STATUS.INSPECTED, STATUS.IN_PROGRESS, STATUS.RESOLVED].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select style={input} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setVisible(PAGE); }}>
          {["All", ...HAZARD_TYPES].map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>

      <p style={{ fontSize: 13, color: "#6b7280" }}>{rows.length} report{rows.length === 1 ? "" : "s"}</p>

      {rows.length === 0 && !error && <div style={card}>No reports match these filters.</div>}

      {rows.slice(0, visible).map((r) => {
        const last = r.history?.[r.history.length - 1];
        return (
          <div key={r.id} style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div>
                <strong>{r.type}</strong> · {r.roadName}
                <div style={{ fontSize: 13, color: "#6b7280" }}>
                  Severity {r.severity} · {r.frequency} · filed {r.createdAt?.toDate?.().toLocaleDateString() ?? "just now"}
                </div>
              </div>
              <StatusBadge status={statusOf(r)} />
            </div>
            {r.description && <p style={{ margin: "8px 0 0", color: "#374151" }}>{r.description}</p>}
            {last && last.status !== STATUS.PENDING && (
              <div style={{ fontSize: 13, color: "#4b5563", marginTop: 6 }}>
                Latest update: <strong>{last.status}</strong> on {new Date(last.at).toLocaleDateString()}
                {last.note ? ` · ${last.note}` : ""}
              </div>
            )}
            <button
              onClick={() => setOpenId(openId === r.id ? null : r.id)}
              style={{ marginTop: 8, marginRight: 12, padding: "3px 12px", border: "1px solid #d1d5db", background: "#f9fafb", borderRadius: 8, cursor: "pointer", fontSize: 13 }}
            >
              {openId === r.id ? "Hide details" : "View details"}
            </button>
            {openId === r.id && <Details r={r} assessment={r.assessmentId ? assessments[r.assessmentId] : null} />}
            {statusOf(r) !== STATUS.RESOLVED && typeof r.lat === "number" && (
              <Link
                to={`/complaint?lat=${r.lat.toFixed(6)}&lng=${r.lng.toFixed(6)}`}
                style={{ display: "inline-block", marginTop: 8, fontSize: 13 }}
              >
                Report it too
              </Link>
            )}
          </div>
        );
      })}

      {rows.length > visible && (
        <button
          onClick={() => setVisible(visible + PAGE)}
          style={{ marginTop: 16, padding: "8px 18px", border: "1px solid #d1d5db", background: "#fff", borderRadius: 8, cursor: "pointer" }}
        >
          Show more
        </button>
      )}
    </div>
  );
}

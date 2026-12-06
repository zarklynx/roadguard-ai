import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../context/AuthContext";
import StatusBadge from "../components/StatusBadge";
import { statusOf } from "../services/constants";

const card = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, marginTop: 12 };

// Citizens follow their own complaints here: Pending -> Inspected -> In Progress -> Resolved
export default function MyReports() {
  const { user } = useAuth();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [photos, setPhotos] = useState({}); // reportId -> { before, after }

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "reports"), where("uid", "==", user.uid)));
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setReports(list);
      } catch (err) {
        console.error(err);
        setError("Could not load your reports.");
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  const showPhotos = async (id) => {
    if (photos[id]) return setPhotos({ ...photos, [id]: null });
    try {
      const snap = await getDoc(doc(db, "reportPhotos", id));
      setPhotos({ ...photos, [id]: snap.exists() ? snap.data() : {} });
    } catch {
      setPhotos({ ...photos, [id]: {} });
    }
  };

  if (loading) return <p style={{ padding: 24 }}>Loading…</p>;

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: 0 }}>My Reports</h1>
      <p style={{ color: "#6b7280" }}>
        Complaints filed from this device. They stay linked to this browser, so clearing your browser data removes access to them.
      </p>
      {error && <p style={{ color: "#dc2626" }}>{error}</p>}
      {reports.length === 0 && !error && (
        <div style={card}>You have not filed any complaints yet. <Link to="/complaint">Report a problem</Link>.</div>
      )}

      {reports.map((r) => (
        <div key={r.id} style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <div>
              <strong>{r.type}</strong> · {r.roadName}
              <div style={{ fontSize: 13, color: "#6b7280" }}>
                Severity {r.severity} · filed {r.createdAt?.toDate?.().toLocaleDateString() ?? "just now"}
              </div>
            </div>
            <StatusBadge status={statusOf(r)} />
          </div>

          {r.history?.length > 0 && (
            <ol style={{ margin: "10px 0 0", paddingLeft: 18, fontSize: 13, color: "#374151", lineHeight: 1.6 }}>
              {r.history.map((h, i) => (
                <li key={i}>
                  <strong>{h.status}</strong> · {new Date(h.at).toLocaleString()}
                  {h.note ? ` · ${h.note}` : ""}
                </li>
              ))}
            </ol>
          )}

          <button
            onClick={() => showPhotos(r.id)}
            style={{ marginTop: 10, padding: "4px 12px", border: "1px solid #d1d5db", background: "#f9fafb", borderRadius: 8, cursor: "pointer", fontSize: 13 }}
          >
            {photos[r.id] ? "Hide photos" : "View photos"}
          </button>
          {photos[r.id] && (
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 10 }}>
              {photos[r.id].before && (
                <figure style={{ margin: 0 }}>
                  <img src={photos[r.id].before} alt="Reported problem" style={{ height: 150, borderRadius: 8 }} />
                  <figcaption style={{ fontSize: 12, color: "#6b7280" }}>Your photo</figcaption>
                </figure>
              )}
              {photos[r.id].after && (
                <figure style={{ margin: 0 }}>
                  <img src={photos[r.id].after} alt="After the fix" style={{ height: 150, borderRadius: 8 }} />
                  <figcaption style={{ fontSize: 12, color: "#16a34a" }}>After the fix</figcaption>
                </figure>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

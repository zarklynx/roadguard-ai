import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { arrayUnion, doc, getDoc, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../context/AuthContext";
import StatusBadge from "./StatusBadge";
import { STATUS, OPEN_STATUSES, STATUS_COLORS, SEVERITY_RANK, MAX_DISTANCE_M, statusOf } from "../services/constants";
import FilterBar from "./FilterBar";
import { EMPTY_FILTERS, filterReports } from "../services/filters";
import { exportComplaints } from "../services/exportCsv";
import { wardOf, WARDS } from "../services/wards";
import { compressImage, getPosition } from "../services/image";
import { hashPhoto } from "../services/aiDetection";
import { validateResolutionPhoto, isBlocking } from "../services/aiValidation";
import { distanceMeters } from "../services/riskCalculator";

const btn = { border: "1px solid #d1d5db", background: "#f9fafb", borderRadius: 8, padding: "2px 10px", cursor: "pointer", fontSize: 12 };
const primaryBtn = { ...btn, background: "#2563eb", color: "#fff", border: "1px solid #2563eb" };
const overlay = { position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const modal = { background: "#fff", borderRadius: 12, padding: 20, maxWidth: 760, width: "100%", maxHeight: "88vh", overflowY: "auto" };

const WARDS_ON = WARDS.length > 0;
const QUEUE_DEFAULTS = { ...EMPTY_FILTERS, status: "Open" };

// Status tabs shown above the table. "Open" = Pending + Inspected + In Progress; "All" = no status filter.
const TABS = ["Open", STATUS.PENDING, STATUS.INSPECTED, STATUS.IN_PROGRESS, STATUS.RESOLVED, STATUS.REJECTED, "All"];
const tabColor = (t) => STATUS_COLORS[t] || "#2563eb";
const EMPTY_TEXT = {
  [STATUS.RESOLVED]: "No resolved complaints yet. Inspect a complaint, then use Resolve… with an after photo.",
  [STATUS.REJECTED]: "No rejected complaints.",
  [STATUS.IN_PROGRESS]: "Nothing is in progress. Use Start work on an inspected complaint.",
  [STATUS.INSPECTED]: "No inspected complaints waiting for work.",
  [STATUS.PENDING]: "No pending complaints.",
};

/**
 * Inspector's complaint queue.
 * Lifecycle: Pending -> (inspect) Inspected -> In Progress -> Resolved, or Rejected.
 * Resolving needs an "after" photo that is validated against the original photo.
 */
export default function ComplaintQueue({ reports, roads = [], onChanged }) {
  const { user } = useAuth();
  const [filters, setFilters] = useState(QUEUE_DEFAULTS);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [photoView, setPhotoView] = useState(null); // { report, data, loading }
  const [resolving, setResolving] = useState(null);

  const rows = useMemo(() => {
    const list = filterReports(reports, filters);
    const ms = (r) => r.createdAt?.toMillis?.() ?? 0;
    return list.sort(
      (a, b) =>
        Number(b.needsReview) - Number(a.needsReview) ||
        (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0) ||
        ms(a) - ms(b)
    );
  }, [reports, filters]);

  // Counts per status for the tabs (respecting the other filters, but not the status filter itself)
  const counts = useMemo(() => {
    const base = filterReports(reports, { ...filters, status: "" });
    const c = { All: base.length, Open: 0 };
    base.forEach((r) => {
      const s = statusOf(r);
      c[s] = (c[s] || 0) + 1;
      if (OPEN_STATUSES.includes(s)) c.Open += 1;
    });
    return c;
  }, [reports, filters]);

  const activeTab = filters.status || "All";

  const entry = (status, note) => ({ status, at: new Date().toISOString(), by: user?.uid || "inspector", note: note || "" });

  const changeStatus = async (report, status, note) => {
    setBusy(report.id);
    setError("");
    try {
      await updateDoc(doc(db, "reports", report.id), { status, history: arrayUnion(entry(status, note)) });
      await onChanged?.();
    } catch (err) {
      console.error(err);
      setError("Could not update the complaint. Check your inspector permissions.");
    } finally {
      setBusy("");
    }
  };

  const reject = (report) => {
    const reason = window.prompt("Reason for rejecting this complaint (shown to the reporter):");
    if (reason === null) return;
    changeStatus(report, STATUS.REJECTED, reason || "Rejected by inspector");
  };

  const openPhotos = async (report) => {
    setPhotoView({ report, data: null, loading: true });
    try {
      const snap = await getDoc(doc(db, "reportPhotos", report.id));
      setPhotoView({ report, data: snap.exists() ? snap.data() : {}, loading: false });
    } catch {
      setPhotoView({ report, data: {}, loading: false });
    }
  };

  return (
    <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, marginTop: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h3 style={{ margin: 0 }}>Complaints</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "#6b7280" }}>
          Showing {rows.length} of {reports.length}
          <button style={btn} disabled={rows.length === 0} onClick={() => exportComplaints(rows, roads)}>Export CSV</button>
        </div>
      </div>
      {/* Status tabs with counts: Open / Pending / Inspected / In Progress / Resolved / Rejected / All */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
        {TABS.map((t) => {
          const active = activeTab === t;
          const c = tabColor(t);
          return (
            <button
              key={t}
              onClick={() => setFilters({ ...filters, status: t === "All" ? "" : t })}
              style={{
                padding: "4px 12px", borderRadius: 999, cursor: "pointer", fontSize: 13, fontWeight: 600,
                border: `1px solid ${c}`, background: active ? c : "#fff", color: active ? "#fff" : c,
              }}
            >
              {t} ({counts[t] ?? 0})
            </button>
          );
        })}
      </div>
      <p style={{ fontSize: 12, color: "#6b7280", margin: "6px 0 0" }}>
        Flow: Pending → Inspect → Inspected → Start work → In Progress → Resolve… (after photo) → Resolved. Reject is available while Pending.
      </p>

      <FilterBar filters={filters} onChange={setFilters} defaults={QUEUE_DEFAULTS} show={["type", "severity", "area", "date"]} />
      {error && <p style={{ color: "#dc2626", fontSize: 13 }}>{error}</p>}

      {rows.length === 0 ? (
        <p style={{ color: "#6b7280" }}>{EMPTY_TEXT[filters.status] || "No complaints in this view."}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, marginTop: 8 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#6b7280", borderBottom: "1px solid #e5e7eb" }}>
                <th style={{ padding: 8 }}>Road</th>
                <th>Problem</th>
                <th>Severity</th>
                {WARDS_ON && <th>Area</th>}
                <th>Filed</th>
                <th>Verification</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const s = statusOf(r);
                const isBusy = busy === r.id;
                return (
                  <tr key={r.id} style={{ borderBottom: "1px solid #f3f4f6", verticalAlign: "top" }}>
                    <td style={{ padding: 8, fontWeight: 600 }}>{r.roadName}</td>
                    <td>{r.type}</td>
                    <td>{r.severity}</td>
                    {WARDS_ON && <td>{wardOf(r)}</td>}
                    <td style={{ fontSize: 12, color: "#6b7280" }}>{r.createdAt?.toDate?.().toLocaleDateString() ?? "—"}</td>
                    <td style={{ fontSize: 12, color: r.needsReview ? "#dc2626" : r.locationVerified ? "#16a34a" : "#6b7280" }}>
                      {r.needsReview ? "⚠ needs review" : r.locationVerified ? "✓ location + photo checked" : "—"}
                      {r.aiNote && <div style={{ color: "#6b7280" }}>AI: {r.aiNote}</div>}
                    </td>
                    <td>
                      <StatusBadge status={s} />
                      {s === STATUS.RESOLVED && (
                        <div style={{ fontSize: 11, color: "#16a34a", marginTop: 2 }}>
                          {r.resolvedAt?.toDate?.().toLocaleDateString() ?? ""}
                          {r.resolution?.aiStatus === "consistent" ? " · repair confirmed by photo check" : ""}
                        </div>
                      )}
                      {s === STATUS.REJECTED && (
                        <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2, maxWidth: 160 }}>
                          {r.history?.[r.history.length - 1]?.note || ""}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button style={btn} onClick={() => openPhotos(r)}>Photos</button>
                        {s === STATUS.PENDING && (
                          <>
                            <Link to={`/inspector?report=${r.id}`} style={{ ...primaryBtn, textDecoration: "none" }}>Inspect</Link>
                            <button style={btn} disabled={isBusy} onClick={() => reject(r)}>Reject</button>
                          </>
                        )}
                        {s === STATUS.INSPECTED && (
                          <button style={primaryBtn} disabled={isBusy} onClick={() => changeStatus(r, STATUS.IN_PROGRESS, "Repair work started")}>
                            Start work
                          </button>
                        )}
                        {(s === STATUS.INSPECTED || s === STATUS.IN_PROGRESS) && (
                          <button style={primaryBtn} disabled={isBusy} onClick={() => setResolving(r)}>Resolve…</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {photoView && <PhotoModal view={photoView} onClose={() => setPhotoView(null)} />}
      {resolving && (
        <ResolveModal
          report={resolving}
          user={user}
          onClose={() => setResolving(null)}
          onDone={async () => { setResolving(null); await onChanged?.(); }}
        />
      )}
    </div>
  );
}

function PhotoModal({ view, onClose }) {
  const { report, data, loading } = view;
  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>{report.type} · {report.roadName}</h3>
          <button onClick={onClose} style={{ border: 0, background: "none", fontSize: 20, cursor: "pointer" }}>×</button>
        </div>
        {report.description && <p style={{ color: "#4b5563" }}>{report.description}</p>}
        {loading ? <p>Loading…</p> : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12, marginTop: 8 }}>
            <figure style={{ margin: 0 }}>
              {data?.before ? <img src={data.before} alt="Reported problem" style={{ width: "100%", borderRadius: 8 }} /> : <p>No photo.</p>}
              <figcaption style={{ fontSize: 12, color: "#6b7280" }}>Reported photo</figcaption>
            </figure>
            {data?.after && (
              <figure style={{ margin: 0 }}>
                <img src={data.after} alt="After the fix" style={{ width: "100%", borderRadius: 8 }} />
                <figcaption style={{ fontSize: 12, color: "#16a34a" }}>After the fix</figcaption>
              </figure>
            )}
          </div>
        )}
        {report.resolution && (
          <p style={{ fontSize: 13, color: "#4b5563" }}>
            Resolution check: {report.resolution.aiNote || "no AI note"}
            {report.resolution.overridden ? " (inspector override)" : ""}
            {report.resolution.distanceM != null ? ` · inspector was ${report.resolution.distanceM} m from the pin` : ""}
          </p>
        )}
      </div>
    </div>
  );
}

function ResolveModal({ report, user, onClose, onDone }) {
  const [after, setAfter] = useState(null); // { photo, hash }
  const [ai, setAi] = useState(null);
  const [checking, setChecking] = useState(false);
  const [override, setOverride] = useState(false);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  const onFile = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setStatus("");
    setAi(null);
    setOverride(false);
    try {
      const photo = await compressImage(file);
      const hash = await hashPhoto(photo);
      setAfter({ photo, hash });
      setChecking(true);

      const snap = await getDoc(doc(db, "reportPhotos", report.id));
      const before = snap.exists() ? snap.data() : {};
      if (before.beforeHash && before.beforeHash === hash) {
        setAi({ status: "inconsistent", note: "This is the same photo as the original complaint", source: "local", confidence: 1 });
      } else {
        const remote = before.before ? await validateResolutionPhoto(before.before, photo, report.type) : null;
        setAi(remote || { status: "unverified", note: "AI check unavailable; confirm the repair on site", source: "none" });
      }
    } catch (err) {
      console.error(err);
      setStatus("Could not read that photo.");
    } finally {
      setChecking(false);
    }
  };

  const blocked = isBlocking(ai) || ai?.source === "local";
  const canSave = after && ai && !checking && (!blocked || override);

  const save = async () => {
    setSaving(true);
    setStatus("Checking your location...");
    try {
      const here = await getPosition();
      const distance = here && typeof report.lat === "number"
        ? Math.round(distanceMeters({ lat: report.lat, lng: report.lng }, here))
        : null;
      const flagged = distance === null || distance > MAX_DISTANCE_M;

      setStatus("Saving...");
      const batch = writeBatch(db);
      batch.update(doc(db, "reports", report.id), {
        status: STATUS.RESOLVED,
        resolvedAt: serverTimestamp(),
        resolvedBy: user?.uid || "inspector",
        resolution: {
          aiStatus: ai.status, aiNote: ai.note, aiSource: ai.source || "none",
          overridden: blocked && override, distanceM: distance, locationFlagged: flagged, note,
        },
        history: arrayUnion({
          status: STATUS.RESOLVED, at: new Date().toISOString(), by: user?.uid || "inspector",
          note: note || "Problem fixed and verified with an after photo",
        }),
      });
      // set + merge (not update) so it also works for complaints that have no photo record yet
      batch.set(
        doc(db, "reportPhotos", report.id),
        { after: after.photo, afterHash: after.hash, afterCapturedAt: new Date().toISOString() },
        { merge: true }
      );
      await batch.commit();
      await onDone();
    } catch (err) {
      console.error(err);
      // Show the real reason instead of a generic message
      setStatus(
        err.code === "permission-denied"
          ? "Saving failed: Firestore rules blocked this write (inspector role or the reportPhotos rule). See the browser console."
          : `Saving failed: ${err.code || err.message}`
      );
      setSaving(false);
    }
  };

  const color = !ai ? "#6b7280" : ai.status === "consistent" ? "#16a34a" : ai.status === "inconsistent" ? "#dc2626" : "#6b7280";

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>Resolve: {report.type} · {report.roadName}</h3>
          <button onClick={onClose} style={{ border: 0, background: "none", fontSize: 20, cursor: "pointer" }}>×</button>
        </div>
        <p style={{ color: "#6b7280", fontSize: 14 }}>
          Take a new photo of the same spot after the repair. It is compared with the original complaint photo, and your location is recorded.
        </p>

        <input type="file" accept="image/*" capture="environment" onChange={onFile} />
        {after && <img src={after.photo} alt="After the fix" style={{ display: "block", maxWidth: 260, marginTop: 8, borderRadius: 8 }} />}
        {checking && <p style={{ color: "#6b7280", fontSize: 13 }}>… AI is comparing the photos</p>}
        {ai && (
          <p style={{ color, fontSize: 13, margin: "6px 0" }}>
            {ai.status === "consistent" ? "✓" : ai.status === "inconsistent" ? "⚠" : "•"} AI: {ai.note}
          </p>
        )}
        {blocked && (
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, color: "#b45309", margin: "6px 0" }}>
            <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
            I confirmed on site that the problem is fixed (this override is recorded)
          </label>
        )}

        <label style={{ display: "block", marginTop: 8, fontSize: 13 }}>Note (optional)</label>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          style={{ width: "100%", minHeight: 50, padding: 8, borderRadius: 8, border: "1px solid #d1d5db", boxSizing: "border-box" }}
        />

        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button
            onClick={save}
            disabled={!canSave || saving}
            style={{ padding: "8px 18px", background: canSave ? "#16a34a" : "#9ca3af", color: "#fff", border: 0, borderRadius: 8, cursor: canSave ? "pointer" : "not-allowed" }}
          >
            Mark as resolved
          </button>
          <button onClick={onClose} style={{ padding: "8px 18px", background: "#fff", border: "1px solid #d1d5db", borderRadius: 8, cursor: "pointer" }}>Cancel</button>
        </div>
        {status && <p style={{ color: "#4b5563", fontSize: 13 }}>{status}</p>}
      </div>
    </div>
  );
}
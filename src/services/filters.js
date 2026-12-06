import { STATUS, OPEN_STATUSES, statusOf } from "./constants";
import { levelFromScore, reportsForRoad, distanceMeters } from "./riskCalculator";
import { wardOf } from "./wards";

// "" means "any". status can also be "Open" (Pending + Inspected + In Progress).
export const EMPTY_FILTERS = { status: "", type: "", severity: "", level: "", area: "", from: "", to: "" };

const ms = (ts) => ts?.toMillis?.() ?? (ts instanceof Date ? ts.getTime() : null);

function inDateRange(ts, f) {
  const t = ms(ts);
  if (!f.from && !f.to) return true;
  if (t === null) return false; // no date: cannot be shown inside a date range
  if (f.from && t < new Date(f.from + "T00:00:00").getTime()) return false;
  if (f.to && t > new Date(f.to + "T23:59:59.999").getTime()) return false;
  return true;
}

function statusMatches(report, status) {
  const s = statusOf(report);
  if (!status) return true;
  if (status === "Open") return OPEN_STATUSES.includes(s);
  return s === status;
}

export function filterReports(reports, f) {
  return reports.filter(
    (r) =>
      statusMatches(r, f.status) &&
      (!f.type || r.type === f.type) &&
      (!f.severity || r.severity === f.severity) &&
      (!f.area || wardOf(r) === f.area) &&
      inDateRange(r.createdAt, f)
  );
}

// Roads: level / area / assessment date apply to the road itself. Status, problem type and severity
// keep a road only if at least one of its complaints matches them.
export function filterRoads(roads, f, reports) {
  const needComplaint = f.status || f.type || f.severity;
  return roads.filter((r) => {
    const level = r.level || levelFromScore(r.score);
    if (f.level && level !== f.level) return false;
    if (f.area && wardOf(r) !== f.area) return false;
    if (!inDateRange(r.createdAt, f)) return false;
    if (needComplaint) {
      const match = reportsForRoad(r, reports).some(
        (c) => statusMatches(c, f.status) && (!f.type || c.type === f.type) && (!f.severity || c.severity === f.severity)
      );
      if (!match) return false;
    }
    return true;
  });
}

// The assessed road a complaint belongs to (same name, or within 250 m), used for the risk score column
export function roadForReport(report, roads) {
  const name = (report.roadName || "").trim().toLowerCase();
  const byName = name && roads.find((r) => (r.roadName || "").trim().toLowerCase() === name);
  if (byName) return byName;
  if (typeof report.lat !== "number") return null;
  let best = null, bestD = 250;
  for (const r of roads) {
    if (typeof r.lat !== "number") continue;
    const d = distanceMeters(r, report);
    if (d <= bestD) { best = r; bestD = d; }
  }
  return best;
}

export const isoDate = (ts) => {
  const t = ms(ts);
  return t === null ? "" : new Date(t).toISOString().slice(0, 10);
};
export { STATUS };

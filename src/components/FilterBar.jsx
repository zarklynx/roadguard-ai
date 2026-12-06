import { HAZARD_TYPES, STATUS, SEVERITY_RANK } from "../services/constants";
import { WARDS, UNASSIGNED } from "../services/wards";
import { EMPTY_FILTERS } from "../services/filters";

const input = { padding: 4, borderRadius: 6, border: "1px solid #d1d5db", fontSize: 13, background: "#fff" };
const LEVELS = ["Low", "Moderate", "High", "Critical"];

/**
 * Shared filter row. `show` lists which filters to display:
 * status, type, severity, level, area, date (from + to).
 * `defaults` is what "Reset" returns to.
 */
export default function FilterBar({ filters, onChange, show, defaults = EMPTY_FILTERS }) {
  const set = (k) => (e) => onChange({ ...filters, [k]: e.target.value });
  const has = (k) => show.includes(k);
  const select = (k, label, options) => (
    <label style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 2 }}>
      {label}
      <select value={filters[k]} onChange={set(k)} style={input}>
        <option value="">All</option>
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </label>
  );
  const changed = Object.keys(defaults).some((k) => filters[k] !== defaults[k]);

  return (
    <div className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", margin: "8px 0" }}>
      {has("status") && select("status", "Status", ["Open", ...Object.values(STATUS)])}
      {has("type") && select("type", "Problem type", HAZARD_TYPES)}
      {has("severity") && select("severity", "Severity", Object.keys(SEVERITY_RANK).reverse())}
      {has("level") && select("level", "Risk level", LEVELS)}
      {has("area") && WARDS.length > 0 && select("area", "Area", [...WARDS.map((w) => w.name), UNASSIGNED])}
      {has("date") && (
        <>
          <label style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 2 }}>
            From
            <input type="date" value={filters.from} max={filters.to || undefined} onChange={set("from")} style={input} />
          </label>
          <label style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 2 }}>
            To
            <input type="date" value={filters.to} min={filters.from || undefined} onChange={set("to")} style={input} />
          </label>
        </>
      )}
      {changed && (
        <button onClick={() => onChange(defaults)} style={{ ...input, cursor: "pointer", padding: "5px 10px" }}>Reset</button>
      )}
    </div>
  );
}

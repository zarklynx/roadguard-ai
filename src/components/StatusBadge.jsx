import { STATUS_COLORS } from "../services/constants";

export default function StatusBadge({ status }) {
  const c = STATUS_COLORS[status] || "#6b7280";
  return (
    <span style={{ background: c + "22", color: c, padding: "2px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>
      {status}
    </span>
  );
}

import { NavLink } from "react-router-dom";
import { ShieldCheck } from "lucide-react";

const links = [
  { to: "/", label: "Dashboard" },
  { to: "/complaint", label: "File Complaint" },
  { to: "/inspector", label: "Inspector" },
  { to: "/map", label: "Risk Map" },
];

export default function Navbar() {
  return (
    <nav
      style={{
        display: "flex", alignItems: "center", gap: 24, padding: "12px 24px",
        background: "#0f172a", color: "#fff", flexWrap: "wrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 18 }}>
        <ShieldCheck size={22} color="#38bdf8" /> RoadGuard AI
      </div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        {links.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.to === "/"}
            style={({ isActive }) => ({
              color: isActive ? "#38bdf8" : "#cbd5e1",
              textDecoration: "none",
              fontWeight: isActive ? 600 : 400,
              borderBottom: isActive ? "2px solid #38bdf8" : "2px solid transparent",
              paddingBottom: 2,
            })}
          >
            {l.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
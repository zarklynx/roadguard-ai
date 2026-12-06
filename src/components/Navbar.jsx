import { NavLink } from "react-router-dom";
import { ShieldCheck, LogOut } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const publicLinks = [
  { to: "/", label: "Map" },
  { to: "/reports", label: "Community Reports" },
  { to: "/complaint", label: "Report a Problem" },
  { to: "/my-reports", label: "My Reports" },
];
const inspectorLinks = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/inspector", label: "Inspect" },
];

export default function Navbar() {
  const { isInspector, logout, user } = useAuth();
  const links = isInspector ? [...publicLinks, ...inspectorLinks] : [...publicLinks, { to: "/login", label: "Inspector Login" }];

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
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", flex: 1 }}>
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
      {isInspector && (
        <span style={{ fontSize: 13, color: "#94a3b8" }}>Inspector: {user?.email}</span>
      )}
      {isInspector && (
        <button
          onClick={logout}
          style={{ display: "flex", alignItems: "center", gap: 6, background: "transparent", color: "#cbd5e1", border: "1px solid #334155", borderRadius: 8, padding: "4px 10px", cursor: "pointer" }}
        >
          <LogOut size={14} /> Log out
        </button>
      )}
    </nav>
  );
}
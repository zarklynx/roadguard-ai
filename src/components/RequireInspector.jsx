import { useAuth } from "../context/AuthContext";
import Login from "../pages/Login";

// Wrap inspector-only pages. Everyone else sees the inspector login instead.
export default function RequireInspector({ children, redirectTo }) {
  const { isInspector, loading } = useAuth();
  if (loading) return <p style={{ padding: 24 }}>Loading…</p>;
  if (!isInspector) return <Login redirectTo={redirectTo} />;
  return children;
}

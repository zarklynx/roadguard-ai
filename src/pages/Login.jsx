import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const input = { width: "100%", padding: 8, borderRadius: 8, border: "1px solid #d1d5db", boxSizing: "border-box", marginTop: 4 };

// Inspector sign-in. Used on its own at /login and inline wherever an inspector page is opened while logged out.
export default function Login({ redirectTo }) {
  const { loginInspector, isInspector } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await loginInspector(email.trim(), password);
      navigate(redirectTo || "/dashboard", { replace: true });
    } catch (err) {
      // Firebase sign-in errors have codes like "auth/invalid-credential"; anything else is our own explanatory message
      setError(err.code?.startsWith("auth/") ? "Wrong email or password." : err.message);
    } finally {
      setBusy(false);
    }
  };

  if (isInspector) {
    return <p style={{ padding: 24 }}>You are signed in as an inspector.</p>;
  }

  return (
    <div style={{ maxWidth: 420, margin: "60px auto", padding: 24, textAlign: "center" }}>
      <h1>Inspector Login</h1>
      <p style={{ color: "#6b7280" }}>Only registered inspectors can assess roads and manage complaints.</p>
      <form onSubmit={submit} style={{ textAlign: "left" }}>
        <label>Email</label>
        <input style={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
        <label style={{ display: "block", marginTop: 12 }}>Password</label>
        <input style={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        <button
          type="submit"
          disabled={busy}
          style={{ marginTop: 16, width: "100%", padding: "10px 24px", background: "#2563eb", color: "#fff", border: 0, borderRadius: 10, cursor: "pointer", opacity: busy ? 0.7 : 1 }}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
        {error && <p style={{ color: "#dc2626" }}>{error}</p>}
      </form>
    </div>
  );
}

import { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import {
  onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, signOut,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "../services/firebase";

/*
 * Two kinds of users:
 *  - Citizens: signed in anonymously and automatically (no sign-up needed). Their uid lets them
 *    track their own complaints and lets the database enforce limits.
 *  - Inspectors: sign in with email + password. An account is an inspector only if a document
 *    users/{uid} with { role: "inspector" } exists. Create that document manually in the Firebase
 *    console (see README). Clients can never write to the users collection.
 */
const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

// Returns the role stored in users/{uid}, or null if that document does not exist. Throws if the read fails.
async function fetchRole(user) {
  const snap = await getDoc(doc(db, "users", user.uid));
  return snap.exists() ? snap.data().role || "citizen" : null;
}

async function roleFor(user) {
  if (!user || user.isAnonymous) return "citizen";
  try {
    return (await fetchRole(user)) || "citizen";
  } catch (err) {
    console.error("Could not read inspector role:", err);
    return "citizen";
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState("citizen");
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const signingIn = useRef(false);

  useEffect(() => {
    return onAuthStateChanged(auth, async (u) => {
      if (!u) {
        // Nobody signed in: create a silent anonymous citizen session
        if (signingIn.current) return;
        signingIn.current = true;
        try {
          await signInAnonymously(auth);
          setAuthError("");
        } catch (err) {
          console.error(err);
          setAuthError("Could not start a session. Enable Anonymous sign-in in Firebase Authentication.");
          setLoading(false);
        } finally {
          signingIn.current = false;
        }
        return;
      }
      setRole(await roleFor(u));
      setUser(u);
      setLoading(false);
    });
  }, []);

  const loginInspector = useCallback(async (email, password) => {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const uid = cred.user.uid;
    let r;
    try {
      r = await fetchRole(cred.user);
    } catch (err) {
      console.error(err);
      await signOut(auth);
      throw new Error(
        err.code === "permission-denied"
          ? "Firestore rules are blocking the role lookup. In Firebase > Firestore > Rules, publish the contents of firestore.rules."
          : `Could not read your role (${err.code || err.message}). Check that the Firestore database has been created.`
      );
    }
    if (r !== "inspector") {
      await signOut(auth);
      throw new Error(
        r === null
          ? `No inspector role found. In Firestore, create the document users/${uid} with a string field role = inspector.`
          : `Your role is "${r}", but it must be exactly "inspector" (lowercase, no spaces).`
      );
    }
    setRole(r);
    setUser(cred.user);
  }, []);

  const logout = useCallback(() => signOut(auth), []);

  const value = {
    user, role, loading, authError,
    isInspector: role === "inspector",
    loginInspector, logout,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

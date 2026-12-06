// Photo validation with a vision model, via the small proxy in /server (keeps the API key off the browser).
// If the proxy is not configured or fails, every function returns null and callers fall back
// to the in-browser COCO-SSD check in aiDetection.js.
//
// A normalised result looks like:
//   { source: "ai", status: "consistent" | "inconsistent" | "unverified",
//     authentic: "real" | "suspicious", confidence: 0..1, note: string }

import { auth } from "./firebase";

// Local development: VITE_AI_API_URL, e.g. http://localhost:8787 (or the dev plugin).
// Live site (Vercel): the serverless function in /api answers on the site's own address, so nothing to set.
const API_URL =
  import.meta.env.VITE_AI_API_URL || (import.meta.env.PROD && typeof window !== "undefined" ? window.location.origin : "");
const TIMEOUT_MS = 30000;

// A mismatch or a suspicious photo is rejected outright only when the model is this sure
export const BLOCK_CONFIDENCE = 0.8;

export const aiConfigured = () => Boolean(API_URL);

// Why the last call failed, in words an admin can act on ("" if it did not fail)
let lastError = "";
export const aiErrorDetail = () => lastError;

const explain = (status, serverMsg) => {
  if (status === 401) return "the AI server rejected your sign-in (check FIREBASE_API_KEY in server/.env)";
  if (status === 429) return "too many photo checks, wait a while and try again";
  if (status === 502) return "the AI model returned an error (check GEMINI_API_KEY and the terminal log)";
  if (status === 404) return "the AI server was reached but has no /api/validate-photo (is VITE_AI_API_URL pointing at the right server?)";
  return `the AI server said: ${serverMsg || status}`;
};

async function call(payload) {
  if (!API_URL) return null;
  lastError = "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const headers = { "Content-Type": "application/json" };
    const token = await auth.currentUser?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API_URL}/api/validate-photo`, {
      method: "POST", headers, body: JSON.stringify(payload), signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      lastError = explain(res.status, body.error);
      console.error("AI validation failed:", res.status, body.error);
      return null;
    }
    const data = await res.json();
    if (!data || !data.status) { lastError = "the AI server sent an unreadable answer"; return null; }

    const result = { source: "ai", ...data };
    // A photo that looks fake is never "consistent", even if the content matches
    if (result.authentic === "suspicious" && result.status === "consistent") {
      result.status = "inconsistent";
      result.note = `Photo looks suspicious (${result.note || "possible screenshot or stock image"})`;
    }
    return result;
  } catch (err) {
    console.error("AI validation unavailable:", err);
    lastError = err.name === "AbortError"
      ? "the AI server took too long to answer"
      : `cannot reach the AI server at ${API_URL} (is it running? does ALLOWED_ORIGIN in server/.env match ${location.origin}?)`;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Citizen complaint: does the photo show the chosen hazard, and is it a real photo?
export const validateComplaintPhoto = (image, hazardType) =>
  call({ kind: "complaint", images: [image], hazardType });

// Inspector evidence: does the photo support the answer given for this parameter?
export const validateEvidencePhoto = (image, parameter, answer) =>
  call({ kind: "assessment", images: [image], parameter, answer });

// Resolution: does the "after" photo show the same hazard repaired?
export const validateResolutionPhoto = (before, after, hazardType) =>
  call({ kind: "resolution", images: [before, after], hazardType });

// Should the user be stopped and asked to retake the photo?
export const isBlocking = (r) =>
  Boolean(r && r.source === "ai" && (r.confidence ?? 0) >= BLOCK_CONFIDENCE &&
    (r.status === "inconsistent" || r.authentic === "suspicious"));

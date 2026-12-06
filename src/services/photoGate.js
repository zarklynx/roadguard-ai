import { aiErrorDetail } from "./aiValidation";

// One rule for "may this photo be submitted?", shared by the citizen complaint form and the
// inspector assessment, so neither can be saved without the AI validating the photo.

// The basic in-browser detector can only verify a few things (vehicles, people, traffic lights).
// With no vision model configured, anything else cannot be validated by any AI. true = still
// allow it (the record is flagged for human review); false = block until the vision model is set up.
// Citizens may still file such complaints (an inspector verifies on site). Inspector evidence is the
// official record, so it is NOT accepted unless an AI can actually validate the photo.
export const ALLOW_UNVERIFIABLE = { complaint: true, answer: false };

/**
 * v: the AI verdict ({ status, source, authentic, note, unavailable }) or null when there is no photo.
 * subject: "complaint" (does it match the complaint?) or "answer" (does it support the answer given?).
 * Returns { ok, reason, pending?, retry?, basic? }.
 */
export function approvePhoto(v, subject = "complaint") {
  const target = subject === "answer" ? "the answer you selected" : "the complaint";
  if (!v) return { ok: false, reason: "Add a photo. It is checked by AI before you can submit." };
  if (v.status === "checking") return { ok: false, pending: true, reason: "AI is checking the photo…" };
  if (v.status === "duplicate") return { ok: false, reason: `${v.note || "This photo was already used"}. Take a separate, new photo on the spot.` };
  if (v.authentic === "suspicious") return { ok: false, reason: `The photo looks suspicious (${v.note}). Take a new photo on the spot.` };
  if (v.status === "consistent") return { ok: true };
  if (v.status === "inconsistent") return { ok: false, reason: `The photo does not match ${target}: ${v.note}. Retake the photo or correct the answer.` };
  if (v.unavailable) return { ok: false, retry: true, reason: `The AI check could not be completed${aiErrorDetail() ? `: ${aiErrorDetail()}` : ""}. Try again.` };
  if (v.source === "ai") return { ok: false, reason: `AI could not confirm ${target} (${v.note}). Take a clearer photo that shows it.` };
  return ALLOW_UNVERIFIABLE[subject]
    ? { ok: true, basic: true }
    : { ok: false, reason: "This photo cannot be validated: the AI vision service is not configured (set VITE_AI_API_URL), and the basic checker cannot verify this parameter." };
}

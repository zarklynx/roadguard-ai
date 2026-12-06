// Browser-based photo consistency check using a pretrained COCO-SSD model (no training, no backend).
// It checks whether a photo CONTAINS what the inspector's answer claims. It cannot prove a photo
// was taken at a given road or time, so mismatches are flagged for human review, not rejected.
//
// Install once:  npm install @tensorflow/tfjs @tensorflow-models/coco-ssd

const VEHICLE_CLASSES = ["car", "truck", "bus", "motorcycle"];
const MIN_SCORE = 0.5;

// Thresholds (number of objects visible in one photo)
const HIGH_MIN = 3;   // "High" density should show at least this many
const LOW_MAX = 3;    // "Low" density should show at most this many

// Parameters this check can verify
export const CHECKABLE = ["vehicleDensity", "pedestrianDensity", "signal"];

let modelPromise = null;

// Loaded lazily so the model only downloads when an inspector actually uploads a photo
function loadModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      await import("@tensorflow/tfjs");
      const cocoSsd = await import("@tensorflow-models/coco-ssd");
      return cocoSsd.load({ base: "lite_mobilenet_v2" });
    })().catch((err) => {
      modelPromise = null; // allow a retry next time
      throw err;
    });
  }
  return modelPromise;
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

// Returns { vehicles, people, trafficLights }
export async function analyzePhoto(dataUrl) {
  const [model, img] = await Promise.all([loadModel(), loadImage(dataUrl)]);
  const found = (await model.detect(img, 30)).filter((d) => d.score >= MIN_SCORE);
  return {
    vehicles: found.filter((d) => VEHICLE_CLASSES.includes(d.class)).length,
    people: found.filter((d) => d.class === "person").length,
    trafficLights: found.filter((d) => d.class === "traffic light").length,
  };
}

// SHA-256 of the photo, used to spot the same image reused for several parameters
export async function hashPhoto(dataUrl) {
  const bytes = new TextEncoder().encode(dataUrl);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function densityCheck(label, count, optionIndex) {
  // optionIndex: 0 = Low, 1 = Medium, 2 = High
  if (optionIndex === 2) {
    return count >= HIGH_MIN
      ? { status: "consistent", note: `${count} ${label} detected, matches "High"` }
      : { status: "inconsistent", note: `Answer is "High" but only ${count} ${label} detected` };
  }
  if (optionIndex === 1) {
    return count >= 1
      ? { status: "consistent", note: `${count} ${label} detected, matches "Medium"` }
      : { status: "inconsistent", note: `Answer is "Medium" but no ${label} detected` };
  }
  return count <= LOW_MAX
    ? { status: "consistent", note: `${count} ${label} detected, matches "Low"` }
    : { status: "inconsistent", note: `Answer is "Low" but ${count} ${label} detected` };
}

/**
 * Check a citizen complaint photo against the hazard type they chose.
 * Only some hazard types can be verified by a standard object detector.
 */
export function checkComplaint(type, counts) {
  if (!counts) return { status: "unverified", note: "No AI result available" };
  if (type === "Heavy traffic") {
    return counts.vehicles >= HIGH_MIN
      ? { status: "consistent", note: `${counts.vehicles} vehicles detected, matches heavy traffic` }
      : { status: "inconsistent", note: `Only ${counts.vehicles} vehicles detected for a heavy traffic complaint` };
  }
  if (type === "Broken signal") {
    return counts.trafficLights >= 1
      ? { status: "consistent", note: "Traffic light detected in photo (broken state cannot be verified)" }
      : { status: "inconsistent", note: "No traffic light detected for a broken signal complaint" };
  }
  return { status: "unverified", note: "AI cannot verify this hazard type; an inspector will check on site" };
}

/**
 * Compare the inspector's answer with what the model found.
 * Returns { status: "consistent" | "inconsistent" | "unverified", note }
 */
export function checkConsistency(fieldKey, optionIndex, counts) {
  if (!CHECKABLE.includes(fieldKey)) {
    return { status: "unverified", note: "AI check is not available for this parameter" };
  }
  if (!counts) return { status: "unverified", note: "No AI result available" };

  if (fieldKey === "vehicleDensity") return densityCheck("vehicles", counts.vehicles, optionIndex);
  if (fieldKey === "pedestrianDensity") return densityCheck("people", counts.people, optionIndex);

  // signal: 0 = present and working, 1 = present but faulty, 2 = no signal
  if (optionIndex === 2) {
    return counts.trafficLights === 0
      ? { status: "consistent", note: "No traffic light detected, matches \"No signal\"" }
      : { status: "inconsistent", note: "Traffic light detected but answer says \"No signal\"" };
  }
  return counts.trafficLights >= 1
    ? { status: "consistent", note: "Traffic light detected in photo (working state cannot be verified)" }
    : { status: "inconsistent", note: "No traffic light detected in photo" };
}
// RoadGuard AI - road hazard risk calculator
// NOTE: weights and thresholds are initial design choices, NOT validated accident probabilities.
// The output is a "road hazard risk score", not a chance of an accident.

export const WEIGHTS = {
  road: 15,
  traffic: 20,
  safety: 15,
  visibility: 15,
  history: 20,
  location: 5,
  weather: 10,
};

export const CATEGORY_LABELS = {
  road: "Road condition",
  traffic: "Traffic and congestion",
  safety: "Safety infrastructure",
  visibility: "Visibility and road design",
  history: "Accident and near-miss history",
  location: "Location factors",
  weather: "Weather and time",
};

// Each option has a rating 0 (no risk) to 5 (severe).
// `reason` is shown when the rating is 3 or more; `fix` is the matching recommendation.
export const FIELDS = [
  {
    key: "roadWidth", label: "Road width", category: "road",
    options: [["Wide (4+ lanes / divided)", 0], ["Medium (2-3 lanes)", 2], ["Narrow (single lane)", 4]],
    reason: "Narrow road", fix: "Widen the carriageway or enforce one-way flow.",
  },
  {
    key: "surface", label: "Road surface condition", category: "road",
    options: [["Good", 0], ["Fair", 2], ["Poor / damaged", 5]],
    reason: "Poor road surface", fix: "Resurface the damaged road.",
  },
  {
    key: "potholes", label: "Potholes", category: "road",
    options: [["None", 0], ["A few", 3], ["Many", 5]],
    reason: "Potholes present", fix: "Fill and repair potholes; schedule regular inspections.",
  },
  {
    key: "vehicleDensity", label: "Vehicle density", category: "traffic",
    options: [["Low", 1], ["Medium", 3], ["High", 5]],
    reason: "High vehicle density", fix: "Introduce traffic management and speed limits.",
  },
  {
    key: "pedestrianDensity", label: "Pedestrian density", category: "traffic",
    options: [["Low", 1], ["Medium", 3], ["High", 5]],
    reason: "Heavy pedestrian activity", fix: "Add footpaths, pedestrian refuges and crossings.",
  },
  {
    key: "congestion", label: "Traffic congestion", category: "traffic",
    options: [["Free flow", 0], ["Occasional", 2], ["Frequent / heavy", 5]],
    reason: "Heavy congestion", fix: "Optimise signal timing and enforce no-parking zones.",
  },
  {
    key: "signal", label: "Traffic signal", category: "safety",
    options: [["Present and working", 0], ["Present but faulty", 5], ["No signal", 3]],
    reason: "Missing or faulty traffic signal", fix: "Repair or install a traffic signal with backup power.",
  },
  {
    key: "zebra", label: "Zebra crossing", category: "safety",
    options: [["Present and visible", 0], ["Faded", 3], ["Absent", 5]],
    reason: "No clear zebra crossing", fix: "Paint a visible zebra crossing with warning signs.",
  },
  {
    key: "streetlights", label: "Streetlights", category: "safety",
    options: [["Working", 0], ["Partially working", 3], ["None / not working", 5]],
    reason: "Poor street lighting", fix: "Install or repair streetlights, especially at turns and crossings.",
  },
  {
    key: "blindTurns", label: "Blind turns", category: "visibility",
    options: [["None", 0], ["One", 3], ["Several", 5]],
    reason: "Blind turns", fix: "Add convex mirrors, warning signs and speed breakers before turns.",
  },
  {
    key: "visibility", label: "General visibility", category: "visibility",
    options: [["Good", 0], ["Moderate", 2], ["Poor (obstructions)", 5]],
    reason: "Poor visibility", fix: "Clear roadside obstructions and improve signage.",
  },
  {
    key: "illegalParking", label: "Illegal parking", category: "location",
    options: [["None", 0], ["Some", 3], ["Heavy", 5]],
    reason: "Illegal parking", fix: "Enforce no-parking rules and provide designated parking.",
  },
  {
    key: "previousAccidents", noPhoto: true, label: "Previous accidents (last year)", category: "history",
    options: [["None", 0], ["1-2", 2], ["3-5", 4], ["6 or more", 5]],
    reason: "History of accidents", fix: "Conduct a safety audit and add speed control measures.",
  },
  {
    key: "nearMiss", noPhoto: true, label: "Near-miss incidents", category: "history",
    options: [["None", 0], ["Rare", 2], ["Frequent", 5]],
    reason: "Frequent near-miss incidents", fix: "Add speed limit signage, rumble strips and enforcement cameras.",
  },
  {
    key: "weather", label: "Weather", category: "weather",
    options: [["Clear", 0], ["Rain", 3], ["Fog / storm", 5]],
    reason: "Adverse weather", fix: "Add reflective markings and weather warning signs.",
  },
  {
    key: "timeOfDay", noPhoto: true, label: "Time of day", category: "weather",
    options: [["Daytime", 0], ["Peak hours", 3], ["Night", 4]],
    reason: "Risky time of day", fix: "Improve lighting and add reflective road studs.",
  },
];

// Parameters that cannot be proven by a photo (history, timing). They are answered without a photo
// and are never sent to the AI photo check. FIELDS marks them with `noPhoto: true`.

/**
 * Which parameters an inspector must assess for each complaint type.
 *  primary: the parameters the complaint is about; they must be answered AND photographed (AI-validated)
 *  related: conditions that make this hazard more dangerous; recommended, optional
 */
export const HAZARD_PARAMETERS = {
  "Pothole": {
    primary: ["potholes", "surface"],
    related: ["roadWidth", "vehicleDensity", "weather", "streetlights"],
  },
  "Broken signal": {
    primary: ["signal"],
    related: ["zebra", "congestion", "vehicleDensity", "pedestrianDensity", "timeOfDay"],
  },
  "Poor lighting": {
    primary: ["streetlights"],
    related: ["visibility", "blindTurns", "zebra", "pedestrianDensity", "timeOfDay"],
  },
  "Dangerous turn": {
    primary: ["blindTurns", "visibility"],
    related: ["roadWidth", "surface", "streetlights", "vehicleDensity", "nearMiss"],
  },
  "Heavy traffic": {
    primary: ["congestion", "vehicleDensity"],
    related: ["illegalParking", "signal", "pedestrianDensity", "roadWidth", "timeOfDay"],
  },
  "Near-miss": {
    primary: ["nearMiss"],
    related: ["vehicleDensity", "pedestrianDensity", "zebra", "signal", "visibility", "blindTurns"],
  },
};

/* ---------------- Community feedback ---------------- */

// Which road parameter each community hazard type feeds into
const REPORT_FIELD = {
  "Pothole": "potholes",
  "Broken signal": "signal",
  "Dangerous turn": "blindTurns",
  "Heavy traffic": "congestion",
  "Poor lighting": "streetlights",
  "Near-miss": "nearMiss",
};
const SEVERITY_W = { Low: 1, Medium: 2, High: 3 };
const FREQUENCY_W = { Rarely: 0.5, Sometimes: 1, Daily: 1.5 };

// Turn a list of reports into a 0-5 rating per road parameter
function communityRatings(reports) {
  const sums = {};
  for (const r of reports) {
    const key = REPORT_FIELD[r.type];
    if (!key) continue;
    sums[key] = (sums[key] || 0) + (SEVERITY_W[r.severity] || 2) * (FREQUENCY_W[r.frequency] || 1);
  }
  const out = {};
  for (const [k, v] of Object.entries(sums)) out[k] = Math.min(5, Math.round(v));
  return out;
}

const norm = (s) => (s || "").trim().toLowerCase();

export function distanceMeters(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Reports belonging to a road: same name, or within 250 m
export function reportsForRoad(road, reports) {
  return reports.filter((r) => {
    if (norm(r.roadName) && norm(r.roadName) === norm(road.roadName)) return true;
    const ok = [road.lat, road.lng, r.lat, r.lng].every((n) => typeof n === "number");
    return ok && distanceMeters(road, r) <= 250;
  });
}

/**
 * Prepare assessed roads for display.
 * - Keeps only the LATEST assessment per road (re-inspecting a road replaces its old marker/row).
 * - Attaches the number of complaints that belong to each road.
 * The score itself always comes from the inspector's assessment; complaints feed the inspection queue.
 */
export function scoreRoads(assessments, reports) {
  const time = (a) => a.createdAt?.toMillis?.() ?? 0;
  const latest = new Map();
  for (const a of [...assessments].sort((x, y) => time(y) - time(x))) {
    const key = norm(a.roadName) || a.id;
    if (!latest.has(key)) latest.set(key, { ...a, assessmentCount: 1 });
    else latest.get(key).assessmentCount += 1;
  }
  return [...latest.values()].map((a) => ({
    ...a,
    communityCount: reportsForRoad(a, reports).length,
  }));
}

export function levelFromScore(score) {
  if (score <= 30) return "Low";
  if (score <= 50) return "Moderate";
  if (score <= 75) return "High";
  return "Critical";
}

/**
 * inputs: { [fieldKey]: optionIndex | "" | undefined }  ("" / undefined = unknown)
 * Returns score, level, coverage, per-category ratings, reasons, recommendations.
 */
export function calculateRisk(inputs, reports = []) {
  const community = communityRatings(reports);
  const answered = []; // { field, rating, fromCommunity }
  for (const field of FIELDS) {
    const v = inputs?.[field.key];
    let rating = null;
    if (v !== "" && v !== undefined && v !== null) {
      const option = field.options[Number(v)];
      if (option) rating = option[1];
    }
    // Community evidence replaces the rating only if it is higher (no double counting)
    const c = community[field.key];
    let fromCommunity = false;
    if (c !== undefined && (rating === null || c > rating)) {
      rating = c;
      fromCommunity = true;
    }
    if (rating !== null) answered.push({ field, rating, fromCommunity });
  }

  // Category rating = average of answered fields in that category (unknown if none)
  const categories = {};
  for (const cat of Object.keys(WEIGHTS)) {
    const items = answered.filter((a) => a.field.category === cat);
    categories[cat] = items.length
      ? items.reduce((s, a) => s + a.rating, 0) / items.length
      : null;
  }

  // Score = sum(W * R/5) normalised over the weights that are known
  let weighted = 0;
  let knownWeight = 0;
  for (const [cat, w] of Object.entries(WEIGHTS)) {
    if (categories[cat] === null) continue;
    weighted += w * (categories[cat] / 5);
    knownWeight += w;
  }
  const score = knownWeight ? Math.round((weighted / knownWeight) * 100) : 0;

  // Reasons: each factor counted once, ranked by impact (weight x rating)
  const flagged = answered
    .filter((a) => a.rating >= 3)
    .sort((a, b) => WEIGHTS[b.field.category] * b.rating - WEIGHTS[a.field.category] * a.rating);

  return {
    score,
    level: levelFromScore(score),
    coverage: Math.round((answered.length / FIELDS.length) * 100),
    categories,
    reasons: flagged
      .slice(0, 5)
      .map((a) => a.field.reason + (a.fromCommunity ? " (community reported)" : "")),
    recommendations: flagged.slice(0, 5).map((a) => a.field.fix),
  };
}
import { addDoc, collection } from "firebase/firestore";
import { db } from "./firebase";

// Development helper: run `seed()` from the browser console while signed in as an inspector.
const roads = [
  { roadName: "MG Road Junction", lat: 12.9756, lng: 77.6068, score: 82, level: "Critical", coverage: 92, reasons: ["Missing or faulty traffic signal", "Heavy congestion"] },
  { roadName: "Ring Road Bend", lat: 12.9352, lng: 77.6245, score: 77, level: "Critical", coverage: 85, reasons: ["Blind turns", "Poor street lighting"] },
  { roadName: "Station Road", lat: 12.9784, lng: 77.5713, score: 64, level: "High", coverage: 78, reasons: ["Potholes present"] },
  { roadName: "College Avenue", lat: 12.9141, lng: 77.6101, score: 44, level: "Moderate", coverage: 88, reasons: ["Poor street lighting"] },
  { roadName: "Lake View Road", lat: 12.9500, lng: 77.5900, score: 25, level: "Low", coverage: 95, reasons: [] },
];
const reports = [
  { type: "Pothole", severity: "High", roadName: "Station Road", lat: 12.9786, lng: 77.5715, status: "Pending" },
  { type: "Broken signal", severity: "High", roadName: "MG Road Junction", lat: 12.9757, lng: 77.6069, status: "Inspected" },
  { type: "Poor lighting", severity: "Medium", roadName: "Ring Road Bend", lat: 12.9353, lng: 77.6246, status: "In Progress" },
  { type: "Near-miss", severity: "High", roadName: "MG Road Junction", lat: 12.9755, lng: 77.6066, status: "Resolved" },
];

export async function seed() {
  for (const r of roads) await addDoc(collection(db, "assessments"), { ...r, createdAt: new Date() });
  for (const r of reports) await addDoc(collection(db, "reports"), { ...r, uid: "seed", createdAt: new Date(), history: [] });
  console.log("Seeded");
}

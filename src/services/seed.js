import { addDoc, collection } from "firebase/firestore";
import { db } from "./firebase";

const roads = [
  { roadName: "MG Road Junction", lat: 12.9756, lng: 77.6068, score: 82, coverage: 92, reasons: ["Missing or faulty traffic signal", "Heavy congestion"] },
  { roadName: "Ring Road Bend", lat: 12.9352, lng: 77.6245, score: 77, coverage: 85, reasons: ["Blind turns", "Poor street lighting"] },
  { roadName: "Station Road", lat: 12.9784, lng: 77.5713, score: 64, coverage: 78, reasons: ["Potholes present"] },
  { roadName: "College Avenue", lat: 12.9141, lng: 77.6101, score: 44, coverage: 88, reasons: ["Poor street lighting"] },
  { roadName: "Lake View Road", lat: 12.9500, lng: 77.5900, score: 25, coverage: 95, reasons: [] },
];
const reports = [
  { type: "Pothole", severity: "High", roadName: "Station Road" },
  { type: "Broken signal", severity: "High", roadName: "MG Road Junction" },
  { type: "Poor lighting", severity: "Medium", roadName: "Ring Road Bend" },
  { type: "Near-miss", severity: "High", roadName: "MG Road Junction" },
];

export async function seed() {
  for (const r of roads) await addDoc(collection(db, "assessments"), r);
  for (const r of reports) await addDoc(collection(db, "reports"), r);
  console.log("Seeded");
}
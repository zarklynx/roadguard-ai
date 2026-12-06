import { useState } from "react";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { db } from "../services/firebase";

// Fix Leaflet's default marker icon under Vite
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
const pin = L.icon({ iconUrl: markerIcon, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41] });

const TYPES = ["Pothole", "Broken signal", "Dangerous turn", "Heavy traffic", "Poor lighting", "Near-miss"];
const SEVERITY = ["Low", "Medium", "High"];
const FREQUENCY = ["Rarely", "Sometimes", "Daily"];
const TIMES = ["Morning", "Afternoon", "Evening", "Night"];

const card = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, marginTop: 12 };
const input = { width: "100%", padding: 8, borderRadius: 8, border: "1px solid #d1d5db", boxSizing: "border-box" };

function ClickToPlace({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

// Shrink the photo so it fits comfortably inside a Firestore document (1 MB limit)
function compressImage(file, maxSize = 800) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.6));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

export default function CommunityReports() {
  const [form, setForm] = useState({
    roadName: "", type: TYPES[0], severity: "Medium", frequency: "Sometimes", time: "Morning", description: "",
  });
  const [pos, setPos] = useState(null); // [lat, lng]
  const [photo, setPhoto] = useState(null);
  const [status, setStatus] = useState("");
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const useMyLocation = () => {
    if (!navigator.geolocation) return setStatus("Geolocation not supported in this browser.");
    navigator.geolocation.getCurrentPosition(
      (p) => { setPos([p.coords.latitude, p.coords.longitude]); setStatus(""); },
      () => setStatus("Could not get your location. Tap the map to place the pin instead.")
    );
  };

  const onPhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return setPhoto(null);
    try { setPhoto(await compressImage(file)); } catch { setStatus("Could not read that image."); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.roadName.trim()) return setStatus("Please enter the road name.");
    if (!pos) return setStatus("Please set the location (use my location or tap the map).");
    setStatus("Submitting...");
    try {
      await addDoc(collection(db, "reports"), {
        ...form,
        roadName: form.roadName.trim(),
        lat: pos[0],
        lng: pos[1],
        photo: photo || null,
        createdAt: serverTimestamp(),
      });
      setStatus("Thank you! Your report was submitted.");
      setForm({ ...form, description: "" });
      setPhoto(null);
    } catch (err) {
      console.error(err);
      setStatus("Submit failed. Check your Firebase config and rules.");
    }
  };

  const Select = ({ label, k, options }) => (
    <div>
      <label style={{ fontSize: 13, color: "#374151" }}>{label}</label>
      <select style={input} value={form[k]} onChange={set(k)}>
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  );

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ margin: 0 }}>Report a Road Hazard</h1>
      <p style={{ color: "#6b7280" }}>Help make your road safer. Reports from regular road users feed into the risk analysis.</p>

      <form onSubmit={submit}>
        <div style={card}>
          <label>Road name</label>
          <input style={input} value={form.roadName} onChange={set("roadName")} placeholder="e.g. Station Road" />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginTop: 12 }}>
            <Select label="What is the problem?" k="type" options={TYPES} />
            <Select label="Severity" k="severity" options={SEVERITY} />
            <Select label="How often does it happen?" k="frequency" options={FREQUENCY} />
            <Select label="Time of day" k="time" options={TIMES} />
          </div>
          <label style={{ display: "block", marginTop: 12 }}>Description (optional)</label>
          <textarea style={{ ...input, minHeight: 70 }} value={form.description} onChange={set("description")} placeholder="Describe what you saw..." />
          <label style={{ display: "block", marginTop: 12 }}>Photo (optional)</label>
          <input type="file" accept="image/*" onChange={onPhoto} />
          {photo && <img src={photo} alt="preview" style={{ display: "block", maxWidth: 200, marginTop: 8, borderRadius: 8 }} />}
        </div>

        <div style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <strong>Location: tap the map to drop a pin</strong>
            <button type="button" onClick={useMyLocation} style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}>
              Use my location
            </button>
          </div>
          <MapContainer key={pos ? pos.join() : "init"} center={pos || [12.9716, 77.5946]} zoom={pos ? 15 : 12} style={{ height: 320, borderRadius: 10 }}>
            <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <ClickToPlace onPick={(lat, lng) => setPos([lat, lng])} />
            {pos && <Marker position={pos} icon={pin} />}
          </MapContainer>
          {pos && <small style={{ color: "#6b7280" }}>Selected: {pos[0].toFixed(5)}, {pos[1].toFixed(5)}</small>}
        </div>

        <button type="submit" style={{ marginTop: 16, padding: "12px 24px", background: "#2563eb", color: "#fff", border: 0, borderRadius: 10, fontSize: 16, cursor: "pointer" }}>
          Submit report
        </button>
        {status && <p style={{ color: "#4b5563" }}>{status}</p>}
      </form>
    </div>
  );
}

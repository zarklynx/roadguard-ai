import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from "react-leaflet";
import { useEffect } from "react";
import "leaflet/dist/leaflet.css";

export const LEVEL_COLORS = {
  Low: "#16a34a",
  Moderate: "#f59e0b",
  High: "#ea580c",
  Critical: "#dc2626",
};

const levelFromScore = (s) =>
  s <= 30 ? "Low" : s <= 50 ? "Moderate" : s <= 75 ? "High" : "Critical";

// Fit the map to all markers whenever the data changes
function FitBounds({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) return map.setView(points[0], 14);
    map.fitBounds(points, { padding: [40, 40] });
  }, [points, map]);
  return null;
}

/**
 * roads: [{ id, roadName, lat, lng, score, level?, coverage?, reasons? }]
 */
export default function RoadMap({ roads, height = 520 }) {
  const valid = roads.filter((r) => typeof r.lat === "number" && typeof r.lng === "number");
  const points = valid.map((r) => [r.lat, r.lng]);
  const center = points[0] || [20.5937, 78.9629]; // India

  return (
    <div style={{ position: "relative" }}>
      <MapContainer center={center} zoom={12} style={{ height, width: "100%", borderRadius: 12 }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitBounds points={points} />
        {valid.map((r) => {
          const level = r.level || levelFromScore(r.score);
          const color = LEVEL_COLORS[level];
          return (
            <CircleMarker
              key={r.id}
              center={[r.lat, r.lng]}
              radius={10 + r.score / 12}
              pathOptions={{ color, fillColor: color, fillOpacity: 0.55, weight: 2 }}
            >
              <Popup>
                <strong>{r.roadName}</strong>
                <br />
                Hazard risk score: {r.score}/100 ({level})
                {r.coverage != null && <><br />Data coverage: {r.coverage}%</>}
                {r.communityCount > 0 && <><br />Complaints: {r.communityCount}</>}
                {r.reasons?.length > 0 && (
                  <ul style={{ margin: "6px 0 0", paddingLeft: 16 }}>
                    {r.reasons.map((x) => <li key={x}>{x}</li>)}
                  </ul>
                )}
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

      {/* Legend */}
      <div style={{
        position: "absolute", bottom: 16, left: 16, zIndex: 1000, background: "#fff",
        padding: "8px 12px", borderRadius: 8, boxShadow: "0 1px 4px rgba(0,0,0,.3)", fontSize: 12,
      }}>
        {Object.entries(LEVEL_COLORS).map(([name, c]) => (
          <div key={name} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: c }} />
            {name}
          </div>
        ))}
      </div>
    </div>
  );
}
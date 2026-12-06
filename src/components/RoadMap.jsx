import { MapContainer, TileLayer, CircleMarker, Marker, Popup, useMap, useMapEvents } from "react-leaflet";
import { useEffect } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { LEVEL_COLORS, STATUS_COLORS, statusOf } from "../services/constants";
import { levelFromScore } from "../services/riskCalculator";

const pin = L.icon({ iconUrl: markerIcon, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41] });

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

function ClickToPick({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

const isNum = (n) => typeof n === "number" && !Number.isNaN(n);

/**
 * roads:      [{ id, roadName, lat, lng, score, level?, coverage?, reasons? }]   (inspector assessments)
 * complaints: [{ id, roadName, lat, lng, type, severity, status }]                (citizen reports)
 * onPick(lat, lng): when given, tapping the map drops a pin (used for "report a problem here")
 * picked: [lat, lng] currently dropped pin
 */
export default function RoadMap({ roads = [], complaints = [], onPick, picked, height = 520 }) {
  const validRoads = roads.filter((r) => isNum(r.lat) && isNum(r.lng));
  const validComplaints = complaints.filter((c) => isNum(c.lat) && isNum(c.lng));
  const points = [...validRoads, ...validComplaints].map((r) => [r.lat, r.lng]);
  const center = points[0] || [20.5937, 78.9629]; // India

  return (
    <div style={{ position: "relative" }}>
      <MapContainer center={center} zoom={12} style={{ height, width: "100%", borderRadius: 12 }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitBounds points={points} />
        {onPick && <ClickToPick onPick={onPick} />}

        {validRoads.map((r) => {
          const level = r.level || levelFromScore(r.score);
          const color = LEVEL_COLORS[level];
          return (
            <CircleMarker
              key={`road-${r.id}`}
              center={[r.lat, r.lng]}
              radius={10 + r.score / 12}
              pathOptions={{ color, fillColor: color, fillOpacity: 0.45, weight: 2 }}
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

        {validComplaints.map((c) => {
          const st = statusOf(c);
          const color = STATUS_COLORS[st] || "#6b7280";
          return (
            <CircleMarker
              key={`rep-${c.id}`}
              center={[c.lat, c.lng]}
              radius={7}
              pathOptions={{ color: "#111827", weight: 1.5, fillColor: color, fillOpacity: 0.95 }}
            >
              <Popup>
                <strong>{c.type}</strong>
                <br />
                {c.roadName}
                <br />
                Severity: {c.severity} · Status: <strong style={{ color }}>{st}</strong>
              </Popup>
            </CircleMarker>
          );
        })}

        {picked && <Marker position={picked} icon={pin} />}
      </MapContainer>

      {/* Legend */}
      <div style={{
        position: "absolute", bottom: 16, left: 16, zIndex: 1000, background: "#fff",
        padding: "8px 12px", borderRadius: 8, boxShadow: "0 1px 4px rgba(0,0,0,.3)", fontSize: 12,
      }}>
        {validRoads.length > 0 && (
          <>
            <div style={{ fontWeight: 600, marginBottom: 2 }}>Road risk</div>
            {Object.entries(LEVEL_COLORS).map(([name, c]) => (
              <div key={name} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: c, opacity: 0.7 }} />
                {name}
              </div>
            ))}
          </>
        )}
        {validComplaints.length > 0 && (
          <>
            <div style={{ fontWeight: 600, margin: "6px 0 2px" }}>Complaint status</div>
            {Object.entries(STATUS_COLORS).filter(([n]) => n !== "Rejected").map(([name, c]) => (
              <div key={name} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 9, height: 9, borderRadius: "50%", background: c, border: "1.5px solid #111827" }} />
                {name}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

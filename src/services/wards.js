// Ward / zone list used for the "Area" filter and for the authority report.
//
// Each ward is a polygon of [lat, lng] points (get the boundaries from your municipal
// corporation's open-data portal, or trace them in https://geojson.io and swap the
// coordinates to [lat, lng]). A complaint or road belongs to the ward whose polygon
// contains its coordinates. Anything outside every polygon is shown as "Unassigned".
//
// Example (replace with real wards):
//   { id: "w01", name: "Ward 1 - Central", polygon: [[12.97, 77.59], [12.97, 77.62], [12.99, 77.62], [12.99, 77.59]] },
//
// While this list is empty, the Area filter is hidden.
export const WARDS = [];

export const UNASSIGNED = "Unassigned";

// Ray-casting point-in-polygon test
function inside(lat, lng, polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i];
    const [yj, xj] = polygon[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// Returns the ward name for anything with numeric lat/lng, or UNASSIGNED
export function wardOf(item) {
  if (!item || typeof item.lat !== "number" || typeof item.lng !== "number") return UNASSIGNED;
  const w = WARDS.find((ward) => inside(item.lat, item.lng, ward.polygon));
  return w ? w.name : UNASSIGNED;
}

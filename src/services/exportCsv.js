import { isoDate, roadForReport } from "./filters";
import { statusOf } from "./constants";
import { levelFromScore } from "./riskCalculator";
import { wardOf } from "./wards";

function cell(v) {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Stop spreadsheet apps from running user-typed text as a formula
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers, rows) {
  return [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

export function downloadCsv(filename, csv) {
  // BOM so Excel reads UTF-8 (local-language road names) correctly
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stamp = () => new Date().toISOString().slice(0, 10);

export function exportComplaints(reports, roads) {
  const rows = reports.map((r) => {
    const road = roadForReport(r, roads);
    return [
      r.roadName, r.type, r.severity, statusOf(r), isoDate(r.createdAt), isoDate(r.resolvedAt),
      road ? road.score : "", road ? road.level || levelFromScore(road.score) : "",
      wardOf(r), r.lat, r.lng, r.description,
    ];
  });
  downloadCsv(
    `complaints-${stamp()}.csv`,
    toCsv(
      ["Road", "Problem", "Severity", "Status", "Filed", "Resolved", "Road risk score", "Road risk level", "Area", "Latitude", "Longitude", "Description"],
      rows
    )
  );
}

export function exportRoads(roads) {
  const rows = roads.map((r) => [
    r.roadName, r.score, r.level || levelFromScore(r.score), r.coverage, r.communityCount ?? 0,
    isoDate(r.createdAt), wardOf(r), r.lat, r.lng, (r.reasons || []).join("; "),
  ]);
  downloadCsv(
    `road-risk-${stamp()}.csv`,
    toCsv(["Road", "Risk score", "Level", "Data coverage %", "Complaints", "Assessed", "Area", "Latitude", "Longitude", "Main reasons"], rows)
  );
}

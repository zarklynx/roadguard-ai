// Shared constants so colours, statuses and hazard types are defined in one place.

export const LEVEL_COLORS = {
  Low: "#16a34a",
  Moderate: "#f59e0b",
  High: "#ea580c",
  Critical: "#dc2626",
};

export const HAZARD_TYPES = ["Pothole", "Broken signal", "Dangerous turn", "Heavy traffic", "Poor lighting", "Near-miss"];

// Complaint lifecycle: Pending -> Inspected -> In Progress -> Resolved   (or Rejected at any open stage)
export const STATUS = {
  PENDING: "Pending",
  INSPECTED: "Inspected",
  IN_PROGRESS: "In Progress",
  RESOLVED: "Resolved",
  REJECTED: "Rejected",
};
export const OPEN_STATUSES = [STATUS.PENDING, STATUS.INSPECTED, STATUS.IN_PROGRESS];

export const STATUS_COLORS = {
  Pending: "#7c3aed",
  Inspected: "#2563eb",
  "In Progress": "#0891b2",
  Resolved: "#16a34a",
  Rejected: "#6b7280",
};

// Old complaints saved before the lifecycle existed have no status
export const statusOf = (report) => report?.status || STATUS.PENDING;

export const SEVERITY_RANK = { High: 3, Medium: 2, Low: 1 };

// Inspector / reporter must be this close to the pin, otherwise the record is flagged
export const MAX_DISTANCE_M = 500;


import { inferBarangay } from "./geo.js";

export const REPORT_STATUS = {
  SUBMITTED: "submitted",
  PENDING_VERIFICATION: "pending_verification",
  VERIFIED: "verified",
  FORWARDED: "forwarded",
  RESOLVED: "resolved",
  DISMISSED: "dismissed",
};

export function isReportActive(status) {
  return status !== REPORT_STATUS.RESOLVED && status !== REPORT_STATUS.DISMISSED;
}

export const MATCH_STATUS = {
  PENDING: "pending",
  PENDING_VERIFICATION: "pending_verification",
  CONFIRMED: "confirmed",
  NEEDS_REVIEW: "needs_review",
};

export function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value.toDate === "function") return value.toDate();
  if (typeof value === "number") return new Date(value);
  if (typeof value.seconds === "number") return new Date(value.seconds * 1000);
  return null;
}

export function relativeTime(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) return "Just now";
  const diffMin = Math.max(0, Math.round((now - date.getTime()) / 60000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin} min ago`;
  const hrs = Math.round(diffMin / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

export function initialsOf(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function shortId(id) {
  return `#${String(id || "").slice(0, 6)}`;
}

export function normalizeReport(id, data = {}) {
  const rawStatus = String(data.status || "").toLowerCase();
  const status =
    rawStatus === "cancelled"
      ? REPORT_STATUS.DISMISSED
      : Object.values(REPORT_STATUS).includes(rawStatus)
      ? rawStatus
      : REPORT_STATUS.SUBMITTED;
  const latitude = typeof data.latitude === "number" ? data.latitude : null;
  const longitude = typeof data.longitude === "number" ? data.longitude : null;
  const location = data.location || "";

  const photoUrls = Array.isArray(data.photoUrls)
    ? data.photoUrls.filter(Boolean)
    : data.photoUrl
      ? [data.photoUrl]
      : [];
  const heightVal = Number(data.height);

  return {
    id,
    shortId: shortId(id),
    caseCode: shortId(id),
    type: data.type === "sighting" ? "sighting" : "missing",
    name: data.name || "Unidentified person",
    firstName: data.firstName || "",
    middleName: data.middleName || "",
    lastName: data.lastName || "",
    age: typeof data.age === "number" ? data.age : null,
    sex: data.sex || "",
    height: Number.isFinite(heightVal) && heightVal > 0 ? heightVal : null,
    bodyBuild: data.bodyBuild || "",
    hair: data.hair || "",
    distinguishingMarks: data.distinguishingMarks || "",
    eventDate: data.eventDate || data.dateMissing || "",
    eventTime: data.eventTime || data.timeMissing || "",
    location,
    latitude,
    longitude,
    barangay: data.barangay || inferBarangay({ location, latitude, longitude }),
    description: data.description || "",
    photoUrl: photoUrls[0] || null,
    photoUrls,
    faceData: data.faceData && typeof data.faceData === "object" ? data.faceData : null,
    reporterUid: data.reportedByUid || null,
    reportedByUid: data.reportedByUid || null,
    reporterName: data.reportedByName || "Unknown",
    reportedByName: data.reportedByName || "Unknown",
    contactNumber: data.contactNumber || "",
    relationship: data.relationship || "",
    circumstances: data.circumstances || "",
    isGuestReport: data.isGuestReport === true,
    reporterBarangay: data.reporterBarangay || "",
    status,
    cancelled: data.cancelled === true,
    cancelReason: data.cancelReason || "",
    riskLevel: data.riskLevel || (data.type === "sighting" && !data.photoUrl ? "medium" : "low"),
    verificationRequired: data.verificationRequired === true || (data.type === "sighting" && !data.photoUrl),
    riskFlags: Array.isArray(data.riskFlags) ? data.riskFlags : [],
    flagged: data.flagged === true,
    flagReason: data.flagReason || "",
    assignedOfficer: data.assignedOfficer || "",
    missingReportId: data.missingReportId || null,
    assignedStation: data.assignedStation || "",
    assignedStationNumber: data.assignedStationNumber != null ? Number(data.assignedStationNumber) : null,
    stationRouting: data.stationRouting || "",
    forwardedFromBarangay: data.forwardedFromBarangay || "",
    statusNote: data.statusNote || "",
    aiScan:
      data.aiScan && typeof data.aiScan === "object"
        ? {
            scannedAt: toDate(data.aiScan.scannedAt),
            photoKey: String(data.aiScan.photoKey || ""),
            candidates: Number(data.aiScan.candidates) || 0,
          }
        : null,
    createdAt: toDate(data.createdAt),
    verifiedAt: toDate(data.verifiedAt),
    forwardedAt: toDate(data.forwardedAt),
    resolvedAt: toDate(data.resolvedAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function optionalScore(value) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

export function normalizeMatch(id, data = {}) {
  const confidence = Number(data.confidence);
  const roundedConfidence = Number.isFinite(confidence) ? Math.round(confidence) : 0;
  const inferredTier =
    data.matchTier ||
    (roundedConfidence >= 85 ? "high" : roundedConfidence >= 70 ? "needs_review" : "hidden");
  return {
    id,
    missingReportId: data.missingReportId || null,
    sightingReportId: data.sightingReportId || null,
    confidence: roundedConfidence,
    facialScore: optionalScore(data.facialScore),
    physicalScore: optionalScore(data.physicalScore),
    contextScore: optionalScore(data.contextScore),
    textScore: optionalScore(data.textScore),
    faceVerified: data.faceVerified === true,
    faceDistance: optionalScore(data.faceDistance),
    faceThreshold: optionalScore(data.faceThreshold),
    matchMode: data.matchMode || "multimodal_80_20",
    reporterLinked: data.reporterLinked === true || data.matchMode === "reporter_linked",
    matchTier: inferredTier,
    nameCheckStatus: data.nameCheckStatus || "unknown",
    nameConflict: data.nameConflict === true,
    flags: Array.isArray(data.flags) ? data.flags : [],
    formula: data.formula || "",
    verificationRequired:
      data.verificationRequired === true ||
      data.matchMode === "text_only_unverified" ||
      inferredTier === "needs_review" ||
      data.nameConflict === true,
    riskLevel:
      data.riskLevel ||
      (data.matchMode === "text_only_unverified"
        ? "high"
        : data.nameConflict === true || inferredTier === "needs_review"
          ? "medium"
          : "low"),
    matchedAttributes: Array.isArray(data.matchedAttributes) ? data.matchedAttributes : null,
    fiswgTier: typeof data.fiswgTier === "number" ? data.fiswgTier : null,
    fiswgFeatures: Array.isArray(data.fiswgFeatures) ? data.fiswgFeatures : [],
    reviewerNotes: data.reviewerNotes || "",
    citizenFeedback: data.citizenFeedback || null,
    citizenFeedbackByUid: data.citizenFeedbackByUid || null,
    citizenFeedbackByName: data.citizenFeedbackByName || null,
    citizenFeedbackNote: data.citizenFeedbackNote || "",
    citizenFeedbackAt: toDate(data.citizenFeedbackAt),
    escalatedToCcpo: data.escalatedToCcpo === true,
    escalatedToStation: data.escalatedToStation || "",
    escalatedToStationNumber:
      data.escalatedToStationNumber != null ? Number(data.escalatedToStationNumber) : null,
    escalatedFromBarangay: data.escalatedFromBarangay || "",
    escalationNote: data.escalationNote || "",
    escalatedAt: toDate(data.escalatedAt),
    reviewedAt: toDate(data.reviewedAt),
    confirmedAt: toDate(data.confirmedAt),
    confirmedByName: data.confirmedByName || "",
    confirmedByStation: data.confirmedByStation || "",
    reporterNotified: data.reporterNotified === true,
    status: Object.values(MATCH_STATUS).includes(data.status) ? data.status : MATCH_STATUS.PENDING,
    createdAt: toDate(data.createdAt),
  };
}

/** Photos a report's AI scan was based on (order-independent key). */
export function photoKeyFor(report = {}) {
  const urls = Array.isArray(report.photoUrls) && report.photoUrls.length
    ? report.photoUrls
    : report.photoUrl
    ? [report.photoUrl]
    : [];
  return [...new Set(urls.filter(Boolean))].sort().join("|");
}

/**
 * Whether "Run AI Scan" is available for a report. A scan is only re-run when there is a
 * new picture to compare: a photo added/changed on this report, or a report of the other
 * type (missing ↔ sighting) filed after the last scan.
 */
export function aiScanLock(report, allReports = []) {
  const scan = report?.aiScan;
  if (!scan?.scannedAt) return { scanned: false, canScan: true, reason: "" };
  if (scan.photoKey !== photoKeyFor(report)) {
    return { scanned: true, canScan: true, reason: "This report has a new photo since the last scan." };
  }
  const since = scan.scannedAt.getTime();
  const otherType = report.type === "missing" ? "sighting" : "missing";
  const fresh = allReports.filter(
    (r) =>
      r.id !== report.id &&
      r.type === otherType &&
      r.status !== "dismissed" &&
      (r.createdAt?.getTime() || 0) > since
  ).length;
  if (fresh > 0) {
    return {
      scanned: true,
      canScan: true,
      reason: `${fresh} new ${otherType} report${fresh === 1 ? "" : "s"} filed since the last scan.`,
    };
  }
  return {
    scanned: true,
    canScan: false,
    reason: "Already scanned. Re-scan unlocks when a new photo or a new report comes in.",
  };
}

export function findBestMatchForReport(matches = [], reportId) {
  if (!reportId) return null;
  let best = null;
  for (const m of matches) {
    if (m.missingReportId !== reportId && m.sightingReportId !== reportId) continue;
    const isPending =
      m.status === MATCH_STATUS.PENDING || m.status === MATCH_STATUS.PENDING_VERIFICATION;
    const bestPending =
      best &&
      (best.status === MATCH_STATUS.PENDING ||
        best.status === MATCH_STATUS.PENDING_VERIFICATION);
    if (!best || (isPending && !bestPending) || (isPending === bestPending && m.confidence > best.confidence)) {
      best = m;
    }
  }
  return best;
}

export function bestMatchByReport(matches) {
  const map = new Map();
  const rank = (status) => {
    if (status === MATCH_STATUS.CONFIRMED) return 3;
    if (status === MATCH_STATUS.PENDING || status === MATCH_STATUS.PENDING_VERIFICATION) return 2;
    if (status === MATCH_STATUS.NEEDS_REVIEW) return 1;
    return 0;
  };
  const consider = (reportId, m) => {
    if (!reportId) return;
    const current = map.get(reportId);
    const better =
      !current ||
      rank(m.status) > rank(current.status) ||
      (rank(m.status) === rank(current.status) && (m.confidence || 0) > (current.confidence || 0));
    if (better) map.set(reportId, m);
  };
  for (const m of matches) {
    consider(m.missingReportId, m);
    consider(m.sightingReportId, m);
  }
  return map;
}

export function sortNewestFirst(reports) {
  return [...reports].sort(
    (a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0)
  );
}

function ageGender(r) {
  return [r.age != null ? r.age : null, r.sex || null].filter((v) => v !== null).join(" · ") || "—";
}

export function toBarangayRow(report, match) {
  const hasPendingMatch =
    match &&
    (match.status === MATCH_STATUS.PENDING ||
      match.status === MATCH_STATUS.PENDING_VERIFICATION);
  let status = "New";
  if (report.flagged) status = "Flagged";
  else if (report.status === REPORT_STATUS.DISMISSED) status = "Dismissed";
  else if (report.status === REPORT_STATUS.RESOLVED) status = "Resolved";
  else if (report.status === REPORT_STATUS.FORWARDED) status = "Escalated";
  else if (hasPendingMatch) status = "Match";
  else if (report.status === REPORT_STATUS.VERIFIED) status = "Verified";

  const scoreNum = match ? match.confidence : 0;
  const display = report.age != null ? `${report.name}, ${report.age}` : report.name;

  return {
    id: report.shortId,
    docId: report.id,
    type: report.type || "missing",
    rawStatus: report.status,
    matchId: match ? match.id : null,
    matchStatus: match ? match.status : null,
    citizenFeedback: match?.citizenFeedback || null,
    caseDisplayId: report.shortId,
    initials: initialsOf(report.name),
    name: display,
    personName: report.name,
    ageGender: ageGender(report),
    submitted: relativeTime(report.createdAt),
    status,
    score: scoreNum > 0 ? `${scoreNum}%` : status === "New" ? "Pend." : "—",
    scoreNum,
    facialScore: match?.facialScore ?? null,
    textScore: match?.textScore ?? null,
    lastSeen: report.location || "—",
    reporter: report.contactNumber
      ? `${report.reporterName} · ${report.contactNumber}`
      : report.reporterName,
    description: report.description ? `"${report.description}"` : "No description provided.",
    barangay: report.barangay === "Unassigned" ? "Unassigned" : `Brgy. ${report.barangay}`,
    photoUrl: report.photoUrl,
    riskLevel: report.riskLevel || "low",
    verificationRequired: report.verificationRequired === true,
    isTextOnlyMatch: match?.matchMode === "text_only_unverified",
    flagged: Boolean(report.flagged),
    assignedStation: report.assignedStation || "",
    rawBarangay: report.barangay || "",
    verifiedAt: report.verifiedAt || null,
    flagReason: report.flagReason || "",
  };
}

export function barangayMetrics(rows) {
  return {
    active: rows.filter((r) => r.status !== "Resolved" && r.status !== "Dismissed").length,
    aiMatches: rows.filter((r) => r.status === "Match").length,
    pendingVerify: rows.filter((r) => r.status === "New").length,
    escalated: rows.filter((r) => r.status === "Escalated").length,
  };
}

const BADGE = {
  green: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  red: "bg-rose-50 text-rose-700 border border-rose-200",
  amber: "bg-amber-50 text-amber-700 border border-amber-200",
};

export function toCcpoRow(report, match) {
  const hasPendingMatch =
    match &&
    (match.status === MATCH_STATUS.PENDING ||
      match.status === MATCH_STATUS.PENDING_VERIFICATION);
  const scoreNum = match ? match.confidence : 0;
  const display = report.age != null ? `${report.name}, ${report.age}` : report.name;

  let category = "active";
  let status = "Active";
  let statusBadge = BADGE.amber;
  if (report.status === REPORT_STATUS.RESOLVED) {
    category = "resolved";
    status = "✓ Resolved";
    statusBadge = BADGE.green;
  } else if (report.status === REPORT_STATUS.FORWARDED) {
    category = "escalated";
    status = "Escalated";
    statusBadge = BADGE.red;
  } else if (hasPendingMatch) {
    status = "● Match";
    statusBadge = BADGE.green;
  } else if (report.status === REPORT_STATUS.SUBMITTED) {
    status = "New";
  }

  return {
    id: report.shortId,
    docId: report.id,
    matchId: match ? match.id : null,
    initials: initialsOf(report.name),
    name: display,
    subtext: `Reported ${relativeTime(report.createdAt)}${report.sex ? ` · ${report.sex}` : ""}`,
    barangay: report.barangay,
    status,
    statusBadge,
    score: scoreNum > 0 ? `${scoreNum}%` : status === "New" ? "Pend." : "—",
    scoreNum,
    category,
    officer: report.assignedOfficer || "Unassigned",
    assignedStation: report.assignedStation || "",
    forwardedFromBarangay: report.forwardedFromBarangay || "",
    notes: report.description || "No description provided.",
    facialScore: match?.facialScore ?? null,
    textScore: match?.textScore ?? null,
    hasPendingMatch: Boolean(hasPendingMatch),
    photoUrl: report.photoUrl,
    riskLevel: report.riskLevel || "low",
    verificationRequired: report.verificationRequired === true,
    isTextOnlyMatch: match?.matchMode === "text_only_unverified",
  };
}

export function ccpoMetrics(rows) {
  return {
    active: rows.filter((r) => r.category !== "resolved").length,
    aiMatchesPending: rows.filter((r) => r.hasPendingMatch).length,
    escalated: rows.filter((r) => r.category === "escalated").length,
    resolved: rows.filter((r) => r.category === "resolved").length,
  };
}

export function normalizeRole(raw) {
  const r = String(raw || "").toLowerCase();
  if (r.includes("barangay") && r.includes("admin")) return "barangay_admin";
  if ((r.includes("ccpo") || r.includes("police")) && r.includes("admin")) return "ccpo_admin";
  if (r.includes("admin")) return "admin";
  if (r.includes("ccpo") || r.includes("police")) return "ccpo_officer";
  if (r.includes("barangay")) return "barangay_official";
  return "citizen";
}

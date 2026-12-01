
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { signInAnonymously } from "firebase/auth";
import { auth, db } from "./firebase";
import {
  MATCH_STATUS,
  REPORT_STATUS,
  normalizeMatch,
  normalizeReport,
  photoKeyFor,
  sortNewestFirst,
} from "./reportMapper.js";
import {
  assessReportRisk,
  computeWeightedMatch,
  passesReviewCutoff,
  rankCandidatesForReport,
} from "./aiMatcher.js";
import { composeFullName, validateContact, validateNameParts } from "./validation.js";
import { stationForBarangay } from "./ccpoStations.js";

function invalidInput(message) {
  const err = new Error(message);
  err.code = "tracenet/invalid-input";
  return err;
}

/**
 * Validate name parts / contact number in an account patch (letters-only names,
 * digits-only 10–13 contact). Returns the fields to write; throws a friendly error.
 */
function validatedNamePatch(patch = {}) {
  const out = {};
  if (patch.firstName !== undefined || patch.lastName !== undefined || patch.middleName !== undefined) {
    const parts = {
      firstName: String(patch.firstName || "").trim(),
      middleName: String(patch.middleName || "").trim(),
      lastName: String(patch.lastName || "").trim(),
    };
    const message = validateNameParts(parts);
    if (message) throw invalidInput(message);
    Object.assign(out, parts, { name: composeFullName(parts) });
  }
  if (patch.contactNumber !== undefined) {
    const message = validateContact(patch.contactNumber, { required: false });
    if (message) throw invalidInput(message);
    out.contactNumber = String(patch.contactNumber || "").trim();
  }
  return out;
}

function requireDb() {
  if (!db) throw new Error("Firebase is not configured for this deployment.");
  return db;
}

function actorFields(actor) {
  return {
    updatedAt: serverTimestamp(),
    updatedByUid: actor?.uid || null,
    updatedByName: actor?.name || null,
  };
}

export function subscribeReports(onData, onError) {
  return onSnapshot(
    collection(requireDb(), "reports"),
    (snap) => onData(sortNewestFirst(snap.docs.map((d) => normalizeReport(d.id, d.data())))),
    onError
  );
}

/**
 * Guests (not signed in) need an anonymous Firebase session before they can read the
 * open missing-person cases to pick from — the same session their sighting is filed under.
 */
export async function ensureGuestSession() {
  if (!auth) return null;
  // Wait for Firebase to restore a persisted login first, so a signed-in citizen is never
  // replaced by an anonymous session.
  if (typeof auth.authStateReady === "function") await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser;
  const cred = await signInAnonymously(auth);
  return cred?.user || null;
}

/** Missing-person cases a sighting can be linked to: verified or forwarded, not flagged. */
export function subscribeOpenMissingCases(onData, onError) {
  return subscribePublicVerifiedReports(
    (rows) => onData(rows.filter((r) => r.type === "missing" && !r.flagged)),
    onError
  );
}

export function subscribePublicVerifiedReports(onData, onError) {
  const q = query(
    collection(requireDb(), "reports"),
    where("status", "in", [REPORT_STATUS.VERIFIED, REPORT_STATUS.FORWARDED])
  );
  return onSnapshot(
    q,
    (snap) => onData(sortNewestFirst(snap.docs.map((d) => normalizeReport(d.id, d.data())))),
    onError
  );
}

export function subscribeMatches(onData, onError) {
  return onSnapshot(
    collection(requireDb(), "matches"),
    (snap) => onData(snap.docs.map((d) => normalizeMatch(d.id, d.data()))),
    onError
  );
}

export function approveReport(reportId, actor) {
  return updateDoc(doc(requireDb(), "reports", reportId), {
    status: REPORT_STATUS.VERIFIED,
    flagged: false,
    verifiedAt: serverTimestamp(),
    verifiedByUid: actor?.uid || null,
    ...actorFields(actor),
  });
}

export function flagReport(reportId, reason, actor) {
  return updateDoc(doc(requireDb(), "reports", reportId), {
    flagged: true,
    flagReason: reason || "Flagged by barangay official",
    flaggedAt: serverTimestamp(),
    flaggedByUid: actor?.uid || null,
    ...actorFields(actor),
  });
}

/**
 * The CCPO station a report goes to: the station whose jurisdiction covers the barangay
 * where the missing person was last seen (manuscript Fig. 4: "forwarded to the
 * appropriate CCPO station").
 */
export function routeReportToStation(report = {}) {
  return stationForBarangay(report.barangay || report.location || "");
}

export function forwardReport(reportId, actor, report = {}) {
  const routed = routeReportToStation(report);
  if (!routed) {
    return Promise.reject(
      invalidInput("Cannot route this report: its barangay is missing or not a Cebu City barangay.")
    );
  }
  return updateDoc(doc(requireDb(), "reports", reportId), {
    status: REPORT_STATUS.FORWARDED,
    forwardedAt: serverTimestamp(),
    forwardedByUid: actor?.uid || null,
    forwardedFromBarangay: report.barangay || null,
    assignedStation: routed.station.label,
    assignedStationNumber: routed.station.number,
    stationRouting: routed.source,
    ...actorFields(actor),
  });
}

/**
 * Barangay admin: set any workflow status (and flag state) on a report, with a note.
 * status: submitted | verified | forwarded | resolved | dismissed; flagged: boolean.
 */
export function setReportStatus(reportId, { status, flagged = false, note = "" }, actor, report = {}) {
  const allowed = Object.values(REPORT_STATUS);
  if (!allowed.includes(status)) {
    return Promise.reject(invalidInput(`Unknown report status "${status}".`));
  }
  const patch = {
    status,
    flagged: Boolean(flagged),
    statusNote: String(note || "").trim(),
    statusChangedAt: serverTimestamp(),
    statusChangedByUid: actor?.uid || null,
    ...actorFields(actor),
  };
  if (!flagged) patch.flagReason = null;
  if (status === REPORT_STATUS.FORWARDED) {
    const routed = routeReportToStation(report);
    if (!routed) {
      return Promise.reject(
        invalidInput("Cannot forward: this report's barangay is not a Cebu City barangay.")
      );
    }
    Object.assign(patch, {
      assignedStation: routed.station.label,
      assignedStationNumber: routed.station.number,
      stationRouting: routed.source,
      forwardedAt: serverTimestamp(),
    });
  }
  if (status === REPORT_STATUS.VERIFIED && !report.verifiedAt) patch.verifiedAt = serverTimestamp();
  if (status === REPORT_STATUS.RESOLVED || status === REPORT_STATUS.DISMISSED) {
    patch.resolvedAt = serverTimestamp();
  }
  return updateDoc(doc(requireDb(), "reports", reportId), patch);
}

/** Barangay admin: permanently delete a report and the AI matches that reference it. */
export async function deleteReport(reportId) {
  const database = requireDb();
  const [asMissing, asSighting] = await Promise.all([
    getDocs(query(collection(database, "matches"), where("missingReportId", "==", reportId))),
    getDocs(query(collection(database, "matches"), where("sightingReportId", "==", reportId))),
  ]);
  const batch = writeBatch(database);
  for (const snap of [...asMissing.docs, ...asSighting.docs]) batch.delete(snap.ref);
  batch.delete(doc(database, "reports", reportId));
  await batch.commit();
  return { deletedMatches: asMissing.size + asSighting.size };
}

// ---------------------------------------------------------------------------
// Community announcements (barangay -> designated barangays)
// ---------------------------------------------------------------------------

export function publishAnnouncement({ title, body, priority, targetBarangays, sourceBarangay }, actor) {
  const targets = [...new Set((targetBarangays || []).map((b) => String(b).trim()).filter(Boolean))];
  if (!String(title || "").trim() || !String(body || "").trim()) {
    return Promise.reject(invalidInput("Add a headline and details for the announcement."));
  }
  if (!targets.length) {
    return Promise.reject(invalidInput("Choose at least one barangay to receive the announcement."));
  }
  return addDoc(collection(requireDb(), "announcements"), {
    title: String(title).trim(),
    body: String(body).trim(),
    priority: priority || "Normal",
    targetBarangays: targets,
    sourceBarangay: sourceBarangay || null,
    createdAt: serverTimestamp(),
    createdByUid: actor?.uid || null,
    createdByName: actor?.name || null,
  });
}

function announcementRows(snap) {
  return snap.docs
    .map((d) => {
      const data = d.data();
      const created = data.createdAt?.toDate ? data.createdAt.toDate() : null;
      return { id: d.id, ...data, createdAt: created };
    })
    .sort((a, b) => (b.createdAt?.getTime() || Date.now()) - (a.createdAt?.getTime() || Date.now()));
}

/** Announcements a barangay has published (barangay console). */
export function subscribeAnnouncementsFrom(barangay, onData, onError) {
  if (!barangay) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(requireDb(), "announcements"), where("sourceBarangay", "==", barangay)),
    (snap) => onData(announcementRows(snap)),
    onError
  );
}

/** Announcements addressed to a barangay (citizens living there). */
export function subscribeAnnouncementsFor(barangay, onData, onError) {
  if (!barangay) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(requireDb(), "announcements"), where("targetBarangays", "array-contains", barangay)),
    (snap) => onData(announcementRows(snap)),
    onError
  );
}

export function deleteAnnouncement(announcementId) {
  return deleteDoc(doc(requireDb(), "announcements", announcementId));
}

export function dispatchInterAgencyAlert(
  { title, body, caseRef = "", targetBarangays = [], sourceStation = "" },
  actor
) {
  const targets = [
    ...new Set((targetBarangays || []).map((b) => String(b).trim()).filter(Boolean)),
  ];
  if (!String(body || "").trim()) {
    return Promise.reject(invalidInput("Enter an alert directive before dispatching."));
  }
  if (!targets.length) {
    return Promise.reject(invalidInput("Choose at least one recipient barangay or ALL."));
  }
  return addDoc(collection(requireDb(), "announcements"), {
    channel: "inter_agency",
    sourceType: "ccpo",
    sourceStation: sourceStation || "CCPO Headquarters",
    sourceBarangay: sourceStation || "CCPO Headquarters",
    caseRef: String(caseRef || "").trim(),
    title: String(title || "CCPO Inter-Agency Alert").trim(),
    body: String(body).trim(),
    priority: "Urgent",
    targetBarangays: targets,
    acknowledgedBy: [],
    createdAt: serverTimestamp(),
    createdByUid: actor?.uid || null,
    createdByName: actor?.name || null,
  });
}

export function subscribeInterAgencyAlerts(onData, onError) {
  return onSnapshot(
    query(collection(requireDb(), "announcements"), where("channel", "==", "inter_agency")),
    (snap) => onData(announcementRows(snap)),
    onError
  );
}

export function acknowledgeInterAgencyAlert(alertId, currentAck = [], barangay = "", actor = null) {
  const next = Array.isArray(currentAck) ? [...currentAck] : [];
  if (!next.some((a) => String(a.barangay || "").toLowerCase() === String(barangay || "").toLowerCase())) {
    next.push({
      barangay: barangay || "Barangay Desk",
      by: actor?.name || "Barangay Official",
      at: new Date().toISOString(),
    });
  }
  return updateDoc(doc(requireDb(), "announcements", alertId), {
    acknowledgedBy: next,
    updatedAt: serverTimestamp(),
  });
}

export function resolveReport(reportId, actor) {
  return updateDoc(doc(requireDb(), "reports", reportId), {
    status: REPORT_STATUS.RESOLVED,
    resolvedAt: serverTimestamp(),
    resolvedByUid: actor?.uid || null,
    ...actorFields(actor),
  });
}

export function updateReportDetails(reportId, patch, actor) {
  const safePatch = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (v !== undefined) safePatch[k] = v;
  }
  return updateDoc(doc(requireDb(), "reports", reportId), {
    ...safePatch,
    ...actorFields(actor),
  });
}

export function cancelReportWithReason(reportId, reason, actor) {
  return updateDoc(doc(requireDb(), "reports", reportId), {
    status: REPORT_STATUS.DISMISSED,
    cancelled: true,
    cancelReason: reason || "Marked as false alarm / withdrawn by reporter",
    resolvedAt: serverTimestamp(),
    ...actorFields(actor),
  });
}

export function dismissMatch(matchId) {
  if (!matchId) return Promise.reject(invalidInput("No AI match selected."));
  return deleteDoc(doc(requireDb(), "matches", matchId));
}

export function hasValidDeepFaceScore(match) {
  return Boolean(match && match.faceVerified === true && Number(match.facialScore || 0) > 0);
}

export async function reviewMatch(matchId, decision, actor, rubric = null, context = null) {
  if (decision === "confirmed") {
    const snap = await getDoc(doc(requireDb(), "matches", matchId));
    const current = snap.exists() ? snap.data() : null;
    if (!hasValidDeepFaceScore(current)) {
      throw invalidInput(
        "Cannot confirm this match while DeepFace facial score is 0%. Wait for DeepFace to score both photos and click Re-run AI (DeepFace)."
      );
    }
  }
  const status =
    decision === "confirmed" ? MATCH_STATUS.CONFIRMED : MATCH_STATUS.NEEDS_REVIEW;
  const payload = {
    status,
    reviewedAt: serverTimestamp(),
    reviewedBy: actor?.uid || null,
  };
  if (decision === "confirmed") {
    payload.confirmedAt = serverTimestamp();
    payload.confirmedByName = actor?.name || "CCPO Officer";
    payload.confirmedByStation = actor?.station || "";
    payload.reporterNotified = true;
  }
  if (rubric) {
    if (typeof rubric.fiswgTier === "number") payload.fiswgTier = rubric.fiswgTier;
    if (Array.isArray(rubric.fiswgFeatures)) payload.fiswgFeatures = rubric.fiswgFeatures;
    if (typeof rubric.reviewerNotes === "string") payload.reviewerNotes = rubric.reviewerNotes;
  }
  await updateDoc(doc(requireDb(), "matches", matchId), payload);
  if (decision === "confirmed" && context?.missingReport?.reportedByUid) {
    const mRep = context.missingReport;
    const sRep = context.sightingReport;
    await addDoc(collection(requireDb(), "notifications"), {
      recipientUid: mRep.reportedByUid,
      type: "match_confirmed",
      matchId,
      reportId: mRep.id || null,
      title: `Official Match Confirmed for ${mRep.name || "your report"}`,
      body: `Confirmed by ${actor?.station || actor?.name || "CCPO Command"}${
        sRep?.location ? ` · Sighted at ${sRep.location}` : ""
      }. Open your Alerts to view full details.`,
      confirmedByUid: actor?.uid || null,
      confirmedByName: actor?.name || null,
      confirmedByStation: actor?.station || null,
      read: false,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }
}

/**
 * Barangay → CCPO: send an AI match the barangay can't settle to the CCPO station that
 * covers the missing person's barangay, for FISWG side-by-side verification.
 */
export function escalateMatchToCcpo(match, missingReport, sightingReport, actor, note = "") {
  if (!match?.id) return Promise.reject(invalidInput("No AI match selected."));
  const routed =
    routeReportToStation(missingReport || {}) || routeReportToStation(sightingReport || {});
  if (!routed) {
    return Promise.reject(
      invalidInput("Cannot route this match: neither report has a Cebu City barangay.")
    );
  }
  return updateDoc(doc(requireDb(), "matches", match.id), {
    status: MATCH_STATUS.NEEDS_REVIEW,
    escalatedToCcpo: true,
    escalatedToStation: routed.station.label,
    escalatedToStationNumber: routed.station.number,
    escalatedFromBarangay: missingReport?.barangay || sightingReport?.barangay || null,
    escalationNote: String(note || "").trim(),
    escalatedAt: serverTimestamp(),
    escalatedByUid: actor?.uid || null,
    escalatedByName: actor?.name || null,
  });
}

/**
 * Barangay staff/admin: confirm that the missing person was found based on AI match results.
 * Resolves the missing & sighting reports directly at the barangay level WITHOUT escalating
 * to CCPO, and notifies both web & mobile reporters immediately.
 */
export async function confirmPersonFoundFromMatch(
  match,
  missingReport,
  sightingReport,
  actor,
  note = ""
) {
  if (!match?.id) throw invalidInput("No AI match selected.");
  if (!hasValidDeepFaceScore(match)) {
    throw invalidInput(
      "Cannot confirm person found while DeepFace facial score is 0%. Wait for DeepFace to score both photos and click Re-run AI (DeepFace)."
    );
  }
  const database = requireDb();
  const cleanNote = String(note || "").trim();
  const barangayName =
    actor?.barangay || missingReport?.barangay || sightingReport?.barangay || "Barangay Desk";
  const foundLoc = sightingReport?.location || (sightingReport?.barangay ? `Brgy. ${sightingReport.barangay}` : "");

  const batch = writeBatch(database);

  batch.update(doc(database, "matches", match.id), {
    status: MATCH_STATUS.CONFIRMED,
    escalatedToCcpo: false,
    personFoundConfirmed: true,
    confirmedAt: serverTimestamp(),
    reviewedAt: serverTimestamp(),
    reviewedBy: actor?.uid || null,
    confirmedByUid: actor?.uid || null,
    confirmedByName: actor?.name || "Barangay Official",
    confirmedByBarangay: barangayName,
    resolutionNote: cleanNote,
    reporterNotified: true,
  });

  const reportResolutionPatch = {
    status: REPORT_STATUS.RESOLVED,
    resolvedAt: serverTimestamp(),
    resolvedByUid: actor?.uid || null,
    resolvedByName: actor?.name || "Barangay Official",
    resolvedByBarangay: barangayName,
    resolvedWithoutCcpo: true,
    foundLocation: foundLoc,
    foundBarangay: sightingReport?.barangay || "",
    statusNote:
      cleanNote ||
      `Confirmed found by Brgy. ${barangayName} based on AI match results (resolved without CCPO escalation).`,
    ...actorFields(actor),
  };

  if (match.missingReportId) {
    batch.update(doc(database, "reports", match.missingReportId), reportResolutionPatch);
  }
  if (match.sightingReportId) {
    batch.update(doc(database, "reports", match.sightingReportId), reportResolutionPatch);
  }

  await batch.commit();

  // Notify the missing-person reporter (and sighting reporter if different) on web & mobile.
  const recipients = new Set();
  if (missingReport?.reportedByUid) recipients.add(missingReport.reportedByUid);
  if (sightingReport?.reportedByUid) recipients.add(sightingReport.reportedByUid);

  const personName = missingReport?.name || sightingReport?.name || "Missing person";
  for (const uid of recipients) {
    await addDoc(collection(database, "notifications"), {
      recipientUid: uid,
      type: "person_found",
      matchId: match.id,
      reportId: match.missingReportId || null,
      title: `${personName} Confirmed Found`,
      body: `Confirmed found by Brgy. ${barangayName} based on AI match results${
        foundLoc ? ` · Found at ${foundLoc}` : ""
      }.${cleanNote ? ` Note: ${cleanNote}` : ""} Case resolved locally without CCPO escalation.`,
      confirmedByUid: actor?.uid || null,
      confirmedByName: actor?.name || "Barangay Official",
      confirmedByBarangay: barangayName,
      resolvedWithoutCcpo: true,
      read: false,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }
}

export function submitCitizenMatchFeedback(matchId, feedback, actor, note = "") {
  const safeFeedback = feedback === "possible_match" ? "possible_match" : "not_a_match";
  return updateDoc(doc(requireDb(), "matches", matchId), {
    citizenFeedback: safeFeedback,
    citizenFeedbackAt: serverTimestamp(),
    citizenFeedbackByUid: actor?.uid || null,
    citizenFeedbackByName: actor?.displayName || actor?.email || "Citizen",
    citizenFeedbackNote: String(note || "").trim(),
  });
}

export async function runAiScanAndPersistMatches(
  targetReport,
  allReports = [],
  existingMatches = [],
  minConfidence = 70
) {
  if (!targetReport) return [];
  const effectiveMin = Math.max(70, Number(minConfidence) || 70);

  let candidates = null;
  let deepfaceMeta = null;
  if (typeof fetch === "function") {
    try {
      const res = await fetch("/api/ai-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetReport,
          candidateReports: allReports,
          minConfidence: effectiveMin,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.deepface) deepfaceMeta = data.deepface;
        if (Array.isArray(data?.matches)) {
          candidates = data.matches;
        }
      }
    } catch {
      candidates = null;
    }
  }
  if (!candidates) {
    candidates = rankCandidatesForReport(targetReport, allReports, effectiveMin);
  }

  const existingByPair = new Map();
  for (const m of existingMatches) {
    if (m?.missingReportId && m?.sightingReportId) {
      existingByPair.set(`${m.missingReportId}|${m.sightingReportId}`, m);
    }
  }

  const created = [];
  let updatedCount = 0;
  for (const cand of candidates) {
    if (!passesReviewCutoff(cand, effectiveMin)) {
      continue;
    }
    const pairKey = `${cand.missingReportId}|${cand.sightingReportId}`;
    if (!cand.missingReportId || !cand.sightingReportId) {
      continue;
    }
    const existing = existingByPair.get(pairKey);
    const needsReview = cand.matchTier === "needs_review" || cand.nameConflict === true;
    const matchPayload = {
      missingReportId: cand.missingReportId,
      sightingReportId: cand.sightingReportId,
      confidence: cand.confidence,
      facialScore: cand.facialScore,
      physicalScore: cand.physicalScore ?? null,
      contextScore: cand.contextScore ?? null,
      textScore: cand.textScore,
      faceVerified: cand.faceVerified === true,
      faceStatus: cand.faceStatus || (cand.faceVerified ? "verified" : "unknown"),
      faceModels: cand.faceModels || {},
      faceDistance: cand.faceDistance ?? null,
      faceThreshold: cand.faceThreshold ?? null,
      matchMode: cand.matchMode || "multimodal_80_20",
      reporterLinked: cand.reporterLinked === true || cand.matchMode === "reporter_linked",
      matchTier: cand.matchTier || (cand.confidence >= 85 ? "high" : "needs_review"),
      nameCheckStatus: cand.nameCheckStatus || "unknown",
      nameConflict: cand.nameConflict === true,
      flags: Array.isArray(cand.flags) ? cand.flags : [],
      formula: cand.formula || "",
      verificationRequired: cand.verificationRequired === true || needsReview,
      riskLevel: cand.riskLevel || (needsReview ? "medium" : "low"),
      matchedAttributes: cand.matchedAttributes || [],
      fiswgTier: cand.fiswgRecommendedTier,
    };

    if (existing) {
      // If an earlier scan saved this pair without DeepFace (text-only / reporter-linked)
      // and DeepFace now produced a real facial score, upgrade the match in place!
      if (existing.id && existing.faceVerified !== true && cand.faceVerified === true) {
        await updateDoc(doc(requireDb(), "matches", existing.id), {
          ...matchPayload,
          updatedAt: serverTimestamp(),
        });
        updatedCount += 1;
      }
      continue;
    }

    const docRef = await addDoc(collection(requireDb(), "matches"), {
      ...matchPayload,
      // Always save as "pending" so the mobile app's Home banner & Match Alert screen
      // immediately surface the match (mobile filters strictly on status === "pending").
      // Web uses `matchTier` ("high" | "needs_review") for likelihood badges.
      status: MATCH_STATUS.PENDING,
      createdAt: serverTimestamp(),
    });
    existingByPair.set(pairKey, { id: docRef.id, ...matchPayload });
    created.push({ id: docRef.id, ...cand });
  }

  // Record aiScan on the target report AND every matched missing/sighting counterpart
  // (whether newly created or already existing/upgraded) so BOTH reports check off
  // "AI matching in progress".
  const passingCandidates = candidates.filter((c) => passesReviewCutoff(c, effectiveMin));
  const scannedIds = new Set();
  if (targetReport.id) scannedIds.add(targetReport.id);
  for (const c of passingCandidates) {
    if (c.missingReportId) scannedIds.add(c.missingReportId);
    if (c.sightingReportId) scannedIds.add(c.sightingReportId);
  }
  const candidateCount = passingCandidates.length;
  for (const rid of scannedIds) {
    try {
      const rep = rid === targetReport.id ? targetReport : allReports.find((r) => r.id === rid);
      await updateDoc(doc(requireDb(), "reports", rid), {
        aiMatched: candidateCount > 0,
        aiScan: {
          scannedAt: serverTimestamp(),
          photoKey: photoKeyFor(rep || {}),
          candidates: candidateCount,
        },
      });
    } catch {
      // Scan results are already saved; updating aiScan metadata is best-effort.
    }
  }
  created.updatedCount = updatedCount;
  created.deepface = deepfaceMeta;
  return created;
}

/**
 * Re-run AI evaluation (DeepFace 80% + NLP 20%) specifically for an existing missing <-> sighting
 * match that was previously scored without DeepFace (text-only / reporter-linked).
 * Strictly enforces missing <-> sighting pairing only.
 */
export async function rerunDeepFaceForMatch(existingMatch, missingReport, sightingReport) {
  if (!existingMatch?.id) throw invalidInput("No existing AI match selected.");
  if (!missingReport || !sightingReport) {
    throw invalidInput("Both the missing report and sighting report must exist to re-run AI.");
  }
  const missing = missingReport.type === "missing" ? missingReport : sightingReport.type === "missing" ? sightingReport : null;
  const sighting = sightingReport.type === "sighting" ? sightingReport : missingReport.type === "sighting" ? missingReport : null;
  if (!missing || !sighting || missing.id === sighting.id) {
    throw invalidInput("AI re-run only compares a Missing report with a Found/Sighting report.");
  }

  let result = null;
  if (typeof fetch === "function") {
    try {
      const res = await fetch("/api/ai-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ missingReport: missing, sightingReport: sighting }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.result) result = data.result;
      }
    } catch {
      result = null;
    }
  }
  if (!result) {
    result = computeWeightedMatch(missing, sighting);
  }

  const needsReview = result.matchTier === "needs_review" || result.nameConflict === true;
  await updateDoc(doc(requireDb(), "matches", existingMatch.id), {
    confidence: result.confidence,
    facialScore: result.facialScore,
    textScore: result.textScore,
    faceVerified: result.faceVerified === true,
    faceStatus: result.faceStatus || (result.faceVerified ? "scored" : "unknown"),
    faceDistance: result.faceDistance ?? null,
    faceThreshold: result.faceThreshold ?? null,
    matchMode: result.matchMode || "multimodal_80_20",
    reporterLinked: result.reporterLinked === true || result.matchMode === "reporter_linked",
    matchTier: result.matchTier || (result.confidence >= 85 ? "high" : "needs_review"),
    nameCheckStatus: result.nameCheckStatus || "unknown",
    nameConflict: result.nameConflict === true,
    flags: Array.isArray(result.flags) ? result.flags : [],
    formula: result.formula || "",
    verificationRequired: result.verificationRequired === true || needsReview,
    riskLevel: result.riskLevel || (needsReview ? "medium" : "low"),
    matchedAttributes: result.matchedAttributes || [],
    fiswgTier: result.fiswgRecommendedTier ?? existingMatch.fiswgTier ?? null,
    updatedAt: serverTimestamp(),
  });

  // Mark AI matching as completed on BOTH the missing report and the found/sighting report.
  for (const rep of [missing, sighting]) {
    if (!rep?.id) continue;
    await updateDoc(doc(requireDb(), "reports", rep.id), {
      aiMatched: true,
      aiScan: {
        scannedAt: serverTimestamp(),
        photoKey: photoKeyFor(rep),
        candidates: 1,
      },
    }).catch(() => {});
  }

  return {
    upgraded: result.faceVerified === true,
    confidence: result.confidence,
    facialScore: result.facialScore,
    textScore: result.textScore,
    faceStatus: result.faceStatus,
    flags: result.flags || [],
  };
}

export async function submitWebReport(input, user) {
  const reportType = input.type === "sighting" ? "sighting" : "missing";
  const isGuest = !user?.uid || user?.isAnonymous === true;

  // Same rules as the forms: letters-only names, digits-only 10–13 contact number.
  const personError = validateNameParts(input, {
    partial: reportType === "sighting",
    label: reportType === "sighting" ? "Found person's" : "Missing person's",
  });
  if (personError) throw invalidInput(personError);
  const reporterError = validateNameParts(
    {
      firstName: input.reporterFirstName,
      middleName: input.reporterMiddleName,
      lastName: input.reporterLastName,
    },
    { partial: true, label: "Reporter" }
  );
  if (reporterError) throw invalidInput(reporterError);
  const contactError = validateContact(input.contactNumber, { required: false });
  if (contactError) throw invalidInput(contactError);

  let effectiveUid = user?.uid || null;
  if (!effectiveUid && auth) {
    try {
      const anon = await signInAnonymously(auth);
      effectiveUid = anon?.user?.uid || null;
    } catch {
      effectiveUid = null;
    }
  }

  const risk = assessReportRisk({
    type: reportType,
    isGuestReport: isGuest,
    photoUrl: input.photoUrl || null,
    description: input.description || "",
    reportedByUid: effectiveUid,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
  });

  const photoUrls = Array.isArray(input.photoUrls)
    ? input.photoUrls.filter(Boolean)
    : input.photoUrl
      ? [input.photoUrl]
      : [];

  const payload = {
    type: reportType,
    name: input.name || "Unidentified person",
    firstName: input.firstName || "",
    middleName: input.middleName || "",
    lastName: input.lastName || "",
    age: input.age !== "" && input.age != null ? Number(input.age) : null,
    sex: input.sex || "",
    height: input.height !== "" && input.height != null ? Number(input.height) : null,
    bodyBuild: input.bodyBuild || "",
    hair: input.hair || "",
    distinguishingMarks: input.distinguishingMarks || "",
    eventDate: input.eventDate || input.dateMissing || null,
    eventTime: input.eventTime || input.timeMissing || null,
    location: input.location,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    description: input.description || "",
    photoUrl: photoUrls[0] || null,
    photoUrls,
    reportedByUid: effectiveUid,
    reportedByName: user?.displayName || input.reporterName || "Guest Reporter",
    reporterFirstName: input.reporterFirstName || "",
    reporterMiddleName: input.reporterMiddleName || "",
    reporterLastName: input.reporterLastName || "",
    privacyConsentAccepted: input.privacyConsentAccepted === true,
    isGuestReport: isGuest,
    reporterBarangay: input.reporterBarangay || "",
    status: risk.riskLevel === "high" ? "pending_verification" : REPORT_STATUS.SUBMITTED,
    riskLevel: risk.riskLevel,
    verificationRequired: risk.verificationRequired,
    riskFlags: risk.riskFlags,
    flagged: false,
    createdAt: serverTimestamp(),
    source: "web",
    contactNumber: input.contactNumber || "",
    relationship: input.relationship || "",
    dateMissing: input.dateMissing || "",
    timeMissing: input.timeMissing || "",
    circumstances: input.circumstances || "",
  };
  if (input.barangay) payload.barangay = input.barangay;
  // Sightings are linked to the missing-person case the citizen picked (same as mobile).
  if (reportType === "sighting" && input.missingReportId) payload.missingReportId = input.missingReportId;

  // Compute DeepFace embeddings once at upload so later matching is a fast vector comparison.
  const faceData = await fetchFaceData(photoUrls);
  if (faceData) payload.faceData = faceData;

  const ref = await addDoc(collection(requireDb(), "reports"), payload);
  return { id: ref.id, faceStatus: faceData?.status || "unavailable" };
}

async function fetchFaceData(photoUrls = []) {
  if (!photoUrls.length || typeof fetch !== "function") return null;
  try {
    const res = await fetch("/api/face-embed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ photoUrls }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const fd = data?.faceData;
    return fd && (fd.status === "ok" || fd.status === "no_face") ? fd : null;
  } catch {
    return null;
  }
}

export function subscribeBarangayStaff(barangay, onData, onError) {
  if (!barangay) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(requireDb(), "users"),
    where("barangay", "==", barangay)
  );
  return onSnapshot(
    q,
    (snap) => {
      const staff = snap.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        .filter((u) => {
          const r = String(u.role || "").toLowerCase();
          return r.includes("barangay");
        });
      onData(staff);
    },
    onError
  );
}

export function updateBarangayStaffAccount(uid, patch, actor) {
  const safePatch = {};
  for (const key of ["position", "contactNumber", "status"]) {
    if (patch?.[key] !== undefined) safePatch[key] = patch[key];
  }
  Object.assign(safePatch, validatedNamePatch(patch));
  return updateDoc(doc(requireDb(), "users", uid), {
    ...safePatch,
    ...actorFields(actor),
  });
}

export function deleteBarangayStaffAccount(uid) {
  return deleteDoc(doc(requireDb(), "users", uid));
}

export function subscribeCcpoStaff(station, onData, onError) {
  if (!station) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(requireDb(), "users"),
    where("station", "==", station)
  );
  return onSnapshot(
    q,
    (snap) => {
      const officers = snap.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        .filter((u) => {
          const r = String(u.role || "").toLowerCase();
          return r.includes("ccpo") || r.includes("police");
        });
      onData(officers);
    },
    onError
  );
}

export function updateCcpoOfficerAccount(uid, patch, actor) {
  const safePatch = {};
  for (const key of ["rank", "badgeNumber", "contactNumber", "status"]) {
    if (patch?.[key] !== undefined) safePatch[key] = patch[key];
  }
  Object.assign(safePatch, validatedNamePatch(patch));
  return updateDoc(doc(requireDb(), "users", uid), {
    ...safePatch,
    ...actorFields(actor),
  });
}

export function deleteCcpoOfficerAccount(uid) {
  return deleteDoc(doc(requireDb(), "users", uid));
}


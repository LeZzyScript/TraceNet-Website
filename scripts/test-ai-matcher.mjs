import assert from "node:assert/strict";
import {
  checkHardFilters,
  evaluateFaceGate,
  evaluateNameCheck,
  classifyMatchTier,
  computeWeightedMatch,
  computePhysicalAttributesScore,
  computeContextScore,
  cosineSimilarityPct,
  extractCanonicalTokens,
  rankCandidatesForReport,
  recommendFiswgTier,
  FISWG_TIERS,
  FISWG_FEATURES,
  compareFaceData,
  finalizeMatchTier,
  passesReviewCutoff,
} from "../lib/aiMatcher.js";
import { filterNearbyCases, computeHotspots } from "../lib/geo.js";

console.log("Running 5-Stage Gated AI Matcher (Filter -> Face Gate -> 65/20/15 -> Name Check -> Tiers) tests...");

const baseMissing = {
  id: "2038",
  type: "missing",
  name: "Juanito Santos",
  firstName: "Juanito",
  lastName: "Santos",
  age: 34,
  sex: "Male",
  height: 168,
  bodyBuild: "Slim",
  hair: "Short black wavy hair",
  distinguishingMarks: "Mole on left cheek, scar on right arm",
  eventDate: "2026-06-25",
  location: "Brgy. Labangon, Cebu City",
  barangay: "Labangon",
  description: "White blouse, blue jeans, wearing eyeglasses",
  photoUrl: "https://example.com/missing-juanito.jpg",
};

const baseSighting = {
  id: "s-101",
  type: "sighting",
  name: "Unidentified M.",
  age: 35,
  sex: "Male",
  height: 167,
  bodyBuild: "Slim",
  hair: "Short black hair",
  distinguishingMarks: "Small mole on cheek, scar on arm",
  eventDate: "2026-06-27",
  location: "Brgy. Tisa, Cebu City",
  barangay: "Tisa",
  description: "Wearing puti sinina, maong karsones, antipara",
  photoUrl: "https://example.com/found-101.jpg",
};

// 1. Stage 1: Hard Filters
assert.equal(
  checkHardFilters({ ...baseMissing, sex: "Male" }, { ...baseSighting, sex: "Female" }).passed,
  false,
  "Different genders must be hard-rejected"
);
assert.equal(
  checkHardFilters({ ...baseMissing, age: 60 }, { ...baseSighting, age: 12 }).passed,
  false,
  "Age gap > ±8 years must be hard-rejected"
);
assert.equal(
  checkHardFilters({ ...baseMissing, eventDate: "2026-06-25" }, { ...baseSighting, eventDate: "2026-06-20" }).passed,
  false,
  "Found date before missing date must be hard-rejected"
);
assert.equal(checkHardFilters(baseMissing, baseSighting).passed, true, "Compatible metadata passes Stage 1");

// 2. Stage 2: Face Gate (DeepFace verified cutoff — NO fabricated 80% scores)
const unverifiedPair = computeWeightedMatch(baseMissing, baseSighting);
assert.equal(unverifiedPair.rejected, true, "Unverified different photo URLs must NOT produce a fabricated match");
assert.equal(unverifiedPair.rejectedStage, "face_gate");
assert.equal(unverifiedPair.overallConfidence, 0);

const failedDeepFace = computeWeightedMatch(baseMissing, baseSighting, {
  verified: false,
  distance: 0.74,
  threshold: 0.68,
  model: "ArcFace",
});
assert.equal(failedDeepFace.rejected, true, "Distance > ArcFace 0.68 threshold must fail Face Gate");
assert.equal(failedDeepFace.rejectedStage, "face_gate");

const verifiedDeepFace = computeWeightedMatch(baseMissing, baseSighting, {
  verified: true,
  distance: 0.25,
  threshold: 0.68,
  model: "ArcFace",
});
assert.equal(verifiedDeepFace.rejected, false, "Verified DeepFace pair passes Face Gate");
assert.ok(verifiedDeepFace.overallConfidence >= 85, `Expected High tier (>=85%), got ${verifiedDeepFace.overallConfidence}`);
assert.equal(verifiedDeepFace.matchTier, "high");

// 3. Stage 3: Weighted Score (65% Face + 20% Physical + 15% Context) & zero-overlap gives 0
const physUnrelated = computePhysicalAttributesScore(
  { bodyBuild: "Slim", hair: "Long blonde", description: "Red dress" },
  { bodyBuild: "Heavy", hair: "Bald", description: "Black jacket" }
);
assert.equal(physUnrelated.physicalScore, 0, "Completely unrelated physical attributes must score 0");

const ctxSameArea = computeContextScore(baseMissing, baseSighting);
assert.ok(ctxSameArea.contextScore >= 85, `Nearby & 2 days apart should score high context, got ${ctxSameArea.contextScore}`);

// 4. Stage 4: Name Check (Adjustment, NOT a weight)
const nickMatch = evaluateNameCheck(
  { name: "Juanito Santos" },
  { name: "Jun Santos" }
);
assert.equal(nickMatch.status, "similar", "Nickname 'Jun' vs 'Juanito' should get +10% bonus");
assert.equal(nickMatch.bonus, 10);

const nameConflict = evaluateNameCheck(
  { name: "Juanito Santos" },
  { name: "Pedro Reyes" }
);
assert.equal(nameConflict.status, "conflict");
assert.equal(nameConflict.multiplier, 0.6);
assert.equal(nameConflict.nameConflict, true);
assert.equal(nameConflict.flag, "Name conflict – check");

const conflictScored = computeWeightedMatch(
  baseMissing,
  { ...baseSighting, name: "Pedro Reyes" },
  { verified: true, distance: 0.25, threshold: 0.68, model: "ArcFace" }
);
assert.equal(conflictScored.nameConflict, true);
assert.ok(conflictScored.flags.includes("Name conflict – check"));
assert.ok(
  conflictScored.overallConfidence < verifiedDeepFace.overallConfidence * 0.65,
  "Name conflict must multiply base score by 0.6"
);

// 5. Stage 5: Tiers (>=85 High, 70-84 Needs review, <70 Hidden)
assert.equal(classifyMatchTier(85).tier, "high");
assert.equal(classifyMatchTier(84.9).tier, "needs_review");
assert.equal(classifyMatchTier(70).tier, "needs_review");
assert.equal(classifyMatchTier(69.9).tier, "hidden");
assert.equal(classifyMatchTier(69.9).visible, false);

// 6. Multilingual token normalization + 512-d cosine + FISWG + Geo
const tokensA = extractCanonicalTokens("Wearing puti sinina, asul maong karsones, antipara");
for (const expected of ["white", "blouse", "blue", "jeans", "eyeglasses"]) {
  assert.ok(tokensA.has(expected), `Cebuano/Tagalog token should map to ${expected}`);
}
const vec = Array.from({ length: 512 }, (_, i) => Math.sin(i));
assert.equal(cosineSimilarityPct(vec, vec), 100);
assert.equal(FISWG_TIERS.length, 5);
assert.equal(FISWG_FEATURES.length, 6);
assert.equal(recommendFiswgTier(93).tier, 5);

const ranked = rankCandidatesForReport(
  { ...baseMissing, faceEmbedding: vec },
  [
    { ...baseSighting, faceEmbedding: vec },
    { ...baseSighting, id: "wrong-gender", sex: "Female", faceEmbedding: vec },
    { ...baseSighting, id: "wrong-age", age: 70, faceEmbedding: vec },
  ]
);
assert.equal(ranked.length, 1, "Only hard-filter + face-gate passing candidate should rank");
assert.equal(ranked[0].sightingReportId, "s-101");

// 7. DeepFace ensemble face data (ArcFace + Facenet512), borderline review, gender flags
const unit = (seed) => Array.from({ length: 512 }, (_, i) => Math.sin(i * seed + seed));
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const face = (arc, fn) => ({ version: 1, status: "ok", faces: [{ ArcFace: arc, Facenet512: fn }] });
const arcA = unit(1.1);
const fnA = unit(2.3);

const sameFace = compareFaceData(face(arcA, fnA), face(arcA, fnA));
assert.equal(sameFace.status, "verified", "Identical embeddings in both models must verify");

const otherFace = compareFaceData(face(arcA, fnA), face(unit(7.7), unit(9.1)));
assert.equal(otherFace.status, "rejected", "Unrelated embeddings must be rejected");

// ArcFace agrees, Facenet512 does not -> borderline, never High
const split = compareFaceData(face(arcA, fnA), face(arcA, unit(9.1)));
assert.equal(split.status, "borderline", "Model disagreement must go to human review");
assert.ok(split.facialScore <= 75);

const multiFace = compareFaceData(face(arcA, fnA), {
  version: 1,
  status: "ok",
  faces: [{ ArcFace: unit(7.7), Facenet512: unit(9.1) }, { ArcFace: arcA, Facenet512: fnA }],
});
assert.equal(multiFace.status, "verified", "Closest face in a multi-face photo must be used");

const ensembleMatch = computeWeightedMatch(
  { ...baseMissing, faceData: face(arcA, fnA) },
  { ...baseSighting, faceData: face(arcA, fnA) }
);
assert.equal(ensembleMatch.rejected, false);
assert.equal(ensembleMatch.faceStatus, "verified");

const borderlineMatch = computeWeightedMatch(
  { ...baseMissing, faceData: face(arcA, fnA) },
  { ...baseSighting, faceData: face(arcA, unit(9.1)) }
);
assert.equal(borderlineMatch.faceStatus, "borderline");
assert.notEqual(borderlineMatch.matchTier, "high", "Borderline face can never be High");
assert.ok(borderlineMatch.flags.some((f) => f.startsWith("Borderline face")));

const noFace = computeWeightedMatch(
  { ...baseMissing, faceData: face(arcA, fnA) },
  { ...baseSighting, faceData: { version: 1, status: "no_face", faces: [], error: "No face detected" } }
);
assert.equal(noFace.rejectedStage, "face_gate");
assert.ok(noFace.rejectedReasons[0].includes("found-person photo"));

// Gender: hard filter still rejects Male vs Female; "Other"/unknown does not
assert.equal(checkHardFilters({ ...baseMissing, sex: "Male" }, { ...baseSighting, sex: "" }).passed, true);
assert.equal(checkHardFilters({ ...baseMissing, sex: "Male" }, { ...baseSighting, sex: "Other" }).passed, true);
const genderFlagged = computeWeightedMatch(
  { ...baseMissing, faceData: face(arcA, fnA) },
  { ...baseSighting, faceData: { ...face(arcA, fnA), predictedGender: "female", genderConfidence: 97 } }
);
assert.equal(genderFlagged.rejected, false, "Photo gender estimate must never reject on its own");
assert.ok(genderFlagged.flags.some((f) => f.includes("appears female")));
assert.notEqual(genderFlagged.matchTier, "high", "Gender flag forces human review");

// Name conflict still penalised and never High
const ensembleConflict = computeWeightedMatch(
  { ...baseMissing, faceData: face(arcA, fnA) },
  { ...baseSighting, name: "Pedro Reyes", faceData: face(arcA, fnA) }
);
assert.equal(ensembleConflict.nameConflict, true);
assert.notEqual(ensembleConflict.matchTier, "high");

// Verified face with sparse attributes still surfaces for review (floor 55)
assert.equal(finalizeMatchTier(60, "verified", false, false).tier, "needs_review");
assert.equal(finalizeMatchTier(60, "verified", true, false).tier, "hidden");
assert.equal(finalizeMatchTier(58, "borderline", false, true).tier, "hidden");
assert.ok(passesReviewCutoff({ overallConfidence: 60, matchTier: "needs_review", visible: true }, 70));

// 8. Mobile app data: reporter-linked sightings and MM/DD/YYYY dates
assert.equal(
  checkHardFilters({ eventDate: "11/30/2026" }, { eventDate: "2026-11-29" }).passed,
  false,
  "Mobile MM/DD/YYYY date must not shift a day (found 11/29 is before missing 11/30)"
);
assert.equal(checkHardFilters({ eventDate: "11/30/2026" }, { eventDate: "11/30/2026" }).daysApart, 0);

const mobileMissing = {
  id: "EgdnWK", type: "missing", name: "Juan Dela Cruz", firstName: "Juan", lastName: "Dela Cruz",
  sex: "Male", age: 22, barangay: "Talamban", eventDate: "11/30/2026",
  latitude: 10.367, longitude: 123.913, photoUrl: "https://example.com/m.jpg", status: "forwarded",
};
const mobileSighting = {
  id: "1vWoEW", type: "sighting", missingReportId: "EgdnWK", name: "Juan Dela Cruz",
  barangay: "Talamban", eventDate: "11/30/2026", latitude: 10.368, longitude: 123.914,
  photoUrl: "https://example.com/s.jpg", status: "forwarded",
};
const linkedResult = computeWeightedMatch(mobileMissing, mobileSighting);
assert.equal(linkedResult.rejected, false, "Reporter-linked pair must not be dropped without DeepFace");
assert.equal(linkedResult.matchMode, "reporter_linked");
assert.equal(linkedResult.matchTier, "needs_review");
assert.equal(linkedResult.faceVerified, false);
assert.equal(linkedResult.facialScore, 0, "No fabricated face score");
assert.ok(linkedResult.overallConfidence > 0 && linkedResult.overallConfidence <= 84);
assert.ok(linkedResult.flags[0].includes("Reporter linked"));

const fromMissing = rankCandidatesForReport(mobileMissing, [mobileSighting, { ...mobileSighting, id: "other", missingReportId: "zzz" }]);
assert.deepEqual(fromMissing.map((m) => m.sightingReportId), ["1vWoEW"], "Scan from the missing case finds its linked sighting");
const fromSighting = rankCandidatesForReport({ ...mobileSighting, photoUrl: null, photoUrls: [] }, [mobileMissing]);
assert.equal(fromSighting.length, 1, "Linked sighting without a photo is still scanned");

const linkedVerified = computeWeightedMatch(
  { ...mobileMissing, faceData: face(arcA, fnA) },
  { ...mobileSighting, faceData: face(arcA, fnA) }
);
assert.equal(linkedVerified.faceStatus, "verified", "DeepFace-verified linked pair scores normally");
assert.equal(linkedVerified.nameCheckStatus, "linked", "Copied name gives no bonus");
assert.ok(linkedVerified.matchedAttributes.some((a) => a.includes("Linked to this case")));

const nearby = filterNearbyCases(10.308, 123.875, [baseMissing, baseSighting], 2);
assert.equal(nearby.length, 2);
const hotspots = computeHotspots([baseMissing, baseSighting]);
assert.equal(hotspots.length, 2);

console.log("✓ All 5-Stage Gated AI Matcher & Geo tests passed!");

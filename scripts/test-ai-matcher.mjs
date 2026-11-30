import assert from "node:assert/strict";
import {
  checkHardFilters,
  computeFacialSimilarity,
  computeTextSimilarity,
  computeWeightedMatch,
  evaluateNameCheck,
  rankCandidatesForReport,
  passesReviewCutoff,
  faceSimilarityFromDistance,
  cosineSimilarityPct,
  extractCanonicalTokens,
  recommendFiswgTier,
  FISWG_TIERS,
  FISWG_FEATURES,
  TEXT_ONLY_MAX,
  LINKED_MAX_CONFIDENCE,
} from "../lib/aiMatcher.js";
import { filterNearbyCases, computeHotspots } from "../lib/geo.js";

console.log("Running 80/20 AI matcher tests (DeepFace FaceNet 80% + description 20%)...");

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
  latitude: 10.3022,
  longitude: 123.8808,
  description: "White blouse, blue jeans, wearing eyeglasses",
  photoUrl: "https://example.com/missing-juanito.jpg",
};

const baseSighting = {
  id: "s-101",
  type: "sighting",
  name: "Unidentified M.",
  age: 35,
  sex: "Male",
  bodyBuild: "Slim",
  hair: "Short black hair",
  distinguishingMarks: "Small mole on cheek, scar on arm",
  eventDate: "2026-06-27",
  location: "Brgy. Tisa, Cebu City",
  barangay: "Tisa",
  latitude: 10.3,
  longitude: 123.87,
  description: "Wearing puti sinina, maong karsones, antipara",
  photoUrl: "https://example.com/found-101.jpg",
};

const unit = (seed) => Array.from({ length: 512 }, (_, i) => Math.sin(i * seed + seed));
const faceData = (emb) => ({ version: 2, status: "ok", faces: [{ Facenet512: emb }] });
const embA = unit(1.1);

// 1. Gender filter (kept): definite Male vs Female rejects; unknown / Other never does
assert.equal(checkHardFilters({ sex: "Male" }, { sex: "Female" }).passed, false);
assert.equal(checkHardFilters({ sex: "Male" }, { sex: "" }).passed, true);
assert.equal(checkHardFilters({ sex: "Male" }, { sex: "Other" }).passed, true);
const genderRejected = computeWeightedMatch(baseMissing, { ...baseSighting, sex: "Female" });
assert.equal(genderRejected.rejected, true);

// 2. No invented face score: without DeepFace embeddings the pair is text-only
const noService = computeWeightedMatch(baseMissing, baseSighting);
assert.equal(noService.faceVerified, false);
assert.equal(noService.facialScore, 0);
assert.equal(noService.matchMode, "text_only_unverified");
assert.ok(noService.overallConfidence <= TEXT_ONLY_MAX, "Text-only is capped below face-scored matches");
assert.ok(noService.flags.some((f) => f.includes("pending")));

// 3. 80/20 with DeepFace FaceNet embeddings (stored faceData)
const sameFace = computeWeightedMatch(
  { ...baseMissing, faceData: faceData(embA) },
  { ...baseSighting, faceData: faceData(embA) }
);
assert.equal(sameFace.matchMode, "multimodal_80_20");
assert.equal(sameFace.facialScore, 100);
const text = computeTextSimilarity(baseMissing, baseSighting).textScore;
assert.equal(sameFace.baseScore, Math.round((0.8 * 100 + 0.2 * text) * 10) / 10, "0.80 × face + 0.20 × text");
assert.equal(sameFace.matchTier, "high");
assert.equal(sameFace.matchTierLabel, "High Likelihood");

const otherFace = computeWeightedMatch(
  { ...baseMissing, faceData: faceData(embA) },
  { ...baseSighting, faceData: faceData(unit(7.7)) }
);
assert.ok(otherFace.facialScore < 30, `Different faces score low, got ${otherFace.facialScore}`);
assert.equal(otherFace.visible, false);

// Facial score from a DeepFace distance (same mapping as the Python service)
assert.equal(faceSimilarityFromDistance(0), 100);
assert.equal(faceSimilarityFromDistance(0.3), 80, "FaceNet threshold = 80% (High Likelihood boundary for the face)");
assert.equal(faceSimilarityFromDistance(0.6), 50, "2x threshold = 50% (Possible Match lower bound)");
assert.equal(faceSimilarityFromDistance(1), 0);
assert.equal(faceSimilarityFromDistance(0.1283), 91.4, "Real Talamban pair distance");
assert.equal(computeFacialSimilarity(baseMissing, { ...baseSighting, photoUrl: baseMissing.photoUrl }).score, 99.2);
assert.equal(computeFacialSimilarity(baseMissing, baseSighting, 87.5).score, 87.5, "Service face score is used");

// 4. Name check (kept): similar +10, conflict ×0.6 and never High
assert.equal(evaluateNameCheck({ name: "Juanito Santos" }, { name: "Jun Santos" }).status, "similar");
const conflict = computeWeightedMatch(
  { ...baseMissing, faceData: faceData(embA) },
  { ...baseSighting, name: "Pedro Reyes", faceData: faceData(embA) }
);
assert.equal(conflict.nameConflict, true);
assert.ok(conflict.flags.includes("Name conflict – check"));
assert.notEqual(conflict.matchTier, "high");
assert.ok(conflict.overallConfidence < sameFace.overallConfidence * 0.65);

// 5. Mobile app: reporter-linked sighting + MM/DD/YYYY dates
const mobileMissing = {
  id: "EgdnWK", type: "missing", name: "Juan Dela Cruz", sex: "Male", age: 22, barangay: "Talamban",
  eventDate: "11/30/2026", latitude: 10.367, longitude: 123.913, photoUrl: "https://example.com/m.jpg", status: "forwarded",
};
const mobileSighting = {
  id: "1vWoEW", type: "sighting", missingReportId: "EgdnWK", name: "Juan Dela Cruz", barangay: "Talamban",
  eventDate: "11/30/2026", latitude: 10.368, longitude: 123.914, photoUrl: "https://example.com/s.jpg", status: "forwarded",
};
assert.equal(checkHardFilters({ eventDate: "11/30/2026" }, { eventDate: "11/30/2026" }).daysApart, 0);
const linked = computeWeightedMatch(mobileMissing, mobileSighting);
assert.equal(linked.matchMode, "reporter_linked");
assert.equal(linked.matchTier, "needs_review");
assert.equal(linked.facialScore, 0);
assert.ok(linked.overallConfidence <= LINKED_MAX_CONFIDENCE);
assert.equal(linked.nameCheckStatus, "linked", "Copied name gives no bonus");
const fromMissing = rankCandidatesForReport(mobileMissing, [mobileSighting]);
assert.deepEqual(fromMissing.map((m) => m.sightingReportId), ["1vWoEW"]);
const noPhotoSighting = rankCandidatesForReport({ ...mobileSighting, photoUrl: null }, [mobileMissing]);
assert.equal(noPhotoSighting.length, 1, "Linked sighting without a photo is still scanned");
assert.ok(passesReviewCutoff(linked, 70));

// 6. Helpers, FISWG, geo
const tokensA = extractCanonicalTokens("Wearing puti sinina, asul maong karsones, antipara");
for (const expected of ["white", "blouse", "blue", "jeans", "eyeglasses"]) {
  assert.ok(tokensA.has(expected), `Cebuano/Tagalog token should map to ${expected}`);
}
assert.equal(cosineSimilarityPct(embA, embA), 100);
assert.equal(FISWG_TIERS.length, 5);
assert.equal(FISWG_FEATURES.length, 6);
assert.equal(recommendFiswgTier(93).tier, 5);
assert.equal(filterNearbyCases(10.308, 123.875, [baseMissing, baseSighting], 2).length, 2);
assert.equal(computeHotspots([baseMissing, baseSighting]).length, 2);

console.log("✓ All 80/20 AI matcher & geo tests passed!");

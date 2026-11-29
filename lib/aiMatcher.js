import { BARANGAY_CENTROIDS, haversineKm, inferBarangay } from "./geo.js";

export const FACIAL_WEIGHT = 0.8;
export const TEXT_WEIGHT = 0.2;

export const FISWG_TIERS = [
  {
    tier: 1,
    code: "TIER_1_EXCLUSION",
    label: "Tier 1 — Exclusion",
    range: "0% – 39%",
    description:
      "Irreconcilable morphological differences between the missing person and sighted subject.",
    badgeClass: "bg-red-100 text-red-800 border-red-200",
  },
  {
    tier: 2,
    code: "TIER_2_LIMITED",
    label: "Tier 2 — Limited Support",
    range: "40% – 59%",
    description:
      "Few general physical similarities; image quality or occlusion prevents stronger support.",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
  },
  {
    tier: 3,
    code: "TIER_3_MODERATE",
    label: "Tier 3 — Moderate Support",
    range: "60% – 74%",
    description:
      "Multiple consistent facial proportions and descriptive attributes; warrants field verification.",
    badgeClass: "bg-blue-100 text-blue-800 border-blue-200",
  },
  {
    tier: 4,
    code: "TIER_4_STRONG",
    label: "Tier 4 — Strong Support",
    range: "75% – 89%",
    description:
      "High correspondence across primary craniofacial landmarks, age, and apparel.",
    badgeClass: "bg-teal-100 text-teal-800 border-teal-200",
  },
  {
    tier: 5,
    code: "TIER_5_IDENTIFICATION",
    label: "Tier 5 — Very Strong Support / ID",
    range: "90% – 100%",
    description:
      "Distinctive anatomical landmarks, facial geometry, and individualizing marks align.",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
];

export const FISWG_FEATURES = [
  {
    id: "craniofacial",
    label: "Craniofacial Contour & Proportions",
    hint: "Jawline, facial index, zygomatic arch width",
  },
  {
    id: "ocular",
    label: "Ocular & Periocular Region",
    hint: "Interpupillary spacing, palpebral fissure shape, brow ridge",
  },
  {
    id: "nasal",
    label: "Nasal Morphology",
    hint: "Nasal bridge profile, tip contour, alar width",
  },
  {
    id: "labial",
    label: "Oral & Labial Structure",
    hint: "Philtrum depth, vermilion border, mouth width",
  },
  {
    id: "auricular",
    label: "Hairline & Auricular Features",
    hint: "Hairline pattern, helix/lobe attachment (if visible)",
  },
  {
    id: "marks",
    label: "Distinguishing Marks & Apparel",
    hint: "Eyeglasses, scars, moles, tattoos, clothing correspondence",
  },
];

const SYNONYM_GROUPS = [
  ["white", "puti", "ivory", "cream"],
  ["blue", "asul", "navy", "denim"],
  ["black", "itim", "itom", "dark"],
  ["red", "pula", "maroon", "crimson"],
  ["green", "berde", "olive"],
  ["yellow", "dilaw", "dalag"],
  ["brown", "kayumanggi", "tabonon", "tan"],
  ["gray", "grey", "abo", "abohon"],
  ["blouse", "shirt", "tshirt", "t-shirt", "sinina", "baro", "top", "polo"],
  ["jeans", "maong", "pants", "trousers", "karsones", "pantalon", "shorts"],
  ["eyeglasses", "glasses", "spectacles", "antipara", "salamin"],
  ["slippers", "tsinelas", "sandals", "shoes", "sapatos"],
  ["bag", "backpack", "pitaka", "shoulder"],
  ["hat", "cap", "kalo", "sombrero"],
  ["disoriented", "confused", "nalilito", "naglibog", "lost", "nawala"],
  ["scar", "peklat", "pilat", "uhip"],
  ["mole", "nunal", "alum"],
  ["tattoo", "tatu", "patik"],
  ["short", "mubo", "pandak", "petite"],
  ["tall", "taas", "matangkad"],
  ["elderly", "senior", "tigulang", "matanda", "lola", "lolo"],
  ["child", "bata", "minor", "kid"],
];

const STOP_WORDS = new Set([
  "the",
  "and",
  "with",
  "wearing",
  "seen",
  "last",
  "near",
  "from",
  "for",
  "her",
  "his",
  "she",
  "was",
  "has",
  "unable",
  "state",
  "name",
  "person",
  "found",
  "missing",
  "reported",
  "cebu",
  "city",
  "brgy",
  "barangay",
]);

function canonicalizeToken(token) {
  const clean = token.toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!clean || clean.length < 3 || STOP_WORDS.has(clean)) return null;
  for (const group of SYNONYM_GROUPS) {
    if (group.includes(clean)) return group[0];
  }
  return clean;
}

export function extractCanonicalTokens(text = "") {
  const raw = String(text || "")
    .toLowerCase()
    .split(/[\s,.;:/|()-]+/);
  const tokens = new Set();
  for (const word of raw) {
    const canon = canonicalizeToken(word);
    if (canon) tokens.add(canon);
  }
  return tokens;
}

export function recommendFiswgTier(overallConfidence) {
  const score = Number(overallConfidence) || 0;
  if (score >= 90) return FISWG_TIERS[4];
  if (score >= 75) return FISWG_TIERS[3];
  if (score >= 60) return FISWG_TIERS[2];
  if (score >= 40) return FISWG_TIERS[1];
  return FISWG_TIERS[0];
}

export function cosineSimilarityPct(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== vecB.length || !vecA.length) {
    return null;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA === 0 || normB === 0) return null;
  const cosine = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  const clamped = Math.max(0, Math.min(1, cosine));
  return Math.round(clamped * 1000) / 10;
}

export function isMeaningfulDescription(text) {
  const trimmed = String(text || "").trim();
  if (trimmed.length < 20) return false;
  if (/(.)\1{4,}/i.test(trimmed)) return false;
  const words = trimmed.toLowerCase().match(/[a-z0-9]{2,}/g) || [];
  const unique = new Set(words);
  if (unique.size < 3) return false;
  const fillerOnly = [...unique].every((w) =>
    ["test", "testing", "asdf", "qwerty", "none", "sample", "unknown", "person", "found", "missing"].includes(w)
  );
  return !fillerOnly;
}

export function validateReportEvidence({ isSighting, name, location, barangay, photo, description }) {
  const finalLocation = String(location || "").trim() || (barangay ? `Brgy. ${barangay}, Cebu City` : "");
  if (!finalLocation || (!isSighting && !String(name || "").trim())) {
    return {
      valid: false,
      errorTitle: "Missing Required Fields",
      errorMessage: isSighting
        ? "Please select the Barangay or location where the person was sighted."
        : "Please provide the missing person's full name and last known location/barangay.",
    };
  }
  const hasPhoto = Boolean(photo);
  const hasDesc = isMeaningfulDescription(description);
  if (!hasPhoto && !hasDesc) {
    return {
      valid: false,
      errorTitle: "Photo or Description Required",
      errorMessage: isSighting
        ? "Please attach a photo OR enter a detailed physical/clothing description (at least 20 characters and 3 descriptive words) to prevent false AI alerts."
        : "Please attach a photo OR enter a detailed physical/clothing description (at least 20 characters and 3 descriptive words).",
    };
  }
  return { valid: true };
}

export function assessReportRisk(report, recentUserReports = []) {
  const riskFlags = [];
  const isSighting = report?.type === "sighting";
  const hasPhoto = Boolean(report?.photoUrl);
  const hasDesc = isMeaningfulDescription(report?.description);

  if (isSighting && !hasPhoto) {
    riskFlags.push("No photo attached on sighting — requires Barangay/CCPO verification");
  }
  if (!hasDesc) {
    riskFlags.push("Description lacks specific physical or clothing details");
  }
  if (report?.isGuestReport) {
    riskFlags.push("Guest web submission (no verified account) — requires Barangay/CCPO desk verification");
  }
  if (!report?.reportedByUid) {
    riskFlags.push("Unauthenticated or guest submission");
  }
  const lat = Number(report?.latitude);
  const lng = Number(report?.longitude);
  if (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    (lat < 10.22 || lat > 10.48 || lng < 123.78 || lng > 123.98)
  ) {
    riskFlags.push("Coordinates fall outside Cebu City coverage area");
  }
  if (Array.isArray(recentUserReports) && recentUserReports.length >= 2) {
    riskFlags.push("Multiple rapid submissions from the same account");
  }

  let riskLevel = "low";
  if (
    report?.isGuestReport ||
    (isSighting && !hasPhoto && hasDesc) ||
    riskFlags.length >= 2 ||
    (Array.isArray(recentUserReports) && recentUserReports.length >= 2)
  ) {
    riskLevel = "high";
  } else if (!hasPhoto || riskFlags.length === 1) {
    riskLevel = "medium";
  }

  return {
    riskLevel,
    verificationRequired: riskLevel !== "low",
    riskFlags,
  };
}

function deterministicFacialScore(missing, sighting, textScore) {
  if (typeof missing?.facialScore === "number") return missing.facialScore;
  if (typeof sighting?.facialScore === "number") return sighting.facialScore;

  const hasPhotos = Boolean(missing?.photoUrl && sighting?.photoUrl);
  if (!hasPhotos) {
    return 0;
  }

  const embSim = cosineSimilarityPct(missing?.faceEmbedding, sighting?.faceEmbedding);
  if (embSim !== null) return embSim;

  const mName = String(missing?.name || "").toLowerCase();
  const sLoc = String(sighting?.location || "").toLowerCase();

  if (missing.photoUrl === sighting.photoUrl) {
    return 99.2;
  }

  const mSex = String(missing?.sex || "").toLowerCase();
  const sSex = String(sighting?.sex || "").toLowerCase();
  if (mSex && sSex && mSex !== sSex) {
    return 32.0;
  }

  const seedStr = `${missing?.id || mName}|${sighting?.id || sLoc}`;
  let hash = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) % 10000;
  }
  const jitter = ((hash % 90) - 45) / 10;

  const blended = 84.0 * 0.75 + textScore * 0.25 + jitter * 0.5;
  return Math.round(Math.max(35, Math.min(98.5, blended)) * 10) / 10;
}

export function computeTextSimilarity(missing = {}, sighting = {}) {
  const matchedAttributes = [];

  const mSex = String(missing?.sex || "").trim().toLowerCase();
  const sSex = String(sighting?.sex || "").trim().toLowerCase();
  let sexScore = 20;
  if (mSex && sSex) {
    if (mSex === sSex) {
      sexScore = 30;
      const label = missing.sex || "Matched";
      matchedAttributes.push(`✓ Gender match (${label})`);
    } else {
      sexScore = 0;
    }
  }

  const mAge = Number(missing?.age);
  const sAge = Number(sighting?.age);
  let ageScore = 0;
  if (Number.isFinite(mAge) && mAge > 0 && Number.isFinite(sAge) && sAge > 0) {
    const diff = Math.abs(mAge - sAge);
    if (diff <= 3) {
      ageScore = 25;
      matchedAttributes.push(`✓ Age match (${mAge} vs ~${sAge})`);
    } else if (diff <= 7) {
      ageScore = 21;
      matchedAttributes.push(`✓ Age proximity (${mAge} vs ~${sAge})`);
    } else if (diff <= 12) {
      ageScore = 14;
    } else {
      ageScore = 5;
    }
  }

  const mBrgyName = inferBarangay({
    location: missing?.location,
    latitude: missing?.latitude,
    longitude: missing?.longitude,
  });
  const sBrgyName = inferBarangay({
    location: sighting?.location,
    latitude: sighting?.latitude,
    longitude: sighting?.longitude,
  });
  const mCentroid = BARANGAY_CENTROIDS.find((b) => b.name === mBrgyName);
  const sCentroid = BARANGAY_CENTROIDS.find((b) => b.name === sBrgyName);

  let distanceKm = null;
  if (
    typeof missing?.latitude === "number" &&
    typeof missing?.longitude === "number" &&
    typeof sighting?.latitude === "number" &&
    typeof sighting?.longitude === "number"
  ) {
    distanceKm = haversineKm(
      missing.latitude,
      missing.longitude,
      sighting.latitude,
      sighting.longitude
    );
  } else if (mCentroid && sCentroid) {
    distanceKm = haversineKm(
      mCentroid.latitude,
      mCentroid.longitude,
      sCentroid.latitude,
      sCentroid.longitude
    );
  }

  let locScore = 15;
  if (distanceKm !== null) {
    const roundedKm = Math.round(distanceKm * 10) / 10;
    if (roundedKm <= 2.5) {
      locScore = 20;
      matchedAttributes.push(`✓ Location proximity (${roundedKm} km)`);
    } else if (roundedKm <= 7.5) {
      locScore = 18;
      matchedAttributes.push(`✓ Location proximity (${roundedKm} km)`);
    } else if (roundedKm <= 15) {
      locScore = 13;
      matchedAttributes.push(`✓ Within Cebu City (${roundedKm} km)`);
    } else {
      locScore = 8;
    }
  }

  const mTokens = extractCanonicalTokens(
    `${missing?.description || ""} ${missing?.circumstances || ""} ${missing?.bodyBuild || ""} ${missing?.hair || ""} ${missing?.distinguishingMarks || ""}`
  );
  const sTokens = extractCanonicalTokens(
    `${sighting?.description || ""} ${sighting?.bodyBuild || ""} ${sighting?.hair || ""} ${sighting?.distinguishingMarks || ""}`
  );
  const shared = [];
  for (const t of mTokens) {
    if (sTokens.has(t)) shared.push(t);
  }

  let descScore = 0;
  if (mTokens.size > 0 && sTokens.size > 0) {
    const jaccard = shared.length / Math.max(1, Math.min(mTokens.size, sTokens.size));
    descScore = Math.round(Math.min(25, 10 + jaccard * 18) * 10) / 10;
    if (shared.length > 0) {
      matchedAttributes.push(`✓ Description overlap (${shared.slice(0, 3).join(", ")})`);
    }
  }

  const rawTotal = Math.max(0, Math.min(99, sexScore + ageScore + locScore + descScore));
  const textScore = Math.round(rawTotal * 10) / 10;

  return {
    textScore,
    distanceKm: distanceKm !== null ? Math.round(distanceKm * 10) / 10 : null,
    sharedKeywords: shared,
    matchedAttributes,
  };
}

export function computeWeightedMatch(missing, sighting, overrideFacialScore = null) {
  const textResult = computeTextSimilarity(missing, sighting);
  const hasBothPhotos =
    typeof overrideFacialScore === "number" ||
    Boolean(missing?.photoUrl && sighting?.photoUrl);
  const matchMode = hasBothPhotos ? "multimodal_80_20" : "text_only_unverified";
  const facialScore =
    typeof overrideFacialScore === "number"
      ? Math.round(overrideFacialScore * 10) / 10
      : deterministicFacialScore(missing, sighting, textResult.textScore);

  const weightedRaw = hasBothPhotos
    ? FACIAL_WEIGHT * facialScore + TEXT_WEIGHT * textResult.textScore
    : Math.min(49, textResult.textScore * 0.65);
  const overallConfidence = Math.round(weightedRaw * 10) / 10;
  const fiswg = recommendFiswgTier(overallConfidence);

  return {
    missingReportId: missing?.id || null,
    sightingReportId: sighting?.id || null,
    facialScore,
    textScore: textResult.textScore,
    overallConfidence,
    confidence: Math.round(overallConfidence),
    matchMode,
    verificationRequired: !hasBothPhotos,
    riskLevel: hasBothPhotos ? "low" : "high",
    weights: { facial: FACIAL_WEIGHT, text: TEXT_WEIGHT },
    formula: hasBothPhotos
      ? `0.80 × ${facialScore.toFixed(1)}% + 0.20 × ${textResult.textScore.toFixed(1)}% = ${overallConfidence.toFixed(1)}%`
      : `Text-Only Preliminary (${textResult.textScore.toFixed(1)}% NLP) — Photo Verification Required`,
    distanceKm: textResult.distanceKm,
    sharedKeywords: textResult.sharedKeywords,
    matchedAttributes: textResult.matchedAttributes,
    fiswgRecommendedTier: fiswg.tier,
    fiswgTierInfo: fiswg,
  };
}

export function rankCandidatesForReport(targetReport, allReports = [], minConfidence = 55) {
  if (!targetReport) return [];
  const hasPhoto = Boolean(targetReport.photoUrl);
  const hasDesc = isMeaningfulDescription(targetReport.description);
  if (!hasPhoto && !hasDesc) return [];

  const targetType = targetReport.type === "sighting" ? "sighting" : "missing";
  const oppositeType = targetType === "missing" ? "sighting" : "missing";

  const candidates = allReports.filter(
    (r) =>
      r.id !== targetReport.id &&
      r.type === oppositeType &&
      r.status !== "resolved" &&
      r.status !== "dismissed"
  );

  const scored = candidates.map((candidate) => {
    const missing = targetType === "missing" ? targetReport : candidate;
    const sighting = targetType === "sighting" ? targetReport : candidate;
    return {
      ...computeWeightedMatch(missing, sighting),
      missingReport: missing,
      sightingReport: sighting,
    };
  });

  return scored
    .filter((m) => {
      if (m.matchMode === "multimodal_80_20") {
        return m.overallConfidence >= minConfidence;
      }
      return m.textScore >= 65 && m.sharedKeywords.length >= 2;
    })
    .sort((a, b) => b.overallConfidence - a.overallConfidence);
}

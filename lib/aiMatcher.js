import { BARANGAY_CENTROIDS, haversineKm, inferBarangay } from "./geo.js";

// TraceNet AI-Assisted Matching Engine (manuscript Ch. III, AI-Assisted Matching Engine Module):
// two parallel algorithms — facial recognition (DeepFace / FaceNet embeddings, cosine
// similarity) and text description matching (spaCy / token NLP) — combined into one
// match confidence score that is queued for human review by barangay / CCPO officials.
export const FACIAL_WEIGHT = 0.8;
export const TEXT_WEIGHT = 0.2;
export const FACE_WEIGHT = FACIAL_WEIGHT; // legacy alias

export const FACE_MODEL = "Facenet512";
export const FACE_THRESHOLD = 0.3; // DeepFace's Facenet512 cosine-distance cutoff
export const DEFAULT_FACE_THRESHOLD = FACE_THRESHOLD;
export const FACE_DATA_VERSION = 2;

export const TIER_HIGH_MIN = 85;
export const TIER_REVIEW_MIN = 70;
export const SCAN_MIN_CONFIDENCE = 60; // face-scored pairs are queued for review from here
export const TEXT_ONLY_MIN_TEXT = 65; // text-only pairs need this description score…
export const TEXT_ONLY_MIN_SHARED = 2; // …and this many shared keywords
export const TEXT_ONLY_MAX = 49; // text-only (no face score) never reads like a face match
export const LINKED_MAX_CONFIDENCE = 75;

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

const UNKNOWN_NAME_PATTERNS = [
  /^$/,
  /^unidentified(\s+(person|male|female|man|woman|boy|girl|child|f\.?|m\.?))?$/i,
  /^unknown(\s+person)?$/i,
  /^(n\/a|na|none|nil|-+)$/i,
  /^(john|jane)\s+doe$/i,
  /^(babaye|lalaki|bata)\s+nakit-?an$/i,
];

const NICKNAME_GROUPS = [
  ["jun", "juan", "juanito", "junior"],
  ["boy", "roberto", "rodrigo", "ernesto"],
  ["bong", "ferdinand", "francisco", "bonifacio"],
  ["dodong", "eduardo", "rodrigo", "ricardo"],
  ["inday", "maria", "mary"],
  ["nene", "elena", "irene", "helen"],
  ["toto", "antonio", "roberto", "tomas"],
  ["tony", "antonio", "anthony"],
  ["mon", "ramon", "raymond"],
  ["joe", "joey", "jose", "joseph"],
  ["mike", "michael", "miguel"],
  ["chris", "cris", "christian", "christopher", "cristina", "christine"],
  ["beth", "liza", "elizabeth"],
  ["kat", "kate", "kathy", "katherine", "katrina", "catherine"],
  ["jen", "jenny", "jennifer"],
  ["dan", "danny", "daniel", "danilo"],
  ["alex", "alexander", "alexandra", "alejandro"],
  ["sam", "samuel", "samantha"],
  ["pat", "patricia", "patrick"],
  ["nick", "nico", "nicholas", "nicolas"],
  ["ma", "maria", "mary"],
  ["mar", "mario", "marvin", "mark", "marco"],
];

const BODY_BUILD_ORDER = ["slim", "average", "athletic", "heavy"];

function normalizeSex(value) {
  const s = String(value || "").trim().toLowerCase();
  if (!s || s === "unknown" || s === "unspecified" || s === "n/a") return "";
  if (s === "m" || s === "male" || s === "man" || s === "boy" || s === "lalaki") return "male";
  if (s === "f" || s === "female" || s === "woman" || s === "girl" || s === "babaye") return "female";
  return s;
}

function parseDateOnly(value) {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  }
  const str = String(value).trim();
  if (!str) return null;
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }
  // Mobile app format MM/DD/YYYY — read as a calendar date (no time-zone shift).
  const usMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (usMatch) {
    return Date.UTC(Number(usMatch[3]), Number(usMatch[1]) - 1, Number(usMatch[2]));
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function stringSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  return 1 - levenshtein(a, b) / maxLen;
}

function areNicknameEquivalents(t1, t2) {
  if (!t1 || !t2) return false;
  if (t1 === t2) return true;
  for (const group of NICKNAME_GROUPS) {
    if (group.includes(t1) && group.includes(t2)) return true;
  }
  const shorter = t1.length <= t2.length ? t1 : t2;
  const longer = t1.length <= t2.length ? t2 : t1;
  if (shorter.length >= 3 && longer.startsWith(shorter)) return true;
  return false;
}

function extractKnownName(report = {}) {
  const combined =
    [report.firstName, report.middleName, report.lastName]
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .join(" ") || String(report.name || "").trim();
  const cleaned = combined.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  for (const pat of UNKNOWN_NAME_PATTERNS) {
    if (pat.test(cleaned)) return "";
  }
  return cleaned;
}

function tokenizeName(nameStr) {
  return String(nameStr || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}
/**
 * Gender check (kept from the strict version, as requested): a definite Male vs Female
 * disagreement rejects the pair. "Other" / unknown never rejects.
 */
export function checkHardFilters(missing = {}, sighting = {}) {
  const reasons = [];
  const mSex = normalizeSex(missing.sex || missing.gender);
  const sSex = normalizeSex(sighting.sex || sighting.gender);
  const definite = (s) => s === "male" || s === "female";
  if (definite(mSex) && definite(sSex) && mSex !== sSex) {
    reasons.push(`Gender mismatch (${missing.sex || missing.gender} vs ${sighting.sex || sighting.gender})`);
  }

  const missingDay = parseDateOnly(missing.eventDate || missing.dateMissing);
  const foundDay = parseDateOnly(sighting.eventDate);
  return {
    passed: reasons.length === 0,
    reasons,
    daysApart:
      missingDay !== null && foundDay !== null && foundDay >= missingDay
        ? Math.round((foundDay - missingDay) / 86400000)
        : null,
  };
}

// ---------------------------------------------------------------------------
// Facial recognition (80%): DeepFace FaceNet embeddings + cosine similarity
// ---------------------------------------------------------------------------

function reportPhotoUrls(report = {}) {
  const urls = [];
  for (const u of [...(Array.isArray(report.photoUrls) ? report.photoUrls : []), report.photoUrl]) {
    if (u && typeof u === "string" && !urls.includes(u)) urls.push(u);
  }
  return urls;
}

function sharesPhoto(a = {}, b = {}) {
  const bUrls = new Set(reportPhotoUrls(b));
  return reportPhotoUrls(a).some((u) => bUrls.has(u));
}

/**
 * DeepFace cosine distance -> facial similarity %, anchored to the FaceNet verification
 * threshold (Schroff et al., 2015; DeepFace Facenet512 = 0.30) and the RRL's confidence
 * tiers (High Likelihood / Possible Match / Unlikely, after Bacci et al., 2021 / FISWG):
 *   d <= T      -> 80–100  same identity by FaceNet's own decision threshold
 *   T < d <= 2T -> 50–80   possible match, left to human morphological review
 *   d > 2T      ->  0–50   unlikely
 * Same mapping as the Python service.
 */
export function faceSimilarityFromDistance(distance, threshold = FACE_THRESHOLD) {
  const d = Math.max(0, Number(distance) || 0);
  const T = threshold;
  let sim;
  if (d <= T) sim = 100 - 20 * (d / T);
  else if (d <= 2 * T) sim = 80 - 30 * ((d - T) / T);
  else sim = 50 * Math.max(0, (1 - d) / (1 - 2 * T));
  return Math.round(Math.max(0, Math.min(100, sim)) * 10) / 10;
}

export const TIER_LABELS = {
  high: "High Likelihood",
  needs_review: "Possible Match",
  hidden: "Unlikely",
};

/** FaceNet embeddings stored on a report as `faceData` (computed by the AI service). */
function faceEmbeddingsOf(report = {}) {
  const fd = report?.faceData;
  if (!fd || typeof fd !== "object" || fd.status !== "ok") return [];
  return (fd.faces || []).map((f) => f?.[FACE_MODEL]).filter((v) => Array.isArray(v) && v.length);
}

/**
 * Facial similarity for a pair, or null when it can't be measured without inventing a
 * number (no photo on one side, or the AI service hasn't produced embeddings yet).
 */
export function computeFacialSimilarity(missing = {}, sighting = {}, override = null) {
  if (typeof override === "number" && Number.isFinite(override)) {
    return { score: Math.round(override * 10) / 10, source: "stored" };
  }
  if (!reportPhotoUrls(missing).length || !reportPhotoUrls(sighting).length) {
    return { score: null, source: "no_photo", note: "Both reports need a photo for facial matching" };
  }
  if (sharesPhoto(missing, sighting)) return { score: 99.2, source: "same_photo" };

  const mEmb = faceEmbeddingsOf(missing);
  const sEmb = faceEmbeddingsOf(sighting);
  if (mEmb.length && sEmb.length) {
    let best = null;
    for (const a of mEmb) {
      for (const b of sEmb) {
        const sim = cosineSimilarityPct(a, b);
        if (sim === null) continue;
        const d = 1 - sim / 100;
        if (best === null || d < best) best = d;
      }
    }
    if (best !== null) {
      return { score: faceSimilarityFromDistance(best), source: "embedding", distance: best };
    }
  }

  const legacy = cosineSimilarityPct(missing?.faceEmbedding, sighting?.faceEmbedding);
  if (legacy !== null) return { score: legacy, source: "embedding" };

  const noFace = [missing, sighting].find((r) => r?.faceData?.status === "no_face");
  if (noFace) {
    return {
      score: null,
      source: "no_face",
      note: `No face detected in the ${noFace === missing ? "missing-person" : "found-person"} photo`,
    };
  }
  return { score: null, source: "pending", note: "Facial similarity pending — AI service not reached" };
}

// ---------------------------------------------------------------------------
// Text description matching (20%): sex, age, location, description keywords
// ---------------------------------------------------------------------------

export function computeTextSimilarity(missing = {}, sighting = {}) {
  const matchedAttributes = [];

  const mSex = normalizeSex(missing?.sex);
  const sSex = normalizeSex(sighting?.sex);
  let sexScore = 20;
  if (mSex && sSex) {
    if (mSex === sSex) {
      sexScore = 30;
      matchedAttributes.push(`✓ Gender match (${missing.sex})`);
    } else {
      sexScore = 0;
    }
  }

  const mAge = Number(missing?.age);
  const sAge = Number(sighting?.age);
  let ageScore = 18; // neutral when either age is unknown (same as the Python service)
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
    location: [missing?.barangay, missing?.location].filter(Boolean).join(" "),
    latitude: missing?.latitude,
    longitude: missing?.longitude,
  });
  const sBrgyName = inferBarangay({
    location: [sighting?.barangay, sighting?.location].filter(Boolean).join(" "),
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
    distanceKm = haversineKm(missing.latitude, missing.longitude, sighting.latitude, sighting.longitude);
  } else if (mCentroid && sCentroid) {
    distanceKm = haversineKm(mCentroid.latitude, mCentroid.longitude, sCentroid.latitude, sCentroid.longitude);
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

  let descScore = 14; // neutral when either side has no description (same as the Python service)
  if (mTokens.size > 0 && sTokens.size > 0) {
    const jaccard = shared.length / Math.max(1, Math.min(mTokens.size, sTokens.size));
    descScore = Math.round(Math.min(25, 10 + jaccard * 18) * 10) / 10;
    if (shared.length > 0) {
      matchedAttributes.push(`✓ Description overlap (${shared.slice(0, 3).join(", ")})`);
    }
  }

  const textScore = Math.round(Math.max(0, Math.min(99, sexScore + ageScore + locScore + descScore)) * 10) / 10;
  return {
    textScore,
    distanceKm: distanceKm !== null ? Math.round(distanceKm * 10) / 10 : null,
    sharedKeywords: shared,
    matchedAttributes,
  };
}

// ---------------------------------------------------------------------------
// Name check (kept from the strict version, as requested)
// ---------------------------------------------------------------------------

/**
 * - Either name unknown/unidentified: neutral.
 * - Similar (incl. nicknames like "Jun" vs "Juanito"): +10 bonus.
 * - Clearly different: score × 0.6 and flagged "Name conflict – check".
 */
export function evaluateNameCheck(missing = {}, sighting = {}) {
  const neutral = { status: "unknown", bonus: 0, multiplier: 1, nameConflict: false, flag: null, matchedAttribute: null };
  const mName = extractKnownName(missing);
  const sName = extractKnownName(sighting);
  if (!mName || !sName) return neutral;

  const mNorm = mName.toLowerCase().replace(/[^a-z\s]/g, "").replace(/\s+/g, " ").trim();
  const sNorm = sName.toLowerCase().replace(/[^a-z\s]/g, "").replace(/\s+/g, " ").trim();
  const fullSim = stringSimilarity(mNorm, sNorm);
  const mTokens = tokenizeName(mNorm);
  const sTokens = tokenizeName(sNorm);
  let matchedTokenPairs = 0;
  for (const mt of mTokens) {
    if (sTokens.some((st) => areNicknameEquivalents(mt, st) || stringSimilarity(mt, st) >= 0.8)) {
      matchedTokenPairs += 1;
    }
  }
  const tokenOverlapRatio = matchedTokenPairs / Math.max(1, Math.min(mTokens.length, sTokens.length));

  if (fullSim >= 0.72 || tokenOverlapRatio >= 0.5) {
    return {
      status: "similar",
      bonus: 10,
      multiplier: 1,
      nameConflict: false,
      flag: null,
      matchedAttribute: `✓ Name similarity bonus (+10%: ${mName} ↔ ${sName})`,
    };
  }
  if (fullSim < 0.45 && matchedTokenPairs === 0) {
    return {
      status: "conflict",
      bonus: 0,
      multiplier: 0.6,
      nameConflict: true,
      flag: "Name conflict – check",
      matchedAttribute: null,
    };
  }
  return { ...neutral, status: "partial" };
}

/** The mobile app saves the case a citizen picked as `missingReportId` on the sighting. */
export function isReporterLinked(missing = {}, sighting = {}) {
  return Boolean(missing?.id && sighting?.missingReportId && sighting.missingReportId === missing.id);
}

export function classifyMatchTier(score) {
  const s = Number(score) || 0;
  if (s >= TIER_HIGH_MIN) return { tier: "high", label: TIER_LABELS.high, visible: true };
  if (s >= TIER_REVIEW_MIN) return { tier: "needs_review", label: TIER_LABELS.needs_review, visible: true };
  return { tier: "hidden", label: TIER_LABELS.hidden, visible: false };
}

// ---------------------------------------------------------------------------
// Combined match confidence score
// ---------------------------------------------------------------------------

/**
 * 80% facial similarity + 20% description similarity, then the name check.
 * When the face can't be measured the pair is text-only ("photo verification required"),
 * capped at 49% — a facial score is never invented.
 */
export function computeWeightedMatch(missing = {}, sighting = {}, overrideFacialScore = null) {
  const base = {
    missingReportId: missing?.id || null,
    sightingReportId: sighting?.id || null,
    weights: { facial: FACIAL_WEIGHT, text: TEXT_WEIGHT },
  };

  const hard = checkHardFilters(missing, sighting);
  if (!hard.passed) {
    const fiswg = recommendFiswgTier(0);
    return {
      ...base,
      rejected: true,
      rejectedStage: "gender_filter",
      rejectedReasons: hard.reasons,
      faceVerified: false,
      faceStatus: "not_evaluated",
      facialScore: 0,
      textScore: 0,
      overallConfidence: 0,
      confidence: 0,
      matchMode: "rejected_gender",
      matchTier: "hidden",
      matchTierLabel: "Hidden",
      visible: false,
      nameCheckStatus: "not_evaluated",
      nameConflict: false,
      flags: hard.reasons,
      verificationRequired: true,
      riskLevel: "high",
      formula: `Rejected: ${hard.reasons.join("; ")}`,
      distanceKm: null,
      daysApart: null,
      sharedKeywords: [],
      matchedAttributes: [],
      fiswgRecommendedTier: fiswg.tier,
      fiswgTierInfo: fiswg,
    };
  }

  const text = computeTextSimilarity(missing, sighting);
  const face = computeFacialSimilarity(missing, sighting, overrideFacialScore);
  const linked = isReporterLinked(missing, sighting);
  // A reporter-linked sighting copies the case's name, so agreement isn't evidence.
  const nameCheck = linked
    ? { status: "linked", bonus: 0, multiplier: 1, nameConflict: false, flag: null, matchedAttribute: null }
    : evaluateNameCheck(missing, sighting);
  const hasFace = face.score !== null;

  let raw;
  let matchMode;
  let formula;
  if (hasFace) {
    raw = FACIAL_WEIGHT * face.score + TEXT_WEIGHT * text.textScore;
    matchMode = "multimodal_80_20";
    formula = `0.80 × ${face.score.toFixed(1)}% (Face) + 0.20 × ${text.textScore.toFixed(1)}% (Description)`;
  } else if (linked) {
    raw = Math.min(LINKED_MAX_CONFIDENCE, text.textScore);
    matchMode = "reporter_linked";
    formula = `Reporter-linked, face not yet scored: ${text.textScore.toFixed(1)}% description (capped ${LINKED_MAX_CONFIDENCE}%)`;
  } else {
    raw = Math.min(TEXT_ONLY_MAX, text.textScore * 0.65);
    matchMode = "text_only_unverified";
    formula = `Text-only preliminary (${text.textScore.toFixed(1)}% description) — photo verification required`;
  }

  let adjusted = raw;
  if (nameCheck.status === "similar") {
    adjusted = Math.min(100, raw + nameCheck.bonus);
    formula += " + 10% name bonus";
  } else if (nameCheck.status === "conflict") {
    adjusted = raw * nameCheck.multiplier;
    formula += " × 0.60 (name conflict – check)";
  }
  if (!hasFace) adjusted = Math.min(linked ? LINKED_MAX_CONFIDENCE : TEXT_ONLY_MAX, adjusted);
  const overallConfidence = Math.round(Math.max(0, Math.min(100, adjusted)) * 10) / 10;
  formula += ` = ${overallConfidence.toFixed(1)}%`;

  // Which pairs get queued for official review.
  // A sighting explicitly linked to a missing person by the reporter (`missingReportId`)
  // is ALWAYS visible for official review regardless of barangay or face-service availability.
  const textOnlyWorthy =
    text.textScore >= TEXT_ONLY_MIN_TEXT && text.sharedKeywords.length >= TEXT_ONLY_MIN_SHARED;
  const visible = linked || (hasFace ? overallConfidence >= SCAN_MIN_CONFIDENCE : textOnlyWorthy);
  let tier = "hidden";
  if (visible) {
    tier = hasFace && overallConfidence >= TIER_HIGH_MIN && !nameCheck.nameConflict ? "high" : "needs_review";
  }

  const flags = [];
  if (nameCheck.flag) flags.push(nameCheck.flag);
  if (!hasFace && face.note) flags.push(face.note);
  if (linked && !hasFace) flags.push("Reporter linked this sighting – compare photos manually");

  const matchedAttributes = [];
  if (hasFace) matchedAttributes.push(`✓ Facial similarity ${face.score.toFixed(1)}% (DeepFace ${FACE_MODEL})`);
  matchedAttributes.push(...text.matchedAttributes);
  if (nameCheck.matchedAttribute) matchedAttributes.push(nameCheck.matchedAttribute);
  if (linked) matchedAttributes.push("✓ Correlated by reporter (selected missing case on sighting)");

  const fiswg = recommendFiswgTier(overallConfidence);
  return {
    ...base,
    rejected: false,
    rejectedStage: null,
    rejectedReasons: [],
    reporterLinked: linked,
    faceVerified: hasFace,
    faceStatus: hasFace ? "scored" : face.source,
    faceDistance: typeof face.distance === "number" ? Math.round(face.distance * 10000) / 10000 : null,
    faceThreshold: FACE_THRESHOLD,
    facialScore: hasFace ? face.score : 0,
    textScore: text.textScore,
    baseScore: Math.round(raw * 10) / 10,
    overallConfidence,
    confidence: Math.round(overallConfidence),
    matchMode,
    matchTier: tier,
    matchTierLabel: TIER_LABELS[tier],
    visible,
    nameCheckStatus: nameCheck.status,
    nameConflict: nameCheck.nameConflict,
    flags,
    verificationRequired: tier !== "high",
    riskLevel: tier === "high" ? "low" : hasFace ? "medium" : "high",
    formula,
    distanceKm: text.distanceKm,
    daysApart: hard.daysApart,
    sharedKeywords: text.sharedKeywords,
    matchedAttributes,
    fiswgRecommendedTier: fiswg.tier,
    fiswgTierInfo: fiswg,
  };
}

export function matchLikelihoodStyle(confidence, status = "") {
  const score = Number(confidence) || 0;
  if (status === "confirmed" || score >= TIER_HIGH_MIN) {
    return {
      level: "high",
      label: status === "confirmed" ? "Confirmed" : "High Likelihood",
      banner: "bg-emerald-50 border-emerald-200",
      title: "text-emerald-900",
      sub: "text-emerald-700",
      dot: "bg-emerald-600",
      badge: "bg-emerald-100 text-emerald-800 border-emerald-300",
      scoreText: "text-emerald-700",
    };
  }
  if (score >= TIER_REVIEW_MIN) {
    return {
      level: "possible",
      label: "Possible Match",
      banner: "bg-amber-50 border-amber-200",
      title: "text-amber-900",
      sub: "text-amber-700",
      dot: "bg-amber-500",
      badge: "bg-amber-100 text-amber-800 border-amber-300",
      scoreText: "text-amber-700",
    };
  }
  return {
    level: "low",
    label: "Low Likelihood (<70%)",
    banner: "bg-red-50 border-red-200",
    title: "text-red-900",
    sub: "text-red-700",
    dot: "bg-red-600",
    badge: "bg-red-100 text-red-800 border-red-300",
    scoreText: "text-red-700",
  };
}

export function passesReviewCutoff(match, cutoff = TIER_REVIEW_MIN) {
  if (!match || match.rejected || match.visible === false) return false;
  // Reporter-linked sightings (where the citizen explicitly selected the missing person)
  // always surface for official review even across different barangays or before DeepFace scores.
  if (match.reporterLinked === true || match.matchMode === "reporter_linked") return true;
  const c = Math.max(TIER_REVIEW_MIN, Number(cutoff) || TIER_REVIEW_MIN);
  const score = Number(match.overallConfidence ?? match.confidence ?? 0);
  return score >= c;
}

/** Opposite-type, still-open reports to score against `target` (citywide, regardless of barangay). */
export function eligibleCandidates(target, allReports = []) {
  if (!target) return [];
  const targetType = target.type === "sighting" ? "sighting" : "missing";
  const oppositeType = targetType === "missing" ? "sighting" : "missing";
  const list = allReports.filter(
    (r) =>
      r.id !== target.id &&
      r.type === oppositeType &&
      r.status !== "resolved" &&
      r.status !== "dismissed"
  );
  // Always prioritize reporter-linked pairs first so they are evaluated immediately.
  return list.sort((a, b) => {
    const aLinked =
      targetType === "missing" ? isReporterLinked(target, a) : isReporterLinked(a, target);
    const bLinked =
      targetType === "missing" ? isReporterLinked(target, b) : isReporterLinked(b, target);
    return Number(bLinked) - Number(aLinked);
  });
}

export function rankCandidatesForReport(targetReport, allReports = [], minConfidence = TIER_REVIEW_MIN) {
  if (!targetReport) return [];
  const targetType = targetReport.type === "sighting" ? "sighting" : "missing";

  return eligibleCandidates(targetReport, allReports)
    .map((candidate) => {
      const missing = targetType === "missing" ? targetReport : candidate;
      const sighting = targetType === "sighting" ? targetReport : candidate;
      return { ...computeWeightedMatch(missing, sighting), missingReport: missing, sightingReport: sighting };
    })
    .filter((m) => passesReviewCutoff(m, minConfidence))
    .sort((a, b) => b.overallConfidence - a.overallConfidence);
}

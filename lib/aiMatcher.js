import { BARANGAY_CENTROIDS, haversineKm, inferBarangay } from "./geo.js";

export const FACE_WEIGHT = 0.65;
export const PHYSICAL_WEIGHT = 0.2;
export const CONTEXT_WEIGHT = 0.15;

// Legacy aliases kept for backwards compatibility
export const FACIAL_WEIGHT = FACE_WEIGHT;
export const TEXT_WEIGHT = PHYSICAL_WEIGHT;

export const MAX_AGE_GAP_YEARS = 8;
export const DEFAULT_FACE_THRESHOLD = 0.68; // ArcFace cosine distance verified cutoff
export const TIER_HIGH_MIN = 85;
export const TIER_REVIEW_MIN = 70;

// Face ensemble — keep in sync with ai-service/main.py
export const FACE_MODELS = { ArcFace: 0.68, Facenet512: 0.3 }; // model -> cosine cutoff
export const FACE_DATA_VERSION = 1;
export const BORDERLINE_RATIO = 1.15; // mean distance/threshold still sent to human review
export const VERIFIED_REVIEW_FLOOR = 55; // verified face surfaces for review from this score
export const BORDERLINE_REVIEW_MIN = 60; // borderline face needs at least this overall score
export const GENDER_FLAG_MIN_CONFIDENCE = 90;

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
 * Stage 1 — Hard Filters
 * Reject immediately if gender differs, age gap > ±8 years, or found date < missing date.
 */
export function checkHardFilters(missing = {}, sighting = {}) {
  const reasons = [];

  const mSex = normalizeSex(missing.sex || missing.gender);
  const sSex = normalizeSex(sighting.sex || sighting.gender);
  // Only a definite Male vs Female disagreement rejects; "Other"/unknown never does.
  const definite = (s) => s === "male" || s === "female";
  if (definite(mSex) && definite(sSex) && mSex !== sSex) {
    reasons.push(`Gender mismatch (${missing.sex || missing.gender} vs ${sighting.sex || sighting.gender})`);
  }

  const mAge = Number(missing.age);
  const sAge = Number(sighting.age);
  if (
    missing.age !== null &&
    missing.age !== "" &&
    missing.age !== undefined &&
    sighting.age !== null &&
    sighting.age !== "" &&
    sighting.age !== undefined &&
    Number.isFinite(mAge) &&
    Number.isFinite(sAge) &&
    mAge > 0 &&
    sAge > 0
  ) {
    const diff = Math.abs(mAge - sAge);
    if (diff > MAX_AGE_GAP_YEARS) {
      reasons.push(`Age difference (${diff} yrs) exceeds ±${MAX_AGE_GAP_YEARS} year limit`);
    }
  }

  const missingDay = parseDateOnly(missing.eventDate || missing.dateMissing);
  const foundDay = parseDateOnly(sighting.eventDate);
  if (missingDay !== null && foundDay !== null && foundDay < missingDay) {
    reasons.push("Found date is earlier than the reported missing date");
  }

  return {
    passed: reasons.length === 0,
    reasons,
    daysApart:
      missingDay !== null && foundDay !== null && foundDay >= missingDay
        ? Math.round((foundDay - missingDay) / 86400000)
        : null,
  };
}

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

function usableFaceData(fd) {
  if (!fd || typeof fd !== "object" || fd.version !== FACE_DATA_VERSION) return null;
  return fd.status === "ok" || fd.status === "no_face" ? fd : null;
}

/**
 * DeepFace ensemble comparison (mirrors compare_face_data in ai-service/main.py):
 * closest face pair per model, then vote. All models agree -> "verified";
 * at least one agrees or mean ratio <= BORDERLINE_RATIO -> "borderline"; else "rejected".
 */
export function compareFaceData(fd1 = {}, fd2 = {}) {
  const models = {};
  for (const [modelName, threshold] of Object.entries(FACE_MODELS)) {
    let best = null;
    for (const f1 of fd1.faces || []) {
      for (const f2 of fd2.faces || []) {
        const sim = cosineSimilarityPct(f1?.[modelName], f2?.[modelName]);
        if (sim === null) continue;
        const d = 1 - sim / 100;
        if (best === null || d < best) best = d;
      }
    }
    if (best !== null) {
      models[modelName] = {
        distance: Math.round(best * 10000) / 10000,
        threshold,
        ratio: Math.round((best / threshold) * 10000) / 10000,
        verified: best <= threshold,
      };
    }
  }

  const entries = Object.entries(models);
  if (!entries.length) {
    return {
      passed: false,
      status: "rejected",
      verified: false,
      facialScore: 0,
      distance: null,
      threshold: DEFAULT_FACE_THRESHOLD,
      model: "deepface-ensemble",
      models,
      reason: "No comparable face embeddings between the two reports",
    };
  }

  const votes = entries.filter(([, m]) => m.verified).length;
  const meanRatio = entries.reduce((s, [, m]) => s + m.ratio, 0) / entries.length;
  const primary = models.ArcFace || entries[0][1];
  const names = entries.map(([k]) => k).join("+");
  const raw = (1 - 0.3 * meanRatio) * 100;
  const round1 = (v) => Math.round(v * 10) / 10;

  let status = "rejected";
  let facialScore = 0;
  if (votes === entries.length) {
    status = "verified";
    facialScore = round1(Math.max(70, Math.min(100, raw)));
  } else if (votes >= 1 || meanRatio <= BORDERLINE_RATIO) {
    status = "borderline";
    facialScore = round1(Math.max(55, Math.min(75, raw)));
  }

  return {
    passed: status !== "rejected",
    status,
    verified: status === "verified",
    facialScore,
    distance: primary.distance,
    threshold: primary.threshold,
    model: names,
    models,
    meanRatio: Math.round(meanRatio * 10000) / 10000,
    reason:
      status === "rejected"
        ? `Faces do not match (${names}: ${entries
            .map(([k, m]) => `${k} ${m.distance.toFixed(3)}>${m.threshold.toFixed(2)}`)
            .join(", ")})`
        : null,
  };
}

/** DeepFace gender estimate vs reported sex — raises a review flag only, never rejects. */
export function photoGenderFlags(missing = {}, sighting = {}) {
  const flags = [];
  for (const [label, report] of [
    ["Missing-person", missing],
    ["Found-person", sighting],
  ]) {
    const fd = report?.faceData;
    if (!fd || typeof fd !== "object") continue;
    const predicted = fd.predictedGender;
    const conf = Number(fd.genderConfidence) || 0;
    const reported = normalizeSex(report.sex || report.gender);
    if (
      (predicted === "male" || predicted === "female") &&
      (reported === "male" || reported === "female") &&
      predicted !== reported &&
      conf >= GENDER_FLAG_MIN_CONFIDENCE
    ) {
      flags.push(`${label} photo appears ${predicted} (${Math.round(conf)}%) but report says ${reported} – check`);
    }
  }
  return flags;
}

/**
 * Tier rules on top of score bands (mirrors finalize_tier in ai-service/main.py).
 */
export function finalizeMatchTier(score, faceStatus = "verified", nameConflict = false, hasFlags = false) {
  const s = Number(score) || 0;
  const base = classifyMatchTier(s);
  const review = { tier: "needs_review", label: "Needs review", visible: true };
  if (faceStatus === "borderline") {
    return s >= BORDERLINE_REVIEW_MIN ? review : { tier: "hidden", label: "Hidden", visible: false };
  }
  if (base.tier === "hidden" && faceStatus === "verified" && !nameConflict && s >= VERIFIED_REVIEW_FLOOR) {
    return review;
  }
  if (base.tier === "high" && (nameConflict || hasFlags)) return review;
  return base;
}

/**
 * Stage 2 — Face Gate
 * Must pass DeepFace's verified threshold (or verified embedding cosine cutoff).
 * Never fabricates a score from report IDs or text.
 */
export function evaluateFaceGate(missing = {}, sighting = {}, faceVerification = null) {
  // 1. Explicit DeepFace verification payload { verified, distance, threshold, model }
  if (faceVerification && typeof faceVerification === "object") {
    const threshold =
      typeof faceVerification.threshold === "number" && faceVerification.threshold > 0
        ? faceVerification.threshold
        : DEFAULT_FACE_THRESHOLD;
    const distance =
      typeof faceVerification.distance === "number" && Number.isFinite(faceVerification.distance)
        ? faceVerification.distance
        : null;
    const verified =
      faceVerification.verified === true &&
      (distance === null || distance <= threshold);

    if (!verified) {
      return {
        passed: false,
        verified: false,
        facialScore: 0,
        distance,
        threshold,
        model: faceVerification.model || "ArcFace",
        reason:
          faceVerification.reason ||
          (distance !== null
            ? `Failed DeepFace verified threshold (distance ${distance.toFixed(3)} > ${threshold.toFixed(2)})`
            : "Failed DeepFace face verification"),
      };
    }

    const calibrated =
      distance !== null
        ? Math.round(Math.max(70, Math.min(100, (1 - 0.3 * (distance / threshold)) * 100)) * 10) / 10
        : typeof faceVerification.facialScore === "number"
          ? Math.round(Math.max(70, Math.min(100, faceVerification.facialScore)) * 10) / 10
          : 70;

    return {
      passed: true,
      verified: true,
      facialScore: calibrated,
      distance,
      threshold,
      model: faceVerification.model || "ArcFace",
      reason: null,
    };
  }

  // 2. Stored numeric facialScore override (e.g., from an already-verified match document)
  if (typeof faceVerification === "number" && Number.isFinite(faceVerification)) {
    const score = Math.round(Math.max(0, Math.min(100, faceVerification)) * 10) / 10;
    const passed = score >= TIER_REVIEW_MIN;
    return {
      passed,
      verified: passed,
      facialScore: passed ? score : 0,
      distance: null,
      threshold: DEFAULT_FACE_THRESHOLD,
      model: "verified-score",
      reason: passed ? null : `Facial score (${score}%) below verified face gate`,
    };
  }

  const hasPhotos = Boolean(missing?.photoUrl && sighting?.photoUrl);
  if (!hasPhotos) {
    return {
      passed: false,
      verified: false,
      facialScore: 0,
      distance: null,
      threshold: DEFAULT_FACE_THRESHOLD,
      model: "none",
      reason: "Both reports must include a facial photograph to pass the face gate",
    };
  }

  // 3a. Stored DeepFace ensemble face data (computed by the AI service at upload)
  const mFace = usableFaceData(missing?.faceData);
  const sFace = usableFaceData(sighting?.faceData);
  if (mFace && sFace && !sharesPhoto(missing, sighting)) {
    for (const [label, fd] of [
      ["missing-person", mFace],
      ["found-person", sFace],
    ]) {
      if (fd.status !== "ok") {
        return {
          passed: false,
          status: "rejected",
          verified: false,
          facialScore: 0,
          distance: null,
          threshold: DEFAULT_FACE_THRESHOLD,
          model: "deepface-ensemble",
          reason: `No usable face in the ${label} photo (${fd.error || fd.status})`,
        };
      }
    }
    return compareFaceData(mFace, sFace);
  }

  // 3b. Legacy single stored facial embedding (cosine distance vs ArcFace/FaceNet cutoff)
  const embSimPct = cosineSimilarityPct(missing?.faceEmbedding, sighting?.faceEmbedding);
  if (embSimPct !== null) {
    const cosineDistance = Math.round((1 - embSimPct / 100) * 10000) / 10000;
    const threshold = DEFAULT_FACE_THRESHOLD;
    if (cosineDistance > threshold) {
      return {
        passed: false,
        verified: false,
        facialScore: 0,
        distance: cosineDistance,
        threshold,
        model: "embedding-cosine",
        reason: `Embedding cosine distance (${cosineDistance.toFixed(3)}) exceeds verified cutoff (${threshold.toFixed(2)})`,
      };
    }
    const calibrated =
      Math.round(Math.max(70, Math.min(100, (1 - 0.3 * (cosineDistance / threshold)) * 100)) * 10) / 10;
    return {
      passed: true,
      verified: true,
      facialScore: calibrated,
      distance: cosineDistance,
      threshold,
      model: "embedding-cosine",
      reason: null,
    };
  }

  // 4. Identical photo URL (exact same uploaded image file)
  if (sharesPhoto(missing, sighting)) {
    return {
      passed: true,
      verified: true,
      facialScore: 99.5,
      distance: 0,
      threshold: DEFAULT_FACE_THRESHOLD,
      model: "exact-image",
      reason: null,
    };
  }

  // 5. Different photos with NO DeepFace verification and NO face embeddings — DO NOT fabricate a score
  return {
    passed: false,
    verified: false,
    facialScore: 0,
    distance: null,
    threshold: DEFAULT_FACE_THRESHOLD,
    model: "unverified",
    reason: "Photo pair not verified by DeepFace — cannot pass face gate without biometric verification",
  };
}

/**
 * Stage 3a — Physical Attributes Score (20% weight)
 * Strictly compares structured physical attributes (build, height, hair, marks, clothing).
 * Zero overlap yields 0 — no inflated baseline.
 */
export function computePhysicalAttributesScore(missing = {}, sighting = {}) {
  const matchedAttributes = [];
  const sharedKeywords = [];
  let weightedSum = 0;
  let availableWeight = 0;

  // 1. Body build (weight 25)
  const mBuild = String(missing.bodyBuild || "").trim().toLowerCase();
  const sBuild = String(sighting.bodyBuild || "").trim().toLowerCase();
  if (mBuild && sBuild) {
    availableWeight += 25;
    if (mBuild === sBuild) {
      weightedSum += 25;
      matchedAttributes.push(`✓ Body build match (${missing.bodyBuild})`);
    } else {
      const i1 = BODY_BUILD_ORDER.indexOf(mBuild);
      const i2 = BODY_BUILD_ORDER.indexOf(sBuild);
      if (i1 !== -1 && i2 !== -1 && Math.abs(i1 - i2) === 1) {
        weightedSum += 10;
      }
    }
  }

  // 2. Height in cm (weight 20)
  const mHeight = Number(missing.height);
  const sHeight = Number(sighting.height);
  if (Number.isFinite(mHeight) && mHeight > 0 && Number.isFinite(sHeight) && sHeight > 0) {
    availableWeight += 20;
    const hDiff = Math.abs(mHeight - sHeight);
    if (hDiff <= 5) {
      weightedSum += 20;
      matchedAttributes.push(`✓ Height match (${mHeight} cm vs ${sHeight} cm)`);
    } else if (hDiff <= 10) {
      weightedSum += 13;
      matchedAttributes.push(`✓ Height proximity (${mHeight} cm vs ${sHeight} cm)`);
    } else if (hDiff <= 15) {
      weightedSum += 6;
    }
  }

  // 3. Hair description (weight 20)
  const mHair = extractCanonicalTokens(missing.hair || "");
  const sHair = extractCanonicalTokens(sighting.hair || "");
  if (mHair.size > 0 && sHair.size > 0) {
    availableWeight += 20;
    const overlap = [...mHair].filter((t) => sHair.has(t));
    if (overlap.length > 0) {
      const union = new Set([...mHair, ...sHair]).size;
      weightedSum += 20 * (overlap.length / Math.max(1, union));
      sharedKeywords.push(...overlap);
      matchedAttributes.push(`✓ Hair match (${overlap.slice(0, 3).join(", ")})`);
    }
  }

  // 4. Distinguishing marks (weight 20)
  const mMarks = extractCanonicalTokens(missing.distinguishingMarks || "");
  const sMarks = extractCanonicalTokens(sighting.distinguishingMarks || "");
  if (mMarks.size > 0 && sMarks.size > 0) {
    availableWeight += 20;
    const overlap = [...mMarks].filter((t) => sMarks.has(t));
    if (overlap.length > 0) {
      const union = new Set([...mMarks, ...sMarks]).size;
      weightedSum += 20 * (overlap.length / Math.max(1, union));
      sharedKeywords.push(...overlap);
      matchedAttributes.push(`✓ Distinguishing marks (${overlap.slice(0, 3).join(", ")})`);
    }
  }

  // 5. Clothing & general description tokens (weight 15, strict Jaccard — zero overlap = 0)
  const mDesc = extractCanonicalTokens(missing.description || "");
  const sDesc = extractCanonicalTokens(sighting.description || "");
  if (mDesc.size > 0 && sDesc.size > 0) {
    availableWeight += 15;
    const overlap = [...mDesc].filter((t) => sDesc.has(t));
    if (overlap.length > 0) {
      const union = new Set([...mDesc, ...sDesc]).size;
      weightedSum += 15 * (overlap.length / Math.max(1, union));
      sharedKeywords.push(...overlap);
      matchedAttributes.push(`✓ Description overlap (${overlap.slice(0, 3).join(", ")})`);
    }
  }

  const physicalScore =
    availableWeight > 0
      ? Math.round(Math.max(0, Math.min(100, (weightedSum / availableWeight) * 100)) * 10) / 10
      : 0;

  return {
    physicalScore,
    hasData: availableWeight > 0,
    sharedKeywords: [...new Set(sharedKeywords)],
    matchedAttributes,
  };
}

/**
 * Stage 3b — Context Score (15% weight)
 * Distance between missing and found locations + days elapsed between dates.
 */
export function computeContextScore(missing = {}, sighting = {}, precomputedDaysApart = null) {
  const matchedAttributes = [];

  const mBrgyName =
    missing?.barangay ||
    inferBarangay({
      location: missing?.location,
      latitude: missing?.latitude,
      longitude: missing?.longitude,
    });
  const sBrgyName =
    sighting?.barangay ||
    inferBarangay({
      location: sighting?.location,
      latitude: sighting?.latitude,
      longitude: sighting?.longitude,
    });
  const mCentroid = BARANGAY_CENTROIDS.find(
    (b) => b.name.toLowerCase() === String(mBrgyName || "").toLowerCase()
  );
  const sCentroid = BARANGAY_CENTROIDS.find(
    (b) => b.name.toLowerCase() === String(sBrgyName || "").toLowerCase()
  );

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

  let weightedSum = 0;
  let availableWeight = 0;

  if (distanceKm !== null) {
    availableWeight += 60;
    const roundedKm = Math.round(distanceKm * 10) / 10;
    let distPts = 5;
    if (roundedKm <= 1.5) {
      distPts = 100;
      matchedAttributes.push(`✓ Location proximity (${roundedKm} km)`);
    } else if (roundedKm <= 3.5) {
      distPts = 85;
      matchedAttributes.push(`✓ Location proximity (${roundedKm} km)`);
    } else if (roundedKm <= 7.5) {
      distPts = 65;
      matchedAttributes.push(`✓ Nearby Cebu City (${roundedKm} km)`);
    } else if (roundedKm <= 15) {
      distPts = 35;
      matchedAttributes.push(`✓ Within Cebu City (${roundedKm} km)`);
    } else if (roundedKm <= 25) {
      distPts = 15;
    }
    weightedSum += (distPts / 100) * 60;
  }

  let daysApart = precomputedDaysApart;
  if (daysApart === null) {
    const missingDay = parseDateOnly(missing.eventDate || missing.dateMissing);
    const foundDay = parseDateOnly(sighting.eventDate);
    if (missingDay !== null && foundDay !== null && foundDay >= missingDay) {
      daysApart = Math.round((foundDay - missingDay) / 86400000);
    }
  }

  if (daysApart !== null && daysApart >= 0) {
    availableWeight += 40;
    let timePts = 10;
    if (daysApart <= 2) {
      timePts = 100;
      matchedAttributes.push(`✓ Reported ${daysApart === 0 ? "same day" : `${daysApart} day(s) apart`}`);
    } else if (daysApart <= 7) {
      timePts = 85;
      matchedAttributes.push(`✓ Within ${daysApart} days`);
    } else if (daysApart <= 14) {
      timePts = 65;
      matchedAttributes.push(`✓ ${daysApart} days apart`);
    } else if (daysApart <= 30) {
      timePts = 40;
    } else if (daysApart <= 90) {
      timePts = 20;
    }
    weightedSum += (timePts / 100) * 40;
  }

  const contextScore =
    availableWeight > 0
      ? Math.round(Math.max(0, Math.min(100, (weightedSum / availableWeight) * 100)) * 10) / 10
      : 0;

  return {
    contextScore,
    hasData: availableWeight > 0,
    distanceKm: distanceKm !== null ? Math.round(distanceKm * 10) / 10 : null,
    daysApart,
    matchedAttributes,
  };
}

/**
 * Stage 4 — Name Check (Adjustment, NOT a weight)
 * - If either name is unknown/unidentified: neutral (no bonus, no penalty).
 * - If both known and similar (including nicknames like "Jun" vs "Juanito"): +10% (+0.10) bonus.
 * - If both known and clearly different: score × 0.6 and flagged "Name conflict – check".
 */
export function evaluateNameCheck(missing = {}, sighting = {}) {
  const mName = extractKnownName(missing);
  const sName = extractKnownName(sighting);

  if (!mName || !sName) {
    return {
      status: "unknown",
      bonus: 0,
      multiplier: 1,
      nameConflict: false,
      flag: null,
      matchedAttribute: null,
    };
  }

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
  const minTokens = Math.max(1, Math.min(mTokens.length, sTokens.length));
  const tokenOverlapRatio = matchedTokenPairs / minTokens;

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

  return {
    status: "partial",
    bonus: 0,
    multiplier: 1,
    nameConflict: false,
    flag: null,
    matchedAttribute: null,
  };
}

/**
 * Stage 5 — Confidence Tiers
 * ≥ 85%: High | 70–84%: Needs review | < 70%: Hidden
 */
export function classifyMatchTier(score) {
  const s = Number(score) || 0;
  if (s >= TIER_HIGH_MIN) {
    return { tier: "high", label: "High", visible: true };
  }
  if (s >= TIER_REVIEW_MIN) {
    return { tier: "needs_review", label: "Needs review", visible: true };
  }
  return { tier: "hidden", label: "Hidden", visible: false };
}

/**
 * Legacy helper retained for compatibility — aggregates Physical Attributes + Context.
 */
export function computeTextSimilarity(missing = {}, sighting = {}) {
  const phys = computePhysicalAttributesScore(missing, sighting);
  const ctx = computeContextScore(missing, sighting);
  const nonFaceWeight = PHYSICAL_WEIGHT + CONTEXT_WEIGHT;
  const combined =
    Math.round(
      ((PHYSICAL_WEIGHT * phys.physicalScore + CONTEXT_WEIGHT * ctx.contextScore) / nonFaceWeight) *
        10
    ) / 10;

  return {
    textScore: combined,
    physicalScore: phys.physicalScore,
    contextScore: ctx.contextScore,
    distanceKm: ctx.distanceKm,
    daysApart: ctx.daysApart,
    sharedKeywords: phys.sharedKeywords,
    matchedAttributes: [...phys.matchedAttributes, ...ctx.matchedAttributes],
  };
}

/** The mobile app saves the case a citizen picked as `missingReportId` on the sighting. */
export function isReporterLinked(missing = {}, sighting = {}) {
  return Boolean(missing?.id && sighting?.missingReportId && sighting.missingReportId === missing.id);
}

// Without a face verdict a linked pair is capped well below "High" so the number is never
// mistaken for a face match.
export const LINKED_MAX_CONFIDENCE = 75;

const LINKED_NAME_CHECK = Object.freeze({
  status: "linked",
  bonus: 0,
  multiplier: 1,
  nameConflict: false,
  flag: null,
  matchedAttribute: null,
});

/**
 * Reporter-linked pair that DeepFace could not verify (service offline, no face found, or
 * faces disagree). Scored on physical + context evidence only, always "Needs review",
 * never High, and clearly flagged so officials compare the photos themselves.
 */
function buildReporterLinkedMatch(missing, sighting, hardFilter, faceGate) {
  const phys = computePhysicalAttributesScore(missing, sighting);
  const ctx = computeContextScore(missing, sighting, hardFilter.daysApart);
  // Average only the parts that had something to compare (mobile sightings usually carry
  // no physical details, which is "unknown", not "mismatch").
  const parts = [
    phys.hasData ? [PHYSICAL_WEIGHT, phys.physicalScore] : null,
    ctx.hasData ? [CONTEXT_WEIGHT, ctx.contextScore] : null,
  ].filter(Boolean);
  const weightSum = parts.reduce((s, [w]) => s + w, 0);
  const nonFace = weightSum
    ? Math.round((parts.reduce((s, [w, v]) => s + w * v, 0) / weightSum) * 10) / 10
    : 0;
  const overallConfidence = Math.min(LINKED_MAX_CONFIDENCE, nonFace);
  const faceChecked = typeof faceGate.distance === "number";
  const flags = [
    faceChecked
      ? "Reporter linked this sighting, but the faces did not pass DeepFace – compare photos manually"
      : "Reporter linked this sighting – face not verified by DeepFace yet",
    ...photoGenderFlags(missing, sighting),
  ];
  const fiswg = recommendFiswgTier(overallConfidence);
  return {
    missingReportId: missing?.id || null,
    sightingReportId: sighting?.id || null,
    rejected: false,
    rejectedStage: null,
    rejectedReasons: [],
    faceVerified: false,
    faceStatus: faceChecked ? "rejected" : "unverified",
    faceModels: faceGate.models || {},
    faceDistance: faceGate.distance ?? null,
    faceThreshold: faceGate.threshold ?? null,
    faceNote: faceGate.reason || null,
    facialScore: 0,
    physicalScore: phys.physicalScore,
    contextScore: ctx.contextScore,
    textScore: nonFace,
    baseScore: nonFace,
    overallConfidence,
    confidence: Math.round(overallConfidence),
    matchMode: "reporter_linked",
    matchTier: "needs_review",
    matchTierLabel: "Needs review",
    visible: true,
    nameCheckStatus: "linked",
    nameConflict: false,
    flags,
    verificationRequired: true,
    riskLevel: "medium",
    weights: { face: 0, physical: PHYSICAL_WEIGHT, context: CONTEXT_WEIGHT },
    formula: `Reporter-linked (face not verified): 0.20 × ${phys.physicalScore.toFixed(1)}% (Physical) + 0.15 × ${ctx.contextScore.toFixed(1)}% (Context), normalised = ${overallConfidence.toFixed(1)}%`,
    distanceKm: ctx.distanceKm,
    daysApart: ctx.daysApart,
    sharedKeywords: phys.sharedKeywords,
    matchedAttributes: [
      "✓ Linked to this case by the reporter (mobile app)",
      ...phys.matchedAttributes,
      ...ctx.matchedAttributes,
    ],
    fiswgRecommendedTier: fiswg.tier,
    fiswgTierInfo: fiswg,
  };
}

/**
 * Full 5-Stage Pipeline:
 * 1. Hard filters (gender, age ±8 yrs, found date >= missing date)
 * 2. Face gate (DeepFace verified threshold)
 * 3. Score: 65% face + 20% physical attributes + 15% context
 * 4. Name check: similar → +10% (+0.10); clearly different → ×0.6 + "Name conflict – check"
 * 5. Tiers: ≥85% High, 70–84% Needs review, <70% Hidden
 */
export function computeWeightedMatch(missing = {}, sighting = {}, faceVerification = null) {
  // Stage 1: Hard filters
  const hardFilter = checkHardFilters(missing, sighting);
  if (!hardFilter.passed) {
    const fiswg = recommendFiswgTier(0);
    return {
      missingReportId: missing?.id || null,
      sightingReportId: sighting?.id || null,
      rejected: true,
      rejectedStage: "hard_filters",
      rejectedReasons: hardFilter.reasons,
      faceVerified: false,
      faceDistance: null,
      faceThreshold: DEFAULT_FACE_THRESHOLD,
      facialScore: 0,
      physicalScore: 0,
      contextScore: 0,
      textScore: 0,
      baseScore: 0,
      overallConfidence: 0,
      confidence: 0,
      matchMode: "rejected_hard_filter",
      matchTier: "hidden",
      matchTierLabel: "Hidden",
      visible: false,
      nameCheckStatus: "not_evaluated",
      nameConflict: false,
      flags: hardFilter.reasons,
      verificationRequired: true,
      riskLevel: "high",
      weights: { face: FACE_WEIGHT, physical: PHYSICAL_WEIGHT, context: CONTEXT_WEIGHT },
      formula: `Rejected (Stage 1 Hard Filter): ${hardFilter.reasons.join("; ")}`,
      distanceKm: null,
      daysApart: null,
      sharedKeywords: [],
      matchedAttributes: [],
      fiswgRecommendedTier: fiswg.tier,
      fiswgTierInfo: fiswg,
    };
  }

  // Stage 2: Face gate
  const faceGate = evaluateFaceGate(missing, sighting, faceVerification);
  const linked = isReporterLinked(missing, sighting);
  if (!faceGate.passed && linked) {
    // The citizen picked this exact missing-person case in the mobile app. Without a
    // DeepFace verdict we still surface it for human review — never as a face match.
    return buildReporterLinkedMatch(missing, sighting, hardFilter, faceGate);
  }
  if (!faceGate.passed) {
    const fiswg = recommendFiswgTier(0);
    return {
      missingReportId: missing?.id || null,
      sightingReportId: sighting?.id || null,
      rejected: true,
      rejectedStage: "face_gate",
      rejectedReasons: [faceGate.reason],
      faceVerified: false,
      faceStatus: "rejected",
      faceModels: faceGate.models || {},
      faceDistance: faceGate.distance,
      faceThreshold: faceGate.threshold,
      facialScore: 0,
      physicalScore: 0,
      contextScore: 0,
      textScore: 0,
      baseScore: 0,
      overallConfidence: 0,
      confidence: 0,
      matchMode: "rejected_face_gate",
      matchTier: "hidden",
      matchTierLabel: "Hidden",
      visible: false,
      nameCheckStatus: "not_evaluated",
      nameConflict: false,
      flags: [faceGate.reason],
      verificationRequired: true,
      riskLevel: "high",
      weights: { face: FACE_WEIGHT, physical: PHYSICAL_WEIGHT, context: CONTEXT_WEIGHT },
      formula: `Rejected (Stage 2 Face Gate): ${faceGate.reason}`,
      distanceKm: null,
      daysApart: hardFilter.daysApart,
      sharedKeywords: [],
      matchedAttributes: [],
      fiswgRecommendedTier: fiswg.tier,
      fiswgTierInfo: fiswg,
    };
  }

  // Stage 3: Weighted Score (65% Face + 20% Physical Attributes + 15% Context)
  const phys = computePhysicalAttributesScore(missing, sighting);
  const ctx = computeContextScore(missing, sighting, hardFilter.daysApart);
  const baseScore =
    Math.round(
      (FACE_WEIGHT * faceGate.facialScore +
        PHYSICAL_WEIGHT * phys.physicalScore +
        CONTEXT_WEIGHT * ctx.contextScore) *
        10
    ) / 10;

  // Stage 4: Name check adjustment. A reporter-linked sighting copies the case's name,
  // so the names agreeing is not independent evidence — skip the bonus/penalty there.
  const nameCheck = linked ? LINKED_NAME_CHECK : evaluateNameCheck(missing, sighting);
  let adjustedScore = baseScore;
  if (nameCheck.status === "similar") {
    adjustedScore = Math.min(100, baseScore + nameCheck.bonus);
  } else if (nameCheck.status === "conflict") {
    adjustedScore = baseScore * nameCheck.multiplier;
  }
  const overallConfidence = Math.round(Math.max(0, Math.min(100, adjustedScore)) * 10) / 10;

  // Stage 5: Tiers (≥85% High, 70–84% Needs review, <70% Hidden, plus face/name rules)
  const faceStatus = faceGate.status || "verified";
  const flags = [];
  if (nameCheck.flag) flags.push(nameCheck.flag);
  if (faceStatus === "borderline") flags.push("Borderline face similarity – manual photo check");
  flags.push(...photoGenderFlags(missing, sighting));

  const tierInfo = finalizeMatchTier(overallConfidence, faceStatus, nameCheck.nameConflict, flags.length > 0);
  const fiswg = recommendFiswgTier(overallConfidence);

  const faceLabel = faceGate.model || "DeepFace";
  const matchedAttributes = [
    faceStatus === "borderline"
      ? `~ Borderline face similarity (${faceLabel}, ${faceGate.facialScore.toFixed(1)}%)`
      : `✓ DeepFace verified (${faceLabel}, ${faceGate.facialScore.toFixed(1)}%)`,
    ...phys.matchedAttributes,
    ...ctx.matchedAttributes,
  ];
  if (nameCheck.matchedAttribute) {
    matchedAttributes.push(nameCheck.matchedAttribute);
  }
  if (linked) matchedAttributes.push("✓ Linked to this case by the reporter (mobile app)");

  const nonFaceCombined =
    Math.round(
      ((PHYSICAL_WEIGHT * phys.physicalScore + CONTEXT_WEIGHT * ctx.contextScore) /
        (PHYSICAL_WEIGHT + CONTEXT_WEIGHT)) *
        10
    ) / 10;

  let adjustmentNote = "";
  if (nameCheck.status === "similar") adjustmentNote = " + 10% Name Bonus";
  else if (nameCheck.status === "conflict") adjustmentNote = " × 0.60 (Name conflict – check)";

  return {
    missingReportId: missing?.id || null,
    sightingReportId: sighting?.id || null,
    rejected: false,
    rejectedStage: null,
    rejectedReasons: [],
    faceVerified: faceStatus === "verified",
    faceStatus,
    faceModels: faceGate.models || {},
    faceDistance: faceGate.distance,
    faceThreshold: faceGate.threshold,
    facialScore: faceGate.facialScore,
    physicalScore: phys.physicalScore,
    contextScore: ctx.contextScore,
    textScore: nonFaceCombined,
    baseScore,
    overallConfidence,
    confidence: Math.round(overallConfidence),
    matchMode: "gated_65_20_15",
    matchTier: tierInfo.tier,
    matchTierLabel: tierInfo.label,
    visible: tierInfo.visible,
    nameCheckStatus: nameCheck.status,
    nameConflict: nameCheck.nameConflict,
    flags,
    verificationRequired: tierInfo.tier !== "high" || nameCheck.nameConflict,
    riskLevel: nameCheck.nameConflict ? "medium" : tierInfo.tier === "high" ? "low" : "medium",
    weights: { face: FACE_WEIGHT, physical: PHYSICAL_WEIGHT, context: CONTEXT_WEIGHT },
    formula: `0.65 × ${faceGate.facialScore.toFixed(1)}% (Face) + 0.20 × ${phys.physicalScore.toFixed(1)}% (Physical) + 0.15 × ${ctx.contextScore.toFixed(1)}% (Context)${adjustmentNote} = ${overallConfidence.toFixed(1)}%`,
    distanceKm: ctx.distanceKm,
    daysApart: ctx.daysApart,
    sharedKeywords: phys.sharedKeywords,
    matchedAttributes,
    fiswgRecommendedTier: fiswg.tier,
    fiswgTierInfo: fiswg,
  };
}

/**
 * A match clears the caller's cutoff by score, or — at the default cutoff — because the tier
 * rules already put it in "Needs review" (verified face below 70 / borderline face).
 */
export function passesReviewCutoff(match, cutoff = TIER_REVIEW_MIN) {
  if (!match || match.rejected || match.visible === false) return false;
  const c = Number(cutoff) || TIER_REVIEW_MIN;
  return match.overallConfidence >= c || (c <= TIER_REVIEW_MIN && match.matchTier === "needs_review");
}

/**
 * Opposite-type, still-open reports worth scoring against `target`. Face matching needs a
 * photo on both sides; a reporter-linked pair (mobile sighting -> its chosen case) is
 * always included, photo or not.
 */
export function eligibleCandidates(target, allReports = []) {
  if (!target) return [];
  const targetType = target.type === "sighting" ? "sighting" : "missing";
  const oppositeType = targetType === "missing" ? "sighting" : "missing";
  return allReports.filter((r) => {
    if (r.id === target.id || r.type !== oppositeType) return false;
    if (r.status === "resolved" || r.status === "dismissed") return false;
    const missing = targetType === "missing" ? target : r;
    const sighting = targetType === "sighting" ? target : r;
    if (isReporterLinked(missing, sighting)) return true;
    return Boolean(target.photoUrl && r.photoUrl);
  });
}

export function rankCandidatesForReport(
  targetReport,
  allReports = [],
  minConfidence = TIER_REVIEW_MIN
) {
  if (!targetReport) return [];

  const candidates = eligibleCandidates(targetReport, allReports);
  const targetType = targetReport.type === "sighting" ? "sighting" : "missing";

  const scored = candidates.map((candidate) => {
    const missing = targetType === "missing" ? targetReport : candidate;
    const sighting = targetType === "sighting" ? targetReport : candidate;
    return {
      ...computeWeightedMatch(missing, sighting),
      missingReport: missing,
      sightingReport: sighting,
    };
  });

  const cutoff = Math.max(TIER_REVIEW_MIN, Number(minConfidence) || TIER_REVIEW_MIN);

  return scored
    .filter((m) => !m.rejected && m.visible && passesReviewCutoff(m, cutoff))
    .sort((a, b) => b.overallConfidence - a.overallConfidence);
}

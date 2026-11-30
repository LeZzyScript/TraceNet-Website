"""
TraceNet Objective 2 — 5-Stage Gated AI Matching Microservice
Pipeline: Hard Filters -> DeepFace Face Gate -> 65/20/15 Score -> Name Check -> Tiers

Run locally:
  pip install -r ai-service/requirements.txt
  uvicorn ai-service.main:app --host 0.0.0.0 --port 8000 --reload
"""

from datetime import date, datetime
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple
import math
import os
import re
import tempfile
import requests
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

FACE_WEIGHT = 0.65
PHYSICAL_WEIGHT = 0.20
CONTEXT_WEIGHT = 0.15

MAX_AGE_GAP_YEARS = 8
DEFAULT_FACE_MODEL = "ArcFace"
DEFAULT_FACE_THRESHOLD = 0.68  # ArcFace cosine distance cutoff
TIER_HIGH_MIN = 85.0
TIER_REVIEW_MIN = 70.0

try:
    from deepface import DeepFace  # type: ignore
    DEEPFACE_AVAILABLE = True
except Exception:
    DEEPFACE_AVAILABLE = False

app = FastAPI(
    title="TraceNet 5-Stage Gated AI Matching Service",
    version="3.0.0",
    description=(
        "Hard Filters -> DeepFace ArcFace Verified Gate -> "
        "65% Face + 20% Physical Attributes + 15% Context -> "
        "Name Check Adjustment -> High / Needs review / Hidden Tiers"
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ReportPayload(BaseModel):
    id: Optional[str] = None
    name: Optional[str] = ""
    firstName: Optional[str] = ""
    middleName: Optional[str] = ""
    lastName: Optional[str] = ""
    age: Optional[float] = None
    sex: Optional[str] = ""
    gender: Optional[str] = ""
    height: Optional[float] = None
    bodyBuild: Optional[str] = ""
    hair: Optional[str] = ""
    distinguishingMarks: Optional[str] = ""
    eventDate: Optional[str] = None
    dateMissing: Optional[str] = None
    barangay: Optional[str] = ""
    location: Optional[str] = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    description: Optional[str] = ""
    photoUrl: Optional[str] = None


class MatchPairRequest(BaseModel):
    missingReport: ReportPayload
    sightingReport: ReportPayload


SYNONYM_MAP = {
    "puti": "white", "ivory": "white", "cream": "white",
    "asul": "blue", "navy": "blue", "denim": "blue",
    "itim": "black", "itom": "black", "dark": "black",
    "pula": "red", "maroon": "red", "crimson": "red",
    "berde": "green", "dilaw": "yellow", "dalag": "yellow",
    "kayumanggi": "brown", "tabonon": "brown", "abo": "gray", "grey": "gray",
    "maong": "jeans", "karsones": "jeans", "pantalon": "jeans", "pants": "jeans",
    "sinina": "shirt", "baro": "shirt", "blouse": "shirt", "tshirt": "shirt", "polo": "shirt",
    "antipara": "eyeglasses", "salamin": "eyeglasses", "glasses": "eyeglasses",
    "tsinelas": "slippers", "sapatos": "shoes", "sandals": "slippers",
    "peklat": "scar", "pilat": "scar", "uhip": "scar",
    "nunal": "mole", "alum": "mole", "tatu": "tattoo", "patik": "tattoo",
    "naglibog": "disoriented", "nalilito": "disoriented",
    "tigulang": "elderly", "bata": "child",
}

STOP_WORDS = {
    "the", "and", "with", "wearing", "seen", "last", "near", "from", "for",
    "her", "his", "she", "was", "has", "unable", "state", "name", "person",
    "found", "missing", "reported", "cebu", "city", "brgy", "barangay",
}

UNKNOWN_NAME_RE = [
    re.compile(r"^$"),
    re.compile(r"^unidentified(\s+(person|male|female|man|woman|boy|girl|child|f\.?|m\.?))?$", re.I),
    re.compile(r"^unknown(\s+person)?$", re.I),
    re.compile(r"^(n/a|na|none|nil|-+)$", re.I),
    re.compile(r"^(john|jane)\s+doe$", re.I),
    re.compile(r"^(babaye|lalaki|bata)\s+nakit-?an$", re.I),
]

NICKNAME_GROUPS = [
    {"jun", "juan", "juanito", "junior"},
    {"boy", "roberto", "rodrigo", "ernesto"},
    {"bong", "ferdinand", "francisco", "bonifacio"},
    {"dodong", "eduardo", "rodrigo", "ricardo"},
    {"inday", "maria", "mary"},
    {"nene", "elena", "irene", "helen"},
    {"toto", "antonio", "roberto", "tomas"},
    {"tony", "antonio", "anthony"},
    {"mon", "ramon", "raymond"},
    {"joe", "joey", "jose", "joseph"},
    {"mike", "michael", "miguel"},
    {"chris", "cris", "christian", "christopher", "cristina", "christine"},
    {"beth", "liza", "elizabeth"},
    {"kat", "kate", "kathy", "katherine", "katrina", "catherine"},
    {"jen", "jenny", "jennifer"},
    {"dan", "danny", "daniel", "danilo"},
    {"alex", "alexander", "alexandra", "alejandro"},
    {"sam", "samuel", "samantha"},
    {"pat", "patricia", "patrick"},
    {"nick", "nico", "nicholas", "nicolas"},
    {"ma", "maria", "mary"},
    {"mar", "mario", "marvin", "mark", "marco"},
]

BODY_BUILD_ORDER = ["slim", "average", "athletic", "heavy"]


def normalize_sex(val: Optional[str]) -> str:
    s = (val or "").strip().lower()
    if not s or s in ("unknown", "unspecified", "n/a"):
        return ""
    if s in ("m", "male", "man", "boy", "lalaki"):
        return "male"
    if s in ("f", "female", "woman", "girl", "babaye"):
        return "female"
    return s


def parse_date_only(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    s = str(val).strip()
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).date()
    except Exception:
        return None


def extract_tokens(text: Optional[str]) -> set:
    raw = re.split(r"[\s,.;:/|()-]+", (text or "").lower())
    out = set()
    for w in raw:
        clean = re.sub(r"[^a-z0-9-]", "", w)
        if len(clean) < 3 or clean in STOP_WORDS:
            continue
        out.add(SYNONYM_MAP.get(clean, clean))
    return out


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lon / 2) ** 2
    )
    return 2 * r * math.asin(math.sqrt(a))


def check_hard_filters(missing: ReportPayload, sighting: ReportPayload) -> Tuple[bool, List[str], Optional[int]]:
    reasons: List[str] = []

    m_sex = normalize_sex(missing.sex or missing.gender)
    s_sex = normalize_sex(sighting.sex or sighting.gender)
    if m_sex and s_sex and m_sex != s_sex:
        reasons.append(f"Gender mismatch ({missing.sex or missing.gender} vs {sighting.sex or sighting.gender})")

    if missing.age is not None and sighting.age is not None and missing.age > 0 and sighting.age > 0:
        diff = abs(float(missing.age) - float(sighting.age))
        if diff > MAX_AGE_GAP_YEARS:
            reasons.append(f"Age difference ({int(round(diff))} yrs) exceeds ±{MAX_AGE_GAP_YEARS} year limit")

    m_day = parse_date_only(missing.eventDate or missing.dateMissing)
    f_day = parse_date_only(sighting.eventDate)
    days_apart = None
    if m_day is not None and f_day is not None:
        if f_day < m_day:
            reasons.append("Found date is earlier than the reported missing date")
        else:
            days_apart = (f_day - m_day).days

    return (len(reasons) == 0, reasons, days_apart)


def evaluate_face_gate(missing: ReportPayload, sighting: ReportPayload) -> Dict[str, Any]:
    if not missing.photoUrl or not sighting.photoUrl:
        return {
            "passed": False,
            "verified": False,
            "facialScore": 0.0,
            "distance": None,
            "threshold": DEFAULT_FACE_THRESHOLD,
            "reason": "Both reports must include a facial photograph to pass the face gate",
        }

    if missing.photoUrl == sighting.photoUrl:
        return {
            "passed": True,
            "verified": True,
            "facialScore": 99.5,
            "distance": 0.0,
            "threshold": DEFAULT_FACE_THRESHOLD,
            "reason": None,
        }

    if not DEEPFACE_AVAILABLE:
        return {
            "passed": False,
            "verified": False,
            "facialScore": 0.0,
            "distance": None,
            "threshold": DEFAULT_FACE_THRESHOLD,
            "reason": "DeepFace is not installed on AI service — refusing unverified face match",
        }

    p1 = p2 = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as f1, \
             tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as f2:
            r1 = requests.get(missing.photoUrl, timeout=10)
            r2 = requests.get(sighting.photoUrl, timeout=10)
            r1.raise_for_status()
            r2.raise_for_status()
            f1.write(r1.content)
            f2.write(r2.content)
            p1, p2 = f1.name, f2.name

        result = DeepFace.verify(
            img1_path=p1,
            img2_path=p2,
            model_name=DEFAULT_FACE_MODEL,
            distance_metric="cosine",
            enforce_detection=True,
        )
        distance = float(result.get("distance", 1.0))
        threshold = float(result.get("threshold", DEFAULT_FACE_THRESHOLD)) or DEFAULT_FACE_THRESHOLD
        verified = bool(result.get("verified", False)) and distance <= threshold

        if not verified:
            return {
                "passed": False,
                "verified": False,
                "facialScore": 0.0,
                "distance": round(distance, 4),
                "threshold": round(threshold, 4),
                "reason": f"Failed DeepFace {DEFAULT_FACE_MODEL} verified threshold (distance {distance:.3f} > {threshold:.2f})",
            }

        calibrated = round(max(70.0, min(100.0, (1.0 - 0.30 * (distance / threshold)) * 100.0)), 1)
        return {
            "passed": True,
            "verified": True,
            "facialScore": calibrated,
            "distance": round(distance, 4),
            "threshold": round(threshold, 4),
            "reason": None,
        }
    except Exception as exc:
        return {
            "passed": False,
            "verified": False,
            "facialScore": 0.0,
            "distance": None,
            "threshold": DEFAULT_FACE_THRESHOLD,
            "reason": f"Face detection/verification failed: {exc}",
        }
    finally:
        for p in (p1, p2):
            if p and os.path.exists(p):
                os.remove(p)


def compute_physical_attributes(missing: ReportPayload, sighting: ReportPayload) -> Tuple[float, List[str]]:
    attrs: List[str] = []
    weighted_sum = 0.0
    available_weight = 0.0

    # 1. Body build (25)
    m_build = (missing.bodyBuild or "").strip().lower()
    s_build = (sighting.bodyBuild or "").strip().lower()
    if m_build and s_build:
        available_weight += 25.0
        if m_build == s_build:
            weighted_sum += 25.0
            attrs.append(f"✓ Body build match ({missing.bodyBuild})")
        elif m_build in BODY_BUILD_ORDER and s_build in BODY_BUILD_ORDER:
            if abs(BODY_BUILD_ORDER.index(m_build) - BODY_BUILD_ORDER.index(s_build)) == 1:
                weighted_sum += 10.0

    # 2. Height cm (20)
    if missing.height and sighting.height and missing.height > 0 and sighting.height > 0:
        available_weight += 20.0
        diff = abs(float(missing.height) - float(sighting.height))
        if diff <= 5:
            weighted_sum += 20.0
            attrs.append(f"✓ Height match ({int(missing.height)} cm vs {int(sighting.height)} cm)")
        elif diff <= 10:
            weighted_sum += 13.0
            attrs.append(f"✓ Height proximity ({int(missing.height)} cm vs {int(sighting.height)} cm)")
        elif diff <= 15:
            weighted_sum += 6.0

    # 3. Hair (20)
    m_hair, s_hair = extract_tokens(missing.hair), extract_tokens(sighting.hair)
    if m_hair and s_hair:
        available_weight += 20.0
        ov = m_hair.intersection(s_hair)
        if ov:
            weighted_sum += 20.0 * (len(ov) / max(1, len(m_hair.union(s_hair))))
            attrs.append(f"✓ Hair match ({', '.join(sorted(ov)[:3])})")

    # 4. Distinguishing marks (20)
    m_marks, s_marks = extract_tokens(missing.distinguishingMarks), extract_tokens(sighting.distinguishingMarks)
    if m_marks and s_marks:
        available_weight += 20.0
        ov = m_marks.intersection(s_marks)
        if ov:
            weighted_sum += 20.0 * (len(ov) / max(1, len(m_marks.union(s_marks))))
            attrs.append(f"✓ Distinguishing marks ({', '.join(sorted(ov)[:3])})")

    # 5. Clothing & description (15 — strict token Jaccard, zero overlap = 0)
    m_desc, s_desc = extract_tokens(missing.description), extract_tokens(sighting.description)
    if m_desc and s_desc:
        available_weight += 15.0
        ov = m_desc.intersection(s_desc)
        if ov:
            weighted_sum += 15.0 * (len(ov) / max(1, len(m_desc.union(s_desc))))
            attrs.append(f"✓ Description overlap ({', '.join(sorted(ov)[:3])})")

    score = round(max(0.0, min(100.0, (weighted_sum / available_weight) * 100.0)), 1) if available_weight > 0 else 0.0
    return score, attrs


def compute_context_score(
    missing: ReportPayload,
    sighting: ReportPayload,
    days_apart: Optional[int],
) -> Tuple[float, Optional[float], List[str]]:
    attrs: List[str] = []
    weighted_sum = 0.0
    available_weight = 0.0
    dist_km: Optional[float] = None

    if (
        missing.latitude is not None
        and missing.longitude is not None
        and sighting.latitude is not None
        and sighting.longitude is not None
    ):
        dist_km = round(
            haversine_km(missing.latitude, missing.longitude, sighting.latitude, sighting.longitude),
            1,
        )
        available_weight += 60.0
        if dist_km <= 1.5:
            pts = 100.0
            attrs.append(f"✓ Location proximity ({dist_km} km)")
        elif dist_km <= 3.5:
            pts = 85.0
            attrs.append(f"✓ Location proximity ({dist_km} km)")
        elif dist_km <= 7.5:
            pts = 65.0
            attrs.append(f"✓ Nearby Cebu City ({dist_km} km)")
        elif dist_km <= 15.0:
            pts = 35.0
            attrs.append(f"✓ Within Cebu City ({dist_km} km)")
        elif dist_km <= 25.0:
            pts = 15.0
        else:
            pts = 5.0
        weighted_sum += (pts / 100.0) * 60.0

    if days_apart is not None and days_apart >= 0:
        available_weight += 40.0
        if days_apart <= 2:
            pts = 100.0
            attrs.append(f"✓ Reported {'same day' if days_apart == 0 else f'{days_apart} day(s) apart'}")
        elif days_apart <= 7:
            pts = 85.0
            attrs.append(f"✓ Within {days_apart} days")
        elif days_apart <= 14:
            pts = 65.0
            attrs.append(f"✓ {days_apart} days apart")
        elif days_apart <= 30:
            pts = 40.0
        elif days_apart <= 90:
            pts = 20.0
        else:
            pts = 10.0
        weighted_sum += (pts / 100.0) * 40.0

    score = round(max(0.0, min(100.0, (weighted_sum / available_weight) * 100.0)), 1) if available_weight > 0 else 0.0
    return score, dist_km, attrs


def extract_known_name(report: ReportPayload) -> str:
    parts = [p.strip() for p in [report.firstName or "", report.middleName or "", report.lastName or ""] if p.strip()]
    combined = " ".join(parts) if parts else (report.name or "").strip()
    cleaned = re.sub(r"\s+", " ", combined).strip()
    for pat in UNKNOWN_NAME_RE:
        if pat.match(cleaned):
            return ""
    return cleaned


def are_nickname_equivalents(t1: str, t2: str) -> bool:
    if t1 == t2:
        return True
    for g in NICKNAME_GROUPS:
        if t1 in g and t2 in g:
            return True
    shorter, longer = (t1, t2) if len(t1) <= len(t2) else (t2, t1)
    return len(shorter) >= 3 and longer.startswith(shorter)


def evaluate_name_check(missing: ReportPayload, sighting: ReportPayload) -> Dict[str, Any]:
    m_name = extract_known_name(missing)
    s_name = extract_known_name(sighting)
    if not m_name or not s_name:
        return {"status": "unknown", "bonus": 0.0, "multiplier": 1.0, "nameConflict": False, "flag": None, "attr": None}

    m_norm = re.sub(r"\s+", " ", re.sub(r"[^a-z\s]", "", m_name.lower())).strip()
    s_norm = re.sub(r"\s+", " ", re.sub(r"[^a-z\s]", "", s_name.lower())).strip()
    full_sim = SequenceMatcher(None, m_norm, s_norm).ratio()

    m_tokens = [t for t in m_norm.split() if len(t) >= 2]
    s_tokens = [t for t in s_norm.split() if len(t) >= 2]
    matched_pairs = sum(
        1
        for mt in m_tokens
        if any(are_nickname_equivalents(mt, st) or SequenceMatcher(None, mt, st).ratio() >= 0.8 for st in s_tokens)
    )
    ratio = matched_pairs / max(1, min(len(m_tokens), len(s_tokens)))

    if full_sim >= 0.72 or ratio >= 0.5:
        return {
            "status": "similar",
            "bonus": 10.0,
            "multiplier": 1.0,
            "nameConflict": False,
            "flag": None,
            "attr": f"✓ Name similarity bonus (+10%: {m_name} ↔ {s_name})",
        }

    if full_sim < 0.45 and matched_pairs == 0:
        return {
            "status": "conflict",
            "bonus": 0.0,
            "multiplier": 0.6,
            "nameConflict": True,
            "flag": "Name conflict – check",
            "attr": None,
        }

    return {"status": "partial", "bonus": 0.0, "multiplier": 1.0, "nameConflict": False, "flag": None, "attr": None}


def classify_tier(score: float) -> Tuple[str, str, bool]:
    if score >= TIER_HIGH_MIN:
        return "high", "High", True
    if score >= TIER_REVIEW_MIN:
        return "needs_review", "Needs review", True
    return "hidden", "Hidden", False


def recommend_fiswg_tier(overall: float) -> int:
    if overall >= 90:
        return 5
    if overall >= 75:
        return 4
    if overall >= 60:
        return 3
    if overall >= 40:
        return 2
    return 1


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "deepfaceLoaded": DEEPFACE_AVAILABLE,
        "faceModel": DEFAULT_FACE_MODEL,
        "faceThreshold": DEFAULT_FACE_THRESHOLD,
        "weights": {"face": FACE_WEIGHT, "physical": PHYSICAL_WEIGHT, "context": CONTEXT_WEIGHT},
        "tiers": {"high": ">=85%", "needs_review": "70-84%", "hidden": "<70%"},
    }


@app.post("/match")
def match_pair(req: MatchPairRequest) -> Dict[str, Any]:
    # Stage 1: Hard Filters
    passed_filters, filter_reasons, days_apart = check_hard_filters(req.missingReport, req.sightingReport)
    if not passed_filters:
        return {
            "missingReportId": req.missingReport.id,
            "sightingReportId": req.sightingReport.id,
            "rejected": True,
            "rejectedStage": "hard_filters",
            "rejectedReasons": filter_reasons,
            "faceVerified": False,
            "faceDistance": None,
            "faceThreshold": DEFAULT_FACE_THRESHOLD,
            "facialScore": 0.0,
            "physicalScore": 0.0,
            "contextScore": 0.0,
            "textScore": 0.0,
            "baseScore": 0.0,
            "overallConfidence": 0.0,
            "confidence": 0,
            "matchMode": "rejected_hard_filter",
            "matchTier": "hidden",
            "matchTierLabel": "Hidden",
            "visible": False,
            "nameCheckStatus": "not_evaluated",
            "nameConflict": False,
            "flags": filter_reasons,
            "formula": f"Rejected (Stage 1 Hard Filter): {'; '.join(filter_reasons)}",
            "distanceKm": None,
            "daysApart": None,
            "matchedAttributes": [],
            "fiswgRecommendedTier": 1,
            "engine": "fastapi-deepface-gated-v3",
        }

    # Stage 2: Face Gate
    face_gate = evaluate_face_gate(req.missingReport, req.sightingReport)
    if not face_gate["passed"]:
        return {
            "missingReportId": req.missingReport.id,
            "sightingReportId": req.sightingReport.id,
            "rejected": True,
            "rejectedStage": "face_gate",
            "rejectedReasons": [face_gate["reason"]],
            "faceVerified": False,
            "faceDistance": face_gate["distance"],
            "faceThreshold": face_gate["threshold"],
            "facialScore": 0.0,
            "physicalScore": 0.0,
            "contextScore": 0.0,
            "textScore": 0.0,
            "baseScore": 0.0,
            "overallConfidence": 0.0,
            "confidence": 0,
            "matchMode": "rejected_face_gate",
            "matchTier": "hidden",
            "matchTierLabel": "Hidden",
            "visible": False,
            "nameCheckStatus": "not_evaluated",
            "nameConflict": False,
            "flags": [face_gate["reason"]],
            "formula": f"Rejected (Stage 2 Face Gate): {face_gate['reason']}",
            "distanceKm": None,
            "daysApart": days_apart,
            "matchedAttributes": [],
            "fiswgRecommendedTier": 1,
            "engine": "fastapi-deepface-gated-v3",
        }

    # Stage 3: Weighted Score (65% Face + 20% Physical Attributes + 15% Context)
    facial_score = float(face_gate["facialScore"])
    physical_score, phys_attrs = compute_physical_attributes(req.missingReport, req.sightingReport)
    context_score, dist_km, ctx_attrs = compute_context_score(req.missingReport, req.sightingReport, days_apart)
    base_score = round(
        FACE_WEIGHT * facial_score + PHYSICAL_WEIGHT * physical_score + CONTEXT_WEIGHT * context_score,
        1,
    )

    # Stage 4: Name Check Adjustment
    name_check = evaluate_name_check(req.missingReport, req.sightingReport)
    if name_check["status"] == "similar":
        adjusted = min(100.0, base_score + name_check["bonus"])
        adj_note = " + 10% Name Bonus"
    elif name_check["status"] == "conflict":
        adjusted = base_score * name_check["multiplier"]
        adj_note = " × 0.60 (Name conflict – check)"
    else:
        adjusted = base_score
        adj_note = ""

    overall = round(max(0.0, min(100.0, adjusted)), 1)

    # Stage 5: Tiers
    tier, tier_label, visible = classify_tier(overall)
    attrs = [f"✓ DeepFace Verified ({facial_score:.1f}%)"] + phys_attrs + ctx_attrs
    if name_check["attr"]:
        attrs.append(name_check["attr"])
    flags = [name_check["flag"]] if name_check["flag"] else []
    non_face_combined = round(
        ((PHYSICAL_WEIGHT * physical_score + CONTEXT_WEIGHT * context_score) / (PHYSICAL_WEIGHT + CONTEXT_WEIGHT)),
        1,
    )

    return {
        "missingReportId": req.missingReport.id,
        "sightingReportId": req.sightingReport.id,
        "rejected": False,
        "rejectedStage": None,
        "rejectedReasons": [],
        "faceVerified": True,
        "faceDistance": face_gate["distance"],
        "faceThreshold": face_gate["threshold"],
        "facialScore": facial_score,
        "physicalScore": physical_score,
        "contextScore": context_score,
        "textScore": non_face_combined,
        "baseScore": base_score,
        "overallConfidence": overall,
        "confidence": round(overall),
        "matchMode": "gated_65_20_15",
        "matchTier": tier,
        "matchTierLabel": tier_label,
        "visible": visible,
        "nameCheckStatus": name_check["status"],
        "nameConflict": name_check["nameConflict"],
        "flags": flags,
        "verificationRequired": tier != "high" or name_check["nameConflict"],
        "riskLevel": "medium" if (name_check["nameConflict"] or tier != "high") else "low",
        "weights": {"face": FACE_WEIGHT, "physical": PHYSICAL_WEIGHT, "context": CONTEXT_WEIGHT},
        "formula": (
            f"0.65 × {facial_score:.1f}% (Face) + "
            f"0.20 × {physical_score:.1f}% (Physical) + "
            f"0.15 × {context_score:.1f}% (Context){adj_note} = {overall:.1f}%"
        ),
        "distanceKm": dist_km,
        "daysApart": days_apart,
        "matchedAttributes": attrs,
        "fiswgRecommendedTier": recommend_fiswg_tier(overall),
        "engine": "fastapi-deepface-gated-v3",
    }

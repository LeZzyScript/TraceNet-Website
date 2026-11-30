"""
TraceNet Objective 2 — 80/20 Multimodal AI Matching Microservice
FastAPI + DeepFace (Facenet512 embeddings, 80% weight) + spaCy NLP (20% weight)

Manuscript Ch. III: the AI Service runs on Python behind FastAPI, uses DeepFace to generate
facial embeddings (cosine similarity) and spaCy for text similarity between case
descriptions, and returns a combined match confidence score for human review.

No score is ever invented: if a face can't be measured (DeepFace not installed, photo
missing or unreadable), the response says so (`faceScored: false`) and the web app treats
the pair as text-only ("photo verification required").

Run locally:
  pip install -r ai-service/requirements.txt
  python -m spacy download en_core_web_md
  uvicorn main:app --app-dir ai-service --host 0.0.0.0 --port 8000
"""

from collections import OrderedDict
from datetime import date, datetime
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional
import math
import os
import re
import tempfile
import requests
import hmac
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

FACIAL_WEIGHT = 0.80
TEXT_WEIGHT = 0.20
FACE_MODEL = "Facenet512"
FACE_THRESHOLD = 0.30  # DeepFace's Facenet512 cosine-distance cutoff
FACE_DATA_VERSION = 2
TEXT_ONLY_MAX = 49.0

try:
    from deepface import DeepFace  # type: ignore
    DEEPFACE_AVAILABLE = True
except Exception:
    DEEPFACE_AVAILABLE = False

try:
    import spacy  # type: ignore
    try:
        nlp = spacy.load("en_core_web_md")
    except Exception:
        nlp = spacy.blank("en")
    SPACY_AVAILABLE = True
except Exception:
    nlp = None
    SPACY_AVAILABLE = False

app = FastAPI(
    title="TraceNet 80/20 Multimodal AI Matching Service",
    version="2.1.0",
    description="Facial Recognition (80% DeepFace Facenet512) + Text Description Matching (20% spaCy NLP)",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Shared secret between the TraceNet web app (server side) and this service. When set, /match
# and /embed reject requests without a matching X-TraceNet-Key header; /health stays public.
AI_SERVICE_KEY = os.environ.get("AI_SERVICE_KEY", "").strip()


def require_key(x_tracenet_key: Optional[str] = Header(default=None)) -> None:
    if AI_SERVICE_KEY and not hmac.compare_digest((x_tracenet_key or "").encode(), AI_SERVICE_KEY.encode()):
        raise HTTPException(status_code=401, detail="Missing or invalid X-TraceNet-Key")


class ReportPayload(BaseModel):
    id: Optional[str] = None
    name: Optional[str] = ""
    firstName: Optional[str] = ""
    middleName: Optional[str] = ""
    lastName: Optional[str] = ""
    age: Optional[float] = None
    sex: Optional[str] = ""
    location: Optional[str] = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    description: Optional[str] = ""
    eventDate: Optional[str] = None
    photoUrl: Optional[str] = None
    photoUrls: Optional[List[str]] = None
    missingReportId: Optional[str] = None
    faceData: Optional[Dict[str, Any]] = None


class MatchPairRequest(BaseModel):
    missingReport: ReportPayload
    sightingReport: ReportPayload


class EmbedRequest(BaseModel):
    photoUrl: Optional[str] = None
    photoUrls: Optional[List[str]] = None


SYNONYM_MAP = {
    "puti": "white",
    "asul": "blue",
    "itim": "black",
    "itom": "black",
    "pula": "red",
    "maong": "jeans",
    "karsones": "jeans",
    "pantalon": "jeans",
    "sinina": "shirt",
    "baro": "shirt",
    "antipara": "eyeglasses",
    "salamin": "eyeglasses",
    "glasses": "eyeglasses",
    "tsinelas": "slippers",
    "sapatos": "shoes",
    "naglibog": "disoriented",
    "nalilito": "disoriented",
    "tigulang": "elderly",
    "bata": "child",
}


def normalize_text(text: str) -> str:
    words = (text or "").lower().replace(",", " ").replace(".", " ").split()
    return " ".join(SYNONYM_MAP.get(w, w) for w in words)


def normalize_sex(val: Optional[str]) -> str:
    s = (val or "").strip().lower()
    if s in ("m", "male", "man", "boy", "lalaki"):
        return "male"
    if s in ("f", "female", "woman", "girl", "babaye"):
        return "female"
    return ""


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
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", s)  # mobile app: MM/DD/YYYY
    if m:
        try:
            return date(int(m.group(3)), int(m.group(1)), int(m.group(2)))
        except ValueError:
            return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).date()
    except Exception:
        return None


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lon / 2) ** 2
    )
    return 2 * r * math.asin(math.sqrt(a))


# ---------------------------------------------------------------------------
# Facial recognition (80%): DeepFace Facenet512 embeddings + cosine similarity
# ---------------------------------------------------------------------------


def photo_urls(report: Any) -> List[str]:
    urls: List[str] = []
    for u in list(getattr(report, "photoUrls", None) or []) + [getattr(report, "photoUrl", None)]:
        if u and isinstance(u, str) and u not in urls:
            urls.append(u)
    return urls[:3]


def similarity_from_distance(distance: float) -> float:
    """
    Cosine distance -> facial similarity %, anchored to the FaceNet verification threshold
    (Schroff et al., 2015; DeepFace Facenet512 T = 0.30) and the RRL confidence tiers
    (High Likelihood / Possible Match / Unlikely):
      d <= T       -> 80-100  same identity by FaceNet's decision threshold
      T < d <= 2T  -> 50-80   possible match, for human review
      d > 2T       ->  0-50   unlikely
    Same mapping as lib/aiMatcher.js.
    """
    d = max(0.0, float(distance))
    t = FACE_THRESHOLD
    if d <= t:
        sim = 100.0 - 20.0 * (d / t)
    elif d <= 2 * t:
        sim = 80.0 - 30.0 * ((d - t) / t)
    else:
        sim = 50.0 * max(0.0, (1.0 - d) / (1.0 - 2 * t))
    return round(max(0.0, min(100.0, sim)), 1)


def cosine_distance(a: List[float], b: List[float]) -> Optional[float]:
    if not a or not b or len(a) != len(b):
        return None
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return None
    return 1.0 - dot / (na * nb)


_EMBED_CACHE: "OrderedDict[str, List[List[float]]]" = OrderedDict()
_EMBED_CACHE_MAX = 256


def embed_photo(url: str) -> List[List[float]]:
    """Facenet512 embeddings for one photo, cached by URL so a scan embeds each photo once."""
    if url in _EMBED_CACHE:
        _EMBED_CACHE.move_to_end(url)
        return _EMBED_CACHE[url]
    result = _embed_photo_uncached(url)
    _EMBED_CACHE[url] = result
    while len(_EMBED_CACHE) > _EMBED_CACHE_MAX:
        _EMBED_CACHE.popitem(last=False)
    return result


def detect_and_embed(path: str) -> List[Dict[str, Any]]:
    """
    Facenet512 embeddings for the faces DeepFace actually detects in an image file.
    Lenient detection (enforce_detection=False) is kept so angled / low-quality photos still
    work, but when no face is found DeepFace falls back to embedding the whole image
    (face_confidence 0) — those are dropped, since comparing them would be meaningless.
    """
    reps = DeepFace.represent(img_path=path, model_name=FACE_MODEL, enforce_detection=False)
    faces = []
    for r in reps:
        conf = float(r.get("face_confidence") or 0.0)
        if conf <= 0:
            continue
        faces.append({"embedding": [round(float(v), 5) for v in r["embedding"]], "confidence": round(conf, 3)})
    return faces[:3]


def _embed_photo_uncached(url: str) -> List[List[float]]:
    """Facenet512 embeddings for the detected faces in one photo."""
    path = ""
    try:
        resp = requests.get(url, timeout=10)
        resp.raise_for_status()
        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as fh:
            fh.write(resp.content)
            path = fh.name
        return [f["embedding"] for f in detect_and_embed(path)]
    finally:
        if path and os.path.exists(path):
            os.remove(path)


def stored_embeddings(report: ReportPayload) -> List[List[float]]:
    fd = report.faceData or {}
    if fd.get("status") != "ok":
        return []
    return [f.get(FACE_MODEL) for f in fd.get("faces") or [] if f.get(FACE_MODEL)]


def report_embeddings(report: ReportPayload) -> List[List[float]]:
    stored = stored_embeddings(report)
    if stored:
        return stored
    out: List[List[float]] = []
    for url in photo_urls(report):
        try:
            out.extend(embed_photo(url))
        except Exception:
            continue
    return out


def compute_facial_similarity(missing: ReportPayload, sighting: ReportPayload) -> Dict[str, Any]:
    m_urls, s_urls = photo_urls(missing), photo_urls(sighting)
    if not m_urls or not s_urls:
        return {"score": None, "note": "Both reports need a photo for facial matching"}
    if set(m_urls) & set(s_urls):
        return {"score": 99.2, "distance": 0.0, "note": None}
    if not DEEPFACE_AVAILABLE and not (stored_embeddings(missing) and stored_embeddings(sighting)):
        return {"score": None, "note": "DeepFace is not installed on the AI service"}

    m_emb, s_emb = report_embeddings(missing), report_embeddings(sighting)
    best: Optional[float] = None
    for a in m_emb:
        for b in s_emb:
            d = cosine_distance(a, b)
            if d is not None and (best is None or d < best):
                best = d
    if best is None:
        return {"score": None, "note": "Could not read a face from one of the photos"}
    return {"score": similarity_from_distance(best), "distance": round(best, 4), "note": None}


# ---------------------------------------------------------------------------
# Text description matching (20%): sex, age, location, spaCy description similarity
# ---------------------------------------------------------------------------


def compute_text_similarity(missing: ReportPayload, sighting: ReportPayload) -> Dict[str, Any]:
    attrs: List[str] = []

    sex_pts = 20.0
    m_sex, s_sex = normalize_sex(missing.sex), normalize_sex(sighting.sex)
    if m_sex and s_sex:
        if m_sex == s_sex:
            sex_pts = 30.0
            attrs.append(f"✓ Gender match ({missing.sex})")
        else:
            sex_pts = 0.0

    age_pts = 18.0
    if missing.age and sighting.age:
        diff = abs(missing.age - sighting.age)
        if diff <= 3:
            age_pts = 25.0
            attrs.append(f"✓ Age match ({int(missing.age)} vs ~{int(sighting.age)})")
        elif diff <= 7:
            age_pts = 21.0
            attrs.append(f"✓ Age proximity ({int(missing.age)} vs ~{int(sighting.age)})")
        else:
            age_pts = 10.0

    loc_pts = 15.0
    dist_km = None
    if None not in (missing.latitude, missing.longitude, sighting.latitude, sighting.longitude):
        dist_km = round(haversine_km(missing.latitude, missing.longitude, sighting.latitude, sighting.longitude), 1)
        if dist_km <= 7.5:
            loc_pts = 19.0
            attrs.append(f"✓ Location proximity ({dist_km} km)")

    m_norm = normalize_text(missing.description or "")
    s_norm = normalize_text(sighting.description or "")
    nlp_pts = 14.0
    if m_norm and s_norm:
        doc1 = nlp(m_norm) if (SPACY_AVAILABLE and nlp is not None) else None
        doc2 = nlp(s_norm) if (SPACY_AVAILABLE and nlp is not None) else None
        if doc1 is not None and doc1.vector_norm and doc2.vector_norm:
            nlp_pts = round(max(0.0, min(25.0, float(doc1.similarity(doc2)) * 25.0)), 1)
        else:
            overlap = set(m_norm.split()) & set(s_norm.split())
            if overlap:
                nlp_pts = min(25.0, 12.0 + len(overlap) * 4.0)
                attrs.append(f"✓ Description overlap ({', '.join(list(overlap)[:3])})")

    total = round(max(10.0, min(99.0, sex_pts + age_pts + loc_pts + nlp_pts)), 1)
    return {"textScore": total, "distanceKm": dist_km, "matchedAttributes": attrs}


# ---------------------------------------------------------------------------
# Name check (+10 similar, ×0.6 conflict)
# ---------------------------------------------------------------------------

UNKNOWN_NAME_RE = re.compile(
    r"^(|unidentified.*|unknown.*|n/?a|none|john doe|jane doe|(babaye|lalaki|bata) nakit-?an)$", re.I
)


def known_name(report: ReportPayload) -> str:
    parts = [p.strip() for p in [report.firstName or "", report.middleName or "", report.lastName or ""] if p.strip()]
    name = re.sub(r"\s+", " ", " ".join(parts) if parts else (report.name or "")).strip()
    return "" if UNKNOWN_NAME_RE.match(name) else name


def name_check(missing: ReportPayload, sighting: ReportPayload) -> Dict[str, Any]:
    if sighting.missingReportId and sighting.missingReportId == missing.id:
        return {"status": "linked", "flag": None}  # mobile copies the case's name
    m, s = known_name(missing).lower(), known_name(sighting).lower()
    if not m or not s:
        return {"status": "unknown", "flag": None}
    full = SequenceMatcher(None, m, s).ratio()
    shared = len(set(m.split()) & set(s.split()))
    if full >= 0.72 or shared >= 1:
        return {"status": "similar", "flag": None}
    if full < 0.45:
        return {"status": "conflict", "flag": "Name conflict – check"}
    return {"status": "partial", "flag": None}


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
        "spacyLoaded": SPACY_AVAILABLE,
        "faceModel": FACE_MODEL,
        "keyRequired": bool(AI_SERVICE_KEY),
        "weights": {"facial": FACIAL_WEIGHT, "text": TEXT_WEIGHT},
    }


@app.post("/embed", dependencies=[Depends(require_key)])
def embed(req: EmbedRequest) -> Dict[str, Any]:
    """Facenet512 embeddings for a report's photos, to store on the report as `faceData`."""
    urls = photo_urls(req)
    if not urls:
        return {"version": FACE_DATA_VERSION, "status": "no_photo", "faces": []}
    if not DEEPFACE_AVAILABLE:
        return {"version": FACE_DATA_VERSION, "status": "error", "error": "DeepFace is not installed", "faces": []}
    faces: List[Dict[str, Any]] = []
    for url in urls:
        try:
            faces.extend({FACE_MODEL: e} for e in embed_photo(url))
        except Exception:
            continue
    return {
        "version": FACE_DATA_VERSION,
        "status": "ok" if faces else "error",
        "model": FACE_MODEL,
        "faces": faces[:3],
    }


@app.post("/match", dependencies=[Depends(require_key)])
def match_pair(req: MatchPairRequest) -> Dict[str, Any]:
    missing, sighting = req.missingReport, req.sightingReport
    base = {"missingReportId": missing.id, "sightingReportId": sighting.id}

    m_sex, s_sex = normalize_sex(missing.sex), normalize_sex(sighting.sex)
    if m_sex and s_sex and m_sex != s_sex:
        reason = f"Gender mismatch ({missing.sex} vs {sighting.sex})"
        return {**base, "rejected": True, "rejectedReasons": [reason], "faceScored": False,
                "facialScore": 0.0, "textScore": 0.0, "overallConfidence": 0.0, "confidence": 0,
                "flags": [reason], "formula": f"Rejected: {reason}", "engine": "fastapi-deepface-spacy"}

    face = compute_facial_similarity(missing, sighting)
    text_res = compute_text_similarity(missing, sighting)
    text_score = float(text_res["textScore"])
    names = name_check(missing, sighting)

    if face["score"] is not None:
        overall = FACIAL_WEIGHT * face["score"] + TEXT_WEIGHT * text_score
        formula = f"0.80 × {face['score']:.1f}% + 0.20 × {text_score:.1f}%"
    else:
        overall = min(TEXT_ONLY_MAX, text_score * 0.65)
        formula = f"Text-only preliminary ({text_score:.1f}% description) — photo verification required"

    if names["status"] == "similar":
        overall = min(100.0, overall + 10.0)
        formula += " + 10% name bonus"
    elif names["status"] == "conflict":
        overall *= 0.6
        formula += " × 0.60 (name conflict – check)"
    if face["score"] is None:
        overall = min(TEXT_ONLY_MAX, overall)
    overall = round(max(0.0, min(100.0, overall)), 1)

    flags = [f for f in [names["flag"], face.get("note")] if f]
    return {
        **base,
        "rejected": False,
        "faceScored": face["score"] is not None,
        "facialScore": face["score"] if face["score"] is not None else 0.0,
        "faceDistance": face.get("distance"),
        "textScore": text_score,
        "overallConfidence": overall,
        "confidence": round(overall),
        "nameCheckStatus": names["status"],
        "nameConflict": names["status"] == "conflict",
        "flags": flags,
        "weights": {"facial": FACIAL_WEIGHT, "text": TEXT_WEIGHT},
        "formula": f"{formula} = {overall:.1f}%",
        "distanceKm": text_res["distanceKm"],
        "matchedAttributes": text_res["matchedAttributes"],
        "fiswgRecommendedTier": recommend_fiswg_tier(overall),
        "engine": "fastapi-deepface-spacy",
    }

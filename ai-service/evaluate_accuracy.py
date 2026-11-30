"""
TraceNet face-matching accuracy test (Objective 4) — standalone DeepFace (Facenet512).

Builds every same-person ("genuine") and different-person ("impostor") photo pair from a
labelled set, measures DeepFace cosine distances, and reports how often the FaceNet
threshold decides correctly, plus how the calibrated face scores fall into the RRL tiers.

Labelled set — either:
  --folder DIR      DIR/<person>/<photo>.jpg   (one sub-folder per person, 2+ photos each
                    for genuine pairs; use photos of consenting volunteers)
  --firestore KEY   TraceNet reports grouped by the reported person's name (controlled
                    test data — assumes the same name means the same person)

  cd ai-service
  .venv\\Scripts\\python.exe -X utf8 evaluate_accuracy.py --folder C:/path/to/test-faces
  .venv\\Scripts\\python.exe -X utf8 evaluate_accuracy.py --firestore C:/path/to/firebase-adminsdk.json

Writes every pair to accuracy-results.csv (git-ignored).
"""

import argparse
import csv
import itertools
import math
import os
import pathlib
import re
import sys
import tempfile
from collections import defaultdict
from typing import Dict, List, Optional, Tuple

import requests

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")

from main import FACE_THRESHOLD, detect_and_embed, similarity_from_distance  # noqa: E402

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
OUT_CSV = pathlib.Path(__file__).resolve().parent / "accuracy-results.csv"


def cosine_distance(a: List[float], b: List[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    return 1.0 - dot / (math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b)))


def best_face(path: str) -> Optional[List[float]]:
    faces = detect_and_embed(path)
    if not faces:
        return None
    return max(faces, key=lambda f: f["confidence"])["embedding"]


def load_folder(root: str) -> Dict[str, List[Tuple[str, List[float]]]]:
    people: Dict[str, List[Tuple[str, List[float]]]] = defaultdict(list)
    for person_dir in sorted(p for p in pathlib.Path(root).iterdir() if p.is_dir()):
        for img in sorted(person_dir.iterdir()):
            if img.suffix.lower() not in IMAGE_EXT:
                continue
            emb = best_face(str(img))
            status = "face" if emb else "NO FACE (skipped)"
            print(f"  {person_dir.name}/{img.name}: {status}")
            if emb:
                people[person_dir.name].append((f"{person_dir.name}/{img.name}", emb))
    return people


def load_firestore(key: str) -> Dict[str, List[Tuple[str, List[float]]]]:
    import firebase_admin
    from firebase_admin import credentials, firestore

    firebase_admin.initialize_app(credentials.Certificate(key))
    db = firestore.client()
    people: Dict[str, List[Tuple[str, List[float]]]] = defaultdict(list)
    for snap in db.collection("reports").stream():
        d = snap.to_dict() or {}
        name = re.sub(r"\s+", " ", str(d.get("name") or "")).strip().lower()
        if not name or name.startswith(("unidentified", "unknown")):
            continue
        urls = [u for u in (d.get("photoUrls") or [d.get("photoUrl")]) if isinstance(u, str) and u.startswith("http")]
        for i, url in enumerate(urls[:3]):
            path = ""
            try:
                r = requests.get(url, timeout=20)
                r.raise_for_status()
                with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as fh:
                    fh.write(r.content)
                    path = fh.name
                emb = best_face(path)
            except Exception:
                emb = None
            finally:
                if path and os.path.exists(path):
                    os.remove(path)
            label = f"{snap.id[:6]}#{i + 1}"
            print(f"  {name} {label}: {'face' if emb else 'NO FACE (skipped)'}")
            if emb:
                people[name].append((label, emb))
    return people


def rate(n: int, d: int) -> str:
    return f"{(100.0 * n / d):5.1f}%" if d else "   n/a"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("--folder", help="labelled photo folder: DIR/<person>/<photo>")
    src.add_argument("--firestore", metavar="KEY", help="Firebase service-account JSON")
    args = parser.parse_args()

    print("Embedding photos with DeepFace Facenet512…")
    people = load_folder(args.folder) if args.folder else load_firestore(args.firestore)
    people = {k: v for k, v in people.items() if v}
    if len(people) < 2:
        print("Need photos of at least 2 different people.", file=sys.stderr)
        return 1

    pairs = []  # (same_person, distance, a, b)
    for person, photos in people.items():
        for (la, ea), (lb, eb) in itertools.combinations(photos, 2):
            pairs.append((True, cosine_distance(ea, eb), la, lb))
    for (pa, photos_a), (pb, photos_b) in itertools.combinations(people.items(), 2):
        for la, ea in photos_a:
            for lb, eb in photos_b:
                pairs.append((False, cosine_distance(ea, eb), la, lb))

    genuine = [p for p in pairs if p[0]]
    impostor = [p for p in pairs if not p[0]]
    print(f"\n{len(people)} people · {sum(len(v) for v in people.values())} photos · "
          f"{len(genuine)} same-person pairs · {len(impostor)} different-person pairs\n")
    if not genuine:
        print("Note: no person has 2+ photos, so same-person accuracy can't be measured.\n")

    print("Threshold  Same-person accepted (TAR)  Different-person accepted (FAR)  Overall accuracy")
    for t in (0.20, 0.25, FACE_THRESHOLD, 0.35, 0.40):
        tp = sum(1 for g in genuine if g[1] <= t)
        fp = sum(1 for i in impostor if i[1] <= t)
        tn = len(impostor) - fp
        mark = "  <- DeepFace Facenet512 default" if abs(t - FACE_THRESHOLD) < 1e-9 else ""
        print(f"  {t:.2f}     {rate(tp, len(genuine))} ({tp}/{len(genuine)})"
              f"            {rate(fp, len(impostor))} ({fp}/{len(impostor)})"
              f"               {rate(tp + tn, len(pairs))}{mark}")

    def tiers(rows):
        scores = [similarity_from_distance(r[1]) for r in rows]
        return (sum(s >= 80 for s in scores), sum(50 <= s < 80 for s in scores), sum(s < 50 for s in scores))

    print("\nFace-score tiers (calibrated):           >=80        50-80       <50")
    for label, rows in (("Same person", genuine), ("Different person", impostor)):
        hi, mid, lo = tiers(rows)
        n = len(rows)
        print(f"  {label:17}                     {rate(hi, n)}     {rate(mid, n)}     {rate(lo, n)}")

    with OUT_CSV.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["same_person", "photo_a", "photo_b", "cosine_distance", "face_score", "verified_at_threshold"])
        for same, d, a, b in sorted(pairs, key=lambda p: p[1]):
            w.writerow([same, a, b, round(d, 4), similarity_from_distance(d), d <= FACE_THRESHOLD])
    print(f"\nAll pairs written to {OUT_CSV.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

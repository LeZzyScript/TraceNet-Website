"""
TraceNet face-data worker — runs standalone DeepFace (Facenet512) on a PC and saves each
report's facial embeddings to Firestore as `faceData`. The web app's matcher then compares
those stored embeddings itself (cosine similarity, FaceNet-threshold calibration), so live
AI scans get real face scores without a hosted AI server.

Nothing needs to stay running: run it whenever convenient (before testing, after new
reports, before the defense). Already-processed reports keep their face data.

  cd ai-service
  .venv\\Scripts\\python.exe -X utf8 face_worker.py --key C:/path/to/firebase-adminsdk.json
      [--dry-run]     list what would be processed, write nothing
      [--force]       recompute every report with photos
      [--watch 120]   keep running, checking for new reports every 120 s (Ctrl+C to stop)

Only the `faceData` field of each report is written; nothing else is changed.
"""

import argparse
import datetime as dt
import os
import sys
import tempfile
import time
from typing import Any, Dict, List

import requests

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")

import firebase_admin  # noqa: E402
from firebase_admin import credentials, firestore  # noqa: E402

from main import FACE_DATA_VERSION, FACE_MODEL, detect_and_embed  # noqa: E402

MAX_PHOTOS = 3


def report_photo_urls(data: Dict[str, Any]) -> List[str]:
    urls: List[str] = []
    for u in list(data.get("photoUrls") or []) + [data.get("photoUrl")]:
        if isinstance(u, str) and u.startswith("http") and u not in urls:
            urls.append(u)
    return urls[:MAX_PHOTOS]


def needs_processing(data: Dict[str, Any], force: bool) -> bool:
    urls = report_photo_urls(data)
    if not urls:
        return False
    if data.get("status") == "dismissed":
        return False
    fd = data.get("faceData")
    if force or not isinstance(fd, dict):
        return True
    if fd.get("version") != FACE_DATA_VERSION or fd.get("source") != "worker":
        return True
    # Photos changed since the face data was computed.
    return sorted(fd.get("photoUrls") or []) != sorted(urls)


def build_face_data(urls: List[str]) -> Dict[str, Any]:
    faces: List[Dict[str, Any]] = []
    errors: List[str] = []
    for url in urls:
        path = ""
        try:
            resp = requests.get(url, timeout=20)
            resp.raise_for_status()
            with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as fh:
                fh.write(resp.content)
                path = fh.name
            for f in detect_and_embed(path):
                faces.append({FACE_MODEL: f["embedding"], "confidence": f["confidence"]})
        except Exception as exc:  # unreadable / missing photo
            errors.append(f"{type(exc).__name__}: {str(exc)[:120]}")
        finally:
            if path and os.path.exists(path):
                os.remove(path)

    if faces:
        status = "ok"
    elif errors and len(errors) == len(urls):
        status = "error"
    else:
        status = "no_face"
    return {
        "version": FACE_DATA_VERSION,
        "source": "worker",
        "status": status,
        "model": FACE_MODEL,
        "faces": faces[:MAX_PHOTOS],
        "photoUrls": urls,
        "error": "; ".join(errors) if errors and not faces else None,
        "computedAt": dt.datetime.now(dt.timezone.utc),
    }


def run_pass(db, force: bool, dry_run: bool) -> Dict[str, int]:
    counts = {"checked": 0, "processed": 0, "ok": 0, "no_face": 0, "error": 0}
    for snap in db.collection("reports").stream():
        counts["checked"] += 1
        data = snap.to_dict() or {}
        if not needs_processing(data, force):
            continue
        urls = report_photo_urls(data)
        label = f"{snap.id[:6]} {data.get('type', '?'):8} {str(data.get('name', ''))[:28]:28}"
        if dry_run:
            print(f"  would process {label} ({len(urls)} photo(s))")
            counts["processed"] += 1
            continue
        started = time.time()
        fd = build_face_data(urls)
        if fd["status"] == "error":
            print(f"  ✗ {label} could not read photos: {fd['error']}")
            counts["error"] += 1
            continue  # leave faceData untouched; retried next run
        snap.reference.update({"faceData": fd})
        counts["processed"] += 1
        counts[fd["status"]] += 1
        mark = "✓" if fd["status"] == "ok" else "○"
        detail = f"{len(fd['faces'])} face(s)" if fd["status"] == "ok" else "no face detected"
        print(f"  {mark} {label} {detail} ({time.time() - started:.1f}s)")
    return counts


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--key", default=os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"),
                        help="Firebase service-account JSON (or set GOOGLE_APPLICATION_CREDENTIALS)")
    parser.add_argument("--force", action="store_true", help="recompute every report with photos")
    parser.add_argument("--dry-run", action="store_true", help="show what would be processed; write nothing")
    parser.add_argument("--watch", type=int, metavar="SECONDS", help="keep checking every N seconds")
    args = parser.parse_args()
    if not args.key or not os.path.exists(args.key):
        print("Provide the Firebase service-account key with --key", file=sys.stderr)
        return 1

    firebase_admin.initialize_app(credentials.Certificate(args.key))
    db = firestore.client()
    print(f"TraceNet face-data worker · DeepFace {FACE_MODEL}{' · dry run' if args.dry_run else ''}")

    while True:
        counts = run_pass(db, args.force, args.dry_run)
        print(
            f"Pass done: {counts['checked']} reports checked, {counts['processed']} processed "
            f"({counts['ok']} with faces, {counts['no_face']} without a detectable face, "
            f"{counts['error']} unreadable)."
        )
        if not args.watch:
            return 0
        args.force = False
        time.sleep(max(15, args.watch))


if __name__ == "__main__":
    sys.exit(main())

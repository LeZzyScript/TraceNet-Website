"""
Deploy the TraceNet AI service (ai-service/) to a Hugging Face Space (Docker SDK).

  ai-service/.venv/Scripts/python.exe -X utf8 scripts/deploy_ai_service.py \
      --token-file C:/Users/<you>/Downloads/hf-token.txt [--space tracenet-ai]

What it does (safe to re-run):
  1. Creates the Space <your-username>/<space> if it doesn't exist (public, Docker).
  2. Generates a shared secret once (saved to ai-service-key.txt, git-ignored) and stores
     it as the Space secret AI_SERVICE_KEY.
  3. Uploads Dockerfile, README.md, requirements.txt, main.py, .dockerignore.
  4. Prints the URL and key to put in Vercel:
        NEXT_PUBLIC_AI_SERVICE_URL = https://<user>-<space>.hf.space
        AI_SERVICE_KEY             = <key>      (server-only, NOT NEXT_PUBLIC_)

Requires: pip install huggingface_hub   (into the ai-service venv)
"""

import argparse
import pathlib
import re
import secrets
import sys

from huggingface_hub import HfApi

ROOT = pathlib.Path(__file__).resolve().parent.parent
SERVICE_DIR = ROOT / "ai-service"
KEY_FILE = ROOT / "ai-service-key.txt"
FILES = ["Dockerfile", "README.md", "requirements.txt", "main.py", ".dockerignore"]


def space_host(user: str, space: str) -> str:
    slug = re.sub(r"[^a-z0-9-]", "-", f"{user}-{space}".lower())
    return f"https://{slug}.hf.space"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--token-file", required=True, help="Text file containing a Hugging Face WRITE token")
    parser.add_argument("--space", default="tracenet-ai", help="Space name (default: tracenet-ai)")
    args = parser.parse_args()

    token = pathlib.Path(args.token_file).read_text(encoding="utf-8").strip()
    if not token.startswith("hf_"):
        print("The token file should contain a Hugging Face token starting with hf_", file=sys.stderr)
        return 1

    api = HfApi(token=token)
    user = api.whoami()["name"]
    repo_id = f"{user}/{args.space}"

    api.create_repo(repo_id, repo_type="space", space_sdk="docker", exist_ok=True, private=False)
    print(f"Space ready: https://huggingface.co/spaces/{repo_id}")

    if KEY_FILE.exists():
        key = KEY_FILE.read_text(encoding="utf-8").strip()
    else:
        key = secrets.token_urlsafe(32)
        KEY_FILE.write_text(key + "\n", encoding="utf-8")
    api.add_space_secret(repo_id, "AI_SERVICE_KEY", key)
    print("Space secret AI_SERVICE_KEY set.")

    missing = [f for f in FILES if not (SERVICE_DIR / f).exists()]
    if missing:
        print(f"Missing files in ai-service/: {missing}", file=sys.stderr)
        return 1
    api.upload_folder(
        folder_path=str(SERVICE_DIR),
        repo_id=repo_id,
        repo_type="space",
        allow_patterns=FILES,
        commit_message="Deploy TraceNet AI service",
    )
    print("Uploaded service files; Hugging Face is now building the Docker image (5-15 min).")
    print()
    print("Add these in Vercel -> Settings -> Environment Variables, then redeploy:")
    print(f"  NEXT_PUBLIC_AI_SERVICE_URL = {space_host(user, args.space)}")
    print(f"  AI_SERVICE_KEY             = (contents of {KEY_FILE.name})")
    return 0


if __name__ == "__main__":
    sys.exit(main())

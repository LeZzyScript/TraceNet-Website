"""
Create (or update) the TraceNet System Admin account in Firebase Auth + users/{uid}.

  ai-service/.venv/Scripts/python.exe scripts/seed_system_admin.py \
      --key C:/path/to/firebase-adminsdk.json --username admin-tracenet --password <password>
      [--reset-password]   also reset the password of an existing account

Signs in as <username>@tracenet.cebu.gov.ph (type just the username on the Admin, Barangay
or CCPO login page). The password is passed on the command line and never stored here.
"""

import argparse
import sys

import firebase_admin
from firebase_admin import auth, credentials, firestore

EMAIL_DOMAIN = "tracenet.cebu.gov.ph"  # same as BARANGAY_EMAIL_DOMAIN in lib/auth.js


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--key", required=True)
    ap.add_argument("--username", required=True)
    ap.add_argument("--password", required=True)
    ap.add_argument("--reset-password", action="store_true")
    args = ap.parse_args()

    username = args.username.strip().lower()
    email = username if "@" in username else f"{username}@{EMAIL_DOMAIN}"
    firebase_admin.initialize_app(credentials.Certificate(args.key))
    db = firestore.client()

    try:
        user = auth.get_user_by_email(email)
        print(f"Account exists: {email} ({user.uid})")
        if args.reset_password:
            auth.update_user(user.uid, password=args.password)
            print("Password reset.")
    except auth.UserNotFoundError:
        user = auth.create_user(email=email, password=args.password, display_name="TraceNet System Admin")
        print(f"Created: {email} ({user.uid})")

    ref = db.collection("users").document(user.uid)
    existing = ref.get()
    profile = {
        "name": "TraceNet System Admin",
        "firstName": "TraceNet",
        "middleName": "",
        "lastName": "System Admin",
        "email": email,
        "username": username.split("@")[0],
        "role": "admin",
        "status": "active",
        "position": "System Administrator",
        "createdVia": "Provisioned by system",
    }
    if not existing.exists:
        profile["createdAt"] = firestore.SERVER_TIMESTAMP
    ref.set(profile, merge=True)
    print("users/{uid} profile saved with role=admin, status=active.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

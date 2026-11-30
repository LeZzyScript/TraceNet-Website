#!/usr/bin/env node
/**
 * Seed the 13 CCPO Station Admin accounts into Firebase (Auth + Firestore users/{uid}).
 *
 *   Username: station<N>.admin   (signs in as station<N>.admin@tracenet.cebu.gov.ph)
 *   Password: <prefix><N>   (prefix passed with --password-prefix, kept out of the repo)
 *   Role:     ccpo_admin, station "Station <N> – <Street>"
 *
 * Usage (needs a Firebase service-account key: Firebase Console > Project settings >
 * Service accounts > Generate new private key; keep it OUT of the repo):
 *
 *   node scripts/seed-ccpo-admins.mjs --key path/to/service-account.json --password-prefix <prefix> --dry-run
 *   node scripts/seed-ccpo-admins.mjs --key path/to/service-account.json --password-prefix <prefix>
 *   node scripts/seed-ccpo-admins.mjs --key ... --password-prefix <prefix> --reset-passwords   # also reset existing passwords
 *
 * Re-running is safe: existing accounts are kept and their users/{uid} profile is updated.
 * No npm packages needed — uses Google's REST APIs with the service account directly.
 */

import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { CCPO_STATIONS } from "../lib/ccpoStations.js";

const EMAIL_DOMAIN = "tracenet.cebu.gov.ph"; // same as BARANGAY_EMAIL_DOMAIN in lib/auth.js

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const keyPath = args[args.indexOf("--key") + 1];
if (!args.includes("--key") || !keyPath) {
  console.error("Missing --key path/to/service-account.json");
  process.exit(1);
}
const passwordPrefix = args.includes("--password-prefix") ? args[args.indexOf("--password-prefix") + 1] : "";
if (!passwordPrefix) {
  console.error("Missing --password-prefix <prefix> (password = prefix + station number)");
  process.exit(1);
}
const dryRun = flag("--dry-run");
const resetPasswords = flag("--reset-passwords");

const sa = JSON.parse(readFileSync(keyPath, "utf8"));
const projectId = sa.project_id;

const b64url = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

async function getAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url({
    iss: sa.client_email,
    scope: [
      "https://www.googleapis.com/auth/identitytoolkit",
      "https://www.googleapis.com/auth/datastore",
      "https://www.googleapis.com/auth/cloud-platform",
    ].join(" "),
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Token request failed: ${JSON.stringify(data)}`);
  return data.access_token;
}

async function api(token, url, body, method = "POST") {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${JSON.stringify(data.error || data)}`);
  return data;
}

const IDT = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}`;
const FS = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;

function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null) fields[k] = { nullValue: null };
    else if (v instanceof Date) fields[k] = { timestampValue: v.toISOString() };
    else if (typeof v === "number") fields[k] = { integerValue: String(v) };
    else if (typeof v === "boolean") fields[k] = { booleanValue: v };
    else fields[k] = { stringValue: String(v) };
  }
  return fields;
}

async function seedStation(token, s) {
  const email = `${s.username}@${EMAIL_DOMAIN}`;
  const password = `${passwordPrefix}${s.number}`;
  const displayName = `${s.short} Admin`;

  if (dryRun) {
    console.log(`[dry-run] ${s.username.padEnd(16)} ${s.label}`);
    return;
  }

  const lookup = await api(token, `${IDT}/accounts:lookup`, { email: [email] });
  let uid = lookup.users?.[0]?.localId;
  let action = "kept";
  if (!uid) {
    const created = await api(token, `${IDT}/accounts`, { email, password, displayName, emailVerified: true });
    uid = created.localId;
    action = "created";
  } else if (resetPasswords) {
    await api(token, `${IDT}/accounts:update`, { localId: uid, password, displayName });
    action = "password reset";
  }

  const profile = {
    name: displayName,
    email,
    username: s.username,
    position: "Station Administrator",
    contactNumber: "",
    role: "ccpo_admin",
    status: "active",
    station: s.label,
    stationNumber: s.number,
    stationStreet: s.street,
    stationArea: s.area,
    stationAddress: s.address,
    stationCluster: s.cluster,
    createdByUid: null,
    createdByName: "TraceNet CCPO seed script",
  };
  const fieldPaths = Object.keys(profile).map((k) => `updateMask.fieldPaths=${k}`).join("&");
  await api(token, `${FS}/users/${uid}?${fieldPaths}`, { fields: toFirestoreFields(profile) }, "PATCH");
  if (action === "created") {
    await api(
      token,
      `${FS}/users/${uid}?updateMask.fieldPaths=createdAt`,
      { fields: toFirestoreFields({ createdAt: new Date() }) },
      "PATCH"
    );
  }
  console.log(`✓ ${s.username.padEnd(16)} ${action.padEnd(15)} ${s.label}`);
}

const token = dryRun ? null : await getAccessToken();
console.log(`${dryRun ? "Dry run for" : "Seeding"} ${CCPO_STATIONS.length} CCPO station admins in project "${projectId}"`);
let failed = 0;
for (const s of CCPO_STATIONS) {
  try {
    await seedStation(token, s);
  } catch (err) {
    failed += 1;
    console.error(`✗ ${s.username}: ${err.message}`);
  }
}
console.log(failed ? `${failed} account(s) failed.` : "Done.");
process.exit(failed ? 1 : 0);

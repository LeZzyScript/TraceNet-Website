import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import { getApps, initializeApp } from "firebase/app";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, firebaseConfig } from "./firebase";
import { normalizeRole } from "./reportMapper.js";

export const PORTAL_ROLES = {
  barangay: ["barangay_admin", "barangay_official"],
  ccpo: ["ccpo_admin", "ccpo_officer"],
  admin: ["admin"],
};

const FRIENDLY_ERRORS = {
  "auth/invalid-credential": "Incorrect email or password.",
  "auth/invalid-email": "Please enter a valid email address.",
  "auth/user-not-found": "No account found for that email.",
  "auth/wrong-password": "Incorrect email or password.",
  "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
  "auth/network-request-failed": "Network error. Check your connection and try again.",
  "auth/email-already-in-use": "An account with this email already exists.",
  "auth/weak-password": "Password must be at least 6 characters.",
  "tracenet/wrong-role": "This account does not have access to this portal.",
  "tracenet/account-suspended": "This account has been suspended by your Barangay Admin.",
};

export function friendlyAuthError(err) {
  return FRIENDLY_ERRORS[err?.code] || "Something went wrong. Please try again.";
}

async function readRole(uid) {
  try {
    const snap = await getDoc(doc(db, "users", uid));
    return {
      role: normalizeRole(snap.exists() ? snap.data().role : null),
      profile: snap.exists() ? snap.data() : null,
    };
  } catch {
    return { role: "citizen", profile: null };
  }
}

export const BARANGAY_EMAIL_DOMAIN = "tracenet.cebu.gov.ph";

export function normalizePortalEmail(raw) {
  const trimmed = String(raw || "").trim().toLowerCase();
  if (!trimmed) return "";
  return trimmed.includes("@") ? trimmed : `${trimmed}@${BARANGAY_EMAIL_DOMAIN}`;
}

export async function signInForPortal(email, password, portal) {
  const normalizedEmail = normalizePortalEmail(email);
  const cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
  const { role, profile } = await readRole(cred.user.uid);
  if (String(profile?.status || "").toLowerCase() === "suspended") {
    await signOut(auth);
    const err = new Error("Account suspended");
    err.code = "tracenet/account-suspended";
    throw err;
  }
  if (!PORTAL_ROLES[portal].includes(role)) {
    await signOut(auth);
    const err = new Error("Role not permitted for this portal");
    err.code = "tracenet/wrong-role";
    throw err;
  }
  return { user: cred.user, role, profile };
}

export async function createBarangayStaffAccount({
  name,
  email,
  password,
  position,
  contactNumber,
  barangay,
  createdByUid,
  createdByName,
}) {
  const existing = getApps().find((a) => a.name === "staff-provisioner");
  const secondaryApp = existing || initializeApp(firebaseConfig, "staff-provisioner");
  const secondaryAuth = getAuth(secondaryApp);
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email.trim(), password);
  await updateProfile(cred.user, { displayName: name.trim() });
  await setDoc(doc(db, "users", cred.user.uid), {
    name: name.trim(),
    email: email.trim(),
    position: position?.trim() || "Barangay Desk Officer",
    contactNumber: contactNumber?.trim() || "",
    barangay,
    role: "barangay_official",
    status: "active",
    createdAt: serverTimestamp(),
    createdByUid: createdByUid || null,
    createdByName: createdByName || null,
  });
  await signOut(secondaryAuth);
  return { uid: cred.user.uid };
}

export async function createCcpoOfficerAccount({
  name,
  email,
  password,
  rank,
  badgeNumber,
  contactNumber,
  station,
  createdByUid,
  createdByName,
}) {
  const existing = getApps().find((a) => a.name === "staff-provisioner");
  const secondaryApp = existing || initializeApp(firebaseConfig, "staff-provisioner");
  const secondaryAuth = getAuth(secondaryApp);
  const normalizedEmail = normalizePortalEmail(email);
  const cred = await createUserWithEmailAndPassword(secondaryAuth, normalizedEmail, password);
  await updateProfile(cred.user, { displayName: name.trim() });
  await setDoc(doc(db, "users", cred.user.uid), {
    name: name.trim(),
    email: normalizedEmail,
    rank: rank?.trim() || "Police Officer",
    badgeNumber: badgeNumber?.trim() || "",
    contactNumber: contactNumber?.trim() || "",
    station,
    role: "ccpo_officer",
    status: "active",
    createdAt: serverTimestamp(),
    createdByUid: createdByUid || null,
    createdByName: createdByName || null,
  });
  await signOut(secondaryAuth);
  return { uid: cred.user.uid };
}

export async function signInCitizen(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return { user: cred.user };
}

export async function registerCitizen({ name, email, contactNumber, password }) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: name });
  await setDoc(doc(db, "users", cred.user.uid), {
    name,
    email: email.trim(),
    contactNumber,
    role: "Citizen / Family Member",
    createdAt: serverTimestamp(),
  });
  return { user: cred.user };
}

export async function signOutUser() {
  if (auth) await signOut(auth);
}


import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
} from "firebase/auth";
import { getApps, initializeApp } from "firebase/app";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, firebaseConfig } from "./firebase";
import { normalizeRole } from "./reportMapper.js";
import { composeFullName, validateContact, validateNameParts } from "./validation.js";

// The system admin may sign in through any staff portal (Barangay, CCPO, Admin); every
// one of them sends the admin to the Admin panel.
export const PORTAL_ROLES = {
  barangay: ["barangay_admin", "barangay_official", "admin"],
  ccpo: ["ccpo_admin", "ccpo_officer", "admin"],
  admin: ["admin"],
};

/** Landing page after a staff sign-in, by role. */
export function portalHomeForRole(role) {
  switch (role) {
    case "admin":
      return "/admin";
    case "barangay_admin":
      return "/barangay/admin";
    case "barangay_official":
      return "/barangay/dashboard";
    case "ccpo_admin":
      return "/ccpo/admin";
    case "ccpo_officer":
      return "/ccpo/dashboard";
    default:
      return "/dashboard";
  }
}

/**
 * Account states the System Admin controls (users/{uid}.status):
 * active | pending (new official awaiting approval) | suspended | rejected.
 * Returns the error code that blocks sign-in, or null.
 */
export function accountBlockCode(profile, { allowPending = false } = {}) {
  const status = String(profile?.status || "active").toLowerCase();
  if (status === "suspended") return "tracenet/account-suspended";
  if (status === "rejected") return "tracenet/account-rejected";
  if (status === "pending" && !allowPending) return "tracenet/account-pending";
  return null;
}

/** New Barangay/CCPO staff start as "pending" when the admin turned on mandatory approval. */
async function newOfficialStatus() {
  try {
    const snap = await getDoc(doc(db, "settings", "platform"));
    return snap.exists() && snap.data().requireOfficialApproval === true ? "pending" : "active";
  } catch {
    return "active";
  }
}

const FRIENDLY_ERRORS = {
  "auth/invalid-credential": "Incorrect email or password.",
  "auth/invalid-email": "Please enter a valid email address.",
  "auth/user-not-found": "Incorrect email or password.",
  "auth/wrong-password": "Incorrect email or password.",
  "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
  "auth/network-request-failed": "Network error. Check your connection and try again.",
  "auth/email-already-in-use": "Unable to create account with this email. Try signing in instead.",
  "auth/weak-password": "Password does not meet security requirements.",
  "auth/requires-recent-login": "Please re-enter your current password to complete this action.",
  "tracenet/wrong-role": "This account does not have access to this portal.",
  "tracenet/account-suspended": "This account has been suspended. Please contact your administrator.",
  "tracenet/account-pending": "This account is waiting for administrator approval. Please try again once it is approved.",
  "tracenet/account-rejected": "This account registration was not approved. Please contact your administrator.",
};

export {
  sanitizeAlphaName,
  isValidAlphaName,
  sanitizeContactDigits,
  isValidContactDigits,
} from "./validation.js";

/**
 * Guard for every account write: names letters only, contact digits only (10–13).
 * Returns cleaned name parts + composed full name; throws a friendly error otherwise.
 */
export function assertPersonInput(parts = {}, contactNumber, { contactRequired = false } = {}) {
  const message =
    validateNameParts(parts) || validateContact(contactNumber, { required: contactRequired });
  if (message) {
    const err = new Error(message);
    err.code = "tracenet/invalid-input";
    throw err;
  }
  const clean = {
    firstName: String(parts.firstName || "").trim(),
    middleName: String(parts.middleName || "").trim(),
    lastName: String(parts.lastName || "").trim(),
  };
  return { ...clean, name: composeFullName(clean), contactNumber: String(contactNumber || "").trim() };
}

export function validateStrongPassword(password) {
  const value = String(password || "");
  const checks = {
    minLength: value.length >= 8,
    hasUpper: /[A-Z]/.test(value),
    hasLower: /[a-z]/.test(value),
    hasNumber: /[0-9]/.test(value),
    hasSymbol: /[^A-Za-z0-9]/.test(value),
  };
  const valid = Object.values(checks).every(Boolean);
  return { valid, checks };
}

export function friendlyAuthError(err) {
  if (err?.code === "tracenet/invalid-input" && err.message) return err.message;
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
  const blocked = accountBlockCode(profile);
  if (blocked) {
    await signOut(auth);
    const err = new Error("Account not allowed to sign in");
    err.code = blocked;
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
  firstName,
  middleName,
  lastName,
  email,
  password,
  position,
  contactNumber,
  barangay,
  createdByUid,
  createdByName,
}) {
  const person = assertPersonInput({ firstName, middleName, lastName }, contactNumber);
  const existing = getApps().find((a) => a.name === "staff-provisioner");
  const secondaryApp = existing || initializeApp(firebaseConfig, "staff-provisioner");
  const secondaryAuth = getAuth(secondaryApp);
  const rawInput = String(email || "").trim().toLowerCase();
  const normalizedEmail = normalizePortalEmail(rawInput);
  const cred = await createUserWithEmailAndPassword(secondaryAuth, normalizedEmail, password);
  await updateProfile(cred.user, { displayName: person.name });
  await setDoc(doc(db, "users", cred.user.uid), {
    name: person.name,
    firstName: person.firstName,
    middleName: person.middleName,
    lastName: person.lastName,
    email: normalizedEmail,
    username: rawInput.includes("@") ? rawInput.split("@")[0] : rawInput,
    position: position?.trim() || "Barangay Desk Officer",
    contactNumber: person.contactNumber,
    barangay,
    role: "barangay_official",
    status: "active",
    createdAt: serverTimestamp(),
    createdByUid: createdByUid || null,
    createdByName: createdByName || null,
  });
  await signOut(secondaryAuth);
  return { uid: cred.user.uid, email: normalizedEmail, status: "active" };
}

export async function createCcpoOfficerAccount({
  firstName,
  middleName,
  lastName,
  email,
  password,
  rank,
  badgeNumber,
  contactNumber,
  station,
  createdByUid,
  createdByName,
}) {
  const person = assertPersonInput({ firstName, middleName, lastName }, contactNumber);
  const existing = getApps().find((a) => a.name === "staff-provisioner");
  const secondaryApp = existing || initializeApp(firebaseConfig, "staff-provisioner");
  const secondaryAuth = getAuth(secondaryApp);
  const normalizedEmail = normalizePortalEmail(email);
  const cred = await createUserWithEmailAndPassword(secondaryAuth, normalizedEmail, password);
  await updateProfile(cred.user, { displayName: person.name });
  await setDoc(doc(db, "users", cred.user.uid), {
    name: person.name,
    firstName: person.firstName,
    middleName: person.middleName,
    lastName: person.lastName,
    email: normalizedEmail,
    rank: rank?.trim() || "Police Officer",
    badgeNumber: badgeNumber?.trim() || "",
    contactNumber: person.contactNumber,
    station,
    role: "ccpo_officer",
    status: "active",
    createdAt: serverTimestamp(),
    createdByUid: createdByUid || null,
    createdByName: createdByName || null,
  });
  await signOut(secondaryAuth);
  return { uid: cred.user.uid, status: "active" };
}

/**
 * Update a Barangay Worker or CCPO Officer's login email and/or password.
 * - Changing email + setting a new password provisions a fresh Firebase Auth credential via
 *   the secondary `staff-provisioner` app and migrates the `users/{uid}` Firestore profile.
 * - Setting a new password on the same email triggers Firebase's password reset email
 *   (Firebase Client SDK cannot overwrite another UID's password directly without Admin SDK).
 */
export async function updateStaffCredentials({
  uid,
  oldEmail = "",
  newEmail = "",
  newPassword = "",
  profilePatch = {},
}) {
  const prevEmail = normalizePortalEmail(oldEmail);
  const nextEmail = normalizePortalEmail(newEmail || oldEmail);
  const pw = String(newPassword || "").trim();
  const emailChanged = Boolean(nextEmail && nextEmail !== prevEmail);
  const pwProvided = Boolean(pw);

  if (!emailChanged && !pwProvided) {
    return { migrated: false, resetEmailSent: false };
  }
  if (pwProvided && pw.length < 6) {
    const err = new Error("New password must be at least 6 characters.");
    err.code = "tracenet/invalid-input";
    throw err;
  }
  if (emailChanged && !pwProvided) {
    const err = new Error(
      "Enter a new password (at least 6 characters) when changing the login email/username."
    );
    err.code = "tracenet/invalid-input";
    throw err;
  }

  if (emailChanged && pwProvided) {
    const existing = getApps().find((a) => a.name === "staff-provisioner");
    const secondaryApp = existing || initializeApp(firebaseConfig, "staff-provisioner");
    const secondaryAuth = getAuth(secondaryApp);
    const cred = await createUserWithEmailAndPassword(secondaryAuth, nextEmail, pw);
    const oldSnap = await getDoc(doc(db, "users", uid));
    const oldData = oldSnap.exists() ? oldSnap.data() : {};
    const mergedName = profilePatch.name || oldData.name || "";
    if (mergedName) {
      await updateProfile(cred.user, { displayName: mergedName });
    }
    const rawInput = String(newEmail || "").trim().toLowerCase();
    await setDoc(doc(db, "users", cred.user.uid), {
      ...oldData,
      ...profilePatch,
      email: nextEmail,
      username: rawInput.includes("@") ? rawInput.split("@")[0] : rawInput,
      updatedAt: serverTimestamp(),
    });
    if (uid && uid !== cred.user.uid) {
      await deleteDoc(doc(db, "users", uid)).catch(() => {});
    }
    await signOut(secondaryAuth);
    return { migrated: true, newUid: cred.user.uid, email: nextEmail, resetEmailSent: false };
  }

  // Same email + new password requested: send Firebase password reset email.
  try {
    await sendPasswordResetEmail(auth, prevEmail);
    return { migrated: false, resetEmailSent: true, email: prevEmail };
  } catch {
    const err = new Error(
      "To set a new password directly for a staff account, also update the username/email field."
    );
    err.code = "tracenet/invalid-input";
    throw err;
  }
}

export async function signInCitizen(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const { role, profile } = await readRole(cred.user.uid);
  // Citizens never need approval; suspended / rejected accounts are blocked everywhere.
  const blocked = accountBlockCode(profile, { allowPending: role === "citizen" });
  if (blocked) {
    await signOut(auth);
    const err = new Error("Account not allowed to sign in");
    err.code = blocked;
    throw err;
  }
  return { user: cred.user, role, profile };
}

export async function registerCitizen({
  firstName,
  middleName,
  lastName,
  email,
  contactNumber,
  barangay,
  password,
}) {
  const person = assertPersonInput({ firstName, middleName, lastName }, contactNumber, {
    contactRequired: true,
  });
  const { valid } = validateStrongPassword(password);
  if (!valid) {
    const err = new Error("Weak password");
    err.code = "auth/weak-password";
    throw err;
  }
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: person.name });
  await setDoc(doc(db, "users", cred.user.uid), {
    name: person.name,
    firstName: person.firstName,
    middleName: person.middleName,
    lastName: person.lastName,
    email: email.trim().toLowerCase(),
    contactNumber: person.contactNumber,
    barangay: (barangay || "").trim(),
    status: "active",
    createdAt: serverTimestamp(),
  });
  try {
    await sendEmailVerification(cred.user);
  } catch {
  }
  return { user: cred.user };
}

export async function updateCitizenProfile(
  uid,
  { firstName, middleName, lastName, contactNumber, barangay, prefs }
) {
  if (!auth?.currentUser || auth.currentUser.uid !== uid) {
    throw new Error("Unauthorized profile update");
  }
  const person = assertPersonInput({ firstName, middleName, lastName }, contactNumber);
  const cleanName = person.name;
  const cleanContact = person.contactNumber;
  const cleanBarangay = String(barangay || "").trim();
  if (cleanName) {
    await updateProfile(auth.currentUser, { displayName: cleanName });
  }
  await setDoc(
    doc(db, "users", uid),
    {
      name: cleanName,
      firstName: person.firstName,
      middleName: person.middleName,
      lastName: person.lastName,
      contactNumber: cleanContact,
      barangay: cleanBarangay,
      notificationPrefs: prefs || {},
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function changeCitizenPassword(currentPassword, newPassword) {
  if (!auth?.currentUser || !auth.currentUser.email) {
    throw new Error("No authenticated account");
  }
  const { valid } = validateStrongPassword(newPassword);
  if (!valid) {
    const err = new Error("Weak password");
    err.code = "auth/weak-password";
    throw err;
  }
  const credential = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
  await reauthenticateWithCredential(auth.currentUser, credential);
  await updatePassword(auth.currentUser, newPassword);
}

export async function sendVerificationEmail() {
  if (!auth?.currentUser) {
    throw new Error("No authenticated account");
  }
  await sendEmailVerification(auth.currentUser);
}

export async function requestPasswordReset(email) {
  if (!auth) return;
  await sendPasswordResetEmail(auth, String(email || "").trim().toLowerCase());
}

export async function signOutUser() {
  if (auth) await signOut(auth);
}


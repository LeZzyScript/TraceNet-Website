/**
 * System Admin data layer: every account in users/{uid} (citizens from the web and mobile
 * sign-ups, barangay staff, CCPO personnel, admins), account status changes, approvals,
 * platform settings and the admin audit log.
 */
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import { normalizeRole, toDate } from "./reportMapper.js";
import { composeFullName, splitFullName, validateContact, validateNameParts } from "./validation.js";

export const ROLE_OPTIONS = [
  { value: "citizen", label: "Citizen", group: "citizen" },
  { value: "barangay_official", label: "Barangay Worker", group: "barangay" },
  { value: "barangay_admin", label: "Barangay Admin", group: "barangay" },
  { value: "ccpo_officer", label: "CCPO Officer", group: "ccpo" },
  { value: "ccpo_admin", label: "CCPO Station Admin", group: "ccpo" },
  { value: "admin", label: "System Admin", group: "admin" },
];

export const ROLE_GROUPS = [
  { value: "citizen", label: "Citizen" },
  { value: "barangay", label: "Barangay" },
  { value: "ccpo", label: "CCPO" },
  { value: "admin", label: "Admin" },
];

export const ACCOUNT_STATUSES = ["active", "pending", "suspended", "rejected"];

/** Main System Admin only evaluates Barangay Admin & CCPO Station Admin account requests. */
export const MAIN_ADMIN_APPROVAL_ROLES = ["barangay_admin", "ccpo_admin"];

function requireDb() {
  if (!db) throw new Error("Firebase is not configured");
  return db;
}

function inputError(message) {
  const err = new Error(message);
  err.code = "tracenet/invalid-input";
  return err;
}

/** Where the account came from (the three sign-up paths + staff created by an admin). */
function accountSource(d, role) {
  if (d.createdVia) return d.createdVia;
  if (role === "citizen") {
    return d.birthday || d.age !== undefined || /family/i.test(String(d.role || ""))
      ? "Mobile app sign-up"
      : "Web sign-up";
  }
  if (d.createdByName || d.createdByUid) return `Created by ${d.createdByName || "an admin"}`;
  return "Provisioned by system";
}

export function normalizeUser(id, d = {}) {
  const role = normalizeRole(d.role);
  const roleMeta = ROLE_OPTIONS.find((r) => r.value === role) || ROLE_OPTIONS[0];
  const rawStatus = String(d.status || "active").toLowerCase();
  const status = ACCOUNT_STATUSES.includes(rawStatus) ? rawStatus : "active";
  const parts =
    d.firstName || d.lastName
      ? { firstName: d.firstName || "", middleName: d.middleName || "", lastName: d.lastName || "" }
      : splitFullName(d.name || "");
  const name = d.name || composeFullName(parts) || d.email || "Unnamed account";
  return {
    id,
    name,
    firstName: parts.firstName || "",
    middleName: parts.middleName || "",
    lastName: parts.lastName || "",
    initials:
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0].toUpperCase())
        .join("") || "?",
    email: d.email || "",
    username: d.username || "",
    contactNumber: d.contactNumber || "",
    role,
    roleLabel: roleMeta.label,
    roleGroup: roleMeta.group,
    rawRole: d.role || "",
    barangay: d.barangay || "",
    station: d.station || "",
    position: d.position || d.rank || "",
    status,
    statusReason: d.statusReason || "",
    source: accountSource(d, role),
    createdAt: toDate(d.createdAt),
    statusChangedAt: toDate(d.statusChangedAt),
  };
}

export function subscribeAllUsers(onRows, onError) {
  return onSnapshot(
    collection(requireDb(), "users"),
    (snap) => {
      const rows = snap.docs.map((d) => normalizeUser(d.id, d.data()));
      rows.sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
      onRows(rows);
    },
    onError
  );
}

function audit(action, target, actor, extra = {}) {
  return addDoc(collection(requireDb(), "auditLogs"), {
    action,
    targetUid: target?.id || null,
    targetName: target?.name || null,
    actorUid: actor?.uid || null,
    actorName: actor?.name || null,
    at: serverTimestamp(),
    ...extra,
  }).catch(() => {});
}

export function subscribeAuditLog(onRows, onError, max = 25) {
  return onSnapshot(
    query(collection(requireDb(), "auditLogs"), orderBy("at", "desc"), limit(max)),
    (snap) =>
      onRows(snap.docs.map((d) => ({ id: d.id, ...d.data(), at: toDate(d.data().at) }))),
    onError
  );
}

/** Edit an account's details and role. Names letters only, contact digits only (same rules as sign-up). */
export async function updateUserAccount(target, patch, actor) {
  if (!target?.id) throw inputError("No account selected.");
  const parts = {
    firstName: String(patch.firstName || "").trim(),
    middleName: String(patch.middleName || "").trim(),
    lastName: String(patch.lastName || "").trim(),
  };
  // Office accounts (e.g. "Brgy. Talamban Admin", "Station 1 Admin") keep their names; the
  // letters-only / digits-only rules apply to whatever the admin actually changes.
  const nameChanged = ["firstName", "middleName", "lastName"].some(
    (k) => parts[k] !== String(target[k] || "").trim()
  );
  const contact = String(patch.contactNumber || "").trim();
  const contactChanged = contact !== String(target.contactNumber || "").trim();
  const message =
    (nameChanged && validateNameParts(parts)) ||
    (contactChanged && validateContact(contact, { required: false }));
  if (message) throw inputError(message);
  const role = ROLE_OPTIONS.some((r) => r.value === patch.role) ? patch.role : target.role;
  if (target.id === actor?.uid && role !== "admin") {
    throw inputError("You can't remove your own System Admin role.");
  }
  const group = ROLE_OPTIONS.find((r) => r.value === role)?.group;
  if (group === "barangay" && !String(patch.barangay || "").trim()) {
    throw inputError("Barangay accounts need an assigned barangay.");
  }
  if (group === "ccpo" && !String(patch.station || "").trim()) {
    throw inputError("CCPO accounts need an assigned station.");
  }
  const update = {
    ...(nameChanged ? { ...parts, name: composeFullName(parts) } : {}),
    contactNumber: contact,
    role,
    barangay: String(patch.barangay || "").trim(),
    station: group === "ccpo" ? String(patch.station || "").trim() : target.station || "",
    updatedAt: serverTimestamp(),
    updatedByUid: actor?.uid || null,
  };
  await updateDoc(doc(requireDb(), "users", target.id), update);
  const roleChanged = role !== target.role;
  await audit(roleChanged ? "role_changed" : "account_edited", { ...target, name: update.name || target.name }, actor, {
    detail: roleChanged ? `${target.roleLabel} → ${ROLE_OPTIONS.find((r) => r.value === role)?.label}` : "",
  });
}

/**
 * Suspend / reactivate / approve / reject. A reason is required to suspend or reject.
 * The status is checked at every sign-in (web portals + citizen sign-in) and live sessions
 * of a suspended account are signed out immediately.
 */
export async function setUserStatus(target, status, reason, actor) {
  if (!target?.id) throw inputError("No account selected.");
  if (!ACCOUNT_STATUSES.includes(status)) throw inputError(`Unknown status "${status}".`);
  const why = String(reason || "").trim();
  if ((status === "suspended" || status === "rejected") && !why) {
    throw inputError("Give a reason — it is saved in the audit log.");
  }
  if (target.id === actor?.uid && status !== "active") {
    throw inputError("You can't suspend your own account.");
  }
  await updateDoc(doc(requireDb(), "users", target.id), {
    status,
    statusReason: why,
    statusChangedAt: serverTimestamp(),
    statusChangedByUid: actor?.uid || null,
    statusChangedByName: actor?.name || null,
  });
  const action =
    status === "suspended"
      ? "account_suspended"
      : status === "rejected"
      ? "account_rejected"
      : target.status === "pending"
      ? "account_approved"
      : "account_reactivated";
  await audit(action, target, actor, { reason: why });
}

export const DEFAULT_PLATFORM_SETTINGS = { requireOfficialApproval: false };

export function subscribePlatformSettings(onValue, onError) {
  return onSnapshot(
    doc(requireDb(), "settings", "platform"),
    (snap) => onValue({ ...DEFAULT_PLATFORM_SETTINGS, ...(snap.exists() ? snap.data() : {}) }),
    onError
  );
}

export async function savePlatformSetting(key, value, actor) {
  await setDoc(
    doc(requireDb(), "settings", "platform"),
    { [key]: value, updatedAt: serverTimestamp(), updatedByUid: actor?.uid || null },
    { merge: true }
  );
  await audit("setting_changed", null, actor, { detail: `${key} = ${value}` });
}

/** Collect all Firestore document refs belonging to a user (reports, matches, notifications, announcements). */
async function collectUserDataRefs(database, uid) {
  const refs = [];
  const [reportsSnap, notifSnap, annSnap] = await Promise.all([
    getDocs(query(collection(database, "reports"), where("reportedByUid", "==", uid))).catch(() => ({ docs: [] })),
    getDocs(query(collection(database, "notifications"), where("recipientUid", "==", uid))).catch(() => ({ docs: [] })),
    getDocs(query(collection(database, "announcements"), where("createdByUid", "==", uid))).catch(() => ({ docs: [] })),
  ]);

  let deletedReports = 0;
  let deletedMatches = 0;
  const seenMatchIds = new Set();

  for (const rDoc of reportsSnap.docs) {
    refs.push(rDoc.ref);
    deletedReports += 1;
    const [asMissing, asSighting] = await Promise.all([
      getDocs(query(collection(database, "matches"), where("missingReportId", "==", rDoc.id))).catch(() => ({ docs: [] })),
      getDocs(query(collection(database, "matches"), where("sightingReportId", "==", rDoc.id))).catch(() => ({ docs: [] })),
    ]);
    for (const mDoc of [...asMissing.docs, ...asSighting.docs]) {
      if (!seenMatchIds.has(mDoc.id)) {
        seenMatchIds.add(mDoc.id);
        refs.push(mDoc.ref);
        deletedMatches += 1;
      }
    }
  }

  for (const nDoc of notifSnap.docs) refs.push(nDoc.ref);
  for (const aDoc of annSnap.docs) refs.push(aDoc.ref);

  return {
    refs,
    counts: {
      reports: deletedReports,
      matches: deletedMatches,
      notifications: notifSnap.docs.length,
      announcements: annSnap.docs.length,
    },
  };
}

async function commitDeletesInChunks(database, refs) {
  const unique = [];
  const seen = new Set();
  for (const ref of refs) {
    if (ref?.path && !seen.has(ref.path)) {
      seen.add(ref.path);
      unique.push(ref);
    }
  }
  for (let i = 0; i < unique.length; i += 400) {
    const batch = writeBatch(database);
    for (const ref of unique.slice(i, i + 400)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

/**
 * Permanently delete a single user account and all of its associated Firestore data
 * (reports, linked AI matches, notifications, announcements).
 */
export async function deleteUserAndData(target, reason = "", actor = null) {
  if (!target?.id) throw inputError("No account selected.");
  if (target.id === actor?.uid) {
    throw inputError("You can't delete your own System Admin account.");
  }
  const why = String(reason || "").trim();
  if (!why) throw inputError("Give a reason — it is saved in the audit log.");

  const database = requireDb();
  const { refs, counts } = await collectUserDataRefs(database, target.id);
  refs.push(doc(database, "users", target.id));
  await commitDeletesInChunks(database, refs);

  const summary = [
    counts.reports ? `${counts.reports} report(s)` : null,
    counts.matches ? `${counts.matches} match(es)` : null,
    counts.notifications ? `${counts.notifications} notification(s)` : null,
    counts.announcements ? `${counts.announcements} announcement(s)` : null,
  ]
    .filter(Boolean)
    .join(", ");

  await audit("account_deleted", target, actor, {
    detail: summary ? `Deleted account + ${summary}` : "Deleted account profile",
    reason: why,
  });

  return { deletedUser: target.id, counts };
}

export async function deleteUsersByRole(roleValue, usersList = [], reason = "", actor = null) {
  const roleMeta = ROLE_OPTIONS.find((r) => r.value === roleValue);
  if (!roleMeta) throw inputError("Please select a valid user role.");
  const why = String(reason || "").trim();
  if (!why) throw inputError("Give a reason — it is saved in the audit log.");
  const targets = (usersList || []).filter(
    (u) => u && u.id && u.role === roleValue && u.id !== actor?.uid
  );
  if (targets.length === 0) {
    throw inputError(`No deletable ${roleMeta.label} accounts found.`);
  }
  const database = requireDb();
  const allRefs = [];
  let totalReports = 0;
  let totalMatches = 0;
  for (const u of targets) {
    const { refs, counts } = await collectUserDataRefs(database, u.id);
    allRefs.push(...refs, doc(database, "users", u.id));
    totalReports += counts.reports;
    totalMatches += counts.matches;
  }
  await commitDeletesInChunks(database, allRefs);
  await audit("bulk_users_deleted", null, actor, {
    detail: `${targets.length} ${roleMeta.label} account(s) deleted (${totalReports} report(s), ${totalMatches} match(es))`,
    reason: why,
  });
  return { deleted: targets.length, roleLabel: roleMeta.label, totalReports, totalMatches };
}

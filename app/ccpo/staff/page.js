"use client";

import { useEffect, useState } from "react";
import CCPOShell from "@/components/CCPOShell";
import { useAuth } from "@/components/AuthProvider";
import { createCcpoOfficerAccount, friendlyAuthError, updateStaffCredentials } from "@/lib/auth";
import { formatStation } from "@/lib/ccpoStations";
import { NameFields, ContactInput } from "@/components/ui/PersonFields";
import PasswordInput from "@/components/ui/PasswordInput";
import { EMPTY_NAME, composeFullName, nameParts, validateContact, validateNameParts } from "@/lib/validation";
import {
  deleteCcpoOfficerAccount,
  subscribeCcpoStaff,
  updateCcpoOfficerAccount,
} from "@/lib/liveData";

export default function CCPOStationStaffPage() {
  const { user, profile, role } = useAuth();
  const isCcpoAdmin = role === "ccpo_admin";
  const assignedStation = profile?.station || "";
  const stationShort = formatStation(assignedStation, "CCPO Station").short;

  const [officers, setOfficers] = useState([]);
  const [form, setForm] = useState({
    ...EMPTY_NAME,
    email: "",
    password: "",
    rank: "Police Corporal",
    badgeNumber: "",
    contactNumber: "",
  });
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const actor = user
    ? { uid: user.uid, name: profile?.name || user.displayName || user.email }
    : null;

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  useEffect(() => {
    if (!isCcpoAdmin || !assignedStation) {
      setOfficers([]);
      return undefined;
    }
    return subscribeCcpoStaff(
      assignedStation,
      (rows) => setOfficers(rows),
      () => setOfficers([])
    );
  }, [isCcpoAdmin, assignedStation]);

  async function handleSeedSampleOfficers() {
    if (!isCcpoAdmin || !assignedStation || busy) return;
    setError("");
    setBusy(true);
    const stNum = formatStation(assignedStation, "").number || 1;
    const samples = [
      {
        firstName: "Marco",
        middleName: "Reyes",
        lastName: "Villamor",
        email: `station${stNum}.officer1`,
        password: `officer${stNum}123`,
        rank: "Police Corporal",
        badgeNumber: `PNP-${stNum}011`,
        contactNumber: "09171001001",
      },
      {
        firstName: "Elena",
        middleName: "Cruz",
        lastName: "Bautista",
        email: `station${stNum}.officer2`,
        password: `officer${stNum}123`,
        rank: "Police Staff Sergeant",
        badgeNumber: `PNP-${stNum}022`,
        contactNumber: "09171001002",
      },
      {
        firstName: "Rafael",
        middleName: "Tan",
        lastName: "Mendoza",
        email: `station${stNum}.officer3`,
        password: `officer${stNum}123`,
        rank: "Police Master Sergeant",
        badgeNumber: `PNP-${stNum}033`,
        contactNumber: "09171001003",
      },
    ];
    let created = 0;
    let skipped = 0;
    try {
      for (const s of samples) {
        try {
          await createCcpoOfficerAccount({
            ...s,
            name: composeFullName(s),
            station: assignedStation,
            createdByUid: user?.uid,
            createdByName: actor?.name,
          });
          created += 1;
        } catch (err) {
          if (err?.code === "auth/email-already-in-use") skipped += 1;
          else throw err;
        }
      }
      showToast(
        created > 0
          ? `Added ${created} sample officer account(s) for ${stationShort}${skipped ? ` (${skipped} already existed)` : ""}.`
          : `Sample officers for ${stationShort} already exist.`
      );
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateOfficer(e) {
    e.preventDefault();
    if (!isCcpoAdmin || !assignedStation) return;
    setError("");
    const nameError = validateNameParts(form, { label: "Officer's" });
    if (nameError) {
      setError(nameError);
      return;
    }
    const contactError = validateContact(form.contactNumber, { required: false });
    if (contactError) {
      setError(contactError);
      return;
    }
    if (!form.email.trim() || form.password.length < 6) {
      setError("Provide a username or email and a password of at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      const created = await createCcpoOfficerAccount({
        ...form,
        station: assignedStation,
        createdByUid: user?.uid,
        createdByName: actor?.name,
      });
      setForm({
        ...EMPTY_NAME,
        email: "",
        password: "",
        rank: "Police Corporal",
        badgeNumber: "",
        contactNumber: "",
      });
      showToast(
        `Created officer account for ${composeFullName(form)} (${stationShort}).`
      );
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!isCcpoAdmin || !editing?.uid) return;
    setError("");
    const nameError = validateNameParts(editing, { label: "Officer's" });
    if (nameError) {
      setError(nameError);
      return;
    }
    const contactError = validateContact(editing.contactNumber, { required: false });
    if (contactError) {
      setError(contactError);
      return;
    }
    setBusy(true);
    try {
      const profilePatch = {
        firstName: editing.firstName,
        middleName: editing.middleName,
        lastName: editing.lastName,
        name: composeFullName(editing),
        rank: editing.rank.trim(),
        badgeNumber: editing.badgeNumber.trim(),
        contactNumber: editing.contactNumber.trim(),
        status: editing.status,
      };
      const credRes = await updateStaffCredentials({
        uid: editing.uid,
        oldEmail: editing.originalEmail || "",
        newEmail: editing.email || "",
        newPassword: editing.newPassword || "",
        profilePatch,
      });
      if (!credRes.migrated) {
        await updateCcpoOfficerAccount(editing.uid, profilePatch, actor);
      }
      showToast(
        credRes.migrated
          ? `Updated ${composeFullName(editing)} with new login (${credRes.email}) & password.`
          : credRes.resetEmailSent
          ? `Updated ${composeFullName(editing)} and sent a password reset link to ${credRes.email}.`
          : `Updated account for ${composeFullName(editing)}.`
      );
      setEditing(null);
    } catch (err) {
      setError(friendlyAuthError(err) || "Could not update officer account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteOfficer(member) {
    if (!isCcpoAdmin || member.uid === user?.uid) return;
    if (!window.confirm(`Remove ${member.name || member.email} from ${assignedStation}?`)) {
      return;
    }
    setBusy(true);
    try {
      await deleteCcpoOfficerAccount(member.uid);
      showToast(`Removed ${member.name || member.email} from ${assignedStation}.`);
    } catch {
      setError("Could not delete officer account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <CCPOShell
      requireAdmin
      title={`${stationShort} — Officer Accounts`}
      subtitle="CCPO Station Admin Only · Manage Police Officers for Your Station"
    >
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0B2240] text-white text-xs font-bold px-4 py-3 rounded-xl shadow-lg border border-[#1967D2]">
          ✓ {toast}
        </div>
      )}

      {!isCcpoAdmin ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2 shadow-xs">
          <div className="text-2xl">🔒</div>
          <h2 className="text-base font-extrabold text-[#0B2240]">
            CCPO Station Admin Access Required
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Only a designated CCPO Station Admin can create, edit, suspend, or remove officer
            accounts for this police station.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-[#0B2240]">
                {editing
                  ? `Edit Officer — ${composeFullName(editing)}`
                  : `Create Officer Account (${stationShort})`}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Accounts created here are scoped strictly to {assignedStation} (CCPO Officer role).
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                {error}
              </div>
            )}

            {editing ? (
              <form onSubmit={handleSaveEdit} className="space-y-3">
                <NameFields
                  idPrefix="officer-edit"
                  variant="portal"
                  stacked
                  value={editing}
                  onChange={(parts) => setEditing((prev) => ({ ...prev, ...parts }))}
                />
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username or Official Email
                  </label>
                  <input
                    type="text"
                    value={editing.email || ""}
                    onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                    placeholder="Ex. station4.officer1"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    New Password (optional)
                  </label>
                  <PasswordInput
                    value={editing.newPassword || ""}
                    onChange={(e) => setEditing({ ...editing, newPassword: e.target.value })}
                    placeholder="Leave blank to keep current password (min. 6 chars)"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Rank</label>
                    <input
                      type="text"
                      value={editing.rank}
                      onChange={(e) => setEditing({ ...editing, rank: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Badge Number
                    </label>
                    <input
                      type="text"
                      value={editing.badgeNumber}
                      onChange={(e) => setEditing({ ...editing, badgeNumber: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <ContactInput
                    id="officer-edit-contact"
                    label="Contact Number"
                    variant="portal"
                    value={editing.contactNumber}
                    onChange={(v) => setEditing((prev) => ({ ...prev, contactNumber: v }))}
                  />
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                    <select
                      value={editing.status}
                      onChange={(e) => setEditing({ ...editing, status: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs bg-white"
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 py-2.5 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs cursor-pointer"
                  >
                    Save Changes
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleCreateOfficer} className="space-y-3">
                <NameFields
                  idPrefix="officer-new"
                  variant="portal"
                  stacked
                  value={form}
                  onChange={(parts) => setForm((prev) => ({ ...prev, ...parts }))}
                />
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username or Official Email
                  </label>
                  <input
                    type="text"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="Ex. station4.officer1"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Temporary Password
                  </label>
                  <PasswordInput
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="At least 6 characters"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Rank</label>
                    <input
                      type="text"
                      value={form.rank}
                      onChange={(e) => setForm({ ...form, rank: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Badge #</label>
                    <input
                      type="text"
                      value={form.badgeNumber}
                      onChange={(e) => setForm({ ...form, badgeNumber: e.target.value })}
                      placeholder="Ex. PNP-4021"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    />
                  </div>
                  <ContactInput
                    id="officer-new-contact"
                    label="Contact"
                    variant="portal"
                    value={form.contactNumber}
                    onChange={(v) => setForm((prev) => ({ ...prev, contactNumber: v }))}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] disabled:opacity-60 text-white font-bold text-xs cursor-pointer"
                >
                  {busy ? "Creating Officer..." : `+ Create Station Officer`}
                </button>
              </form>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#0B2240]">
                  Station Personnel ({officers.length})
                </h2>
                <span className="text-[11px] font-semibold text-slate-400">
                  Scoped to {assignedStation}
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleSeedSampleOfficers}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-[11px] font-bold text-[#0B2240] cursor-pointer"
              >
                + Add Sample Officers
              </button>
            </div>

            {officers.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No officer accounts found for {assignedStation} yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {officers.map((member) => {
                  const isSelf = member.uid === user?.uid;
                  const isMemberAdmin = String(member.role || "").toLowerCase().includes("admin");
                  const isSuspended =
                    String(member.status || "").toLowerCase() === "suspended";
                  return (
                    <div
                      key={member.uid}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#0B2240] truncate">
                            {member.name || member.email}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isMemberAdmin
                                ? "bg-blue-50 text-[#1967D2]"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {isMemberAdmin ? "Station Admin" : "Officer"}
                          </span>
                          {isSuspended && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">
                              Suspended
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {member.email} · {member.rank || "Police Officer"}
                          {member.badgeNumber ? ` · #${member.badgeNumber}` : ""}
                        </div>
                      </div>
                      {!isSelf && !isMemberAdmin && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setEditing({
                                uid: member.uid,
                                ...nameParts(member),
                                email: member.email || "",
                                originalEmail: member.email || "",
                                newPassword: "",
                                rank: member.rank || "Police Officer",
                                badgeNumber: member.badgeNumber || "",
                                contactNumber: member.contactNumber || "",
                                status: isSuspended ? "suspended" : "active",
                              })
                            }
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteOfficer(member)}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </CCPOShell>
  );
}

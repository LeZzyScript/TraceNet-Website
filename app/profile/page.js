"use client";

import { useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import { Card, SectionLabel } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { NameFields, ContactInput } from "@/components/ui/PersonFields";
import {
  EMPTY_NAME,
  composeFullName,
  nameParts as profileNameParts,
  validateContact,
  validateNameParts,
} from "@/lib/validation";
import BarangaySelect from "@/components/ui/BarangaySelect";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import {
  changeCitizenPassword,
  friendlyAuthError,
  sendVerificationEmail,
  updateCitizenProfile,
  validateStrongPassword,
} from "@/lib/auth";

const EMERGENCY_HOTLINES = [
  {
    agency: "Cebu City Police Office (CCPO) Command Center",
    number: "(032) 233-6793 / 0917-627-3579",
    badge: "24/7 Police Dispatch",
  },
  {
    agency: "Cebu City Disaster & Emergency Command (C3)",
    number: "911 / 166",
    badge: "Citywide Emergency",
  },
  {
    agency: "Barangay Peace & Order Desk (Cebu City)",
    number: "(032) 261-4021",
    badge: "Barangay Jurisdiction",
  },
  {
    agency: "DSWD Field Office VII — Crisis Intervention Unit",
    number: "(032) 232-9505",
    badge: "Child & Vulnerable Protection",
  },
];

const SAFETY_TIPS = [
  "Provide the clearest, most recent front-facing photo available so the 80% DeepFace (FaceNet 512-d) engine can extract accurate craniofacial landmarks.",
  "Include specific clothing colors, eyewear, scars, or Cebuano/Tagalog/English descriptors to boost the 20% spaCy NLP description similarity score.",
  "Drop an exact map pin on the last-seen location so nearby barangays within 1–5 km receive immediate spatial coordination alerts.",
  "There is NO 24-hour waiting period required to report a missing child, senior citizen, or vulnerable person to your Barangay Desk or CCPO.",
];

export default function CitizenProfilePage() {
  const { user, profile } = useAuth();
  const isSignedIn = Boolean(user && !user.isAnonymous);

  const [nameParts, setNameParts] = useState({ ...EMPTY_NAME });
  const name = composeFullName(nameParts);
  const [email, setEmail] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [barangay, setBarangay] = useState("");
  const [prefs, setPrefs] = useState({
    aiMatchAlerts: true,
    barangayUpdates: true,
    nearbyBroadcasts: true,
    smsFallback: false,
  });
  const [saving, setSaving] = useState(false);
  const [confirmProfileOpen, setConfirmProfileOpen] = useState(false);
  const [savedToast, setSavedToast] = useState("");
  const [profileError, setProfileError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");

  const [sendingVerify, setSendingVerify] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState("");

  useEffect(() => {
    const hasProfileName = profile?.firstName || profile?.lastName || profile?.name;
    setNameParts(profileNameParts(hasProfileName ? profile : { name: user?.displayName || "" }));
    setEmail(user?.email || profile?.email || "");
    setContactNumber(profile?.contactNumber || "");
    setBarangay(profile?.barangay || "");
    if (profile?.notificationPrefs) {
      setPrefs((prev) => ({ ...prev, ...profile.notificationPrefs }));
    }
  }, [user, profile]);

  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const passwordCheck = validateStrongPassword(newPassword);

  function handleSave(e) {
    e.preventDefault();
    if (!isSignedIn || !user?.uid) return;
    setProfileError("");
    setSavedToast("");
    const nameError = validateNameParts(nameParts);
    if (nameError) {
      setProfileError(nameError);
      return;
    }
    const contactError = validateContact(contactNumber, { required: false });
    if (contactError) {
      setProfileError(contactError);
      return;
    }
    setConfirmProfileOpen(true);
  }

  async function handleConfirmProfileSave() {
    if (!isSignedIn || !user?.uid) return;
    setProfileError("");
    setSavedToast("");
    setSaving(true);
    try {
      await updateCitizenProfile(user.uid, {
        ...nameParts,
        contactNumber,
        barangay,
        prefs,
      });
      setConfirmProfileOpen(false);
      setSavedToast("Profile details and notification preferences saved.");
      setTimeout(() => setSavedToast(""), 4000);
    } catch (err) {
      setConfirmProfileOpen(false);
      setProfileError(friendlyAuthError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handlePasswordUpdate(e) {
    e.preventDefault();
    setPasswordError("");
    setPasswordMessage("");
    if (!currentPassword) {
      setPasswordError("Please enter your current password.");
      return;
    }
    if (!passwordCheck.valid) {
      setPasswordError(
        "New password must be at least 8 characters and include uppercase, lowercase, a number, and a symbol."
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    setChangingPassword(true);
    try {
      await changeCitizenPassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMessage("Your password has been updated securely.");
    } catch (err) {
      setPasswordError(friendlyAuthError(err));
    } finally {
      setChangingPassword(false);
    }
  }

  async function handleResendVerification() {
    setVerifyNotice("");
    setSendingVerify(true);
    try {
      await sendVerificationEmail();
      setVerifyNotice("Verification email sent. Please check your inbox and spam folder.");
    } catch (err) {
      setVerifyNotice(friendlyAuthError(err));
    } finally {
      setSendingVerify(false);
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="font-head font-extrabold text-2xl text-navy-900">
            My Profile &amp; Safety Center
          </h1>
          <p className="text-sm text-ink-500 mt-0.5">
            Account settings, security controls, and Cebu City emergency hotlines
          </p>
        </div>

        {savedToast && (
          <div className="rounded-md bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-bold text-emerald-800">
            ✓ {savedToast}
          </div>
        )}

        <Card className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-brand-600 text-white font-head font-extrabold text-xl flex items-center justify-center shadow-sm">
              {isSignedIn ? initials || "👤" : "👤"}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-head font-extrabold text-lg text-navy-900">
                  {isSignedIn ? name || "Citizen Account" : "Guest Account"}
                </h2>
                <span
                  className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full ${
                    isSignedIn
                      ? "bg-brand-100 text-brand-600"
                      : "bg-slate-100 text-ink-500"
                  }`}
                >
                  {isSignedIn ? "Verified Citizen" : "Not Signed In"}
                </span>
                {isSignedIn && (
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full ${
                      user?.emailVerified
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {user?.emailVerified ? "Email Verified" : "Email Unverified"}
                  </span>
                )}
              </div>
              <div className="text-xs text-ink-500 mt-0.5">
                {isSignedIn
                  ? `${email || "No email on file"}${contactNumber ? ` · ${contactNumber}` : ""}`
                  : "Sign in to manage your profile and receive case alerts"}
              </div>
              {isSignedIn && (
                <div className="text-xs text-ink-400 mt-0.5">
                  Home Jurisdiction:{" "}
                  <strong>
                    {barangay ? `Brgy. ${barangay}, Cebu City` : "Not set"}
                  </strong>
                </div>
              )}
            </div>
          </div>
        </Card>

        {!isSignedIn ? (
          <div className="grid md:grid-cols-2 gap-6">
            <Card className="p-6 flex flex-col justify-between gap-5">
              <div>
                <SectionLabel>Account Required</SectionLabel>
                <p className="text-sm text-ink-700 leading-relaxed">
                  You are currently browsing as a guest. Sign in to your TraceNet
                  citizen account to manage your profile, save your home barangay,
                  and receive real-time match alerts.
                </p>
              </div>
              <div className="space-y-2.5">
                <Button href="/sign-in" variant="primary" className="w-full">
                  Log In to Save Profile
                </Button>
                <Button href="/sign-up" variant="secondary" className="w-full">
                  Create Citizen Account
                </Button>
              </div>
            </Card>

            <Card className="p-6 bg-slate-50/70">
              <SectionLabel>Reporting Safety Tips</SectionLabel>
              <ul className="space-y-2 text-xs text-ink-700 list-disc pl-4 leading-relaxed">
                {SAFETY_TIPS.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </Card>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="space-y-6">
              <Card className="p-6">
                <SectionLabel>Personal &amp; Contact Details</SectionLabel>
                <form onSubmit={handleSave} className="space-y-3">
                  <NameFields idPrefix="profile" value={nameParts} onChange={setNameParts} stacked />
                  <Field label="Email Address (Account Login)">
                    <Input
                      type="email"
                      value={email}
                      disabled
                      className="bg-slate-50 text-ink-500 cursor-not-allowed"
                    />
                  </Field>
                  <ContactInput
                    id="profile-contact"
                    label="Mobile Contact Number"
                    value={contactNumber}
                    onChange={setContactNumber}
                  />
                  <Field label="Home Barangay (Cebu City)">
                    <BarangaySelect
                      key={profile?.barangay || "empty"}
                      defaultValue={barangay}
                      onChange={(val) => setBarangay(val)}
                    />
                  </Field>
                  {profileError && (
                    <div className="rounded-md bg-red-50 border border-[#F3C6C6] px-3 py-2 text-xs font-semibold text-danger">
                      {profileError}
                    </div>
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    className="w-full !mt-4"
                    disabled={saving}
                  >
                    {saving ? "Saving Changes..." : "Save Profile Changes"}
                  </Button>
                </form>
              </Card>

              <Card className="p-6">
                <SectionLabel>Account Security &amp; Password</SectionLabel>
                {!user?.emailVerified && (
                  <div className="mb-4 rounded-md bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-2">
                    <div className="font-bold">Email address not verified yet</div>
                    <p className="text-[11px] leading-relaxed">
                      Verify your email address to protect your account and ensure you
                      can recover access if needed.
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={handleResendVerification}
                      disabled={sendingVerify}
                      className="!py-1.5 !px-3 !text-xs"
                    >
                      {sendingVerify ? "Sending..." : "Send Verification Email"}
                    </Button>
                    {verifyNotice && (
                      <div className="text-[11px] font-semibold text-navy-900">
                        {verifyNotice}
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handlePasswordUpdate} className="space-y-3">
                  <Field label="Current Password">
                    <Input
                      type="password"
                      autoComplete="current-password"
                      placeholder="Enter current password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                    />
                  </Field>
                  <Field label="New Password">
                    <Input
                      type="password"
                      autoComplete="new-password"
                      placeholder="Minimum 8 chars with upper, lower, number, symbol"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </Field>
                  {newPassword.length > 0 && (
                    <div className="grid grid-cols-2 gap-1 text-[11px] px-1">
                      <span className={passwordCheck.checks.minLength ? "text-emerald-700 font-semibold" : "text-ink-400"}>
                        {passwordCheck.checks.minLength ? "✓" : "•"} 8+ characters
                      </span>
                      <span className={passwordCheck.checks.hasUpper ? "text-emerald-700 font-semibold" : "text-ink-400"}>
                        {passwordCheck.checks.hasUpper ? "✓" : "•"} Uppercase letter
                      </span>
                      <span className={passwordCheck.checks.hasLower ? "text-emerald-700 font-semibold" : "text-ink-400"}>
                        {passwordCheck.checks.hasLower ? "✓" : "•"} Lowercase letter
                      </span>
                      <span className={passwordCheck.checks.hasNumber ? "text-emerald-700 font-semibold" : "text-ink-400"}>
                        {passwordCheck.checks.hasNumber ? "✓" : "•"} Number
                      </span>
                      <span className={passwordCheck.checks.hasSymbol ? "text-emerald-700 font-semibold" : "text-ink-400"}>
                        {passwordCheck.checks.hasSymbol ? "✓" : "•"} Special symbol
                      </span>
                    </div>
                  )}
                  <Field label="Confirm New Password">
                    <Input
                      type="password"
                      autoComplete="new-password"
                      placeholder="Re-enter new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </Field>
                  {passwordError && (
                    <div className="rounded-md bg-red-50 border border-[#F3C6C6] px-3 py-2 text-xs font-semibold text-danger">
                      {passwordError}
                    </div>
                  )}
                  {passwordMessage && (
                    <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
                      ✓ {passwordMessage}
                    </div>
                  )}
                  <Button
                    type="submit"
                    variant="secondary"
                    className="w-full !mt-2"
                    disabled={changingPassword}
                  >
                    {changingPassword ? "Updating Password..." : "Update Password"}
                  </Button>
                </form>
              </Card>
            </div>

            <div className="space-y-6">
              <Card className="p-6">
                <SectionLabel>Alert &amp; Notification Toggles</SectionLabel>
                <div className="space-y-3 text-xs">
                  {[
                    {
                      key: "aiMatchAlerts",
                      title: "80/20 AI Match Alerts",
                      desc: "Immediate push/web alert when a high-confidence facial + text match is found",
                    },
                    {
                      key: "barangayUpdates",
                      title: "Barangay & CCPO Status Updates",
                      desc: "Notify when your report is verified, escalated, or resolved",
                    },
                    {
                      key: "nearbyBroadcasts",
                      title: "Nearby Missing Person Advisories (5 km)",
                      desc: "Community sighting alerts within your Cebu City barangay radius",
                    },
                    {
                      key: "smsFallback",
                      title: "SMS Fallback Notifications",
                      desc: "Send critical match alerts to your registered mobile number",
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-start justify-between gap-3 py-2 border-b border-dashed border-line last:border-none cursor-pointer"
                    >
                      <div>
                        <div className="font-bold text-navy-900">{item.title}</div>
                        <div className="text-[11px] text-ink-400">{item.desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={prefs[item.key]}
                        onChange={() =>
                          setPrefs((p) => ({ ...p, [item.key]: !p[item.key] }))
                        }
                        className="mt-1 h-4 w-4 rounded border-line text-brand-600"
                      />
                    </label>
                  ))}
                </div>
              </Card>

              <Card className="p-6 bg-slate-50/70">
                <SectionLabel>Reporting Safety Tips</SectionLabel>
                <ul className="space-y-2 text-xs text-ink-700 list-disc pl-4 leading-relaxed">
                  {SAFETY_TIPS.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        )}

        <Card className="p-6">
          <SectionLabel>Cebu City Emergency Hotlines &amp; Coordination Desks</SectionLabel>
          <div className="grid sm:grid-cols-2 gap-3">
            {EMERGENCY_HOTLINES.map((h) => (
              <div
                key={h.agency}
                className="p-3.5 rounded-lg border border-line bg-paper flex items-center justify-between gap-3"
              >
                <div>
                  <span className="inline-block text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-brand-100 text-brand-600 mb-1">
                    {h.badge}
                  </span>
                  <div className="text-xs font-bold text-navy-900">{h.agency}</div>
                  <div className="text-xs font-mono font-extrabold text-[#0E8FA3] mt-0.5">
                    📞 {h.number}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {confirmProfileOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-line shadow-xl space-y-4">
            <div>
              <h3 className="font-head font-extrabold text-base text-navy-900">
                Confirm Profile Changes
              </h3>
              <p className="text-xs text-ink-500 mt-0.5">
                Please confirm your updated contact details before saving.
              </p>
            </div>
            <div className="rounded-lg border border-line bg-paper p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Name</span>
                <span className="font-bold text-navy-900 text-right">{name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Contact Number</span>
                <span className="font-bold text-navy-900">{contactNumber.trim() || "Not set"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Home Barangay</span>
                <span className="font-bold text-navy-900">
                  {barangay.trim() ? `Brgy. ${barangay.trim()}` : "Not set"}
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmProfileOpen(false)}
                disabled={saving}
                className="px-4 py-2 rounded-md border border-line text-xs font-bold text-ink-600 cursor-pointer"
              >
                Edit Again
              </button>
              <button
                type="button"
                onClick={handleConfirmProfileSave}
                disabled={saving}
                className="px-4 py-2 rounded-md bg-brand-600 text-white text-xs font-bold cursor-pointer"
              >
                {saving ? "Saving..." : "Confirm & Save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}

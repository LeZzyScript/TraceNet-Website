"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { Field, Input, Select } from "@/components/ui/Input";
import BarangaySelect, { CEBU_CITY_BARANGAYS } from "@/components/ui/BarangaySelect";
import Button from "@/components/ui/Button";
import { isFirebaseConfigured } from "@/lib/firebase";
import {
  friendlyAuthError,
  isValidAlphaName,
  isValidContactDigits,
  registerCitizen,
  sanitizeAlphaName,
  sanitizeContactDigits,
  validateStrongPassword,
} from "@/lib/auth";

export default function SignUpPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [barangay, setBarangay] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const passwordCheck = validateStrongPassword(password);

  async function handleCreateAccount(e) {
    e.preventDefault();
    setError("");
    if (!name.trim() || !email.trim() || !contactNumber.trim() || !barangay.trim() || !password) {
      setError("Please fill in all required fields, including your barangay.");
      return;
    }
    if (!isValidAlphaName(name)) {
      setError("Full name must contain alphabetical letters only.");
      return;
    }
    if (!isValidContactDigits(contactNumber)) {
      setError("Contact number must contain digits only (up to 13 digits).");
      return;
    }
    const matchedBrgy = CEBU_CITY_BARANGAYS.find(
      (b) => b.toLowerCase() === barangay.trim().toLowerCase()
    );
    if (!matchedBrgy) {
      setError("Please select a valid Cebu City barangay from the autofill suggestions.");
      return;
    }
    if (!passwordCheck.valid) {
      setError(
        "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character."
      );
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (!privacyConsent) {
      setError("Please agree to the Data Privacy Act (RA 10173) consent notice to continue.");
      return;
    }

    if (isFirebaseConfigured) {
      setSubmitting(true);
      try {
        await registerCitizen({
          name: name.trim(),
          email,
          contactNumber,
          barangay: matchedBrgy,
          password,
        });
        router.push("/dashboard");
      } catch (err) {
        setError(friendlyAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setError("Authentication service is not configured on this deployment yet.");
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-paper px-6 py-16">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <Image src="/logo-icon.png" alt="TraceNet" width={52} height={52} className="rounded-2xl shadow-card" />
          <h1 className="font-head font-extrabold text-2xl text-navy-900 mt-4">
            Create your account
          </h1>
          <p className="text-sm text-ink-500 mt-1">Report and track missing person cases</p>
        </div>

        <form onSubmit={handleCreateAccount} className="bg-white border border-line rounded-lg shadow-card p-8">
          <Field label="Full name">
            <Input
              placeholder="Enter your full name (letters only)"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(sanitizeAlphaName(e.target.value))}
            />
          </Field>
          <Field label="Email address">
            <Input
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Contact number">
            <Input
              type="tel"
              inputMode="numeric"
              maxLength={13}
              placeholder="Up to 13 digits (e.g. 09171234567 or 639171234567)"
              autoComplete="tel"
              value={contactNumber}
              onChange={(e) => setContactNumber(sanitizeContactDigits(e.target.value))}
            />
          </Field>
          <Field label="Barangay of residence">
            <BarangaySelect
              value={barangay}
              placeholder="Start typing a barangay..."
              onChange={setBarangay}
            />
          </Field>
          <Field label="Role">
            <Select defaultValue="citizen" disabled>
              <option value="citizen">Citizen / Family member</option>
            </Select>
          </Field>
          <Field label="Password">
            <Input
              type="password"
              placeholder="Minimum 8 chars with upper, lower, number, symbol"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {password.length > 0 && (
            <div className="grid grid-cols-2 gap-1 text-[11px] -mt-2 mb-3 px-1">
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
          <Field label="Confirm password">
            <Input
              type="password"
              placeholder="Re-enter your password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </Field>

          <label className="flex items-start gap-2.5 mb-4 text-xs text-ink-600 cursor-pointer leading-relaxed">
            <input
              type="checkbox"
              checked={privacyConsent}
              onChange={(e) => setPrivacyConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-line text-brand-600 shrink-0"
            />
            <span>
              I consent to the processing of my account and report information strictly
              for missing-person identification and coordination under the{" "}
              <strong>Data Privacy Act of 2012 (RA 10173)</strong>.
            </span>
          </label>

          {error && (
            <div className="bg-red-50 border border-[#F3C6C6] text-danger text-xs font-semibold rounded-md px-3.5 py-2.5 mb-2">
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            className="w-full mt-2"
            disabled={submitting}
          >
            {submitting ? "Creating account…" : "Create account"}
          </Button>

          <p className="text-center text-xs text-ink-400 mt-5 leading-relaxed">
            A verification email will be sent after sign-up to protect your account.
          </p>
        </form>

        <p className="text-center text-sm text-ink-700 mt-6">
          Already have an account?{" "}
          <Link href="/sign-in" className="link-inline">Sign in</Link>
        </p>
        <p className="text-center text-xs text-ink-400 mt-3">
          <Link href="/" className="hover:text-ink-700">← Back to Home</Link>
        </p>
      </div>
    </main>
  );
}

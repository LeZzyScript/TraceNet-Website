"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { isFirebaseConfigured } from "@/lib/firebase";
import { requestPasswordReset } from "@/lib/auth";
import { Field, Input } from "@/components/ui/Input";
import Button from "@/components/ui/Button";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  async function handleResetRequest(e) {
    e.preventDefault();
    setError("");
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please enter a valid registered email address.");
      return;
    }
    if (!isFirebaseConfigured) {
      setError("Password reset is unavailable because authentication is not configured yet.");
      return;
    }
    setLoading(true);
    try {
      await requestPasswordReset(cleanEmail);
    } catch {
    } finally {
      setLoading(false);
      setSubmitted(true);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-paper px-6 py-16">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-6">
          <Image
            src="/logo-icon.png"
            alt="TraceNet"
            width={52}
            height={52}
            className="rounded-2xl shadow-card"
          />
          <h1 className="font-head font-extrabold text-2xl text-navy-900 mt-4">
            {submitted ? "Check Your Email" : "Reset Password"}
          </h1>
          <p className="text-sm text-ink-500 mt-1 text-center">
            {submitted
              ? "Password recovery instructions have been processed"
              : "Enter your registered email address to receive a secure password reset link"}
          </p>
        </div>

        <div className="bg-white border border-line rounded-lg shadow-card p-8">
          {!submitted ? (
            <form onSubmit={handleResetRequest} className="space-y-4">
              <div className="w-14 h-14 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center text-2xl mx-auto mb-2">
                🔑
              </div>

              <Field label="Registered Email Address">
                <Input
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </Field>

              {error && (
                <div className="bg-red-50 border border-[#F3C6C6] text-danger text-xs font-semibold rounded-md px-3.5 py-2.5">
                  {error}
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={loading}
              >
                {loading ? "Sending Reset Link..." : "Send Password Reset Link"}
              </Button>
            </form>
          ) : (
            <div className="text-center space-y-4 py-2">
              <div className="w-14 h-14 rounded-full bg-emerald-100 text-success flex items-center justify-center text-2xl mx-auto">
                ✓
              </div>
              <p className="text-sm text-ink-700 leading-relaxed">
                If an account exists for <strong>{email.trim()}</strong>, a secure
                password reset link has been sent. Please check your inbox and spam
                folder.
              </p>
              <Button href="/sign-in" variant="primary" className="w-full">
                Return to Sign In
              </Button>
            </div>
          )}
        </div>

        <p className="text-center text-xs text-ink-400 mt-5">
          <Link href="/sign-in" className="hover:text-ink-700 font-semibold">
            ← Back to Sign In
          </Link>
        </p>
      </div>
    </main>
  );
}

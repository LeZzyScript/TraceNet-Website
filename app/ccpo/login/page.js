"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { isFirebaseConfigured } from "@/lib/firebase";
import { friendlyAuthError, portalHomeForRole, signInForPortal } from "@/lib/auth";
import PasswordInput from "@/components/ui/PasswordInput";

export default function CCPOLoginPage() {
  const router = useRouter();
  const { user, role, loading: authLoading } = useAuth();
  const [badgeEmail, setBadgeEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (authLoading || !user) return;
    if (["ccpo_admin", "ccpo_officer", "admin"].includes(role)) {
      router.replace(portalHomeForRole(role));
    }
  }, [authLoading, user, role, router]);

  async function handleCommandSignIn(e) {
    e.preventDefault();
    setError("");
    if (!isFirebaseConfigured) {
      setError(
        "Firebase is not configured on this deployment. Add NEXT_PUBLIC_FIREBASE_* environment variables in Vercel Project Settings and redeploy to sign in."
      );
      return;
    }
    setSubmitting(true);
    try {
      const result = await signInForPortal(badgeEmail, password, "ccpo");
      router.push(portalHomeForRole(result.role));
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-[#081A33] via-[#0B2240] to-[#123463] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[420px] bg-white rounded-2xl shadow-2xl overflow-hidden border border-white/15">
        <div className="bg-[#0B2240] px-8 pt-7 pb-6 text-center relative overflow-hidden">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1967D2]/25 border border-[#1967D2]/50 text-[10px] font-bold uppercase tracking-widest text-sky-200 mb-4">
            <span>🛡️</span> Cebu City Police Office · Command
          </div>
          <div className="flex items-center justify-center gap-3">
            <Image
              src="/logo-icon.png"
              alt="TraceNet"
              width={40}
              height={40}
              className="rounded-xl ring-2 ring-white/20 shadow-md"
            />
            <div className="text-left">
              <h1 className="font-head font-extrabold text-lg text-white leading-tight">
                CCPO Command Portal
              </h1>
              <p className="text-[11px] text-sky-200/80">
                Station Admins &amp; Investigating Officers
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleCommandSignIn} className="px-7 pt-6 pb-7 space-y-4">
          {!isFirebaseConfigured && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] font-semibold text-amber-900 leading-relaxed">
              Firebase authentication is not configured on this deployment yet. Add{" "}
              <code className="font-mono">NEXT_PUBLIC_FIREBASE_*</code> in Vercel Project Settings
              and redeploy.
            </div>
          )}

          <div>
            <label
              htmlFor="ccpo-login-id"
              className="block text-xs font-bold text-[#0B2240] mb-1.5"
            >
              Badge Username or Email
            </label>
            <input
              id="ccpo-login-id"
              type="text"
              autoComplete="username"
              value={badgeEmail}
              onChange={(e) => setBadgeEmail(e.target.value)}
              placeholder="Enter your username or email"
              className="w-full px-3.5 py-2.5 text-sm sm:text-xs text-[#0B2240] bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1967D2]/25 focus:border-[#1967D2] transition-all"
              required
            />
          </div>

          <div>
            <label
              htmlFor="ccpo-login-pw"
              className="block text-xs font-bold text-[#0B2240] mb-1.5"
            >
              Password
            </label>
            <PasswordInput
              id="ccpo-login-pw"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full px-3.5 py-2.5 text-sm sm:text-xs text-[#0B2240] bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1967D2]/25 focus:border-[#1967D2] transition-all"
              required
            />
          </div>

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[11px] font-semibold text-rose-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-[#1967D2] hover:bg-[#1454B0] disabled:opacity-60 text-white font-bold text-xs py-3 rounded-xl shadow-sm transition-colors cursor-pointer"
          >
            {submitting ? "Signing in…" : "Sign In to CCPO Command"}
          </button>

          <div className="pt-3 border-t border-slate-100 text-center space-y-1">
            <p className="text-[11px] text-slate-500">
              Need a station officer account? Contact your CCPO Station Admin.
            </p>
            <p className="text-[10px] text-slate-400">
              Unauthorized access is prohibited and monitored under RA 10173.
            </p>
          </div>
        </form>
      </div>

      <div className="mt-6 text-center">
        <Link
          href="/"
          className="text-xs font-semibold text-white/70 hover:text-white transition-colors"
        >
          ← Return to TraceNet Home
        </Link>
      </div>
    </main>
  );
}

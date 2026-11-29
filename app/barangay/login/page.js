"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { isFirebaseConfigured } from "@/lib/firebase";
import { friendlyAuthError, signInForPortal } from "@/lib/auth";

export default function BarangayLoginPage() {
  const router = useRouter();
  const { user, role, loading: authLoading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (authLoading || !user) return;
    if (role === "barangay_admin") {
      router.replace("/barangay/admin");
    } else if (role === "barangay_official") {
      router.replace("/barangay/dashboard");
    }
  }, [authLoading, user, role, router]);

  async function handleLogin(e) {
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
      const result = await signInForPortal(email, password, "barangay");
      router.push(result.role === "barangay_admin" ? "/barangay/admin" : "/barangay/dashboard");
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#EEF2F7] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-white rounded-xl shadow-xl overflow-hidden border border-[#E2E8F0]">
        <div className="pt-8 pb-5 px-8 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] mx-auto mb-3 flex items-center justify-center">
            <svg className="w-6 h-6 text-[#1967D2]" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" />
            </svg>
          </div>
          <h1 className="text-[#0B2240] font-bold text-base tracking-tight">
            Barangay Official &amp; Admin Portal
          </h1>
          <p className="text-[#64748B] text-[11px] mt-1">
            Barangay Admins open the Admin Console · Desk Workers open the Worker Portal
          </p>
        </div>

        <form onSubmit={handleLogin} className="px-7 pb-7 space-y-4">
          {!isFirebaseConfigured && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] font-semibold text-amber-900 leading-relaxed">
              Firebase authentication is not configured on this deployment yet. Add the{" "}
              <code className="font-mono">NEXT_PUBLIC_FIREBASE_*</code> environment variables in
              Vercel Project Settings and redeploy.
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
              Official Username or Email
            </label>
            <input
              type="text"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Ex. labangon.admin or labangon.admin@tracenet.cebu.gov.ph"
              className="w-full px-3.5 py-2.5 text-xs text-[#1E293B] bg-[#F8FAFC] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1967D2]"
              required
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs text-[#1E293B] bg-[#F8FAFC] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1967D2]"
              required
            />
          </div>

          <div className="pt-1">
            {error && (
              <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-[#1967D2] hover:bg-[#1557B0] disabled:opacity-60 text-white font-bold text-xs py-3 rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              {submitting ? "Signing in…" : "Sign In to Barangay Portal"}
            </button>
            <p className="mt-3 text-center text-[11px] text-slate-400">
              Need a desk worker account? Contact your Barangay Admin.
            </p>
          </div>
        </form>
      </div>

      <div className="mt-5 text-center">
        <Link href="/" className="text-xs font-semibold text-slate-500 hover:text-[#0B2240] transition-colors">
          ← Return to TraceNet Home
        </Link>
      </div>
    </div>
  );
}

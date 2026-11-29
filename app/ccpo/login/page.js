"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { isFirebaseConfigured } from "@/lib/firebase";
import { friendlyAuthError, signInForPortal } from "@/lib/auth";

export default function CCPOLoginPage() {
  const router = useRouter();
  const { user, role, loading: authLoading } = useAuth();
  const [badgeEmail, setBadgeEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (authLoading || !user) return;
    if (role === "ccpo_admin") {
      router.replace("/ccpo/admin");
    } else if (role === "ccpo_officer") {
      router.replace("/ccpo/dashboard");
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
      router.push(result.role === "ccpo_admin" ? "/ccpo/admin" : "/ccpo/dashboard");
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#0E2646] px-4 py-12">
      <div className="w-full max-w-[390px] bg-white rounded-xl shadow-2xl overflow-hidden border border-white/10">
        <div className="bg-[#122E54] py-6 flex items-center justify-center">
          <div className="w-12 h-12 rounded-xl bg-[#1967D2] border border-white/20 flex items-center justify-center shadow-md">
            <span className="text-white text-xl">🛡️</span>
          </div>
        </div>

        <div className="px-7 pt-5 pb-6">
          <div className="text-center mb-5">
            <h1 className="font-head font-extrabold text-base text-[#0B2240]">
              TraceNet CCPO Portal
            </h1>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Station Admins open the Admin Console · Officers open the Officer Dashboard
            </p>
          </div>

          <form onSubmit={handleCommandSignIn} className="space-y-3.5">
            {!isFirebaseConfigured && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900 leading-relaxed">
                Firebase authentication is not configured on this deployment yet. Add{" "}
                <code className="font-mono">NEXT_PUBLIC_FIREBASE_*</code> in Vercel Project Settings
                and redeploy.
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Badge Username or Email
              </label>
              <input
                type="text"
                value={badgeEmail}
                onChange={(e) => setBadgeEmail(e.target.value)}
                placeholder="Ex. station4.admin or email@tracenet.cebu.gov.ph"
                className="w-full px-3 py-2 text-xs text-[#0B2240] bg-[#F8FAFC] border border-slate-200 rounded-md focus:outline-none focus:border-[#1967D2]"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-xs text-[#0B2240] bg-[#F8FAFC] border border-slate-200 rounded-md focus:outline-none focus:border-[#1967D2]"
                required
              />
            </div>

            <div className="pt-2">
              {error && (
                <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-full bg-[#1967D2] hover:bg-[#1454B0] disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                {submitting ? "Signing in…" : "Sign In to Command"}
              </button>
              <p className="mt-3 text-center text-[11px] text-slate-400">
                Need a station officer account? Contact your CCPO Station Admin.
              </p>
            </div>
          </form>

          <p className="text-[10px] text-slate-400 text-center mt-4">
            Unauthorized access is prohibited and monitored
          </p>
        </div>
      </div>

      <div className="fixed bottom-4 left-0 right-0 text-center">
        <Link href="/" className="text-xs text-white/50 hover:text-white transition-colors">
          ← Return to TraceNet Home
        </Link>
      </div>
    </main>
  );
}

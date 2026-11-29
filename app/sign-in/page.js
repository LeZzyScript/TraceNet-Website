"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { Field, Input } from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { isFirebaseConfigured } from "@/lib/firebase";
import { friendlyAuthError, signInCitizen } from "@/lib/auth";

const LOGIN_GUARD_KEY = "tracenet_citizen_login_guard";
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 60_000;

function readLoginGuard() {
  if (typeof window === "undefined") return { attempts: 0, lockedUntil: 0 };
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(LOGIN_GUARD_KEY) || "{}");
    return {
      attempts: Number(parsed.attempts || 0),
      lockedUntil: Number(parsed.lockedUntil || 0),
    };
  } catch {
    return { attempts: 0, lockedUntil: 0 };
  }
}

function writeLoginGuard(state) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(LOGIN_GUARD_KEY, JSON.stringify(state));
  } catch {
  }
}

function safeNextPath(raw) {
  if (!raw || typeof raw !== "string") return "/dashboard";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  return raw;
}

function SignInInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextRaw = searchParams.get("next");
  const nextDest = safeNextPath(nextRaw);

  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    function syncLockout() {
      const guard = readLoginGuard();
      const remaining = Math.ceil((guard.lockedUntil - Date.now()) / 1000);
      setLockSeconds(remaining > 0 ? remaining : 0);
    }
    syncLockout();
    const timer = setInterval(syncLockout, 1000);
    return () => clearInterval(timer);
  }, []);

  async function handleSignIn(e) {
    e.preventDefault();
    setError("");

    const guard = readLoginGuard();
    if (guard.lockedUntil > Date.now()) {
      const secs = Math.ceil((guard.lockedUntil - Date.now()) / 1000);
      setLockSeconds(secs);
      setError(`Too many failed sign-in attempts. Please wait ${secs}s before trying again.`);
      return;
    }

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }

    if (!isFirebaseConfigured) {
      setError("Authentication service is not configured on this deployment yet.");
      return;
    }

    setSubmitting(true);
    try {
      await signInCitizen(email, password);
      writeLoginGuard({ attempts: 0, lockedUntil: 0 });
      router.push(nextDest);
    } catch (err) {
      const nextAttempts = guard.attempts + 1;
      if (nextAttempts >= MAX_ATTEMPTS) {
        const lockedUntil = Date.now() + LOCKOUT_MS;
        writeLoginGuard({ attempts: 0, lockedUntil });
        setLockSeconds(Math.ceil(LOCKOUT_MS / 1000));
        setError("Too many failed sign-in attempts. Please wait 60 seconds before trying again.");
      } else {
        writeLoginGuard({ attempts: nextAttempts, lockedUntil: 0 });
        setError(friendlyAuthError(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-paper px-6 py-16">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <Image src="/logo-icon.png" alt="TraceNet" width={52} height={52} className="rounded-2xl shadow-card" />
          <h1 className="font-head font-extrabold text-2xl text-navy-900 mt-4">
            Welcome back
          </h1>
          <p className="text-sm text-ink-500 mt-1">Sign in to TraceNet</p>
        </div>

        {nextRaw && (
          <div className="mb-4 rounded-md border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-navy-900 text-center">
            Please sign in with your citizen account to continue.
          </div>
        )}

        <form onSubmit={handleSignIn} className="bg-white border border-line rounded-lg shadow-card p-8">
          <Field label="Email address">
            <Input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <div className="text-right -mt-2 mb-5">
            <Link href="/forgot-password" className="link-inline text-xs">
              Forgot password?
            </Link>
          </div>

          {error && (
            <div className="bg-red-50 border border-[#F3C6C6] text-danger text-xs font-semibold rounded-md px-3.5 py-2.5 mb-4">
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={submitting || lockSeconds > 0}
          >
            {lockSeconds > 0
              ? `Locked (${lockSeconds}s)`
              : submitting
              ? "Signing in…"
              : "Sign in"}
          </Button>
        </form>

        <p className="text-center text-sm text-ink-700 mt-6">
          Don&rsquo;t have an account?{" "}
          <Link href="/sign-up" className="link-inline">Create one</Link>
        </p>
        <p className="text-center text-xs text-ink-400 mt-3">
          <Link href="/report-found" className="hover:text-ink-700">
            Reporting a found person sighting without an account? Continue as Guest →
          </Link>
        </p>
        <p className="text-center text-xs text-ink-400 mt-2">
          <Link href="/" className="hover:text-ink-700">← Back to Home</Link>
        </p>
      </div>
    </main>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-paper text-sm text-ink-500">Loading...</div>}>
      <SignInInner />
    </Suspense>
  );
}

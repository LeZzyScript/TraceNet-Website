"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { signOutUser } from "@/lib/auth";

const nav = [
  { href: "/dashboard", label: "Dashboard", icon: "⌂", requiresAuth: true },
  { href: "/cases", label: "My Cases", icon: "🗂", requiresAuth: true },
  { href: "/map", label: "Sightings Map", icon: "🗺️", requiresAuth: false },
  { href: "/alerts", label: "Alerts", icon: "🔔", requiresAuth: true },
  { href: "/profile", label: "Profile", icon: "👤", requiresAuth: false },
];

const PROTECTED_CITIZEN_PATHS = [
  "/dashboard",
  "/cases",
  "/alerts",
  "/report-missing",
  "/match-alert",
];

export default function DashboardShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile, loading: authLoading } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isSignedIn = Boolean(user && !user.isAnonymous);
  const isProtectedPath = PROTECTED_CITIZEN_PATHS.includes(pathname);

  useEffect(() => {
    if (!authLoading && isProtectedPath && !isSignedIn) {
      const next = encodeURIComponent(pathname || "/dashboard");
      router.replace(`/sign-in?next=${next}`);
    }
  }, [authLoading, isProtectedPath, isSignedIn, pathname, router]);

  if (isProtectedPath && (authLoading || !isSignedIn)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-paper px-6">
        <div className="text-center space-y-2">
          <div className="text-sm font-semibold text-navy-900">
            {authLoading ? "Checking your session..." : "Redirecting to sign in..."}
          </div>
          <div className="text-xs text-ink-500">
            Please sign in with your citizen account to access this page.
          </div>
        </div>
      </div>
    );
  }

  const displayName = isSignedIn
    ? profile?.name || user?.displayName || user?.email || "Citizen"
    : "Guest";
  const firstName = isSignedIn ? displayName.split(" ")[0] : null;
  const barangaySubtitle = isSignedIn
    ? profile?.barangay
      ? `Brgy. ${profile.barangay}`
      : "Cebu City"
    : "Guest session";

  async function handleLogout() {
    try {
      await signOutUser();
    } catch {
    }
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("tracenet_demo_account");
    }
    router.push("/sign-in");
  }

  return (
    <div className="min-h-screen flex bg-paper pb-16 md:pb-0">
      <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 md:z-20 w-64 h-screen flex-col bg-navy-950 text-white/80 shrink-0">
        <Link href="/" className="flex items-center gap-2.5 px-6 h-[72px] border-b border-white/10 shrink-0">
          <Image src="/logo-icon.png" alt="TraceNet" width={30} height={30} className="rounded-[8px]" />
          <span className="font-head font-extrabold text-white text-base">TraceNet</span>
        </Link>
        <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
          {nav.map((item) => {
            const active = pathname === item.href;
            const locked = item.requiresAuth && !isSignedIn;
            return (
              <Link
                key={item.href}
                href={locked ? `/sign-in?next=${encodeURIComponent(item.href)}` : item.href}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-md text-sm font-semibold transition-colors ${
                  active
                    ? "bg-brand-600 text-white"
                    : locked
                    ? "hover:bg-white/5 text-white/45"
                    : "hover:bg-white/5 text-white/75"
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="w-5 text-center shrink-0 inline-flex items-center justify-center text-base leading-none">
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </span>
                {locked && (
                  <span className="text-[10px] opacity-70" title="Sign in required">
                    🔒
                  </span>
                )}
              </Link>
            );
          })}
          {!isSignedIn && (
            <div className="pt-4 mt-4 border-t border-white/10">
              <Link
                href="/report-found"
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-md text-sm font-semibold transition-colors ${
                  pathname === "/report-found"
                    ? "bg-teal-600 text-white"
                    : "bg-white/5 hover:bg-white/10 text-teal-300"
                }`}
              >
                <span className="w-5 text-center shrink-0 inline-flex items-center justify-center text-base leading-none">
                  🧭
                </span>
                <span>Report Found</span>
              </Link>
            </div>
          )}
        </nav>
        <div className="px-6 py-5 border-t border-white/10 shrink-0">
          <div className="text-xs text-white/40 mb-3">
            {displayName}
            <br />
            {barangaySubtitle}
          </div>
          {isSignedIn ? (
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-2 text-xs font-semibold text-white/60 hover:text-white transition-colors cursor-pointer"
            >
              <span>↩</span> Log out
            </button>
          ) : (
            <Link
              href="/sign-in"
              className="flex items-center gap-2 text-xs font-semibold text-white/70 hover:text-white transition-colors"
            >
              <span>→</span> Sign in
            </Link>
          )}
        </div>
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-navy-950 text-white flex flex-col z-10 shadow-2xl">
            <div className="flex items-center justify-between px-5 h-16 border-b border-white/10">
              <Link
                href="/"
                onClick={() => setDrawerOpen(false)}
                className="flex items-center gap-2.5"
              >
                <Image src="/logo-icon.png" alt="TraceNet" width={28} height={28} className="rounded-[8px]" />
                <span className="font-head font-extrabold text-white text-base">TraceNet</span>
              </Link>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="w-8 h-8 rounded-md bg-white/10 text-white text-sm"
              >
                ✕
              </button>
            </div>
            <nav className="flex-1 px-4 py-5 space-y-1">
              {nav.map((item) => {
                const active = pathname === item.href;
                const locked = item.requiresAuth && !isSignedIn;
                return (
                  <Link
                    key={item.href}
                    href={locked ? `/sign-in?next=${encodeURIComponent(item.href)}` : item.href}
                    onClick={() => setDrawerOpen(false)}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-md text-sm font-semibold ${
                      active
                        ? "bg-brand-600 text-white"
                        : locked
                        ? "text-white/45 hover:bg-white/5"
                        : "text-white/75 hover:bg-white/5"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <span className="w-5 text-center shrink-0 inline-flex items-center justify-center text-base leading-none">
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </span>
                    {locked && <span className="text-[10px] opacity-70">🔒</span>}
                  </Link>
                );
              })}
              {!isSignedIn && (
                <Link
                  href="/report-found"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-md text-sm font-semibold text-teal-300 bg-white/5 hover:bg-white/10 mt-3"
                >
                  <span className="w-5 text-center shrink-0 inline-flex items-center justify-center text-base leading-none">
                    🧭
                  </span>
                  <span>Report Found</span>
                </Link>
              )}
            </nav>
            <div className="px-5 py-4 border-t border-white/10">
              {isSignedIn ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-semibold text-white/70 hover:text-white"
                >
                  ↩ Log out ({firstName})
                </button>
              ) : (
                <Link
                  href="/sign-in"
                  onClick={() => setDrawerOpen(false)}
                  className="text-xs font-semibold text-white/70 hover:text-white"
                >
                  → Sign in
                </Link>
              )}
            </div>
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 md:pl-64">
        <header className="h-[72px] px-5 md:px-10 border-b border-line bg-white sticky top-0 z-10 flex items-center">
          <div className="w-full max-w-5xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-2.5 md:hidden">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="w-9 h-9 rounded-md border border-line flex items-center justify-center text-navy-900 font-bold"
                aria-label="Open menu"
              >
                ☰
              </button>
              <Link href="/" className="flex items-center gap-2">
                <Image src="/logo-icon.png" alt="TraceNet" width={28} height={28} className="rounded-[8px]" />
                <span className="font-head font-extrabold text-navy-900">TraceNet</span>
              </Link>
            </div>
            <div className="hidden md:block font-head font-bold text-navy-900">
              {isSignedIn ? `Welcome back, ${firstName}` : "TraceNet Citizen Portal"}
            </div>
            <div className="flex items-center gap-3">
              {isSignedIn ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="hidden sm:inline-flex text-xs font-semibold text-ink-500 hover:text-ink-900 cursor-pointer"
                >
                  Log out
                </button>
              ) : (
                <Link
                  href="/sign-in"
                  className="hidden sm:inline-flex text-xs font-semibold text-brand-600 hover:text-navy-900"
                >
                  Sign in
                </Link>
              )}
              <Link
                href="/profile"
                className="w-9 h-9 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center text-sm hover:ring-2 hover:ring-brand-600/30 transition-all"
                title={isSignedIn ? "My Profile" : "Profile & Safety Center"}
              >
                👤
              </Link>
            </div>
          </div>
        </header>
        <main className="flex-1 px-4 sm:px-6 md:px-10 py-6 md:py-8">
          <div className="w-full max-w-5xl mx-auto">{children}</div>
        </main>
      </div>

      <nav className="md:hidden fixed bottom-0 inset-x-0 h-14 bg-white border-t border-line flex items-center justify-around z-30">
        {nav.map((item) => {
          const active = pathname === item.href;
          const locked = item.requiresAuth && !isSignedIn;
          return (
            <Link
              key={item.href}
              href={locked ? `/sign-in?next=${encodeURIComponent(item.href)}` : item.href}
              className={`flex flex-col items-center justify-center text-[10px] font-bold py-1 px-2 ${
                active ? "text-brand-600" : locked ? "text-ink-300" : "text-ink-400"
              }`}
            >
              <span className="text-base leading-none mb-0.5">{item.icon}</span>
              <span>{item.label.replace("Sightings ", "")}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

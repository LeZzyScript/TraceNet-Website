"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { signOutUser } from "@/lib/auth";
import { formatStation } from "@/lib/ccpoStations";

function buildNav(isCcpoAdmin) {
  const base = [
    {
      href: isCcpoAdmin ? "/ccpo/admin" : "/ccpo/dashboard",
      label: "Dashboard",
      badge: null,
      icon: (
        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
        </svg>
      ),
    },
    {
      href: "/ccpo/cases",
      label: "Cases",
      badge: null,
      icon: (
        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    },
    {
      href: "/ccpo/heatmap",
      label: "Heatmap",
      badge: "GIS",
      icon: (
        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
        </svg>
      ),
    },
    {
      href: "/ccpo/alerts",
      label: "Alerts",
      badge: null,
      icon: (
        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
      ),
    },
  ];

  if (isCcpoAdmin) {
    base.push({
      href: "/ccpo/staff",
      label: "Station Officers",
      badge: "Admin",
      icon: (
        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      ),
    });
  }
  return base;
}

export default function CCPOShell({
  children,
  requireAdmin = false,
  title = "CCPO Command Dashboard",
  subtitle = "Cebu City Police Office · Real-Time Missing Persons Operations",
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { configured, loading: authLoading, user, profile, role } = useAuth();
  const isCcpoAdmin = role === "ccpo_admin";
  const isCcpoOfficer = role === "ccpo_officer";
  const isAuthorized = requireAdmin
    ? Boolean(user && isCcpoAdmin)
    : Boolean(user && (isCcpoAdmin || isCcpoOfficer));
  const station = formatStation(profile?.station);
  const nav = buildNav(isCcpoAdmin || requireAdmin);
  const officerName = user
    ? profile?.name || user.displayName || (isCcpoAdmin ? "CCPO Station Admin" : "CCPO Officer")
    : "Not signed in";
  const officerEmail = user ? user.email : "";
  const officerInitials = officerName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  if (configured && !authLoading && !isAuthorized) {
    return (
      <div className="min-h-screen bg-[#0E2646] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-xl p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center text-xl">
            🔒
          </div>
          <h1 className="text-lg font-extrabold text-[#0B2240]">
            {requireAdmin ? "CCPO Station Admin Access Required" : "CCPO Portal Access Restricted"}
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            {requireAdmin ? (
              <>
                This console is restricted to designated <strong>CCPO Station Admins</strong>.
                Regular Police Officers use the CCPO Officer Dashboard.
              </>
            ) : (
              <>
                This command portal is restricted strictly to authorized{" "}
                <strong>CCPO Station Admins</strong> and <strong>CCPO Police Officers</strong>.
              </>
            )}
          </p>
          {requireAdmin && isCcpoOfficer ? (
            <Link
              href="/ccpo/dashboard"
              className="inline-block w-full py-3 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs transition-colors"
            >
              Go to CCPO Officer Dashboard
            </Link>
          ) : (
            <Link
              href="/ccpo/login"
              className="inline-block w-full py-3 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs transition-colors"
            >
              Go to CCPO Command Login
            </Link>
          )}
        </div>
      </div>
    );
  }

  const showAdminStyle = isCcpoAdmin || requireAdmin;

  const SidebarContent = () => (
    <>
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3" aria-label="TraceNet">
          <div className="w-9 h-9 rounded-xl bg-[#1967D2] flex items-center justify-center shadow-inner text-white font-extrabold text-sm">
            🛡️
          </div>
          <div>
            <span className="font-head font-extrabold text-white text-base block leading-none tracking-tight">
              TraceNet
            </span>
            <span className="text-[11px] text-[#7A9CC6] font-medium block mt-1">
              {showAdminStyle ? "CCPO Admin Portal" : "CCPO Officer Portal"}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          className="lg:hidden text-slate-400 hover:text-white p-1"
        >
          ✕
        </button>
      </div>

      <div className="px-4 pt-4 pb-2 space-y-1.5">
        <div
          className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 flex items-center gap-2"
          title={user ? [station.label, station.area].filter(Boolean).join(" · ") : undefined}
        >
          <span className={`w-2 h-2 shrink-0 rounded-full ${user ? "bg-emerald-400 animate-pulse" : "bg-amber-400"}`} />
          <span className="min-w-0 leading-tight">
            <span className="block text-[11px] font-bold text-slate-200 truncate">
              {user ? station.short : "No Active Session"}
            </span>
            {user && station.street && (
              <span className="block text-[10px] text-slate-400 truncate">{station.street}</span>
            )}
          </span>
        </div>
        {user && (
          <div
            className={`px-3 py-1 rounded-lg border text-[10px] font-bold uppercase tracking-wider text-center ${
              showAdminStyle
                ? "bg-amber-500/15 border-amber-400/40 text-amber-200"
                : "bg-[#1967D2]/20 border-[#1967D2]/40 text-[#93C5FD]"
            }`}
          >
            {showAdminStyle ? "CCPO Station Admin" : "CCPO Officer"}
          </div>
        )}
      </div>

      <nav className="flex-1 px-3 py-3 space-y-1">
        <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6A88AC]">
          {showAdminStyle ? "Station Administration" : "Command Navigation"}
        </div>
        {nav.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileDrawerOpen(false)}
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                active
                  ? "bg-[#1967D2] text-white shadow-md shadow-blue-950/40"
                  : "text-[#94AFC9] hover:bg-white/8 hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.badge && (
                <span
                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                    active ? "bg-white/20 text-white" : "bg-white/10 text-slate-300"
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 bg-[#081930]">
        <div className="flex items-center gap-3 mb-3">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 border ${
              showAdminStyle
                ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                : "bg-[#1967D2]/30 border-[#1967D2] text-white"
            }`}
          >
            {officerInitials}
          </div>
          <div className="min-w-0">
            <div className="font-bold text-xs text-white truncate">{officerName}</div>
            <div className="text-[10px] text-[#7A9CC6] truncate">
              {officerEmail || "Sign in required"}
            </div>
          </div>
        </div>
        {user ? (
          <button
            type="button"
            onClick={async () => {
              try {
                await signOutUser();
              } catch {}
              if (typeof window !== "undefined") {
                window.location.replace("/");
              } else {
                router.replace("/");
              }
            }}
            className="w-full py-2 px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>←</span> Sign Out of Command
          </button>
        ) : (
          <Link
            href="/ccpo/login"
            className="w-full py-2 px-3 rounded-lg bg-[#1967D2] hover:bg-[#1557B0] text-[11px] font-bold text-white transition-colors flex items-center justify-center gap-1.5"
          >
            <span>→</span> Sign In
          </Link>
        )}
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F7FB] text-slate-900">
      <aside className="hidden lg:flex w-64 flex-col bg-[#0B2240] text-white shrink-0 select-none shadow-xl">
        <SidebarContent />
      </aside>

      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] flex flex-col bg-[#0B2240] text-white h-full z-10 shadow-2xl">
            <SidebarContent />
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 pb-16 lg:pb-0">
        <header className="h-16 flex items-center justify-between px-4 sm:px-6 lg:px-8 border-b border-slate-200/80 bg-white/95 backdrop-blur-md sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 shrink-0"
              aria-label="Open Navigation"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div className="min-w-0">
              <h1 className="font-head font-extrabold text-base sm:text-lg text-[#0B2240] truncate">
                {title}
              </h1>
              {subtitle && (
                <p className="text-[11px] text-slate-400 hidden sm:block truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              80/20 AI Pipeline Ready
            </span>
            {user ? (
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border ${
                  showAdminStyle
                    ? "bg-amber-50 border-amber-200 text-amber-800"
                    : "bg-blue-50 border-blue-200 text-[#1967D2]"
                }`}
              >
                {showAdminStyle ? "Station Admin" : "Officer"}
              </span>
            ) : (
              <Link
                href="/ccpo/login"
                className="text-xs font-semibold text-white bg-[#1967D2] hover:bg-[#1454B0] px-3.5 py-1.5 rounded-lg transition-colors"
              >
                Sign In
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>

        <nav
          className={`lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 grid ${
            nav.length === 5 ? "grid-cols-5" : "grid-cols-4"
          } h-14 shadow-lg`}
        >
          {nav.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${
                  active ? "text-[#1967D2]" : "text-slate-400 hover:text-slate-700"
                }`}
              >
                {item.icon}
                <span className="truncate max-w-[68px]">
                  {item.label === "Station Officers" ? "Officers" : item.label}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

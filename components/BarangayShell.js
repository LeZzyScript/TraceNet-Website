"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { signOutUser } from "@/lib/auth";

const BASE_NAV = [
  {
    id: "dashboard",
    label: "Dashboard",
    badgeKey: null,
    icon: (
      <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      </svg>
    ),
  },
  {
    id: "reports",
    label: "Reports",
    badgeKey: "pendingVerify",
    icon: (
      <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
  },
  {
    id: "cases",
    label: "Cases",
    badgeKey: "active",
    icon: (
      <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
      </svg>
    ),
  },
  {
    id: "alerts",
    label: "Alerts",
    badgeKey: "aiMatches",
    icon: (
      <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
      </svg>
    ),
  },
  {
    id: "announcements",
    label: "Announcements",
    badgeKey: null,
    icon: (
      <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
      </svg>
    ),
  },
];

const STAFF_NAV_ITEM = {
  id: "staff",
  label: "Staff Accounts",
  badgeKey: "staffCount",
  icon: (
    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  ),
};

export default function BarangayShell({
  children,
  mode = "worker",
  title = "Barangay Portal — Dashboard",
  subtitle = "Cebu City LGU · First-Level Report Verification & AI Alert Review",
  activeNav = "dashboard",
  onSelectNav,
  counts = {},
}) {
  const router = useRouter();
  const { user, profile, role } = useAuth();
  const isAdminMode = mode === "admin" || role === "barangay_admin";
  const barangayName = profile?.barangay || "Unassigned";
  const nav = isAdminMode ? [...BASE_NAV, STAFF_NAV_ITEM] : BASE_NAV;
  const officialName = user
    ? profile?.name || user.displayName || (isAdminMode ? "Barangay Admin" : "Barangay Worker")
    : "Not signed in";
  const officialEmail = user ? user.email : "";
  const officialInitials = officialName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const mobileTabs = isAdminMode
    ? [BASE_NAV[0], BASE_NAV[1], BASE_NAV[2], BASE_NAV[3], STAFF_NAV_ITEM]
    : [BASE_NAV[0], BASE_NAV[1], BASE_NAV[2], BASE_NAV[3]];

  const SidebarContent = () => (
    <>
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3" aria-label="TraceNet">
          <div className="w-9 h-9 rounded-xl bg-[#1967D2] flex items-center justify-center shadow-inner text-white font-extrabold text-sm">
            🏛️
          </div>
          <div>
            <span className="font-head font-extrabold text-white text-base block leading-none tracking-tight">
              TraceNet
            </span>
            <span className="text-[11px] text-[#7A9CC6] font-medium block mt-1">
              {isAdminMode ? "Barangay Admin Portal" : "Barangay Worker Portal"}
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
        <div className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${user ? "bg-emerald-400" : "bg-amber-400"}`} />
          <span className="text-[11px] font-semibold text-slate-300 truncate">
            {user
              ? `Brgy. ${barangayName} ${isAdminMode ? "Admin" : "Desk"} Online`
              : "No Active Session"}
          </span>
        </div>
        {user && (
          <div
            className={`px-3 py-1 rounded-lg border text-[10px] font-bold uppercase tracking-wider text-center ${
              isAdminMode
                ? "bg-amber-500/15 border-amber-400/40 text-amber-200"
                : "bg-[#1967D2]/20 border-[#1967D2]/40 text-[#93C5FD]"
            }`}
          >
            {isAdminMode ? "Barangay Admin" : "Barangay Worker"}
          </div>
        )}
      </div>

      <nav className="flex-1 px-3 py-3 space-y-1">
        <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6A88AC]">
          {isAdminMode ? "Barangay Administration" : "Barangay Operations"}
        </div>
        {nav.map((item) => {
          const isActive = activeNav === item.id;
          const badgeVal = item.badgeKey ? counts?.[item.badgeKey] : null;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (onSelectNav) onSelectNav(item.id);
                setMobileDrawerOpen(false);
              }}
              className={`w-full text-left flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                isActive
                  ? "bg-[#1967D2] text-white shadow-md shadow-blue-950/40"
                  : "text-[#94AFC9] hover:bg-white/8 hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {badgeVal > 0 && (
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-white/15 text-white">
                  {badgeVal}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 bg-[#081930]">
        <div className="flex items-center gap-3 mb-3">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 border ${
              isAdminMode
                ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                : "bg-emerald-500/20 border-emerald-400/50 text-emerald-300"
            }`}
          >
            {officialInitials}
          </div>
          <div className="min-w-0">
            <div className="font-bold text-xs text-white truncate">{officialName}</div>
            <div className="text-[10px] text-[#7A9CC6] truncate">
              {officialEmail || "Sign in required"}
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
            <span>←</span> Sign Out
          </button>
        ) : (
          <Link
            href="/barangay/login"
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
              aria-label="Open Menu"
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
            {user ? (
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border ${
                  isAdminMode
                    ? "bg-amber-50 border-amber-200 text-amber-800"
                    : "bg-blue-50 border-blue-200 text-[#1967D2]"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isAdminMode ? "bg-amber-500" : "bg-[#1967D2]"
                  }`}
                />
                Brgy. {barangayName} · {isAdminMode ? "Admin" : "Worker"}
              </span>
            ) : (
              <Link
                href="/barangay/login"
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
            mobileTabs.length === 5 ? "grid-cols-5" : "grid-cols-4"
          } h-14 shadow-lg`}
        >
          {mobileTabs.map((item) => {
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNav && onSelectNav(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer ${
                  isActive ? "text-[#1967D2]" : "text-slate-400 hover:text-slate-700"
                }`}
              >
                {item.icon}
                <span className="truncate max-w-[68px]">
                  {item.label === "Staff Accounts" ? "Staff" : item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

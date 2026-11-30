"use client";

import { useRouter } from "next/navigation";
import BarangayShell from "@/components/BarangayShell";
import AdminShell from "@/components/AdminShell";
import CCPOShell from "@/components/CCPOShell";
import DashboardShell from "@/components/DashboardShell";
import { useAuth } from "@/components/AuthProvider";
import { portalOf } from "@/lib/portalLinks";

/**
 * Shared pages (case details, AI match comparison) open from the citizen app AND from the
 * barangay / CCPO portals. Wrap them in the layout of whoever is signed in, so officials
 * stay inside their own portal instead of landing in the citizen UI.
 *
 * barangayNav: which barangay sidebar item to highlight ("cases", "alerts", ...).
 */
export default function RoleShell({ children, barangayNav = "dashboard", title, subtitle }) {
  const router = useRouter();
  const { loading, role } = useAuth();
  const portal = portalOf(role);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading…
      </div>
    );
  }

  if (portal.kind === "barangay") {
    return (
      <BarangayShell
        mode={role === "barangay_admin" ? "admin" : "worker"}
        title={title}
        subtitle={subtitle}
        activeNav={barangayNav}
        onSelectNav={(id) => router.push(`${portal.home}?view=${id}`)}
      >
        {children}
      </BarangayShell>
    );
  }

  if (portal.kind === "admin") {
    return (
      <AdminShell
        title={title}
        subtitle={subtitle}
        activeTab=""
        onSelectTab={(id) => router.push(`/admin?view=${id}`)}
      >
        {children}
      </AdminShell>
    );
  }

  if (portal.kind === "ccpo") {
    return (
      <CCPOShell title={title} subtitle={subtitle}>
        {children}
      </CCPOShell>
    );
  }

  return <DashboardShell>{children}</DashboardShell>;
}

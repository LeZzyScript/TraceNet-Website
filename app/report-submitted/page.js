"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";

function ReportSubmittedInner() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const id = searchParams.get("id");
  const isGuestParam = searchParams.get("guest") === "1";
  const isSignedIn = Boolean(user && !user.isAnonymous) && !isGuestParam;

  const code = id ? `#${String(id).slice(0, 6)}` : null;
  const statusHref = id ? `/case-status?id=${id}` : "/cases";

  return (
    <div className="max-w-md mx-auto text-center py-10">
      <div className="w-16 h-16 rounded-full bg-[#E8F8F1] text-success flex items-center justify-center text-3xl mx-auto mb-6">
        ✓
      </div>
      <h1 className="font-head font-extrabold text-xl text-navy-900 mb-2">
        Report submitted
      </h1>
      <p className="text-sm text-ink-700 leading-relaxed mb-8">
        {code ? `Case ${code}` : "Your report"} has been sent to the barangay desk
        for verification.{" "}
        {isSignedIn
          ? "You can track verification, AI matching, and CCPO progress in real time under My Cases."
          : "Officials will review your sighting and may contact you using the mobile number you provided."}
      </p>
      <div className="flex flex-col gap-3">
        {isSignedIn ? (
          <>
            <Button href={statusHref} variant="primary">
              Track case status
            </Button>
            <Button href="/dashboard" variant="ghost">
              Back to dashboard
            </Button>
          </>
        ) : (
          <>
            <Button href="/map" variant="primary">
              View Verified Sightings Map
            </Button>
            <Button href="/sign-up" variant="outline">
              Create Citizen Account
            </Button>
            <Button href="/" variant="ghost">
              Back to Home
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export default function ReportSubmittedPage() {
  return (
    <DashboardShell>
      <Suspense fallback={<div className="text-sm text-ink-500 py-10 text-center">Loading...</div>}>
        <ReportSubmittedInner />
      </Suspense>
    </DashboardShell>
  );
}

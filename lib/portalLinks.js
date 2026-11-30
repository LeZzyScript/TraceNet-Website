/**
 * Where each role's portal lives, so shared pages (case details, AI match comparison)
 * link back into the right dashboard instead of the citizen app.
 */
export function portalOf(role) {
  switch (role) {
    case "barangay_admin":
      return barangay("/barangay/admin");
    case "barangay_official":
      return barangay("/barangay/dashboard");
    case "ccpo_admin":
      return ccpo("/ccpo/admin");
    case "ccpo_officer":
      return ccpo("/ccpo/dashboard");
    case "admin":
      return {
        kind: "admin",
        home: "/admin",
        cases: { href: "/admin?view=dashboard", label: "Admin Dashboard" },
        alerts: { href: "/admin?view=dashboard", label: "Admin Dashboard" },
      };
    default:
      return {
        kind: "citizen",
        home: "/dashboard",
        cases: { href: "/cases", label: "My Cases" },
        alerts: { href: "/alerts", label: "Alerts" },
      };
  }
}

function barangay(home) {
  return {
    kind: "barangay",
    home,
    cases: { href: `${home}?view=cases`, label: "Active Cases" },
    alerts: { href: `${home}?view=alerts`, label: "AI Match Alerts" },
  };
}

function ccpo(home) {
  return {
    kind: "ccpo",
    home,
    cases: { href: "/ccpo/cases", label: "Cases" },
    alerts: { href: "/ccpo/alerts", label: "AI Match Alerts" },
  };
}

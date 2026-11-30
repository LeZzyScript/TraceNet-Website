"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import { normalizeRole } from "@/lib/reportMapper";

const AuthContext = createContext({
  configured: false,
  loading: false,
  user: null,
  profile: null,
  role: null,
});

/** Suspended / rejected accounts (and officials still awaiting approval) can't stay signed in. */
function isBlocked(profile) {
  const status = String(profile?.status || "active").toLowerCase();
  if (status === "suspended" || status === "rejected") return true;
  return status === "pending" && normalizeRole(profile?.role) !== "citizen";
}

export function AuthProvider({ children }) {
  const [state, setState] = useState({
    loading: isFirebaseConfigured,
    user: null,
    profile: null,
    role: null,
  });

  useEffect(() => {
    if (!isFirebaseConfigured) return undefined;

    let unsubProfile = null;
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }
      if (!user) {
        setState({ loading: false, user: null, profile: null, role: null });
        return;
      }
      // Live profile: if the System Admin suspends this account, the session ends at once.
      unsubProfile = onSnapshot(
        doc(db, "users", user.uid),
        (snap) => {
          const profile = snap.exists() ? snap.data() : null;
          if (profile && isBlocked(profile)) {
            signOut(auth).catch(() => {});
            return;
          }
          setState({ loading: false, user, profile, role: normalizeRole(profile?.role) });
        },
        () => setState({ loading: false, user, profile: null, role: normalizeRole(null) })
      );
    });

    return () => {
      if (unsubProfile) unsubProfile();
      unsubAuth();
    };
  }, []);

  const value = useMemo(
    () => ({ configured: isFirebaseConfigured, ...state }),
    [state]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

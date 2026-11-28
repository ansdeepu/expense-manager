"use client";

import React, { useEffect, useState } from "react";
import { useAuthState } from "@/hooks/use-auth-state";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import {
  checkBackgroundLockElapsed,
  INACTIVITY_LOCK_THRESHOLD_MS,
  isBiometricEnrolledForEmail,
  isBiometricSessionLocked,
  lockBiometricSession,
  recordBackgroundHidden,
  recordUserActivity,
} from "@/lib/biometric-lock";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const [user, loading] = useAuthState();
  const router = useRouter();
  const [isLockedGate, setIsLockedGate] = useState(false);

  // Redirect unauthenticated users or biometrically locked sessions to Sign-In / Lock Gate
  useEffect(() => {
    if (loading) return;

    if (user === null) {
      if (
        window.location.pathname !== "/" &&
        window.location.pathname !== "/login"
      ) {
        const timer = setTimeout(() => {
          router.replace("/");
        }, 250);
        return () => clearTimeout(timer);
      }
      return;
    }

    if (user?.email && isBiometricSessionLocked(user.email)) {
      setIsLockedGate(true);
      lockBiometricSession(window.location.pathname);
      router.replace("/");
    } else {
      setIsLockedGate(false);
      recordUserActivity();
    }
  }, [user, loading, router]);

  // Monitor background duration (2+ minutes) and inactivity (30 minutes) when Biometric Quick Unlock is enrolled
  useEffect(() => {
    if (loading || !user?.email) return;
    const email = user.email;
    if (!isBiometricEnrolledForEmail(email)) return;

    let lastRecorded = Date.now();

    const handleUserActivity = () => {
      const now = Date.now();
      if (now - lastRecorded > 10000) {
        lastRecorded = now;
        recordUserActivity();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        recordBackgroundHidden();
      } else if (document.visibilityState === "visible") {
        if (checkBackgroundLockElapsed(email)) {
          setIsLockedGate(true);
          router.replace("/");
        } else {
          recordUserActivity();
        }
      }
    };

    const inactivityInterval = window.setInterval(() => {
      const now = Date.now();
      if (
        now - lastRecorded >= INACTIVITY_LOCK_THRESHOLD_MS ||
        isBiometricSessionLocked(email)
      ) {
        setIsLockedGate(true);
        lockBiometricSession(window.location.pathname);
        router.replace("/");
      }
    }, 15000);

    window.addEventListener("pointerdown", handleUserActivity, {
      passive: true,
    });
    window.addEventListener("keydown", handleUserActivity, { passive: true });
    window.addEventListener("touchstart", handleUserActivity, {
      passive: true,
    });
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(inactivityInterval);
      window.removeEventListener("pointerdown", handleUserActivity);
      window.removeEventListener("keydown", handleUserActivity);
      window.removeEventListener("touchstart", handleUserActivity);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [user, loading, router]);

  if (loading || !user || isLockedGate) {
    return (
      <div className="flex min-h-screen w-full flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b bg-background px-4 md:px-6">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <Skeleton className="h-6 w-6" />
              <Skeleton className="h-5 w-36" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-24 rounded-full" />
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6">
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Skeleton className="h-48" />
              <Skeleton className="h-48" />
            </div>
            <Skeleton className="h-32" />
            <Skeleton className="h-64" />
          </div>
        </main>
      </div>
    );
  }

  return <>{children}</>;
}

"use client";

import React, { useState } from "react";
import { Fingerprint, KeyRound, Loader2, ShieldCheck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import {
  getBiometricEnrollmentForEmail,
  verifyBiometricForEmail,
} from "@/lib/biometric-lock";
import { rupeeAudioEngine } from "@/lib/audio-engine";

interface BiometricLockScreenProps {
  email: string;
  displayName?: string | null;
  onUnlocked: () => void;
  onSwitchToPassword: () => Promise<void> | void;
}

export function BiometricLockScreen({
  email,
  displayName,
  onUnlocked,
  onSwitchToPassword,
}: BiometricLockScreenProps) {
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const { toast } = useToast();

  const enrollment = getBiometricEnrollmentForEmail(email);
  const resolvedName =
    displayName?.trim() ||
    enrollment?.displayName ||
    email.split("@")[0] ||
    "Authorized Account";

  const handleBiometricUnlock = async () => {
    rupeeAudioEngine.unlockFromGesture();
    setIsVerifying(true);
    try {
      const verified = await verifyBiometricForEmail(email);
      if (verified) {
        rupeeAudioEngine.playSuccessChime();
        onUnlocked();
      } else {
        toast({
          variant: "destructive",
          title: "Verification cancelled",
          description:
            "Biometric verification was not completed. Please try again or use your password.",
        });
      }
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Biometric Quick Unlock failed",
        description:
          err?.message ||
          "Could not verify via device sensor. You can sign in with your password instead.",
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleFallbackSwitch = async () => {
    setIsSwitching(true);
    try {
      await onSwitchToPassword();
    } finally {
      setIsSwitching(false);
    }
  };

  return (
    <Card className="border bg-card shadow-sm">
      <CardHeader className="pb-4 border-b bg-muted/20">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Fingerprint className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-lg font-bold tracking-tight">
                Biometric Quick Unlock
              </CardTitle>
              <CardDescription className="text-xs">
                Session locked for your security
              </CardDescription>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
            <ShieldCheck className="h-3.5 w-3.5" />
            WebAuthn
          </span>
        </div>
      </CardHeader>

      <CardContent className="pt-6 space-y-5">
        <div className="flex items-center gap-3.5 rounded-lg border bg-muted/30 p-3.5">
          <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold text-sm">
            <UserCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground">
              {resolvedName}
            </p>
            <p className="truncate text-xs text-muted-foreground font-mono">
              {email}
            </p>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          Verify your identity using your device&apos;s native Fingerprint, Face
          ID, or Windows Hello sensor to resume your RupeeFlow session without
          re-typing your password.
        </p>
      </CardContent>

      <CardFooter className="flex flex-col gap-3 pt-2">
        <Button
          type="button"
          className="w-full h-11 font-semibold"
          onClick={handleBiometricUnlock}
          disabled={isVerifying || isSwitching}
        >
          {isVerifying ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Waiting for Biometric Sensor...
            </>
          ) : (
            <>
              <Fingerprint className="mr-2 h-4 w-4" />
              Unlock with Fingerprint / Face ID
            </>
          )}
        </Button>

        <Button
          type="button"
          variant="outline"
          className="w-full text-xs"
          onClick={handleFallbackSwitch}
          disabled={isVerifying || isSwitching}
        >
          {isSwitching ? (
            <>
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              Switching to Password Sign In...
            </>
          ) : (
            <>
              <KeyRound className="mr-2 h-3.5 w-3.5" />
              Sign in with Password / Switch Account
            </>
          )}
        </Button>
      </CardFooter>
    </Card>
  );
}

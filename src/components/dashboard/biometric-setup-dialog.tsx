"use client";

import React, { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CheckCircle2,
  Fingerprint,
  Loader2,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useAuthState } from "@/hooks/use-auth-state";
import { useToast } from "@/hooks/use-toast";
import {
  dismissBiometricSetupPrompt,
  enrollBiometricForUser,
  hasEphemeralLoginSecret,
  isBiometricEnrolledForEmail,
  isBiometricSetupPromptDismissed,
  isPlatformBiometricSupported,
} from "@/lib/biometric-lock";
import { rupeeAudioEngine } from "@/lib/audio-engine";

interface BiometricSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnrolled?: () => void;
}

export function BiometricSetupDialog({
  open,
  onOpenChange,
  onEnrolled,
}: BiometricSetupDialogProps) {
  const [user] = useAuthState();
  const { toast } = useToast();
  const [isEnrolling, setIsEnrolling] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState<boolean | null>(
    null
  );
  const [needsPasswordForVault, setNeedsPasswordForVault] = useState(false);
  const [vaultPassword, setVaultPassword] = useState("");

  useEffect(() => {
    if (open) {
      isPlatformBiometricSupported().then(setBiometricSupported);
      if (user?.email) {
        setNeedsPasswordForVault(!hasEphemeralLoginSecret(user.email));
      }
      setVaultPassword("");
    }
  }, [open, user?.email]);

  const handleEnableNow = async () => {
    if (!user || !user.email) return;
    rupeeAudioEngine.unlockFromGesture();
    setIsEnrolling(true);
    try {
      await enrollBiometricForUser({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        passwordSecret: vaultPassword.trim() || undefined,
      });
      setVaultPassword("");
      rupeeAudioEngine.playSuccessChime();
      toast({
        title: "Fingerprint / Face ID Enabled",
        description:
          "You can now sign in and unlock RupeeFlow using your device's biometric sensor.",
      });
      onEnrolled?.();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Biometric Setup Not Completed",
        description:
          err?.message ||
          "Could not register Fingerprint / Face ID. Make sure screen lock biometrics are enabled on your device.",
      });
    } finally {
      setIsEnrolling(false);
    }
  };

  const handleSkip = () => {
    if (user?.email) {
      dismissBiometricSetupPrompt(user.email);
    }
    setVaultPassword("");
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (!val && user?.email) {
          dismissBiometricSetupPrompt(user.email);
        }
        onOpenChange(val);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Fingerprint className="h-6 w-6" />
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ScanFace className="h-6 w-6" />
            </div>
          </div>
          <DialogTitle className="text-lg font-bold tracking-tight">
            Enable Fingerprint &amp; Face Authentication
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Sign in and unlock your RupeeFlow dashboard instantly using your
            device&apos;s Fingerprint sensor, Face ID, or Windows Hello without
            typing your password every time.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="rounded-lg border bg-muted/30 p-3.5 space-y-2.5 text-xs">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
              <span>
                <strong className="text-foreground">One-Tap Biometric Sign-In:</strong>{" "}
                Log in directly from the Sign-In screen with Fingerprint or Face
                recognition.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
              <span>
                <strong className="text-foreground">Auto-Lock Protection:</strong>{" "}
                Protects your accounts when reopening the app or returning after
                2+ minutes in the background.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
              <span>
                <strong className="text-foreground">Hardware-Bound Security:</strong>{" "}
                Verified locally via WebAuthn Passkey &amp; AES-256 encryption.
              </span>
            </div>
          </div>

          {needsPasswordForVault && (
            <div className="space-y-1.5">
              <Label htmlFor="biometric-vault-password" className="text-xs">
                Confirm your account password (enables direct biometric login
                even after sign-out)
              </Label>
              <Input
                id="biometric-vault-password"
                type="password"
                value={vaultPassword}
                onChange={(e) => setVaultPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                className="text-sm"
              />
            </div>
          )}

          {biometricSupported === false && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              <ShieldAlert className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>
                Note: If you are viewing inside an embedded preview frame, open
                the app URL in a full mobile or desktop browser tab to access
                your device&apos;s Fingerprint / Face ID sensor.
              </span>
            </div>
          )}
        </div>

        <DialogFooter className="flex-col sm:flex-row gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleSkip}
            disabled={isEnrolling}
            className="w-full sm:w-auto"
          >
            Not Now
          </Button>
          <Button
            type="button"
            onClick={handleEnableNow}
            disabled={isEnrolling}
            className="w-full sm:w-auto font-semibold"
          >
            {isEnrolling ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Waiting for Sensor...
              </>
            ) : (
              <>
                <Fingerprint className="mr-2 h-4 w-4" />
                Enable Fingerprint / Face ID
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function useAutoBiometricSetupPrompt() {
  const [user, loading] = useAuthState();
  const [promptOpen, setPromptOpen] = useState(false);

  useEffect(() => {
    if (loading || !user?.email) return;
    const email = user.email;

    // If not enrolled and user just logged in with password (ephemeral secret present) and hasn't dismissed
    if (
      !isBiometricEnrolledForEmail(email) &&
      hasEphemeralLoginSecret(email) &&
      !isBiometricSetupPromptDismissed(email)
    ) {
      const timer = setTimeout(() => {
        setPromptOpen(true);
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [user, loading]);

  return { promptOpen, setPromptOpen };
}

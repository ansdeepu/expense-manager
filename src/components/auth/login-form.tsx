"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { auth, isFirebaseConfigured } from "@/lib/firebase";
import { useAuthState } from "@/hooks/use-auth-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  Lock,
  ShieldCheck,
  X,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  clearRememberedEmail,
  consumeLockReturnPath,
  getRememberedEmail,
  getRememberEmailPreference,
  isBiometricEnrolledForEmail,
  isBiometricSessionLocked,
  markBiometricSessionUnlocked,
  setRememberedEmail,
  setRememberEmailPreference,
} from "@/lib/biometric-lock";
import { rupeeAudioEngine } from "@/lib/audio-engine";
import { RupeePulseLoader } from "@/components/auth/rupee-pulse-loader";
import { BiometricLockScreen } from "@/components/auth/biometric-lock-screen";

const formSchema = z.object({
  email: z
    .string()
    .trim()
    .email({
      message: "Invalid email address",
    }),
  password: z.string().min(6, {
    message: "Password must be at least 6 characters.",
  }),
});

export function LoginForm() {
  const router = useRouter();
  const [user, authLoading] = useAuthState();
  const { toast } = useToast();

  const [isInitializing, setIsInitializing] = useState(true);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showBiometricGate, setShowBiometricGate] = useState(false);

  const [rememberEmail, setRememberEmail] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordReadOnly, setPasswordReadOnly] = useState(true);
  const [biometricActiveForTypedEmail, setBiometricActiveForTypedEmail] =
    useState(false);

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  // Randomized field names to prevent shared-computer browser autofill
  const reactId = useId();
  const randomSuffix = useMemo(
    () => reactId.replace(/[^a-zA-Z0-9]/g, "") + "_" + Math.floor(1000 + Math.random() * 9000),
    [reactId]
  );
  const dynamicEmailFieldName = `rf_id_${randomSuffix}`;
  const dynamicPasswordFieldName = `rf_key_${randomSuffix}`;

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const watchedEmail = form.watch("email");

  // Initialize remembered email preference and value on mount
  useEffect(() => {
    const pref = getRememberEmailPreference();
    setRememberEmail(pref);
    const savedEmail = getRememberedEmail();
    if (pref && savedEmail) {
      form.setValue("email", savedEmail);
      setBiometricActiveForTypedEmail(isBiometricEnrolledForEmail(savedEmail));
    }
    setIsInitializing(false);
  }, [form]);

  // Keep biometric status indicator in sync with entered/remembered email
  useEffect(() => {
    setBiometricActiveForTypedEmail(isBiometricEnrolledForEmail(watchedEmail));
  }, [watchedEmail]);

  // Evaluate existing Firebase session and Biometric Lock Gate
  useEffect(() => {
    if (authLoading || isInitializing) return;

    if (user && user.email) {
      const locked = isBiometricSessionLocked(user.email);
      if (locked) {
        setShowBiometricGate(true);
        setIsRedirecting(false);
      } else {
        setShowBiometricGate(false);
        setIsRedirecting(true);
        const target = consumeLockReturnPath();
        router.replace(target);
      }
    } else {
      setShowBiometricGate(false);
    }
  }, [user, authLoading, isInitializing, router]);

  // Auto-focus Password input when a remembered email is pre-populated
  useEffect(() => {
    if (authLoading || isInitializing || showBiometricGate || isRedirecting) {
      return;
    }
    const savedEmail = getRememberedEmail();
    if (savedEmail && passwordInputRef.current) {
      const timer = setTimeout(() => {
        passwordInputRef.current?.focus();
      }, 80);
      return () => clearTimeout(timer);
    }
  }, [authLoading, isInitializing, showBiometricGate, isRedirecting]);

  const handleToggleRememberEmail = (checked: boolean) => {
    setRememberEmail(checked);
    setRememberEmailPreference(checked);
    if (checked) {
      const currentEmail = form.getValues("email").trim();
      if (currentEmail) {
        setRememberedEmail(currentEmail);
      }
    } else {
      clearRememberedEmail();
    }
  };

  const handleClearOrSwitchAccount = () => {
    clearRememberedEmail();
    form.setValue("email", "", { shouldValidate: false });
    form.setValue("password", "", { shouldValidate: false });
    form.clearErrors();
    setPasswordReadOnly(true);
    setBiometricActiveForTypedEmail(false);
    setTimeout(() => {
      emailInputRef.current?.focus();
    }, 30);
  };

  const handleUnlockPasswordField = () => {
    if (passwordReadOnly) {
      setPasswordReadOnly(false);
    }
  };

  async function onSubmit(values: z.infer<typeof formSchema>) {
    rupeeAudioEngine.unlockFromGesture();

    if (!isFirebaseConfigured) {
      form.setValue("password", "");
      toast({
        variant: "destructive",
        title: "Firebase is not configured",
        description:
          "Missing NEXT_PUBLIC_FIREBASE_* environment variables. Configure Firebase before signing in.",
      });
      return;
    }

    const cleanEmail = values.email.trim().toLowerCase();
    const passwordToVerify = values.password;

    setIsLoading(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, passwordToVerify);

      // Zero-password storage & automatic password wipe from memory
      form.setValue("password", "");
      setPasswordReadOnly(true);

      if (rememberEmail) {
        setRememberedEmail(cleanEmail);
      } else {
        clearRememberedEmail();
      }

      markBiometricSessionUnlocked();
      rupeeAudioEngine.playSuccessChime();
      setIsRedirecting(true);
      const target = consumeLockReturnPath();
      router.replace(target);
    } catch {
      // Automatic password wipe on failed login attempt
      form.setValue("password", "");
      setPasswordReadOnly(true);

      toast({
        variant: "destructive",
        title: "Authentication Failed",
        description: "Invalid email or password. Please try again.",
      });
    } finally {
      setIsLoading(false);
    }
  }

  // 1. Intro Loader while checking auth state or navigating to dashboard
  if (authLoading || isInitializing || isRedirecting) {
    return (
      <RupeePulseLoader
        message={
          isRedirecting ? "Opening dashboard..." : "Preparing sign in..."
        }
        subtext={
          isRedirecting
            ? "Loading your accounts, transactions, and reports"
            : "Checking active session & biometric security state"
        }
      />
    );
  }

  // 2. Biometric Lock Screen Gate for returning session with Biometric Quick Unlock
  if (showBiometricGate && user && user.email) {
    return (
      <BiometricLockScreen
        email={user.email}
        displayName={user.displayName}
        onUnlocked={() => {
          markBiometricSessionUnlocked();
          setShowBiometricGate(false);
          setIsRedirecting(true);
          const target = consumeLockReturnPath();
          router.replace(target);
        }}
        onSwitchToPassword={async () => {
          const currentEmail = user.email || "";
          await signOut(auth);
          setShowBiometricGate(false);
          if (rememberEmail && currentEmail) {
            form.setValue("email", currentEmail);
          }
          form.setValue("password", "");
        }}
      />
    );
  }

  // 3. Hardened Core Sign-In Form
  return (
    <Card className="border bg-card shadow-sm">
      <CardHeader className="pb-4 border-b bg-muted/20">
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="text-xl font-bold tracking-tight">
              Sign In
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              Enter your authorized credentials to access your financial
              dashboard.
            </CardDescription>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary flex-shrink-0">
            <Lock className="h-4 w-4" />
          </div>
        </div>
      </CardHeader>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          autoComplete="off"
          noValidate
        >
          <CardContent className="space-y-4 pt-5">
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Email (User ID)
                  </FormLabel>
                  <FormControl>
                    <div className="relative">
                      <Input
                        {...field}
                        ref={(el) => {
                          field.ref(el);
                          emailInputRef.current = el;
                        }}
                        name={dynamicEmailFieldName}
                        type="email"
                        inputMode="email"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        autoComplete="username"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        placeholder="name@example.com"
                        disabled={isLoading}
                        className="pr-9"
                        onChange={(e) => {
                          field.onChange(e);
                          if (rememberEmail) {
                            setRememberedEmail(e.target.value);
                          }
                        }}
                      />
                      {field.value && (
                        <button
                          type="button"
                          onClick={handleClearOrSwitchAccount}
                          disabled={isLoading}
                          title="Clear / Switch Account"
                          aria-label="Clear or switch account"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Password
                  </FormLabel>
                  <FormControl>
                    <div className="relative">
                      <Input
                        {...field}
                        ref={(el) => {
                          field.ref(el);
                          passwordInputRef.current = el;
                        }}
                        name={dynamicPasswordFieldName}
                        type={showPassword ? "text" : "password"}
                        placeholder="••••••••"
                        readOnly={passwordReadOnly}
                        onFocus={handleUnlockPasswordField}
                        onClick={handleUnlockPasswordField}
                        onTouchStart={handleUnlockPasswordField}
                        autoComplete="new-password"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        disabled={isLoading}
                        className="pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        disabled={isLoading}
                        title={showPassword ? "Hide password" : "Show password"}
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex items-start space-x-2.5 rounded-lg border bg-muted/25 p-3">
              <Checkbox
                id="remember-email-checkbox"
                checked={rememberEmail}
                onCheckedChange={(val) =>
                  handleToggleRememberEmail(val === true)
                }
                disabled={isLoading}
                className="mt-0.5"
              />
              <label
                htmlFor="remember-email-checkbox"
                className="text-xs leading-snug text-muted-foreground cursor-pointer select-none"
              >
                Remember my Email on this browser{" "}
                <span className="font-medium text-foreground">
                  (password is never saved)
                </span>
              </label>
            </div>
          </CardContent>

          <CardFooter className="flex-col gap-3.5 pt-1">
            <Button
              type="submit"
              className="w-full h-10 font-semibold"
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Verifying Account...
                </>
              ) : (
                "Sign In"
              )}
            </Button>

            {biometricActiveForTypedEmail && (
              <div className="flex w-full items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-primary">
                <Fingerprint className="h-4 w-4 flex-shrink-0" />
                <span>
                  Biometric Quick Unlock is active on this device for future
                  visits.
                </span>
              </div>
            )}

            <div className="flex w-full items-center justify-between border-t pt-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                Zero-password storage
              </span>
              <p>
                Don&apos;t have an account?{" "}
                <Link
                  href="/signup"
                  className="font-semibold text-primary hover:underline"
                >
                  Sign Up
                </Link>
              </p>
            </div>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
}

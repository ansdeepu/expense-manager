"use client";

import { useState, useEffect } from "react";
import { updateProfile, updatePassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  CheckCircle2,
  Fingerprint,
  Loader2,
  Lock,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useAuthState } from "@/hooks/use-auth-state";
import { useRouter } from "next/navigation";
import {
  enrollBiometricForUser,
  getBiometricEnrollmentForEmail,
  isPlatformBiometricSupported,
  lockBiometricSession,
  removeBiometricForEmail,
} from "@/lib/biometric-lock";
import { format } from "date-fns";

const passwordFormSchema = z
  .object({
    password: z
      .string()
      .min(6, { message: "Password must be at least 6 characters." }),
    confirmPassword: z
      .string()
      .min(6, { message: "Password must be at least 6 characters." }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export default function ProfilePage() {
  const [user, loading] = useAuthState();
  const [displayName, setDisplayName] = useState("");
  const [isProfileSubmitting, setIsProfileSubmitting] = useState(false);
  const [isPasswordSubmitting, setIsPasswordSubmitting] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState<boolean | null>(
    null
  );
  const [enrolledAt, setEnrolledAt] = useState<number | null>(null);
  const [isEnrollingBiometric, setIsEnrollingBiometric] = useState(false);
  const { toast } = useToast();
  const router = useRouter();

  useEffect(() => {
    if (user?.displayName) {
      setDisplayName(user.displayName);
    }
    if (user?.email) {
      const record = getBiometricEnrollmentForEmail(user.email);
      setEnrolledAt(record ? record.enrolledAt : null);
    }
  }, [user]);

  useEffect(() => {
    isPlatformBiometricSupported().then((supported) => {
      setBiometricSupported(supported);
    });
  }, []);

  const passwordForm = useForm<z.infer<typeof passwordFormSchema>>({
    resolver: zodResolver(passwordFormSchema),
    defaultValues: {
      password: "",
      confirmPassword: "",
    },
  });

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setIsProfileSubmitting(true);
    try {
      await updateProfile(user, { displayName });
      toast({
        title: "Profile updated",
        description: "Your display name has been successfully updated.",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message,
      });
    } finally {
      setIsProfileSubmitting(false);
    }
  };

  async function handleUpdatePassword(
    values: z.infer<typeof passwordFormSchema>
  ) {
    if (!user) return;
    setIsPasswordSubmitting(true);
    try {
      await updatePassword(user, values.password);
      toast({
        title: "Password updated",
        description: "Your password has been successfully updated.",
      });
      passwordForm.reset();
    } catch {
      toast({
        variant: "destructive",
        title: "Update failed",
        description:
          "This is a sensitive operation and requires recent authentication. Please log out and log back in to change your password.",
      });
    } finally {
      setIsPasswordSubmitting(false);
    }
  }

  const handleEnrollBiometric = async () => {
    if (!user || !user.email) return;
    setIsEnrollingBiometric(true);
    try {
      const record = await enrollBiometricForUser({
        uid: user.uid,
        email: user.email,
        displayName: displayName || user.displayName,
      });
      setEnrolledAt(record.enrolledAt);
      toast({
        title: "Biometric Quick Unlock Enabled",
        description:
          "You can now unlock RupeeFlow on this device using Fingerprint, Face ID, or Windows Hello.",
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Could not enable Biometric Quick Unlock",
        description:
          err?.message ||
          "Ensure your device has Fingerprint, Face ID, or Windows Hello configured.",
      });
    } finally {
      setIsEnrollingBiometric(false);
    }
  };

  const handleDisableBiometric = () => {
    if (!user?.email) return;
    removeBiometricForEmail(user.email);
    setEnrolledAt(null);
    toast({
      title: "Biometric Quick Unlock Removed",
      description:
        "Standard password sign-in will be required on this device.",
    });
  };

  const handleTestLockNow = () => {
    lockBiometricSession("/dashboard/profile");
    router.replace("/");
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Card className="w-full max-w-2xl">
          <CardHeader>
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-10 w-full" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-10 w-full" />
            </div>
          </CardContent>
          <CardFooter>
            <Skeleton className="h-10 w-28" />
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="w-full max-w-2xl border bg-card">
        <CardHeader className="pb-4 border-b bg-muted/20">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Fingerprint className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold">
                Biometric Quick Unlock
              </CardTitle>
              <CardDescription className="text-xs">
                Unlock your active RupeeFlow session with Fingerprint, Face ID,
                or Windows Hello after reopening, 2+ minutes in background, or
                30 minutes of inactivity.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-5 space-y-4">
          {enrolledAt ? (
            <div className="flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/5 p-3.5">
              <CheckCircle2 className="h-5 w-5 text-primary flex-shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-foreground">
                  Biometric Quick Unlock is active on this device
                </p>
                <p className="text-muted-foreground">
                  Enrolled for{" "}
                  <span className="font-mono text-foreground">
                    {user?.email}
                  </span>{" "}
                  on {format(new Date(enrolledAt), "dd MMM yyyy, hh:mm a")}.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border bg-muted/30 p-3.5 text-xs text-muted-foreground space-y-1.5">
              <p className="font-medium text-foreground">
                Not enrolled on this browser/device
              </p>
              <p>
                Register your device&apos;s native biometric sensor (WebAuthn /
                Passkey) so you don&apos;t have to re-type your password when
                returning to RupeeFlow.
              </p>
              {biometricSupported === false && (
                <p className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 pt-1">
                  <ShieldAlert className="h-3.5 w-3.5 flex-shrink-0" />
                  Note: If running inside an embedded preview frame, open the
                  app in a full browser tab to use hardware biometric sensors.
                </p>
              )}
            </div>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap items-center gap-3 border-t bg-muted/10 pt-4">
          {enrolledAt ? (
            <>
              <Button
                type="button"
                variant="default"
                onClick={handleTestLockNow}
              >
                <Lock className="mr-2 h-4 w-4" />
                Lock Session Now
              </Button>
              <Button
                type="button"
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={handleDisableBiometric}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Disable Biometric Unlock
              </Button>
            </>
          ) : (
            <Button
              type="button"
              onClick={handleEnrollBiometric}
              disabled={isEnrollingBiometric}
            >
              {isEnrollingBiometric ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Waiting for Device Sensor...
                </>
              ) : (
                <>
                  <Fingerprint className="mr-2 h-4 w-4" />
                  Enable Fingerprint / Face ID Unlock
                </>
              )}
            </Button>
          )}
        </CardFooter>
      </Card>

      <Card className="w-full max-w-2xl border bg-card">
        <form onSubmit={handleUpdateProfile}>
          <CardHeader className="pb-4 border-b bg-muted/20">
            <CardTitle className="text-base font-semibold">
              Profile Details
            </CardTitle>
            <CardDescription className="text-xs">
              View and update your personal information here.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            <div className="space-y-2">
              <Label htmlFor="displayName">Display Name</Label>
              <Input
                id="displayName"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" value={user?.email || ""} disabled />
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={isProfileSubmitting}>
              {isProfileSubmitting && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Save Changes
            </Button>
          </CardFooter>
        </form>
      </Card>

      <Card className="w-full max-w-2xl border bg-card">
        <Form {...passwordForm}>
          <form onSubmit={passwordForm.handleSubmit(handleUpdatePassword)}>
            <CardHeader className="pb-4 border-b bg-muted/20">
              <CardTitle className="text-base font-semibold">
                Change Password
              </CardTitle>
              <CardDescription className="text-xs">
                Enter a new password for your account.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <FormField
                control={passwordForm.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>New Password</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        placeholder="••••••••"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={passwordForm.control}
                name="confirmPassword"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Confirm New Password</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        placeholder="••••••••"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
            <CardFooter>
              <Button type="submit" disabled={isPasswordSubmitting}>
                {isPasswordSubmitting && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Change Password
              </Button>
            </CardFooter>
          </form>
        </Form>
      </Card>
    </div>
  );
}

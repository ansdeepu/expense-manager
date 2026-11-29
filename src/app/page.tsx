import { IndianRupee } from "lucide-react";
import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-background p-4 sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-primary/15 via-background to-background"
      />

      <div className="relative z-10 w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex items-center justify-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
              <IndianRupee className="h-6 w-6" />
            </div>
            <div className="text-left">
              <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                RupeeFlow
              </h1>
              <p className="text-xs font-medium text-primary">
                Personal Finance &amp; Ledger Management
              </p>
            </div>
          </div>
        </div>

        <LoginForm />
      </div>
    </main>
  );
}

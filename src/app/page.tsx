import {
  Fingerprint,
  IndianRupee,
  Landmark,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-background p-4 sm:p-6 lg:p-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-primary/15 via-background to-background"
      />

      <div className="relative z-10 mx-auto grid w-full max-w-5xl grid-cols-1 items-stretch gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Left Column: Official RupeeFlow Branding Panel */}
        <section className="flex flex-col justify-between rounded-xl border bg-card/85 p-6 shadow-sm backdrop-blur-sm sm:p-8 lg:col-span-7">
          <div className="space-y-6">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
                <IndianRupee className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                  RupeeFlow
                </h1>
                <p className="text-xs font-medium text-primary">
                  Personal Finance &amp; Ledger Management Suite
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                Efficiently manage and monitor your accounts, bills, loans, and
                cash flow.
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                Unified multi-account tracking, split transaction ledgers, and
                monthly ecosystem reports engineered for clarity and speed.
              </p>
            </div>

            <div className="grid gap-3 pt-2 sm:grid-cols-2">
              <div className="flex items-start gap-3 rounded-lg border bg-muted/25 p-3">
                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Landmark className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-foreground">
                    Primary &amp; Bank Ecosystem
                  </h3>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                    Real-time balances across bank accounts, wallets, and cards.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-lg border bg-muted/25 p-3">
                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <TrendingUp className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-foreground">
                    Itemized Reports &amp; Loans
                  </h3>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                    Detailed category breakdowns, split items, and loan ledgers.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-lg border bg-muted/25 p-3 sm:col-span-2">
                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Fingerprint className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-foreground">
                    Biometric Quick Unlock &amp; Shared-PC Hardening
                  </h3>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                    Unlock with Fingerprint, Face ID, or Windows Hello while
                    keeping passwords strictly out of browser storage.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Access requires an authorized account
            </span>
            <span className="font-mono text-[11px]">
              WebAuthn • Anti-Autofill Protected
            </span>
          </div>
        </section>

        {/* Right Column: Core Sign-In Form & Biometric Lock Gate */}
        <section className="flex flex-col justify-center lg:col-span-5">
          <LoginForm />
        </section>
      </div>
    </main>
  );
}

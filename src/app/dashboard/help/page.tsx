"use client";

import React, { useEffect, useState } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Shapes,
  Landmark,
  ArrowRightLeft,
  ListChecks,
  Upload,
  Printer,
  MousePointerClick,
  History,
  Activity,
  Zap,
  Smartphone,
  Download,
  CheckCircle2,
  Copy,
  Check,
  Share2,
  Fingerprint,
  ShieldCheck,
  MoreVertical,
  PackageCheck,
  RefreshCw,
} from "lucide-react";
import { usePWAInstall } from "@/components/pwa-registration";
import { useToast } from "@/hooks/use-toast";

export default function HelpPage() {
  const { isInstallable, isInstalled, isInIframe, installApp } =
    usePWAInstall();
  const { toast } = useToast();
  const [appOrigin, setAppOrigin] = useState<string>("");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isRefreshingApp, setIsRefreshingApp] = useState(false);
  const [showManualStepsHighlight, setShowManualStepsHighlight] =
    useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setAppOrigin(window.location.origin);
    }
  }, []);

  const handleInstallAndroidApp = async () => {
    if (isInstallable) {
      const result = await installApp();
      if (result === "accepted") {
        toast({
          title: "Installing RupeeFlow Android App",
          description:
            "RupeeFlow is being added to your Android app drawer and home screen.",
        });
      }
      return;
    }

    setShowManualStepsHighlight(true);
    toast({
      title: isInIframe
        ? "Open in Android Chrome to Install"
        : "Use Chrome Menu to Install Android App",
      description: isInIframe
        ? "Copy the App URL below, open it directly in Google Chrome on your Android phone, and tap 'Install Android App'."
        : "Tap the three-dot menu (⋮) at the top-right of Chrome on your Android phone and select 'Install app' or 'Add to Home screen'.",
    });
  };

  const handleCopyAppUrl = async () => {
    if (!appOrigin) return;
    try {
      await navigator.clipboard.writeText(appOrigin);
      setCopiedUrl(true);
      toast({
        title: "App URL Copied",
        description:
          "Open this link in Google Chrome on your Android phone to install the app.",
      });
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      toast({
        variant: "destructive",
        title: "Copy failed",
        description: "Please copy the URL from your browser address bar.",
      });
    }
  };

  const handleShareApp = async () => {
    if (!appOrigin) return;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: "RupeeFlow Android App",
          text: "Install RupeeFlow Personal Finance & Expense Manager on Android:",
          url: appOrigin,
        });
        return;
      } catch {
        // User cancelled or share unavailable
      }
    }
    handleCopyAppUrl();
  };

  const handleForceRefreshApp = async () => {
    setIsRefreshingApp(true);
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
        await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
      }
      toast({
        title: "Cache Cleared — Reloading RupeeFlow",
        description: "Fetching the latest version of the app now...",
      });
      setTimeout(() => {
        window.location.reload();
      }, 300);
    } catch {
      window.location.reload();
    }
  };

  return (
    <div className="space-y-6">
      {/* RupeeFlow Android App Installation & APK Section */}
      <Card className="border bg-card shadow-sm">
        <CardHeader className="pb-4 border-b bg-muted/20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                <Smartphone className="h-6 w-6" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-bold tracking-tight">
                    RupeeFlow for Android
                  </CardTitle>
                  <span className="text-xs font-mono font-semibold text-primary">
                    v2.5 • WebAPK &amp; Biometric Ready
                  </span>
                </div>
                <CardDescription className="text-xs mt-1">
                  Install RupeeFlow as a standalone Android or Desktop application with
                  full-screen display, app drawer icon, and native Fingerprint /
                  Face unlock.
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
              {isInstalled ? (
                <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  App Installed &amp; Active
                </div>
              ) : (
                <Button
                  type="button"
                  onClick={handleInstallAndroidApp}
                  className="font-semibold"
                >
                  <Download className="mr-2 h-4 w-4" />
                  Install Android App
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleForceRefreshApp}
                disabled={isRefreshingApp}
                className="h-9 text-xs"
              >
                <RefreshCw
                  className={`mr-1.5 h-3.5 w-3.5 ${
                    isRefreshingApp ? "animate-spin" : ""
                  }`}
                />
                {isRefreshingApp ? "Updating..." : "Clear Cache & Reload"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyAppUrl}
                className="h-9 text-xs"
              >
                {copiedUrl ? (
                  <>
                    <Check className="mr-1.5 h-3.5 w-3.5 text-primary" />
                    Copied Link
                  </>
                ) : (
                  <>
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    Copy App Link
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleShareApp}
                title="Share Android App Link"
                className="h-9 w-9"
              >
                <Share2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5 space-y-5">
          {/* App Capabilities Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex items-start gap-2.5 rounded-lg border bg-muted/25 p-3">
              <PackageCheck className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  Native App Drawer APK
                </p>
                <p className="text-muted-foreground mt-0.5">
                  Android compiles a signed WebAPK in your phone&apos;s app
                  launcher with zero browser bars.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border bg-muted/25 p-3">
              <Fingerprint className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  Fingerprint &amp; Face Unlock
                </p>
                <p className="text-muted-foreground mt-0.5">
                  Works directly with your Android phone&apos;s hardware
                  biometric sensor.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border bg-muted/25 p-3">
              <ShieldCheck className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  Always Up-to-Date
                </p>
                <p className="text-muted-foreground mt-0.5">
                  Automatically receives new features and syncs your accounts in
                  real time.
                </p>
              </div>
            </div>
          </div>

          {/* Step-by-Step Android Installation & Standalone APK Options */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              className={`rounded-lg border p-4 space-y-3 transition-colors ${
                showManualStepsHighlight
                  ? "border-primary bg-primary/5"
                  : "bg-muted/15"
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-primary" />
                  Option 1: Direct Install on Android Phone (Recommended)
                </h3>
              </div>
              <ol className="list-decimal list-inside space-y-2 text-xs text-muted-foreground leading-relaxed">
                <li>
                  Open RupeeFlow in{" "}
                  <strong className="text-foreground">Google Chrome</strong> on
                  your Android phone
                  {appOrigin && (
                    <span className="block pl-4 mt-1 font-mono text-[11px] text-primary break-all">
                      {appOrigin}
                    </span>
                  )}
                </li>
                <li>
                  Tap the{" "}
                  <strong className="text-foreground">
                    Install Android App
                  </strong>{" "}
                  button at the top of this card and confirm{" "}
                  <strong className="text-foreground">Install</strong>.
                </li>
                <li className="flex items-start gap-1.5">
                  <span>
                    3. Alternatively, tap Chrome&apos;s top-right menu{" "}
                    <strong className="inline-flex items-center text-foreground">
                      (<MoreVertical className="h-3 w-3 inline" />)
                    </strong>{" "}
                    and tap{" "}
                    <strong className="text-foreground">Install app</strong> (or{" "}
                    <strong className="text-foreground">
                      Add to Home screen
                    </strong>
                    ).
                  </span>
                </li>
              </ol>
            </div>

            <div className="rounded-lg border bg-muted/15 p-4 space-y-3">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Download className="h-4 w-4 text-primary" />
                Option 2: Build a Standalone Android .APK File
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                If you want a standalone <code className="font-mono text-foreground">.apk</code>{" "}
                installer file to keep in your files or share directly on
                WhatsApp / Drive:
              </p>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-muted-foreground leading-relaxed">
                <li>
                  Click <strong className="text-foreground">Copy App Link</strong>{" "}
                  above to copy your RupeeFlow web address.
                </li>
                <li>
                  Visit{" "}
                  <span className="font-mono text-foreground">
                    pwabuilder.com
                  </span>{" "}
                  and paste your RupeeFlow URL.
                </li>
                <li>
                  Click{" "}
                  <strong className="text-foreground">
                    Package for Stores → Android → Download .APK
                  </strong>{" "}
                  (uses our pre-configured <code className="font-mono">manifest.json</code>{" "}
                  and 512px Android icons).
                </li>
              </ol>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Existing Getting Started Checklist */}
      <Card className="border bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ListChecks />
            <span>Getting Started Checklist</span>
          </CardTitle>
          <CardDescription>
            Follow these steps to set up your account and start tracking your
            expenses.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Accordion
            type="single"
            collapsible
            className="w-full"
            defaultValue="item-1"
          >
            <AccordionItem value="item-1">
              <AccordionTrigger>
                <div className="flex items-center gap-3">
                  <Shapes className="h-5 w-5 text-primary" />
                  <span>Step 1: Create Categories</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="pl-8 space-y-4">
                <div>
                  <p className="mb-4">
                    Categories help you organize your financial activities. You
                    can add them manually or import them from an Excel file.
                    Each sub-category is automatically assigned a serial number
                    for easy tracking.
                  </p>
                  <h4 className="font-semibold mb-2">
                    Manually Creating Categories:
                  </h4>
                  <ol className="list-decimal list-inside space-y-2 mb-4">
                    <li>
                      Navigate to the <strong>Categories</strong> page from the
                      sidebar.
                    </li>
                    <li>
                      You will see tabs for <strong>Expense</strong>,{" "}
                      <strong>Income</strong>, and{" "}
                      <strong>Bank Expense</strong> categories.
                    </li>
                    <li>
                      Click the &quot;Add Category&quot; button to create main
                      categories (e.g., &quot;Food&quot;, &quot;Transport&quot;).
                    </li>
                    <li>
                      Once a category is created, you can add sub-categories to
                      it.
                    </li>
                  </ol>
                  <h4 className="font-semibold mb-2">
                    Monthly vs. Occasional Expenses:
                  </h4>
                  <p className="text-sm text-muted-foreground mb-4">
                    For expense categories, you can define sub-categories as
                    either <strong>monthly</strong> (recurring) or{" "}
                    <strong>occasional</strong> (specific months). This helps
                    calculate an accurate budget total, which is displayed on
                    the category card.
                  </p>
                </div>

                <div className="pt-4 border-t">
                  <h4 className="font-semibold mb-2 flex items-center gap-2">
                    <Upload className="h-4 w-4" />
                    Importing from Excel:
                  </h4>
                  <p className="mb-4">
                    To quickly add many categories and sub-categories at once,
                    use the import feature.
                  </p>
                  <ol className="list-decimal list-inside space-y-2 mb-4">
                    <li>
                      Click <strong>Import from Excel</strong> on the Categories
                      page.
                    </li>
                    <li>Select your `.xlsx` or `.xls` file.</li>
                  </ol>
                  <p className="mb-2 font-medium">Excel File Format:</p>
                  <p className="text-sm text-muted-foreground mb-4">
                    The first row contains main categories. Rows below in the
                    same column are sub-categories. Imported items are
                    &quot;occasional&quot; by default.
                  </p>
                </div>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="item-2">
              <AccordionTrigger>
                <div className="flex items-center gap-3">
                  <Landmark className="h-5 w-5 text-primary" />
                  <span>Step 2: Bank Accounts &amp; Ecosystem</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="pl-8">
                <p className="mb-4">
                  Add all your financial accounts to keep track of your balances
                  in one place.
                </p>
                <ol className="list-decimal list-inside space-y-2">
                  <li>
                    Go to <strong>Bank Accounts</strong> to manage your
                    accounts.
                  </li>
                  <li>
                    Click <strong>Add Account</strong> to add a bank or credit
                    card.
                  </li>
                  <li className="flex items-start gap-2">
                    <div className="flex-shrink-0 mt-1 flex items-center gap-2">
                      <Zap className="h-5 w-5 text-primary" />
                    </div>
                    <span>
                      <strong>Ecosystem Total:</strong> This represents your
                      liquid assets. It is the sum of your{" "}
                      <strong>
                        Primary Bank Balance + Cash Wallet + Digital Wallet
                      </strong>
                      . Credit card debt is displayed for reference but is not
                      subtracted from this total.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <MousePointerClick className="h-5 w-5 mt-1 text-primary flex-shrink-0" />
                    <span>
                      Click on any account card in the Dashboard to see its full
                      transaction passbook history.
                    </span>
                  </li>
                </ol>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="item-3">
              <AccordionTrigger>
                <div className="flex items-center gap-3">
                  <ArrowRightLeft className="h-5 w-5 text-primary" />
                  <span>Step 3: Advanced Transaction Tracking</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="pl-8 space-y-4">
                <p>
                  Log daily activities to see where your money goes. The
                  Transactions page now features advanced visibility tools:
                </p>
                <ol className="list-decimal list-inside space-y-3">
                  <li>
                    <strong>Split Transactions:</strong> When adding an expense,
                    you can add multiple items. These will appear in the table
                    with <strong>itemized descriptions and amounts</strong> on
                    separate lines, giving you full visibility without extra
                    clicks.
                  </li>
                  <li className="flex items-start gap-2">
                    <History className="h-5 w-5 mt-1 text-primary flex-shrink-0" />
                    <span>
                      <strong>Historical Snapshots:</strong> In the
                      &quot;Primary&quot; tab of the Transactions page, the{" "}
                      <strong>Balance</strong> column is clickable. Clicking a
                      balance opens a window showing exactly how your Bank,
                      Cash, and Digital balances were distributed at that point
                      in time.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Printer className="h-5 w-5 mt-1 text-primary flex-shrink-0" />
                    <span>
                      To print a report, filter the transactions by date or
                      search query, then click the <strong>Print</strong>{" "}
                      button.
                    </span>
                  </li>
                </ol>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="item-4">
              <AccordionTrigger>
                <div className="flex items-center gap-3">
                  <Activity className="h-5 w-5 text-primary" />
                  <span>Step 4: Automated Bill Tracking</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="pl-8">
                <p className="mb-4">
                  The <strong>Bills &amp; Events</strong> page tracks upcoming
                  due dates.
                </p>
                <ul className="list-disc list-inside space-y-2">
                  <li>
                    <strong>Smart Matching:</strong> The system automatically
                    finds the &quot;Last Payment Date&quot; by scanning your
                    transactions. It is smart enough to look inside
                    split/multi-entry transactions to find your bill payments.
                  </li>
                  <li>
                    <strong>Recurrence:</strong> Set bills as Monthly,
                    Quarterly, or Yearly to see automated &quot;Next Due
                    Dates&quot;.
                  </li>
                  <li>
                    <strong>Notice Board:</strong> Check the Dashboard&apos;s
                    Notice Board for alerts on bills due within 10 days and
                    special events in the next 5 days.
                  </li>
                </ul>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>
    </div>
  );
}

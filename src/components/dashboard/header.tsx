"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Landmark,
  LayoutDashboard,
  ArrowRightLeft,
  IndianRupee,
  Shapes,
  FileText,
  HelpCircle,
  User,
  BookText,
  HandCoins,
  LogOut,
  Lock,
  Fingerprint,
  Menu,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { auth } from "@/lib/firebase";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useState } from "react";
import { useAuthState } from "@/hooks/use-auth-state";
import { cn } from "@/lib/utils";
import {
  isBiometricEnrolledForEmail,
  lockBiometricSession,
} from "@/lib/biometric-lock";
import {
  BiometricSetupDialog,
  useAutoBiometricSetupPrompt,
} from "@/components/dashboard/biometric-setup-dialog";

const menuItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/dashboard/transactions", label: "Transactions", icon: ArrowRightLeft },
  { href: "/dashboard/loans", label: "Loans", icon: HandCoins },
  { href: "/dashboard/bank-accounts", label: "Accounts", icon: Landmark },
  { href: "/dashboard/categories", label: "Categories", icon: Shapes },
  { href: "/dashboard/bills-and-events", label: "Bills & Events", icon: FileText },
  { href: "/dashboard/reports", label: "Reports", icon: BookText },
  { href: "/dashboard/help", label: "Help", icon: HelpCircle },
];

const generateColor = (str: string) => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  let color = "#";
  for (let i = 0; i < 3; i++) {
    const value = (hash >> (i * 8)) & 0xff;
    color += ("00" + value.toString(16)).substr(-2);
  }
  return color;
};

export function Header() {
  const [user, loading] = useAuthState();
  const [clientLoaded, setClientLoaded] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [biometricEnrolled, setBiometricEnrolled] = useState(false);
  const { promptOpen, setPromptOpen } = useAutoBiometricSetupPrompt();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    setClientLoaded(true);
  }, []);

  useEffect(() => {
    if (clientLoaded && user?.email) {
      setBiometricEnrolled(isBiometricEnrolledForEmail(user.email));
    } else {
      setBiometricEnrolled(false);
    }
  }, [clientLoaded, user?.email, pathname, promptOpen]);

  const getInitials = (name: string | null | undefined) => {
    if (!name) return "U";
    const names = name.split(" ");
    if (names.length > 1) {
      return `${names[0][0]}${names[names.length - 1][0]}`.toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  };

  const avatarColor = user?.displayName ? generateColor(user.displayName) : "#0F766E";

  if (!clientLoaded) {
    return (
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b bg-card/95 backdrop-blur px-4 md:px-6">
        <div className="flex items-center gap-3 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <IndianRupee className="h-4 w-4" />
          </div>
          <span className="text-base font-bold tracking-tight">RupeeFlow</span>
        </div>
        <Skeleton className="h-8 w-8 rounded-full" />
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 md:px-6 lg:px-8">
        <div className="flex items-center gap-3 lg:gap-6 min-w-0">
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden -ml-2"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-4">
              <SheetHeader className="border-b pb-4 mb-4 text-left">
                <SheetTitle className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <IndianRupee className="h-4 w-4" />
                  </span>
                  <span className="font-bold tracking-tight">RupeeFlow</span>
                </SheetTitle>
              </SheetHeader>
              <nav className="flex flex-col gap-1">
                {menuItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                        isActive
                          ? "bg-primary/10 text-primary font-semibold"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </SheetContent>
          </Sheet>

          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 font-semibold flex-shrink-0"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <IndianRupee className="h-4 w-4" />
            </span>
            <span className="text-base font-bold tracking-tight text-foreground">
              RupeeFlow
            </span>
          </Link>

          <nav className="hidden lg:flex items-center gap-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                    isActive
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {biometricEnrolled ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                lockBiometricSession(pathname);
                router.replace("/");
              }}
              title="Lock session (requires Fingerprint / Face ID to unlock)"
              className="h-8 gap-1.5 px-2.5 text-xs font-medium border-primary/30 text-primary hover:bg-primary/10"
            >
              <Fingerprint className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lock</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPromptOpen(true)}
              title="Enable Fingerprint / Face ID Authentication"
              className="h-8 gap-1.5 px-2.5 text-xs font-medium"
            >
              <Fingerprint className="h-3.5 w-3.5 text-primary" />
              <span className="hidden sm:inline">Enable Biometrics</span>
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="flex items-center gap-2 rounded-full p-1 h-auto hover:bg-muted/80"
              >
                <Avatar className="h-8 w-8 ring-1 ring-border">
                  {loading ? (
                    <Skeleton className="h-full w-full rounded-full" />
                  ) : (
                    <>
                      <AvatarImage src={user?.photoURL || ""} data-ai-hint="user avatar" />
                      <AvatarFallback style={{ backgroundColor: avatarColor, color: "#fff" }}>
                        {getInitials(user?.displayName)}
                      </AvatarFallback>
                    </>
                  )}
                </Avatar>
                <span className="font-medium text-sm hidden xl:block pr-2">
                  {user?.displayName}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="max-w-[200px] truncate">
                {user?.displayName || "My Account"}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <Link href="/dashboard/profile">
                <DropdownMenuItem className="cursor-pointer">
                  <User className="mr-2 h-4 w-4" />
                  <span>Profile &amp; Biometrics</span>
                </DropdownMenuItem>
              </Link>
              {biometricEnrolled ? (
                <DropdownMenuItem
                  onClick={() => {
                    lockBiometricSession(pathname);
                    router.replace("/");
                  }}
                  className="cursor-pointer"
                >
                  <Lock className="mr-2 h-4 w-4 text-primary" />
                  <span>Lock Session (Biometric)</span>
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onClick={() => setPromptOpen(true)}
                  className="cursor-pointer"
                >
                  <Fingerprint className="mr-2 h-4 w-4 text-primary" />
                  <span>Enable Fingerprint / Face ID</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => auth.signOut()}
                className="cursor-pointer text-destructive focus:text-destructive"
              >
                <LogOut className="mr-2 h-4 w-4" />
                <span>Log out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <BiometricSetupDialog
        open={promptOpen}
        onOpenChange={setPromptOpen}
        onEnrolled={() => {
          if (user?.email) {
            setBiometricEnrolled(isBiometricEnrolledForEmail(user.email));
          }
        }}
      />
    </header>
  );
}

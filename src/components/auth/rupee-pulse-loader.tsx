"use client";

import React from "react";
import { IndianRupee } from "lucide-react";

interface RupeePulseLoaderProps {
  message?: string;
  subtext?: string;
}

export function RupeePulseLoader({
  message = "Preparing sign in...",
  subtext = "Verifying secure session state",
}: RupeePulseLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[360px] w-full flex-col items-center justify-center rounded-xl border bg-card/90 p-8 text-center shadow-sm backdrop-blur-sm"
    >
      <div className="relative mb-6 flex h-20 w-20 items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-ping rounded-full bg-primary/20 duration-1000"
        />
        <span
          aria-hidden="true"
          className="absolute inset-2 animate-pulse rounded-full border-2 border-primary/35 bg-primary/10"
        />
        <div className="relative z-10 flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
          <IndianRupee className="h-6 w-6" />
        </div>
      </div>

      <h3 className="text-base font-semibold tracking-tight text-foreground">
        {message}
      </h3>
      <p className="mt-1.5 text-xs text-muted-foreground">{subtext}</p>
    </div>
  );
}

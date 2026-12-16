"use client";

import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";

// One number of an Adjust panel, before and after; the old one only where it
// moves.
export function AdjustFigure({ label, from, to }: { label: string; from: string; to: string }) {
  const moved = from !== to;
  return (
    <div className="flex min-w-20 flex-col gap-0.5 rounded-md border border-stone-800 bg-stone-900/60 px-2.5 py-1.5">
      <dt className="text-[10px] uppercase tracking-wider text-stone-500">{label}</dt>
      <dd className="flex items-center gap-1 font-display text-sm text-stone-300">
        {moved ? (
          <>
            <span className="text-stone-500">{from}</span>
            <ArrowRight className="size-3 text-stone-600" aria-hidden="true" />
          </>
        ) : null}
        <span key={to} className={cn("count-pop", moved && "text-amber-100")}>{to}</span>
      </dd>
    </div>
  );
}

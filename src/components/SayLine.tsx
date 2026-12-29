"use client";

import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { SAY_LABEL } from "@/lib/worldforge/say";

// How to say a name, as a reader sees it: one small faint line under the
// name, only where the name is the title of its own page or card
// (src/lib/worldforge/say.ts). The line is the author's own text and is
// shown as written; a screen reader hears what it is first.
export function SayLine({ say, className }: { say: string | undefined; className?: string }) {
  const t = useT();
  if (!say) return null;
  return (
    <p className={cn("text-[11px] italic leading-4 text-stone-500", className)} title={t(SAY_LABEL)} data-testid="say-line">
      <span className="sr-only">{t(SAY_LABEL)}: </span>
      {say}
    </p>
  );
}

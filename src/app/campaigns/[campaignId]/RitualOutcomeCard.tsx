"use client";

import { GameIcon } from "@/components/ui/GameIcon";
import { cn } from "@/lib/cn";
import type { RitualOutcome } from "@/lib/dm/ritual-outcome";
import { useLocale, useT, useTp } from "@/lib/locale";
import { contentName } from "@/lib/content/names";
import { CheckFrame } from "@/app/campaigns/[campaignId]/SkillCheckCard";

export function RitualOutcomeCard({ outcome }: { outcome: RitualOutcome }) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const completed = outcome.kind === "ritual-completed";
  const label = completed ? t("Ritual completed") : t("Ritual not performed");
  const spell = contentName("spells", outcome.spell, locale);
  return (
    <CheckFrame className="my-2 flex w-fit max-w-full items-start gap-2 px-3 py-2 text-sm">
      <GameIcon icon={{ kind: "action", key: "cast" }} size="size-5" className="shrink-0" />
      <div className="min-w-0">
        <p className={cn("font-semibold", completed ? "text-emerald-300" : "text-amber-300")}>{label}</p>
        <p>{outcome.caster} · {spell}</p>
        {completed ? (
          <p className="text-xs text-stone-400">
            {outcome.minutes > 0 ? <>{tp("{count} minute elapsed", "{count} minutes elapsed", { count: outcome.minutes })} · </> : null}
            {t("No spell slot spent")}
          </p>
        ) : null}
      </div>
    </CheckFrame>
  );
}

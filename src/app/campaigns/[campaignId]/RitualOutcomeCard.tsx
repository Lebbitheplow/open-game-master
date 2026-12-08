"use client";

import { GameIcon } from "@/components/ui/GameIcon";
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
    // Room at the sides for the frame's corner vines, which the last line ran into.
    <CheckFrame className="my-2 flex w-fit max-w-full items-start gap-2 px-5 py-2.5 text-sm">
      <GameIcon icon={{ kind: "action", key: "cast" }} size="size-5" className="shrink-0" />
      <div className="min-w-0">
        {/* The frame's own inks (board.css .check-card), which the day theme
            darkens: a fixed pale green or amber was unreadable on its lilac. */}
        <p className="font-semibold" style={{ color: completed ? "var(--check-pass)" : "var(--check-fail)" }}>{label}</p>
        <p>{outcome.caster} · {spell}</p>
        {completed ? (
          <p className="text-xs" style={{ color: "var(--check-dim)" }}>
            {outcome.minutes > 0 ? <>{tp("{count} minute elapsed", "{count} minutes elapsed", { count: outcome.minutes })} · </> : null}
            {t("No spell slot spent")}
          </p>
        ) : null}
      </div>
    </CheckFrame>
  );
}

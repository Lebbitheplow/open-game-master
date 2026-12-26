"use client";

import { Share2, Swords, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { useT } from "@/lib/locale";
import { useShare } from "@/components/share/useShare";
import { useShareCampaign } from "@/components/share/share-context";
import { capitalized, fightCard } from "@/lib/share/specs-logic";
import { fightGameTime, fightTableTime, type EncounterSummary } from "@/lib/dm/encounter-summary";

// After the fight (docs/vtt-parity-implementation-plan.md 4.2): small gold
// stat tiles, display numerals over eyebrow labels, fading up one after
// another. Dismissed by hand; the next fight replaces it.

function Tile({ label, value, index }: { label: string; value: number | string; index: number }) {
  return (
    <div
      className="animate-fade-up rounded-md border border-amber-900/50 bg-stone-950/70 px-2 py-1.5 text-center"
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <p className="font-display text-lg text-amber-100">{value}</p>
      <p className="eyebrow text-(length:--text-caps) text-stone-500">{label}</p>
    </div>
  );
}

export function FightSummaryCard({ summary, onDismiss, className }: { summary: EncounterSummary; onDismiss: () => void; className?: string }) {
  const t = useT();
  const { share, dialog: shareDialog } = useShare();
  const where = useShareCampaign();
  const outcome = summary.outcome.replace(/_/g, " ");
  // The fight's length is game time, six seconds a round; the real minutes
  // it took read as time at the table, below (issue 668).
  const tableTime = fightTableTime(t, summary.seconds);
  const top = [...summary.fighters].sort((a, b) => b.dealt - a.dealt)[0];
  const tiles: Array<[string, number | string]> = [
    [t("rounds"), summary.rounds],
    [t("game time"), fightGameTime(summary.rounds)],
    [t("dealt"), summary.totals.dealt],
    [t("taken"), summary.totals.taken],
    [t("healed"), summary.totals.healed],
    [t("slain"), summary.kills],
    // Foes left lying knocked out, beaten but alive (issue #667); shown only
    // when there are some, so a fight with none keeps its eight tiles.
    ...(summary.spared ? ([[t("spared"), summary.spared]] as Array<[string, number]>) : []),
    [t("nat 20s"), summary.totals.nat20s],
    [t("nat 1s"), summary.totals.nat1s],
  ];
  return (
    <section className={cn("texture-noise rounded-xl border border-amber-800/50 bg-stone-950/85 p-3 shadow-elev-1", className)} aria-label={t("After the fight")}>
      <div className="mb-2 flex items-center gap-2">
        <Swords className="size-4 text-amber-500" />
        <p className="eyebrow text-[10px] text-amber-300/80">{t("After the fight")}</p>
        <span className="text-xs capitalize text-stone-400">{outcome}</span>
        {/* The kit's own icon button: a finger-sized target with the focus
            ring every control has; the bare 22px one was neither. */}
        <KitButton
          tone="icon"
          always
          onClick={() =>
            share({
              kind: "card",
              label: t("After the fight"),
              spec: fightCard({ t, fight: { ...summary, outcome: capitalized(outcome) }, campaignName: where?.campaignName }),
              sources: {},
              campaignId: where?.campaignId,
            })
          }
          aria-label={t("Share the fight summary")}
          title={t("Share the fight summary")}
          className="-my-2 ml-auto"
        >
          <Share2 className="size-4" aria-hidden="true" />
        </KitButton>
        <KitButton tone="icon" always onClick={onDismiss} aria-label={t("Dismiss the fight summary")} className="-my-2 -mr-2">
          <X className="size-4" aria-hidden="true" />
        </KitButton>
      </div>
      <div className="stagger-up grid grid-cols-4 gap-1.5 sm:grid-cols-8">
        {tiles.map(([label, value], index) => (
          <Tile key={label} label={label} value={value} index={index} />
        ))}
      </div>
      {top && top.dealt > 0 ? (
        <p className="reveal mt-2 text-[11px] text-stone-400">
          {t("{name} struck hardest with {dealt} damage", { name: top.name, dealt: top.dealt })}
          {summary.fighters.length > 1
            ? t("; {list} (dealt/taken)", { list: summary.fighters.map((line) => `${line.name} ${line.dealt}/${line.taken}`).join(", ") })
            : ""}
          .
        </p>
      ) : null}
      {tableTime ? <p className="mt-1 text-[11px] text-stone-500">{t("{time}.", { time: tableTime })}</p> : null}
      {shareDialog}
    </section>
  );
}

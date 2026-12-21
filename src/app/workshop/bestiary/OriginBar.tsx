"use client";

import { ArrowRight, BookOpen, ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { RulebookDialog } from "@/components/rulebook/RulebookDialog";
import { addChip } from "@/app/workshop/kit";
import { AdjustPanel } from "@/app/workshop/bestiary/AdjustPanel";
import type { AdjustRecipe } from "@/lib/bestiary/adjust-logic";
import type { MonsterDraft } from "@/lib/bestiary/monster-draft";
import { originDraft, type MonsterChange, type MonsterOrigin } from "@/lib/bestiary/origin-logic";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";

// The line over a monster's block: what it was copied from, the Adjust
// button, and what has changed since with a way to put each change back.
// Both open in place, so the block they speak of stays in sight.

export type MonsterPast = { origin: MonsterOrigin | null; adjust: AdjustRecipe };

type T = (key: string, vars?: Record<string, string | number>) => string;

// A field's name as the editor below calls it; an attack, an ability or a
// trait goes by its own name.
export function changeLabel(t: T, change: MonsterChange): string {
  if (change.own) return change.label;
  return (
    ({
      cr: t("Challenge"),
      ac: t("AC"),
      maxHp: t("Hit points"),
      attacksPerTurn: t("Swings"),
      dexMod: t("Dex mod"),
      size: t("Size"),
      type: t("Type", { context: "workshop.bestiary.stats.type" }),
      speed: t("Speed"),
      resist: t("Resistant to"),
      immune: t("Immune to", { context: "workshop.bestiary.stats.immune" }),
      vulnerable: t("Vulnerable to"),
      conditionImmune: t("Immune to conditions"),
      languages: t("Languages"),
      alignment: t("Alignment"),
      abilities: t("Ability scores", { context: "workshop.bestiary.stats.abilityScores" }),
      saveMods: t("Saving throws"),
      skills: t("Skills"),
      senses: t("Senses"),
      spellcasting: t("Spellcasting"),
      regeneration: t("Regeneration"),
      routines: t("Multiattack"),
      legendaryAttacks: t("Legendary attacks"),
      lairOptions: t("Lair actions"),
      environment: t("Habitat"),
      extraDamagePerRound: t("Extra damage a round"),
    } as Record<string, string>)[change.id] ?? change.label
  );
}

// "was 13" under a number that differs from the original, pressed to put it
// back. Only where something changed, so an untouched block shows none.
export function Was({ changes, id, onReset }: { changes: MonsterChange[]; id: string; onReset: (change: MonsterChange) => void }) {
  const t = useT();
  const change = changes.find((entry) => entry.id === id);
  if (!change) return null;
  return (
    <button
      type="button"
      onClick={() => onReset(change)}
      title={t("Put it back")}
      aria-label={t("{name} was {value}. Put it back.", { name: changeLabel(t, change), value: change.from })}
      className="live-in motion-press tap-reach mt-0.5 inline-flex w-fit items-center gap-1 text-[11px] text-amber-300/80 hover:text-amber-200"
      data-testid={`was-${id}`}
    >
      <RotateCcw className="size-3" aria-hidden="true" /> {t("was {value}", { value: change.from })}
    </button>
  );
}

export function OriginBar({
  draft,
  past,
  changes,
  onChange,
  onLook,
  campaignId,
  onModelPart,
}: {
  draft: MonsterDraft;
  past: MonsterPast;
  changes: MonsterChange[];
  onChange: (draft: MonsterDraft, past?: MonsterPast) => void;
  onLook: (look: string) => void;
  campaignId?: string;
  // A model's suggestion was taken: the entry says so for good.
  onModelPart?: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState<"adjust" | "changes" | null>(null);
  const [reading, setReading] = useState(false);
  const { origin, adjust } = past;
  const toggle = (which: "adjust" | "changes") => setOpen((current) => (current === which ? null : which));

  async function putAllBack() {
    if (!origin) return;
    const sure = await appConfirm(t("Every number, attack and line goes back to how it was. The name stays, and nothing is saved until you save."), {
      title: t("Put everything back?"),
      actionLabel: t("Put everything back"),
    });
    if (sure) {
      onChange(originDraft(origin, draft.name), { origin, adjust: {} });
      setOpen(null);
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="origin-bar">
      <div className="panel flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-xs text-stone-400">
        {origin ? (
          <span className="min-w-0 flex-1 basis-48">
            {origin.own
              ? t("Adjusted from how you built it.")
              : origin.document
                ? t("Copied from {name} ({document}).", { name: origin.name, document: origin.document })
                : t("Copied from your own {name}.", { name: origin.name })}{" "}
            {changes.length ? null : <span className="text-stone-500">{t("Nothing changed from it yet.")}</span>}
          </span>
        ) : (
          <span className="min-w-0 flex-1 basis-48">{t("Make it tougher, turn it into a boss, or give it a new theme.")}</span>
        )}
        {origin?.rulebook ? (
          <button type="button" onClick={() => setReading(true)} className={cn(ui.btnSmall, addChip, "gap-1")}>
            <BookOpen className="size-3.5" aria-hidden="true" /> {t("Read it in the rulebook", { context: "workshop.bestiary.printed.read" })}
          </button>
        ) : null}
        {changes.length ? (
          <button type="button" onClick={() => toggle("changes")} aria-expanded={open === "changes"} className={cn(ui.btnSmall, addChip, "gap-1")} data-testid="changes-open">
            {t("What changed ({count})", { count: changes.length })}
            <ChevronDown className={cn("size-3.5 transition-transform duration-200", open === "changes" && "rotate-180")} aria-hidden="true" />
          </button>
        ) : null}
        <button type="button" onClick={() => toggle("adjust")} aria-expanded={open === "adjust"} className={cn(ui.btnSmall, addChip, "gap-1 border-amber-500/40 text-amber-100")} data-testid="adjust-open">
          <SlidersHorizontal className="size-3.5" aria-hidden="true" /> {t("Adjust")}
        </button>
        {origin?.rulebook ? <RulebookDialog open={reading} onOpenChange={setReading} startAt={origin.rulebook} /> : null}
      </div>

      {open === "adjust" ? (
        <AdjustPanel
          draft={draft}
          origin={origin}
          adjust={adjust}
          campaignId={campaignId}
          onApply={(next, from, recipe, look, fromModel) => {
            onChange(next, { origin: from, adjust: recipe });
            if (look) onLook(look);
            if (fromModel) onModelPart?.();
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}

      {open === "changes" && changes.length ? (
        <section aria-label={t("What changed")} className="reveal panel rounded-lg px-3 py-2" data-testid="changes-list">
          <ul className="stagger divide-y divide-stone-800/70 text-xs">
            {changes.map((change) => {
              const label = changeLabel(t, change);
              return (
                <li key={change.id} className="flex items-start gap-2 py-1.5" data-change={change.id}>
                  <span className="min-w-0 flex-1 leading-relaxed">
                    <span className="font-display tracking-wide text-amber-100">{label}</span>{" "}
                    {change.from === "" ? (
                      <span className="text-stone-300"><span className="text-emerald-300/90">{t("added")}</span> {change.to}</span>
                    ) : change.to === "" ? (
                      <span className="text-stone-500"><span className="text-red-300/90">{t("removed")}</span> {change.from}</span>
                    ) : (
                      <>
                        <span className="text-stone-500">{change.from}</span>
                        <ArrowRight className="mx-1 inline size-3 text-stone-600" aria-label={t("now")} role="img" />
                        <span className="text-stone-200">{change.to}</span>
                      </>
                    )}
                  </span>
                  <button type="button" onClick={() => onChange(change.reset(draft))} aria-label={t("Put {name} back", { name: label })} className={cn(ui.btnSmall, addChip, "shrink-0 gap-1")}>
                    <RotateCcw className="size-3" aria-hidden="true" /> {t("Put back")}
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" onClick={() => void putAllBack()} className={cn(ui.btnSmall, addChip, "my-1")}>
            {t("Put everything back")}
          </button>
        </section>
      ) : null}
    </div>
  );
}

"use client";

import { useState } from "react";
import { Dices, Loader2, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { Field } from "@/app/workshop/kit";
import { CR_CHOICES } from "@/app/workshop/bestiary/types";
import { crLabel } from "@/lib/bestiary/derive-cr";
import { DRAFT_ROLES, ENVIRONMENTS, IDEA_MAX, type DraftPicks, type DraftRole, type Environment } from "@/lib/bestiary/creature-draft-logic";
import type { MonsterDraft, MonsterReadout } from "@/lib/bestiary/monster-draft";
import { useT } from "@/lib/locale";

// "Draft a creature" (the Create chooser's Draft way for creatures): a line
// or two, a challenge rating, a part in the fight and a place, all picked.
// A model chooses kit parts from the bestiary's catalogue, or with no model
// (or by choice) the catalogue is rolled; either way every number is the
// rating's (src/lib/bestiary/creature-draft-logic.ts). The result shows its
// challenge rating with the working, and opens in the editor unsaved.

export type DraftedCreature = {
  draft: MonsterDraft;
  desc: string;
  readout: MonsterReadout;
  picks: DraftPicks;
  drafted: "ai" | "rolled";
  dropped: string[];
};

const ROLE_WORDS = (t: ReturnType<typeof useT>): Record<DraftRole, { label: string; hint: string }> => ({
  standard: { label: t("Standard", { context: "workshop.bestiary.draft.role" }), hint: t("One of several, at the rating as it is.") },
  minion: { label: t("Minion", { context: "workshop.bestiary.draft.role" }), hint: t("Weak alone, met in numbers.") },
  elite: { label: t("Elite", { context: "workshop.bestiary.draft.role" }), hint: t("The best of its kind: tougher, still at the rating.") },
  boss: { label: t("Boss", { context: "workshop.bestiary.draft.role" }), hint: t("Fights the party alone, with legendary actions.") },
});

const PLACE_WORDS = (t: ReturnType<typeof useT>): Record<Environment, string> => ({
  any: t("Anywhere", { context: "workshop.bestiary.draft.place" }),
  arctic: t("Arctic"),
  coast: t("Coast"),
  desert: t("Desert"),
  forest: t("Forest"),
  grassland: t("Grassland"),
  hill: t("Hills"),
  mountain: t("Mountains"),
  swamp: t("Swamp"),
  underdark: t("Underground"),
  underwater: t("Underwater"),
  urban: t("Town and city"),
});

const CR_OPTIONS = CR_CHOICES.map((cr) => ({ value: String(cr), label: crLabel(cr) }));

export function CreatureDraftPanel({
  campaignId,
  offersAi,
  onOpen,
}: {
  campaignId: string;
  // A story model is set up on this host; without one only rolling is offered.
  offersAi: boolean;
  onOpen: (drafted: DraftedCreature) => void;
}) {
  const t = useT();
  const roles = ROLE_WORDS(t);
  const places = PLACE_WORDS(t);
  const [idea, setIdea] = useState("");
  const [cr, setCr] = useState(2);
  const [role, setRole] = useState<DraftRole>("standard");
  const [environment, setEnvironment] = useState<Environment>("any");
  const [busy, setBusy] = useState<"ai" | "roll" | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<DraftedCreature | null>(null);
  const [rolls, setRolls] = useState(0);

  async function draft(mode: "ai" | "roll") {
    setBusy(mode);
    setError("");
    const seed = mode === "roll" ? `roll-${rolls}` : undefined;
    if (mode === "roll") setRolls((count) => count + 1);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/bestiary/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, idea, cr, role, environment, ...(seed ? { seed } : {}) }),
      }).catch(() => null);
      const payload = (await response?.json().catch(() => ({}))) as Partial<DraftedCreature> & { error?: string };
      if (!response?.ok || !payload.draft || !payload.readout || !payload.picks) {
        setError(payload?.error ?? t("That could not be drafted. Roll one instead, or try again."));
        return;
      }
      setResult(payload as DraftedCreature);
    } finally {
      setBusy(null);
    }
  }

  const derived = result?.readout.derived ?? null;
  return (
    <div className="space-y-3" data-testid="creature-draft">
      <Field as="label" label={t("The idea, in a line or two")} hint={t("What it is and how it fights. Names and look come from this; every number comes from the challenge rating.")}>
        <textarea
          value={idea}
          onChange={(event) => setIdea(event.target.value.slice(0, IDEA_MAX))}
          rows={2}
          maxLength={IDEA_MAX}
          placeholder={t("A drowned knight that guards the sunken chapel, slow and relentless.")}
          className={cn(ui.input, "min-h-16 resize-y")}
          data-testid="creature-draft-idea"
        />
      </Field>
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
        <Field label={t("Challenge rating")}>
          <Select label={t("Challenge rating")} value={String(cr)} onChange={(next) => setCr(Number(next))} options={CR_OPTIONS} />
        </Field>
        <Field label={t("Where it is met")}>
          <Select label={t("Where it is met")} value={environment} onChange={(next) => setEnvironment(next as Environment)} options={ENVIRONMENTS.map((value) => ({ value, label: places[value] }))} />
        </Field>
      </div>
      <fieldset className="space-y-1">
        <legend className="font-display text-[11px] tracking-[0.1em] text-amber-300/85">{t("Part in the fight")}</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Part in the fight")} data-pill-group="">
          {DRAFT_ROLES.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={role === value}
              data-on={role === value ? "" : undefined}
              onClick={() => setRole(value)}
              className={cn(ui.btnSmall, "min-h-11 sm:min-h-8", role === value && "border-amber-400/60 bg-amber-500/15 text-amber-100")}
              title={roles[value].hint}
            >
              {roles[value].label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-stone-500">{roles[role].hint}</p>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        {offersAi ? (
          <button type="button" disabled={busy !== null} onClick={() => void draft("ai")} className={ui.btnPrimary} data-testid="creature-draft-ai">
            {busy === "ai" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
            {t("Draft with AI")}
          </button>
        ) : null}
        <button type="button" disabled={busy !== null} onClick={() => void draft("roll")} className={offersAi ? ui.btnSecondary : ui.btnPrimary} data-testid="creature-draft-roll">
          {busy === "roll" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Dices className="size-4" aria-hidden="true" />}
          {result?.drafted === "rolled" ? t("Roll again") : t("Roll a draft")}
        </button>
      </div>
      {!offersAi ? (
        <p className="text-[11px] text-stone-500">{t("This server has no text model, so the draft is rolled from the catalogue: a kind, a size, kit parts and a trait that fit the place and the part. An admin adds a model under Admin > Text model defaults.")}</p>
      ) : null}
      {error ? <p role="alert" className="motion-shake text-xs text-red-400">{error}</p> : null}
      {result && derived ? (
        <section key={`${result.draft.name}-${rolls}`} className="live-in panel space-y-2 rounded-lg p-3" aria-label={t("The draft")} data-testid="creature-draft-result" data-drafted={result.drafted}>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-display tracking-wide text-amber-50">{result.draft.name}</h4>
            <span className="rounded-sm border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 font-display text-[10px] tracking-wider text-amber-300">{t("CR {cr}", { cr: crLabel(result.draft.stats.cr) })}</span>
            <span className={cn("rounded-sm border px-1.5 py-0.5 font-display text-[10px] tracking-wider", result.drafted === "ai" ? "border-sky-400/30 bg-sky-400/10 text-sky-200" : "border-stone-600 text-stone-300")}>
              {result.drafted === "ai" ? t("AI-drafted") : t("Rolled")}
            </span>
          </div>
          <p className="text-xs text-stone-300">
            {t("{size} {type}, AC {ac}, {hp} hit points, {attack} at +{bonus}.", {
              size: result.draft.stats.size ?? "Medium",
              type: result.draft.stats.type ?? "monstrosity",
              ac: result.draft.stats.ac,
              hp: result.draft.stats.maxHp,
              attack: result.draft.stats.attacks[0]?.name ?? t("no attack"),
              bonus: result.draft.stats.attacks[0]?.toHit ?? 0,
            })}
          </p>
          {result.desc ? <p className="text-xs italic text-stone-400">{result.desc}</p> : null}
          <ul className="flex flex-wrap gap-1" aria-label={t("What was picked")}>
            {[
              result.picks.classId,
              ...result.picks.features,
              result.picks.damage,
              result.picks.onHit,
              ...result.picks.resist.map((type) => t("resists {type}", { type })),
              ...result.picks.immune.map((type) => t("immune to {type}", { type })),
              ...result.picks.senses,
              ...result.picks.movement,
              result.picks.trait?.name,
            ]
              .filter((entry): entry is string => Boolean(entry))
              .map((entry) => (
                <li key={entry} className="rounded-full border border-stone-700 px-2 py-0.5 text-[11px] text-stone-300">{entry}</li>
              ))}
          </ul>
          <details className="group rounded-md border border-stone-800 px-2" data-testid="creature-draft-working">
            <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs text-stone-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 sm:min-h-8">
              {t("The numbers derive challenge {cr}: show the working", { cr: crLabel(derived.cr) })}
            </summary>
            <ul className="space-y-0.5 pb-2 text-[11px] text-stone-400">
              {derived.parts.map((part) => (
                <li key={`${part.label}-${part.value}`}>
                  <span className="text-stone-200">{part.label}</span> {part.value}: {part.detail}
                </li>
              ))}
            </ul>
          </details>
          {result.dropped.length ? (
            <p className="text-[11px] text-amber-300" data-testid="creature-draft-dropped">
              {t("Left out because it is not in the catalogue: {list}.", { list: result.dropped.join("; ") })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onOpen(result)} className={ui.btnPrimary} data-testid="creature-draft-open">
              {t("Open it in the editor")}
            </button>
            <p className="self-center text-[11px] text-stone-500">{t("It is not kept until you save it there.")}</p>
          </div>
        </section>
      ) : null}
    </div>
  );
}

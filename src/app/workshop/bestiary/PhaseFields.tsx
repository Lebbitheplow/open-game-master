"use client";

import { Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { MonsterTile, ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { ContentPick } from "@/components/ui/ContentPick";
import { Field, chip, chipOn, chipRow } from "@/app/workshop/kit";
import { AbilitiesEditor } from "@/app/workshop/bestiary/BlockActionFields";
import { SpellcastingEditor } from "@/app/workshop/bestiary/SpellcastingFields";
import { abilityFromLine, abilityKey } from "@/lib/dm/monster-abilities";
import type { MonsterSpellcasting } from "@/lib/dm/monster-spellcasting";
import { AttackEditor } from "@/app/campaigns/[campaignId]/MonsterFields";
import { TermPicker } from "@/app/campaigns/[campaignId]/MonsterKitFields";
import { CONDITIONS, DAMAGE_TYPES } from "@/lib/bestiary/kit";
import { CONDITION_BLURBS, DAMAGE_TYPE_BLURBS, glossaryFor } from "@/lib/help/terms";
import type { MonsterDraft } from "@/lib/bestiary/monster-draft";
import { MAX_PHASES, PHASE_LINE_MAX, PHASE_NAME_MAX, phaseLine, type MonsterPhase } from "@/lib/bestiary/phase-logic";
import { DEFAULT_FADE, MAX_REGIONAL, REGIONAL_LINE_MAX } from "@/lib/bestiary/regional-logic";
import { formPlaceholder } from "@/lib/placeholders";
import { creatureTypeOf } from "@/lib/bestiary/creature-type";
import { useT } from "@/lib/locale";

// The monster editor's Phases and Regional effects groups (MonsterEditor.tsx).
// A phase is written as the changes it makes to the block, each one a pick
// over the block's own fields (its attacks with the attack editor, its
// defences with the damage and condition chips, its look with the bestiary
// search); what is left alone stays as the block has it. The server switches
// to it in a fight (src/lib/dm/enemy-phase.ts). Regional effects are lines
// about the land the creature's presence changes, kept apart from its lair's
// actions, which the world makes facts of its home while it lives.

const PHASE_TRAITS = 6;

// The block's specials a phase can take away: those the engine runs, from
// the specials list and the printed lines it reads the same way.
function blockSpecialNames(stats: MonsterDraft["stats"]): string[] {
  const names = [
    ...(stats.specials ?? []).map((entry) => entry.name),
    ...(stats.traits ?? [])
      .map(abilityFromLine)
      .filter((entry) => entry && (entry.recharge || entry.perDay || entry.perRest || entry.save || entry.damage))
      .map((entry) => entry?.name ?? ""),
  ].filter(Boolean);
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = abilityKey(name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const FRESH_CASTING: MonsterSpellcasting = { dc: 13, attack: 5, ability: "int", slots: {}, spells: [] };

type Phases = MonsterPhase[];

const STARTS: Array<{ value: string; label: string }> = [
  { value: "75", label: "When it falls to three quarters of its hit points" },
  { value: "50", label: "When it is bloodied (half its hit points)" },
  { value: "25", label: "When it falls to a quarter of its hit points" },
  { value: "0", label: "When it drops to 0 hit points (it rises again)" },
];

const FADES = ["1d10", "1d4", "2d6", "3d10", "7", "0"] as const;

function fadeLabel(dice: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (dice === "0") return t("At once, the moment it dies");
  return dice === DEFAULT_FADE ? t("Over {dice} days (the books' usual)", { dice }) : t("Over {dice} days", { dice });
}

export function PhasesEditor({ draft, onChange }: { draft: MonsterDraft; onChange: (draft: MonsterDraft) => void }) {
  const t = useT();
  const phases: Phases = draft.stats.phases ?? [];
  const setPhases = (next: Phases) => onChange({ ...draft, stats: { ...draft.stats, phases: next.length ? next : undefined } });
  const setPhase = (index: number, patch: Partial<MonsterPhase>) =>
    setPhases(phases.map((phase, at) => (at === index ? withPatch(phase, patch) : phase)));
  // A field set back to the block's own value is no change at all.
  const withPatch = (phase: MonsterPhase, patch: Partial<MonsterPhase>): MonsterPhase => {
    const next: MonsterPhase = { ...phase, ...patch };
    for (const key of Object.keys(patch) as Array<keyof MonsterPhase>) {
      if (next[key] === undefined) delete next[key];
    }
    return next;
  };
  const add = () => {
    const last = phases[phases.length - 1];
    // The next phase starts lower than the one before it.
    const at = last ? (last.at > 50 ? 50 : last.at > 25 ? 25 : 0) : 50;
    setPhases([...phases, { name: t("Phase {count}", { count: phases.length + 2 }), at, ...(at === 0 ? { freshHp: Math.max(1, Math.round(draft.stats.maxHp / 2)) } : {}) }]);
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] leading-snug text-stone-500">
        {t("A phase changes the block partway through a fight. The server switches to it when the creature's hit points fall past the line you pick, once, and tells the table in one line. Anything a phase leaves alone stays as the block has it.")}
      </p>
      {phases.length ? (
        <ol className="stagger-up flex flex-col gap-3">
          {phases.map((phase, index) => (
            <PhaseCard
              key={index}
              index={index}
              phase={phase}
              draft={draft}
              onPatch={(patch) => setPhase(index, patch)}
              onRemove={() => setPhases(phases.filter((_, at) => at !== index))}
            />
          ))}
        </ol>
      ) : (
        <p className="text-[11px] text-stone-500">{t("No phases: it fights with this block from first blow to last.")}</p>
      )}
      {phases.length < MAX_PHASES ? (
        <button type="button" onClick={add} className={cn(ui.btnSmall, "w-fit pointer-coarse:min-h-10")}>
          <Plus className="size-3.5" />
          {t("Add a phase")}
        </button>
      ) : (
        <p className="text-[11px] text-stone-500">{t("A block holds {count} phases.", { count: MAX_PHASES })}</p>
      )}
    </div>
  );
}

function PhaseCard({
  index,
  phase,
  draft,
  onPatch,
  onRemove,
}: {
  index: number;
  phase: MonsterPhase;
  draft: MonsterDraft;
  onPatch: (patch: Partial<MonsterPhase>) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const stats = draft.stats;
  const type = creatureTypeOf(stats);
  const startOptions = [
    ...STARTS.map((start) => ({ value: start.value, label: t(start.label) })),
    ...(STARTS.some((start) => Number(start.value) === phase.at) ? [] : [{ value: String(phase.at), label: t("When it falls to {share}% of its hit points", { share: phase.at }) }]),
  ];
  // The attack editor works on a block, so it is handed one whose attacks
  // are the phase's.
  const attackDraft: MonsterDraft = { ...draft, stats: { ...stats, attacks: phase.attacks ?? [] } };
  const blockSpecials = blockSpecialNames(stats);
  const dropped = new Set((phase.dropSpecials ?? []).map(abilityKey));
  const castingMode = phase.dropSpellcasting ? "none" : phase.spellcasting ? "new" : "same";
  const traits = phase.traits ?? [];
  const setTraits = (next: string[]) => onPatch({ traits: next.length ? next : undefined });
  const title = t("Phase {count}", { count: index + 2 });
  return (
    <li data-phase-card={index} className="reveal flex flex-col gap-2.5 rounded-lg border border-violet-500/25 bg-violet-950/10 p-3">
      <div className="flex items-start justify-between gap-2">
        <Field as="label" label={title} className="flex-1">
          <input
            value={phase.name}
            maxLength={PHASE_NAME_MAX}
            onChange={(event) => onPatch({ name: event.target.value })}
            placeholder={t("Molten Fury")}
            className={cn(ui.input, "w-full")}
          />
        </Field>
        <button type="button" onClick={onRemove} aria-label={t("Remove {name}", { name: phase.name || title })} className={cn(ui.iconAction, "pk-always pk-tap mt-5")}>
          <Trash2 className="size-3.5" />
        </button>
      </div>
      <Field label={t("When it starts")}>
        <Select
          label={t("When {name} starts", { name: phase.name || title })}
          value={String(phase.at)}
          onChange={(value) => {
            const at = Number(value);
            onPatch({ at, ...(at === 0 && phase.freshHp === undefined ? { freshHp: Math.max(1, Math.round(stats.maxHp / 2)) } : {}) });
          }}
          options={startOptions}
          size="sm"
        />
      </Field>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <Field label={t("Armour class")}>
          <NumberStepper
            min={1}
            max={30}
            value={phase.ac ?? stats.ac}
            onChange={(ac) => onPatch({ ac: ac === stats.ac ? undefined : ac })}
            label={t("Armour class in {name}", { name: phase.name || title })}
            className="w-fit"
          />
        </Field>
        <Field label={t("Attacks a turn")}>
          <NumberStepper
            min={1}
            max={10}
            value={phase.attacksPerTurn ?? stats.attacksPerTurn ?? 1}
            onChange={(count) => onPatch({ attacksPerTurn: count === (stats.attacksPerTurn ?? 1) ? undefined : count })}
            label={t("Attacks a turn in {name}", { name: phase.name || title })}
            className="w-fit"
          />
        </Field>
        <Field label={t("Legendary actions")}>
          <Select
            label={t("Legendary actions a round in {name}", { name: phase.name || title })}
            value={phase.legendaryActions === undefined ? "same" : String(phase.legendaryActions)}
            onChange={(value) => onPatch({ legendaryActions: value === "same" ? undefined : Number(value) })}
            options={[{ value: "same", label: t("As the block") }, ...[1, 2, 3, 4, 5].map((count) => ({ value: String(count), label: t("{count} a round", { count }) }))]}
            size="sm"
            className="min-w-36"
          />
        </Field>
        <Field label={t("Fresh hit points")} hint={phase.at === 0 ? t("Needed: it rises with these.") : undefined}>
          <span className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={phase.freshHp !== undefined}
              disabled={phase.at === 0}
              onChange={(event) => onPatch({ freshHp: event.target.checked ? Math.max(1, Math.round(stats.maxHp / 2)) : undefined })}
              aria-label={t("Start {name} with a fresh pool of hit points", { name: phase.name || title })}
              className="size-5 accent-violet-400"
            />
            {phase.freshHp !== undefined ? (
              <NumberStepper
                min={1}
                max={2000}
                value={phase.freshHp}
                onChange={(freshHp) => onPatch({ freshHp })}
                label={t("Fresh hit points in {name}", { name: phase.name || title })}
                className="w-fit"
              />
            ) : null}
          </span>
        </Field>
      </div>
      <Field label={t("Its attacks from now on")} hint={phase.attacks?.length ? t("These replace the block's attacks.") : t("None added: it keeps the block's attacks.")}>
        <div data-kit-reused="attacks">
          <AttackEditor draft={attackDraft} onChange={(next) => onPatch({ attacks: next.stats.attacks.length ? next.stats.attacks : undefined })} />
        </div>
      </Field>
      <Field
        label={t("Its specials from now on")}
        hint={phase.specials?.length ? t("One named as the block's replaces it; the rest are added. Each starts this phase ready.") : t("None added: it keeps the block's.")}
      >
        <div data-kit-reused="specials">
          <AbilitiesEditor
            draft={{ ...draft, stats: { ...stats, specials: phase.specials } }}
            onChange={(next) => onPatch({ specials: next.stats.specials?.length ? next.stats.specials : undefined })}
          />
        </div>
      </Field>
      {blockSpecials.length ? (
        <Field label={t("Specials it loses")} hint={t("Picked ones it can no longer use from this phase on.")}>
          <div role="group" aria-label={t("Specials {name} loses", { name: phase.name || title })} className={cn("stagger-pop", chipRow)}>
            {blockSpecials.map((special) => {
              const on = dropped.has(abilityKey(special));
              return (
                <button
                  key={special}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const next = on ? (phase.dropSpecials ?? []).filter((entry) => abilityKey(entry) !== abilityKey(special)) : [...(phase.dropSpecials ?? []), special];
                    onPatch({ dropSpecials: next.length ? next : undefined });
                  }}
                  className={cn(ui.btnSmall, chip, "normal-case", on && chipOn)}
                >
                  {special}
                </button>
              );
            })}
          </div>
        </Field>
      ) : null}
      <Field label={t("Its spellcasting")} hint={castingMode === "new" ? t("Its slots and daily spells start this phase unspent.") : undefined}>
        <div className="flex flex-col gap-2">
          <Select
            label={t("Spellcasting in {name}", { name: phase.name || title })}
            value={castingMode}
            onChange={(value) =>
              onPatch(
                value === "new"
                  ? { spellcasting: phase.spellcasting ?? stats.spellcasting ?? FRESH_CASTING, dropSpellcasting: undefined }
                  : value === "none"
                    ? { spellcasting: undefined, dropSpellcasting: true }
                    : { spellcasting: undefined, dropSpellcasting: undefined },
              )
            }
            options={[
              { value: "same", label: stats.spellcasting ? t("As the block") : t("As the block (no spells)") },
              { value: "new", label: t("Different spells") },
              ...(stats.spellcasting ? [{ value: "none", label: t("It casts no more") }] : []),
            ]}
            size="sm"
            className="min-w-44"
          />
          {castingMode === "new" ? (
            <div data-kit-reused="spellcasting" className="reveal">
              <SpellcastingEditor
                draft={{ ...draft, stats: { ...stats, spellcasting: phase.spellcasting } }}
                onChange={(next) =>
                  onPatch(next.stats.spellcasting ? { spellcasting: next.stats.spellcasting, dropSpellcasting: undefined } : { spellcasting: undefined, dropSpellcasting: stats.spellcasting ? true : undefined })
                }
              />
            </div>
          ) : null}
        </div>
      </Field>
      <div data-kit-reused="defences" className="grid gap-2 sm:grid-cols-2">
        <TermPicker
          label={t("Resistant to")}
          value={phase.resist ?? stats.resist}
          known={DAMAGE_TYPES}
          onChange={(resist) => onPatch({ resist: resist === stats.resist ? undefined : resist })}
          glossary={glossaryFor(DAMAGE_TYPES, DAMAGE_TYPE_BLURBS)}
        />
        <TermPicker
          label={t("Immune to", { context: "workshop.bestiary.stats.immune" })}
          value={phase.immune ?? stats.immune}
          known={DAMAGE_TYPES}
          onChange={(immune) => onPatch({ immune: immune === stats.immune ? undefined : immune })}
          glossary={glossaryFor(DAMAGE_TYPES, DAMAGE_TYPE_BLURBS)}
        />
        <TermPicker
          label={t("Vulnerable to")}
          value={phase.vulnerable ?? stats.vulnerable}
          known={DAMAGE_TYPES}
          onChange={(vulnerable) => onPatch({ vulnerable: vulnerable === stats.vulnerable ? undefined : vulnerable })}
          glossary={glossaryFor(DAMAGE_TYPES, DAMAGE_TYPE_BLURBS)}
        />
        <TermPicker
          label={t("Condition immunities")}
          value={phase.conditionImmune ?? stats.conditionImmune}
          known={CONDITIONS}
          onChange={(conditionImmune) => onPatch({ conditionImmune: conditionImmune === stats.conditionImmune ? undefined : conditionImmune })}
          glossary={glossaryFor(CONDITIONS, CONDITION_BLURBS)}
        />
      </div>
      <Field label={t("Lines it gains")} hint={t("A new trait or legendary option, written as the block writes its own.")}>
        <div className="flex flex-col gap-1.5">
          {traits.map((line, at) => (
            <span key={at} className="reveal flex items-start gap-1.5">
              <textarea
                value={line}
                rows={2}
                onChange={(event) => setTraits(traits.map((entry, where) => (where === at ? event.target.value : entry)))}
                aria-label={t("Line {count} gained in {name}", { count: at + 1, name: phase.name || title })}
                className={cn(ui.input, "min-w-0 flex-1 resize-y")}
              />
              <button type="button" onClick={() => setTraits(traits.filter((_, where) => where !== at))} aria-label={t("Remove line {count}", { count: at + 1 })} className={cn(ui.iconAction, "pk-always pk-tap")}>
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {traits.length < PHASE_TRAITS ? (
            <button type="button" onClick={() => setTraits([...traits, ""])} className={cn(ui.btnSmall, "w-fit pointer-coarse:min-h-10")}>
              <Plus className="size-3" />
              {t("Add a line")}
            </button>
          ) : null}
        </div>
      </Field>
      <Field label={t("How it looks")} hint={t("Its token wears this creature's picture from this phase on.")}>
        {phase.look ? (
          <span className="motion-pop flex items-center gap-2 text-xs text-stone-300">
            <MonsterTile type={type} art={formPlaceholder(phase.look, type, { seed: draft.name })} size="size-10" className="rounded-full" />
            <span className="capitalize">{phase.look.replace(/-/g, " ")}</span>
            <button type="button" onClick={() => onPatch({ look: undefined })} aria-label={t("Keep its own look in {name}", { name: phase.name || title })} className={cn(ui.iconAction, "pk-always pk-tap")}>
              <X className="size-3.5" />
            </button>
          </span>
        ) : (
          <ContentPick
            kind="monsters"
            label={t("Find a creature it looks like")}
            placeholder={t("Looks like... fire elemental, wraith, young red dragon")}
            onPick={(entry) => onPatch({ look: entry.source === "homebrew" ? entry.name : entry.slug })}
          />
        )}
      </Field>
      <Field as="label" label={t("What the table is told")} hint={t("Left empty: \"{line}\"", { line: phaseLine(draft.name || t("It"), { ...phase, line: undefined }) })}>
        <textarea
          value={phase.line ?? ""}
          rows={2}
          maxLength={PHASE_LINE_MAX}
          onChange={(event) => onPatch({ line: event.target.value || undefined })}
          placeholder={t("Its scales crack and fire pours out.")}
          className={cn(ui.input, "resize-y")}
        />
      </Field>
    </li>
  );
}

export function RegionalEditor({ draft, onChange }: { draft: MonsterDraft; onChange: (draft: MonsterDraft) => void }) {
  const t = useT();
  const regional = draft.stats.regional;
  const effects = regional?.effects ?? [];
  const fadeDays = regional?.fadeDays ?? DEFAULT_FADE;
  const set = (next: string[], fade = fadeDays) =>
    onChange({ ...draft, stats: { ...draft.stats, regional: next.length ? { effects: next, fadeDays: fade } : undefined } });
  const fades = [...FADES, ...(FADES.includes(fadeDays as (typeof FADES)[number]) ? [] : [fadeDays])];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] leading-snug text-stone-500">
        {t("What its presence does to the land around its home. Give a Cast member this block and a place to live, and each line becomes a fact of that place while it lives: the GM's until the party goes there, then the party's. After it dies they fade.")}
      </p>
      {effects.length ? (
        <ul className="stagger-up flex flex-col gap-1.5">
          {effects.map((line, at) => (
            <li key={at} data-regional-line={at} className="reveal flex items-start gap-1.5">
              <textarea
                value={line}
                rows={2}
                maxLength={REGIONAL_LINE_MAX}
                onChange={(event) => set(effects.map((entry, where) => (where === at ? event.target.value : entry)))}
                aria-label={t("Regional effect {count}", { count: at + 1 })}
                className={cn(ui.input, "min-w-0 flex-1 resize-y")}
              />
              <button type="button" onClick={() => set(effects.filter((_, where) => where !== at))} aria-label={t("Remove regional effect {count}", { count: at + 1 })} className={cn(ui.iconAction, "pk-always pk-tap")}>
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[11px] text-stone-500">{t("None: it leaves the land as it found it. Borrow a book creature's from Borrow from the books, or write your own.")}</p>
      )}
      {effects.length < MAX_REGIONAL ? (
        <button type="button" onClick={() => set([...effects, ""])} className={cn(ui.btnSmall, "w-fit pointer-coarse:min-h-10")}>
          <Plus className="size-3.5" />
          {t("Add an effect")}
        </button>
      ) : null}
      {effects.length ? (
        <Field label={t("After it dies")} hint={t("Counted on the table's own calendar: the facts stay, marked as fading, until the days are up.")}>
          <Select
            label={t("How long its regional effects take to fade")}
            value={fadeDays}
            onChange={(value) => set(effects, value)}
            options={fades.map((dice) => ({ value: dice, label: fadeLabel(dice, t) }))}
            size="sm"
          />
        </Field>
      ) : null}
    </div>
  );
}

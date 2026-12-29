"use client";

import { PrintedBlockView } from "@/app/workshop/bestiary/PrintedBlockView";
import { Loader2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { DetailGroup } from "@/app/create-campaign/fields";
import { monsterFoldSummary, type MonsterFold } from "@/app/workshop/bestiary/monster-folds";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { SectionHead } from "@/components/ui/SectionHead";
import { Field } from "@/app/workshop/kit";
import { MONSTER_TACTICS_MAX } from "@/lib/dm/tactics-logic";
import { LeadWaysFields } from "@/app/workshop/LeadWaysFields";
import { saysLeadWays } from "@/lib/dm/lead-ways-logic";
import { MAX_SWINGS, MONSTER_NAME_MAX, type MonsterDraft, type MonsterReadout } from "@/lib/bestiary/monster-draft";
import { crLabel } from "@/lib/bestiary/derive-cr";
import {
  AttackEditor,
  NumberField,
  RatingLine,
  SaveEditor,
  SizeAndDefences,
  Working,
} from "@/app/campaigns/[campaignId]/MonsterFields";
import { MonsterKitPanel } from "@/app/campaigns/[campaignId]/MonsterKitFields";
import {
  AbilityScores,
  LanguagesAndHabitat,
  SectionedTraitEditor,
  SkillsAndSenses,
} from "@/app/workshop/bestiary/StatBlockFields";
import { CR_CHOICES } from "@/app/workshop/bestiary/types";
import { AbilitiesEditor, RegenerationEditor, RoutineEditor } from "@/app/workshop/bestiary/BlockActionFields";
import { FeatureKitPicker } from "@/app/workshop/bestiary/FeatureKitPicker";
import { SpellcastingEditor } from "@/app/workshop/bestiary/SpellcastingFields";
import { OriginBar, Was, type MonsterPast } from "@/app/workshop/bestiary/OriginBar";
import { BorrowParts } from "@/app/workshop/bestiary/BorrowParts";
import { isPlainRecipe } from "@/lib/bestiary/adjust-logic";
import { changesFrom, type MonsterChange } from "@/lib/bestiary/origin-logic";
import { useLocale, useT } from "@/lib/locale";
import { ProvenanceLine } from "@/app/workshop/ProvenanceLine";
import type { Provenance } from "@/lib/provenance/provenance-logic";
import { PhasesEditor, RegionalEditor } from "@/app/workshop/bestiary/PhaseFields";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

const CR_OPTIONS = CR_CHOICES.map((cr) => ({ value: String(cr), label: crLabel(cr) }));

// One built monster, open for editing: the block's numbers, the catalogue
// over them, its attacks, saves, traits and defences, what it is, and the
// rating the numbers support with the working shown. Split out of
// DmBestiaryPanel so the workshop can show the same editor inside a sheet;
// the console still renders it inline under the monster's row, unchanged.
//
// "inline" is that console layout: fields wrap in a row under a border.
// "sheet" is the workshop's: the six core stats in a grid so a phone shows
// them two abreast, and from lg up two columns, the numbers and what they
// produce on the left and the catalogue and the defences on the right. The
// attack list stays under the stats rather than beside them so a phone,
// which reads the columns top to bottom, still meets the attacks before the
// catalogue that adds to them.
//
// The core block leads in both layouts: the numbers, the scores, the
// attacks and saves, the catalogue and the defences. The specialist parts
// (actions and specials, spellcasting, regeneration, skills and senses)
// sit in named groups that stay closed, each saying what it holds, so a
// goblin is not a wall of empty forms and a lich still shows its spells
// at a glance. Closed groups keep their fields mounted.

export function MonsterEditor({
  draft,
  desc,
  readout,
  busy,
  error,
  onDraft,
  onDesc,
  onSave,
  layout = "inline",
  past,
  onPast,
  fresh = false,
  onDiscard,
  campaignId,
  versions,
  provenance,
  onProvenance,
  onModelPart,
}: {
  draft: MonsterDraft;
  desc: string;
  readout: MonsterReadout | null;
  busy: boolean;
  error: string;
  onDraft: (draft: MonsterDraft) => void;
  onDesc: (desc: string) => void;
  onSave: () => void;
  layout?: "inline" | "sheet";
  // What it was copied from and the adjustments on it.
  past: MonsterPast;
  onPast: (past: MonsterPast) => void;
  // A copy not kept yet: Save puts it on the shelf.
  fresh?: boolean;
  onDiscard?: () => void;
  // The workshop or table it is edited in, whose text model may be asked.
  campaignId?: string;
  // The way back to what it was before a save.
  versions?: ReactNode;
  // Where it came from (src/lib/provenance/provenance-logic.ts), its credit
  // edited here, and word that a model wrote part of it (a described
  // change taken).
  provenance?: Provenance | null;
  onProvenance?: (next: Provenance) => void;
  onModelPart?: () => void;
}) {
  const sheet = layout === "sheet";
  const offersProvenance = hostOffers(useCapabilities(), "entryProvenance");
  const provenanceLine = offersProvenance && onProvenance ? <ProvenanceLine provenance={provenance ?? null} onChange={onProvenance} /> : null;
  const t = useT();
  const locale = useLocale();
  const changes = useMemo(() => (past.origin ? changesFrom(draft, past.origin) : []), [draft, past.origin]);
  const putBack = (change: MonsterChange) => onDraft(change.reset(draft));
  const was = (id: string) => <Was changes={changes} id={id} onReset={putBack} />;
  const originBar = (
    <OriginBar
      draft={draft}
      past={past}
      changes={changes}
      onChange={(next, nextPast) => {
        onDraft(next);
        if (nextPast) onPast(nextPast);
      }}
      onLook={onDesc}
      campaignId={campaignId}
      onModelPart={onModelPart}
    />
  );
  const printedBlock = <PrintedBlockView draft={draft} sourced={past.origin !== null} adjusted={past.origin !== null && !isPlainRecipe(past.adjust)} desc={desc} provenance={provenance ?? null} />;
  const setStats = (patch: Partial<MonsterDraft["stats"]>) =>
    onDraft({ ...draft, stats: { ...draft.stats, ...patch } });
  const [openFolds, setOpenFolds] = useState<ReadonlySet<MonsterFold>>(new Set());
  const fold = (id: MonsterFold, title: string, glyph: string, children: ReactNode) => (
    <DetailGroup
      id={`monster-${id}`}
      title={title}
      glyph={glyph}
      summary={monsterFoldSummary(id, draft, t, locale)}
      open={openFolds.has(id)}
      onToggle={(open) =>
        setOpenFolds((current) => {
          const next = new Set(current);
          if (open) next.add(id);
          else next.delete(id);
          return next;
        })
      }
    >
      {children}
    </DetailGroup>
  );
  const actionsFold = fold(
    "actions",
    t("Actions and specials"),
    "system-bestiary",
    <>
      <RoutineEditor draft={draft} onChange={onDraft} />
      <AbilitiesEditor draft={draft} onChange={onDraft} />
      <FeatureKitPicker draft={draft} onChange={onDraft} />
      <SectionedTraitEditor draft={draft} onChange={onDraft} />
    </>,
  );
  const spellcastingFold = fold("spellcasting", t("Spellcasting"), "cue-magic-cast", <SpellcastingEditor draft={draft} onChange={onDraft} />);
  const regenerationFold = fold("regeneration", t("Regeneration"), "rest-hp", <RegenerationEditor draft={draft} onChange={onDraft} />);
  const sensesFold = fold(
    "senses",
    t("Skills, senses and languages"),
    "sense-darkvision",
    <>
      <SkillsAndSenses draft={draft} onChange={onDraft} />
      <LanguagesAndHabitat draft={draft} onChange={onDraft} />
    </>,
  );

  // Phases and regional effects: only where the host keeps them, since an
  // older one's block check drops both unread (capabilities.ts bossPhases).
  const phased = hostOffers(useCapabilities(), "bossPhases");
  const offersLeadWays = hostOffers(useCapabilities(), "leadWays");
  const phasesFold = phased ? fold("phases", t("Phases"), "cue-battle", <PhasesEditor draft={draft} onChange={onDraft} />) : null;
  const regionalFold = phased ? fold("regional", t("Regional effects"), "tab-map", <RegionalEditor draft={draft} onChange={onDraft} />) : null;

  const coreStats = (
    <div
      className={cn(
        sheet ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "flex flex-wrap items-end gap-2",
      )}
    >
      <Field as="label" label={t("Name")} className={cn(sheet && "col-span-2 sm:col-span-3")}>
        <input
          value={draft.name}
          onChange={(event) =>
            onDraft({ ...draft, name: event.target.value.slice(0, MONSTER_NAME_MAX) })
          }
          className={cn(ui.input, sheet ? "w-full" : "w-48")}
        />
      </Field>
      <Field label={t("Challenge")}>
        <span className={cn("block", !sheet && "w-24")}>
          <Select
            label={t("Challenge")}
            value={String(draft.stats.cr)}
            onChange={(next) => setStats({ cr: Number(next) })}
            options={CR_OPTIONS}
          />
        </span>
        {was("cr")}
      </Field>
      <div>
        <NumberField label={t("AC")} value={draft.stats.ac} min={1} max={30} onChange={(ac) => setStats({ ac })} />
        {was("ac")}
      </div>
      <div>
        <NumberField
          label={t("Hit points")}
          value={draft.stats.maxHp}
          min={1}
          max={2000}
          onChange={(maxHp) => setStats({ maxHp })}
        />
        {was("maxHp")}
      </div>
      <div>
        <NumberField
          label={t("Swings")}
          value={draft.stats.attacksPerTurn ?? 1}
          min={1}
          max={MAX_SWINGS}
          onChange={(attacksPerTurn) => setStats({ attacksPerTurn })}
        />
        {was("attacksPerTurn")}
      </div>
      <div>
        <NumberField
          label={t("Dex mod")}
          value={draft.stats.dexMod}
          min={-5}
          max={10}
          onChange={(dexMod) => setStats({ dexMod })}
        />
        {was("dexMod")}
      </div>
    </div>
  );

  const extraDamage = (
    <NumberField
      label={t("Extra damage a round")}
      value={draft.extraDamagePerRound}
      min={0}
      max={400}
      onChange={(extraDamagePerRound) => onDraft({ ...draft, extraDamagePerRound })}
      hint={t("A breath weapon or a round of spellcasting, averaged. The rating cannot see it otherwise.")}
    />
  );

  const description = (
    <Field as="label" label={t("What it is")}>
      <textarea
        value={desc}
        onChange={(event) => onDesc(event.target.value)}
        rows={2}
        placeholder={t("A knight's armour walking with nobody inside it.")}
        className={cn(ui.input, "resize-y")}
      />
    </Field>
  );

  // How it fights, for the storyteller: a fight of this creature that
  // nobody prepared has no notes to say it in (src/lib/dm/tactics-logic.ts).
  const tactics = (
    <Field
      as="label"
      label={t("How it fights")}
      hint={t("For the storyteller, while this creature is in a fight. Players never see it. A prepared fight's own notes are read instead of it.")}
    >
      <textarea
        value={draft.stats.tactics ?? ""}
        onChange={(event) => setStats({ tactics: event.target.value.slice(0, MONSTER_TACTICS_MAX) })}
        rows={2}
        maxLength={MONSTER_TACTICS_MAX}
        data-monster-tactics=""
        placeholder={t("Shoots from cover, goes for whoever is casting, and runs when cornered.")}
        className={cn(ui.input, "resize-y")}
      />
    </Field>
  );

  // How a side it leads is led, for the engine (lead-ways-logic.ts). An
  // older host drops the field unread, so the pickers wait for one that
  // keeps it.
  const leading = offersLeadWays ? (
    <LeadWaysFields of="creature" value={draft.stats.leadWays} onChange={(next) => setStats({ leadWays: saysLeadWays(next) ? next : undefined })} />
  ) : null;

  const rating = readout ? (
    <>
      <SectionHead title={t("The rating the numbers support")} glyph="rest-xp" className="mb-0" />
      <RatingLine readout={readout} />
      <Working parts={readout.derived.parts} notes={readout.derived.notes} />
      <div className="stagger-pop flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
        {readout.against.map((row) => (
          <span key={row.label} className="text-stone-500">
            {row.label}{" "}
            <span
              className={cn(row.verdict === "as expected" ? "text-stone-400" : "text-amber-300/80")}
            >
              {row.stat}
            </span>{" "}
            <span className="text-stone-600">
              {t("({verdict}, CR {cr} wants {expected})", { verdict: row.verdict, cr: crLabel(readout.statedCr), expected: row.expected })}
            </span>
          </span>
        ))}
      </div>
    </>
  ) : null;

  const footer = (
    <>
      {error ? <p className="motion-shake text-[11px] text-red-400">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={onSave}
          className={ui.btnPrimary}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {fresh ? t("Keep it") : t("Save the block")}
        </button>
        {fresh && onDiscard ? (
          <button type="button" disabled={busy} onClick={onDiscard} className={ui.btnSecondary}>
            {t("Discard")}
          </button>
        ) : null}
        <span className="text-[11px] text-stone-500">
          {fresh ? t("Not in your bestiary until you keep it.") : t("Saving recalculates the rating from what is on screen.")}
        </span>
        {versions}
      </div>
    </>
  );

  if (sheet) {
    return (
      <div className="flex flex-col gap-4">
        {originBar}
        {provenanceLine}
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:gap-6">
          <div className="flex flex-col gap-3">
            <SectionHead title={t("The block")} glyph="system-bestiary" className="mb-0" />
            {coreStats}
            <AbilityScores draft={draft} onChange={onDraft} />
            <AttackEditor draft={draft} onChange={onDraft} />
            <SaveEditor draft={draft} onChange={onDraft} />
            {actionsFold}
            {spellcastingFold}
            {phasesFold}
            {printedBlock}
          </div>
          <div className="flex flex-col gap-3">
            <SectionHead title={t("Catalogue and defences")} glyph="rest-ac" className="mb-0" />
            <MonsterKitPanel draft={draft} onChange={onDraft} />
            <BorrowParts draft={draft} onChange={onDraft} />
            <SizeAndDefences draft={draft} onChange={onDraft} />
            {regenerationFold}
            {sensesFold}
            {regionalFold}
            {extraDamage}
            {description}
            {tactics}
            {leading}
          </div>
        </div>
        {rating}
        {footer}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 border-t border-stone-800 p-3">
      {originBar}
      {provenanceLine}
      <SectionHead title={t("The block")} glyph="system-bestiary" className="mb-0" />
      {coreStats}
      <AbilityScores draft={draft} onChange={onDraft} />
      <MonsterKitPanel draft={draft} onChange={onDraft} />
      <BorrowParts draft={draft} onChange={onDraft} />
      <AttackEditor draft={draft} onChange={onDraft} />
      <SaveEditor draft={draft} onChange={onDraft} />
      <SizeAndDefences draft={draft} onChange={onDraft} />
      {actionsFold}
      {spellcastingFold}
      {regenerationFold}
      {sensesFold}
      {phasesFold}
      {regionalFold}
      {printedBlock}
      {extraDamage}
      {description}
      {tactics}
      {leading}
      {rating}
      {footer}
    </div>
  );
}

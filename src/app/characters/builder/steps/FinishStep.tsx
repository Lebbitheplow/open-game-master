"use client";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { contentSlug } from "@/lib/help";
import { formatModifier, proficiencyBonus } from "@/lib/srd";
import { formatPrice, purseCopper } from "@/lib/srd/currency";
import { racialFeatCount } from "@/lib/srd/race-id";
import { ui } from "@/lib/ui";
import { useLocale, useT } from "@/lib/locale";
import { translateContext } from "@/lib/i18n/translate";
import { contentName } from "@/lib/content/names";
import { HpExplainerButton } from "../AbilityExplainers";
import { armorClassLine, hitPointsLine, purseViewFor } from "../derivedReasons";
import type { BackgroundOption, ClassOption, RaceOption } from "../useBuilderOptions";
import type { TableRulesState } from "../useTableRules";
import type { BuilderDerived } from "../useBuilderDerived";
import type { BuilderState } from "../useBuilderState";
import type { BlockerTarget } from "../submit";
import type { SummaryRow } from "../summary";
import { hpExplainerInput } from "./AbilitiesStep";
import { Chip, Field, StepPanel } from "./shared";
import { SummaryPanel } from "./SummaryPanel";
import { BuilderLevelTable } from "../LevelProgressionTable";

export type BuilderRole = "pc" | "companion";

// Step 6: the summary (an edit opens on it, a new build ends on it), the
// numbers the sheet will open with, who plays them (library only) and extra
// feats. The name, alignment, portrait, looks and story are the identity
// step's, just before this one (backlog F4). The save button is the wizard
// footer.
export type FinishEditStep = "calling" | "ancestry" | "abilities" | "spells-gear" | "identity";
export function FinishStep({
  state,
  derived,
  race,
  klass,
  background,
  table,
  error,
  onEdit,
  summary,
  onFix,
  role,
}: {
  state: BuilderState;
  derived: BuilderDerived;
  race: RaceOption | undefined;
  klass: ClassOption | undefined;
  background: BackgroundOption | undefined;
  table: TableRulesState;
  error: string;
  // Back to the step that holds a choice ("calling", "identity"...).
  onEdit?: (step: FinishEditStep) => void;
  // The summary's rows (summary.ts) and its Fix, which goes to the step and
  // the field that takes a pick still owed.
  summary: SummaryRow[];
  onFix: (target: BlockerTarget) => void;
  // Offered by the library page only, and only when the link that opened
  // it did not say (door.ts): a campaign already knows which door the
  // character comes through. It starts on a player character and is asked
  // here, at the end, because it changes nothing on the sheet.
  role?: { value: BuilderRole; onChange: (role: BuilderRole) => void };
}) {
  const t = useT();
  const locale = useLocale();
  const { preview, acInfo, ac, effectiveLevel } = derived;
  const hp = hpExplainerInput(derived, klass);
  // Hit points, armor class and coin are the server's to work out, so they
  // are shown with their reasons and never typed.
  const hpLine =
    preview && klass
      ? hitPointsLine(t, {
          hitDie: klass.hitDie,
          level: effectiveLevel,
          maxHp: preview.maxHp,
          range: preview.hpRange,
          method: preview.hpMethod,
          kept: preview.hpKept,
          atTable: Boolean(table.rules),
          ...(derived.multiclass ? { dice: [klass.hitDie, ...derived.extras.map((entry) => entry.klass.hitDie)] } : {}),
        })
      : null;
  const acLine = armorClassLine(t, acInfo?.ac ?? ac, acInfo?.parts, locale);
  const purse = purseViewFor(t, {
    purse: derived.purse,
    keepsStoredGear: state.keepsStoredGear,
    backgroundId: background?.id,
    backgroundName: background?.name ?? translateContext(locale, "chosen", "builder.purse"),
    backgroundPurse: background?.purse ?? 0,
    classId: klass?.id ?? "",
    className: klass?.name ?? "character",
    table,
  });
  // Feats come with Ability Score Improvements (picked on the Abilities
  // step) or, for a variant human, with the race (picked on the Ancestry
  // step, issue #124). What is left here is what the character already
  // holds from play, shown so an edit does not lose it unseen.
  const racialFeat = race ? racialFeatCount(race.id) > 0 : false;
  return (
    <div className="space-y-4">
      {/* The playable character leads: each step's picks with a way back to
          it and anything still owed, then the numbers the sheet opens with. */}
      <SummaryPanel rows={summary} onEdit={(key) => onEdit?.(key)} onFix={onFix} />

      {preview && race ? (
        <StepPanel title={t("Derived stats")} ornate className="border-amber-500/30">
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm text-stone-300 sm:grid-cols-4">
            <Field
              label={
                <span className="flex items-center gap-0.5">
                  {t("Max HP")}
                  {hp ? <HpExplainerButton hp={hp} compact /> : null}
                </span>
              }
            >
              <span key={hpLine?.value} className="reveal font-mono text-base text-amber-100">
                {hpLine?.value}
              </span>
              <span className="mt-1 block text-sm text-stone-500">{hpLine?.reason}</span>
            </Field>
            <Field label={t("AC")}>
              <span key={acLine.value} className="reveal font-mono text-base text-amber-100">
                {acLine.value}
              </span>
              <span className="mt-1 block text-sm text-stone-500">{acLine.reason}</span>
            </Field>
            <Field label={t("Gold")} className="col-span-2">
              <span key={`${purse.gold}-${purse.copper}`} className="reveal font-mono text-base text-amber-100">
                {formatPrice(purseCopper(purse), " ", locale)}
              </span>
              <span className="mt-1 block text-sm text-stone-500">
                {purse.wealth?.rolled
                  ? t("Rolled by the server: {gold} gp on {dice}. ", { gold: purse.wealth.rolled.gold, dice: purse.wealth.dice })
                  : ""}
                {purse.source}
              </span>
            </Field>
            <span className="self-end">{t("Speed {speed} ft", { speed: race.speed })}</span>
            {/* The level's bonus: a new character is attuned to nothing yet. */}
            <span className="self-end">{t("Prof {bonus}", { bonus: formatModifier(proficiencyBonus(effectiveLevel)) })}</span>
            <span>{t("Initiative {mod}", { mod: formatModifier(preview.derived.initiative) })}</span>
            <span>{t("Passive Perception {value}", { value: preview.derived.passivePerception })}</span>
            {preview.derived.spellSaveDc ? <span>{t("Spell DC {value}", { value: preview.derived.spellSaveDc })}</span> : null}
            {preview.derived.spellAttack !== null ? (
              <span>{t("Spell attack {mod}", { mod: formatModifier(preview.derived.spellAttack) })}</span>
            ) : null}
          </div>
        </StepPanel>
      ) : null}

      {/* What each level up to this one grants, with the picks (backlog F8),
          folded under the numbers the sheet opens with: reference, not a
          choice, so it never stands between the summary and the save. */}
      <BuilderLevelTable state={state} derived={derived} klass={klass} />

      {role ? (
        <StepPanel title={t("Their place at the table")} help={t("It changes nothing on the sheet, only how they join a campaign.")}>
          <SegmentedControl
            label={t("Their place at the table")}
            value={role.value}
            onChange={role.onChange}
            options={[
              { value: "pc", label: t("A character I play") },
              { value: "companion", label: t("An ally the GM plays") },
            ]}
            className="w-full sm:max-w-md"
          />
          <p className="mt-1.5 text-xs text-stone-500">
            {role.value === "companion" ? t("Companions are offered when a party adds one, at whatever level that table plays at. Nobody has to roll them up again.") : t("Joins a campaign as yours to control.")}
          </p>
        </StepPanel>
      ) : null}

      {!racialFeat && state.feats.length ? (
        <StepPanel
          title={t("Feats")}
          help={t("Feats this character already holds. New feats come with an ability score improvement.")}
        >
          <div className="mt-2 flex flex-wrap gap-1.5">
            {state.feats.map((feat) => (
              <Chip
                key={feat}
                label={contentName("feats", feat, locale)}
                info={{ reference: { kind: "feats", slug: contentSlug(feat), name: feat } }}
                onRemove={() => state.setFeats((current) => current.filter((entry) => entry !== feat))}
              />
            ))}
          </div>
        </StepPanel>
      ) : null}

      {table.rulesError ? (
        <p role="alert" className="reveal flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-100">
          {table.rulesError}
          <button type="button" onClick={table.retryRules} className={ui.btnSmall}>
            {t("Try again", { context: "builder.finish.tryAgain" })}
          </button>
        </p>
      ) : null}
      {error ? (
        // Every reason the server gave, not just the first (U:UB8).
        error.includes("\n") ? (
          <div className="motion-shake text-sm text-red-400" role="alert">
            <p>{t("The server did not save the character:")}</p>
            <ul className="stagger mt-1 list-disc space-y-0.5 pl-5">
              {error.split("\n").map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="motion-shake text-sm text-red-400" role="alert">
            {error}
          </p>
        )
      ) : null}
    </div>
  );
}

"use client";

import { EmptyState } from "@/components/EmptyState";
import { PersonaLines } from "@/app/characters/builder/PersonalityFields";
import { personaOrNothing } from "@/lib/backgrounds/persona-logic";
import { BookOpen } from "lucide-react";
import type { ReactNode } from "react";
import { GameIcon } from "@/components/ui/GameIcon";
import { GameTerm } from "@/components/ui/GameTerm";
import {
  AbilityTiles,
  EquipmentChips,
  FeatChips,
  FeatureChips,
  ProficiencyLegend,
  SkillRows,
  VitalTiles, TrainingLines } from "@/components/sheet/SheetParts";
import { SheetSpells } from "@/components/sheet/SheetSpells";
import { speciesSpellsShown } from "@/lib/srd/species-spell-view";
import { Ribbon } from "@/components/ui/Ribbon";
import { cn } from "@/lib/cn";
import { chronicleWords } from "@/lib/i18n/line-readers";
import { useLocale, useT } from "@/lib/locale";
import type { CreateSheetInput } from "@/lib/schemas/sheet";
import { derivedAsRolled } from "@/lib/srd/derived-as-rolled";
import { formatModifier, speedFor, type DerivedPart,
  mathPartLabel,
} from "@/lib/srd";
import { formatPrice, purseCopper } from "@/lib/srd/currency";
import { ui } from "@/lib/ui";

export type CharacterEvent = {
  id: string;
  campaignId: string;
  kind: string;
  summary: string;
  createdAt: string;
};

// Milestone kinds as dictionary keys (characters.kind.*); a kind the record
// does not know still reads as itself.
const KIND_LABELS: Record<string, string> = {
  achievement: "Achievement",
  item: "Treasure",
  relationship: "Bond",
  death: "Death",
  level_up: "Level up",
  story: "Story",
};

// A titled block of the read-only sheet: Ribbon rule, then whatever the
// section shows. Same shape as the builder's StepPanel so the detail page
// reads like the wizard that made it.
function SheetPanel({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(ui.card, "p-4", className)}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Ribbon className="grow">{title}</Ribbon>
        {aside}
      </div>
      {children}
    </section>
  );
}

// The six scores, the vitals line, and the lists a library sheet carries:
// spells, equipment, features, feats, backstory. Read-only; editing happens
// through the builder in a campaign lobby.
export function SheetSections({
  sheet,
  level = 1,
  onExtraFeats,
}: {
  sheet: CreateSheetInput;
  level?: number;
  // Opens the extra feats (issue 1542); absent on a host that has none.
  onExtraFeats?: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  // The same working the session sheet shows, from the same function, so a
  // library character reads its saves and skills before it ever sits down.
  const derived = derivedAsRolled({
    abilities: sheet.abilities,
    level,
    proficiencies: sheet.proficiencies,
    spellcasting: sheet.spellcasting ?? null,
    class: sheet.class,
    features: sheet.features,
    feats: sheet.feats,
    equipment: sheet.equipment,
  });
  const explain = (parts: DerivedPart[]) => parts.map((part) => `${formatModifier(part.value)} ${mathPartLabel(t, part.label)}`).join(", ");
  return (
    <div className="space-y-4">
      <SheetPanel title={t("Abilities")} className="ornate">
        <AbilityTiles
          abilities={sheet.abilities}
          mods={derived.abilityMods}
          saves={derived.saves}
          saveProficiencies={derived.saveProficiencies}
          explainSave={(ability) => explain(derived.parts.saves[ability])}
        />
        <div className="mt-3">
          <VitalTiles
            vitals={[
              { glyph: "rest-hp", label: <GameTerm id="hit_points">Hit points</GameTerm>, value: sheet.maxHp },
              { glyph: "rest-ac", label: <GameTerm id="armor_class">Armor class</GameTerm>, value: sheet.ac },
              // The speed the engine moves them at: armor and features
              // (speedFor), not the raw base on the sheet.
              {
                glyph: "rest-speed",
                label: t("Speed"),
                value: t("{speed} ft", { speed: speedFor(sheet) }),
                title: speedFor(sheet) === sheet.speed ? t("Their walking speed.", { context: "characters.sheet.speedTitle" }) : t("Base {speed} ft, changed by what they wear and their features.", { speed: sheet.speed }),
              },
              { glyph: "coin-gp", label: t("Coin"), value: formatPrice(purseCopper(sheet), " ", locale) },
              {
                glyph: "rest-initiative",
                label: <GameTerm id="initiative">Initiative</GameTerm>,
                value: formatModifier(derived.initiative),
                title: explain(derived.parts.initiative),
              },
              {
                glyph: "sense-passive-perception",
                label: <GameTerm id="passive_perception">Passive perception</GameTerm>,
                value: derived.passivePerception,
                title: explain(derived.parts.passivePerception),
              },
              { glyph: "rest-proficiency", label: t("Proficiency"), value: formatModifier(derived.proficiencyBonus) },
              ...(derived.spellSaveDc
                ? [{ glyph: "rest-spell-slot", label: t("Spell save DC", { context: "characters.sheet.spellSaveDc" }), value: derived.spellSaveDc, title: explain(derived.parts.spellSaveDc) }]
                : []),
            ]}
          />
        </div>
      </SheetPanel>

      <SheetPanel title={<GameTerm id="skill">Skills</GameTerm>} aside={<ProficiencyLegend />}>
        <SkillRows
          skills={derived.skills}
          proficient={derived.skillProficiencies}
          explain={(skillId) => explain(derived.parts.skills[skillId])}
        />
      </SheetPanel>

      <SheetPanel title={t("Languages and training", { context: "characters.sheet.languages" })}>
        <TrainingLines proficiencies={sheet.proficiencies} conditional={derived.conditionalTraining} />
      </SheetPanel>

      {sheet.spellcasting || speciesSpellsShown({ ...sheet, level }).length ? (
        <SheetPanel title={t("Spells")}>
          <SheetSpells sheet={{ ...sheet, level }} />
        </SheetPanel>
      ) : null}

      {sheet.equipment.length ? (
        <SheetPanel title={t("Equipment")}>
          <EquipmentChips equipment={sheet.equipment} />
        </SheetPanel>
      ) : null}

      {sheet.features?.length ? (
        <SheetPanel title={t("Features and traits")}>
          <FeatureChips
            holder={sheet}
            features={sheet.features}
            classId={sheet.class}
            subclass={sheet.subclass}
            background={sheet.background}
            raceId={sheet.race}
          />
        </SheetPanel>
      ) : null}

      {sheet.feats.length || onExtraFeats ? (
        <SheetPanel title={t("Feats")}>
          {sheet.feats.length ? (
            <FeatChips holder={sheet} feats={sheet.feats} extraFeats={sheet.extraFeats} classId={sheet.class} subclass={sheet.subclass} />
          ) : (
            <p className="text-xs text-stone-500">{t("No feats yet. A level's improvement can be one.")}</p>
          )}
          {onExtraFeats ? (
            <button type="button" onClick={onExtraFeats} className={cn(ui.btnSmall, "mt-3 min-h-10")}>
              <GameIcon icon={{ kind: "glyph", key: "rest-level-up" }} size="size-5" />
              {sheet.extraFeats?.length ? t("Change extra feats") : t("Give an extra feat")}
            </button>
          ) : null}
        </SheetPanel>
      ) : null}

      {sheet.appearance ? (
        <SheetPanel title={t("Appearance")}>
          <p className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-stone-300">
            {sheet.appearance}
          </p>
        </SheetPanel>
      ) : null}

      {sheet.backstory ? (
        <SheetPanel title={t("Backstory", { context: "characters.sheet.backstory" })}>
          <p className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-stone-300">
            {sheet.backstory}
          </p>
        </SheetPanel>
      ) : null}

      {sheet.persona && personaOrNothing(sheet.persona) ? (
        <SheetPanel title={t("Personality")}>
          <PersonaLines persona={sheet.persona} />
        </SheetPanel>
      ) : null}

      {/* What each new table starts from; a table's own copy is changed on
          the sheet in play and stays at that table. */}
      {sheet.hopes ? (
        <SheetPanel title={t("Hopes for the story")}>
          <p className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-stone-300">{sheet.hopes}</p>
        </SheetPanel>
      ) : null}
    </div>
  );
}

// Milestones the campaigns recorded for this character, newest first as the
// API returns them, drawn as a timeline down a gold hairline.
export function StorySoFar({ events }: { events: CharacterEvent[] }) {
  const t = useT();
  return (
    <SheetPanel
      title={
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="size-3" aria-hidden="true" /> {t("Story so far")}
        </span>
      }
    >
      {events.length === 0 ? (
        <EmptyState size="md" art="scrolls" title={t("Nothing recorded yet. Milestones from campaigns land here: victories, treasures, bonds, and worse.")} />
      ) : (
        <ol className="stagger relative ml-2 space-y-3 border-l border-amber-400/20 pl-5">
          {events.map((event) => (
            <li key={event.id} className="relative text-sm">
              <span
                className="absolute -left-[1.45rem] top-1.5 size-2.5 rounded-full border border-amber-300/60 bg-stone-950 shadow-glow-gold"
                aria-hidden="true"
              />
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="eyebrow rounded-sm border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[9px] leading-none text-amber-300">
                  {t(KIND_LABELS[event.kind] ?? event.kind)}
                </span>
                <span className="text-xs text-stone-500">
                  {new Date(event.createdAt).toLocaleDateString()}
                </span>
              </div>
              <p className="mt-1 text-stone-200">{chronicleWords(t, event.summary)}</p>
            </li>
          ))}
        </ol>
      )}
    </SheetPanel>
  );
}

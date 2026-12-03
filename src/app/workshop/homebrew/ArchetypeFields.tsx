"use client";

import { useMemo, useState } from "react";
import { subclassLevelFor } from "@/lib/srd/features";
import { Check, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { SpellSearch } from "@/app/workshop/homebrew/SpellListFields";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { SectionHead } from "@/components/ui/SectionHead";
import { SelectField } from "@/app/workshop/homebrew/fields";
import { CLASS_IDS } from "@/app/workshop/homebrew/types";
import { engineRunsFeature, subclassFeatureCatalog, type CatalogFeature } from "@/lib/workshop/feature-catalog";
import { addChip, rowIcon } from "@/app/workshop/kit";
import type { Data } from "@/app/workshop/homebrew/draft";
import { textKey } from "@/lib/language/text-logic";
import { useT } from "@/lib/locale";
import {
  THIRD_CASTER_PROFILES,
  defaultThirdCasterProfile,
  isThirdCasterProfile,
  thirdCasterProfileForFeature,
} from "@/lib/srd/third-caster";
import { subclassMayCast } from "@/lib/srd/features";
import { FEATURE_LIMITS, SUBCLASS_SPELLS_PER_LEVEL } from "@/lib/homebrew/class-data";
import { featureCounts } from "@/lib/homebrew/limits";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { SubclassChoiceFields } from "@/app/workshop/homebrew/SubclassChoiceFields";
import { FeatureUsesFields } from "@/app/workshop/homebrew/FeatureUsesFields";
import { FeatureEffectsFields } from "@/app/workshop/homebrew/EffectListFields";
import type { WorkshopUse } from "@/lib/srd/workshop-uses";
import type { MagicItemEffect } from "@/lib/srd/magic-items";

// A subclass: its class, its features by level and the always-prepared
// spells it hands out (a domain's, an oath's). A character who takes it is
// granted these by name at the table (src/lib/srd/subclass-tables.ts), so a
// feature borrowed from a published subclass keeps the name the engines run
// it by, and the row says so.

type FeatureRow = { n: string; d: string; uses?: WorkshopUse; effects?: MagicItemEffect[] };
type Flat = { level: number; feature: FeatureRow };

// A row with its uses, or without them once switched off.
function withUses(feature: FeatureRow, uses: WorkshopUse | undefined): FeatureRow {
  const rest = { ...feature };
  delete rest.uses;
  return uses ? { ...rest, uses } : rest;
}

// A row with its standing effects, or without them once the last is gone.
function withEffects(feature: FeatureRow, effects: MagicItemEffect[] | undefined): FeatureRow {
  const rest = { ...feature };
  delete rest.effects;
  return effects?.length ? { ...rest, effects } : rest;
}

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

const ABILITY_KEYS = { int: "Intelligence", wis: "Wisdom", cha: "Charisma" } as const;

// A class with Spellcasting of its own: its subclass's spells join that.
const casterClass = (classId: string) => !subclassMayCast(classId);

function BorrowFeature({ onPick, taken, full }: { onPick: (feature: CatalogFeature) => void; taken: Set<string>; full: Set<number> }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const all = subclassFeatureCatalog();
  const results = useMemo(() => {
    const wanted = textKey(query);
    if (wanted.length < 2) return [];
    return all
      .filter((entry) => textKey(entry.name).includes(wanted) || textKey(entry.subclass).includes(wanted))
      .slice(0, 24);
  }, [all, query]);
  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-stone-500" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Borrow a feature from any subclass: improved critical, vow of enmity...")}
          aria-label={t("Find a published subclass feature to borrow")}
          className={cn(ui.input, "w-full pl-7 text-sm")}
        />
      </div>
      {results.length ? (
        <ul className="reveal stagger-up max-h-64 space-y-1 overflow-y-auto rounded-lg border border-stone-800 bg-stone-950/60 p-1.5">
          {results.map((entry) => {
            const key = `${entry.classId}/${entry.subclass}/${entry.name}`;
            const done = taken.has(textKey(entry.name));
            const levelFull = !done && full.has(entry.level);
            return (
              <li key={key} className="flex items-start gap-2">
                <button
                  type="button"
                  disabled={done || levelFull}
                  onClick={() => onPick(entry)}
                  className={cn(ui.btnSmall, addChip, "shrink-0", done && "border-emerald-500/40 text-emerald-200")}
                >
                  {done ? <Check className="size-3" /> : levelFull ? null : <Plus className="size-3" />} {t("Level {level}", { level: entry.level })}
                  {levelFull ? ` ${t("full")}` : ""}
                </button>
                <span className="min-w-0 text-[11px] leading-snug text-stone-400">
                  <span className="text-stone-200">{entry.name}</span> ({capital(entry.classId)}, {entry.subclass})
                  {entry.text ? ` ${entry.text.slice(0, 140)}${entry.text.length > 140 ? "..." : ""}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

// Spells by the class level they arrive at: the always-prepared ones a
// subclass hands out (`spells`), or the ones it adds to what its class may
// learn or prepare (`expanded`, a warlock patron's list, issue #833).
const SPELL_SECTIONS = {
  spells: { title: "Always-prepared spells", find: "Find a spell the subclass always has prepared" },
  expanded: { title: "Adds to the class's spell list", find: "Find a spell to add to the class's list" },
} as const;

function SpellLists({
  data,
  set,
  castsNothing,
  classLabel,
  field = "spells",
}: {
  data: Data;
  set: (patch: Data) => void;
  // The class casts nothing and the subclass brings no Spellcasting: its
  // always-prepared spells have nothing to be cast with.
  castsNothing: boolean;
  classLabel: string;
  field?: keyof typeof SPELL_SECTIONS;
}) {
  const t = useT();
  const spells = (data[field] ?? {}) as Record<string, string[]>;
  const rows = Object.entries(spells).sort(([a], [b]) => Number(a) - Number(b));
  const put = (next: Record<string, string[]>) => set({ [field]: Object.keys(next).length ? next : undefined });
  const [level, setLevel] = useState(3);
  return (
    <div className="space-y-1.5" data-testid={`subclass-${field}`}>
      <SectionHead title={t(SPELL_SECTIONS[field].title)} glyph="rest-spell-slot" className="mb-1" />
      {rows.map(([at, names]) => (
        <div key={at} className="live-in flex flex-wrap items-center gap-1.5 text-xs">
          <span className="w-28 shrink-0 text-stone-400">
            {t("Level {level} ({count} of {total})", { level: Number(at), count: names.length, total: SUBCLASS_SPELLS_PER_LEVEL })}
          </span>
          {names.map((name) => (
            <span key={name} className="inline-flex items-center gap-1 rounded-md border border-stone-700 px-1.5 py-0.5 text-stone-200">
              {name}
              <button
                type="button"
                aria-label={t("Remove {name}", { name })}
                onClick={() => {
                  const left = names.filter((entry) => entry !== name);
                  const next = { ...spells };
                  if (left.length) next[at] = left;
                  else delete next[at];
                  put(next);
                }}
                className="text-stone-500 hover:text-red-300"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1 text-[11px] text-stone-400">
          {t("At class level")}
          <NumberStepper size="sm" label={t("Class level the spells arrive at")} min={1} max={20} value={level} onChange={setLevel} />
        </span>
        {(spells[String(level)] ?? []).length < SUBCLASS_SPELLS_PER_LEVEL ? (
          <SpellSearch
            label={t(SPELL_SECTIONS[field].find)}
            placeholder={t("Add a spell...")}
            className="min-w-48 flex-1"
            exclude={new Set((spells[String(level)] ?? []).map(textKey))}
            onPick={(entry) => {
              const list = spells[String(level)] ?? [];
              if (list.some((name) => textKey(name) === textKey(entry.name))) return;
              put({ ...spells, [String(level)]: [...list, entry.name] });
            }}
          />
        ) : (
          <span role="status" className="live-in text-[11px] text-stone-400">
            {t("Level {level} holds {total}, the most a level keeps.", { level, total: SUBCLASS_SPELLS_PER_LEVEL })}
          </span>
        )}
      </div>
      {castsNothing && rows.length ? (
        <p className="reveal text-[11px] text-amber-300/90">
          {t("A {class} casts nothing of its own, so these spells have no slots to be cast with. Choose a spellcasting progression above, or they are words for the GM.", { class: classLabel })}
        </p>
      ) : field === "expanded" ? (
        <p className="text-[11px] text-stone-500">
          {t("From that level on the character may learn or prepare these as if they were on the {class}'s list, as a warlock patron's spells are. They count like any other spell.", { class: classLabel })}
        </p>
      ) : (
        <p className="text-[11px] text-stone-500">{t("Prepared for free from that level on, and never counted against the class's own prepared spells.")}</p>
      )}
    </div>
  );
}

export function ArchetypeFields({
  data,
  set,
  workshopClasses = [],
}: {
  data: Data;
  set: (patch: Data) => void;
  // The author's own classes (homebrew kind "class"), which a subclass can sit under.
  workshopClasses?: Array<{ id: string; name: string; subclassLevel?: number }>;
}) {
  const t = useT();
  const classId = String(data.classSlug ?? "fighter");
  const levels = (data.levels ?? {}) as Record<string, FeatureRow[]>;
  const flat: Flat[] = Object.entries(levels)
    .flatMap(([level, features]) => features.map((feature) => ({ level: Number(level), feature })))
    .sort((a, b) => a.level - b.level);
  const write = (next: Flat[]) => {
    const grouped: Record<string, FeatureRow[]> = {};
    for (const row of next) {
      (grouped[String(row.level)] ??= []).push(row.feature);
    }
    set({ levels: grouped });
  };
  const taken = new Set(flat.map((row) => textKey(row.feature.n)));
  const counts = featureCounts(levels);
  const full = new Set([...counts].filter(([, count]) => count >= FEATURE_LIMITS.perLevel).map(([level]) => level));
  // A subclass of a class that casts nothing itself may cast as an Eldritch
  // Knight or an Arcane Trickster does. A copy of either, or a subclass that
  // borrowed their Spellcasting, casts by its rules until turned off
  // (src/lib/srd/subclass-tables.ts castingProfileOf).
  const ownClass = workshopClasses.find((klass) => klass.id === classId);
  const classLabel = ownClass?.name ?? capital(classId);
  const mayCast = subclassMayCast(classId);
  const spellcastingRow = flat.find((row) => thirdCasterProfileForFeature(row.feature.n));
  const featureProfile = spellcastingRow ? thirdCasterProfileForFeature(spellcastingRow.feature.n) : null;
  const stored = data.castingProfile;
  const casting = isThirdCasterProfile(stored)
    ? stored
    : stored === "third-caster"
      ? defaultThirdCasterProfile(classId)
      : stored === "none"
        ? "none"
        : (featureProfile ?? "none");
  const rules = THIRD_CASTER_PROFILES.find((profile) => profile.id === casting);
  const offersChoices = hostOffers(useCapabilities(), "subclassChoices");
  const offersExpanded = hostOffers(useCapabilities(), "customSpellLists") || Boolean(data.expanded);

  return (
    <div className="space-y-3">
      <SelectField
        label={t("Class")}
        value={classId}
        options={[...CLASS_IDS.map((value) => ({ value: value as string, label: capital(value) })), ...workshopClasses.map((klass) => ({ value: klass.id, label: klass.name }))]}
        onChange={(classSlug) => set({ classSlug })}
        className="w-56"
        hint={t("The builder offers it under this class from level {level}.", { level: ownClass?.subclassLevel ?? subclassLevelFor(classId) ?? 3 })}
      />
      {mayCast ? (
        <SelectField
          label={t("Spellcasting progression")}
          value={casting}
          options={[
            { value: "none", label: t("No subclass spellcasting") },
            ...THIRD_CASTER_PROFILES.map((profile) => ({
              value: profile.id,
              label: t("{label} rules: {list} spells, {ability}", {
                label: profile.label,
                list: capital(profile.list),
                ability: t(ABILITY_KEYS[profile.ability]),
              }),
            })),
          ]}
          onChange={(value) =>
            set({ castingProfile: isThirdCasterProfile(value) ? value : featureProfile ? "none" : undefined })
          }
          hint={
            rules
              ? `${!stored && spellcastingRow ? t("On because the subclass has {feature}: ", { feature: spellcastingRow.feature.n.trim() }) : ""}${t("{ability}, {list} spells, a third of a full caster's slots, and spells mostly from {schoolA} and {schoolB}.", {
                  ability: t(ABILITY_KEYS[rules.ability]),
                  list: rules.list,
                  schoolA: rules.schools[0],
                  schoolB: rules.schools[1],
                })}`
              : t("A {class} casts nothing of its own; its subclass can cast as a third caster, from the wizard, cleric or druid list.", { class: capital(classId) })
          }
        />
      ) : null}
      <div className="space-y-1.5 text-sm">
        <SectionHead title={t("Features by level")} glyph="rest-level-up" className="mb-1" />
        {flat.map((row, index) => {
          const tag = row.feature.n.trim() ? engineRunsFeature(classId, row.feature.n.trim()) : null;
          return (
            <div key={index} className="live-in grid gap-1.5 rounded-lg border border-stone-800 p-2 sm:grid-cols-[auto_1fr_auto]">
              <NumberStepper
                label={t("Level")}
                value={row.level}
                min={1}
                max={20}
                onChange={(level) => write(flat.map((entry, at) => (at === index ? { ...entry, level: level || 1 } : entry)))}
              />
              <div className="min-w-0 space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <input
                    value={row.feature.n}
                    aria-label={t("Feature name")}
                    placeholder="Reed Walker"
                    maxLength={80}
                    onChange={(event) => write(flat.map((entry, at) => (at === index ? { ...entry, feature: { ...entry.feature, n: event.target.value } } : entry)))}
                    className={cn(ui.input, "w-full text-sm sm:w-56")}
                  />
                  {tag ? (
                    <span className="reveal-pop rounded-full border border-emerald-500/40 px-2 py-0.5 text-[10px] text-emerald-200" title={t("A feature of this name is run by the server, not just read by the GM.")}>
                      {t("The engine runs it {tag}", { tag })}
                    </span>
                  ) : null}
                </span>
                <textarea
                  value={row.feature.d}
                  aria-label={t("What it does")}
                  placeholder="Marsh terrain costs no extra movement."
                  maxLength={1500}
                  rows={2}
                  onChange={(event) => write(flat.map((entry, at) => (at === index ? { ...entry, feature: { ...entry.feature, d: event.target.value } } : entry)))}
                  className={cn(ui.input, "w-full resize-y text-sm")}
                />
                <FeatureUsesFields
                  value={row.feature.uses}
                  onChange={(uses) => write(flat.map((entry, at) => (at === index ? { ...entry, feature: withUses(entry.feature, uses) } : entry)))}
                />
                <FeatureEffectsFields
                  value={row.feature.effects}
                  onChange={(effects) => write(flat.map((entry, at) => (at === index ? { ...entry, feature: withEffects(entry.feature, effects) } : entry)))}
                />
              </div>
              <button type="button" aria-label={t("Remove feature")} onClick={() => write(flat.filter((_, at) => at !== index))} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => write([...flat, { level: flat.length ? Math.min(20, flat[flat.length - 1].level + 3) : 3, feature: { n: "", d: "" } }])}
          className={cn(ui.btnSmall, addChip)}
        >
          <Plus className="size-3" /> {t("Add a feature")}
        </button>
        {[...counts]
          .filter(([, count]) => count > FEATURE_LIMITS.perLevel)
          .sort(([a], [b]) => a - b)
          .map(([level, count]) => (
            <p key={level} role="alert" className="live-in text-[11px] text-red-300">
              {t("Level {level} has {count} features; a level keeps {max}.", { level, count, max: FEATURE_LIMITS.perLevel })}
            </p>
          ))}
        <BorrowFeature taken={taken} full={full} onPick={(entry) => write([...flat, { level: entry.level, feature: { n: entry.name, d: entry.text } }])} />
        <p className="text-[11px] text-stone-500">
          {t("Granted by name when a character takes this subclass. A borrowed feature keeps its name so the engine runs it; renaming it makes it words for the GM.")}
        </p>
      </div>
      <SpellLists data={data} set={set} castsNothing={casting === "none" && !casterClass(classId)} classLabel={classLabel} />
      {/* A subclass that casts may widen its class's list (issue #833); an
          older host drops `expanded` unread (src/lib/capabilities.ts). */}
      {offersExpanded && (casting !== "none" || casterClass(classId)) ? (
        <SpellLists data={data} set={set} castsNothing={false} classLabel={classLabel} field="expanded" />
      ) : null}
      {/* What its player picks at a level: a bloodline, an element (issue
          #833). An older host drops the field on save, so it waits for the
          flag. */}
      {offersChoices ? <SubclassChoiceFields data={data} set={set} /> : null}
    </div>
  );
}

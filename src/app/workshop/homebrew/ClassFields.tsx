"use client";

import { useMemo, useState } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { SectionHead } from "@/components/ui/SectionHead";
import { AddFromList } from "@/components/ui/AddFromList";
import { Field, SelectField, ToggleChips } from "@/app/workshop/homebrew/fields";
import { addChip, rowIcon } from "@/app/workshop/kit";
import type { Data } from "@/app/workshop/homebrew/draft";
import { textKey } from "@/lib/language/text-logic";
import { ALL_SKILLS } from "@/lib/content/mechanics";
import { TOOL_PROFICIENCIES } from "@/lib/workshop/pickers";
import { engineRunsFeature, FEATURE_CLASSES, type CatalogFeature } from "@/lib/workshop/feature-catalog";
import { classFeatureCatalog } from "@/lib/workshop/class-feature-catalog";
import {
  ABILITIES,
  ARMOR_TRAINING,
  CLASS_LIST_LIMITS,
  FEATURE_LIMITS,
  HIT_DICE,
  LIST_ABILITY,
  NONMETAL_SHIELDS,
  SPELL_LISTS,
  CUSTOM_SPELL_LIST,
  WEAPON_TRAINING,
  blankClassData,
  customListRules,
  type ClassFeatureRow,
} from "@/lib/homebrew/class-data";
import { SRD_WEAPONS, weaponNamed } from "@/lib/srd/weapons";
import { featureCounts } from "@/lib/homebrew/limits";
import { useT, useTp } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { CustomSpellList } from "@/app/workshop/homebrew/SpellListFields";
import { FeatureUsesFields } from "@/app/workshop/homebrew/FeatureUsesFields";
import { FeatureEffectsFields } from "@/app/workshop/homebrew/EffectListFields";
import type { WorkshopUse } from "@/lib/srd/workshop-uses";

// A class: the numbers every class has (hit die, saves, skills, training,
// how it casts), the level its subclass is picked at, and its features by
// level. Kept, it is a class to the engines at once (src/lib/homebrew/
// class-data.ts): the builder offers it, a level-up grants its features, and
// a feature borrowed from a published class keeps the name the engine runs
// it by. Loaded only when a class is opened (HomebrewEditor), so the
// catalog it borrows from stays out of the workshop's first load.

type Flat = { level: number; feature: ClassFeatureRow };

// A row with its uses, or without them once switched off.
function withUses(feature: ClassFeatureRow, uses: WorkshopUse | undefined): ClassFeatureRow {
  const rest = { ...feature };
  delete rest.uses;
  return uses ? { ...rest, uses } : rest;
}

// A row with its standing effects, or without them once the last is gone.
function withEffects(feature: ClassFeatureRow, effects: ClassFeatureRow["effects"]): ClassFeatureRow {
  const rest = { ...feature };
  delete rest.effects;
  return effects?.length ? { ...rest, effects } : rest;
}

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const ABILITY_KEYS = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" } as const;
const SKILL_LABELS = Object.fromEntries(ALL_SKILLS.map((id) => [id, id.replace(/_/g, " ")])) as Record<string, string>;
const CASTING = [
  { value: "none", label: "Casts no spells" },
  { value: "full", label: "Full caster: spells to 9th level, as a wizard" },
  { value: "half", label: "Half caster: from 2nd level, to 5th, as a paladin" },
  { value: "pact", label: "Pact magic: few slots, back on a short rest, as a warlock" },
] as const;
// The lists whose own class learns its spells for good.
const LEARNS = new Set(["bard", "ranger", "sorcerer", "warlock"]);

// How a class with a list of its own holds its spells (issue #833), said by
// the published caster that holds them the same way at its pace.
function styleOptions(t: (key: string, vars?: Record<string, string | number>) => string, casting: string) {
  const prepares = customListRules(casting as "full" | "half", "prepared") ?? "cleric";
  const learns = customListRules(casting as "full" | "half", "known") ?? "sorcerer";
  return [
    { value: "prepared", label: t("Prepares spells from the whole list each day, like a {class}", { class: prepares }) },
    { value: "known", label: t("Learns a set number of spells for good, like a {class}", { class: learns }) },
  ];
}

// Whether any class the engines know runs a feature of this name.
function engineTag(name: string): string | null {
  for (const classId of FEATURE_CLASSES) {
    const tag = engineRunsFeature(classId, name);
    if (tag) return tag;
  }
  return null;
}

function BorrowFeature({ onPick, taken, full }: { onPick: (feature: CatalogFeature) => void; taken: Set<string>; full: Set<number> }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const all = classFeatureCatalog();
  const results = useMemo(() => {
    const wanted = textKey(query);
    if (wanted.length < 2) return [];
    return all.filter((entry) => textKey(entry.name).includes(wanted) || textKey(entry.subclass).includes(wanted)).slice(0, 24);
  }, [all, query]);
  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-stone-500" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Borrow a feature from any class: extra attack, sneak attack, wild shape...")}
          aria-label={t("Find a published class or subclass feature to borrow")}
          className={cn(ui.input, "w-full pl-7 text-sm")}
        />
      </div>
      {results.length ? (
        <ul className="reveal stagger-up max-h-64 space-y-1 overflow-y-auto rounded-lg border border-stone-800 bg-stone-950/60 p-1.5">
          {results.map((entry) => {
            const done = taken.has(textKey(entry.name));
            const levelFull = !done && full.has(entry.level);
            return (
              <li key={`${entry.classId}/${entry.subclass}/${entry.name}`} className="flex items-start gap-2">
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
                  <span className="text-stone-200">{entry.name}</span> ({capital(entry.classId)}
                  {entry.subclass ? `, ${entry.subclass}` : ""})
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

function Features({ data, set }: { data: Data; set: (patch: Data) => void }) {
  const t = useT();
  const levels = (data.levels ?? {}) as Record<string, ClassFeatureRow[]>;
  const flat: Flat[] = Object.entries(levels)
    .flatMap(([level, features]) => features.map((feature) => ({ level: Number(level), feature })))
    .sort((a, b) => a.level - b.level);
  const write = (next: Flat[]) => {
    const grouped: Record<string, ClassFeatureRow[]> = {};
    for (const row of next) {
      (grouped[String(row.level)] ??= []).push(row.feature);
    }
    set({ levels: grouped });
  };
  const taken = new Set(flat.map((row) => textKey(row.feature.n)));
  const counts = featureCounts(levels);
  const full = new Set([...counts].filter(([, count]) => count >= FEATURE_LIMITS.perLevel).map(([level]) => level));
  return (
    <div className="space-y-1.5 text-sm">
      <SectionHead title={t("Features by level")} glyph="rest-level-up" className="mb-1" />
      {flat.map((row, index) => {
        const tag = row.feature.n.trim() ? engineTag(row.feature.n.trim()) : null;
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
                  placeholder="Arcane Strike"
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
                placeholder="Once a turn, a weapon hit deals an extra 1d8 force damage."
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
            <button type="button" aria-label={t("Remove {name}", { name: row.feature.n || t("feature") })} onClick={() => write(flat.filter((_, at) => at !== index))} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => write([...flat, { level: flat.length ? Math.min(20, flat[flat.length - 1].level + 1) : 1, feature: { n: "", d: "" } }])}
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
        {t("Granted by name as the character reaches each level. A borrowed feature keeps its name so the engine runs it; renaming it makes it words for the GM. Ability Score Improvements are counted by name, so keep them where the class should take them.")}
      </p>
    </div>
  );
}

// The armor categories; a druid's copy keeps its nonmetal shields, shown as
// shields with the rule beneath, and gives it up when shields are turned off.
function ArmorTraining({ armor, onChange }: { armor: string[]; onChange: (armor: string[]) => void }) {
  const t = useT();
  const nonmetal = armor.includes(NONMETAL_SHIELDS);
  const shown = armor.map((entry) => (entry === NONMETAL_SHIELDS ? "shields" : entry));
  return (
    <Field label={t("Armor training")} hint={nonmetal ? t("No metal armor or shields, as the druid.") : undefined} plain>
      <ToggleChips
        options={ARMOR_TRAINING}
        selected={shown}
        onChange={(next) => onChange(next.map((entry) => (entry === "shields" && nonmetal ? NONMETAL_SHIELDS : entry)))}
      />
    </Field>
  );
}

// Simple and martial weapons, and weapons by name beside them, the way the
// wizard trains with daggers and the bard with rapiers.
function WeaponTraining({ weapons, onChange }: { weapons: string[]; onChange: (weapons: string[]) => void }) {
  const t = useT();
  const categories = weapons.filter((entry) => (WEAPON_TRAINING as readonly string[]).includes(entry));
  const named = weapons.filter((entry) => !categories.includes(entry));
  const held = new Set(named.map((entry) => weaponNamed(entry)?.name).filter(Boolean));
  const open = SRD_WEAPONS.filter((weapon) => !categories.includes(weapon.category) && !held.has(weapon.name));
  return (
    <Field label={t("Weapon training")} plain>
      <div className="space-y-1.5">
        <ToggleChips options={WEAPON_TRAINING} selected={categories} onChange={(next) => onChange([...next, ...named])} />
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {named.map((weapon) => (
            <span key={weapon} className="live-in inline-flex items-center rounded-md border border-stone-700 pl-2 text-stone-200">
              {weapon}
              <button type="button" aria-label={t("Remove {name}", { name: weapon })} onClick={() => onChange(weapons.filter((entry) => entry !== weapon))} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {weapons.length < CLASS_LIST_LIMITS.weapons ? (
            <AddFromList
              prompt={t("Add a weapon")}
              className="min-h-10 sm:min-h-0"
              options={open.map((weapon) => ({ value: weapon.name.toLowerCase(), label: weapon.name }))}
              onPick={(weapon) => onChange([...weapons, weapon])}
            />
          ) : (
            <span role="status" className="live-in text-[11px] text-stone-400">
              {t("Weapon training holds {count}, the most a class keeps ({max}): tick simple or martial instead of naming each.", { count: weapons.length, max: CLASS_LIST_LIMITS.weapons })}
            </span>
          )}
        </div>
      </div>
    </Field>
  );
}

export function ClassFields({ data, set }: { data: Data; set: (patch: Data) => void }) {
  const t = useT();
  const tp = useTp();
  const blank = blankClassData();
  const saves = (Array.isArray(data.saves) ? data.saves : blank.saves) as string[];
  const skills = (data.skillChoices ?? blank.skillChoices) as { count: number; from: string[] };
  const tools = (Array.isArray(data.tools) ? data.tools : []) as string[];
  const casting = String(data.casterType ?? "none");
  const listChoice = String(data.spellListFrom ?? "wizard");
  const custom = listChoice === CUSTOM_SPELL_LIST;
  // A list of its own needs a host that keeps one (src/lib/capabilities.ts
  // customSpellLists); an older one drops it unread, so it is not offered.
  const offersCustom = hostOffers(useCapabilities(), "customSpellLists");
  const list = (custom ? "wizard" : listChoice) as (typeof SPELL_LISTS)[number];
  const style = casting === "pact" ? "known" : String(data.spellStyle ?? "prepared");
  const rules = custom ? customListRules(casting as "full" | "half" | "pact", style as "prepared" | "known") : null;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <SelectField
          label={t("Hit die")}
          value={String(data.hitDie ?? blank.hitDie)}
          options={HIT_DICE.map((die) => ({ value: String(die), label: `d${die}` }))}
          onChange={(value) => set({ hitDie: Number(value) })}
          hint={t("Hit points each level: the die, or its average, plus Constitution.")}
        />
        <Field label={t("Picks its subclass at level")} hint={t("The builder asks for a subclass at this level; workshop subclasses can be made under this class.")} plain>
          <NumberStepper label={t("Level the subclass is picked at")} value={Number(data.subclassLevel ?? blank.subclassLevel)} min={1} max={3} onChange={(subclassLevel) => set({ subclassLevel })} />
        </Field>
      </div>

      <Field label={t("Saving throws")} hint={saves.length === 2 ? t("Proficient in these two.") : t("Pick two.")} plain>
        <ToggleChips
          options={ABILITIES}
          selected={saves}
          labels={Object.fromEntries(ABILITIES.map((ability) => [ability, t(ABILITY_KEYS[ability])])) as Record<string, string>}
          onChange={(next) => set({ saves: next.length > 2 ? next.slice(-2) : next })}
        />
      </Field>

      <Field label={t("Skills")} hint={t("A character picks {count} of the {total} marked.", { count: skills.count, total: skills.from.length })} plain>
        <div className="space-y-1.5">
          <NumberStepper label={t("Skills a character picks")} value={skills.count} min={0} max={6} onChange={(count) => set({ skillChoices: { ...skills, count } })} />
          <ToggleChips options={ALL_SKILLS} selected={skills.from} labels={SKILL_LABELS} onChange={(from) => set({ skillChoices: { ...skills, from } })} />
        </div>
      </Field>

      <div className="grid gap-2 sm:grid-cols-2">
        <ArmorTraining armor={(data.armor ?? []) as string[]} onChange={(armor) => set({ armor })} />
        <WeaponTraining weapons={(data.weapons ?? []) as string[]} onChange={(weapons) => set({ weapons })} />
      </div>

      <Field label={t("Tools")} hint={tools.length ? undefined : t("None. A class like the rogue starts with thieves' tools.")} plain>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {tools.map((tool) => (
            <span key={tool} className="live-in inline-flex items-center rounded-md border border-stone-700 pl-2 text-stone-200">
              {tool}
              <button type="button" aria-label={t("Remove {name}", { name: tool })} onClick={() => set({ tools: tools.filter((entry) => entry !== tool) })} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {tools.length < CLASS_LIST_LIMITS.tools ? (
            <AddFromList
              prompt={t("Add a tool")}
              className="min-h-10 sm:min-h-0"
              options={TOOL_PROFICIENCIES.filter((tool) => !tools.some((entry) => textKey(entry) === textKey(tool))).map((tool) => ({ value: tool.toLowerCase(), label: tool }))}
              onPick={(tool) => set({ tools: [...tools, tool] })}
            />
          ) : (
            <span role="status" className="live-in text-[11px] text-stone-400">
              {tp("{count} tool, the most a class keeps ({max}).", "{count} tools, the most a class keeps ({max}).", { count: tools.length, max: CLASS_LIST_LIMITS.tools })}
            </span>
          )}
        </div>
      </Field>

      <div className="grid gap-2 sm:grid-cols-2">
        <SelectField
          label={t("Spellcasting")}
          value={casting}
          options={CASTING.map((option) => ({ ...option, label: t(option.label) }))}
          onChange={(casterType) =>
            set(
              casterType === "none"
                ? { casterType, spellListFrom: null, spellAbility: null }
                : { casterType, spellListFrom: custom ? CUSTOM_SPELL_LIST : list, spellAbility: data.spellAbility ?? LIST_ABILITY[list] },
            )
          }
        />
        {casting !== "none" ? (
          <SelectField<string>
            label={t("Spell list")}
            value={custom ? CUSTOM_SPELL_LIST : list}
            options={[
              ...SPELL_LISTS.map((value) => ({ value: value as string, label: t("The {list}'s", { list: value }) })),
              ...(offersCustom || custom ? [{ value: CUSTOM_SPELL_LIST, label: t("Its own: pick the spells") }] : []),
            ]}
            onChange={(spellListFrom) =>
              set(
                spellListFrom === CUSTOM_SPELL_LIST
                  ? { spellListFrom, spellList: Array.isArray(data.spellList) ? data.spellList : [], spellStyle: data.spellStyle ?? "prepared" }
                  : { spellListFrom, spellAbility: LIST_ABILITY[spellListFrom as (typeof SPELL_LISTS)[number]], spellList: undefined, spellStyle: undefined },
              )
            }
            hint={
              custom
                ? t("Its spells are the ones picked below. Cantrips and spells are counted as a {rules}'s are.", { rules: rules ?? "cleric" })
                : LEARNS.has(list)
                  ? t("Learns its spells for good, as that class does.")
                  : t("Prepares its spells each day, as that class does.")
            }
          />
        ) : null}
        {casting !== "none" ? (
          <SelectField
            label={t("Casts with")}
            value={String(data.spellAbility ?? LIST_ABILITY[list])}
            options={(["int", "wis", "cha"] as const).map((value) => ({ value, label: t(ABILITY_KEYS[value]) }))}
            onChange={(spellAbility) => set({ spellAbility })}
          />
        ) : null}
        {casting !== "none" && custom && casting !== "pact" ? (
          <SelectField<string>
            label={t("Gets its spells")}
            value={style}
            options={styleOptions(t, casting)}
            onChange={(spellStyle) => set({ spellStyle })}
            hint={t("How many it holds and when it can change them follow that class's tables.")}
          />
        ) : null}
      </div>
      {casting !== "none" && custom ? (
        <div className="space-y-1.5">
          <SectionHead title={t("The class's spells")} glyph="rest-spell-slot" className="mb-1" />
          {casting === "pact" ? (
            <p className="text-[11px] text-stone-500">{t("A pact caster learns a set number of spells for good, counted as a warlock's are.")}</p>
          ) : null}
          <CustomSpellList
            names={Array.isArray(data.spellList) ? (data.spellList as string[]) : []}
            onChange={(spellList) => set({ spellList })}
            // Counted as a paladin's or a ranger's: no cantrips to learn.
            noCantrips={casting === "half"}
          />
        </div>
      ) : null}

      <Features data={data} set={set} />
    </div>
  );
}

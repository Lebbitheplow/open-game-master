"use client";

import { workshopChoiceLabel } from "@/lib/workshop/option-labels";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import { NumberField, SelectField, TextArea, TextField, ToggleChips } from "@/app/workshop/homebrew/fields";
import { ChipList } from "@/app/workshop/plugin/fields";
import { MechGroup, list, num, sub } from "@/app/workshop/homebrew/MechGroup";
import { useTableLanguages } from "@/components/useTableLanguages";
import { LANGUAGES, TOOL_PROFICIENCIES, VISION_SUGGESTIONS } from "@/lib/workshop/pickers";
import { SKILL_IDS } from "@/lib/homebrew/item-magic-schema";
import { SRD_WEAPONS } from "@/lib/srd/weapons";
import { addChip, rowIcon } from "@/app/workshop/kit";
import { SpeciesTraitPicker } from "@/app/workshop/homebrew/SpeciesTraitPicker";
import { SpeciesChoiceFields } from "@/app/workshop/homebrew/SpeciesChoiceFields";
import { SpeciesSpellFields } from "@/app/workshop/homebrew/SpeciesSpellFields";
import { readSpeciesSpells, speciesSpellsSummary } from "@/lib/content/species-spells";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { Data } from "@/app/workshop/homebrew/draft";
import { speciesHoldsTrait } from "@/lib/srd/race-id";
import { heldTraitNames, MOVE_MODES, movesByTraits, resistanceTrait, resistedByTraits, speedTrait, traitParagraphs, withTrait, type MoveMode } from "@/lib/workshop/species-traits";
import { FeatureUsesFields } from "@/app/workshop/homebrew/FeatureUsesFields";
import { FeatureEffectsFields } from "@/app/workshop/homebrew/EffectListFields";
import { FeatureActionsFields } from "@/app/workshop/homebrew/FeatureActionsFields";
import { workshopCounterPicks } from "@/lib/srd/feature-action-presets";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import type { WorkshopUse } from "@/lib/srd/workshop-uses";
import { textKey } from "@/lib/language/text-logic";
import { DAMAGE_TYPES } from "@/lib/dm/damage-logic";
import { AddFromList } from "@/components/ui/AddFromList";
import { RACE_LIMITS } from "@/lib/homebrew/race-data";
import { useT } from "@/lib/locale";
import { SpeedFields } from "@/app/workshop/homebrew/SpeedFields";
import { readSpeciesSpeeds, speedWords } from "@/lib/homebrew/species-speeds";

// A species: the numbers the builder reads (scores, speed, size, languages),
// the structured grants the SRD's races carry (skills, tools, weapon and
// armor training, a cantrip, the picks it leaves the player) and its traits.
// Everything here is what the builder offers and the creation check holds a
// character to (src/lib/homebrew/race-data.ts); the size, the dwarf's
// heavy-armor clause and the traits named as published are read at the
// table (src/lib/srd/race-id.ts).

type Props = { data: Data; set: (patch: Data) => void };
type AsiRow = { attributes: string[]; value: number };

const ABILITY_NAMES = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"] as const;
const ABILITY_IDS = ["str", "dex", "con", "int", "wis", "cha"] as const;
const ABILITY_LABELS = Object.fromEntries(ABILITY_IDS.map((id) => [id, id.toUpperCase()])) as Record<(typeof ABILITY_IDS)[number], string>;
const SKILL_LABELS = Object.fromEntries(SKILL_IDS.map((id) => [id, id.replace(/_/g, " ")])) as Record<(typeof SKILL_IDS)[number], string>;
const ARMOR = ["light", "medium", "heavy", "shields"] as const;
const CANTRIP_LISTS = ["", "bard", "cleric", "druid", "sorcerer", "warlock", "wizard"];
const TOOLS = TOOL_PROFICIENCIES.map((tool) => tool.toLowerCase());
// As the SRD's races write their training: "battleaxes", "martial weapons".
const WEAPONS = ["simple weapons", "martial weapons", ...SRD_WEAPONS.map((weapon) => `${weapon.name.toLowerCase()}s`)];

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

// Languages are a list; a species written before they were kept as text.
function languageList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return String(value ?? "")
    .split(/,|\band\b/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function AbilityIncreases({ data, set }: Props) {
  const t = useT();
  const asi = Array.isArray(data.asi) ? (data.asi as AsiRow[]) : [];
  const put = (next: AsiRow[]) => set({ asi: next });
  const choice = sub(data.asiChoice);
  const putChoice = (patch: Data) => {
    const next = { ...choice, ...patch };
    set({ asiChoice: num(next.count) > 0 ? next : undefined });
  };
  return (
    <div className="space-y-1.5 text-sm">
      <SectionHead title={t("Ability score increases")} glyph="ability-str" className="mb-1" />
      {asi.map((row, index) => (
        <div key={index} className="live-in flex flex-wrap items-center gap-1.5">
          <span className="w-44">
            <Select
              value={row.attributes[0] ?? "Strength"}
              label={t("Ability")}
              options={ABILITY_NAMES.map((name) => ({
                value: name as string,
                label: name,
                icon: { kind: "glyph" as const, key: `ability-${name.slice(0, 3).toLowerCase()}` },
              }))}
              onChange={(name) => put(asi.map((entry, at) => (at === index ? { ...entry, attributes: [name] } : entry)))}
            />
          </span>
          <NumberStepper label={t("Increase")} value={row.value} min={-2} max={3} onChange={(value) => put(asi.map((entry, at) => (at === index ? { ...entry, value } : entry)))} />
          <button type="button" aria-label={t("Remove increase")} onClick={() => put(asi.filter((_, at) => at !== index))} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {asi.length < 6 ? (
        <button type="button" onClick={() => put([...asi, { attributes: ["Dexterity"], value: 1 }])} className={cn(ui.btnSmall, addChip)}>
          <Plus className="size-3" /> {t("Add an increase")}
        </button>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-stone-400">
        <span>{t("And the player picks")}</span>
        <NumberStepper size="sm" label={t("Abilities the player picks")} value={num(choice.count)} min={0} max={3} onChange={(count) => putChoice({ count })} />
        <span>{t("abilities to raise by")}</span>
        <NumberStepper size="sm" label={t("Raised by", { context: "workshop.homebrew.species.raisedBy" })} value={num(choice.amount, 1)} min={1} max={2} onChange={(amount) => putChoice({ amount })} />
      </div>
      {num(choice.count) > 0 ? (
        <div className="live-in space-y-1">
          <span className="text-[11px] text-stone-400">{t("From (none ticked: any ability)")}</span>
          <ToggleChips options={ABILITY_IDS} labels={ABILITY_LABELS} selected={list(choice.from)} onChange={(from) => putChoice({ from: from.length ? from : undefined })} />
        </div>
      ) : null}
    </div>
  );
}

function Languages({ data, set }: Props) {
  const t = useT();
  const { languages } = useTableLanguages(LANGUAGES);
  const known = languageList(data.languages);
  const choice = sub(data.languageChoice);
  const from = list(choice.from);
  const putChoice = (patch: Data) => {
    const next = { count: num(choice.count, 1), from, ...patch };
    set({ languageChoice: list(next.from).length ? next : undefined });
  };
  return (
    <div className="space-y-1.5 text-sm">
      <SectionHead title={t("Languages")} glyph="system-lore" className="mb-1" />
      <ChipList items={known} onChange={(languages) => set({ languages })} options={languages} labelFor={(value) => workshopChoiceLabel(value, LANGUAGES, t.locale)} prompt={t("Add a language")} max={12} />
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
        <span>{t("Plus")}</span>
        <NumberStepper size="sm" label={t("Languages of the player's choice")} value={num(data.bonusLanguages)} min={0} max={4} onChange={(bonusLanguages) => set({ bonusLanguages: bonusLanguages || undefined })} />
        <span>{t("of the player's choice")}</span>
      </div>
      <div className="space-y-1">
        <span className="text-[11px] text-stone-400">{t("Or a pick from a short list (\"Common or Undercommon\")")}</span>
        <ChipList items={from} onChange={(next) => putChoice({ from: next })} options={languages} labelFor={(value) => workshopChoiceLabel(value, LANGUAGES, t.locale)} prompt={t("Offer a language")} max={12} />
        {from.length ? (
          <span className="live-in flex items-center gap-2 text-[11px] text-stone-400">
            {t("The player picks")}
            <NumberStepper size="sm" label={t("Languages picked from the list")} value={num(choice.count, 1)} min={1} max={3} onChange={(count) => putChoice({ count })} />
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Training({ data, set }: Props) {
  const t = useT();
  const skills = list(data.skills);
  const tools = list(data.tools);
  const toolChoice = sub(data.toolChoice);
  const toolFrom = list(toolChoice.from);
  const armor = list(data.armor);
  const weapons = list(data.weapons);
  const cantrip = sub(data.cantripChoice);
  const skillChoice = sub(data.skillChoice);
  const skillFrom = list(skillChoice.from);
  const putSkillChoice = (patch: Data) => {
    const next = { count: num(skillChoice.count), from: skillFrom, ...patch };
    set({ skillChoice: next.count ? { count: next.count, ...(list(next.from).length ? { from: next.from } : {}) } : undefined });
  };
  const summary = [
    skills.length ? skills.join(", ").replace(/_/g, " ") : "",
    num(sub(data.skillChoice).count) ? t("{count} skills of choice", { count: num(sub(data.skillChoice).count) }) : "",
    tools.length ? tools.join(", ") : "",
    armor.length ? t("{list} armor", { list: armor.join(", ") }) : "",
    weapons.length ? t("{count} weapons", { count: weapons.length }) : "",
    cantrip.list ? t("a {list} cantrip", { list: String(cantrip.list) }) : "",
  ].filter(Boolean).join("; ");
  const open = summary.length > 0;
  const putToolChoice = (patch: Data) => {
    const next = { count: num(toolChoice.count, 1), from: toolFrom, ...patch };
    set({ toolChoice: list(next.from).length ? next : undefined });
  };
  return (
    <MechGroup title={t("What it trains")} summary={summary || t("nothing")} open={open}>
      <div className="col-span-2 space-y-1 sm:col-span-4">
        <span className="text-[11px] text-stone-400">{t("Skills it is proficient in")}</span>
        <ToggleChips options={SKILL_IDS} labels={SKILL_LABELS} selected={skills} max={RACE_LIMITS.skills} onChange={(next) => set({ skills: next.length ? next : undefined })} />
      </div>
      <NumberField
        label={t("Skills of the player's choice")}
        value={num(skillChoice.count)}
        min={0}
        max={4}
        onChange={(count) => putSkillChoice({ count })}
      />
      {num(skillChoice.count) ? (
        <div className="live-in col-span-2 space-y-1 sm:col-span-4">
          <span className="text-[11px] text-stone-400">{t("Picked from (none ticked: any skill)")}</span>
          <ToggleChips options={SKILL_IDS} labels={SKILL_LABELS} selected={skillFrom} onChange={(from) => putSkillChoice({ from })} />
        </div>
      ) : null}
      <div className="col-span-2 space-y-1 sm:col-span-4">
        <span className="text-[11px] text-stone-400">{t("Tools it is proficient with")}</span>
        <ChipList items={tools} onChange={(next) => set({ tools: next.length ? next : undefined })} options={TOOLS} labelFor={(value) => workshopChoiceLabel(value, TOOLS, t.locale)} prompt={t("Add a tool")} max={6} />
      </div>
      <div className="col-span-2 space-y-1 sm:col-span-4">
        <span className="text-[11px] text-stone-400">{t("Or one tool of the player's choice from")}</span>
        <ChipList items={toolFrom} onChange={(from) => putToolChoice({ from })} options={TOOLS} labelFor={(value) => workshopChoiceLabel(value, TOOLS, t.locale)} prompt={t("Offer a tool")} max={12} />
      </div>
      <div className="col-span-2 space-y-1 sm:col-span-4">
        <span className="text-[11px] text-stone-400">{t("Armor training")}</span>
        <ToggleChips options={ARMOR} selected={armor} onChange={(next) => set({ armor: next.length ? next : undefined })} />
      </div>
      <div className="col-span-2 space-y-1 sm:col-span-4">
        <span className="text-[11px] text-stone-400">{t("Weapon training")}</span>
        <ChipList items={weapons} onChange={(next) => set({ weapons: next.length ? next : undefined })} options={WEAPONS} labelFor={(value) => workshopChoiceLabel(value, WEAPONS, t.locale)} prompt={t("Add a weapon")} max={12} />
      </div>
      <SelectField
        label={t("A cantrip from")}
        value={String(cantrip.list ?? "")}
        options={CANTRIP_LISTS.map((value) => ({ value, label: value ? t("the {list} list", { list: value }) : t("no list") }))}
        onChange={(value) => set({ cantripChoice: value ? { list: value, count: num(cantrip.count, 1) } : undefined })}
      />
      {cantrip.list ? (
        <NumberField label={t("Cantrips", { context: "workshop.homebrew.species.cantrips" })} value={num(cantrip.count, 1)} min={1} max={3} onChange={(count) => set({ cantripChoice: { list: cantrip.list, count: count || 1 } })} />
      ) : null}
      <CopiedPicks data={data} set={set} />
    </MechGroup>
  );
}

// The picks a copy of a published species carries that the fields above do
// not write (a copied gearforged's weapons of choice, a human chassis's
// skills or tools and its expertise, a shade's Living Origin): the builder
// asks the player for them, so they are shown here, each with a way to
// remove it, where before the species asked for them unseen.
function CopiedPicks({ data, set }: Props) {
  const t = useT();
  const weapon = sub(data.weaponChoice);
  const picks = [
    weapon.count ? { key: "weaponChoice", text: t("{count} weapons of the player's choice, from {list}", { count: num(weapon.count), list: list(weapon.from).slice(0, 6).join(", ") + (list(weapon.from).length > 6 ? "..." : "") }) } : null,
    num(sub(data.trainingChoice).count) ? { key: "trainingChoice", text: t("{count} skills or tools of the player's choice", { count: num(sub(data.trainingChoice).count) }) } : null,
    num(data.expertiseChoice) ? { key: "expertiseChoice", text: t("Expertise in {count} of its skills, the player's choice", { count: num(data.expertiseChoice) }) } : null,
    data.livingOrigin === true ? { key: "livingOrigin", text: t("A living origin: the player picks the people it was in life") } : null,
  ].filter((pick): pick is { key: string; text: string } => Boolean(pick));
  if (!picks.length) return null;
  return (
    <div className="col-span-2 space-y-1 sm:col-span-4" data-species-copied-picks>
      <span className="text-[11px] text-stone-400">{t("Also asks the player, from the species it was copied from")}</span>
      <ul className="space-y-1">
        {picks.map((pick) => (
          <li key={pick.key} className="live-in flex items-center gap-2 text-xs text-stone-200">
            <span className="min-w-0 flex-1">{pick.text}</span>
            <button type="button" aria-label={t("Remove {name}", { name: pick.text })} onClick={() => set({ [pick.key]: undefined })} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
              <X className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// The spells every one of its people casts by nature (issue #833), as the
// tiefling's Infernal Legacy: shown on a host that keeps them. The summary
// line is speciesSpellsSummary's — the engine's own English words (the same
// builder feeds the AI-side sheet), quoted here as the folded row's summary.
function Spells({ data, set }: Props) {
  const t = useT();
  const group = readSpeciesSpells(data.spells);
  return (
    <MechGroup title={t("Spells it casts")} summary={speciesSpellsSummary(group) || t("none", { context: "workshop.homebrew.hazard.none" })} open={Boolean(group)}>
      <SpeciesSpellFields
        value={data.spells}
        put={(spells) => set({ spells })}
        title={t("Spells every one of them casts")}
        hint={t("As a tiefling's Infernal Legacy. A cantrip is cast at will; a spell of 1st level or higher a set number of times without a spell slot, and again after a rest. An option of the player's choice below can give spells of its own.")}
        pickLabel={t("Find a spell the species gives")}
      />
    </MechGroup>
  );
}

export function SpeciesFields({ data, set }: Props) {
  const t = useT();
  const speed = (data.speed as { walk?: number } | undefined)?.walk ?? 30;
  const capabilities = useCapabilities();
  const spells = hostOffers(capabilities, "speciesSpells");
  // Flying, swimming and climbing as speeds of their own, on a host that
  // keeps them (src/lib/homebrew/species-speeds.ts); an older one keeps the
  // walking speed only, and its speeds stay trait words.
  const speeds = hostOffers(capabilities, "speciesSpeeds");
  const speedBlock = (data.speed && typeof data.speed === "object" ? data.speed : {}) as Data;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <SelectField
          label={t("size")}
          value={capital(String(data.size ?? "Medium").toLowerCase())}
          options={["Tiny", "Small", "Medium", "Large"].map((value) => ({ value, label: value }))}
          onChange={(size) => set({ size })}
          hint={t("A Small creature swings a heavy weapon at disadvantage.")}
        />
        <NumberField distance label={t("Speed (ft)")} value={speed} min={5} max={120} step={5} onChange={(walk) => set({ speed: { ...speedBlock, walk: walk === "" ? 30 : walk } })} />
        <TextField
          label={t("Vision")}
          value={String(data.vision ?? "")}
          onChange={(vision) => set({ vision })}
          // An example of what to type, and the board reads the word in English
          // (los.ts darkvisionTilesFromText): a translated one would show an
          // author words that give their species no darkvision.
          placeholder="Darkvision 60 ft"
          maxLength={120}
          suggestions={VISION_SUGGESTIONS}
        />
        <label className="flex items-center gap-2 self-end pb-2 text-xs text-stone-300 pointer-coarse:min-h-10">
          <input
            type="checkbox"
            checked={data.heavyArmorSpeed === true}
            onChange={(event) => set({ heavyArmorSpeed: event.target.checked || undefined })}
            className="accent-amber-500"
          />
          {t("Heavy armor never slows it")}
        </label>
      </div>
      {speeds ? (
        <div className="space-y-1">
          <SpeedFields value={speedBlock} walk={speed} onChange={(picked) => set({ speed: { walk: speed, ...picked } })} />
          <p className="text-[11px] text-stone-500">{t("Every one of its people moves this way. The board, the swimming and falling rules and the sheet read these as they read a magic item's speeds.")}</p>
        </div>
      ) : null}
      <AbilityIncreases data={data} set={set} />
      <Languages data={data} set={set} />
      <Training data={data} set={set} />
      {spells ? <Spells data={data} set={set} /> : null}
      <SpeciesChoiceFields data={data} set={set} />
      <div className="space-y-1.5">
        <SpeciesTraitPicker traits={String(data.traits ?? "")} onChange={(traits) => set({ traits })} />
        <TextArea
          label={t("Traits")}
          value={String(data.traits ?? "")} readingPath="traits"
          onChange={(traits) => set({ traits })}
          placeholder={t("**_Marsh Stride._** Difficult terrain in wetlands costs you no extra movement.\n\n**_Reed Sight._** You have advantage on Perception checks in tall grass.")}
          rows={6}
          maxLength={6000}
          hint={t("One trait per paragraph, its name in bold with a full stop: **Marsh Stride.** or **_Marsh Stride._** The traits the table reads are listed below. A trait picked above, or named like a published one (Draconic Ancestry, Dwarven Toughness, Lucky, Infernal Legacy), is run by the engine at the table.")}
        />
        <TraitsRead traits={String(data.traits ?? "")} />
        <Resistances traits={String(data.traits ?? "")} onChange={(traits) => set({ traits })} />
        <Moves traits={String(data.traits ?? "")} walk={speed} onChange={(traits) => set({ traits })} fields={speeds ? speedWords(readSpeciesSpeeds(speedBlock)) : null} />
        <TraitUses data={data} set={set} />
        <DraconicNote traits={String(data.traits ?? "")} choice={Boolean(data.variants)} />
      </div>
    </div>
  );
}

// The traits the table reads off the text, as the builder and the server
// read them (src/lib/content/mechanics.ts traitHeading), so a paragraph
// written another way is seen to be missing here as well as in the findings.
function TraitsRead({ traits }: { traits: string }) {
  const t = useT();
  const names = heldTraitNames(traits);
  return (
    <p data-species-traits className="text-[11px] text-stone-400">
      {names.length ? t("Traits the table reads: {list}.", { list: names.join(", ") }) : t("The table reads no traits yet.")}
    </p>
  );
}

// How the species moves at the table besides walking, and a pick for
// another speed, written as a trait the board reads (species-traits.ts
// speedTrait) at the species' walking speed, where it stays editable.
// `fields`: the speeds picked above, in words, on a host that keeps them;
// the traits' own speeds are said beside them, and no trait is written.
function Moves({ traits, walk, onChange, fields }: { traits: string; walk: number; onChange: (traits: string) => void; fields: string | null }) {
  const t = useT();
  const moves = movesByTraits(traits);
  const words: Record<MoveMode, string> = { fly: t("flies"), swim: t("swims"), climb: t("climbs") };
  if (fields !== null) {
    const all = [fields, ...(moves.length ? [t("its traits say it {list}", { list: moves.map((mode) => words[mode]).join(", ") })] : [])].filter(Boolean);
    return (
      <p className="live-in text-[11px] text-stone-400" data-species-moves>
        {all.length ? t("Moves at the table: walks, and {list}.", { list: all.join("; ") }) : t("Only walks at the table.")}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-400" data-species-moves>
      <span>{moves.length ? t("Moves at the table: walks, and {list}.", { list: moves.map((mode) => words[mode]).join(", ") }) : t("Only walks at the table.")}</span>
      <AddFromList
        prompt={t("Add a speed")}
        options={MOVE_MODES.filter((mode) => !moves.includes(mode)).map((mode) => ({ value: mode, label: { fly: t("Flying"), swim: t("Swimming"), climb: t("Climbing") }[mode] }))}
        onPick={(mode) => onChange(withTrait(traits, speedTrait(mode as MoveMode, walk)))}
      />
    </div>
  );
}

// Each trait's limited uses (src/lib/srd/workshop-uses.ts): a breath, a
// once-a-rest heal, dealt as a card at the table. Stored by the trait's name;
// a trait renamed or removed takes its uses with it on the next save.
// And each trait's standing effects (src/lib/srd/workshop-effects.ts), kept
// the same way.
function TraitUses({ data, set }: Props) {
  const t = useT();
  const capabilities = useCapabilities();
  const offered = hostOffers(capabilities, "workshopUses") || hostOffers(capabilities, "featureEffects");
  const names = [...traitParagraphs(String(data.traits ?? "")).keys()];
  const held = Array.isArray(data.traitUses) ? (data.traitUses as Array<{ trait: string } & Record<string, unknown>>) : [];
  const heldEffects = Array.isArray(data.traitEffects) ? (data.traitEffects as Array<{ trait: string; effects: MagicItemEffect[] }>) : [];
  if (!offered || !names.length) return null;
  const named = (trait: string) => names.some((name) => textKey(name) === textKey(trait));
  const write = (trait: string, uses: WorkshopUse | undefined) => {
    const rest = held.filter((entry) => textKey(entry.trait) !== textKey(trait) && named(entry.trait));
    set({ traitUses: uses ? [...rest, { trait, ...uses }] : rest.length ? rest : undefined });
  };
  const writeEffects = (trait: string, effects: MagicItemEffect[] | undefined) => {
    const rest = heldEffects.filter((entry) => textKey(entry.trait) !== textKey(trait) && named(entry.trait));
    set({ traitEffects: effects ? [...rest, { trait, effects }] : rest.length ? rest : undefined });
  };
  const heldActions = Array.isArray(data.traitActions) ? (data.traitActions as Array<{ trait: string; actions: Data[] }>) : [];
  const writeActions = (trait: string, actions: Data[] | undefined) => {
    const rest = heldActions.filter((entry) => textKey(entry.trait) !== textKey(trait) && named(entry.trait));
    set({ traitActions: actions ? [...rest, { trait, actions }] : rest.length ? rest : undefined });
  };
  const traitCounters = workshopCounterPicks(held.map((entry) => ({ name: entry.trait, uses: entry })));
  return (
    <div className="space-y-1" data-species-trait-uses>
      {names.map((name) => (
        <div key={name} className="space-y-1">
          <span className="text-[11px] text-stone-300">{name}</span>
          <FeatureUsesFields value={held.find((entry) => textKey(entry.trait) === textKey(name))} onChange={(uses) => write(name, uses)} />
          <FeatureEffectsFields value={heldEffects.find((entry) => textKey(entry.trait) === textKey(name))?.effects} onChange={(effects) => writeEffects(name, effects)} />
          <FeatureActionsFields
            value={heldActions.find((entry) => textKey(entry.trait) === textKey(name))?.actions}
            canSpendUses={held.some((entry) => textKey(entry.trait) === textKey(name))}
            counters={traitCounters.filter((pick) => textKey(pick.label) !== textKey(name))}
            onChange={(actions) => writeActions(name, actions)}
          />
        </div>
      ))}
      <p className="text-[11px] text-stone-500">{t("A trait with limited uses is a card in a fight; the rest are words for the GM and the rules the table reads.")}</p>
    </div>
  );
}

// The damage the species resists at the table, and a pick for another. The
// damage engine reads a resistance from a trait's name ("Fire Resistance"),
// so a pick writes the trait that way, where it stays editable.
function Resistances({ traits, onChange }: { traits: string; onChange: (traits: string) => void }) {
  const t = useT();
  const resisted = resistedByTraits(traits);
  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-400" data-species-resists>
      <span>{resisted.length ? t("Resists at the table: {list}.", { list: resisted.join(", ") }) : t("Resists no damage at the table.")}</span>
      <AddFromList
        prompt={t("Add a resistance")}
        options={DAMAGE_TYPES.filter((type) => !resisted.includes(type))}
        onPick={(type) => onChange(withTrait(traits, resistanceTrait(type)))}
      />
    </div>
  );
}

// A species with the Dragonborn's ancestry (a Half-Dragon, say): what the
// player will be asked, and the breath that goes with it. A breath with no
// ancestry has no damage type of its own. A species with a player's choice
// of its own says what its options breathe in the findings instead.
function DraconicNote({ traits, choice }: { traits: string; choice: boolean }) {
  const t = useT();
  const rules = { traitNames: heldTraitNames(traits) };
  const ancestry = speciesHoldsTrait(rules, "draconic ancestry");
  const breath = speciesHoldsTrait(rules, "breath weapon");
  if (choice || (!ancestry && !breath)) return null;
  return (
    <p className="live-in text-[11px] text-stone-400" data-draconic-note>
      {ancestry && breath
        ? t("A player building this species picks a dragon: it sets their breath weapon's damage and save, and the damage they resist.")
        : ancestry
          ? t("A player building this species picks a dragon: it sets the damage they resist. Add Breath Weapon above to give them the breath too.")
          : t("Breath Weapon takes its damage and save from a dragon: add Draconic Ancestry above so the player picks one.")}
    </p>
  );
}

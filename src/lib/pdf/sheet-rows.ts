import type { Locale } from "@/lib/i18n/translate";
import { formatNumber } from "@/lib/i18n/distance";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import type { T } from "@/lib/book/book-style";
import { computeSheetDerived, formatModifier, speedFor, SRD_SKILLS, skillLabel, type SheetDerived } from "@/lib/srd";
import { classListFor, slotTableFor } from "@/lib/srd/multiclass";
import { authoredDarkvisionFeet } from "@/lib/srd/authored-effects-more";
import { attunementSlotsFor } from "@/lib/srd/armor";
import { populateResources, resourceDef, sheetResourceName } from "@/lib/srd/class-resources";
import { resourceDisplayName } from "@/lib/srd/class-resources-fr";
import { UNLIMITED_USES } from "@/lib/srd/resource-limits";
import { hitDiceLeft, hitDicePoolsLeft } from "@/lib/srd/hit-dice-left";
import { matchWeapon } from "@/lib/srd/weapons";
import { writtenRituals } from "@/lib/srd/ritual-book";
import { bundledSpellFacts, type SpellFacts } from "@/lib/srd/spell-facts";
import { isCantripName } from "@/lib/srd/spell-lists";
import { INSPIRATION_ID } from "@/lib/dm/roll-riders";
import { swingBasis } from "@/lib/dm/attack-features";
import { weaponAttackProfile, weaponOf } from "@/lib/dm/attack-logic";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { darkvisionTilesFromText } from "@/lib/battlemap/los";
import { backgroundFeatureName, classFeatureName, contentName, speciesTraitName, subclassName } from "@/lib/content/names";
import { classDisplayNameFor, classLevelWords, speciesNameFor } from "@/lib/characters/class-words";
import { alignmentLabel } from "@/lib/characters/alignment-labels";
import { compareNames, textKey } from "@/lib/language/text-logic";
import type { PdfCharacter } from "./pdf-character";

// What the printed sheet says, as rows of words: every derived number from
// the helpers the app's own sheet reads, so paper and screen agree, and every
// name in the reader's language where the maps carry it. Pure: the layout
// (sheet-front.ts, sheet-spells.ts, sheet-details.ts) only places them.

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export type AbilityId = (typeof ABILITIES)[number];

// One spell as its content row prints it, for what the bundled facts do not
// say (a duration) or do not know (a workshop's own spell).
export type SpellLine = { level: number; time: string; range: string; components: string; duration: string; concentration: boolean; ritual: boolean };

// The words looked up for a sheet (sheet-texts.ts), each by the name the
// sheet holds.
export type SheetTexts = {
  features: Map<string, string>;
  feats: Map<string, string>;
  items: Map<string, string>;
  spells: Map<string, SpellLine>;
};

export const NO_TEXTS: SheetTexts = { features: new Map(), feats: new Map(), items: new Map(), spells: new Map() };

export type SheetWords = { t: T; locale: Locale };

export const abilityName = (t: T, id: AbilityId): string =>
  ({ str: t("Strength"), dex: t("Dexterity"), con: t("Constitution"), int: t("Intelligence"), wis: t("Wisdom"), cha: t("Charisma") })[id];

const titled = (value: string) => value.replace(/[-_]/g, " ").replace(/(^|\s)(['‘]?)([a-z])/g, (_, before: string, quote: string, letter: string) => `${before}${quote}${letter.toUpperCase()}`);

// The engines read a whole play sheet. A library character has the parts they
// read, and nothing has happened to it yet.
export function engineSheet(c: PdfCharacter) {
  return { ...c, conditions: c.conditions ?? [], resources: resourcesOf(c) };
}

// A library character's counters, as the seat would fill them in.
function resourcesOf(c: PdfCharacter): NonNullable<CharacterSheet["resources"]> {
  if (c.resources) return c.resources;
  const derived = computeSheetDerived(c);
  return populateResources(c.features, c.level, derived.abilityMods, undefined, c.classes, c.feats, c.campaignId, { race: c.race, class: c.class, subclass: c.subclass, background: c.background }, derived.proficiencyBonus);
}

export function identityRows(c: PdfCharacter, { t, locale }: SheetWords): Array<[label: string, value: string]> {
  const classes = classListFor(c);
  return [
    [t("Class and level"), classLevelWords(c, (id) => classDisplayNameFor(id, locale))],
    [t("Species"), speciesNameFor(c, locale)],
    [t("Background"), c.background ? contentName("backgrounds", c.backgroundLabel ?? titled(c.background), locale) : ""],
    [t("Subclass"), classes.filter((entry) => entry.subclass).map((entry) => subclassName(entry.id, entry.subclass, locale)).join(" / ")],
    [t("Alignment"), c.alignment && locale !== "en" ? alignmentLabel(t, c.alignment) : c.alignment],
    [t("Experience", { context: "table.sheet.experience" }), formatNumber(locale, c.xp)],
  ];
}

export type SkillRow = { name: string; ability: string; bonus: string; trained: boolean; expert: boolean };

export function skillRows(c: PdfCharacter, derived: SheetDerived, { t, locale }: SheetWords): SkillRow[] {
  const expertise = c.proficiencies.expertise ?? [];
  return SRD_SKILLS.map((skill) => {
    const expert = expertise.includes(skill.id);
    return { name: skillLabel(skill.id, locale), ability: t(skill.ability.toUpperCase()), bonus: formatModifier(derived.skills[skill.id] ?? 0), trained: expert || c.proficiencies.skills.includes(skill.id), expert };
  }).sort((a, b) => compareNames(a.name, b.name));
}

export function senseRows(c: PdfCharacter, derived: SheetDerived, { t }: SheetWords): Array<[string, string]> {
  const named = darkvisionTilesFromText([...c.features.map((feature) => feature.name), c.race]);
  const dark = Math.floor(authoredDarkvisionFeet(engineSheet(c), named * 5) / 5) * 5;
  return [
    [t("Passive Perception"), String(derived.passivePerception)],
    [t("Passive Investigation"), String(derived.passiveInvestigation)],
    [t("Darkvision"), dark ? t("{speed} ft", { speed: dark }) : ""],
  ];
}

export function trainingLines(c: PdfCharacter, { t }: SheetWords): string {
  const word = (value: string) => {
    const title = titled(value);
    const said = t(title);
    if (said !== title) return said;
    const first = value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
    const other = t(first);
    return other !== first ? other : title;
  };
  const p = c.proficiencies;
  return ([[t("Armor"), p.armor], [t("Weapons", { context: "sheet.training.weapons" }), p.weapons], [t("Tools"), p.tools], [t("Languages"), p.languages]] as Array<[string, string[]]>)
    .filter(([, values]) => values.length)
    .map(([label, values]) => `${label}: ${[...new Set(values.map(word))].join(", ")}`)
    .join("\n");
}

// Damage with no die in it is one number, never under none: "1-1" of an
// unarmed strike reads 0.
const settled = (expression: string) => (/^\d+([+-]\d+)*$/.test(expression) ? String(Math.max(0, (expression.match(/[+-]?\d+/g) ?? []).reduce((sum, part) => sum + Number(part), 0))) : expression);

export type AttackRow = { name: string; toHit: string; damage: string; range: string };

export function attackRows(c: PdfCharacter, derived: SheetDerived, { t, locale }: SheetWords): AttackRow[] {
  const sheet = engineSheet(c);
  const rows: AttackRow[] = [];
  const add = (name: string, srd: ReturnType<typeof matchWeapon>) => {
    const basis = swingBasis(sheet, { displayName: name, srd, unarmed: !srd }, derived);
    const profile = weaponAttackProfile(basis.derived, basis.weapons, basis.resolved);
    const reach = profile.ranged || profile.thrown ? profile.rangeTiles : profile.reachTiles;
    rows.push({
      name: srd ? contentName("items", profile.weapon, locale) : name,
      toHit: formatModifier(profile.toHit),
      damage: `${settled(profile.damageExpression)} ${damageTypeWord(profile.damageType, locale)}`.trim(),
      range: profile.longRangeTiles && reach === profile.rangeTiles ? t("{range}/{long} ft", { range: reach * 5, long: profile.longRangeTiles * 5 }) : t("{speed} ft", { speed: reach * 5 }),
    });
  };
  const seen = new Set<string>();
  for (const item of c.equipment) {
    const srd = weaponOf(item) ?? matchWeapon(item);
    if (!srd || seen.has(textKey(item.name))) continue;
    seen.add(textKey(item.name));
    add(item.name, srd);
  }
  add(t("Unarmed strike"), null);
  return rows;
}

export type ResourceRow = { name: string; max: number; used: number; unlimited: boolean; rest: string };

export function resourceRows(c: PdfCharacter, { t, locale }: SheetWords): ResourceRow[] {
  const sheet = engineSheet(c);
  return Object.entries(sheet.resources)
    // Inspiration has its own box beside the death saves.
    .filter(([id, pool]) => pool.max > 0 && id !== INSPIRATION_ID)
    .map(([id, pool]) => ({
      name: resourceDisplayName(id, locale) ?? sheetResourceName(id, sheet),
      max: pool.max,
      used: Math.min(pool.used, pool.max),
      unlimited: pool.max >= UNLIMITED_USES,
      rest: resourceDef(id)?.recharge === "short" ? t("Short rest") : t("Long rest"),
    }));
}

export function hitDiceWords(c: PdfCharacter): string {
  const sheet = engineSheet(c);
  const pools = hitDicePoolsLeft({ ...sheet, hitDicePools: c.hitDicePools ?? null });
  return (pools ?? [{ die: c.hitDice.die, left: hitDiceLeft(sheet), total: c.hitDice.total }]).map((pool) => `${pool.left}/${pool.total}${pool.die}`).join(" + ");
}

// The speed they really walk at: a monk's and a barbarian's own, and heavy
// armor's cost, as the app's sheet reads it.
export function speedWords(c: PdfCharacter, derived: SheetDerived, { t }: SheetWords): { walk: string; others: string[] } {
  const speeds = derived.speeds;
  return {
    walk: t("{speed} ft", { speed: speedFor(c) }),
    others: [speeds?.fly ? t("Fly {n} ft", { n: speeds.fly }) : "", speeds?.swim ? t("Swim {n} ft", { n: speeds.swim }) : "", speeds?.climb ? t("Climb {n} ft", { n: speeds.climb }) : ""].filter(Boolean),
  };
}

export function itemWords(item: EquipmentItem, { t, locale }: SheetWords): string {
  const marks = [item.attuned ? t("attuned") : "", item.equipped && !item.attuned ? t("worn") : ""].filter(Boolean);
  const name = contentName("items", item, locale);
  return `${item.qty > 1 ? `${item.qty} x ` : ""}${name}${marks.length ? ` (${marks.join(", ")})` : ""}`;
}

export function attunementWords(c: PdfCharacter, { t }: SheetWords): string {
  const count = c.equipment.filter((item) => item.attuned || item.attuning).length;
  return count ? t("Attuned {count}/{max}", { count, max: attunementSlotsFor(c) }) : "";
}

export type FeatureRow = { name: string; text: string };

export function featureRows(c: PdfCharacter, texts: SheetTexts, { t, locale }: SheetWords): { features: FeatureRow[]; feats: FeatureRow[] } {
  return {
    features: c.features.map((feature) => ({
      name:
        feature.source === "story"
          ? feature.name
          : feature.source === "race"
            ? speciesTraitName(c.race, feature.name, locale)
            : feature.source === "background"
              ? backgroundFeatureName(feature.name, locale)
              : classFeatureName(feature.classId ?? c.class, feature.name, locale),
      text: texts.features.get(feature.name) ?? "",
    })),
    // A feat and an unknown one of the same name read alike, so a feat says it is one.
    feats: c.feats.map((name) => ({ name: `${t("Feat")}: ${contentName("feats", name, locale)}`, text: texts.feats.get(name) ?? "" })),
  };
}

// ---- spells ----

export type SpellRow = { name: string; level: number; prepared: boolean | null; line: SpellLine };

function timeWords(time: SpellFacts["castingTime"], t: T): string {
  if (time === "action") return t("1 action");
  if (time === "bonus") return t("1 bonus action");
  if (time === "reaction") return t("1 reaction");
  return time >= 60 ? t("{n} hr", { n: time / 60 }) : t("{n} min", { n: time });
}

function rangeWords(range: SpellFacts["range"], t: T): string {
  if (range.kind === "feet") return t("{speed} ft", { speed: range.feet });
  const word = { self: t("Self"), touch: t("Touch"), sight: t("Sight"), unlimited: t("Unlimited"), special: t("Special"), unknown: "" }[range.kind];
  return range.kind === "self" && range.areaFeet ? `${word} (${t("{speed} ft", { speed: range.areaFeet })})` : word;
}

export function spellLineOf(name: string, texts: SheetTexts, t: T): SpellLine {
  const row = texts.spells.get(name);
  const facts = bundledSpellFacts(name);
  if (!facts) return row ?? { level: isCantripName(name) ? 0 : 1, time: "", range: "", components: "", duration: "", concentration: false, ritual: false };
  return {
    level: facts.level,
    time: timeWords(facts.castingTime, t),
    range: rangeWords(facts.range, t) || (row?.range ?? ""),
    components: [facts.verbal ? "V" : "", facts.somatic ? "S" : "", facts.material ? "M" : ""].filter(Boolean).join(", "),
    duration: row?.duration ?? "",
    concentration: facts.concentration,
    ritual: facts.ritual,
  };
}

type CasterLists = { cantrips?: string[]; known: string[]; prepared: string[]; spellbook?: string[]; pending?: string[] };

// Every spell the character holds once, by level and then by name, with
// whether it is prepared where the class prepares; null where it is simply
// known.
export function spellRows(c: PdfCharacter, texts: SheetTexts, { t, locale }: SheetWords): SpellRow[] {
  const casting = c.spellcasting;
  if (!casting) return [];
  const lists: CasterLists[] = [casting, ...((casting as { casters?: CasterLists[] }).casters ?? [])];
  const rituals = new Set(writtenRituals({ class: c.class, spellcasting: casting }).map(textKey));
  const held = new Map<string, SpellRow>();
  const add = (name: string, prepared: boolean | null) => {
    const key = textKey(name);
    const before = held.get(key);
    if (before) {
      if (prepared && before.prepared === false) before.prepared = true;
      return;
    }
    const line = spellLineOf(name, texts, t);
    held.set(key, { name: contentName("spells", name, locale), level: line.level, prepared, line });
  };
  for (const list of lists) {
    for (const name of list.cantrips ?? []) add(name, null);
    for (const name of list.prepared) add(name, true);
    for (const name of list.known) add(name, null);
    for (const name of list.pending ?? []) add(name, false);
    for (const name of list.spellbook ?? []) add(name, false);
  }
  for (const [key, row] of held) {
    // A ritual book's spells are cast as rituals only (src/lib/srd/ritual-book.ts).
    if (rituals.has(key) && row.prepared === false) row.line = { ...row.line, ritual: true };
  }
  return [...held.values()].sort((a, b) => a.level - b.level || compareNames(a.name, b.name));
}

export type SlotRow = { level: number; max: number; used: number };

export function slotRows(c: PdfCharacter): { slots: SlotRow[]; pact: SlotRow | null } {
  const stored = c.spellcasting?.slots ?? {};
  const table = slotTableFor(c);
  const slots = Array.from({ length: 9 }, (_, index) => {
    const level = index + 1;
    // The character's own tracked slots win; the computed table fills in for
    // levels the app has not materialized yet.
    const max = stored[String(level)]?.max ?? table[String(level)] ?? 0;
    return { level, max, used: Math.min(stored[String(level)]?.used ?? 0, max) };
  });
  const pact = c.spellcasting?.pact;
  return { slots, pact: pact ? { level: pact.level, max: pact.max, used: Math.min(pact.used ?? 0, pact.max) } : null };
}

export type CasterRow = { name: string; ability: string; dc: string; attack: string };

// A multiclass caster has a number of each for every class it casts from.
export function casterRows(c: PdfCharacter, derived: SheetDerived, { t, locale }: SheetWords): CasterRow[] {
  const casting = c.spellcasting;
  if (!casting) return [];
  const casters = casting.casters?.length ? casting.casters : [{ classId: classListFor(c)[0]?.id ?? c.class, ability: casting.ability }];
  // A worn item's bonus to the save DC and the attack is in the sheet's own
  // numbers, over what the ability alone would make.
  const mod = derived.abilityMods[casting.ability];
  const overDc = (derived.spellSaveDc ?? 0) - (8 + derived.proficiencyBonus + mod);
  const overAttack = (derived.spellAttack ?? 0) - (derived.proficiencyBonus + mod);
  return casters.map((caster) => {
    const base = derived.proficiencyBonus + derived.abilityMods[caster.ability];
    return { name: classDisplayNameFor(caster.classId, locale), ability: abilityName(t, caster.ability), dc: String(8 + base + overDc), attack: formatModifier(base + overAttack) };
  });
}

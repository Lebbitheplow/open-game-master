import { isAdjustKind, normalizeEntryRecipe, withoutAdjust } from "@/lib/workshop/adjust-recipe-logic";
import { readProvenance } from "@/lib/provenance/provenance-logic";
import type { SrdArmor } from "@/lib/srd/armor";
import { FEATURE_LIMITS, SUBCLASS_SPELLS_PER_LEVEL, levelOfKey, normalizeClassData } from "@/lib/homebrew/class-data";
import type { SrdWeapon } from "@/lib/srd/weapons";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import type { SpellMech } from "@/lib/srd/spell-mechanics";
import { clamp, num, text, type Raw } from "@/lib/homebrew/coerce";
import { normalizeRaceData } from "@/lib/homebrew/race-data";
import { normalizeBackgroundData } from "@/lib/homebrew/background-data";
import { normalizeHazardData } from "@/lib/homebrew/hazard-data";
import { GEAR_LIMITS, normalizeEffects, normalizeItemData, type HomebrewData, type Outcome } from "@/lib/homebrew/item-data";
import { describeEnhancement, normalizeEnhancementData, readEnhancement } from "@/lib/homebrew/enhancement-data";
import { normalizeLanguageData, readLanguage } from "@/lib/homebrew/language-data";
import { describeGrowth, type ItemGrowth } from "@/lib/homebrew/item-growth";
import { describeCraftCost, type CraftCost } from "@/lib/homebrew/craft-cost";
import { checkSpellMech } from "@/lib/homebrew/spell-mech-schema";
import { checkSubclassChoices } from "@/lib/homebrew/subclass-choice-check";
import { checkOptionPool, checkPoolGrants } from "@/lib/homebrew/option-pool-data";
import { engineFeatNamed } from "@/lib/srd/feat-effects";
import { checkWorkshopUse, type WorkshopUse } from "@/lib/srd/workshop-uses";
import { normalizeFeatureEffects } from "@/lib/homebrew/feature-effect-data";
import { withFeatureActions } from "@/lib/homebrew/feature-action-data";
import { describeSituational } from "@/lib/srd/situational-bonus";
import { textKey } from "@/lib/language/text-logic";
import { engineSpellNamed, spellFlagsOf } from "@/lib/srd/spell-facts";
import { HOMEBREW_NAME_MAX, type HomebrewKind } from "@/lib/schemas/homebrew";
import { defaultThirdCasterProfile, isThirdCasterProfile } from "@/lib/srd/third-caster";
import { WORN_PLACE_WORDS, isWornPlace } from "@/lib/srd/worn-places";

// What a homebrew entry means to the engine.
//
// homebrew_entries has always been a loose blob the pickers could search and
// nothing else could read. This module is the other half: the structured
// fields an item, a spell or a character option carries so the same engines
// that run SRD gear run it too, and the one place those fields are checked.
//
// A weapon here is an SrdWeapon, an armour an SrdArmor, a magic item's
// effects the same MagicItemEffect vocabulary magic-items.json uses. No
// second vocabulary on purpose: the armour engine, the attack profile and
// the rider aggregator all read the SRD shapes and never learn a new one.
//
// The snapshot (HomebrewGear) rides on the equipment line of a sheet, in the
// same way a monster's stat block is snapshotted into stat_json when a fight
// starts, and is refreshed from the entry whenever the sheet is read
// (src/lib/db/sheets.ts). So the pure engines take no user id, and an
// item edited in the workshop reaches every sheet that carries it.
//
// Pure by design: no DB and no I/O, so scripts/test-homebrew-gear.mjs drives
// it directly. Items live in item-data.ts and are re-exported here.

export * from "@/lib/homebrew/item-data";

// ---- spells ----

// The whole block (src/lib/homebrew/spell-mech-schema.ts), or null when
// there is none or it does not hold together. Stored rows were checked when
// they were written, so a read only ever drops a row nothing could run.
//
// `level` is the spell's own: a row written before the save kept the two in
// step still counts its upcast from the level its dice were first typed at,
// so a read rebases it the way a save now does (atSpellLevel).
export function normalizeSpellMech(raw: unknown, level?: number): SpellMech | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const checked = checkSpellMech(raw);
  if (!("mech" in checked)) {
    return null;
  }
  return typeof level === "number" ? atSpellLevel(checked.mech, level) : checked.mech;
}

// A homebrew spell's dice, aura and turn damage count their upcast from the
// spell's own level. The editor stamped the level the dice were first typed
// at, so a spell moved from 3rd to 5th afterwards still added a die for each
// slot above 3rd and rolled more at its own level than the DM wrote. Every
// published row keeps the two equal, so this changes no copy of one.
export function atSpellLevel(mech: SpellMech, level: number): SpellMech {
  const next: SpellMech = { ...mech };
  if (next.dice) {
    next.dice = { ...next.dice, baseLevel: level };
  }
  if (next.aura) {
    next.aura = { ...next.aura, baseLevel: level };
  }
  if (next.condition?.turnStart || next.condition?.turnEnd) {
    next.condition = {
      ...next.condition,
      ...(next.condition.turnStart ? { turnStart: { ...next.condition.turnStart, baseLevel: level } } : {}),
      ...(next.condition.turnEnd ? { turnEnd: { ...next.condition.turnEnd, baseLevel: level } } : {}),
    };
  }
  return next;
}

export function normalizeSpellData(raw: unknown): Outcome<HomebrewData> {
  const source = (raw ?? {}) as Raw;
  const level = clamp(source.level, 0, 9, 1);
  const data: HomebrewData = {
    desc: text(source.desc, GEAR_LIMITS.descMax),
    higher_level: text(source.higher_level, 2_000),
    level,
    school: text(source.school, 40).toLowerCase(),
    classes: Array.isArray(source.classes)
      ? [...new Set(source.classes.map((c) => String(c).trim().toLowerCase()).filter(Boolean))].slice(0, 20)
      : [],
    // A duration that reads "Concentration, up to 1 minute" asks for
    // concentration whether or not the box was ticked, as every published
    // row is read (spellFlagsOf); the box alone left such a spell free of it.
    ...spellFlagsOf(source),
    casting_time: text(source.casting_time, 60) || "1 action",
    range: text(source.range, 60) || "60 feet",
    components: text(source.components, 120) || "V, S",
    duration: text(source.duration, 60) || "Instantaneous",
  };
  if (!data.desc) {
    return { error: "A spell needs a description; the engine reads its damage and save out of it." };
  }
  // The material and what it costs (src/lib/srd/spell-facts.ts materialOf):
  // the line a caster has to carry, the price the cast guard asks for, and
  // whether the casting uses it up. Kept apart from the letters, which is
  // where the content pack keeps it too.
  const material = text(source.material, 300);
  if (material) {
    data.material = material;
  }
  const cost = num(source.materialCostGp);
  if (cost !== null && cost > 0) {
    data.materialCostGp = Math.min(1_000_000, Math.round(cost));
    if (source.materialConsumed === true) {
      data.materialConsumed = true;
    }
  }
  // The published spell a copy runs as: its area, summons, reaction or
  // transformation, which the engines key by the published name.
  const runsAs = engineSpellNamed(text(source.runsAs, 80));
  if (runsAs) {
    data.runsAs = runsAs;
  }
  const block = source.mech as Raw | undefined;
  if (block && typeof block === "object" && block.resolution) {
    const checked = checkSpellMech(block);
    if ("error" in checked) {
      return checked;
    }
    if (checked.mech.resolution === "save" && !checked.mech.save) {
      return { error: "A spell that calls for a save has to say which ability saves." };
    }
    data.mech = atSpellLevel(checked.mech, level);
  }
  return { data };
}

// ---- character options ----

// Spell names by the class level they arrive at, each level held to the
// number a subclass's level keeps: a subclass's always-prepared spells and
// its additions to the class's list alike.
function spellsByLevel(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [level, names] of Object.entries((raw ?? {}) as Raw)) {
    const at = levelOfKey(level);
    const list = Array.isArray(names) ? names.map((name) => text(name, HOMEBREW_NAME_MAX)).filter(Boolean) : [];
    if (at !== null && list.length) {
      out[String(at)] = [...new Set([...(out[String(at)] ?? []), ...list])].slice(0, SUBCLASS_SPELLS_PER_LEVEL);
    }
  }
  return out;
}

// A species' traits' standing effects, by the trait's name; one per trait,
// as its uses are (src/lib/homebrew/race-data.ts).
function traitEffectsOf(raw: unknown): Array<{ trait: string; effects: MagicItemEffect[] }> {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw
    .flatMap((entry) => {
      const trait = text((entry as Raw | null)?.trait, 80).trim();
      const effects = trait && !seen.has(textKey(trait)) ? normalizeFeatureEffects((entry as Raw).effects) : [];
      if (!effects.length) return [];
      seen.add(textKey(trait));
      return [{ trait, effects }];
    })
    .slice(0, 12);
}

// A class draft with each feature row's standing effects checked, or
// dropped when nothing in them can run.
function withRowEffects(raw: Raw): Raw {
  const levels = Object.fromEntries(
    Object.entries((raw.levels ?? {}) as Raw).map(([level, rows]) => [
      level,
      Array.isArray(rows)
        ? rows.map((row) => {
            const { effects, ...rest } = (row ?? {}) as Raw;
            const kept = normalizeFeatureEffects(effects);
            return kept.length ? { ...rest, effects: kept } : rest;
          })
        : rows,
    ]),
  );
  return { ...raw, levels };
}

function normalizeOptionData(raw: unknown, kind: HomebrewKind): HomebrewData {
  const source = (raw ?? {}) as Raw;
  const data: HomebrewData = { desc: text(source.desc, GEAR_LIMITS.descMax) };
  switch (kind) {
    case "feat": {
      data.prerequisite = text(source.prerequisite, 200);
      // The published feat it runs as, by the name the engines know it by.
      const runsAs = engineFeatNamed(text(source.runsAs, 80));
      if (runsAs) data.runsAs = runsAs;
      // Its limited uses, a card at the table (src/lib/srd/workshop-uses.ts).
      const uses = checkWorkshopUse(source.uses);
      if (uses) data.uses = uses;
      // Its standing effects (src/lib/srd/workshop-effects.ts).
      const effects = normalizeFeatureEffects(source.effects);
      if (effects.length) data.effects = effects;
      break;
    }
    case "background": {
      normalizeBackgroundData(source, data);
      // Its feature's standing effects, which belong to a named feature.
      const featureEffects = data.feature ? normalizeFeatureEffects(source.featureEffects) : [];
      if (featureEffects.length) data.featureEffects = featureEffects;
      break;
    }
    case "archetype": {
      data.classSlug = text(source.classSlug, 60).toLowerCase();
      const levels: Record<string, Array<{ n: string; d: string; uses?: WorkshopUse; effects?: MagicItemEffect[] }>> = {};
      const rawLevels = (source.levels ?? {}) as Raw;
      for (const [level, features] of Object.entries(rawLevels)) {
        // A level outside the game is dropped, not pulled to 20; "3" and
        // "3.0" are one level, read as a class's are.
        const at = levelOfKey(level);
        if (at === null || !Array.isArray(features)) {
          continue;
        }
        const rows = features
          .map((feature) => {
            const row = (feature ?? {}) as Raw;
            const uses = checkWorkshopUse(row.uses);
            const effects = normalizeFeatureEffects(row.effects);
            return { n: text(row.n, FEATURE_LIMITS.name), d: text(row.d, FEATURE_LIMITS.text), ...(uses ? { uses } : {}), ...(effects.length ? { effects } : {}) };
          })
          .filter((feature) => feature.n);
        if (rows.length) {
          levels[String(at)] = [...(levels[String(at)] ?? []), ...rows].slice(0, FEATURE_LIMITS.perLevel);
        }
      }
      data.levels = levels;
      // Always-prepared spells by class level (a domain's, an oath's), the
      // same shape the bundled tables give theirs.
      const spells = spellsByLevel(source.spells);
      if (Object.keys(spells).length) {
        data.spells = spells;
      }
      // Spells it adds to what the class may learn or prepare from a class
      // level on, never granted (a warlock patron's expanded list), the
      // shape the bundled tables give theirs (issue #833).
      const expanded = spellsByLevel(source.expanded);
      if (Object.keys(expanded).length) {
        data.expanded = expanded;
      }
      // Whether it casts as an Eldritch Knight or Arcane Trickster does:
      // either profile on, "none" off, nothing to follow its features
      // (src/lib/srd/subclass-tables.ts castingProfileOf). The first
      // spelling, "third-caster", is stored as the class's own.
      if (isThirdCasterProfile(source.castingProfile) || source.castingProfile === "none") {
        data.castingProfile = source.castingProfile;
      } else if (source.castingProfile === "third-caster") {
        data.castingProfile = defaultThirdCasterProfile(String(data.classSlug));
      }
      break;
    }
    default:
      break;
  }
  return data;
}

// Where a copy came from (src/app/workshop/homebrew/draft.ts copiedFromOf):
// kept through every save of every kind, so the editor can link the source's
// page and say what the copy changed. Null when there is none to keep.
export function normalizeCopiedFrom(raw: unknown): Raw | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const source = raw as Raw;
  const name = text(source.name, 120);
  const from = ["published", "bundled", "homebrew"].includes(String(source.source)) ? String(source.source) : "";
  if (!name || !from) {
    return null;
  }
  const out: Raw = { name, source: from };
  for (const key of ["document", "slug", "rulebook"] as const) {
    const value = text(source[key], 120);
    if (value) {
      out[key] = value;
    }
  }
  return out;
}

// Every kind through one door, so the route and the editor agree on what a
// stored entry looks like. Unknown keys are dropped: the blob used to be
// loose, and a shape nothing reads is a shape nothing can validate.
export function normalizeHomebrewData(
  kind: HomebrewKind,
  raw: unknown,
  name: string,
): Outcome<HomebrewData> {
  const normalizedKind = normalizeHomebrewKind(kind, raw, name);
  // Its features' actions (src/lib/homebrew/feature-action-data.ts), after
  // the kind's own rows, which keep only the keys they name.
  const outcome = "data" in normalizedKind ? (withFeatureActions(kind, raw, normalizedKind.data) as Outcome<HomebrewData>) : normalizedKind;
  const copiedFrom = normalizeCopiedFrom(((raw ?? {}) as Raw).copiedFrom);
  // Where it came from rides beside where it was copied from: no engine
  // reads it, and every save and import keeps it (src/lib/provenance).
  const provenance = readProvenance(((raw ?? {}) as Raw).provenance);
  if (!("data" in outcome)) {
    return outcome;
  }
  return { data: { ...outcome.data, ...(copiedFrom ? { copiedFrom } : {}), ...(provenance ? { provenance } : {}), ...adjustmentsOf(kind, (raw ?? {}) as Raw, name) } };
}

// An item's or a spell's adjustments, and the entry as it was before them
// (src/lib/workshop/adjust-entry-logic.ts): kept through a save beside the
// entry itself, the older one held to the same rules. The engines read
// neither. An entry that does not hold together has no adjustments.
function adjustmentsOf(kind: HomebrewKind, raw: Raw, name: string): { adjust?: Raw; adjustBase?: Raw } {
  if (!isAdjustKind(kind) || !raw.adjustBase || typeof raw.adjustBase !== "object") {
    return {};
  }
  const adjust = normalizeEntryRecipe(kind, raw.adjust);
  const base = normalizeHomebrewKind(kind, withoutAdjust(raw.adjustBase as Raw), name);
  return "data" in base && Object.keys(adjust).length ? { adjust: adjust as Raw, adjustBase: base.data } : {};
}

function normalizeHomebrewKind(
  kind: HomebrewKind,
  raw: unknown,
  name: string,
): Outcome<HomebrewData> {
  switch (kind) {
    case "item":
      return normalizeItemData(raw, name);
    case "spell":
      return normalizeSpellData(raw);
    case "hazard": {
      const source = (raw ?? {}) as Raw;
      const data = { desc: text(source.desc, GEAR_LIMITS.descMax) };
      return normalizeHazardData(source, data);
    }
    case "race": {
      // A species may be refused: its player's choice is held to its limits
      // by name (src/lib/content/species-variants.ts).
      const source = (raw ?? {}) as Raw;
      const normalized = normalizeRaceData(source, { desc: text(source.desc, GEAR_LIMITS.descMax) });
      const traitEffects = traitEffectsOf(source.traitEffects);
      return "data" in normalized && traitEffects.length ? { data: { ...normalized.data, traitEffects } } : normalized;
    }
    case "class": {
      // A class (src/lib/homebrew/class-data.ts): the numbers every class
      // has. Its features' standing effects are checked here first, where
      // the item normalizer is to hand, and normalizeClassData keeps them.
      const normalized = normalizeClassData(withRowEffects((raw ?? {}) as Raw));
      if ("error" in normalized) return normalized;
      // The option pools it teaches (src/lib/srd/workshop-pools.ts).
      const pools = checkPoolGrants(((raw ?? {}) as Raw).pools);
      if ("error" in pools) return pools;
      return { data: { ...(normalized.data as unknown as HomebrewData), ...(pools.pools.length ? { pools: pools.pools } : {}) } };
    }
    case "option_pool": {
      // A pool of options a class or subclass teaches (src/lib/homebrew/option-pool-data.ts).
      const checked = checkOptionPool(raw);
      return "error" in checked ? checked : { data: checked.data as unknown as HomebrewData };
    }
    case "enhancement": {
      // A rune or an enchantment laid on an owned item, or on the body
      // (src/lib/homebrew/enhancement-data.ts).
      const checked = normalizeEnhancementData(raw, normalizeEffects);
      return "error" in checked ? checked : { data: checked.data as HomebrewData };
    }
    case "language": {
      // A language of the author's own (src/lib/homebrew/language-data.ts).
      const checked = normalizeLanguageData(raw, name);
      return "error" in checked ? checked : { data: checked.data as HomebrewData };
    }
    case "archetype": {
      // A subclass may be refused: what its player chooses (a bloodline,
      // an element) is held to its limits by name (issue #833,
      // src/lib/homebrew/subclass-choice-check.ts).
      const data = normalizeOptionData(raw, kind);
      const checked = checkSubclassChoices(((raw ?? {}) as Raw).choices);
      if ("error" in checked) {
        return checked;
      }
      // And the option pools it teaches, as a class does.
      const pools = checkPoolGrants(((raw ?? {}) as Raw).pools);
      if ("error" in pools) {
        return pools;
      }
      return { data: { ...data, ...(checked.choices.length ? { choices: checked.choices } : {}), ...(pools.pools.length ? { pools: pools.pools } : {}) } };
    }
    case "monster": {
      // The bestiary owns monsters (src/lib/bestiary/monster-draft.ts).
      const source = (raw ?? {}) as Raw;
      return { data: { ...source, desc: text(source.desc, GEAR_LIMITS.descMax) } };
    }
    default:
      return { data: normalizeOptionData(raw, kind) };
  }
}

// One line for a row in a list: "martial melee, 1d8 slashing, versatile".
export function describeHomebrew(kind: HomebrewKind, data: Raw): string {
  if (kind === "option_pool") {
    const options = Array.isArray(data.options) ? data.options.length : 0;
    // The noun as its author wrote it: "12 options of Trick to learn".
    return `${options} option${options === 1 ? "" : "s"} of ${text(data.noun, 40) || "the pool"} to learn`;
  }
  if (kind === "enhancement") {
    return describeEnhancement(readEnhancement(data), describeEffect).slice(0, 200);
  }
  if (kind === "language") {
    return readLanguage(data).speakers;
  }
  if (kind === "hazard") {
    const block = (data[String(data.hazardKind)] ?? {}) as { summary?: string };
    return [String(data.hazardKind ?? "hazard"), block.summary ?? ""].filter(Boolean).join(": ").slice(0, 200);
  }
  if (kind === "item") {
    const weapon = data.weapon as SrdWeapon | undefined;
    const armor = data.armor as SrdArmor | undefined;
    const effects = (data.effects as MagicItemEffect[] | undefined) ?? [];
    const parts: string[] = [];
    if (weapon) {
      parts.push(`${weapon.category} ${weapon.kind}`, weapon.damage, ...(weapon.properties ?? []));
    }
    if (armor) {
      parts.push(
        armor.category === "shield" ? `shield +${armor.baseAc}` : `${armor.category} armour, AC ${armor.baseAc}`,
      );
    }
    const weaponRiders = (data.weaponRiders ?? {}) as { bonus?: number; extra?: Array<{ dice: string; type: string }> };
    if (weaponRiders.bonus) {
      parts.push(`+${weaponRiders.bonus} to hit and damage`);
    }
    for (const extra of weaponRiders.extra ?? []) {
      parts.push(`+${extra.dice} ${extra.type === "weapon" ? "damage" : extra.type}`);
    }
    const armorBonus = (data.armorRiders as { bonus?: number } | undefined)?.bonus;
    if (armorBonus) {
      parts.push(`+${armorBonus} AC`);
    }
    for (const effect of effects) {
      parts.push(describeEffect(effect));
    }
    const charges = data.charges as { max?: number | string } | undefined;
    if (charges?.max) {
      parts.push(`${charges.max} charges`);
    }
    const spells = Array.isArray(data.spells) ? (data.spells as Array<{ spell: string }>) : [];
    if (spells.length) {
      parts.push(`casts ${spells.map((entry) => entry.spell).join(", ")}`);
    }
    if (!weapon && !armor && isWornPlace(data.wornOn)) {
      parts.push(`worn on the ${WORN_PLACE_WORDS[data.wornOn]}`);
    }
    if (data.growth) {
      parts.push(describeGrowth(data.growth as ItemGrowth));
    }
    if (data.recipe) {
      parts.push(`made by downtime: ${describeCraftCost(data.recipe as CraftCost)}`);
    }
    if (data.requiresAttunement) {
      parts.push("attunement");
    }
    if (data.cursed) {
      parts.push("cursed");
    }
    if (typeof data.rarity === "string" && data.rarity) {
      parts.push(String(data.rarity));
    }
    return parts.join(", ") || String(data.itemKind ?? "gear");
  }
  if (kind === "spell") {
    const level = Number(data.level ?? 0);
    const mech = data.mech as SpellMech | undefined;
    return [
      level === 0 ? "cantrip" : `level ${level}`,
      String(data.school ?? ""),
      mech ? mech.resolution : "",
      data.concentration ? "concentration" : "",
    ]
      .filter(Boolean)
      .join(", ");
  }
  if (kind === "archetype") {
    const levels = Object.keys((data.levels as Raw | undefined) ?? {});
    return [String(data.classSlug ?? ""), levels.length ? `${levels.length} feature levels` : ""]
      .filter(Boolean)
      .join(", ");
  }
  if (kind === "race") {
    return [String(data.size ?? ""), `speed ${(data.speed as Raw | undefined)?.walk ?? 30}`].join(", ");
  }
  if (kind === "class") {
    const casting = String(data.casterType ?? "none");
    const levels = Object.keys((data.levels as Raw | undefined) ?? {});
    return [
      `d${String(data.hitDie ?? 8)}`,
      casting === "none" ? "" : `${casting === "pact" ? "pact magic" : `${casting} caster`}, ${data.spellListFrom === "custom" ? "its own" : String(data.spellListFrom ?? "")} list`,
      levels.length ? `${levels.length} feature levels` : "",
    ]
      .filter(Boolean)
      .join(", ");
  }
  if (kind === "background") {
    return String(data.skill_proficiencies ?? "");
  }
  if (kind === "feat") {
    return data.prerequisite ? `needs ${String(data.prerequisite)}` : "";
  }
  return "";
}

export function describeEffect(effect: MagicItemEffect): string {
  switch (effect.kind) {
    case "ac_bonus":
      return `AC ${effect.amount >= 0 ? "+" : ""}${effect.amount}`;
    case "ac_unarmored":
      return `AC ${effect.amount >= 0 ? "+" : ""}${effect.amount} unarmoured`;
    case "ac_base":
      return `AC ${effect.base} + DEX while unarmoured`;
    case "save_bonus":
      return `saves ${effect.amount >= 0 ? "+" : ""}${effect.amount}`;
    case "set_ability":
      return `${effect.ability.toUpperCase()} becomes ${effect.score}`;
    case "resistance":
      return `resists ${effect.types.join(", ")}`;
    case "increase_ability":
      return `${effect.ability.toUpperCase()} +${effect.amount}, at most ${effect.max}`;
    case "spell_attack_bonus":
      return effect.amount === "named" ? "spell attacks + the bonus in its name" : `spell attacks ${effect.amount >= 0 ? "+" : ""}${effect.amount}`;
    case "spell_dc_bonus":
      return `spell save DC ${effect.amount >= 0 ? "+" : ""}${effect.amount}`;
    case "spell_save_advantage":
      return "advantage on saves against spells";
    case "immunity":
      return `immune to ${effect.types.join(", ")}`;
    case "condition_immunity":
      return `cannot be ${effect.conditions.join(" or ")}`;
    case "speed":
      return `${effect.mode} speed ${effect.feet === "walk" ? "equal to walking" : `${effect.feet} ft`}`;
    case "situational":
      return describeSituational(effect);
    case "weapon_rider":
      return `with ${effect.weapons.join(" or ")}${effect.proficient ? ", proficient" : ""}${effect.unarmed ? `, 1${effect.unarmed.die} ${effect.unarmed.damageType}` : ""}${effect.attack ? `, +${effect.attack} to hit${effect.ranged ? " at range" : ""}` : ""}${effect.damage ? `, +${effect.damage} damage${effect.ranged ? " at range" : ""}` : ""}`;
  }
}

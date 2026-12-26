import { clamp, text, type Raw } from "@/lib/homebrew/coerce";
import { ALL_SKILLS, raceMechanics, raceSizeOf } from "@/lib/content/mechanics";
import { checkSpeciesVariants } from "@/lib/content/species-variants";
import { checkSpeciesSpells } from "@/lib/content/species-spells";
import { speciesHoldsTrait } from "@/lib/srd/race-id";
import { checkWorkshopUse } from "@/lib/srd/workshop-uses";
import { readSpeciesSpeeds } from "@/lib/homebrew/species-speeds";
import { LANGUAGE_NAME_MAX } from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";
import { hasSpeciesPictures, readSpeciesPictures, SPECIES_APPEARANCE_MAX } from "@/lib/homebrew/species-pictures-logic";

// A workshop species in the fields the builder and the creation check read
// a race by (src/lib/content/mechanics.ts raceMechanics): its scores, speed,
// size, languages and traits, and the structured grants the SRD's races
// carry, its skills, tools, weapon and armor training, a cantrip from a
// class list, and the picks it leaves the player, and its size and the
// dwarf's heavy-armor clause, which the engines read off it at the table. A homebrew species kept
// only the first five, so a workshop copy of the High Elf lost the Elf's
// own traits, its Perception, its longbows and its wizard cantrip, and a
// copy of the Hill Dwarf walked at 30 feet.

const ABILITY_WORDS = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"] as const;
const SHORT: Record<string, (typeof ABILITY_WORDS)[number]> = {
  str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma",
};
const SHORT_IDS = ["str", "dex", "con", "int", "wis", "cha"] as const;
const CLASS_LISTS = ["bard", "cleric", "druid", "sorcerer", "warlock", "wizard"];
// The skills a species grants outright and the length of its traits text: a
// save over either is refused by name (src/lib/homebrew/limits.ts).
export const RACE_LIMITS = { skills: 6, traits: 6_000 } as const;

function words(value: unknown, count: number, max = 40): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = [...new Set(value.map((entry) => text(entry, max)).filter(Boolean))].slice(0, count);
  return list.length ? list : undefined;
}

// The ability increases, as the pack writes them: [{ attributes, value }].
// A map ({ con: 2, wis: 1 }) is taken too, as the expanded pack writes it.
function asiRows(raw: unknown): Array<{ attributes: string[]; value: number }> {
  const out: Array<{ attributes: string[]; value: number }> = [];
  if (Array.isArray(raw)) {
    for (const entry of raw.slice(0, 6)) {
      const row = (entry ?? {}) as Raw;
      const attributes = Array.isArray(row.attributes) ? row.attributes.map((a) => String(a).trim()).filter(Boolean).slice(0, 6) : [];
      const value = clamp(row.value, -2, 3, 1);
      if (attributes.length && value !== 0) {
        out.push({ attributes, value });
      }
    }
  } else if (raw && typeof raw === "object") {
    for (const [key, value] of Object.entries(raw as Raw)) {
      const name = SHORT[key.toLowerCase()] ?? ABILITY_WORDS.find((word) => word.toLowerCase() === key.toLowerCase());
      const amount = clamp(value, -2, 3, 0);
      if (name && amount) {
        out.push({ attributes: [name], value: amount });
      }
    }
  }
  return out;
}

// The species' own choice of packages (src/lib/content/species-variants.ts)
// is refused by name when it breaks a limit, never trimmed to fit, and so is
// a choice beside the Draconic Ancestry trait, which already asks the player
// for a published dragon: two picks would each write a breath and a
// resistance.
export function normalizeRaceData(source: Raw, data: Raw & { desc: string }): { data: Raw & { desc: string } } | { error: string } {
  data.traits = text(source.traits, RACE_LIMITS.traits);
  data.size = raceSizeOf(source.size) ?? "Medium";
  if (source.heavyArmorSpeed === true) data.heavyArmorSpeed = true;
  // Walking, and flying, swimming and climbing each its walking speed or
  // feet (src/lib/homebrew/species-speeds.ts).
  data.speed = { walk: clamp((source.speed as Raw | undefined)?.walk ?? source.speed, 5, 120, 30), ...readSpeciesSpeeds(source.speed) };
  // A list is the structured form (["Common", "Elvish"]); text is parsed.
  const languageList = words(source.languages, 12, LANGUAGE_NAME_MAX);
  data.languages = languageList ?? text(source.languages, 300);
  const bonus = clamp(source.bonusLanguages, 0, 4, 0);
  if (bonus) data.bonusLanguages = bonus;
  const languageChoice = (source.languageChoice ?? null) as Raw | null;
  const languageFrom = words(languageChoice?.from, 12, LANGUAGE_NAME_MAX);
  if (languageChoice && languageFrom) data.languageChoice = { count: clamp(languageChoice.count, 1, 3, 1), from: languageFrom };
  data.vision = text(source.vision, 120);
  data.asi = asiRows(source.asi);
  const asiChoice = (source.asiChoice ?? null) as Raw | null;
  if (asiChoice && clamp(asiChoice.count, 0, 3, 0)) {
    const from = Array.isArray(asiChoice.from) ? asiChoice.from.filter((a) => SHORT_IDS.includes(a as (typeof SHORT_IDS)[number])) : [];
    const count = clamp(asiChoice.count, 1, 3, 1);
    // Each pick's own amount, in order (a fairy's +2 then +1, race-asi.ts
    // asiPickAmount); kept only when it names one for every pick.
    const amounts = Array.isArray(asiChoice.amounts) ? asiChoice.amounts.map((value) => clamp(value, 1, 2, 1)) : [];
    data.asiChoice = { count, amount: clamp(asiChoice.amount, 1, 2, 1), ...(amounts.length === count ? { amounts } : {}), ...(from.length ? { from } : {}) };
  }
  const skills = words(source.skills, RACE_LIMITS.skills, 30)?.map((skill) => skill.toLowerCase().replace(/\s+/g, "_"));
  if (skills) data.skills = skills;
  const skillChoice = (source.skillChoice ?? null) as Raw | null;
  const skillCount = clamp(skillChoice?.count, 0, 4, 0);
  const skillFrom = words(skillChoice?.from, 18, 30)?.filter((skill) => (ALL_SKILLS as readonly string[]).includes(skill));
  if (skillCount) data.skillChoice = { count: skillCount, ...(skillFrom?.length ? { from: skillFrom } : {}) };
  const tools = words(source.tools, 6);
  if (tools) data.tools = tools;
  const toolChoice = (source.toolChoice ?? null) as Raw | null;
  // Every tool, for a pick the rules leave open (a warforged's Specialized
  // Design): forty or so names.
  const toolFrom = words(toolChoice?.from, 48);
  if (toolChoice && toolFrom) data.toolChoice = { count: clamp(toolChoice.count, 1, 3, 1), from: toolFrom };
  const armor = words(source.armor, 6);
  if (armor) data.armor = armor;
  const weapons = words(source.weapons, 12);
  if (weapons) data.weapons = weapons;
  const weaponChoice = (source.weaponChoice ?? null) as Raw | null;
  const weaponFrom = words(weaponChoice?.from, 48);
  if (weaponChoice && weaponFrom) data.weaponChoice = { count: clamp(weaponChoice.count, 1, 3, 1), from: weaponFrom };
  const cantrip = (source.cantripChoice ?? null) as Raw | null;
  if (cantrip && CLASS_LISTS.includes(String(cantrip.list))) {
    data.cantripChoice = { list: String(cantrip.list), count: clamp(cantrip.count, 1, 3, 1) };
  }
  // The spells every one of its people casts (issue #833), held to the
  // same rules as an option's.
  const spells = checkSpeciesSpells(source.spells, "The species");
  if ("error" in spells) {
    return spells;
  }
  if (spells.group) data.spells = spells.group;
  // A copied human chassis's Adaptable Acumen: picks of skills or tools, and
  // expertise in one skill.
  const training = clamp((source.trainingChoice as Raw | undefined)?.count, 0, 4, 0);
  if (training) data.trainingChoice = { count: training };
  const expertise = clamp(source.expertiseChoice, 0, 2, 0);
  if (expertise) data.expertiseChoice = expertise;
  // Its traits' limited uses, each a card at the table
  // (src/lib/srd/workshop-uses.ts), by the trait's name; one per trait.
  if (Array.isArray(source.traitUses)) {
    const seen = new Set<string>();
    const traitUses = source.traitUses.flatMap((entry) => {
      const trait = text((entry as Raw | null)?.trait, 80).trim();
      const use = trait && !seen.has(textKey(trait)) ? checkWorkshopUse(entry) : null;
      if (!use) return [];
      seen.add(textKey(trait));
      return [{ trait, ...use }];
    }).slice(0, 12);
    if (traitUses.length) data.traitUses = traitUses;
  }
  // A copied shade's Living Origin (src/lib/content/race-options.ts).
  if (source.livingOrigin === true) data.livingOrigin = true;
  // The published race a copy was started from ("hill-dwarf", "hill_dwarf"):
  // its parent, so a feat's race prerequisite reads the copy as that race
  // (src/lib/srd/race-id.ts speciesLineage). A slug, never prose.
  const parentRace = text(source.parentRace, 80).trim();
  if (/^[a-z0-9][a-z0-9_-]*$/i.test(parentRace)) data.parentRace = parentRace;
  // Its own faces (issue 1375), each a picture the server stored, and the
  // words its faces are painted from.
  const pictures = readSpeciesPictures(source.pictures);
  if (hasSpeciesPictures(pictures)) data.pictures = pictures;
  const appearance = text(source.appearance, SPECIES_APPEARANCE_MAX).trim();
  if (appearance) data.appearance = appearance;
  const variants = checkSpeciesVariants(source.variants);
  if ("error" in variants) {
    return variants;
  }
  if (variants.group) {
    if (speciesHoldsTrait({ traitNames: raceMechanics({ traits: data.traits }).traitNames }, "draconic ancestry")) {
      return {
        error: "This species already asks for a published dragon through its Draconic Ancestry trait. Rename that trait (Draconic Heritage, say) or remove the player's choice.",
      };
    }
    data.variants = variants.group;
  }
  return { data };
}

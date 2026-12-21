import type { EnemyAttack } from "../bestiary/statblock.ts";
import { ABILITIES, attackDamage, modOf, type ExportCreature } from "./creature-logic.ts";
import type { Clearance, Written } from "./export-entry-logic.ts";
import {
  activities,
  activity,
  damagePart,
  descriptionHtml,
  DAMAGE_TYPES,
  flagsOf,
  foundryId,
  NO_USES,
  saveActivity,
  saveIn,
  sourceOf,
  usesInName,
  type Activation,
} from "./foundry-common-logic.ts";

// A creature as a Foundry VTT dnd5e "npc" Actor: its numbers in the actor's
// own fields, and each attack, trait, reaction and legendary action as an
// embedded item, the way the system's own monsters are built. Every number is
// the block's: an attack rolls its own to-hit and damage, a save or a skill
// that the system would work out differently carries the difference as a
// bonus. Pure.

type Json = Record<string, unknown>;

const SIZES: Record<string, string> = { tiny: "tiny", small: "sm", medium: "med", large: "lg", huge: "huge", gargantuan: "grg" };
const SKILLS: Record<string, [string, string]> = {
  acrobatics: ["acr", "dex"], animal_handling: ["ani", "wis"], arcana: ["arc", "int"], athletics: ["ath", "str"], deception: ["dec", "cha"], history: ["his", "int"], insight: ["ins", "wis"], intimidation: ["itm", "cha"], investigation: ["inv", "int"], medicine: ["med", "wis"], nature: ["nat", "int"], perception: ["prc", "wis"], performance: ["prf", "cha"], persuasion: ["per", "cha"], religion: ["rel", "int"], sleight_of_hand: ["slt", "dex"], stealth: ["ste", "dex"], survival: ["sur", "wis"],
};
const LANGUAGES: Record<string, string> = { common: "common", dwarvish: "dwarvish", elvish: "elvish", giant: "giant", gnomish: "gnomish", goblin: "goblin", halfling: "halfling", orc: "orc", abyssal: "abyssal", celestial: "celestial", draconic: "draconic", "deep speech": "deep", infernal: "infernal", primordial: "primordial", sylvan: "sylvan", undercommon: "undercommon", druidic: "druidic", "thieves' cant": "cant" };
const CONDITIONS = new Set(["blinded", "charmed", "deafened", "diseased", "exhaustion", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"]);

// The proficiency bonus a creature of this rating has (SRD 5.1).
export function proficiencyFor(cr: number): number {
  return Math.max(2, Math.floor((Math.max(cr, 1) - 1) / 4) + 2);
}

// "fire, poison; bludgeoning, piercing, and slashing from nonmagical attacks"
export function traitOf(text: string, known: (word: string) => boolean): { value: string[]; bypasses: string[]; custom: string } {
  const value = new Set<string>();
  const bypasses = new Set<string>();
  const custom: string[] = [];
  for (const group of text.split(";").map((part) => part.trim()).filter(Boolean)) {
    const words = group.toLowerCase();
    const qualified = /nonmagical|non-magical/.test(words);
    const named = words.replace(/from nonmagical.*$|that (?:aren't|are not).*$/, "").split(/,\s*(?:and\s+)?|\s+and\s+/).map((part) => part.trim()).filter(Boolean);
    if (named.every(known)) {
      named.forEach((word) => value.add(word));
      if (qualified) bypasses.add("mgc");
      if (/silvered/.test(words)) bypasses.add("sil");
      if (/adamantine/.test(words)) bypasses.add("ada");
    } else custom.push(group);
  }
  return { value: [...value], bypasses: [...bypasses], custom: custom.join("; ") };
}

function attackItem(creature: ExportCreature, attack: EnemyAttack, text: string, clearance: Clearance & { ok: true }, lost: string[]): Json {
  const seed = `${creature.name}|attack|${attack.name}`;
  const parts = attackDamage(attack).map((part) => damagePart(part.dice, part.type));
  const activation: Activation = { type: attack.bonusAction ? "bonus" : "action", value: 1 };
  const own: string[] = [];
  if (attack.onHit) own.push(`What a hit does besides damage (${attack.name}) is in its text only.`);
  lost.push(...own);
  return {
    _id: foundryId(seed),
    name: attack.name,
    type: "weapon",
    img: "icons/svg/sword.svg",
    system: {
      description: { value: descriptionHtml(text, { ...clearance, notice: "", ai: false }, own), chat: "" },
      type: { value: "natural", baseItem: "" },
      equipped: true,
      proficient: 1,
      properties: attack.magical ? ["mgc"] : [],
      range: { value: attack.range?.normal ?? null, long: attack.range?.long ?? null, reach: attack.mode === "ranged" ? null : (attack.reach ?? 5), units: "ft" },
      uses: NO_USES,
      activities: activities([
        activity(seed, "attack", activation, {
          attack: { ability: "", bonus: String(attack.toHit), critical: { threshold: null }, flat: true, type: { value: attack.mode === "ranged" ? "ranged" : "melee", classification: attack.spellAttack ? "spell" : "weapon" } },
          damage: { critical: { bonus: "" }, includeBase: false, parts },
        }),
      ]),
    },
    flags: {},
  };
}

// A trait, an action that is not an attack, a reaction or a legendary
// action: a "monster feature" item. One whose words carry a save rolls it.
function featureItem(creature: ExportCreature, entry: { name: string; text: string }, activation: Activation | null, kind: string): Json {
  const uses = usesInName(entry.name);
  const name = uses?.name ?? (entry.name || kind);
  const seed = `${creature.name}|${kind}|${name}`;
  const save = saveIn(entry.text);
  const act = activation ?? { type: "", value: null };
  const list = save ? [saveActivity(seed, act, { ...save })] : activation ? [activity(seed, "utility", act, { roll: { formula: "", name: "", prompt: false, visible: false } })] : [];
  return {
    _id: foundryId(seed),
    name,
    type: "feat",
    img: "icons/svg/aura.svg",
    system: {
      description: { value: `<p>${entry.text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`, chat: "" },
      type: { value: "monster", subtype: "" },
      uses: uses?.uses ?? NO_USES,
      activities: activities(list),
    },
    flags: {},
  };
}

export function foundryActor(creature: ExportCreature, clearance: Clearance & { ok: true }, book: string): Written<Json> {
  const lost: string[] = [];
  const prof = proficiencyFor(creature.cr);
  const abilities: Json = {};
  for (const ability of ABILITIES) {
    const save = creature.saves[ability];
    const expected = modOf(creature.abilities[ability]) + prof;
    abilities[ability] = {
      value: creature.abilities[ability],
      proficient: save === undefined ? 0 : 1,
      bonuses: { check: "", save: save !== undefined && save !== expected ? String(save - expected) : "" },
    };
  }
  const skills: Json = {};
  for (const [skill, mod] of Object.entries(creature.skills)) {
    const known = SKILLS[skill.toLowerCase().replace(/\s+/g, "_")];
    if (!known) {
      lost.push(`The skill "${skill}" has no place on the sheet.`);
      continue;
    }
    const [id, ability] = known;
    const base = modOf(creature.abilities[ability as keyof ExportCreature["abilities"]]);
    const expertise = mod >= base + 2 * prof;
    const expected = base + (expertise ? 2 : 1) * prof;
    skills[id] = { value: expertise ? 2 : 1, ability, bonuses: { check: mod !== expected ? String(mod - expected) : "", passive: "" } };
  }
  const damage = (word: string) => DAMAGE_TYPES.has(word);
  const dv = traitOf(creature.vulnerable, damage);
  const dr = traitOf(creature.resist, damage);
  const di = traitOf(creature.immune, damage);
  const ci = traitOf(creature.conditionImmune, (word) => CONDITIONS.has(word));
  const languageWords = creature.languages.split(/,\s*/).map((word) => word.trim()).filter((word) => word && word !== "—" && word.toLowerCase() !== "none");
  const languages = { value: languageWords.map((word) => LANGUAGES[word.toLowerCase()]).filter(Boolean), custom: languageWords.filter((word) => !LANGUAGES[word.toLowerCase()]).join("; ") };

  // The book's words for each attack, matched by name.
  const words = new Map(creature.actions.concat(creature.bonus).map((entry) => [entry.name.toLowerCase(), entry.text]));
  const attackNames = new Set(creature.attacks.map((attack) => attack.name.toLowerCase()));
  const items: Json[] = [
    ...creature.traits.map((entry) => featureItem(creature, entry, null, "trait")),
    ...creature.attacks.map((attack) => attackItem(creature, attack, words.get(attack.name.toLowerCase()) ?? "", clearance, lost)),
    ...creature.actions.filter((entry) => !attackNames.has(entry.name.toLowerCase())).map((entry) => featureItem(creature, entry, { type: "action", value: 1 }, "action")),
    ...creature.bonus.filter((entry) => !attackNames.has(entry.name.toLowerCase())).map((entry) => featureItem(creature, entry, { type: "bonus", value: 1 }, "bonus")),
    ...creature.reactions.map((entry) => featureItem(creature, entry, { type: "reaction", value: 1 }, "reaction")),
    ...creature.legendary.map((entry) => featureItem(creature, entry, { type: "legendary", value: Number(/Costs (\d) Actions/i.exec(entry.name)?.[1] ?? 1) }, "legendary")),
    ...creature.lair.map((entry) => featureItem(creature, entry, { type: "lair", value: null }, "lair")),
  ];
  const legendaryCount = Number(/can take (\d+) legendary actions/i.exec(creature.legendaryIntro)?.[1] ?? (creature.legendary.length ? 3 : 0));
  const value: Json = {
    name: creature.name,
    type: "npc",
    img: "icons/svg/mystery-man.svg",
    system: {
      abilities,
      attributes: {
        ac: { flat: creature.ac, calc: "flat" },
        hp: { value: creature.hp, max: creature.hp, temp: 0, tempmax: 0, formula: creature.hitDice.replace(/\s+/g, "") },
        movement: { walk: creature.speed.walk, fly: creature.speed.fly ?? 0, swim: creature.speed.swim ?? 0, climb: creature.speed.climb ?? 0, burrow: creature.speed.burrow ?? 0, units: "ft", hover: Boolean(creature.speed.hover) },
        senses: { darkvision: creature.senses.darkvision ?? 0, blindsight: creature.senses.blindsight ?? 0, tremorsense: creature.senses.tremorsense ?? 0, truesight: creature.senses.truesight ?? 0, units: "ft", special: "" },
      },
      details: {
        alignment: creature.alignment,
        cr: creature.cr,
        type: { value: creature.type, subtype: creature.subtype, swarm: "", custom: "" },
        biography: { value: descriptionHtml(creature.lore, clearance, lost), public: "" },
      },
      source: sourceOf(clearance, book),
      traits: {
        size: SIZES[creature.size.toLowerCase()] ?? "med",
        di: { value: di.value, bypasses: di.bypasses, custom: di.custom },
        dr: { value: dr.value, bypasses: dr.bypasses, custom: dr.custom },
        dv: { value: dv.value, bypasses: dv.bypasses, custom: dv.custom },
        ci: { value: ci.value, custom: ci.custom },
        languages,
      },
      skills,
      resources: { legact: { value: legendaryCount, max: legendaryCount }, legres: { value: 0, max: 0 }, lair: { value: creature.lair.length > 0, initiative: creature.lair.length ? 20 : null } },
    },
    items,
    effects: [],
    // Written last of all: the items above add what they could not carry.
    flags: flagsOf(clearance, lost),
  };
  return { value, lost };
}

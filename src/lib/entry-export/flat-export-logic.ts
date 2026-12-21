import { creatureOf, modOf, type ExportCreature } from "./creature-logic.ts";
import { AI_LINE, type Clearance, type ExportEntry, type Written } from "./export-entry-logic.ts";
import { spellWords } from "./entry-text-logic.ts";

// The two flat creature formats: Improved Initiative's stat block JSON (its
// common/StatBlock.ts: Name, Type, HP and AC with notes, the six scores,
// saves and skills as name and modifier, traits and actions as name and
// content) and Fantasy Statblocks' YAML in its 5e layout (`stats` as the six
// scores in order, `saves` and `skillsaves` as one-key maps, traits and
// actions as name and desc). Both take one creature to a document, so a
// creature is one file. Improved Initiative also keeps spells. Pure.

type Json = Record<string, unknown>;

const ABILITY_NAMES = ["Str", "Dex", "Con", "Int", "Wis", "Cha"] as const;
const LONG_ABILITY: Record<string, string> = { str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma" };

const list = (text: string) => text.split(/;\s*/).flatMap((group) => (/\b(from|that|while)\b/i.test(group) ? [group.trim()] : group.split(/,\s*/))).map((part) => part.trim()).filter(Boolean);
const skillName = (skill: string) => skill.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function typeLine(creature: ExportCreature): string {
  const kind = `${creature.size} ${creature.type}${creature.subtype ? ` (${creature.subtype})` : ""}`;
  return creature.alignment ? `${kind}, ${creature.alignment}` : kind;
}

function credit(clearance: Clearance & { ok: true }): string[] {
  return [clearance.notice, clearance.ai ? AI_LINE : ""].filter(Boolean);
}

const content = (entries: Array<{ name: string; text: string }>) => entries.map((entry) => ({ Name: entry.name || "Trait", Content: entry.text }));

export function improvedInitiativeCreature(creature: ExportCreature, source: string, clearance: Clearance & { ok: true }): Written<Json> {
  const lost: string[] = [];
  if (creature.lair.length) lost.push("Lair actions are written as custom fields.");
  const description = [creature.lore, ...credit(clearance)].filter(Boolean).join("\n\n");
  return {
    value: {
      Id: `ogm-${creature.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
      Name: creature.name,
      Path: "",
      Version: "3.0.0",
      Source: source,
      Type: typeLine(creature),
      HP: { Value: creature.hp, Notes: creature.hitDice ? `(${creature.hitDice})` : "" },
      AC: { Value: creature.ac, Notes: "" },
      InitiativeModifier: modOf(creature.abilities.dex),
      Speed: creature.speedText.split(/,\s*/),
      Abilities: Object.fromEntries(ABILITY_NAMES.map((name) => [name, creature.abilities[name.toLowerCase() as keyof ExportCreature["abilities"]]])),
      DamageVulnerabilities: list(creature.vulnerable),
      DamageResistances: list(creature.resist),
      DamageImmunities: list(creature.immune),
      ConditionImmunities: list(creature.conditionImmune),
      Saves: Object.entries(creature.saves).map(([ability, mod]) => ({ Name: ability.charAt(0).toUpperCase() + ability.slice(1), Modifier: mod })),
      Skills: Object.entries(creature.skills).map(([skill, mod]) => ({ Name: skillName(skill), Modifier: mod })),
      Senses: [...Object.entries(creature.senses).map(([sense, feet]) => `${sense} ${feet} ft.`), `passive Perception ${creature.passive}`],
      Languages: creature.languages && creature.languages !== "—" && creature.languages.toLowerCase() !== "none" ? creature.languages.split(/,\s*/) : [],
      Challenge: creature.crText,
      Traits: content(creature.traits),
      Actions: content(creature.actions),
      BonusActions: content(creature.bonus),
      Reactions: content(creature.reactions),
      LegendaryActions: content(creature.legendary),
      ...(creature.lair.length ? { CustomFields: content(creature.lair.map((entry) => ({ name: `Lair: ${entry.name}`, text: entry.text }))) } : {}),
      Description: description,
      Player: "",
      ImageURL: "",
    },
    lost,
  };
}

export function improvedInitiativeSpell(entry: ExportEntry, source: string, clearance: Clearance & { ok: true }): Written<Json> {
  const words = spellWords(entry.data);
  return {
    value: {
      Id: `ogm-spell-${entry.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
      Name: entry.name,
      Path: "",
      Version: "3.0.0",
      Source: source,
      CastingTime: words.castingTime,
      Range: words.range,
      Components: words.components,
      Duration: words.duration,
      Classes: words.classes.map((klass) => klass.charAt(0).toUpperCase() + klass.slice(1)),
      Description: [words.desc, words.higher ? `At Higher Levels. ${words.higher}` : "", ...credit(clearance)].filter(Boolean).join("\n\n"),
      Level: words.level,
      School: words.school.charAt(0).toUpperCase() + words.school.slice(1),
      Ritual: words.ritual,
    },
    lost: [],
  };
}

const named = (entries: Array<{ name: string; text: string }>) => entries.map((entry) => ({ name: entry.name || "Trait", desc: entry.text }));

export function fantasyStatblock(creature: ExportCreature, source: string, clearance: Clearance & { ok: true }): Written<Json> {
  const lost: string[] = [];
  const traits = named(creature.traits);
  return {
    value: {
      name: creature.name,
      source,
      size: creature.size,
      type: creature.type,
      ...(creature.subtype ? { subtype: creature.subtype } : {}),
      alignment: creature.alignment,
      ac: creature.ac,
      hp: creature.hp,
      ...(creature.hitDice ? { hit_dice: creature.hitDice } : {}),
      speed: creature.speedText,
      stats: ABILITY_NAMES.map((name) => creature.abilities[name.toLowerCase() as keyof ExportCreature["abilities"]]),
      ...(Object.keys(creature.saves).length ? { saves: Object.entries(creature.saves).map(([ability, mod]) => ({ [LONG_ABILITY[ability]]: mod })) } : {}),
      ...(Object.keys(creature.skills).length ? { skillsaves: Object.entries(creature.skills).map(([skill, mod]) => ({ [skill.replace(/_/g, " ").toLowerCase()]: mod })) } : {}),
      ...(creature.vulnerable ? { damage_vulnerabilities: creature.vulnerable } : {}),
      ...(creature.resist ? { damage_resistances: creature.resist } : {}),
      ...(creature.immune ? { damage_immunities: creature.immune } : {}),
      ...(creature.conditionImmune ? { condition_immunities: creature.conditionImmune } : {}),
      senses: [...Object.entries(creature.senses).map(([sense, feet]) => `${sense} ${feet} ft.`), `passive Perception ${creature.passive}`].join(", "),
      languages: creature.languages || "—",
      cr: creature.crText,
      ...(traits.length ? { traits } : {}),
      ...(creature.actions.length ? { actions: named(creature.actions) } : {}),
      ...(creature.bonus.length ? { bonus_actions: named(creature.bonus) } : {}),
      ...(creature.reactions.length ? { reactions: named(creature.reactions) } : {}),
      ...(creature.legendary.length ? { legendary_actions: named(creature.legendary) } : {}),
      ...(creature.legendaryIntro ? { legendary_description: creature.legendaryIntro } : {}),
      ...(creature.lair.length ? { lair_actions: named(creature.lair) } : {}),
      ...(clearance.notice ? { license: clearance.notice } : {}),
      ...(clearance.ai ? { ai_content: true } : {}),
    },
    lost,
  };
}

// The creature an entry is, for the creature formats.
export function exportCreatureOf(entry: ExportEntry): ExportCreature | null {
  return entry.monster ? creatureOf(entry.name, entry.monster.stats, typeof entry.data.desc === "string" ? entry.data.desc : "") : null;
}


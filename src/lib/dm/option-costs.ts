// What one option of a pool costs, for the pools whose options cost different
// things and so carry no ResourceDef.action (issue 233): Channel Divinity's
// options, the Psi Warrior's and Soulknife's Psionic Energy, and the Battle
// Master's Superiority Dice. use_resource charges the option's cost through
// prepareResourceCharge (src/lib/dm/resource-turn.ts); before this every
// option the engine does not resolve itself cost nothing.
//
// Channel Divinity, by each option's own words (PHB, XGtE, TCoE, SCAG, DMG):
// "As an action" for most; Vow of Enmity, Champion Challenge, Turn the Tide,
// Emissary of Peace, Peerless Athlete and Inspiring Smite are bonus actions;
// War God's Blessing and Rebuke the Violent are reactions; Guided Strike,
// Destructive Wrath and Touch of Death ride a roll the cleric or paladin is
// already making; Artisan's Blessing is an hour-long ritual.
//
// It reads no database itself, so the browser and the server share it: a
// workshop option's words come from the readers the server registers and
// the classes and subclasses the browser was sent.
import type { ResourceAction } from "@/lib/srd/class-resources";
import { workshopFeatureText } from "@/lib/srd/workshop-uses";
import { browserSubclassExtras } from "@/lib/srd/subclass-tables";
import { workshopClassDef } from "@/lib/classes/workshop-registry";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { isNamed } from "@/lib/srd/feature-names";

type Cost = ResourceAction | "ritual" | "use_reaction" | "on_swing";

const CHANNEL_DIVINITY: Array<[string, Cost]> = [
  ["turn undead", "action"],
  ["destroy undead", "action"],
  ["knowledge of the ages", "action"],
  ["read thoughts", "action"],
  ["preserve life", "action"],
  ["radiance of the dawn", "action"],
  ["charm animals and plants", "action"],
  ["destructive wrath", "none"],
  ["invoke duplicity", "action"],
  ["cloak of shadows", "action"],
  ["guided strike", "none"],
  ["war god's blessing", "reaction"],
  ["touch of death", "none"],
  ["artisan's blessing", "ritual"],
  ["path to the grave", "action"],
  ["order's demand", "action"],
  ["balm of peace", "action"],
  ["twilight sanctuary", "action"],
  ["arcane abjuration", "action"],
  ["sacred weapon", "action"],
  ["turn the unholy", "action"],
  ["nature's wrath", "action"],
  ["turn the faithless", "action"],
  ["abjure enemy", "action"],
  ["vow of enmity", "bonus"],
  ["conquering presence", "action"],
  ["emissary of peace", "bonus"],
  ["rebuke the violent", "use_reaction"],
  ["peerless athlete", "bonus"],
  ["inspiring smite", "bonus"],
  ["watcher's will", "action"],
  ["abjure the extraplanar", "action"],
  ["champion challenge", "bonus"],
  ["turn the tide", "bonus"],
  ["control undead", "action"],
  ["dreadful aspect", "action"],
];

// TCoE: Telekinetic Movement and Psychic Whispers are actions, Psychic
// Teleportation and Psi-Powered Leap bonus actions, Protective Field a
// reaction; Psionic Strike, Telekinetic Thrust, Psi-Bolstered Knack and
// Homing Strikes ride a hit or a check already made.
const PSIONIC_ENERGY: Array<[string, Cost]> = [
  ["telekinetic movement", "action"],
  ["psychic whispers", "action"],
  ["psychic teleportation", "bonus"],
  ["psi-powered leap", "bonus"],
  ["protective field", "reaction"],
  ["psionic strike", "none"],
  ["telekinetic thrust", "none"],
  ["psi-bolstered knack", "none"],
  ["homing strikes", "none"],
];

// The maneuvers spent through use_resource (src/lib/dm/maneuver-rules.ts):
// Rally is the bonus action; a reaction goes through use_reaction and a
// swing's maneuver through pc_attack; the rest ride a check or a move.
const SUPERIORITY: Array<[string, Cost]> = [
  ["rally", "bonus"],
  ["parry", "use_reaction"],
  ["riposte", "use_reaction"],
  ["brace", "use_reaction"],
  ["feinting attack", "on_swing"],
  ["quick toss", "on_swing"],
  ["grappling strike", "on_swing"],
  ["maneuvering attack", "on_swing"],
  ["disarming attack", "on_swing"],
  ["distracting strike", "on_swing"],
  ["goading attack", "on_swing"],
  ["lunging attack", "on_swing"],
  ["menacing attack", "on_swing"],
  ["precision attack", "on_swing"],
  ["pushing attack", "on_swing"],
  ["sweeping attack", "on_swing"],
  ["trip attack", "on_swing"],
  ["ambush", "none"],
  ["bait and switch", "none"],
  ["commanding presence", "none"],
  ["evasive footwork", "none"],
  ["tactical assessment", "none"],
];

const TABLES: Record<string, Array<[string, Cost]>> = {
  channel_divinity: CHANNEL_DIVINITY,
  sub_psionic_energy: PSIONIC_ENERGY,
  sub_superiority_dice: SUPERIORITY,
};

// The option a call names by its whole name (the variant, or the resource
// name "Channel Divinity: Vow of Enmity"), and what it costs.
export function optionCost(
  defId: string | undefined,
  named: readonly string[],
  inFight: boolean,
): { option: string; cost: ResourceAction } | { refused: ToolError } | null {
  const table = defId ? TABLES[defId] : undefined;
  const found = table?.find(([option]) => named.some((name) => isNamed(name, option)));
  if (!found) {
    // A Superiority Die buys a maneuver: a variant that names none of them
    // would spend the die for nothing (WAVE2 D4 of the 2026-11-09 gap sweep;
    // the bare spend is refused by the counter's passive row).
    const variant = named[0]?.trim();
    if (defId === "sub_superiority_dice" && variant) {
      return { refused: { error: `"${variant}" is no maneuver a Superiority Die is spent on here: a maneuver that rides an attack is named in pc_attack's maneuver, Parry, Riposte and Brace are use_reaction, and Rally, Commander's Strike, Ambush, Bait and Switch, Commanding Presence, Evasive Footwork and Tactical Assessment are this call's variant. Nothing was spent.`, retry: true } };
    }
    return null;
  }
  const [option, cost] = found;
  const shown = option.replace(/\b\w/g, (letter) => letter.toUpperCase());
  switch (cost) {
    case "ritual":
      return inFight
        ? { refused: { error: `${shown} is an hour-long ritual, not something done in a fight. Nothing was spent.`, refused: "rules" } }
        : { option, cost: "none" };
    case "use_reaction":
      return { refused: { error: `${shown} is a reaction: use_reaction with feature "${shown}" when its trigger comes. Nothing was spent.`, retry: true } };
    case "on_swing":
      return { refused: { error: `${shown} rides the weapon attack: name it in pc_attack's maneuver. Nothing was spent.`, retry: true } };
    default:
      return { option, cost };
  }
}

export type HeldOption = { name: string; cost: ResourceAction | "ritual" };

// The cost an option's words state first: "As an action, ... then as a
// bonus action on later turns" costs an action, "you can use your reaction"
// a reaction. A counter's row (class-resources.ts statedAction) asks whether
// a bonus action is named anywhere and never reads a reaction, which costed
// the first a bonus action and the second an action.
const STATED = /\b(?:(bonus[ -]action)|(reaction)|(?:as an|an|use (?:an|your)|takes? (?:an|the|your)|with (?:an|your)|your) action)\b/i;
function firstStatedCost(words: string): ResourceAction | undefined {
  const said = STATED.exec(words.replace(/\battack action\b/gi, ""));
  return !said ? undefined : said[1] ? "bonus" : said[2] ? "reaction" : "action";
}

// `words`: the option's own text, for one the table does not list (a
// workshop subclass's "Channel Divinity: Storm Call"), whose cost its words
// state ("As a bonus action, ..."): every option the table did not list cost
// an action, whatever it said.
const costOf = (table: Array<[string, Cost]>, name: string, words?: string | null): ResourceAction | "ritual" => {
  const cost = table.find(([option]) => isNamed(name, option))?.[1] ?? (words ? firstStatedCost(words) : undefined) ?? "action";
  return cost === "use_reaction" ? "reaction" : cost === "on_swing" ? "none" : cost;
};

type OptionSheet = { features: Array<{ name: string }>; class?: string; classes?: Array<{ id: string }>; campaignId?: string };

// A workshop class's or subclass's feature's words: the server's from the
// table's entries, the browser's from the workshop classes the sheet holds
// and the workshop subclasses the campaign sent it (src/lib/classes/
// workshop-registry.ts, src/lib/srd/subclass-tables.ts).
function workshopWords(sheet: OptionSheet, feature: string): string | null {
  const served = workshopFeatureText(sheet.campaignId, feature);
  if (served) return served;
  const wanted = textKey(feature);
  for (const classId of [sheet.class ?? "", ...(sheet.classes ?? []).map((entry) => entry.id)]) {
    const said = Object.entries(workshopClassDef(classId)?.text ?? {}).find(([name]) => textKey(name) === wanted)?.[1];
    if (said) return said;
  }
  for (const subclasses of Object.values(browserSubclassExtras())) {
    for (const subclass of subclasses) {
      if (subclass.source !== "homebrew") continue;
      const row = Object.values(subclass.levels).flat().find((entry) => textKey(entry.n) === wanted);
      if (row?.d) return row.d;
    }
  }
  return null;
}

// The Channel Divinity options the sheet holds: its "Channel Divinity: ..."
// features, with a cleric's Turn Undead.
export function channelOptions(sheet: OptionSheet): HeldOption[] {
  const named = sheet.features
    .map((feature) => /^channel divinity:\s*(.+)$/i.exec(feature.name.trim())?.[1]?.trim())
    .filter((name): name is string => Boolean(name));
  const cleric = textKey(sheet.class ?? "") === "cleric" || (sheet.classes ?? []).some((entry) => textKey(entry.id) === "cleric");
  const all = cleric && !named.some((name) => isNamed(name, "Turn Undead")) ? ["Turn Undead", ...named] : named;
  return [...new Set(all)].map((name) => ({ name, cost: costOf(CHANNEL_DIVINITY, name, workshopWords(sheet, `Channel Divinity: ${name}`)) }));
}

// An option with a counter of its own (Telekinetic Movement: "free once per
// short rest or by spending a die") is dealt as that counter's card, which
// takes the free use first and then a die; a second card of it from the pool
// would be the same play twice.
const OWN_COUNTER = ["telekinetic movement"];

// The Psionic Energy uses the sheet's features name.
export function psionicOptions(sheet: OptionSheet): HeldOption[] {
  const out: HeldOption[] = [];
  for (const feature of sheet.features) {
    const found = PSIONIC_ENERGY.find(([option]) => isNamed(feature.name, option) && !OWN_COUNTER.includes(option));
    if (found && !out.some((entry) => textKey(entry.name) === textKey(found[0]))) {
      out.push({ name: feature.name.trim(), cost: costOf(PSIONIC_ENERGY, found[0]) });
    }
  }
  return out;
}

const WORDS: Record<HeldOption["cost"], string> = {
  action: "action",
  bonus: "bonus action",
  reaction: "reaction",
  none: "no action",
  ritual: "an hour's ritual",
};

// The Channel Divinity options the sheet holds with their costs, for a call
// that names none in a fight.
export function channelOptionsHeld(sheet: OptionSheet): string[] {
  return channelOptions(sheet).map((option) => `${option.name} (${WORDS[option.cost]})`);
}

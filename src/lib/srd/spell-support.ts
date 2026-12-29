// How much of a spell the server settles (docs/dnd-rules-audit-2026-10-09-extent.md,
// F27 and F29). Most spells are resolved by an engine. The ones below are
// not, or only in part, and the parts left to the table are named here so
// the player reads them before picking the spell (the spell book's tiles)
// and the DM reads them when it is cast (the cast's result).
//
//   - "partial": the server spends the slot and keeps what its row covers
//     (the concentration, the duration, a save it rolls); the named parts
//     are the DM's.
//   - "narrated": the server spends the slot and keeps the concentration;
//     the effect is the table's to describe and rule.
//
// Pure data, safe for the client. Keys are lowercased SRD names.

import { textKey } from "@/lib/language/text-logic";
import { spellNamesOf } from "@/lib/srd/spell-facts";

export type SpellSupport = { kind: "partial" | "narrated"; manual: string };

const PARTIAL = (manual: string): SpellSupport => ({ kind: "partial", manual });
const NARRATED = (manual: string): SpellSupport => ({ kind: "narrated", manual });

const ROWS: Record<string, SpellSupport> = {
  "alter self": PARTIAL("The natural weapons (1d6, magic, +1 to attack and damage) and Aquatic Adaptation's swim speed and water breathing are the GM's to apply."),
  "astral projection": NARRATED("The astral forms, the silver cord and the return to the bodies are the GM's."),
  awaken: NARRATED("The awakened creature's INT 10, its language and its 30 days charmed are the GM's."),
  clone: NARRATED("The vessel, its 120 days to mature and the soul's move into it are the GM's."),
  "contact other plane": PARTIAL("The server rolls the DC 15 INT save and the 6d6 psychic; the five answers and how long the insanity lasts are the GM's."),
  "control weather": NARRATED("The weather's stages, how they change over time and what they do are the GM's."),
  "detect thoughts": PARTIAL("The server keeps the concentration and rolls the WIS save of whoever is probed deeper; the INT check to end the probe is the GM's."),
  "dimension door": PARTIAL("Arriving in an occupied space (4d6 force each, and the spell fails) is the GM's; tokens are moved by hand."),
  dream: PARTIAL("The server rolls the WIS save and, for a monstrous messenger, the 3d6 psychic; the lost rest is the GM's."),
  forbiddance: PARTIAL("The server turns aside a teleport, a circle, Plane Shift or Gate into the place for its day; the 5d10 radiant or necrotic to the chosen creature types entering or starting a turn there, and portals, are the GM's."),
  geas: PARTIAL("The server rolls the WIS save and keeps the charm for its days; the 5d10 psychic for acting against the command, once a day, is the GM's to deal."),
  "glyph of warding": PARTIAL("The trigger and a stored spell are the GM's; the server rolls the explosive runes' DEX save and 5d8 for whoever is named when they go off."),
  hallow: PARTIAL("The server rolls the CHA save of whoever is named; the extra effect (courage, darkness, energy vulnerability and the rest) is the GM's."),
  light: PARTIAL("The server rolls the DEX save of a creature holding or wearing the object, once it is named."),
  "magic circle": PARTIAL("The server rolls the CHA save of whoever crosses, once named; the barrier and the disadvantage on attacks are the GM's."),
  "magic jar": PARTIAL("The server rolls the CHA save of whoever the caster tries to possess; the host's statistics and the soul's return are the GM's."),
  "meld into stone": PARTIAL("Damage to the stone (6d6 bludgeoning when partly destroyed, 50 force and expulsion when destroyed) is the GM's."),
  "planar binding": PARTIAL("The server rolls the CHA save; the bound creature's service is the GM's."),
  "project image": NARRATED("The illusion's movement, the Investigation check to see through it and sensing through it are the GM's."),
  scrying: PARTIAL("The server rolls the WIS save; its modifiers for knowledge and connection, and the sensor, are the GM's."),
  seeming: PARTIAL("The server rolls the CHA save of an unwilling creature; the Investigation check to see through it is the GM's."),
  simulacrum: NARRATED("The copy (half the hit points, no slots regained, 100 gp per hit point to repair), its obedience and the one-at-a-time limit are the GM's; it joins as a companion by hand."),
  "speak with plants": NARRATED("The plants' answers, the terrain they move and their cooperation are the GM's."),
  telekinesis: PARTIAL("The server rolls the caster's check against the creature's Strength; moving the creature or an object is the GM's."),
  teleport: PARTIAL("The server rolls the familiarity table when move_party names the destination, deals a mishap's 3d10 force and lands the party; an associated object's six months, a false destination and how far off target lands are the GM's."),
  "time stop": NARRATED("The 1d4 + 1 turns in a row, and the spell ending when an action affects another creature, are the GM's."),
  wish: PARTIAL("Duplicating a spell of 8th level or lower casts that spell; any other effect, and the stress (1d10 necrotic a level of each spell cast until a long rest, STR 3 for 2d4 days, a 33 percent chance of never casting Wish again), are the GM's."),
  "zone of truth": PARTIAL("The server rolls the CHA save of each person of the story there and tells the caster who failed; a creature that comes in later saves once it is named."),
};

const ROWS_BY_KEY = new Map(Object.entries(ROWS).map(([name, row]) => [textKey(name), row]));

export function spellSupportFor(name: string): SpellSupport | null {
  for (const candidate of spellNamesOf(name)) {
    const row = ROWS_BY_KEY.get(textKey(candidate));
    if (row) {
      return row;
    }
  }
  return null;
}

// The word on a spell tile.
export function spellSupportWord(support: SpellSupport): string {
  return support.kind === "partial" ? "partly by hand" : "narrated";
}

// The line a cast's result carries, so the success text says what the
// server did and what it did not.
export function spellSupportLine(name: string): string | null {
  const support = spellSupportFor(name);
  if (!support) {
    return null;
  }
  return support.kind === "partial"
    ? `${name} is settled in part by the server. Left to the GM: ${support.manual}`
    : `${name}'s effect is the table's to narrate and rule; the server spent the cost and keeps any concentration. ${support.manual}`;
}

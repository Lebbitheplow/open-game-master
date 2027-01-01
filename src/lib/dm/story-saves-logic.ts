// What a spell asks of someone the server keeps no sheet for: the save, what a
// failure and a success mean, and what its caster is told (SRD 5.1). A spell
// with a row in the mechanics tables (Charm Person, Suggestion) needs none here
// unless its text tells the caster or the target something; the rest are the
// spells that were left whole to the GM: "cast on Brother Reed" spent the slot
// and nobody rolled (arc run 2026-12-28, #9).
//
// Pure. Read by story-saves.ts, which rolls.
import { textKey } from "@/lib/language/text-logic";
import type { SaveAbility } from "@/lib/bestiary/statblock";

export type StorySave = {
  // None where the mechanics row has it.
  save?: SaveAbility;
  // The caster's ability check with their spellcasting ability against the
  // creature's Strength check, in place of a save (Telekinesis).
  contest?: true;
  // "cast": the casting itself forces it. "later": the casting lands and asks
  // nothing; naming a creature while the spell stands does (a probe with Detect
  // Thoughts, a step over a glyph).
  when: "cast" | "later";
  // Used again and again while it stands, each time for no slot (Telekinesis).
  again?: true;
  // The spell lies on a place and takes each creature in it: with nobody named
  // the server rolls for the people it knows are here.
  everyone?: true;
  failed?: string;
  made?: string;
  // Told to the caster, or known to the target, whatever the roll.
  learns?: string;
  // True of somebody who failed, and of nobody who saved: a man who shook a
  // Charm Person off was said to know he had been charmed (epic run
  // 2027-01-01, B22).
  learnsOnFailure?: true;
  // A success ends the spell.
  ends?: true;
  // Rolled as somebody fails or saves for half.
  damage?: { dice: string; type: string; half?: true };
};

const ROWS: Record<string, StorySave> = {
  "zone of truth": {
    save: "cha",
    when: "cast",
    everyone: true,
    failed: "cannot speak a deliberate lie while in the zone",
    made: "can lie in the zone",
    learns: "The caster KNOWS which of them failed and which saved: tell them. Each knows the spell is there and may stay silent or answer evasively.",
  },
  "detect thoughts": {
    save: "wis",
    when: "later",
    failed: "is read deeper: its reasoning, its feelings, and what looms large in its mind",
    made: "keeps its mind shut, and the spell ends",
    learns: "Either way it knows its mind is being probed.",
    ends: true,
  },
  scrying: {
    save: "wis",
    when: "cast",
    failed: "is seen and heard through the sensor for the duration",
    made: "is not seen, and this caster cannot scry on it again for 24 hours",
    learns: "The caster knows only whether the sensor appears.",
  },
  dream: {
    save: "wis",
    when: "cast",
    failed: "from a monstrous messenger, takes the damage and gains nothing from the rest; an ordinary message simply arrives",
    made: "sleeps on and gets the message with no harm",
    damage: { dice: "3d6", type: "psychic" },
  },
  telekinesis: {
    contest: true,
    when: "cast",
    again: true,
    failed: "is moved up to 30 feet, and held where it is put until the end of the caster's next turn",
    made: "is not moved",
  },
  "planar binding": {
    save: "cha",
    when: "cast",
    failed: "is bound to serve the caster for the duration, to the letter of its orders",
    made: "is not bound",
  },
  "magic jar": {
    save: "cha",
    when: "later",
    failed: "is possessed: the caster's soul has the body",
    made: "resists, and cannot be possessed by this caster again for 24 hours",
  },
  "magic circle": {
    save: "cha",
    when: "later",
    failed: "cannot pass the circle by teleporting or crossing planes",
    made: "passes the circle by its magic travel",
  },
  hallow: {
    save: "cha",
    when: "later",
    failed: "is touched by the effect bound to the place",
    made: "is untouched until it leaves and enters again",
  },
  "glyph of warding": {
    save: "dex",
    when: "later",
    failed: "is caught by the explosive runes",
    made: "is caught by the edge of the runes",
    damage: { dice: "5d8", type: "acid, cold, fire, lightning or thunder, as the caster chose", half: true },
  },
  light: { save: "dex", when: "cast", failed: "has the light on what it holds or wears", made: "keeps its things out of the light" },
  seeming: { save: "cha", when: "cast", failed: "wears the look the caster gives it", made: "keeps its own look" },
  compulsion: { save: "wis", when: "cast", failed: "must go the way the caster points on each of its turns, and saves again after it", made: "is not compelled" },
  symbol: { save: "con", when: "later", failed: "suffers the symbol the caster chose", made: "resists the symbol" },
  "charm person": { when: "cast", learnsOnFailure: true, learns: "When the spell ends it knows the caster charmed it." },
  suggestion: { when: "cast", failed: "follows the course suggested as best it can", made: "does not follow it" },
  "mass suggestion": { when: "cast", failed: "follows the course suggested as best it can", made: "does not follow it" },
  "modify memory": { when: "cast", failed: "is charmed and its memory of up to 10 minutes can be reshaped", made: "keeps its memory" },
  geas: { when: "cast", failed: "is charmed and commanded, and takes 5d10 psychic the first time each day it acts against the command", made: "is not commanded" },
};

const BY_KEY = new Map(Object.entries(ROWS).map(([name, row]) => [textKey(name), row]));

export const STORY_SAVE_SPELLS = Object.keys(ROWS);

export function storySaveRow(spell: string): StorySave | null {
  return BY_KEY.get(textKey(spell)) ?? null;
}

// Whom a call names: one person, or several set apart by commas.
export function namesListed(text: string): string[] {
  return [...new Set(text.split(",").map((name) => name.trim()).filter(Boolean))];
}

export type StoryRoll = { name: string; saved: boolean; total: number | null; dc: number; as?: string; damage?: number };

// The line the narration goes by.
export function storyRollLine(roll: StoryRoll, ability: string, row: Pick<StorySave, "failed" | "made" | "damage" | "contest">, condition: string | null): string {
  const numbers = roll.total === null ? "no roll" : row.contest ? `${roll.total} against ${roll.dc}` : `${ability.toUpperCase()} ${roll.total} against DC ${roll.dc}`;
  const outcome = roll.saved ? (row.made ?? "is unaffected") : (row.failed ?? (condition ? `is ${condition}` : "is affected"));
  const hurt = roll.damage ? ` (${roll.damage} ${row.damage?.type ?? ""} damage)`.replace(" )", ")") : "";
  return `${roll.name} ${roll.saved ? "SAVED" : "FAILED"} (${numbers}${roll.as ? `, rolled as a ${roll.as}` : ""}): ${roll.name} ${outcome}${hurt}.`;
}

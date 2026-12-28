// An improvised action's rules that need no database (improvise.ts holds the
// rest). Pure, so scripts/test-enforce-turn-actions.mjs reads it directly.
//
// Whether the scene holds what the action uses (SRD 5.1, Actions in Combat:
// the GM tells the player whether the action is possible). The model called
// take_action improvise on a player's word before it weighed the scene, and
// dropped a tent on a goblin standing on a bare riverbank; so the words that
// name what the action uses are held to the narration of the place. Compared
// by stem in the table's language (src/lib/language/language.ts), so "rope"
// finds "ropes" at every table.
//
// The guard asks one thing: is the thing the character uses or acts on
// something the scene has shown, or something they carry. It used to want
// every word of the model's paraphrase in the narration, the character's own
// verbs and tools among them, and refused a campaign's climax three times
// for "slammed", "onto", "slams" and "skids" (a relic set on an altar mark
// the narration had named many times), and a thief's work at a bound foe for
// "thieves'", "tools", "worked" and "pinned".

import { stems } from "../language/language.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

// What the words of a quote come to, read against the scene.
export type SceneReading = {
  // Whether the scene holds the thing, or the character carries it.
  holds: boolean;
  // The quote's words the closest narrated line holds, as written.
  shown: string[];
  // The quote's words that name something on the character's own sheet.
  held: string[];
  // The words that are neither, nor the name of anyone present: the
  // character's verbs and manner, or a thing that is not there.
  unshown: string[];
  // The narrated line that holds the most of the quote, or null when none
  // holds a word of it.
  closest: string | null;
};

// A quote this long is a sentence, not a thing's name.
const SENTENCE_WORDS = 4;
const LINE_CHARS = 200;

// The narration cut at its sentences, each a line a refusal can quote.
function narratedLines(narration: readonly string[]): string[] {
  return narration.flatMap((text) => text.match(/[^.!?\n]+[.!?]*/g) ?? []).map((line) => line.trim()).filter(Boolean);
}

// The reading of `quoted`, the words the model gave for what an improvised
// action uses.
//   - `present`: the names of the character, the party and everyone in the
//     fight. They are there, so they are never asked for; and they are not the
//     thing used, so "the chandelier above the goblin" is not shown by the
//     goblin.
//   - `carried`: what the character's sheet holds (gear, weapons, tools,
//     spells). A word that names one of them is a thing they hold.
//   - Every other word is looked for in the narration, a line at a time. One
//     word found names a thing ("the heavy shelf" for the narration's "a
//     shelf of jars"); a sentence (SENTENCE_WORDS words or more) needs two in
//     the same narrated line, or one beside something carried, so a verb the
//     narration happens to use somewhere ("falls", "cuts") does not stand in
//     for a tent nobody narrated. Words found nowhere are the character's own
//     verbs and manner, and are not asked for.
// A quote of stop words and names only names nothing, and holds nothing.
export function readScene(
  quoted: string,
  input: { narration: readonly string[]; carried: readonly string[]; present: readonly string[]; language: TableLanguage },
): SceneReading {
  const { language } = input;
  const there = new Set(input.present.flatMap((name) => stems(name, language)));
  const own = new Set(input.carried.flatMap((name) => stems(name, language)));
  const asked = quoted
    .split(/\s+/)
    .map((word) => ({ word: word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}'’]+$/gu, ""), stems: stems(word, language) }))
    .filter((entry) => entry.stems.length > 0 && !entry.stems.every((stem) => there.has(stem)));
  if (asked.length === 0) {
    return { holds: false, shown: [], held: [], unshown: [quoted.trim()], closest: null };
  }
  const held = asked.filter((entry) => entry.stems.every((stem) => own.has(stem)));
  const sought = asked.filter((entry) => !held.includes(entry));
  let best: { line: string; found: typeof sought } | null = null;
  for (const line of narratedLines(input.narration)) {
    const said = new Set(stems(line, language));
    const found = sought.filter((entry) => entry.stems.every((stem) => said.has(stem)));
    // The latest line wins a tie: it is how the scene stands now.
    if (found.length > 0 && found.length >= (best?.found.length ?? 0)) {
      best = { line, found };
    }
  }
  const shown = best?.found ?? [];
  const need = asked.length >= SENTENCE_WORDS ? 2 : 1;
  return {
    holds: shown.length + (held.length > 0 ? 1 : 0) >= need,
    shown: shown.map((entry) => entry.word),
    held: held.map((entry) => entry.word),
    unshown: sought.filter((entry) => !shown.includes(entry)).map((entry) => entry.word),
    closest: best ? (best.line.length > LINE_CHARS ? `${best.line.slice(0, LINE_CHARS).trimEnd()}...` : best.line) : null,
  };
}

// What a refused improvised action is told: what was looked for and not
// found, the closest line the narration does have, that nothing was spent,
// and the calls that carry a deed which uses nothing of the scene. The words
// "never shows" and "not there" are what a model that stood other words of
// the scene in for a refused tent was told (the tent test holds them).
export function sceneRefusal(reading: SceneReading): string {
  const missing = reading.unshown.map((word) => `"${word}"`).join(", ");
  const near = reading.closest
    ? ` The closest line it has: "${reading.closest}"${reading.shown.length ? ` (it holds ${reading.shown.map((word) => `"${word}"`).join(", ")})` : ""}.`
    : "";
  return `The narration of this place never shows ${missing}.${near} Nothing was spent, and the character's action is still theirs. A thing the narration never shows is not there: tell the player what the scene holds instead, and never stand other words of the scene in for it. If the thing is there under another word, send scene with the narration's own word for it alone. A deed that uses nothing of the scene is no improvised action: an unarmed blow is pc_attack, a shove or a grapple is take_action's own, a plain check request_roll.`;
}

// What an improvised action may do to the creature it wins against, and how
// long it lasts. Knocked down: prone, until the creature stands. Tangled:
// restrained as the SRD's Net holds, until it is freed (an action and a DC 10
// Strength check), laid as pc_attack's net lays it. Dazzled, deafened or
// scared: until the end of the creature's next turn.
export const IMPROVISED_CONDITIONS = ["prone", "restrained", "blinded", "deafened", "frightened"] as const;
export type ImprovisedCondition = (typeof IMPROVISED_CONDITIONS)[number];

export function improvisedHold(
  condition: ImprovisedCondition,
  creatureId: string,
  actorId: string,
): { untilTurnEndOf?: string; source?: string } | undefined {
  switch (condition) {
    case "prone":
    case "restrained":
      return undefined;
    case "blinded":
    case "deafened":
      return { untilTurnEndOf: creatureId };
    case "frightened":
      // Frightened of the one who scared it (the move it cannot make toward
      // them reads the source).
      return { untilTurnEndOf: creatureId, source: actorId };
  }
}

// A laid condition and how long it holds, as the result says it: the
// tool's schema names the conditions alone, and the model narrates the
// duration from here. A restraint's freeing is the result's own sentence.
export function improvisedLasts(condition: ImprovisedCondition, actorName: string): string {
  switch (condition) {
    case "prone":
      return "prone until it stands";
    case "restrained":
      return "restrained";
    case "frightened":
      return `frightened of ${actorName} until the end of its next turn`;
    default:
      return `${condition} until the end of its next turn`;
  }
}

// The largest creature a condition takes, where what it copies has one: a
// net holds a creature Large or smaller (SRD 5.1, Net: "A net has no effect
// on creatures that are formless, or creatures that are Huge or larger"), as
// pc_attack's net lays it (attack-swing.ts).
export function improvisedMaxSize(condition: ImprovisedCondition): string | undefined {
  return condition === "restrained" ? "Large" : undefined;
}

// Improvised damage by the situation, after the DMG's Improvising Damage
// table: 1d10 a falling bookcase or burning coals, 2d10 a fire pit, 4d10 a
// collapsing tunnel's rubble, 10d10 compacting walls, 18d10 a lava bath,
// 24d10 a godlike creature's jaws. The steps are the SRD's Damage Severity by
// Level values; the actor's level picks none of them (that table measures
// how dangerous damage is for the one who takes it).
export const IMPROVISED_DAMAGE = ["1d10", "2d10", "4d10", "10d10", "18d10", "24d10"] as const;
export type ImprovisedDamage = (typeof IMPROVISED_DAMAGE)[number];

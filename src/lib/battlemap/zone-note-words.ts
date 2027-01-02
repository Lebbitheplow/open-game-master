// What an area, a pit or something unseen does to a creature on its way, in
// the reader's language (issue #1499). The engine writes these sentences in
// English (src/lib/dm/zone-triggers.ts, pet-zones.ts, spell-aura.ts
// hurtEnemy, drops.ts, jump-move.ts, set-traps.ts and the move route) because
// the model reads them too. move-note-words.ts asks here for the board's
// notes and for the same lines in the table's feed.
//
// A note is often several sentences: a save, the damage, a fall. Each one is
// read on its own, in order; one that is not in the table stays as written.
import { zoneName, type WordsT } from "@/lib/battlemap/zone-words";
import { damageWords } from "@/lib/dm/damage-logic";
import { compileLine, type EngineLine } from "@/lib/i18n/line-patterns";

// The English a sentence is written in, and the catalog's sentences it shows
// as. A foe's and a character's line differ only by "its" and "the" or
// "their", which no translation needs told apart.
const LINES: readonly EngineLine[] = [
  // Saves against an area.
  "{name} fails its {ability} save against {spell} (DC {dc}).",
  { says: "{name} fails the {ability} save against {spell} (DC {dc}).", shows: "{name} fails its {ability} save against {spell} (DC {dc})." },
  "{name} makes its {ability} save against {spell} (DC {dc}).",
  { says: "{name} makes the {ability} save against {spell} (DC {dc}).", shows: "{name} makes its {ability} save against {spell} (DC {dc})." },
  "{name} loses its concentration on {spell}.",
  { says: "{name} loses their concentration on {spell}.", shows: "{name} loses its concentration on {spell}." },
  "{name}'s beaked mask keeps out {spell}.",
  "Evasion: {name} takes no damage.",
  "Evasion: {name} takes half damage.",
  // Its damage.
  ...["entering {spell}", "moving through {spell}", "{spell}"].flatMap((why): EngineLine[] => {
    const typed = `{name} takes {amount} {type} damage from ${why}`;
    const untyped = `{name} takes {amount} damage from ${why}`;
    const falls = "{name} falls.";
    const rises = "{name} falls at 0 hit points, not dead: it regenerates at the start of its turn unless what stops it has landed.";
    return [
      ...[typed, untyped].flatMap((took): EngineLine[] => [
        // The fall is a sentence of its own on screen.
        { says: `${took} and falls.`, shows: [`${took}.`, falls] },
        { says: `${took} and falls at 0 hit points, not dead: it regenerates at the start of its turn unless what stops it has landed.`, shows: [`${took}.`, rises] },
        `${took}.`,
      ]),
      `{name} takes no damage from ${why}.`,
      `{name} absorbs the {type} from ${why} and regains {amount} hit points.`,
    ];
  }),
  // What else it does.
  "{name} is seen as it enters {spell}.",
  "{name} is prone by {spell}.",
  "{name} is restrained by {spell}.",
  "{name} is caltrops wound by {spell}.",
  "{name} is distracted by rats by {spell}.",
  "{name} spends its action this turn retching.",
  { says: "{name} spends their action this turn retching.", shows: "{name} spends its action this turn retching." },
  "{name} is pushed to ({x},{y}).",
  "{name} is pushed out of the saddle to ({x},{y}).",
  "The creature moves carefully through {spell} at half speed and needs no save.",
  "{name} moves carefully through {spell} at half speed and needs no save.",
  "It is held fast at ({x},{y}).",
  "{name} is held fast at ({x},{y}).",
  "{spell} drifts 10 feet away from {name} to ({x},{y}).",
  "The ground heaves under {spell}.",
  // Falls. A foe's line carries its roll in brackets ("(20 ft: 2d6 = 7
  // bludgeoning)"), which repeats the feet the sentence already gave.
  "{name} falls into the pit at ({x},{y}).",
  "{name} falls into the chasm at ({x},{y}).",
  "{name} falls {feet} feet into the pit at ({x},{y}).",
  "{name} falls {feet} feet into the pit at ({x},{y}) and has to climb out.",
  { says: "{name} falls {feet} feet into the pit at ({x},{y}) ({drop} ft: {dice} = {amount} bludgeoning).", shows: "{name} falls {feet} feet into the pit at ({x},{y}): {dice} = {amount} bludgeoning." },
  { says: "{name} falls {feet} feet into the pit at ({x},{y}) ({drop} ft: {dice} = {amount} bludgeoning) and has to climb out.", shows: "{name} falls {feet} feet into the pit at ({x},{y}): {dice} = {amount} bludgeoning, and has to climb out." },
  "{name} falls {feet} feet into the chasm at ({x},{y}) and is out of the fight.",
  { says: "{name} falls {feet} feet into the chasm at ({x},{y}) ({drop} ft: {dice} = {amount} bludgeoning) and is out of the fight.", shows: "{name} falls {feet} feet into the chasm at ({x},{y}): {dice} = {amount} bludgeoning, and is out of the fight." },
  "{name} falls {feet} feet into the pit at ({x},{y}): {amount} bludgeoning.",
  "{name} falls {feet} feet into the chasm at ({x},{y}): {amount} bludgeoning.",
  "{name} falls {feet} feet into the pit at ({x},{y}): {amount} bludgeoning, prone at the bottom.",
  "{name} falls {feet} feet into the pit at ({x},{y}): {amount} bludgeoning, prone at the bottom, and has to climb out.",
  "{name} falls {feet} feet into the chasm at ({x},{y}): {amount} bludgeoning, and makes its way back up to {owner}.",
  "{name} falls {feet} feet into the chasm at ({x},{y}): {amount} bludgeoning, prone at the bottom, off the board until the GM places them back.",
  "{name} drops into the pit at ({x},{y}), unhurt.",
  "{name} drops into the chasm at ({x},{y}), unhurt, and is off the board until the GM places them back.",
  // What a pet that did not survive it leaves behind (pet-tools.ts hurtPet).
  "{name} drops to 0 hit points and is gone.",
  "{name} can summon it again (summon_pet).",
  "{name} drops and dissolves into shimmering mist.",
  "{name} can resummon it by casting Find Familiar again (10 gp of incense, one hour).",
  // Something the walker could not see, and a trap set on the ground.
  "{name} walks into something unseen at ({x},{y}) and cannot go that way.",
  "{name} walks into something unseen at ({x},{y}) and stops.",
  "{name} leaps into something unseen at ({x},{y}) and comes down at ({x2},{y2}).",
  "{name} notices the {spell} in passing (passive Perception {amount} against DC {dc}) and stops short of it.",
  "{name} steps on the {spell} at ({x},{y}) and springs it.",
];

const NUMBER = "-?\\d+";
// A creature's name runs no further than its own sentence: past a word and a
// full stop it would swallow the sentence before it ("St. Cuthbert" is a
// name, "makes the save. Goblin" is not).
const NAME = "(?:(?!\\p{L}{4}\\. |\\)\\. )[^\\n])+?";
const SPELL = "[^\\n.]+?";

const SHAPES: Readonly<Record<string, string>> = {
  name: NAME,
  owner: NAME,
  spell: SPELL,
  ability: "STR|DEX|CON|INT|WIS|CHA",
  type: "[a-z]+",
  dice: "\\d+d\\d+",
  amount: NUMBER,
  dc: NUMBER,
  feet: NUMBER,
  drop: NUMBER,
  x: NUMBER,
  y: NUMBER,
  x2: NUMBER,
  y2: NUMBER,
};

// compileLine anchors a sentence to the whole text; here it ends where the
// next one begins.
const TABLE = LINES.map((line) => {
  const { re, shows, needs } = compileLine(line, SHAPES);
  return { re: new RegExp(`${re.source.slice(0, -1)}(?= |$)`, "su"), shows, needs };
});

function readSlot(t: WordsT, slot: string, value: string): string {
  if (slot === "spell") return zoneName(value, t);
  if (slot === "ability") return t(value);
  if (slot === "type") return damageWords(value, t.locale ?? "en");
  return value;
}

// The sentence `text` opens with, translated, and how much of it that was.
function readSentence(t: WordsT, text: string): { shown: string; length: number } | null {
  for (const { re, shows } of TABLE) {
    const found = re.exec(text);
    if (!found) continue;
    const vars = Object.fromEntries(Object.entries(found.groups ?? {}).map(([slot, value]) => [slot, readSlot(t, slot, value)]));
    return { shown: shows.map((key) => t(key, vars)).join(" "), length: found[0].length };
  }
  return null;
}

// A whole note, each sentence the table knows in the reader's language and
// the others as the engine wrote them. The chat's notes also hold what people
// wrote (a backstory, a reason): there, `fromStart` reads only a note that
// opens with a sentence of this table.
export function translateZoneNote(t: WordsT, raw: string, fromStart = false): string {
  if ((t.locale ?? "en") === "en") return raw;
  if (fromStart && !readSentence(t, raw)) return raw;
  let out = "";
  let at = 0;
  while (at < raw.length) {
    // The space before a sentence, which a tail begins with too.
    if (raw[at] === " ") {
      out += " ";
      at += 1;
      continue;
    }
    const read = readSentence(t, raw.slice(at));
    if (read) {
      out += read.shown;
      at += read.length;
    } else {
      const next = /[.!?]["”’)]?(?= )/.exec(raw.slice(at));
      const end = next ? at + next.index + next[0].length : raw.length;
      out += raw.slice(at, end);
      at = end;
    }
  }
  return out;
}

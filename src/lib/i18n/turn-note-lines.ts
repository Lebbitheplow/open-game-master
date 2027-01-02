// The notes a fight posts as a turn starts or ends, in the reader's language
// (issue #1499): an aura that burns who starts its turn in it, a troll that
// regenerates, a confused creature's d10, a hold that ends with the turn. The
// engine writes them in English where they happen (src/lib/dm), because the
// model reads the same notes; the chat maps them as it shows them.
//
// They are posted joined by a space (turn-start-effects.ts, condition-tick.ts,
// turn-end.ts), beside sentences fight-lines.ts and the board's
// zone-note-words.ts know, so turnNoteLine asks those for the ones it lacks
// and answers for the whole note. turnNoteClauses reads this file's sentences
// inside a note the other rules have the rest of. A sentence no table knows
// stays as written. scripts/test-turn-note-lines.mjs reads the engine's files
// and fails when one of them is reworded.
import { chipName, conditionWord } from "@/lib/battlemap/hand-display";
import { translateZoneNote } from "@/lib/battlemap/zone-note-words";
import { zoneName } from "@/lib/battlemap/zone-words";
import { contentName } from "@/lib/content/names";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { fightLine } from "@/lib/i18n/fight-lines";
import { frTables, nameTables } from "@/lib/i18n/fr-tables";
import { compileLine, type CompiledLine, type EngineLine } from "@/lib/i18n/line-patterns";
import type { LineT } from "@/lib/i18n/line-readers";
import type { Locale } from "@/lib/i18n/translate";

// A foe's line and a character's differ only by "its" and "their", which no
// translation needs told apart: both show as the first.
const either = (says: string, also: string): EngineLine[] => [says, { says: also, shows: says }];

const SWALLOWER_HURT = ["on its own turn", "this turn"].map((when) => `{name} took {damage} damage from inside ${when}`);

// Sentences whose own words are enough to know them by, wherever they stand
// in a note.
export const TURN_SENTENCES: readonly EngineLine[] = [
  // combat-features.ts, draconic-spends.ts
  "{name} starts its turn in {caster}'s Holy Nimbus and takes {damage} radiant damage.",
  "{name} starts its turn in {caster}'s Draconic Presence and cannot be {condition}.",
  "{name} starts its turn in {caster}'s Draconic Presence and withstands it (WIS {roll} vs DC {dc}); it is immune to it for 24 hours.",
  "{name} starts its turn in {caster}'s Draconic Presence and is {condition} until the aura ends (WIS {roll} vs DC {dc}).",
  // token-state.ts, fall-landing.ts
  ...either("{name} cannot stay aloft: they fall and land prone.", "{name} cannot stay aloft: it falls and lands prone."),
  "{name}'s flight has ended: they come down and land prone.",
  "{name} ends their turn in the air on the eagle's burst of flight alone: they fall and land prone.",
  // afflictions.ts laughterTurnStart, around infectDisease's own notes
  {
    says: "{name} starts their turn beside {source}'s mad laughter and catches cackle fever ({name} is infected with Cackle Fever; symptoms show in {hours} hours, when the clock gets there.).",
    shows: "{name} starts their turn beside {source}'s mad laughter and catches cackle fever: symptoms show in {hours} h.",
  },
  {
    says: "{name} starts their turn beside {source}'s mad laughter: {name} resists Cackle Fever (CON save {roll} vs DC {dc}).",
    shows: "{name} starts their turn beside {source}'s mad laughter and resists cackle fever (CON save {roll} vs DC {dc}).",
  },
  {
    says: "{name} starts their turn beside {source}'s mad laughter: {name} is a gnome, and gnomes are strangely immune to Cackle Fever: nothing takes hold.",
    shows: "{name} starts their turn beside {source}'s mad laughter, but gnomes are strangely immune to cackle fever.",
  },
  "Immune to {source}'s laughter for 24 hours.",
  // gear-weapon-hit.ts, sword-wounding.ts, sunlight-turn.ts. The order to end
  // the encounter and the tool's name are the model's.
  "{name} starts its turn burning and takes {damage} fire damage (alchemist's fire).",
  {
    says: "{name} starts their turn burning and takes {damage} fire damage (alchemist's fire) before resistances; their action on a DC 10 Dexterity check puts it out (take_action escape).",
    shows: "{name} starts their turn burning and takes {damage} fire damage (alchemist's fire) before resistances; their action on a DC 10 Dexterity check puts it out.",
  },
  { says: "No enemy is left standing; end the encounter.", shows: "No enemy is left standing." },
  "{name} starts its turn bleeding and takes {damage} necrotic damage (Sword of Wounding).",
  "{name} makes the DC {dc} Constitution save ({roll}): its wounds close.",
  "{name} fails the DC {dc} Constitution save ({roll}): the wounds stay open.",
  "{name} starts its turn in sunlight and takes {damage} radiant damage (Sunlight Hypersensitivity).",
  // regeneration-turn.ts, legendary-tools.ts, party-traits.ts
  "{name} starts its turn at 0 hit points and cannot regenerate: it dies.",
  "{name} regenerates {hp} hit points and stirs from 0; it is still prone until it stands.",
  "{name} does not regenerate this turn.",
  "{name} regenerates {hp} hit points.",
  "{name} regenerates {hp} hit points ({knight}'s Sepulchral Dominion halves it).",
  "{name} regenerates {healed} hit points ({hp}/{max}).",
  {
    says: "Its Regeneration works only if {only}: if it does not, take them back with apply_damage.",
    shows: "Its Regeneration works only if {only}: if it does not, the GM takes them back.",
  },
  "The Regeneration works only if {only}.",
  // monster-abilities.ts rollRecharges, posted beside the Regeneration
  "{name}'s {action} recharges (d6: {roll}).",
  "{name}'s {action} does not recharge (d6: {roll}).",
  // swallow.ts
  "{name}, swallowed, takes {damage} {type} damage as {swallower}'s turn starts (before resistances).",
  ...SWALLOWER_HURT.flatMap((hurt) => [
    `${hurt} and keeps it down (CON save {roll} vs DC {dc}).`,
    `${hurt} and fails its CON save ({roll} vs DC {dc}): it regurgitates {list}, prone beside it.`,
  ]),
  // spell-aura.ts
  ...["made", "failed"].flatMap((outcome) =>
    either(
      `{name} starts its turn in {caster}'s {spell}: {ability} save ${outcome} (DC {dc}).`,
      `{name} starts their turn in {caster}'s {spell}: {ability} save ${outcome} (DC {dc}).`,
    ),
  ),
  // spell-aura.ts as the turn starts, spell-turn-end.ts as it ends
  ...either(
    "{name} masters its terror: {spell} ends for it ({ability} save vs DC {dc}).",
    "{name} masters its terror: {spell} ends for it ({ability} save against DC {dc}).",
  ),
  "{name} breaks {spell}'s hold ({ability} save vs DC {dc}).",
  "{name} is confused and rolls {roll} on the d10: it moves in a random direction and takes no action.",
  "{name} is confused and rolls {roll} on the d10: it does not move and takes no action.",
  "{name} is confused and rolls {roll} on the d10: it acts as it chooses.",
  "{name} is confused and rolls {roll} on the d10.",
  ...either(
    "{name} fails its WIS save against Bestow Curse and wastes its action.",
    "{name} fails their WIS save against Bestow Curse and wastes their action.",
  ),
  // confusion.ts, after a 7 or an 8
  "{name} lashes out at {target}, picked at random among the creatures in its reach: its action this turn is a melee attack on them.",
  "{name} lashes out, but no creature is within its reach: it does nothing this turn.",
  {
    says: "{name} lashes out at a creature within its reach, if one is (no board to pick one on: the GM picks at random).",
    shows: "{name} lashes out at a creature within its reach, if there is one: the GM picks it at random.",
  },
  // turn-end.ts, condition-leash.ts, mt-species-turns.ts, mt-srd-barbarian.ts
  "{name}'s extra turn ends at 0 hit points, and they fall unconscious.",
  { says: "{name} is no longer held by champion challenge.", shows: "{name} is no longer held by Champion Challenge." },
  { says: "{name} is no longer held by goaded.", shows: "{name} is no longer goaded." },
  { says: "{name} is no longer held by {held}.", shows: "{name} is no longer {held}." },
  "{name} moved 0 feet this turn: Feline Agility is ready again.",
  "{name} ends its turn out of sight or more than {feet} feet from what frightened it, and is no longer {condition}.",
  // mt-srd-bard.ts
  "{name}'s Countercharm ends early: they are silenced or cannot act.",
  "{name} no longer hears {bard}'s Countercharm.",
  // mt-fb-echo.ts, scribe-mind.ts, spirit-projection.ts
  "One of {name}'s echoes is gone: it ended their turn more than 30 feet from them.",
  {
    says: "{name}'s echo is gone: it ended {name}'s turn more than 30 feet from them.",
    shows: "{name}'s echo is gone: it ended their turn more than 30 feet from them.",
  },
  "{name}'s echo is gone: it was destroyed or dismissed.",
  "{name}'s echo is gone: {name} is incapacitated.",
  "{name}'s spellbook mind is gone: it was more than 300 feet from them.",
  "{name}'s spirit ends its turn inside {inside} and takes {damage} force damage.",
  // authored-turns.ts, spirit-totem.ts
  { says: "Channel Divinity: Twilight Sanctuary ends: {name} is dead.", shows: "Twilight Sanctuary ends: {name} is dead." },
  { says: "Channel Divinity: Twilight Sanctuary ends: {name} is incapacitated.", shows: "Twilight Sanctuary ends: {name} is incapacitated." },
  { says: "Channel Divinity: Twilight Sanctuary: {name} is no longer {held}.", shows: "Twilight Sanctuary: {name} is no longer {held}." },
  { says: "Channel Divinity: Twilight Sanctuary: {name} is no longer {held} by one of its sources.", shows: "Twilight Sanctuary: {name} is no longer {held} by one of its sources." },
  "{feature}: {name} gains {hp} temporary hit points.",
  "{feature}: {name} regains {hp} hit points.",
  "{name} regains {hp} hit points in {druid}'s spirit aura (Guardian Spirit).",
  // spell-turn-end.ts, witch-bolt.ts, concentration.ts, level-up-tracks.ts
  "{name} fails its {ability} save against {spell} a third time and is {condition}.",
  "{name} succeeds on its third {ability} save and {spell} ends.",
  "{name} resists: {ability} save against {spell} ({failed} failed, {passed} passed).",
  "{name} stiffens: {ability} save against {spell} ({failed} failed, {passed} passed).",
  "{name}'s {spell} ends: their action went on something else.",
  "{name} is {condition} for good: {spell} was held for its whole duration.",
  "{name} stays as it is, no longer held by the spell: {spell} was held for its whole duration.",
  "{name}'s doom comes for them: they die.",
  // zone-quake.ts
  "{count} fissure opens in the {spell}.",
  "{count} fissures open in the {spell}.",
  "A fissure {feet} feet deep opens along rows {from} to {to}.",
  "A fissure {feet} feet deep opens along columns {from} to {to}.",
  ...either("{name} keeps its footing at the fissure's edge.", "{name} keeps their footing at the fissure's edge."),
  "{name} falls {feet} feet into the fissure and lands prone.",
  "{name} falls {feet} feet into the fissure ({damage} bludgeoning) and lands prone.",
  // spell-aura.ts hurtEnemy, for the fall the sentence before told
  { says: "{name} takes {damage} bludgeoning damage from falling {feet} feet into a fissure.", shows: "{name} takes {damage} bludgeoning damage from the fall." },
  { says: "{name} takes {damage} bludgeoning damage from falling {feet} feet into a fissure and falls.", shows: ["{name} takes {damage} bludgeoning damage from the fall.", "{name} falls."] },
  { says: "{name} takes no damage from falling {feet} feet into a fissure.", shows: "{name} takes no damage from the fall." },
  {
    says: "A fissure opening under a structure brings it down (narrate it); the board keeps the creatures that fell in where they stand, at the fissure's bottom.",
    shows: "A fissure opening under a structure brings it down; the creatures that fell in stay on their squares, at the fissure's bottom.",
  },
];

// zone-quake.ts too. A person could write "is knocked prone by the blast", so
// this one is read for the spell that shakes the ground and no other.
export const QUAKE_SENTENCES: readonly EngineLine[] = [{ says: "{name} is knocked prone by {spell}.", shows: "{name} is prone by {spell}." }];

// What a stat block asks of its Regeneration (regeneration-text.ts), in the
// block's own words. The SRD's vampire is the one that asks; another block's
// words stay as printed.
const ONLY_IF = "isn't in sunlight or running water";

// The features whose hit points and temporary hit points the engine tells
// this way (authored-turns.ts, foe-falls.ts, feature-hooks.ts,
// authored-mote.ts, genre-a-cyberpunk-drones.ts). Listed, because any words
// could stand before the colon in a person's own line ("Word reaches you:
// Kara regains 8 hit points."). The test holds the list to the rows.
export const TURN_FEATURES: readonly string[] = [
  "Channel Divinity: Twilight Sanctuary",
  "Celestial Resilience",
  "Protective Spirit",
  "Elder Champion",
  "Touch of Death",
  "Dark One's Blessing",
  "Mote of Potential",
  "Autodoc Implant",
  "The Body Is a Prayer",
  "The Engine Eternal",
  "Self-Repair Protocol",
];

// A name never runs over the end of a sentence, so a sentence found inside a
// note takes no word of the one before it.
const NAME = "(?:[^.\\n:;!?。！？：；]|\\.(?!\\s|$))+?";
const NUMBER = "-?\\d+";
const SHAPES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(["count", "damage", "dc", "failed", "feet", "from", "healed", "hours", "hp", "max", "passed", "to"].map((slot) => [slot, NUMBER])),
  // A save no die was rolled for (forced-save.ts total: null).
  roll: `${NUMBER}|null|failed`,
  ability: "STR|DEX|CON|INT|WIS|CHA",
  type: "[a-z]+",
  // The conditions a leash holds or Twilight Sanctuary ends: a name there
  // would be a person's ("Bram is no longer held by the guards").
  held: "charmed|frightened|incapacitated",
  only: "[^\\n]+?",
  feature: TURN_FEATURES.join("|"),
};

let compiled: CompiledLine[] | null = null;

// The same pattern as compileLine's, for a sentence with others around it.
function amongOthers(line: EngineLine, shapes = SHAPES): CompiledLine {
  const { re, shows, needs } = compileLine(line, shapes, NAME);
  return { re: new RegExp(`(?<=^|\\s)${re.source.slice(1, -1)}(?=\\s|$)`, "gsu"), shows, needs };
}

function tables(): CompiledLine[] {
  compiled ??= [
    ...TURN_SENTENCES.map((line) => amongOthers(line)),
    ...QUAKE_SENTENCES.map((line) => amongOthers(line, { ...SHAPES, spell: "Earthquake" })),
  ];
  return compiled;
}

// A class feature by its name, without the resource it spends: a chip's, the rules table's row (keyed
// "class:feature"), then the catalog, for the names no table has.
export function featureWord(feature: string, t: LineT, locale: Locale): string {
  const name = feature.replace(/^Channel Divinity: /, "");
  const chip = chipName(name, locale);
  if (chip !== name) return chip;
  const row = `:${name.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-")}`;
  const names = (locale === "fr" ? frTables()?.names : nameTables(locale))?.classFeatures ?? {};
  const key = Object.keys(names).find((entry) => entry.endsWith(row));
  if (key) return names[key];
  return t(name);
}

function shownSlot(slot: string, value: string, t: LineT, locale: Locale): string {
  switch (slot) {
    case "spell":
      return zoneName(value, t);
    case "condition":
    case "held":
      return conditionWord(value, t, locale);
    case "feature":
      return featureWord(value, t, locale);
    case "action":
      return contentName("actions", value, locale);
    case "type":
      return damageTypeWord(value, locale);
    case "ability":
      return t(value);
    case "roll":
      return value === "null" || value === "failed" ? t("automatic") : value;
    case "only":
      return value.replaceAll("’", "'") === ONLY_IF ? t(ONLY_IF) : value;
    // Who came out, each with the square they lie on.
    case "list":
      return value.replace(/ at (?=\(\d+,\d+\))/g, " ");
    default:
      return value;
  }
}

function shown(line: CompiledLine, groups: Record<string, string> | undefined, t: LineT, locale: Locale): string {
  const vars = Object.fromEntries(Object.entries(groups ?? {}).map(([slot, value]) => [slot, shownSlot(slot, value, t, locale)]));
  return line.shows.map((key) => t(key, vars)).join(" ");
}

type Read = { words: string; end: number };

// This file's sentence at `at`, if one stands there.
function ownSentence(t: LineT, raw: string, at: number, locale: Locale): Read | null {
  for (const line of tables()) {
    if (!raw.includes(line.needs, at)) continue;
    line.re.lastIndex = at;
    const found = line.re.exec(raw);
    if (found?.index === at) return { words: shown(line, found.groups, t, locale), end: line.re.lastIndex };
  }
  return null;
}

// The fight's or an area's sentence at `at`: the shortest run to the end of a
// sentence that one of those tables knows, a name such as "St. Ivo" having a
// full stop of its own.
function neighbour(t: LineT, raw: string, at: number): Read | null {
  for (const stop of raw.slice(at).matchAll(/[.!:](?=\s|$)/g)) {
    const end = at + stop.index + 1;
    const text = raw.slice(at, end);
    const words = fightLine(t, text) ?? translateZoneNote(t, text, true);
    if (words !== text) return { words, end };
  }
  return null;
}

// A whole note with a sentence of this file in it, in the reader's language,
// or null when there is none or when no table knows one of the others. A note
// that opens with an area's sentence is the exception: MessageParts.tsx gives
// it to the area's table alone, which leaves what it does not know as
// written, so it is read here the same way with this file's sentences too.
export function turnNoteLine(t: LineT, raw: string): string | null {
  const locale = t.locale ?? "en";
  if (locale === "en" || !raw) return null;
  // Most notes are not a turn's: none of its sentences, nothing to ask others.
  if (!tables().some((line) => raw.includes(line.needs) && raw.search(line.re) >= 0)) return null;
  const areaFirst = translateZoneNote(t, raw, true) !== raw;
  let said = "";
  let own = false;
  let at = 0;
  while (at < raw.length) {
    const mine = ownSentence(t, raw, at, locale);
    let next = mine ?? neighbour(t, raw, at);
    if (!next && areaFirst) {
      const stop = /[.!?](?=\s|$)/.exec(raw.slice(at));
      const end = stop ? at + stop.index + 1 : raw.length;
      next = { words: raw.slice(at, end), end };
    }
    if (!next) return null;
    own ||= mine !== null;
    const gap = /^\s*/.exec(raw.slice(next.end))![0];
    said += next.words + gap;
    at = next.end + gap.length;
  }
  return own ? said : null;
}

// This file's sentences inside a longer note; the rest as it was. What stands
// between quotation marks is a person's and is never read.
export function turnNoteClauses(t: LineT, raw: string): string {
  const locale = t.locale ?? "en";
  if (locale === "en" || !raw) return raw;
  return raw
    .split(/(“[^”]*”|«[^»]*»)/)
    .map((part, index) =>
      index % 2 ? part : tables().reduce((out, line) => (out.includes(line.needs) ? out.replace(line.re, (...m) => shown(line, m.at(-1) as Record<string, string>, t, locale)) : out), part),
    )
    .join("");
}

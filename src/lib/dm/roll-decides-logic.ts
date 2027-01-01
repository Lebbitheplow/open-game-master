// Which roll of a reply decides which other call of it. Pure: no database, no
// model.
//
// A hand-off sent in the same reply as the roll that decides it (issue 1165):
// a player offered an NPC a steel block; the narrator sent relationship_beat
// gift, whose Persuasion roll failed, and remove_item beside it. The calls of
// a reply run in the order sent, so the block left the pack before anyone had
// read the roll, the NPC handed it back in the story, and nothing put it back.
// The story's own record waits the same way (roll-order-logic.ts).
//
// But any roll held any call about the same hero or the whole table, and one
// campaign's GM was told "nothing changed" 13 times, 11 of them over a roll
// about something else: a stranger's first greeting held four shares of coin
// from a dead man's purse, and Insight on a smuggler held the key another
// hero took off a hook (epic run 2027-01-01, #41). So a roll holds what it
// decides: the same thing, by the words of the two calls, or the same person.
//   - a deed (a climb, a sneak, a lock), a save and a word that sways decide
//     what follows from them: where the party gets to, what is earned, how far
//     the quest has come;
//   - a search or a question of lore decides only what it is about;
//   - Insight decides what is known, never where anybody goes or what changes
//     hands;
//   - how a stranger takes to the party, a bare die, damage and initiative
//     decide nothing that another call records.
// Where either call says nothing to compare, it cannot be told, and the roll
// holds.
import { stems } from "../language/language.ts";
import { containsPhrase, textKey } from "../language/text-logic.ts";
import { checkFamily } from "./check-outcome-logic.ts";
import type { ItemCall } from "./item-claims-logic.ts";
import { beatSpec } from "./relationship-logic.ts";
import type { ToolError } from "./tool-errors.ts";

type SentCall = Pick<ItemCall, "name" | "args">;

// Whether a relationship beat rolls the character's own skill, so that what
// it reports is decided by the dice (relationship-logic.ts RELATIONSHIP_BEATS).
export function rollingBeat(beat: unknown): boolean {
  return typeof beat === "string" && Boolean(beatSpec(beat)?.skill);
}

type Family = ReturnType<typeof checkFamily> | "save";
const CHECKED_KINDS: ReadonlySet<unknown> = new Set(["skill_check", "ability_check", undefined]);

// What kind of roll a call makes, or null for one that decides no other call:
// an attack (a thrown dagger leaves the hand whatever the die says), damage, a
// bare die, initiative, a stranger's first reaction.
export function rollFamily(call: SentCall): Family | null {
  switch (call.name) {
    case "request_roll":
    case "group_check":
      if (call.args.kind === "saving_throw") {
        return "save";
      }
      // A bare die thrown against a number is a deed tried.
      if (call.args.kind === "custom") {
        return call.args.dc ?? call.args.difficulty ? "deed" : null;
      }
      return call.name === "group_check" || CHECKED_KINDS.has(call.args.kind) ? checkFamily({ skill: skillOf(call.args.skill), ability: textOf(call.args.ability), tool: textOf(call.args.tool) }) : null;
    case "check_notice":
      return "search";
    case "social_check":
    case "romance_advance":
      return "sway";
    case "relationship_beat":
      return rollingBeat(call.args.beat) ? "sway" : null;
    default:
      return null;
  }
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function skillOf(value: unknown): string | null {
  const text = textOf(value);
  return text ? textKey(text).replace(/[\s-]+/g, "_") : null;
}

// The calls that move a thing or coin into or out of a pack by someone's
// choice: what a roll can turn down. A thing dropped, used up or eaten is not
// one, nor treasure rolled.
function movesHands(call: SentCall): boolean {
  switch (call.name) {
    case "grant_item":
    case "remove_item":
    case "modify_gold":
    case "purchase":
      return true;
    case "handle_item":
      return call.args.action === "hand" || call.args.action === "pick_up";
    default:
      return false;
  }
}

// How a reply's calls are read: who a value names (a hero's id, or null for a
// value that names no hero of the table), and the words of a text that say
// what it is about. The turn hands in its own (turn.ts); by themselves a name
// is taken as written and the words are English.
export type CallReader = { who?: (value: string) => string | null; about?: (text: string) => string[] };
const asWritten = (value: string) => textKey(value) || null;
const inEnglish = (text: string) => stems(text, "english");

const HERO_FIELDS = ["characterId", "to", "from", "characterIds"] as const;

// The heroes a call is about, by the fields the tools name them in.
function heroesOf(call: Pick<SentCall, "args">, read: CallReader): string[] {
  const who = read.who ?? asWritten;
  return HERO_FIELDS.flatMap((field) => call.args[field]).flatMap((value) => (typeof value === "string" ? (who(value) ?? []) : []));
}

// The texts a call sends that say what it is about: every string but the
// fields that name a hero and the fixed choices, which are no words of the
// story ("discovery", "skill_check").
const FIXED_FIELDS: ReadonlySet<string> = new Set([...HERO_FIELDS, "kind", "skill", "ability", "difficulty", "action", "status", "attitude", "approach", "beat", "advantage", "advantageSource", "about", "creature", "terrain", "by", "seenIn", "contestSkill", "condition", "scene", "distance", "direction", "coins", "currency", "source", "importance", "gender"]);

function textsOf(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(textsOf);
  }
  return value && typeof value === "object" ? Object.entries(value).flatMap(([field, inner]) => (FIXED_FIELDS.has(field) ? [] : textsOf(inner))) : [];
}

// Whether the two calls speak of the same thing: a word in common, or either
// of them saying nothing to compare.
function sameThing(roll: SentCall, call: Pick<SentCall, "args">, read: CallReader): boolean {
  const about = read.about ?? inEnglish;
  const asked = new Set(textsOf(roll.args).flatMap(about));
  const sent = textsOf(call.args).flatMap(about);
  return !asked.size || !sent.length || sent.some((stem) => asked.has(stem));
}

// Whether the person a social roll is with is named in the other call.
function namesPerson(roll: SentCall, call: SentCall): boolean {
  const person = textOf(roll.args.npc) ?? textOf(roll.args.subject) ?? textOf(roll.args.againstMonster);
  return Boolean(person && textsOf(call.args).some((text) => containsPhrase(text, person)));
}

// Whether a roll can decide another call of the same reply. A roll decides
// what its own hero gets or does: a call about other heroes alone runs
// whatever it says (arc run 2026-12-28, #23), unless it names the person the
// roll is with, as when a quartermaster won over by one hero hands the key to
// another. One that names nobody is about the whole table, as is a roll that
// names no roller. Then what is asked is whether it is about the same thing.
export function rollDecides(roll: SentCall, call: SentCall, read: CallReader = {}): boolean {
  // A call that waits on a player's dice without being a check by name (a
  // trap's save) decides as a save does.
  const family = rollFamily(roll) ?? (roll.name === "request_roll" || roll.name === "npc_reaction" || roll.name === "relationship_beat" ? null : "save");
  if (!family) {
    return false;
  }
  if (namesPerson(roll, call)) {
    return family !== "read";
  }
  const rollers = heroesOf(roll, read);
  const theirs = heroesOf(call, read);
  if (rollers.length && theirs.length && !theirs.some((hero) => rollers.includes(hero))) {
    return false;
  }
  const settles = family === "deed" || family === "save" || family === "sway";
  if (movesHands(call)) {
    // What one hero is talked into giving, or takes by sleight of hand, hangs
    // on that roll whatever it is called.
    const takes = family === "sway" || skillOf(roll.args.skill) === "sleight_of_hand";
    return takes || (family !== "read" && sameThing(roll, call, read));
  }
  switch (call.name) {
    // A map's layout names everything in the place, so it says nothing of why
    // the party goes there.
    case "move_party":
    case "travel":
      return settles || (family !== "read" && sameThing(roll, { args: { ...call.args, layoutDescription: "" } }, read));
    case "update_location":
      return (family === "deed" || family === "save") && sameThing(roll, call, read);
    // Somebody's own record waits only for a roll that speaks of them.
    case "set_npc":
    case "npc_state":
      return family !== "read" && sameThing(roll, { args: { name: call.args.name ?? call.args.npc ?? call.args.names ?? "" } }, read);
    default:
      return settles || sameThing(roll, call, read);
  }
}

// A call that waits for rolls of its own reply: which ones, by their place in
// the reply, and what it is told when one of them does not come off.
export type WaitingCall = { rolls: number[]; answer: ToolError };

// The hand-offs of one reply that wait for a roll in it, by their place.
export function handOffsBesideRolls(calls: ReadonlyArray<SentCall>, read: CallReader = {}): Map<number, WaitingCall> {
  const held = new Map<number, WaitingCall>();
  calls.forEach((call, at) => {
    const rolls = movesHands(call) ? calls.flatMap((roll, place) => (rollFamily(roll) && rollDecides(roll, call, read) ? [place] : [])) : [];
    if (rolls.length) {
      held.set(at, {
        rolls,
        answer: {
          error: `Nothing changed: ${call.name} was sent in the same reply as ${calls[rolls[0]].name}, whose result decides whether this happens, before that result was known. Narrate from the result; if the thing or the coin still changes hands, send ${call.name} again then.`,
          retry: true,
        },
      });
    }
  });
  return held;
}

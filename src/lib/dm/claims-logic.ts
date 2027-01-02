// Reading what a narration states, in any language: the pure half of the
// claims reader. A model call (src/lib/dm/claims.ts) reads the prose and
// returns claims, never verdicts; this module decides which kinds of claim a
// turn is asked for, renders the request, and checks every claim the reply
// makes before any of it acts. The engine then rules on what survives with
// its own deterministic conditions (engine-boundary.ts ruleClaims), so the
// rules enforcement never depends on the model's judgement, only on its
// reading. Pure, so scripts/test-claims.mjs loads it directly.

import { z } from "zod";
import { replyJsonObject } from "../reply-json-logic.ts";
import { DELIVERIES, type Delivery } from "./delivery-logic.ts";
import type { Speaker } from "./speech.ts";
import { QUOTE, QUOTE_OPEN, quotedText, speakerMatchers, tagCarriesOn } from "./speech-prose.ts";
import { namesPattern, textKey, WORD_CHAR, words } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { DEED_KINDS, type DeedKind } from "./companion-values-logic.ts";
import { BOND_MOVES, bondClaim, bondKindLine, type BondClaim } from "./story-moves-logic.ts";
import { kneelsOnly, measureFigure, tellsWhatIsLeft, withinTheHour } from "./claim-facts-logic.ts";
import { ARC_MARKER } from "./tool-text.ts";
import { FAITH_KINDS, FAITH_LINES, TOLD_AS, faithClaim, renderBefore, renderChecks, renderQuestions, type FaithClaim, type FaithContext, type FaithKind, type JudgedCheck, type PostQuestion } from "./story-faith-logic.ts";
import { PRESENT_AS, PRESENT_LINE, renderAbsent, type PresentClaim } from "./presence-logic.ts";
import { cutPieces, enoughLeft, speechMarkLeft, withoutCutSentences, type SentenceCut } from "./quote-logic.ts";

export const CLAIM_KINDS = ["hit", "miss", "dies", "downed", "amount", "cast", "fight_start", "fight_end", "flees", "roll_ask", "aside", "speaker", "turn_over", "deed", "bond", "settled", "arrived", "rested", "elapsed", "present", ...FAITH_KINDS] as const;

// The skills a deed the narration settles is read for (the settled kind):
// the body's own checks, which someone or something could stop. A word with
// someone, a search or a recollection is no deed a sneak's watchers could
// catch, and is left to the rules the narrator already has.
export const ATTEMPT_SKILLS = ["stealth", "athletics", "acrobatics", "sleight_of_hand"] as const;
// And a blow struck out of a fight, which a fight's dice decide: "I kill the
// courier" was told as done with no encounter, no attack and no roll (issue
// 1687). Beside the skills, not one of them: no check stands for an attack.
// And a lie, a forged paper or a disguise that somebody takes as true or sees
// through: "I am your captain" was believed by a whole crew and a forged order
// by a harbour clerk, with no die for either (epic run 2027-01-01, #6).
const SETTLED_BY = [...ATTEMPT_SKILLS, "attack", "deception"] as const;
// The words a reader files a lie under when it does not say deception.
const LIES: ReadonlySet<string> = new Set(["deceive", "bluff", "lie", "disguise", "forgery", "performance"]);
export type ClaimKind = (typeof CLAIM_KINDS)[number];

export const ROLL_ASK_CHECKS = ["skill", "ability", "save", "initiative"] as const;
const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export type Ability = (typeof ABILITIES)[number];

// What survives the checks. Targets are the engine's creature keys
// (engine-boundary.ts normalizeCreatureName); a cast names its caster as the
// party writes them and its spell normalized as the guard compares it; a
// roll ask names a character id or "all"; a speaker claim holds the quoted
// line's own words and who speaks it (src/lib/dm/speech.ts SpokenLine).
export type NarrationClaim =
  | { kind: "hit" | "miss" | "dies" | "downed"; target: string; quote: string }
  | { kind: "amount"; value: number; of: "damage" | "healing"; quote: string }
  // casterId: the party ref (a sheet id), so an unpaid cast can be cast.
  | { kind: "cast"; caster: string; casterId?: string; spell: string; quote: string }
  | { kind: "fight_start"; quote: string }
  | { kind: "fight_end"; quote: string }
  // A foe the narration takes out of the fight alive, by its creature key.
  | { kind: "flees"; target: string; quote: string }
  | {
      kind: "roll_ask";
      character: string;
      check: (typeof ROLL_ASK_CHECKS)[number];
      skill?: string;
      ability?: Ability;
      dc?: number;
      quote: string;
    }
  | { kind: "aside"; quote: string }
  | { kind: "speaker"; line: string; speaker: Speaker; how?: Delivery }
  | { kind: "turn_over"; quote: string }
  // A deed a party character commits now (issue 503): who, by id and name.
  | { kind: "deed"; character: string; name: string; deed: DeedKind; quote: string }
  // A romantic move or a kindness one person makes toward another (issue
  // 641, src/lib/dm/story-moves-logic.ts).
  | BondClaim
  // A party character's risky deed the narration settles now, by id, name
  // and the skill that decides it (issue 1226).
  | { kind: "settled"; character: string; name: string; skill: (typeof SETTLED_BY)[number]; quote: string }
  // The party now somewhere other than the map's location, as the narration
  // names the place (issue 1315).
  | { kind: "arrived"; place: string; quote: string }
  // A rest, or an hour and more of time, the narration tells passing now
  // while nothing moved the clock: no hit points or slots came back and the
  // sky stayed at its hour (the gap issue 1315 named beside the map's).
  | { kind: "rested"; rest: "short" | "long"; quote: string }
  | { kind: "elapsed"; hours: number; quote: string }
  // Somebody the record has elsewhere, told as in the scene
  // (presence-logic.ts).
  | PresentClaim
  // A check told other than it fell, and a question passed over
  // (story-faith-logic.ts).
  | FaithClaim;

// Which claims a piece of narration could contradict or trigger, from
// engine state alone. A kind the turn gives no ground truth for is never
// asked, and a read with nothing to ask is never made.
export type ReaderGate = {
  // The table keeps the narration guard on (game settings).
  guard: boolean;
  // This turn resolved an attack, so a hit or a miss can be checked.
  attacks: boolean;
  // A fight runs, so a hit or a miss on an enemy no tool touched this turn
  // can be caught as an attack the prose alone resolved.
  fight?: boolean;
  // A creature's hit points are known (this turn's results or the live
  // encounter), so a death or a drop can be checked.
  creatures: boolean;
  // A figure can be checked: this turn produced numbers, or a fight runs.
  numbers: boolean;
  // There is a party to cast a spell or be asked to roll.
  party: boolean;
  // The reply may still ask a roll the turn can make (not the last call,
  // and the reply does not already call request_roll).
  rollAsk: boolean;
  // No fight runs, and the one correction for a fight announced in prose
  // is unspent.
  fightStart: boolean;
  // A fight runs, and the one correction for a fight the prose ended with
  // no end_encounter behind it is unspent (issue 1316).
  fightEnd?: boolean;
  // A fight runs, and the one correction for a foe the prose took out of it
  // with no enemy_flees behind it is unspent.
  foesFlee?: boolean;
  // The passage holds a quoted line, so who speaks it can be stored with
  // the message.
  speech: boolean;
  // The turn rolled no damage yet, and the one correction for a blow landed
  // in prose is unspent.
  unrolled: boolean;
  // The passage may reach the table as narration, so a sentence where the
  // narrator talks to itself about its next steps can be kept off it.
  aside?: boolean;
  // A fight waits on a player's character whose turn this DM turn has not
  // ended, so prose that hands the turn on can end it (dm/claims.ts
  // turnOverFor).
  turnOver?: boolean;
  // A lasting companion whose conscience weighs deeds travels with the
  // party (issue 503), so a deed the narration shows unrecorded is noted.
  deeds?: boolean;
  // Relationships are tracked, so a romantic move or a kindness toward
  // someone tracked that nothing recorded can be caught (issue 641). Asked
  // only of a passage that names someone it could be about (claims.ts).
  bonds?: boolean;
  // No fight runs, the one correction for a deed the prose settled with no
  // check is unspent, and a call is left to roll it in: a sneak past watchers
  // or a climb the narration lets succeed or fail with no die (issue 1226).
  attempts?: boolean;
  // No fight runs, the map has a location, nothing moved the party this turn,
  // the one correction for an arrival told with no move is unspent, and a
  // call is left to make the move: the party reaching another place in the
  // prose alone, which the map never learns of (issue 1315).
  arrival?: boolean;
  // No fight runs, nothing moved the clock an hour this turn (take_rest,
  // pass_time, travel), the party has not just finished a rest, and the one
  // correction for time told with no clock is unspent: a night slept or an
  // afternoon waited in prose alone, which no sheet and no sky learns of.
  clock?: boolean;
  // Or something did pass an hour and more this turn, and the one correction
  // for days told over it is unspent (time-short-logic.ts): the hours the
  // passage tells, held to the clock's own.
  hours?: boolean;
  // No fight runs and a player posted or a check fell this exchange, so the
  // passage can be held to both (story-faith-logic.ts).
  faith?: boolean;
  // No fight runs and the passage names somebody the record has in another
  // place (presence-logic.ts).
  presence?: boolean;
};

// One read of a passage: the kinds it was asked and the claims that
// survived the checks. A kind it was not asked says nothing either way.
// unread: the reader failed on this part, so its claims are none for want
// of a reading, not because it claimed nothing (issue #460).
export type PartRead = { kinds: readonly ClaimKind[]; claims: readonly NarrationClaim[]; unread?: true };

export function claimKindsFor(gate: ReaderGate): ClaimKind[] {
  const kinds: ClaimKind[] = [];
  if (gate.guard && (gate.attacks || gate.fight)) {
    kinds.push("hit", "miss");
  }
  if (gate.guard && gate.creatures) {
    kinds.push("dies", "downed");
  }
  if ((gate.guard && gate.numbers) || gate.unrolled) {
    kinds.push("amount");
  }
  if (gate.guard && gate.party) {
    kinds.push("cast");
  }
  if (gate.fightStart) {
    kinds.push("fight_start");
  }
  if (gate.fightEnd) {
    kinds.push("fight_end");
  }
  if (gate.foesFlee) {
    kinds.push("flees");
  }
  if (gate.rollAsk && gate.party) {
    kinds.push("roll_ask");
  }
  if (gate.aside) {
    kinds.push("aside");
  }
  if (gate.speech) {
    kinds.push("speaker");
  }
  if (gate.turnOver) {
    kinds.push("turn_over");
  }
  if (gate.guard && gate.deeds) {
    kinds.push("deed");
  }
  if (gate.guard && gate.bonds) {
    kinds.push("bond");
  }
  if (gate.guard && gate.attempts && gate.party) {
    kinds.push("settled");
  }
  if (gate.arrival) {
    kinds.push("arrived");
  }
  if (gate.clock) {
    kinds.push("rested", "elapsed");
  } else if (gate.hours) {
    kinds.push("elapsed");
  }
  if (gate.presence) {
    kinds.push("present");
  }
  if (gate.faith) {
    kinds.push(...FAITH_KINDS);
  }
  return kinds;
}

const KIND_LINES: Record<Exclude<ClaimKind, "bond">, string> = {
  // Narrow on purpose: a claim here sends the narrator back to the dice, so
  // the ordinary and the unsettled are listed as no claim.
  settled: `{"kind":"settled","actor":PARTY_REF,"skill":"stealth"|"athletics"|"acrobatics"|"sleight_of_hand"|"attack"|"deception","quote":Q}: unlike a bare attempt, the narration says how it ends: something a party character tries that could go either way is done or has failed, now. Getting past, around or away from someone who could see or hear them, or hiding from them (stealth); climbing, jumping, swimming, breaking or forcing something (athletics); balancing or tumbling (acrobatics); picking a lock or a pocket, palming something, disarming a trap (sleight_of_hand). A lie, a forged paper or a disguise that someone in the scene who could doubt it takes as true, acts on or sees through (deception): "the crew takes her for their captain"; never a small untruth nothing hangs on. Striking, shooting, seizing by force or killing a person or creature that could fight back or get away, told as landed or missed (attack): "your blade opens the courier's throat"; never one already helpless, bound, asleep or down, a sparring blow, or an attack only threatened. "you", in any language, counts as that character. The ending is often told through the watchers or the place, not the try: "none of them turn to see you move", "ohne dass sie dich bemerken", "you pull yourself over the top". Also when the narration says the ending is still undecided ("your attempt to stay unseen has not yet resolved"): that is owed to a roll too. quote is those words. Never for: walking, talking, looking, waiting or anything else nothing could stop; a scene that stops before the try is made ("you creep toward the tent. What do you do?"); what anyone outside the party does.`,
  // Narrow on purpose too: a claim here sends the narrator back to move_party.
  // The place is often not named at all ("the other side", "the pasture beyond
  // the bridge"): the narrator of issue 1315 told the party crossing the brook
  // and standing at the blue bench, and the map kept them at the signpost.
  arrived: `{"kind":"arrived","place":"the place as the narration calls it","quote":Q}: the party (or the characters the narration follows) now stand somewhere other than the map location the message gives: they reach, enter, cross over to or arrive at another place, told as done now, even when the narration names it only by what is there ("you reach the other side", "you step out onto the pasture", "ihr erreicht die andere Seite"). quote is those words. Never for: moving within the map location (across a room, to a table, a door or a corner of the same place); setting out, being on the way, or stopping short; a place only seen, pointed at, planned, remembered or described from where they stand; someone outside the party going somewhere.`,
  // And these send it back to take_rest, pass_time or travel: a pause of
  // minutes is none, nor a rest only planned or broken off.
  rested: `{"kind":"rested","rest":"short"|"long","quote":Q}: the party (or the characters the narration follows) take a rest now, told as done or under way: a night's sleep, or 8 hours of sleep and quiet watch, is "long" ("you sleep until dawn", "ihr schlaft bis zum Morgen"); an hour or so of rest to catch breath, bind wounds or eat is "short". quote is those words. Never for: a breather of minutes; a rest proposed, planned, asked about or only begun ("you lay out your bedrolls. Who takes first watch?"); a rest broken off before it ends; waking from a rest told before this passage; someone outside the party resting.`,
  elapsed: `{"kind":"elapsed","hours":N,"quote":Q}: an hour or more of time passes now with no rest: the narration skips ahead or tells hours spent ("by nightfall", "the afternoon wears on as you search", "drei Stunden später", "the next morning"). hours is how many, your best estimate (a whole night 8, "the next morning" from evening 12, a day 24). quote is those words. Never for: minutes, moments or a while that is not plainly an hour; a rest (that is rested); time remembered, planned or only promised ("it will take a day"); the light or the hour described without time passing.`,
  // A blow stopped by a shield, armor or a parry is how a miss is told: read
  // as a hit, "the orc's axe slams into your shield" on a missed roll was
  // sent back as a contradiction, DeepSeek V4.1 Flash kept the shield in its
  // rewrite, and the guard cut the sentence, so the enemy's turn read as
  // nothing but the orc standing there (a solo player's report, 2026-12-19).
  hit: '{"kind":"hit","target":REF,"quote":Q}: an attack hits that creature: it wounds them or gets through to them. target is the creature struck, never the attacker. Never for a blow that a shield, armor, a parry or a dodge stops before it wounds ("the axe slams into your shield", "the blade skids off his breastplate"): that is a miss.',
  miss: '{"kind":"miss","target":REF,"quote":Q}: an attack aimed at that creature misses it, including a blow their shield, armor or parry stops before it wounds. target is the creature attacked, never the attacker: "an arrow from the bandit flies past Mira" and "the bandit\'s sword rings off Mira\'s shield" are misses on Mira, not on the bandit.',
  dies: '{"kind":"dies","target":REF,"quote":Q}: that creature dies, is killed, or is now a corpse.',
  downed: '{"kind":"downed","target":REF,"quote":Q}: that creature falls unconscious or drops.',
  amount: '{"kind":"amount","value":N,"of":"damage"|"healing","quote":Q}: a figure of damage or healing written in digits.',
  // spent is kept out of the template: shown in it, a small local model
  // tied a cast beside a spend to that spend, even a spell the narration
  // named, so the cast went unflagged (measured on the reader's test
  // cases; a hosted model read them the same either way).
  cast: '{"kind":"cast","caster":PARTY_REF,"spell":"English spell name","quote":Q}: a party character casts a spell now. Add "spent":SPENT_REF only when what the narration describes is really the effect of something that character spent this turn, as the message lists it under "Spent refs": a feature, an item or an action is no spell, whatever spell it looks like. Never for a spell the narration names or says is cast: that is a cast of its own, even beside a spend.',
  // An ambush told as story counts: gpt-oss-20b narrated goblins bursting
  // from the cliffs and closing in, with no start_encounter, and the reader
  // read no fight in it, so the fight began a turn late (2026-10-20). Words,
  // gestures, weapons drawn and fights between others stay out by name: a
  // claim here makes the model start an encounter (gpt-oss read a threat, an
  // ogre's jabbing finger and sparring guards as fights before they did).
  fight_start:
    '{"kind":"fight_start","quote":Q}: a fight begins now. Report it for any one of: a call to roll initiative; a stat-block style enemy roster (enemy counts with challenge ratings, a surprise field); hostile creatures attacking a party character now: an ambush springing on them, enemies charging, leaping or rushing at them, a blow struck or a shot loosed at one of them (the attack beginning is enough, landed or not). quote is the words of that attack or that call. Never for words, threats, demands, warnings or gestures, or weapons drawn or aimed with no attack made yet; a fight between others that no party character is in (sparring, a brawl across the room); a fight that might come, is told as past, or is over.',
  // Narrow on purpose, as fight_start is: a claim here sends the narrator
  // back to end_encounter or to tell the moment again with the fight still
  // on. A supervisor told the drill stopped and its sentinel powering down
  // while the board kept round 1 and the sentinel at full hit points (issue
  // 1316); a talk about stopping, or a foe dropping, is no such end.
  fight_end:
    '{"kind":"fight_end","quote":Q}: the fight the party is in is over now, though not every foe was beaten: it is called off or stopped (a drill, a spar or a test ended, a foe switched off or called back), both sides stand down, the foes give up, yield or flee together, or the party gets away. quote is the words that end it. Never for: a question, an offer or a talk about stopping ("Shall I end the drill?", "say the word and it stops"); a promise or a plan to stop later; a pause in which the fight is still on; one foe falling, dying or fleeing while others still fight; the last foe killed or knocked out (the server ends that fight itself); a fight between others the party is not in.',
  // The same for one foe: the board kept a goblin the story had run into the
  // trees, its turn still in the order and its token where it stood. Backing
  // off and falling are named as no such going.
  flees:
    '{"kind":"flees","target":REF,"quote":Q}: that creature leaves the fight now, alive: it runs off, escapes, slips away out of reach or sight, or teleports away. target is the one leaving; one claim for each that leaves. Never for: one that only backs off, falls back a few steps or takes cover and is still in the fight; one that falls, dies or is knocked out; one that only threatens, means or tries to run, or is stopped; a party character.',
  roll_ask:
    '{"kind":"roll_ask","character":PARTY_REF|"all","check":"skill"|"ability"|"save"|"initiative","skill":SKILL,"ability":"str"|"dex"|"con"|"int"|"wis"|"cha","dc":N,"quote":Q}: the narration asks a party character to roll now. skill only for a skill check; ability for a save or a bare ability check; dc only when stated.',
  // Narrow on purpose: a sentence it names is cut from the narration, so
  // everything that only sounds like an aside is listed as not one.
  aside:
    '{"kind":"aside","quote":Q}: the narrator steps out of the story to talk to itself about its own work: what it will do, check, look up or set up next, or the game\'s bookkeeping that work waits on ("The quay is not on the map yet.", "I\'ll check how the table records that first."). Unlike the other kinds it is not about what happens in the story. One claim per such sentence; quote is copied from that one sentence. Never for: any character\'s words, however they are written (quoted in any style, a letter, an inscription, a song, a voice in someone\'s head); an out-of-character answer to a player; a question or an offer to the players ("What do you do?", "Let me know if you search the boat."); the story itself, even told by a narrator who says "I" because the table asked for one.',
  turn_over:
    '{"kind":"turn_over","quote":Q}: the narration says the acting character\'s own turn is over now, or hands the turn to whoever acts next ("Your turn ends.", "It is now Bram\'s turn.", "The goblins act next."); in a player\'s words, that they end their turn ("...then I end my turn.", "That\'s my turn."). Never for: a question, whether about what they do next or about ending the turn ("Do you use your last step or end your turn here?"); an offer of what they could still do; a turn that ends only later or not yet ("Don\'t end my turn yet.", "Before I end my turn I cast Web."); an action or a bonus action taken on its own, such as an attack, a spell, Second Wind, a Dash or a Dodge, since movement and the rest of the turn can still follow it.',
  ...FAITH_LINES,
  present: PRESENT_LINE,
  deed: `{"kind":"deed","actor":PARTY_REF,"deed":DEED,"quote":Q}: a party character commits one of these deeds now. DEED is one of: murder_helpless (kills someone who cannot fight back: a prisoner, the bound, the surrendered, the sleeping), torture, theft_from_poor, necromancy (raises or commands the dead), desecration (of graves, the dead or a holy place), slaving (takes, sells or keeps slaves), cruelty, betrayal (of an ally), broke_word, mercy (spares a beaten foe who could be killed), laid_to_rest (buries or gives rites to the dead), freed_captives (sets prisoners, slaves or hostages free), upheld_law (hands a wrongdoer to the law instead of killing, freeing or selling them). Never for a threat, a plan, a deed someone else does, or killing an enemy who is still fighting.`,
  // The line's first words are enough to find it (speakerLines): copied whole,
  // who speaks was four fifths of all a reader wrote, and a reader writes at
  // the speed the table waits (epic run 2027-01-01: 82,071 characters in 372
  // claims).
  speaker:
    '{"kind":"speaker","ref":SPEAKER_REF,"quote":Q,"how":HOW}: the one claim about quoted dialogue, saying only who speaks a line of it; quote is the line\'s first six words or so, copied from inside its quotation marks, never the whole line. Only when the words around the line tie it to one listed person: a tag that names them or one of their other names, the person the narration is about just before or after it, or a word like "she" that points back to them. Leave the line out when its tag names nobody ("a guard calls", "you say"), when it answers the line before with no tag of its own, or when you would be guessing: a line left out stays the narrator\'s, and a line given to the wrong person is a mistake. One claim per quoted line. When those words name the speaker outright, with a name written with a capital, and that person has no speaker ref, give their name instead of a ref, copied as the narration writes it: {"kind":"speaker","name":NAME,"quote":Q,"how":HOW} ("...," says Tomas; Tomas the smith looks up. "..."). Never a name for someone the narration only describes ("a guard", "the cook", "the hooded figure"). HOW is exactly one of these eight words: plain, whisper, soft, shout, laugh, cry, angry, afraid. It is how the speaker sounds or feels as they say the line, by its tag or the sentence just before or after it, never by the line\'s own words. Most lines are plain: says, asks, says dryly, or nothing told about it. A line yelled is shout, one said chuckling is laugh, one murmured is soft, one said in tears or with a breaking voice is cry, one said shaking or pale is afraid, one said in fury is angry.',
};

// The plain English ways a player ends their turn, read only at an English
// table, beside the reader's turn_over claim on their words (dm/claims.ts
// readTurnEndInWords): gpt-oss-20b as the reader found "then I end my turn"
// in one reading and missed it in the next. A miss here costs what a table in
// any other language pays: the reader's reading alone.
// The apostrophe is either kind: a phone keyboard writes "That’s my turn";
// and "end turn" is the button's own words.
// "I'm done" and "that's all" close a turn only as a sentence of their own
// ("I'm done for", "that's all I've got" say something else): beside a
// turned-down attack ("No more attacks, I'm done.") they were asked again
// instead of ending it (issue 761).
export const ENGLISH_ENDS_TURN =
  /\b(?:end(?:s|ing)?|finish(?:es|ing)?) (?:(?:my|the|his|her|their) )?turn\b|\bthat['’]?s (?:it for )?my turn\b|\bmy turn is (?:over|done)\b|\b(?:i['’]?m|i am) (?:all )?(?:done|finished)(?: for (?:now|this turn|the turn))?(?=\s*(?:[.!;\n]|$))|\bthat(?:['’]?s| is) all(?: for (?:me|now|this turn))?(?=\s*(?:[.!;\n]|$))/gi;

// Words before the phrase, in its own clause, that say the turn is not ending
// now: "Don't end my turn yet" and "I'll tell you when I end my turn" ended it
// on the very words meant to keep it open, and a question only
// asks. A miss costs the same reader's reading as above.
const ENGLISH_NOT_YET = /\b(?:don['’]?t|do not|doesn['’]?t|does not|not|never|won['’]?t|will not|can['’]?t|cannot|before|when|whenever|until|till|once|if|unless|without|hold off|wait to)\b/i;

// A player who speaks of their character ("Vyrrath is done.", "Poppy is
// finished for this turn.") ends it as "I'm done" does, as a sentence of its
// own: the turn of a character a player plays ends only on their word (PR
// 1292), and the suites' own players said it so.
function namedDone(names: readonly string[]): RegExp | null {
  const named = names.map((name) => name.trim()).filter(Boolean);
  return named.length
    ? new RegExp(`${namesPattern(named, "u").source} is (?:all )?(?:done|finished)(?: for (?:now|this turn|the turn))?(?=\\s*(?:[.!;\\n]|$))`, "giu")
    : null;
}

// "Turn" as a movement, not the combat turn: "Grusha finishes the turn of the
// axe through the last of them" ended her turn with 30 feet still to walk
// (arc run 2026-12-26, F48), where the two rounds before, worded otherwise,
// had waited for her. A turn "of" something, or one made toward something,
// is the swing or the pivot.
const TURN_AS_MOTION = /^\s+(?:of|towards?)\b/i;

export function englishEndsTurn(text: string, names: readonly string[] = []): boolean {
  const named = namedDone(names);
  return [...text.matchAll(ENGLISH_ENDS_TURN), ...(named ? text.matchAll(named) : [])].some((match) => {
    const before = text.slice(0, match.index);
    const clause = before.slice(Math.max(...[".", "!", "?", ";", ",", "\n"].map((mark) => before.lastIndexOf(mark))) + 1);
    const after = text.slice(match.index + match[0].length);
    const asks = /^[^.!;\n]*\?/.test(after);
    const motion = /turn$/i.test(match[0]) && TURN_AS_MOTION.test(after);
    return !asks && !motion && !ENGLISH_NOT_YET.test(clause);
  });
}

// A player's English words that only declare what their character does: an
// action, a bonus action or a feature, with no word that ends the turn ("I
// use Second Wind as a bonus action."). The helper model read that line as
// the end of the fighter's turn, the enemies went, and the off-hand attack
// was never asked for (issue 966); the reader is told never to read an
// action taken on its own as one. A reader's turn_over claim on such a quote
// ends nothing. Words in another language, or an English phrasing the
// pattern above does not hold ("Over to the goblin."), stay the reader's.
const ENGLISH_DECLARES = /\b(?:i|i['’]ll|i will)\s+(?:(?:also|then|now|quickly)\s+)?(?:use|attack|cast|take|drink|dodge|dash|disengage|hide|help|shove|grapple|throw|swing|strike|stab|slash|shoot|fire|move|step|run|activate|draw|ready|heal|channel|rage|pray)\b|\bbonus action\b/i;
const ENGLISH_TURN_WORDS = /\b(?:turn|done|finish(?:ed|es)?|over|pass(?:es|ing)?|end(?:s|ed|ing)?|nothing (?:else|more)|that['’]?s (?:it|all))\b/i;

export function englishOnlyDeclares(quote: string): boolean {
  return ENGLISH_DECLARES.test(quote) && !ENGLISH_TURN_WORDS.test(quote);
}

// A player's English words that name the end of their turn only to keep it
// open or to ask about it ("Don't end my turn yet, I want to move after"):
// they answer for themselves, and the reader is not asked to read them again.
// A reader that reads the end in them costs the turn and its movement (issue
// 761).
export function englishKeepsTurn(text: string): boolean {
  return [...text.matchAll(ENGLISH_ENDS_TURN)].length > 0 && !englishEndsTurn(text);
}

// English words that tell the acting character the turn is theirs: "It is
// your turn.", "Jason, you're up.", "It's Jason's turn now." A reader's
// turn_over claim on such a quote hands nothing on: read as the end of the
// turn, the line that opens a fight ("Jason (12) > The Sentry (12). It is
// your turn.") ended the player's turn before they had taken it, twice in
// one session (issues 1099 and 1101). A clause that ends that turn ("Your
// turn ends.", "Your turn is over.") is still the hand-off it says. Read
// clause by clause, so "The sentry's turn is done; it is your turn." is the
// turn coming to them. Words in another language stay the reader's.
const OWN_TURN_ENDS = /\b(?:end(?:s|ed|ing)?|over|done|finish(?:ed|es)?|pass(?:es|ed)?|spent|up next)\b/i;

// The name is read at a word's edge by Unicode, in either form and with
// either apostrophe (text-logic.ts namesPattern): between two \b, which take
// "É", "Å" or "ñ" for a gap, "It's Émile's turn" was no such line and handed
// Émile's turn on. "Goes first" and "acts first" are "go first" and "act
// first" said of the character by name (audit 2026-12-06, C11).
const EDGE = { before: `(?<![${WORD_CHAR}])`, after: `(?![${WORD_CHAR}])` };

export function englishOwnTurn(quote: string, name: string): boolean {
  const who = name.trim() ? namesPattern([name.trim()], "u").source : "";
  const own = new RegExp(
    [
      `${EDGE.before}(?:your${who ? `|${who}['’]s` : ""})\\s+(?:[${WORD_CHAR}]+\\s+)?turn${EDGE.after}`,
      `${EDGE.before}(?:you['’]re|you are${who ? `|${who} is` : ""})\\s+up${EDGE.after}`,
      `${EDGE.before}(?:you${who ? `|${who}(?:['’]s)?` : ""})\\s+(?:go(?:es)?|acts?)\\s+first${EDGE.after}`,
    ].join("|"),
    "iu",
  );
  const clauses = quote.split(/[.!?;\n]+/).filter((clause) => own.test(clause));
  return clauses.length > 0 && clauses.every((clause) => !OWN_TURN_ENDS.test(clause));
}

// A passage's sentences, each with the marks that close it and any closing
// quotation mark after them.
const SENTENCE = /[^.!?;…？\n]+[.!?;…？]*["'”’»)\]]*/g;
const ASKED = /[?？]["'”’»)\]]*$/;

// Whether a quote stands only in questions: every sentence it spans is one
// the passage asks. A turn_over claim on such a quote ends nothing, in any
// language the table plays in: at an Italian table the GM asked "ti resta
// giusto un passo: lo usi o chiudi qui il turno?", the reader read the turn
// handed on, and the player lost the step they were being offered (issue
// 761).
export function quoteAsks(text: string, quote: string): boolean {
  const sentences = text.match(SENTENCE) ?? [];
  const pieces = (quote.match(SENTENCE) ?? []).map(squash).filter(Boolean);
  return (
    pieces.length > 0 &&
    pieces.every((piece) => {
      const holding = sentences.filter((sentence) => squash(sentence).includes(piece));
      return holding.length > 0 && holding.every((sentence) => ASKED.test(sentence.trim()));
    })
  );
}

// The reader's instructions. Every claim kind about the game is listed so the
// system prompt is the same on every call; the request says which kinds to
// use. Who speaks a line is listed only on a read that asks it: offered on
// every read, it made the other kinds' reads worse (measured on the reader's
// test cases, three runs with it and three without).
// A read that asks who speaks beside the other kinds is told to answer for
// every line: among the other kinds, a small local model let the rule
// against quoted dialogue win and named nobody (recorded narration, five
// languages). A read asking only who speaks is not: told the same, it
// guessed.
// A romantic move or a kindness (the bond kind, issue 641) is listed the same
// way, only on a read that asks it: "romance" at a table where romance is on,
// "kindness" where only the kindnesses are asked. Such a read also carries the
// players' words for it, and its moves are often made in a quoted line.
// A deed settled with no check (the settled kind, issue 1226) is listed the
// same way, only on a read that asks it, so every other read keeps the
// instructions it was measured with. So is an arrival with no move (the
// arrived kind, issue 1315), and a rest or time told with no clock (rested
// and elapsed), and somebody told where they are not (present).
export function readerSystem(
  skillIds: readonly string[],
  speakers: boolean,
  alongside = false,
  bonds: "romance" | "kindness" | null = null,
  attempts = false,
  arrivals = false,
  clock = false,
  faith: readonly FaithKind[] = [],
  presence = false,
): string {
  const kinds = CLAIM_KINDS.filter(
    (kind) =>
      (speakers || kind !== "speaker") &&
      (bonds !== null || kind !== "bond") &&
      (attempts || kind !== "settled") &&
      (arrivals || kind !== "arrived") &&
      (clock || (kind !== "rested" && kind !== "elapsed")) &&
      (presence || kind !== "present") &&
      (!(FAITH_KINDS as readonly string[]).includes(kind) || faith.includes(kind as FaithKind)),
  );
  const line = (kind: ClaimKind) => (kind === "bond" ? bondKindLine(bonds === "romance") : KIND_LINES[kind]);
  return `You read one passage of a tabletop RPG game master's narration and list what it states as happening now, as claims. You do not judge whether a claim is true: the game engine does that. The narration may be in any language; spell names in claims are the English SRD names (the narration may use its own language's name).

Answer with exactly one JSON object and nothing else: {"claims":[ ... ]}. Use only the claim kinds the message lists under "Ask"; with nothing to report, answer {"claims":[]}.

Claim kinds:
${kinds.map((kind) => `- ${line(kind)}`).join("\n")}
SKILL is one of: ${skillIds.join(", ")}.

Rules:
${
    bonds
      ? `- A passage headed "Player's words" holds what each player wrote this turn, after their character's name: it is read only for turn_over and bond, and there what the player says or does toward someone is a move their character makes now. Every other kind comes from the narration alone.`
      : `- A passage headed "Player's words" is asked only for turn_over: there the player's own word that their turn ends is the claim.`
  }
- In the narration, "you" is a party character: the one whose player wrote, or the only one when the party has one ("the guard's blade bites into you" is a hit on them). When the passage does not make clear which, leave a claim on "you" out.
- A claim only for what the narrator states as a fact happening now. Never for:
  - anything inside quoted dialogue, numbers included${bonds ? " (a bond excepted: a move or an answer made in words counts)" : ""};
  - what a character reports, boasts, swears or claims ("the innkeeper insists the boar was slain" is no death);
  - comparisons, metaphors and similes; hedged, possible, nearly-happening, hypothetical or negated statements ("the wyvern barely clings to life" is no death; "your blade would miss from here" and "it cannot reach him" are no miss);
  - attempts ("swings at", "strikes toward")${attempts ? ', except a settled claim: a party character\'s try whose ending the narration tells ("you slip past them unseen")' : ""};
  - events in the past ("yesterday's fireball");
  - a roll already made: a check or a save the narration gives a result or a number for ("her Insight check comes up 5", "ergibt nur 5") is no roll_ask;
  - a spell cast by anyone outside the party.
- target, caster${bonds ? ", by, to" : ""}${speakers ? ", character and ref are" : " and character are"} a ref copied exactly as the message lists it in quotes ("goblin", never "Goblin 1" or "goblin (Goblin 1)"). If the narration doesn't say which listed creature it means, leave the claim out.
- quote: copy the words from the narration exactly, a short span that contains the claim.
- A roll ask that names nobody: "all" when it addresses everyone; the only character when the party has one; otherwise leave it out.${
    speakers && alongside
      ? `
- speaker is the one kind that reads quoted dialogue${bonds ? " besides bond (a line that is a move or an answer gets both)" : ""}: give a speaker claim for every quoted line the words around it tie to a listed person, however many lines the passage has. Someone the narration describes who has no speaker ref (a sentry, a passer-by, "the cook") speaks their own lines: leave those out, even when a listed person is close by, unless the narration names them (then name, not ref).`
      : ""
  }`;
}

export type ReaderRefs = {
  // Creature keys with the name the engine prints.
  creatures: Array<{ ref: string; display: string }>;
  party: Array<{ ref: string; name: string }>;
  // Everyone who may speak a line, by ref, when speakers are asked.
  speakers: Array<{ ref: string; name: string; aliases?: readonly string[] }>;
  // What the party spent this turn, by ref, with who spent it.
  spent: Array<{ ref: string; name: string; by: string }>;
  // The tracked NPCs the passage names, by ref, when a bond is asked.
  people?: Array<{ ref: string; name: string }>;
  // Where the map has the party, when an arrival is asked.
  location?: string;
  // Whom the passage names and the record has elsewhere.
  absent?: ReadonlyArray<{ ref: string; name: string; place: string; words?: readonly string[] }>;
  // The checks and the questions the passage is held to, and what was told
  // before it (story-faith-logic.ts).
  checks?: readonly JudgedCheck[];
  questions?: readonly PostQuestion[];
  before?: string;
  // The party character "you" means, when one player wrote this turn: a
  // read for deeds alone at a table of two was told to leave a claim on an
  // unclear "you" out, and did (claims.ts readMissedDeeds).
  you?: { ref: string; name: string };
};

// A player's own words are read only for turn_over (claims.ts
// readTurnEndInWords), under their own heading. A read that asks a bond
// carries the players' words this exchange ahead of the narration (words):
// the flirt or the ask is usually theirs, and the answer the narration's.
export type RitualReadingHint = { casterId: string; spell: string };

export function renderReaderInput(
  kinds: readonly ClaimKind[],
  refs: ReaderRefs,
  text: string,
  heading: "Narration" | "Player's words" = "Narration",
  words = "",
  ritual?: RitualReadingHint,
): string {
  const creatures = refs.creatures.map((entry) => `"${entry.ref}" for ${entry.display}`).join(", ") || "(none)";
  const party = refs.party.map((entry) => `"${entry.ref}" for ${entry.name}`).join(", ") || "(none)";
  const speakers = kinds.includes("speaker")
    ? `\nSpeaker refs: ${refs.speakers.map((entry) => `"${entry.ref}" for ${entry.name}${entry.aliases?.length ? ` (also: ${entry.aliases.join(", ")})` : ""}`).join(", ") || "(none)"}`
    : "";
  const spent =
    kinds.includes("cast") && refs.spent.length
      ? `\nSpent refs: ${refs.spent.map((entry) => `"${entry.ref}" for ${entry.name} (${entry.by})`).join(", ")}`
      : "";
  const bond = kinds.includes("bond");
  const people = bond ? `\nPeople refs: ${(refs.people ?? []).map((entry) => `"${entry.ref}" for ${entry.name}`).join(", ") || "(none)"}` : "";
  const said = bond && words.trim() ? `Player's words:\n<<<\n${words}\n>>>\n\n` : "";
  const before = kinds.includes("question") ? renderBefore(refs.before ?? "") : "";
  const checks = `${kinds.includes("check") ? renderChecks(refs.checks ?? []) : ""}${kinds.includes("question") ? renderQuestions(refs.questions ?? []) : ""}`;
  const ritualHint = ritual && kinds.includes("cast")
    ? `\nRequested ritual: ${JSON.stringify(ritual)}. This request is not evidence. If the narration says this character actually completed the requested ritual or reports what it revealed, file a cast with this caster and English spell name, even if the narration only calls it “the ritual”. A promise, preparation, beginning, refusal, interruption, or hypothetical is not a cast. Quote the actual completion or result, not the request.`
    : "";
  const location = kinds.includes("arrived") && refs.location ? `\nMap location: ${JSON.stringify(refs.location)}` : "";
  const absent = kinds.includes("present") && refs.absent?.length ? renderAbsent(refs.absent) : "";
  const you = refs.you ? `\n"You" in the narration: "${refs.you.ref}" for ${refs.you.name}, whose player wrote this turn.` : "";
  return `Ask: ${kinds.join(", ")}\nCreature refs: ${creatures}\nParty refs: ${party}${spent}${speakers}${people}${location}${checks}${ritualHint}${you}\n\n${said}${before}${heading}:\n<<<\n${text}\n>>>${absent}`;
}

// The reply, read once at the boundary: a claim that is not shaped as its
// kind says is dropped, the others still count.
const quoteField = z.string().trim().min(1).max(600);
const claimSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["hit", "miss", "dies", "downed"]), target: z.string().min(1).max(120), quote: quoteField }),
  z.object({ kind: z.literal("amount"), value: z.number().int().min(0).max(999), of: z.enum(["damage", "healing"]), quote: quoteField }),
  z.object({
    kind: z.literal("cast"),
    caster: z.string().min(1).max(120),
    spell: z.string().min(1).max(120),
    // A model writes null for a field it leaves empty: that is no spend,
    // and the cast still counts.
    spent: z.string().max(20).nullable().optional(),
    quote: quoteField,
  }),
  z.object({ kind: z.literal("fight_start"), quote: quoteField }),
  z.object({ kind: z.literal("fight_end"), quote: quoteField }),
  z.object({ kind: z.literal("flees"), target: z.string().min(1).max(120), quote: quoteField }),
  z.object({
    kind: z.literal("roll_ask"),
    character: z.string().min(1).max(120),
    check: z.enum(ROLL_ASK_CHECKS),
    // A model writes null for a field it leaves empty: the ask still counts,
    // as if the field were left out (checkClaims).
    skill: z.string().max(40).nullable().optional(),
    ability: z.enum(ABILITIES).nullable().optional(),
    dc: z.number().int().min(1).max(40).nullable().optional(),
    quote: quoteField,
  }),
  z.object({ kind: z.literal("aside"), quote: quoteField }),
  z.object({ kind: z.literal("turn_over"), quote: quoteField }),
  // A ref for a listed person, or a name for someone the table does not list
  // yet (issue 1027). "plain", which the reader answers for most lines, and any
  // word that is no delivery cost the line its manner, never its speaker.
  z
    .object({ kind: z.literal("speaker"), ref: z.string().min(1).max(120).optional(), name: z.string().trim().min(1).max(60).optional(), quote: quoteField, how: z.enum(DELIVERIES).optional().catch(undefined) })
    .refine((claim) => Boolean(claim.ref || claim.name)),
  z.object({ kind: z.literal("deed"), actor: z.string().min(1).max(120), deed: z.enum(DEED_KINDS), quote: quoteField }),
  z.object({ kind: z.literal("bond"), move: z.enum(BOND_MOVES), by: z.string().min(1).max(120), to: z.string().min(1).max(120), quote: quoteField }),
  // A reader that had just written a companion's deed wrote this one's skill as
  // "deed" too, and lost a sneak and a climb in one reply; a lie it files under
  // what the liar did.
  z
    .object({ kind: z.literal("settled"), actor: z.string().min(1).max(120), skill: z.string().optional(), deed: z.string().optional(), quote: quoteField })
    .transform((claim) => {
      const by = textKey(claim.skill ?? claim.deed ?? "").replace(/[\s-]+/g, "_");
      return { kind: claim.kind, actor: claim.actor, skill: LIES.has(by) ? "deception" : by, quote: claim.quote };
    })
    .pipe(z.object({ kind: z.literal("settled"), actor: z.string(), skill: z.enum(SETTLED_BY), quote: z.string() })),
  // A model writes null for a place the narration does not name: the arrival
  // still counts, and the correction quotes the narration instead.
  z.object({ kind: z.literal("arrived"), place: z.string().trim().max(120).nullable().optional(), quote: quoteField }),
  z.object({ kind: z.literal("rested"), rest: z.enum(["short", "long"]), quote: quoteField }),
  z.object({ kind: z.literal("elapsed"), hours: z.coerce.number().positive().max(10000), quote: quoteField }),
  z.object({ kind: z.literal("present"), ref: z.string().min(1).max(120), as: z.enum(PRESENT_AS).catch("here"), quote: quoteField }),
  z.object({ kind: z.literal("check"), check: z.string().min(1).max(120), told: z.enum(TOLD_AS), quote: quoteField.optional().catch(undefined) }),
  z.object({ kind: z.literal("question"), question: z.string().min(1).max(120), answer: z.string().trim().min(1).max(600) }),
]);
const replySchema = z.object({ claims: z.array(z.unknown()).max(40) });

// The claims in a reply, fences and stray prose around its JSON object
// ignored; null when there is no such object.
export function parseReaderReply(raw: string): unknown[] | null {
  const reply = replySchema.safeParse(replyJsonObject(raw));
  return reply.success ? reply.data.claims : null;
}

// Quotes are compared with their quote marks, apostrophes, spacing and case
// folded, so a reader that straightens a curly quote still matches.
export function squash(text: string): string {
  return textKey(text.replace(/[“”«»„"]/g, '"').replace(/[‘’]/g, "'"));
}

export type ClaimContext = {
  kinds: readonly ClaimKind[];
  text: string;
  // outcomes.attacks keys, for a hit or a miss.
  attackRefs: ReadonlySet<string>;
  // outcomes.creatures keys, for a death or a drop.
  creatureRefs: ReadonlySet<string>;
  // Party character id to name.
  party: ReadonlyMap<string, string>;
  // In a running fight, a party fighter's ref (their sheet id, or the key the
  // guard gives them as a creature) to that key: a blow on one of the party
  // is checked like a blow on an enemy (issue 931).
  partyKeys?: ReadonlyMap<string, string>;
  // Every leveled spell the spell data knows, normalized (cantrips cost
  // nothing, so a cast of one proves nothing).
  leveledSpells: ReadonlySet<string>;
  normalizeSpell: (name: string) => string;
  skills: ReadonlySet<string>;
  // Spend ref to the party character id who spent it.
  spent: ReadonlyMap<string, string>;
  // Speaker ref to who it is: the people the passage names (namedSpeakers).
  speakers: ReadonlyMap<string, Speaker>;
  // For a bond (issue 641): the party's companions by id, the tracked NPCs
  // the passage names by ref, and the players' words the read carried, each
  // with the character whose player wrote them.
  companions?: ReadonlySet<string>;
  people?: ReadonlyMap<string, string>;
  words?: ReadonlyArray<{ characterId: string; name: string; text: string }>;
  // Where the map has the party, for an arrival (issue 1315).
  location?: string;
  // Whom the record has elsewhere, by id (presence-logic.ts).
  absent?: ReadonlyMap<string, string>;
  // What a check and a question are held to (story-faith-logic.ts).
  faith?: FaithContext;
};

// The people a passage names outside its quoted lines: the only ones the
// reader may say a line belongs to, so it never names someone the prose
// hides ("the hooded figure" stays nobody's), and the only ones its request
// lists. A word of a longer name counts only written as a name: "the pike"
// is a weapon, not Old Pike.
export function namedSpeakers(text: string, speakers: ReadonlyMap<string, Speaker>): Map<string, Speaker> {
  const prose = text.replace(QUOTE, " ");
  // Read against the whole list, as the lines themselves are (speech.ts
  // attributeSpeech): a word two listed names share stands for neither. Each
  // read alone, "Corl" in the prose named the tracked Corl and the plan's
  // "Ferryman Corl" both, the reader was offered the two and gave the line to
  // the one with no row, who was then registered as a second person (arc run
  // 2026-12-26, F207).
  const matchers = new Map(speakerMatchers([...speakers.values()]).map((matcher) => [matcher.speaker, matcher]));
  return new Map(
    [...speakers].filter(([, speaker]) => {
      const matcher = matchers.get(speaker);
      return matcher !== undefined && [...prose.matchAll(matcher.pattern)].some((found) => !matcher.short.has(textKey(found[0])) || /^\p{Lu}/u.test(found[0]));
    }),
  );
}

// The listed person a speaker claim names by name rather than by ref.
function listedNamed(speakers: ReadonlyMap<string, Speaker>, name: string): Speaker | undefined {
  return [...speakers.values()].find((speaker) => [speaker.name, ...(speaker.aliases ?? [])].some((known) => textKey(known) === textKey(name)));
}

// The quoted lines a speaker claim's quote comes from. A quote copied with
// the line's own quotation marks («…», as small local models do) stands for
// the words inside them. One line holds it: that line. Several do: the one
// that is the quote word for word, when there is one ("It is a ward," beside two longer
// lines that open on the same words; the claim was dropped, and the hero's
// line went to somebody else: arc run 2026-12-26, F206). None does: the
// halves of a line its tag splits, when the quote is those halves joined
// ("Two vials of healing draught," she says again, "and tinctures..."),
// which the reader copies as the one sentence it is. The first words of a line
// stand for all of it: the one line that opens on them, and, where its tag
// splits it, the halves that run on from it.
function speakerLines(text: string, quote: string): string[] {
  const [marked] = quote.trim().matchAll(QUOTE);
  const words = marked?.[0] === quote.trim() ? quotedText(marked) : quote;
  const quotes = [...text.matchAll(QUOTE)].map((match) => ({ line: quotedText(match), start: match.index, end: match.index + match[0].length }));
  const holding = [...new Set(quotes.map((entry) => entry.line).filter((line) => squash(line).includes(squash(words))))];
  const runsOn = (line: string) => {
    const lines = [line];
    for (let at = quotes.findIndex((entry) => entry.line === line); at + 1 < quotes.length && tagCarriesOn(text.slice(quotes[at].end, quotes[at + 1].start)); at += 1) {
      lines.push(quotes[at + 1].line);
    }
    return lines;
  };
  if (holding.length === 1) {
    return runsOn(holding[0]);
  }
  if (holding.length > 1) {
    const whole = holding.filter((line) => squash(line) === squash(words));
    const opening = holding.filter((line) => squash(line).startsWith(squash(words)));
    return whole.length === 1 ? whole : opening.length === 1 ? runsOn(opening[0]) : [];
  }
  for (let from = 0; from + 1 < quotes.length; from += 1) {
    let to = from;
    while (to + 1 < quotes.length && tagCarriesOn(text.slice(quotes[to].end, quotes[to + 1].start))) {
      to += 1;
      const halves = quotes.slice(from, to + 1).map((entry) => entry.line);
      if (squash(halves.join(" ")) === squash(words)) {
        return halves;
      }
    }
  }
  return [];
}

// The second person, in the table's languages: the reader is told that
// "you" is the only hero when the party has one, and gpt-oss-20b then wrote
// the settled claim's actor as "you" rather than that hero's ref (the
// narration of issue 1226, every read). Only a party of one is answered so.
const SECOND_PERSON = new Set(["you", "du", "dich", "tu", "toi", "vous", "tú", "usted"]);

function soleHeroAddressed(actor: string, party: ReadonlyMap<string, string>): string | null {
  return party.size === 1 && SECOND_PERSON.has(textKey(actor)) ? [...party.keys()][0] : null;
}

// Whether the quote gives the figure as experience points ("je 25
// Erfahrungspunkte", "40 XP", "30 points d'expérience"): a reward, never
// damage or healing. At a German table Qwen3.6-35B as the reader filed "Die
// Gruppe erhält je 25 Erfahrungspunkte" as 25 healing, no roll had healed 25,
// and the sentence was cut from the story (play test 2026-12-20). The words
// are the reward's name in the table languages and English, up to two words
// after the figure; a figure of harm in the same quote is still read.
const EXPERIENCE_WORDS = "(?:ep|xp|exp|px)(?!\\p{L})";
const EXPERIENCE_STEMS = "(?:erfahrung|experien|expérien)";
export function experienceFigure(quote: string, value: number): boolean {
  const after = new RegExp(`(?<!\\d)${value}\\s*(?:\\p{L}+['’]?\\s*){0,2}?(?:${EXPERIENCE_STEMS}|${EXPERIENCE_WORDS})`, "iu");
  return after.test(quote);
}

// Coin counted is a purse's, never a wound: "Es sind zehn Goldstücke" was
// read as ten damage or healing, and the party left while the narrator was
// sent back (play tests r18 D#7, r19 F#5, r22 J#4). A figure in digits is
// coin when a word for coin follows it within a word ("12 Münzen", "20 pièces
// d'or", "15 shiny coins"). One the prose spells out ("zehn") cannot be found
// in the quote, so there the quote must name coin and hold no word of harm or
// healing. A metal by itself counts only right after the figure, or closing
// the phrase: a golden blade may well strike for ten.
const COIN_NOUNS = [
  "(?:gold|silver|copper|platinum|electrum)\\s+(?:pieces?|coins?)(?!\\p{L})|coins?(?!\\p{L})",
  "(?:gold|silber|kupfer|platin|elektrum)?(?:stücke?n?(?!\\p{L})|münz)",
  "pièces?(?!\\p{L})|monedas?(?!\\p{L})|monet[ae](?!\\p{L})|moedas?(?!\\p{L})|peças?(?!\\p{L})",
  "(?:goud|zilver|koper)stuk|munt(?:en|stuk|je)|(?:guld|gull|sølv|silver|kobber|koppar)?(?:mønt|mynt|stykke)",
  "kolik|raha|érmé|érme|koin|keping|bonn|монет|червон|sikke",
].join("|");
const COIN_METALS = "gold|silver|copper|silber|kupfer|or|oro|plata|cobre|argento|ouro|goud|guld|gull|kulta|kultaa|arany|emas|óir|золот\\p{L}*|altın|gp|sp|cp|pp|gm|sm|km|po|mo|gs";
const HARM_STEMS =
  "schaden|treffer|trifft|treffen|getroffen|verletz|verwund|heil|damage|hit|strike|struck|bite|wound|heal|dégât|degat|bless|soin|soign|touch|daño|dano|herid|hiere|golpe|cura|dann[oi]|ferit|colpi|ferid|schade|gewond|raakt|genez|skade|skada|såre|sårar|ramme|træff|träff|läk|vahin|osuu|osum|paran|sebz|sérül|gyógy|talál|kerusakan|luka|sembuh|damáiste|gortaí|урон|ран[аеиуы]|ранит|леч|исцел|удар|hasar|yara|iyileş|vur|hp|tp|pv|pf|lp";
export function coinFigure(quote: string, value: number): boolean {
  const word = (body: string) => `(?<!\\p{L})(?:${body})`;
  if (new RegExp(`(?<!\\d)${value}(?!\\d)`, "u").test(quote)) {
    return new RegExp(`(?<!\\d)${value}\\s*(?:\\p{L}+['’]?\\s+)?${word(`${COIN_NOUNS}|(?:${COIN_METALS})(?![\\p{L}-])`)}`, "iu").test(quote);
  }
  return new RegExp(`${word(COIN_NOUNS)}|${word(COIN_METALS)}(?=\\s*(?:[.,;:!?]|$))`, "iu").test(quote) && !new RegExp(word(HARM_STEMS), "iu").test(quote);
}

// Whether the place an arrival names is the one the map already has: by its
// longer words, so an article or a part of the place makes no other place of
// it. A campaign's opening scene told "The ferry touches the Harrowmere
// wharf" with the map at "Harrowmere wharf"; the reader filed an arrival at
// "the Harrowmere wharf", the two texts differed by the article, and the
// first turn of the campaign was sent back for a move to where it stood (full
// arc run 2026-12-26). "The wharf" and "the wharf's far end" are the wharf
// too; "the far side" and "the bell chamber" are not.
const placeWords = (name: string) => squash(name).split(" ").filter((word) => word.length >= 4);
export function samePlace(place: string, location: string): boolean {
  if (squash(place) === squash(location)) {
    return true;
  }
  const named = placeWords(place);
  const here = placeWords(location);
  if (!named.length || !here.length) {
    return false;
  }
  return named.every((word) => here.includes(word)) || here.every((word) => named.includes(word));
}

// A place the narration only shows from where the party stands, or has them
// heading for, is no arrival: "The passage opens ahead into a wider, lower
// chamber, and the pulse is louder there", "beyond it is the bell chamber",
// "turning the boat toward the lake's centre" were each filed as one, and
// each sent a turn back to move_party for a room nobody had entered (the
// redraft after the last one lost a check's answer, same run). The reader is
// told so and files them anyway, so the quote is held to it here: words of
// sight or heading, in a sentence where nobody of the party moves. "They take
// it together, and the antechamber opens ahead of them" has them moving and
// stays an arrival. English phrasings; any other quote is the reader's alone.
const SEEN_OR_HEADED = /\bopens?\s+(?:up\s+)?ahead\b|\b(?:lies?|waits?|stands?|looms?)\s+ahead\b|\bbeyond\s+(?:it|them|that|this|the\s+\p{L}+)\s+(?:is|lies|stands|waits|opens)\b|\btowards?\b|\bin\s+the\s+distance\b|\bcomes?\s+into\s+(?:view|sight)\b|\bcan\s+(?:see|make\s+out)\b/iu;
const PARTY_MOVES = /\b(?:they|you|we|the\s+party|everyone|all\s+(?:two|three|four|five|six|seven|eight)(?:\s+of\s+them)?)\s+(?:all\s+|both\s+|then\s+|now\s+)?(?:take|go|walk|climb|step|cross|follow|descend|come|file|move|pass|wade|row|ride|reach|enter|arrive|emerge|push|head|make\s+(?:their|your|our)\s+way)s?\b/iu;

// `names`: the party's characters. A sentence that names one of them may be
// their arrival ("Grusha leads them toward the door and through it"), so the
// claim stays the reader's, as it was.
export function onlySeen(text: string, quote: string, names: readonly string[] = []): boolean {
  if (!SEEN_OR_HEADED.test(quote)) {
    return false;
  }
  const key = squash(quote);
  const holding = (text.match(/[^.!?\n]+[.!?]*/g) ?? []).filter((sentence) => squash(sentence).includes(key) || key.includes(squash(sentence)));
  const heroes = names.flatMap((name) => words(name).slice(0, 1)).filter((name) => name.length >= 3).map((name) => squash(name));
  const named = (sentence: string) => squash(sentence).split(" ").some((word) => heroes.includes(word));
  return !(holding.length ? holding : [quote]).some((sentence) => PARTY_MOVES.test(sentence) || named(sentence));
}

// The claims that may act: shaped as their kind, asked for, quoting the
// narration word for word, and naming only refs, spells, skills and
// abilities the engine knows. Anything else is dropped, so an invented
// claim never acts.
export function checkClaims(raw: readonly unknown[], context: ClaimContext): NarrationClaim[] {
  const text = squash(context.text);
  const asked = new Set(context.kinds);
  const kept: NarrationClaim[] = [];
  for (const entry of raw) {
    const parsed = claimSchema.safeParse(entry);
    if (!parsed.success) {
      continue;
    }
    const claim = parsed.data;
    // A question is answered in the passage or by nobody, and a check the
    // passage is silent on quotes nothing.
    const quote = squash((claim.kind === "question" ? "" : claim.quote) ?? "");
    const inNarration = text.includes(quote);
    // A bond may quote the players' words; every other kind the narration.
    // A speaker's quote is held to the passage's own quoted lines below
    // (speakerLines), where the halves of a line its tag splits may be
    // copied as the one sentence they are.
    if (!asked.has(claim.kind) || (!inNarration && claim.kind !== "bond" && claim.kind !== "speaker")) {
      continue;
    }
    switch (claim.kind) {
      case "hit":
      case "miss":
        // A blow on a creature the turn attacked is checked against the roll;
        // one on a creature of the fight that no tool touched is a blow the
        // prose alone resolved (engine-boundary.ts unrolledBlow).
        // A blow on one of the party is filed under the key their creature
        // ref carries, whichever of their refs the reader copied.
        {
          const target = context.partyKeys?.get(claim.target) ?? claim.target;
          if (context.attackRefs.has(target) || context.creatureRefs.has(target) || context.partyKeys?.has(target)) {
            kept.push({ ...claim, target });
          }
        }
        break;
      // Only a creature of the fight: the party leaves no fight this way.
      case "flees":
        if (context.creatureRefs.has(claim.target) && !context.partyKeys?.has(claim.target) && !quoteAsks(context.text, claim.quote)) {
          kept.push(claim);
        }
        break;
      case "dies":
      case "downed":
        // One of the party dropped in the telling is filed under their
        // creature key, as a blow on them is: the claim was thrown away, so
        // "Mira crumples, unconscious" stood with Mira at 30 of 30 hit
        // points (audit of 2026-12-06, A12; engine-boundary.ts ruleClaims
        // rules it against the sheet).
        // Someone brought to a knee is still up (claim-facts-logic.ts).
        if (claim.kind === "downed" && kneelsOnly(claim.quote)) {
          break;
        }
        if (context.creatureRefs.has(claim.target)) {
          kept.push(claim);
        } else if (context.partyKeys?.has(claim.target)) {
          kept.push({ ...claim, target: context.partyKeys.get(claim.target) as string });
        }
        break;
      case "amount":
        if (!experienceFigure(claim.quote, claim.value) && !coinFigure(claim.quote, claim.value) && !measureFigure(claim.quote, claim.value)) {
          kept.push(claim);
        }
        break;
      case "fight_start":
      case "aside":
        kept.push(claim);
        break;
      // A question about the turn only asks (quoteAsks), as one about
      // stopping the fight does.
      case "turn_over":
      case "fight_end":
        if (!quoteAsks(context.text, claim.quote) && !(claim.kind === "turn_over" && tellsWhatIsLeft(claim.quote))) {
          kept.push(claim);
        }
        break;
      case "cast": {
        const caster = context.party.get(claim.caster);
        // Tied to what its own caster spent, the cast is that spend, which
        // its tool already resolved. A tie to anyone else's spend, or to none
        // the turn made, excuses nothing.
        const paid = claim.spent ? context.spent.get(claim.spent) === claim.caster : false;
        if (caster && context.leveledSpells.has(context.normalizeSpell(claim.spell)) && !paid) {
          kept.push({ kind: "cast", caster, casterId: claim.caster, spell: claim.spell, quote: claim.quote });
        }
        break;
      }
      case "roll_ask": {
        if (claim.character !== "all" && !context.party.has(claim.character)) {
          break;
        }
        if (claim.check === "skill" && !(claim.skill && context.skills.has(claim.skill))) {
          break;
        }
        if ((claim.check === "ability" || claim.check === "save") && !claim.ability) {
          break;
        }
        // Only the fields the reader filled go on: a null DC would otherwise
        // reach request_roll as one (rolls.ts rollAsksFromClaims).
        const { skill, ability, dc, ...ask } = claim;
        kept.push({ ...ask, ...(skill ? { skill } : {}), ...(ability ? { ability } : {}), ...(dc ? { dc } : {}) });
        break;
      }
      case "deed": {
        // Only a party character's: what the engine can ask them about.
        const name = context.party.get(claim.actor);
        if (name) {
          kept.push({ kind: "deed", character: claim.actor, name, deed: claim.deed, quote: claim.quote });
        }
        break;
      }
      // A party character's, in words that only ask settle nothing.
      case "settled": {
        const actor = context.party.has(claim.actor) ? claim.actor : soleHeroAddressed(claim.actor, context.party);
        const name = actor ? context.party.get(actor) : undefined;
        if (actor && name && !quoteAsks(context.text, claim.quote)) {
          kept.push({ kind: "settled", character: actor, name, skill: claim.skill, quote: claim.quote });
        }
        break;
      }
      // Not the place the map already has, and not words that only ask
      // ("Do you cross to the pasture?").
      case "arrived": {
        const place = claim.place?.trim() ?? "";
        if (!quoteAsks(context.text, claim.quote) && !(place && context.location && samePlace(place, context.location)) && !onlySeen(context.text, claim.quote, [...context.party.values()])) {
          kept.push({ kind: "arrived", place, quote: claim.quote });
        }
        break;
      }
      // Somebody the message listed, in the narration's own words: a line of
      // theirs alone may be a letter's.
      case "present": {
        const name = context.absent?.get(claim.ref);
        const own = squash(claim.quote.replace(QUOTE, " "));
        if (name && /\p{L}/u.test(own) && !quoteAsks(context.text, claim.quote) && squash(context.text.replace(QUOTE, " ")).includes(own)) {
          kept.push({ kind: "present", id: claim.ref, name, as: claim.as, quote: claim.quote });
        }
        break;
      }
      // Words that only ask ("Do you rest here for the night?") pass no time,
      // and nor does less than an hour: the reader is told to leave minutes
      // out, and a stray "half an hour" is not worth a correction.
      case "rested":
        if (!quoteAsks(context.text, claim.quote)) {
          kept.push({ kind: "rested", rest: claim.rest, quote: claim.quote });
        }
        break;
      case "elapsed":
        if (claim.hours >= 1 && !quoteAsks(context.text, claim.quote) && !(claim.hours <= 1 && withinTheHour(claim.quote))) {
          kept.push({ kind: "elapsed", hours: Math.round(claim.hours), quote: claim.quote });
        }
        break;
      case "bond": {
        const said = (context.words ?? []).find((entry) => squash(entry.text).includes(quote) || squash(`${entry.name}: ${entry.text}`).includes(quote));
        const read = bondClaim(
          claim,
          { party: context.party, companions: context.companions ?? new Set(), people: context.people ?? new Map() },
          { narration: inNarration, said: said?.characterId ?? null },
        );
        if (read) {
          kept.push(read);
        }
        break;
      }
      case "speaker": {
        // A name the passage gives a listed person stands for their ref; any
        // other name is only proposed, and the prose must confirm it before
        // the line is theirs (speech.ts confirmedNewcomer).
        const named = claim.name ? listedNamed(context.speakers, claim.name) : undefined;
        const speaker = (claim.ref ? context.speakers.get(claim.ref) : undefined) ?? named;
        const proposed: Speaker | undefined = !speaker && claim.name && !claim.ref ? { kind: "npc", id: "", name: claim.name, proposed: true } : undefined;
        for (const line of speaker || proposed ? speakerLines(context.text, claim.quote) : []) {
          // The second half of a line its tag splits comes with the first.
          if (kept.some((entry) => entry.kind === "speaker" && entry.line === line && speaker !== undefined && entry.speaker === speaker)) {
            continue;
          }
          kept.push({ kind: "speaker", line, speaker: (speaker ?? proposed) as Speaker, ...(claim.how ? { how: claim.how } : {}) });
        }
        break;
      }
      case "check":
      case "question": {
        const held = context.faith && !(claim.kind === "check" && quoteAsks(context.text, claim.quote ?? "")) ? faithClaim(claim, context.text, inNarration, context.faith) : null;
        if (held) {
          kept.push(held);
        }
        break;
      }
    }
  }
  return kept;
}

// A short ref in place of a record's id, for the request and back: an id costs
// a reader some twenty tokens each time it is written, and a passage with four
// speakers wrote a dozen of them. `h1` for a hero, `v1` for anyone else who
// speaks. A claim that gives the id itself is read as before.
const REF_FIELDS = ["target", "caster", "character", "actor", "by", "to", "ref"] as const;
export function shortRefs(party: Iterable<string>, speakers: Iterable<string>): { of: (id: string) => string; expand: (raw: readonly unknown[]) => unknown[] } {
  const short = new Map<string, string>();
  for (const id of party) {
    short.set(id, `h${short.size + 1}`);
  }
  let voices = 0;
  for (const id of speakers) {
    if (!short.has(id)) {
      short.set(id, `v${(voices += 1)}`);
    }
  }
  const long = new Map([...short].map(([id, ref]) => [ref, id]));
  return {
    of: (id) => short.get(id) ?? id,
    expand: (raw) =>
      raw.map((entry) => {
        if (!entry || typeof entry !== "object") {
          return entry;
        }
        const claim = entry as Record<string, unknown>;
        const named = REF_FIELDS.flatMap((field) => (typeof claim[field] === "string" && long.has(claim[field]) ? [[field, long.get(claim[field])] as const] : []));
        return named.length ? { ...claim, ...Object.fromEntries(named) } : entry;
      }),
  };
}

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

// The passage with every sentence that holds one of the quotes cut out: how
// a roll asked in words (rolls.ts rollAsksFromClaims) and the narrator's
// asides leave the narration. A sentence runs to its end mark or the end of
// its line; a quote that runs over several sentences cuts each of them.
//
// A line of speech keeps its marks whole (fork PR 1019, 2026-11-17): the
// closing mark right after a sentence's end belongs to that sentence, so
// cutting «Tienila tu.» or “Keep it.” no longer leaves a lone » or ” on the
// page, and cutting the sentence after a quote no longer takes its closing
// mark with it. A cut sentence that opens or closes a speech whose other
// sentences stay leaves its mark behind for them (quote-logic.ts
// speechMarkLeft and withoutCutSentences, shared with the turn's tidy).
// A sentence takes the closing mark right after its stop: a German line's “
// only when nothing stands between ("Gut.“"), since after a space it opens
// the next English line, and the « of a line set »…« the same way, since
// after a space it opens a French one. A » with a word straight after it
// opens such a line and is the next sentence's.
const CUT_SENTENCE = /[^.!?\n]+[.!?]*(?:["“«]|[ \t\u00a0\u202f]?[”»](?![\p{L}\p{N}]))?/gu;

export function withoutSentences(text: string, quotes: readonly string[]): string {
  if (!text || !quotes.length) {
    return text;
  }
  // Where each cut sentence starts, where it ends, and the speech mark it
  // leaves for the sentences of its speech that stay (quote-logic.ts).
  const removals = new Map<number, SentenceCut>();
  const sentences = cutPieces(text, CUT_SENTENCE);
  const cut = (quote: string) => {
    const sentence = sentences.find((match) => squash(match.text).includes(quote));
    if (!sentence) {
      return false;
    }
    // Swallow trailing bold markers so no orphan ** litters the narration
    // (leading ones sit inside the sentence match already).
    let end = sentence.index + sentence.text.length;
    if (text.slice(end, end + 2) === "**") {
      end += 2;
    }
    // And the closers of a bracket the sentence left open: a sentence stops at
    // its full stop, so cutting "*(I'll set the hour first.)*" left ")*" in the
    // story (issue 744). One opened in a sentence that stays keeps its closers.
    if (count(sentence.text, /[([]/g) > count(sentence.text, /[)\]]/g)) {
      end += /^[)\]]+[*_]*/.exec(text.slice(end))?.[0].length ?? 0;
    }
    removals.set(sentence.index, { end, ...speechMarkLeft(sentence.text) });
    return true;
  };
  for (const quote of quotes) {
    if (!cut(squash(quote))) {
      for (const piece of quote.match(/[^.!?\n]+[.!?]*/g) ?? []) {
        if (squash(piece)) {
          cut(squash(piece));
        }
      }
    }
  }
  return withoutCutSentences(text, removals)
    .replace(/(^|\s)\*\*(\s|$)/g, "$1$2")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const sentenceCount = (text: string) => (text.match(/[^.!?\n]+[.!?]*/g) ?? []).filter((piece) => words(piece).length > 0).length;

// The parts with the sentences the quotes name cut out, as far as enough of
// the story is left (enoughLeft). A quote that runs over several sentences
// names a hand-off only in its last one, so when cutting all of them takes
// the answer, only each such quote's last sentence goes. When even that
// leaves too little, the narration stays whole, unless it was a single
// sentence to begin with: then it is the hand-off and nothing else. Null
// when nothing is cut.
export function cutKeepingEnough(parts: readonly string[], quotes: readonly string[]): { parts: string[]; how: "all" | "last" | "whole" } | null {
  const wanted = quotes.filter((quote) => squash(quote));
  if (!wanted.length) {
    return null;
  }
  const before = parts.join("\n\n").trim();
  const cutWith = (cuts: readonly string[]) => parts.map((part) => withoutSentences(part, cuts).trim()).filter(Boolean);
  const all = cutWith(wanted);
  if (all.join("\n\n") === before) {
    return null;
  }
  if (enoughLeft(before, all.join("\n\n"))) {
    return { parts: all, how: "all" };
  }
  const last = wanted.map((quote) => (quote.match(/[^.!?\n]+[.!?]*/g) ?? []).filter((piece) => squash(piece)).at(-1) ?? quote);
  const trailing = cutWith(last);
  if (trailing.join("\n\n") !== before && enoughLeft(before, trailing.join("\n\n"))) {
    return { parts: trailing, how: "last" };
  }
  return sentenceCount(before) <= 1 ? { parts: all, how: "all" } : { parts: [...parts], how: "whole" };
}

// A reply's prose with the narrator's asides cut out, by the reader's aside
// claims; empty when no word of the story is left (a stray quote mark or
// bold marker is not one), which is how a reply that was only the model's
// plan reads.
// What a small model writes about the turn rather than in it, found without
// the reader (Gemma4 e4b's reader, the same small model, quoted none of it):
// its own input format echoed back ("Bram | attempt to ask the merchant..."),
// a table note copied out, and sentences about tool calls and corrections
// ("I will correct this by calling the necessary tool to resolve the attack
// properly"), and about the story arc in plain words ("The current beat is
// complete.", issue 941). The phrasings are English, read only at an English table; the
// reader's asides cover every language. A sentence holding a quotation is
// speech and is never taken.
const ENGLISH_META_SENTENCE =
  /\btool[ -]?calls?\b|\b(?:the|this|a) tool'?s? (?:output|result)s?\b|\bcalling the (?:necessary |right |appropriate |correct )?tools?\b|\bnarrate the results?\b|\bunwarranted assumption\b|\bmy (?:previous|last|earlier) (?:response|reply|narration|message)\b|\bstory beats?\b|\b(?:the|this) (?:current |active |next )?beat is (?:now )?(?:complete|completed|done|finished)\b/i;
const ECHOED_LINE = /^[ \t]*(?:\[[^\]\n]{1,80}\|\s*attempt\][^\n]*|[^\n|[\]]{1,60}\s\|\s*attempt\b[^\n]*|\[Table note\][^\n]*)$/gim;
// The board squares a small model (Qwen3.5 9B) copied into the story,
// "(7,13)": the board shows them; the prose never needs them. The turn order
// it recited beside them goes by the fight's own names when the table reads
// the turn (narration-tidy-logic.ts withoutCombatBookkeeping).
const GRID_SQUARE = /\(\s*\d{1,3}\s*,\s*\d{1,3}\s*\)/;

export function metaQuotes(text: string, language: TableLanguage): string[] {
  const quotes = [...text.matchAll(ECHOED_LINE)].map((match) => match[0].trim());
  for (const match of text.matchAll(/[^.!?\n]+[.!?]*/g)) {
    // The story arc's markers go at every table, quoted or not: no one in a
    // story says "[NOW]" (tool-text.ts ARC_MARKER, issue 941).
    if (ARC_MARKER.test(match[0]) || (((language === "english" && ENGLISH_META_SENTENCE.test(match[0])) || GRID_SQUARE.test(match[0])) && !/["\u201c\u201d\u00ab\u00bb]/.test(match[0]))) {
      quotes.push(match[0].trim());
    }
  }
  return quotes.filter(Boolean);
}

// The rests and hours a reroll's take or a continuation tells over a turn
// that moved no clock (renarrate.ts, continue-scene.ts): told with no tools,
// they rest no one and move no hour, so they are cut as an aside is. A take
// that was only that adds nothing.
export function withoutUntoldTime(text: string, claims: readonly NarrationClaim[]): string {
  const quotes = claims.flatMap((claim) => (claim.kind === "rested" || claim.kind === "elapsed" ? [claim.quote] : []));
  if (!quotes.length) {
    return text;
  }
  const kept = withoutSentences(text, quotes).trim();
  return words(kept).length ? kept : "";
}

export function withoutAsides(text: string, claims: readonly NarrationClaim[], language: TableLanguage): string {
  const meta = metaQuotes(text, language);
  const read = claims.flatMap((claim) => (claim.kind === "aside" && !insideSpeech(text, claim.quote) ? [claim.quote] : []));
  const asides = read.length && takesTheStory(text, [...read, ...meta]) ? [] : read;
  const quotes = [...asides, ...meta];
  if (!quotes.length) {
    return words(text).length ? text : "";
  }
  const kept = withoutSentences(text, quotes);
  return words(kept).length ? kept : "";
}

// The words outside quoted speech, the story a narrator tells around it.
const outsideSpeech = (text: string) => words(text.replace(QUOTE, " "));

// Whether the reader's asides would take the story itself: the reply holds a
// character's quoted words, the asides cut at least two sentences of the
// narration around them, and they leave at most a quarter of its words (a
// speech tag such as "fragt er"). A plan is no scene and quotes no one, so a
// reply that is only the model's plan still empties, and a planning line
// beside a speech is still one sentence cut. Qwen3.6-35B's reader, asked
// for asides alone after a rewrite, marked every sentence of a scene with
// dialogue as one, and the table read only a stray „Du...“ or a single line
// of speech (play-test 2026-12-19); the prompt says never the story itself,
// and this holds it to that.
function takesTheStory(text: string, quotes: readonly string[]): boolean {
  if (!hasQuote(text)) {
    return false;
  }
  const kept = withoutSentences(text, quotes);
  const keptKey = squash(kept);
  const told = [...text.matchAll(CUT_SENTENCE)].filter((sentence) => !QUOTE_OPEN.test(sentence[0]) && outsideSpeech(sentence[0]).length);
  const cut = told.filter((sentence) => !keptKey.includes(squash(sentence[0])));
  return cut.length >= 2 && outsideSpeech(kept).length * 4 <= outsideSpeech(text).length;
}

const hasQuote = (text: string) => [...text.matchAll(QUOTE)].length > 0;

// Whether a reader's aside is a character's words: it lies within one quoted
// line. The prompt says an aside is never any character's words, and a cut
// there leaves the line's marks orphaned: Qwen3.6-35B quoted a sparring
// captain's "Aber das war mein Zug im letzten Round. Du bist dran." as an
// aside, and the table read „„Nicht schlecht“, brummt er.“ (play-test
// 2026-12-19). The fixed meta patterns already skip quoted sentences.
function insideSpeech(text: string, quote: string): boolean {
  const key = squash(quote);
  return Boolean(key) && [...text.matchAll(QUOTE)].some((match) => squash(match[0]).includes(key));
}

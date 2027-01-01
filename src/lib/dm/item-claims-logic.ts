// Things and money the story moved with no tool behind them (issue 1097). A
// player handed an NPC one of their ten rations, the narrator wrote her
// taking it, called no tool, and the sheet still showed ten; a turn earlier
// the same narrator pressed a ledger into the hero's hands that never reached
// the pack. The engine boundary names gold and inventory as the server's
// (engine-boundary.ts), and nothing checked it: a spell, a blow and a fight
// told in prose alone were each caught, a hand-off was not.
//
// One read of the exchange finds the hand-offs (src/lib/dm/item-read-logic.ts),
// and this module holds the three rulings on what it found, all from the
// engine's own state:
//   - which moves a call of this turn already recorded (unrecordedItems);
//   - which of the rest the engine carries out itself (engineItemCall): only
//     a thing a character's own player said they hand over or use, that the
//     narration then shows happening, from a line their sheet holds. The
//     player decided it and the narrator agreed; nothing is invented;
//   - what is left, which is the narrator's to settle: it is sent back once
//     to its tools (unrecordedItemsPrompt), and what is still open when the
//     turn ends is a note it reads next turn (itemNote).
// A thing the world gives or takes is never moved by the engine alone: only
// the narrator knows whether the ledger was taken or only held out.
//
// Pure: the reply, the turn's calls and the players' words in, the claims,
// the calls and the texts out. src/lib/dm/item-claims.ts is its database
// half.

import { stemmerWords, stems, stopWordsFor } from "../language/language.ts";
import { containsPhrase, textKey, words } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { coinMove, formatPrice } from "../srd/currency.ts";
import { baseName, lineNamed } from "../srd/item-row.ts";
import { hasItemTag, itemRow, type TaggedItem } from "../srd/item-tags.ts";
import { FACT_MAX_CHARS } from "./fact-logic.ts";
import type { ItemClaim } from "./item-read-logic.ts";
import { declaringWords } from "./player-word-logic.ts";
import { beatSpec } from "./relationship-logic.ts";
import type { ToolError } from "./tool-errors.ts";

// One call of the turn, as the turn reads its own calls (turn.ts turnCalls):
// under the name and the argument names the engine reads now.
export type ItemCall = { name: string; args: Record<string, unknown>; result: Record<string, unknown> | null };

// What one call moved for one character. `who` is "*" for a call that moves
// things for the whole party (a hoard rolled and split, a night's rations).
// `item` is absent for a move that names nothing: out, the food and drink a
// rest or the road eats; in, whatever downtime finished.
// `copper`: how much coin a call moved, where the call itself says (a
// purchase prices its own goods, a hoard is rolled).
type ItemMove = { who: string; way: "in" | "out"; money: boolean; item?: string; copper?: number };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

// The items a call names: grant_item and purchase list theirs, the rest name
// one.
function namedItems(args: Record<string, unknown>): string[] {
  const listed = Array.isArray(args.items) ? args.items.flatMap((entry) => (entry && typeof entry === "object" ? [text((entry as Record<string, unknown>).item)] : [])) : [];
  return [...listed, text(args.item)].filter(Boolean);
}

// The tools that eat or grant without naming what: a rest and the road eat
// the day's rations, downtime hands over what it finished. That is all they
// answer for. They used to answer every thing gained, given or used in the
// turn, so a letter handed over and a potion drunk in the telling of a
// journey were never asked about (audit of 2026-12-06, A8).
const EATS = new Set(["take_rest", "travel", "pass_time", "downtime"]);

// What such a call eats: food and drink, by what the item is
// (src/lib/srd/item-tags.ts), never by words in its name.
export function isProvision(item: TaggedItem): boolean {
  return hasItemTag(item, "food") || hasItemTag(item, "water");
}

// Whether a claim's thing is food or drink. By its name's row here; a caller
// that holds the sheets reads the carried line itself, which may say so in
// tags where its name is the table's own (item-claims.ts openItems).
export type Eaten = (claim: ItemClaim) => boolean;
const eatenByName: Eaten = (claim) => isProvision({ name: claim.item });

// Everything the turn's calls moved. A call the engine turned down moved
// nothing; one still waiting on its answer (a card in a player's hand) counts
// as made.
export function itemMoves(calls: readonly ItemCall[]): ItemMove[] {
  const moves: ItemMove[] = [];
  for (const call of calls) {
    if (call.result && "error" in call.result) {
      continue;
    }
    const who = text(call.args.characterId);
    const things = (way: "in" | "out", to = who) => {
      for (const item of namedItems(call.args)) {
        moves.push({ who: to, way, money: false, item });
      }
    };
    switch (call.name) {
      case "grant_item":
        things("in");
        break;
      case "remove_item":
      case "use_item":
        things("out");
        break;
      case "handle_item":
        if (call.args.action === "drop") {
          things("out");
        } else if (call.args.action === "pick_up") {
          things("in");
        } else if (call.args.action === "hand") {
          things("out");
          things("in", text(call.args.toCharacterId));
        }
        break;
      case "purchase": {
        const selling = call.args.action === "sell";
        things(selling ? "out" : "in");
        moves.push({ who, way: selling ? "in" : "out", money: true });
        break;
      }
      case "modify_gold": {
        const move = coinMove(call.args.delta, call.args.coins);
        if ("copper" in move && move.copper !== 0) {
          moves.push({ who, way: move.copper > 0 ? "in" : "out", money: true, copper: Math.abs(move.copper) });
        }
        break;
      }
      case "party_award": {
        const ids = Array.isArray(call.args.characterIds) ? call.args.characterIds.map(text).filter(Boolean) : [];
        const gold = Number(call.args.gold) || 0;
        for (const id of gold ? ids : []) {
          moves.push({ who: id, way: gold > 0 ? "in" : "out", money: true });
        }
        if (text(call.args.item) && ids[0]) {
          moves.push({ who: ids[0], way: "in", money: false, item: text(call.args.item) });
        }
        break;
      }
      case "roll_treasure":
        moves.push({ who: "*", way: "in", money: true });
        break;
      // The party's shared pack and purse (party-tools.ts): what a character
      // stows or deposits leaves them, what they take or withdraw reaches
      // them. Left out, twenty gold drawn from the party's purse and told
      // was a gain no call had recorded: the narrator was sent back for it,
      // and on a turn's last call the server would credit it a second time
      // (settleItemClaims foundCoin).
      case "party_stash":
        if (call.args.do === "stow" || call.args.do === "take") {
          things(call.args.do === "take" ? "in" : "out");
        } else if (call.args.do === "deposit" || call.args.do === "withdraw") {
          moves.push({ who, way: call.args.do === "withdraw" ? "in" : "out", money: true });
        }
        break;
      default:
        if (EATS.has(call.name)) {
          moves.push({ who: "*", way: "out", money: false });
          if (call.name === "downtime") {
            moves.push({ who: "*", way: "in", money: false });
          }
        }
    }
  }
  return moves;
}

// Whether a call's item is the carried line the claim names: the line's own
// name, or the name without its trailing note, which is how a tool sends it
// ("Rations" for "Rations (1 day)"). Whole names only (item-row.ts lineNamed).
function sameLine(line: string, sent: string): boolean {
  return lineNamed([{ name: line }], sent) >= 0 || lineNamed([{ name: sent }], line) >= 0;
}

// The claims no call of the turn recorded, each once. A thing that left a
// pack is recorded by a call that took that line from that character; money
// by a call that moved their coin the same way; food or drink used, by a rest
// or a journey too (it names none of what it eats); a thing gained by a call that
// gave them something, the one of the same name first and any other after it
// (the narrator's "soot-stained ledger" is granted as a "Charred Ledger"),
// each call answering one gain.
export function unrecordedItems(claims: readonly ItemClaim[], calls: readonly ItemCall[], eaten: Eaten = eatenByName, told: { text: string; language: TableLanguage } | null = null): ItemClaim[] {
  const moves = itemMoves(calls);
  const mine = (move: ItemMove, claim: ItemClaim) => move.who === "*" || move.who === claim.character;
  const spent = new Set<ItemMove>();
  const seen = new Set<string>();
  const open: ItemClaim[] = [];
  // Named gains take their calls first, so a nameless match never spends the
  // call another claim names.
  // A grant under another name answers a gain the story tells in its own
  // words, unless the story names that granted thing as well: Fen took a brass
  // whistle and a chalk tally, one grant_item gave the whistle, and it passed
  // for the tally too (epic run 2027-01-01, #38).
  const isAnother = (item: string, claim: ItemClaim) => {
    const granted = told ? stems(item, told.language) : [];
    const said = new Set(told ? stems(told.text, told.language) : []);
    return granted.length > 0 && granted.every((stem) => said.has(stem)) && !stems(claim.item, told?.language ?? "english").some((stem) => granted.includes(stem));
  };
  const gainOf = (claim: ItemClaim, named: boolean) =>
    moves.find((move) => !spent.has(move) && move.way === "in" && !move.money && mine(move, claim) && (move.item === undefined || (named ? textKey(move.item) === textKey(claim.item) : !isAnother(move.item, claim))));
  const unique = claims.filter((claim) => {
    const key = `${claim.character}|${claim.change === "gains" ? "in" : "out"}|${textKey(claim.item)}`;
    return seen.has(key) ? false : Boolean(seen.add(key));
  });
  const gains = unique.filter((claim) => claim.change === "gains" && claim.copper === undefined);
  const recorded = new Set<ItemClaim>();
  for (const named of [true, false]) {
    for (const claim of gains.filter((entry) => !recorded.has(entry))) {
      const move = gainOf(claim, named);
      if (move) {
        recorded.add(claim);
        // A move of anything (downtime's finished work) answers every gain.
        if (move.item !== undefined) {
          spent.add(move);
        }
      }
    }
  }
  for (const claim of unique) {
    const way = claim.change === "gains" ? "in" : "out";
    if (claim.copper !== undefined) {
      const coin = moves.filter((move) => move.money && move.way === way && mine(move, claim));
      if (!coin.length) {
        open.push(claim);
      } else {
        const short = told ? shortGain(claim, coin, unique, told) : null;
        if (short !== null) {
          open.push({ ...claim, moved: short });
        }
      }
    } else if (claim.change === "gains") {
      if (!recorded.has(claim)) {
        open.push(claim);
      }
    } else if (!moves.some((move) => move.way === "out" && !move.money && mine(move, claim) && (move.item === undefined ? claim.change === "uses" && eaten(claim) : sameLine(claim.item, move.item)))) {
      open.push(claim);
    }
  }
  return open;
}

// Coin told as gained above what the turn's calls moved (arc run 2026-12-26,
// F113: "a purse of coins, thirty-eight gold pieces", and modify_gold gave
// 28). The read had it right ("38 gp"); the claim was called recorded because
// coin had moved the same way, whatever the amount. The copper the calls did
// move, when the claim is such a shortfall; null otherwise.
//
// Held to what is certain, so a correct turn is never sent back:
//   - one coin gain read for the character, in one coin ("38 gp"), and every
//     call that paid them says how much (a hoard rolled or a sale does not);
//   - the amount told is written in the narration, in digits or in words,
//     and the amount moved is not. "Fifty gold a head, half now: twenty-five
//     each" tells the 25 that moved, and is no shortfall whatever a reader
//     makes of the fifty.
function shortGain(claim: ItemClaim, coin: readonly ItemMove[], claims: readonly ItemClaim[], told: { text: string; language: TableLanguage }): number | null {
  if (claim.change !== "gains" || claim.copper === undefined) {
    return null;
  }
  const gains = claims.filter((other) => other.character === claim.character && other.change === "gains" && other.copper !== undefined);
  const amount = /^\s*(\d+)\s*(pp|gp|ep|sp|cp)\s*$/i.exec(claim.item);
  if (gains.length !== 1 || !amount || coin.some((move) => move.copper === undefined || move.who === "*")) {
    return null;
  }
  const moved = coin.reduce((sum, move) => sum + (move.copper ?? 0), 0);
  if (moved >= claim.copper) {
    return null;
  }
  const count = Number(amount[1]);
  const each = claim.copper / count;
  const movedCount = moved / each;
  const written = (value: number) => Number.isInteger(value) && writesNumber(told.text, value, told.language);
  return written(count) && !written(movedCount) ? moved : null;
}

const ENGLISH_ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const ENGLISH_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

// A number under a thousand as English writes it out, or null.
function englishNumber(value: number): string | null {
  if (!Number.isInteger(value) || value < 1 || value > 999) {
    return null;
  }
  const under = (rest: number) => (rest < 20 ? ENGLISH_ONES[rest] : `${ENGLISH_TENS[Math.floor(rest / 10)]}${rest % 10 ? ` ${ENGLISH_ONES[rest % 10]}` : ""}`);
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  return [hundreds ? `${ENGLISH_ONES[hundreds]} hundred` : "", rest ? under(rest) : ""].filter(Boolean).join(" ");
}

// Whether a text writes a number: in digits, in English words ("thirty-eight",
// "thirty eight", "a hundred and five" aside), or in the table language's
// own words for the small and round numbers the tables below hold.
export function writesNumber(text: string, value: number, language: TableLanguage): boolean {
  // "thirty-eight" is two words here, as "thirty eight" is.
  const said = words(text.replace(/[-\u2010\u2011\u2013]/g, " ")).map(textKey);
  if (said.includes(String(value))) {
    return true;
  }
  const flat = ` ${said.join(" ")} `;
  // "one hundred five", "a hundred and five" and the forms between.
  const spelled = englishNumber(value);
  const forms = spelled ? [spelled, spelled.replace(" hundred ", " hundred and ")].flatMap((form) => [form, form.replace(/^one hundred/, "a hundred")]) : [];
  if (forms.some((form) => flat.includes(` ${form} `))) {
    return true;
  }
  const own = NUMBER_WORDS[language]?.[value] ?? Object.entries(ROUND_WORDS[language] ?? {}).find(([, round]) => round === value)?.[0];
  return Boolean(own && said.includes(textKey(own)));
}

// A hand-off sent in the same reply as the roll that decides it (issue 1165).
// A player offered an NPC a steel block; the narrator sent relationship_beat
// gift, whose Persuasion roll failed, and remove_item beside it. The calls of
// a reply run in the order sent, so the block left the pack before anyone had
// read the roll, the NPC handed it back in the story, and nothing put it back.
// A thing or coin a reply moves beside a check, a social roll or a charming
// beat is held until the narrator has read the result: it is told nothing
// changed, and sends the call again if the thing still changes hands. One it
// then tells handed over without the call is still carried out at the end of
// the turn, when the player's own words gave it (engineItemCall above).

// The calls whose result decides whether a thing changes hands: a check, a
// social roll, and a relationship beat that rolls (a gift, a flirt) or a
// romance step the server answers. An attack, damage or a rest is not one:
// a thrown dagger leaves the hand whatever the die says.
export function decidesHandOff(call: Pick<ItemCall, "name" | "args">): boolean {
  switch (call.name) {
    case "request_roll":
    case "group_check":
    case "check_notice":
    case "social_check":
    case "npc_reaction":
    case "romance_advance":
      return true;
    case "relationship_beat":
      return rollingBeat(call.args.beat);
    default:
      return false;
  }
}

// Whether a relationship beat rolls the character's own skill, so that what
// it reports is decided by the dice (relationship-logic.ts RELATIONSHIP_BEATS).
export function rollingBeat(beat: unknown): boolean {
  return typeof beat === "string" && Boolean(beatSpec(beat)?.skill);
}

// The calls that move a thing or coin into or out of a pack by someone's
// choice: what a roll can turn down. A thing dropped, used up or eaten is not
// one, nor treasure rolled.
function movesHands(call: Pick<ItemCall, "name" | "args">): boolean {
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

// Who a value of a call names: a hero's id, or null for a value that names no
// hero of the table. The turn hands in its own reading (turn.ts); by itself
// a value is taken as written.
export type WhoIs = (value: string) => string | null;
const asWritten: WhoIs = (value) => textKey(value) || null;

// The heroes a call is about, by the fields the tools name them in.
function heroesOf(call: Pick<ItemCall, "args">, who: WhoIs): string[] {
  const { characterId, characterIds, to, from } = call.args;
  const named = [characterId, to, from, ...(Array.isArray(characterIds) ? characterIds : [characterIds])];
  return named.flatMap((value) => (typeof value === "string" ? (who(value) ?? []) : []));
}

// Whether a roll can decide another call of the same reply. A roll decides
// what its own hero gets or does. Sarnivax listening at a door held back the
// medallion Isk took off a hook, twice, and a check among the lamp sellers
// held back the potion Wren paid for elsewhere (arc run 2026-12-28, #23). So
// a call about other heroes alone runs whatever this roll says. One that
// names nobody is about the whole table, as is a roll that names no roller,
// and there the roll holds. So does a social roll over a call that names the
// same person: a quartermaster won over by one hero hands the key to another.
export function rollDecides(roll: Pick<ItemCall, "name" | "args">, call: Pick<ItemCall, "name" | "args">, who: WhoIs = asWritten): boolean {
  const rollers = heroesOf(roll, who);
  const theirs = heroesOf(call, who);
  if (!rollers.length || !theirs.length || theirs.some((hero) => rollers.includes(hero))) {
    return true;
  }
  const person = roll.args.npc ?? roll.args.subject;
  return typeof person === "string" && Object.values(call.args).some((value) => typeof value === "string" && containsPhrase(value, person));
}

// A call that waits for rolls of its own reply: which ones, by their place in
// the reply, and what it is told when one of them does not come off.
export type WaitingCall = { rolls: number[]; answer: ToolError };

// The hand-offs of one reply that wait for a roll in it, by their place.
export function handOffsBesideRolls(calls: ReadonlyArray<Pick<ItemCall, "name" | "args">>, who?: WhoIs): Map<number, WaitingCall> {
  const held = new Map<number, WaitingCall>();
  calls.forEach((call, at) => {
    const rolls = movesHands(call) ? calls.flatMap((roll, place) => (decidesHandOff(roll) && rollDecides(roll, call, who) ? [place] : [])) : [];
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

// The answer a coin move gets when the same reply buys or sells for that
// character with purchase, by its place in the reply (issue 1317). A purchase
// moves the coin itself: the move beside it charged twice when the purchase
// went through, and alone when it was refused, which is how a peddler's wares
// came out as a lone "Take 5 gp" offer with nothing in it.
export function coinBesidePurchases(calls: ReadonlyArray<Pick<ItemCall, "name" | "args">>): Map<number, ToolError> {
  const held = new Map<number, ToolError>();
  const traders = new Set(calls.filter((call) => call.name === "purchase").map((call) => textKey(String(call.args.characterId ?? ""))));
  calls.forEach((call, at) => {
    if (call.name === "modify_gold" && traders.has(textKey(String(call.args.characterId ?? "")))) {
      held.set(at, {
        error: "Nothing changed: the purchase in this same reply moves this character's coin itself, so modify_gold beside it would pay twice, or alone if the purchase is refused. If the purchase was refused, send it again as its answer says; never pay with modify_gold.",
        refused: "rules",
      });
    }
  });
  return held;
}

export type EngineItemCall = { name: "remove_item" | "use_item" | "handle_item" | "modify_gold" | "grant_item"; args: Record<string, unknown> };

// Whether a player's words name the carried line: every word of its name
// (without its trailing note, by stem, so "one of my rations" names "Rations
// (1 day)" and "my healing potion" a "Potion of Healing") is among theirs.
export function wordsName(said: string, line: string, language: TableLanguage): boolean {
  const wanted = stems(baseName(line), language);
  const theirs = new Set(stems(said, language));
  return wanted.length > 0 && wanted.every((stem) => theirs.has(stem));
}

// What is used up by drinking, reading or eating it, by what the item is
// (src/lib/srd/item-tags.ts): the things a player names by their kind alone.
const USED_UP_TAGS = ["potion", "healing_potion", "scroll", "food"] as const;

export function isUsedUp(item: TaggedItem): boolean {
  return USED_UP_TAGS.some((tag) => hasItemTag(item, tag));
}

// Whether a player's words hold the head word of the line's name, by stem:
// "my potion" and "a health potion" for a Potion of Healing, "the scroll" for
// a Spell Scroll. The head is the word before the name's first joining word
// ("of", "de": the table language's stop list), else its last word. Asked
// only of what is used up (isUsedUp), to open the read in a fight
// (item-claims.ts itemsReadable): wordsName wanted every word of the name, so
// "I drink my potion" was never read and the potion told as drunk stayed in
// the pack (audit of 2026-12-06, A9). What the engine may then carry out by
// itself is still held to the whole name or the reader's own reading
// (engineItemCall).
export function wordsNameHead(said: string, line: string, language: TableLanguage): boolean {
  const stop = stopWordsFor(language);
  const name = stemmerWords(baseName(line));
  const joint = name.findIndex((word, at) => at > 0 && stop.has(word));
  const [head] = stems(name[joint > 0 ? joint - 1 : name.length - 1] ?? "", language);
  return head !== undefined && stems(said, language).includes(head);
}

// Number words up to twelve and the round ones a purse is paid in, for the
// languages whose tables read their own words of a turn's end too
// (turn-end-words-logic.ts); English is read at every table, as a player may
// write it anywhere. Index is the number.
export const NUMBER_WORDS: Partial<Record<TableLanguage, readonly string[]>> = {
  english: ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"],
  german: ["", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"],
  french: ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze"],
  spanish: ["", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce"],
};
const ROUND_WORDS: Partial<Record<TableLanguage, Readonly<Record<string, number>>>> = {
  english: { twenty: 20, fifty: 50, hundred: 100 },
  german: { zwanzig: 20, fünfzig: 50, hundert: 100 },
  french: { vingt: 20, cinquante: 50, cent: 100 },
  spanish: { veinte: 20, cincuenta: 50, cien: 100 },
};

// Whether an amount the reader counted from words is one the words give. A
// player who writes no digits wrote the amount in words or not at all, and
// the reader may then fill in a number of its own: Qwen3.6-35B read "eine
// Goldmünze" as "5 gp", its ask's own example, and five gold left the purse
// (play-test 2026-12-18). One coin is the reading of any coin named alone,
// in every language; a larger amount has to be written in the narration's
// quote as digits, or as a number word of the table's language or English
// in the player's words or that quote. Anything else is the narrator's.
function wordsCount(numbers: readonly string[], said: string, quote: string, language: TableLanguage): boolean {
  if (numbers.length === 0) {
    return false;
  }
  if (numbers.every((number) => number === "1")) {
    return true;
  }
  const quoted = new Set(words(quote));
  if (numbers.every((number) => quoted.has(number))) {
    return true;
  }
  const valueOf = new Map<string, number>();
  for (const table of [NUMBER_WORDS.english, NUMBER_WORDS[language]]) {
    table?.forEach((word, value) => value > 0 && valueOf.set(textKey(word), value));
  }
  for (const round of [ROUND_WORDS.english, ROUND_WORDS[language]]) {
    Object.entries(round ?? {}).forEach(([word, value]) => valueOf.set(textKey(word), value));
  }
  const given = new Set(words(`${said} ${quote}`).map((word) => valueOf.get(textKey(word))).filter((value) => value !== undefined).map(String));
  return numbers.every((number) => given.has(number));
}

// The call that carries out a claim the engine may settle itself, or null
// when it is the narrator's. Only what a player's own words declared and the
// narration then showed: a thing they hand over or use, from the line their
// sheet holds, or coin they pay. Declared is the reader's reading of their
// words (`said`, which serves a table in any language) or the words
// themselves naming the line or counting out the amount. A thing
// passed to another party character is handed, never destroyed, and only when
// the reader read that character receiving it (the claim's `to`, or a gain of
// theirs read beside it); named with no such reading, or with a reading that
// names someone else, it is left to the narrator.
export function engineItemCall(
  claim: ItemClaim,
  input: {
    // What the character's own player wrote this exchange ("" for none).
    said: string;
    language: TableLanguage;
    // The rest of the party, and who the same reading has gaining this thing.
    others: ReadonlyArray<{ id: string; name: string }>;
    receiverId: string | null;
    // The purse, in copper.
    purse: number;
  },
): EngineItemCall | null {
  const said = input.said.trim();
  if (!said || claim.change === "gains") {
    return null;
  }
  if (claim.copper !== undefined) {
    // The coins their words count out: the reader read them paying it, or
    // every number of the amount is one they wrote; and the purse covers it.
    // Coin their words counted out is paid whether the reader filed it as
    // given or as lost: gpt-oss-20b read a fare the ferryman pocketed as a
    // loss in every reading (2026-11-24), and the digits are theirs.
    const numbers = claim.item.match(/\d+/g) ?? [];
    const written = new Set(words(said));
    const counted = numbers.length > 0 && numbers.every((number) => written.has(number));
    // Digits the player wrote are the amount: a reading that names others is
    // the reader's own number, and is left to the narrator. Qwen3.6-35B read
    // "eine Goldmünze" as "5 gp", the ask's example, and five gold left the
    // purse (play-test 2026-12-18). An amount written in words is still read
    // as the reader read it.
    const theirDigits = /\d/.test(said);
    const paid = claim.change === "gives" ? counted || (claim.said === true && !theirDigits && wordsCount(numbers, said, claim.quote, input.language)) : claim.change === "loses" && counted;
    if (!paid || claim.copper > input.purse) {
      return null;
    }
    return { name: "modify_gold", args: { characterId: claim.character, coins: `-${claim.item.trim()}`, reason: "Paid in the story" } };
  }
  if (claim.change === "loses") {
    return null;
  }
  // Declared: the reader read their player saying so (in any language), or
  // their words name the line outright, in a line that does more than ask
  // about it and not to keep it (player-word-logic.ts declaringWords: "What
  // does this healing potion do?" drinks nothing).
  if (!claim.carried || !(claim.said || wordsName(declaringWords(said.split("\n"), input.language), claim.item, input.language))) {
    return null;
  }
  const qty = claim.qty && claim.qty > 1 ? { qty: claim.qty } : {};
  if (claim.change === "uses") {
    return { name: "use_item", args: { characterId: claim.character, item: claim.item } };
  }
  const named = input.others.filter((other) => containsPhrase(said, other.name));
  const receiver = claim.to ?? input.receiverId;
  if (named.length || receiver) {
    // The one the reader read receiving it, and nobody else their words name.
    const to = input.others.find((other) => other.id === receiver);
    return to && named.every((other) => other.id === to.id)
      ? { name: "handle_item", args: { characterId: claim.character, action: "hand", item: claim.item, toCharacterId: to.id, ...qty, reason: "Handed over in the story" } }
      : null;
  }
  return { name: "remove_item", args: { characterId: claim.character, item: claim.item, ...qty, reason: "Given away in the story" } };
}

// The halves of a trade the story told and no call recorded: coin a
// character paid beside goods they gained is a buy, goods they handed over
// beside coin they gained a sale. Settled one half at a time, a stall's buy
// took the coin with no goods (issue 1317: "Take 5 gp" alone, under inventory
// approvals the only offer the player saw) and a sale took the goods with
// no coin. Both halves stay the narrator's, which purchase settles in one call.
export function tradeHalves(claims: readonly ItemClaim[]): Set<ItemClaim> {
  const halves = new Set<ItemClaim>();
  for (const character of new Set(claims.map((claim) => claim.character))) {
    const own = claims.filter((claim) => claim.character === character);
    const coin = (gains: boolean) => own.filter((claim) => claim.copper !== undefined && (claim.change === "gains") === gains);
    const goods = (way: "gains" | "gives") => own.filter((claim) => claim.copper === undefined && claim.change === way);
    for (const [paid, got] of [[coin(false), goods("gains")], [goods("gives"), coin(true)]]) {
      if (paid.length && got.length) {
        [...paid, ...got].forEach((claim) => halves.add(claim));
      }
    }
  }
  return halves;
}

const VERB: Record<ItemClaim["change"], string> = { gains: "gains", gives: "hands over", uses: "uses up", loses: "loses" };

function claimLine(claim: ItemClaim): string {
  // Coin told above what moved names both amounts: which is right is the
  // narrator's to say, and it cannot without them.
  const short = claim.moved !== undefined ? `, and the calls of this turn moved ${formatPrice(claim.moved)}` : "";
  return `${claim.name} ${VERB[claim.change]} ${claim.qty && claim.qty > 1 ? `${claim.qty} ` : claim.again ? "another " : ""}${claim.item}${short} ("${claim.quote.slice(0, 160)}")`;
}

// The modify_gold that credits coin a character gained in the story: an
// amount the reader wrote in the coins' codes, which the second look
// confirmed they have (item-claims.ts settleItemClaims says when). No call
// of the narrator's stands behind it, so the amount is held to the page as a
// payment is (wordsCount above): every number of it is written in the
// narration, in digits or in a number word of the table's language or
// English, or it is one coin. A reader fills in a number the words do not
// give ("eine Goldmünze" read as "5 gp", play-test 2026-12-18), and a
// player's own words are no amount here: "I take the 500 gold" is a wish
// until the narration counts it out. Nor is the purse they already hold a
// find: the second look asks whether they have the coin, and a purse the
// narration only counts ("your twelve gold") answers yes.
export function foundCoin(claim: ItemClaim, input: { told: string; language: TableLanguage; purse: number }): EngineItemCall | null {
  // Coin a call already paid in another amount is the narrator's to square:
  // credited here, the purse would hold both.
  if (claim.change !== "gains" || !claim.confirmed || !claim.copper || claim.copper <= 0 || claim.moved !== undefined) {
    return null;
  }
  if (claim.copper === input.purse || !wordsCount(claim.item.match(/\d+/g) ?? [], "", input.told, input.language)) {
    return null;
  }
  return { name: "modify_gold", args: { characterId: claim.character, coins: `+${claim.item.trim()}`, reason: "Gained in the story" } };
}

// The grant_item that puts a thing the story gave a character on their sheet:
// one the second look confirmed they have, that nobody of the party already
// carries (that one changes hands, and its giver's side is still open). A
// plain story thing only: what a list knows (a magic sword, a potion) is the
// narrator's to give, since its numbers come with it. grant_item itself turns
// down coin named as a thing, and offers instead of giving at a table where
// the player says yes to every change.
export function foundThing(claim: ItemClaim, carried: ReadonlyArray<{ name: string }>): EngineItemCall | null {
  if (claim.change !== "gains" || !claim.confirmed || claim.copper !== undefined || claim.carried || itemRow({ name: claim.item }) || lineNamed(carried, claim.item) >= 0) {
    return null;
  }
  return { name: "grant_item", args: { characterId: claim.character, items: [{ item: claim.item, ...(claim.qty && claim.qty > 1 ? { qty: claim.qty } : {}) }], reason: "Taken in the story" } };
}

// What sends the narrator back, once a turn, for the claims the engine does
// not settle itself. The reply that told them is withheld and told again from
// the tools' results, as a spell cast in prose is (slotless-cast-logic.ts);
// and as with a fight announced in prose (engine-boundary.ts
// fakeEncounterPrompt) the narrator may answer that nothing changed hands: it
// alone knows whether the ledger was taken or only held out.
export function unrecordedItemsPrompt(open: readonly ItemClaim[]): string {
  // A copy written on a hero's own paper was sent back as that paper
  // changing hands, and granted as "a clean page of paper" (arc run
  // 2026-12-26, F136): the story's finished rite reached a pack as a shop
  // good. Said only where a carried thing is handed on.
  const made = open.some((claim) => claim.carried && claim.change === "gives")
    ? " A thing made from what they carry (a letter written on their paper, a copy of a text) is a new thing: grant it under the name the story gives it, and use up what it was made of."
    : "";
  const short = open.some((claim) => claim.moved !== undefined)
    ? " Where an amount told is more than the calls moved, the purse holds what the calls moved: tell that amount, or, if the amount told is the right one, move the rest with modify_gold."
    : "";
  return `[System] Your narration moves things that no tool moved this turn, so the sheets the table reads still show them as they were:
${open
  .slice(0, 6)
  .map((claim) => `- ${claimLine(claim)}`)
  .join("\n")}
Make each one real with its tool now, then narrate the moment again from the results: grant_item for a thing gained (a gift, loot, something picked up and kept); remove_item for a thing given to someone outside the party, taken or destroyed; handle_item with action hand for a thing passed to a party member; use_item for something eaten, drunk or used up; purchase for a sale or a buy, the goods and the coin in one call (never grant_item or remove_item beside modify_gold); modify_gold when only coins move.${made}${short} If nothing changed hands (it was only offered, shown or asked for), call no tool and give the same narration again.`;
}

// The notes a turn leaves the GM for what is still open when it ends, as
// GM-only facts (the channel a deed nobody recorded uses, deed-claims.ts):
// one a character. A note lasts one exchange.
export const ITEM_NOTE = "Unrecorded item";

export function itemNoteSubject(name: string): string {
  return `${ITEM_NOTE}: ${name}`;
}

const TOOL: Record<ItemClaim["change"], string> = {
  gains: "grant_item",
  gives: "remove_item (handle_item with action hand, for a party member)",
  uses: "use_item",
  loses: "remove_item",
};

// The same tools in the fewest words, for a note with no room for the above.
const TOOL_SHORT: Record<ItemClaim["change"], string> = { ...TOOL, gives: "remove_item (handle_item hand in the party)" };

// The note, whole within a stored fact (FACT_MAX_CHARS). It was once cut at
// the fact's limit mid-list, and the GM read "...a small, rusty key (...);
// Ve" with no word of what to do (play-test 2026-12-19): loot found under a
// plinth was never granted. What gives way, in order: the quotes, shortened
// and then dropped; the ask's own wording, for its short form; and only then
// a name, the later claims counted instead of named. Who and what always
// stand: fitted the other way round, one hand-off of a thing with a long
// name left "1 thing moved ... make it real now with remove_item", and the
// GM could not know what to remove.
export function itemNote(claims: readonly ItemClaim[]): string {
  // A trade's halves are one purchase: told as modify_gold and grant_item,
  // the next turn made them two offers again (issue 1317).
  const trade = tradeHalves(claims);
  const tools = (short: boolean) =>
    [...new Set(claims.map((claim) => (trade.has(claim) ? (short ? "purchase" : "purchase (the goods and the coin in one call)") : claim.copper !== undefined ? "modify_gold" : (short ? TOOL_SHORT : TOOL)[claim.change])))].join(", ");
  const lead = "Your last narration had ";
  const ask = `, and no tool recorded it, so the sheet has not changed. If it happened, make it real now with ${tools(false)}; if it did not (the thing was only offered or shown), leave it.`;
  const shortAsk = `, and no tool recorded it. If it happened, make it real now with ${tools(true)}; if it did not, leave it.`;
  const room = (asked: string) => FACT_MAX_CHARS - lead.length - asked.length;
  const bare = claims.map((claim) => claimLine({ ...claim, quote: "" }).replace(/ \(""\)$/, ""));
  for (const quoteChars of [160, 80, 40]) {
    const told = claims.map((claim) => claimLine({ ...claim, quote: claim.quote.slice(0, quoteChars) })).join("; ");
    if (told.length <= room(ask)) {
      return `${lead}${told}${ask}`;
    }
  }
  for (const asked of [ask, shortAsk]) {
    if (bare.join("; ").length <= room(asked)) {
      return `${lead}${bare.join("; ")}${asked}`;
    }
  }
  for (let named = bare.length - 1; named > 0; named -= 1) {
    const told = `${bare.slice(0, named).join("; ")}; and ${bare.length - named} more`;
    if (told.length <= room(shortAsk)) {
      return `${lead}${told}${shortAsk}`;
    }
  }
  // One name longer than the room: its end gives way, never its start,
  // which says who and what.
  const [head = "", ...others] = bare;
  const more = others.length ? `; and ${others.length} more` : "";
  return `${lead}${head.slice(0, Math.max(0, room(shortAsk) - more.length - 3))}...${more}${shortAsk}`;
}

// How many characters one exchange may leave notes for: the facts block
// holds six lines a category, and the party's own facts share it.
export const ITEM_NOTES_PER_EXCHANGE = 2;

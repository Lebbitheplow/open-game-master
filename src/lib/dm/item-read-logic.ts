// The read of one exchange for things and money changing hands (issue 1097):
// what the reader is asked, and how its reply is held to the narration and the
// engine's refs before any of it acts. The rulings on what survives are
// src/lib/dm/item-claims-logic.ts, where the whole story is told; the call
// itself is src/lib/dm/item-claims.ts readItemMoves.
//
// The read is a call of its own, not one more kind in the claims reader's
// (claims-logic.ts). Measured on gpt-oss-20b, the 16 GB minimum, over the
// issue's own passages and a dozen or so more (2026-11-24): asked as a claim
// kind among the others it read about six in ten right and missed the
// issue's ration outright; asked alone it read eight in ten, the issue's
// ration and its ledger every time, and every passage where nothing moved
// (a thing offered, a bribe refused, a gift cut short, a meal) as nothing.
//
// It rides the claims reader's own system prompt, word for word and as the
// claims reader last sent it (reader-call.ts lastReaderOpening), and puts
// everything of its own in the message. A local server keeps a prompt it has
// read by its opening words, and the two reads share a helper slot: a prompt
// of its own would be read whole on every turn, and the claims reader's read
// whole again after it. Riding it, a read took in about 60 new tokens by the
// server's own count (a BC-250, the same day). Told in the message that the
// rules above do not apply, the small model read it about as well as it read
// a prompt of its own.
//
// Pure, so scripts/test-items-change-hands.mjs loads it directly.

import { z } from "zod";
import { parseReaderReply, squash } from "./claims-logic.ts";
import { replyJsonObject } from "../reply-json-logic.ts";
import { stems } from "../language/language.ts";
import { textKey } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { parseCoins } from "../srd/currency.ts";
import { baseName, lineNamed } from "../srd/item-row.ts";

// How a thing or money moves: into a party character's keeping, handed on by
// them, used up by them, or taken from them.
export const ITEM_CHANGES = ["gains", "gives", "uses", "loses"] as const;
export type ItemChange = (typeof ITEM_CHANGES)[number];

// One hand-off the narration shows, held to the engine's refs
// (checkItemMoves): who, by id and name, and what. `item` is the carried
// line's own name when `carried` is set, the narration's words for a thing
// gained, and the amount as written for money, which `copper` holds counted.
// `to` is the other party character who receives a thing given, by id.
// `said`: the character's own player wrote that they do it.
export type ItemClaim = {
  kind: "item";
  character: string;
  name: string;
  change: ItemChange;
  item: string;
  carried?: true;
  copper?: number;
  qty?: number;
  to?: string;
  said?: true;
  quote: string;
  // The second look answered yes: the character has the thing, or has paid
  // the money (item-claims.ts standingClaims). Set by that look alone.
  confirmed?: true;
  // A thing gained that the character already carries one like: a second
  // scimitar off a fallen bandit. Reads the same as the one on their own hip
  // being drawn, so it acts only on a second look's yes (needsYes).
  again?: true;
  // Coin told as gained above what the turn's calls moved for them: the
  // copper those calls did move (item-claims-logic.ts unrecordedItems).
  moved?: number;
};

// Money as the reader writes it: digits and the coins' codes ("5 gp", "3 sp
// 2 cp"), in copper. A bare number is no amount here: parseCoins reads one as
// gold, and "2" may be two of anything.
const COIN_CODE = /(?:^|[\s\d])(?:pp|gp|ep|sp|cp)(?![\p{L}\p{N}])/iu;

export function copperOf(text: string): number | null {
  return COIN_CODE.test(text) ? parseCoins(text) : null;
}

export type ItemRefs = {
  party: ReadonlyArray<{ ref: string; name: string }>;
  // What each party character carries, by the ref the reader copies.
  carried: ReadonlyArray<{ ref: string; name: string; qty: number; by: string }>;
};

// What the read is asked, in the message: the claims reader's system prompt
// goes before it unchanged (see the head of this file), so the kind is
// defined here, with its own rules. Narrow on purpose: a claim sends the
// narrator back to its tools or takes a thing off a sheet, so everything
// that only looks like a hand-off is named as not one. A thing leaving a
// character is named by the ref of the line they carry, so "one of my
// rations" is the sheet's own "Rations (1 day)" and a strip of dried meat
// nobody carries is no claim at all. A meal is no use: the day's food is the
// server's to count at dawn (supplies.ts), and a ration told eaten by the
// fire would be eaten twice.
const ITEM_ASK = `Ask: item
This message is a different job from the one described above. The claim kinds and the rules above do not apply to it: follow only what this message says. Here you read one exchange of the game for things and money changing hands. Below are what each party character carries, what the players wrote this turn, and the narration that answered them. List every thing or amount of money that passes into or out of a party character's keeping in the narration, and nothing else.

Answer as before with exactly one JSON object, {"claims":[ ... ]}, holding only item claims; with nothing to report, {"claims":[]}.

One item claim: {"kind":"item","who":PARTY_REF,"change":"gains"|"gives"|"uses"|"loses","item":ITEM,"qty":N,"to":PARTY_REF,"said":true|false,"quote":Q}
- who: the party character whose pack or purse changes, by the ref listed below.
- change: "gains" when they are handed it, are paid it, or take it and keep it, also when they already carry one like it (a second sword off a fallen foe). "gives" when they hand it over, give it away or pay it, to anyone; when someone takes or accepts what the character holds out, that is the character's gives. "uses" when they drink it, read it, light it or use it up (a potion drunk, a scroll read, a torch lit, a spike hammered in and left); an ordinary meal or a drink of water is not a use and is left out. "loses" when it is stolen or taken from them against their will, lost or destroyed.
- item: the Item ref, when the thing is one listed below as carried by that character. Otherwise its name in a few words, as the narration writes it. Money is only ever the amount in digits with the coin's code pp, gp, ep, sp or cp, counted from the words that give it, in any language: "a gold coin" is "1 gp", "three silver" is "3 sp", "14 copper" is "14 cp". When the narration and the Player's words do not say how much money it is, leave the money out.
- qty: only when the narration says how many.
- to: only when another party character is the one who receives it.
- said: true when that character's own player wrote, in the Player's words below, that their character does this ("I hand her one of my rations", "I pay him 5 gold", "I drink the potion"); false when the narration does it without their player having written it.
- quote: a short span copied exactly from the Narration, the words that show it happen. Never from the Player's words.

Rules:
- The Player's words say what a character tries to do. The narration decides whether it happens: a thing a player hands over or pays is an item only when the narration has it taken, accepted, pocketed or used. When the other refuses it or pushes it back ("Keep it."), or the narration interrupts it or does not get to it, nothing moved: no item of any kind.
- "you" in the narration is a party character: the one whose player wrote, or the only one when the party has one.
- What characters say aloud is read like the rest of the narration here: a thing handed over between two spoken lines still changed hands.
- No item for: a thing only offered, shown, held out, priced, asked for or promised and not yet taken; gear its owner draws, puts away, puts on, wields, throws or sets down and keeps; what a character only says, remembers or reports; anything told as already done before now ("the ration you gave her yesterday").`;

// The message of the read: the ask, the refs, what the players wrote this
// exchange and the narration that answered them. What changes least comes
// first, so a local server that keeps what it read keeps the most of it.
// `unsheeted`: the things the exchange speaks of that no sheet holds
// (unsheeted-logic.ts storyThingsText), empty on almost every read.
export function itemRequest(refs: ItemRefs, said: string, narration: string, unsheeted = ""): string {
  const party = refs.party.map((entry) => `"${entry.ref}" for ${entry.name}`).join(", ") || "(none)";
  const carried = refs.carried.map((entry) => `"${entry.ref}" for ${entry.name}${entry.qty > 1 ? ` x${entry.qty}` : ""} (${entry.by})`).join(", ") || "(none)";
  return `${ITEM_ASK}\n\nParty refs: ${party}\nItem refs: ${carried}\n${unsheeted}\nPlayer's words:\n<<<\n${said.trim() || "(none)"}\n>>>\n\nNarration:\n<<<\n${narration}\n>>>`;
}

// Whether a request is this read, for what answers the reader in a test
// (scripts/lib/claims-reader.mjs) apart from the claims reader's own.
export const ITEM_ASK_START = "Ask: item\n";

const moveSchema = z.object({
  kind: z.literal("item"),
  who: z.string().min(1).max(120),
  change: z.enum(ITEM_CHANGES),
  item: z.string().trim().min(1).max(120),
  // A model writes null, or a count as text, for a field it leaves empty or
  // copies from the prose: the claim still counts, as one of the thing.
  qty: z.coerce.number().int().min(1).max(999).nullable().optional().catch(undefined),
  to: z.string().max(120).nullable().optional().catch(undefined),
  said: z.boolean().nullable().optional().catch(undefined),
  quote: z.string().trim().min(1).max(600),
});

export type ItemContext = {
  // The narration that was read.
  text: string;
  // Party character id to name.
  party: ReadonlyMap<string, string>;
  // Each line a party character carries, by the ref the request listed.
  carried: ReadonlyMap<string, { characterId: string; name: string }>;
  language: TableLanguage;
};

type Line = { ref: string; characterId: string; name: string };

// A name's words without its trailing note, by stem and in order, so "ration"
// is "Rations (1 day)" and "healing potions" a "Potion of Healing" is not.
function stemmed(name: string, language: TableLanguage): string {
  return stems(baseName(name), language).join(" ");
}

// The one line of a character's the reader's words name, when it wrote the
// line's name out instead of copying its ref: the whole name (item-row.ts
// lineNamed), else the whole name by stem, when one line is so named.
function lineWritten(own: readonly Line[], written: string, language: TableLanguage): Line | undefined {
  const exact = own[lineNamed(own, written)];
  if (exact) {
    return exact;
  }
  const wanted = stemmed(written, language);
  const named = wanted ? own.filter((line) => stemmed(line.name, language) === wanted) : [];
  return new Set(named.map((line) => textKey(line.name))).size === 1 ? named[0] : undefined;
}

// The claims a reply makes that may act: shaped as an item, quoting the
// narration word for word, and naming a party character. A thing leaves only
// the pack that holds it: one nobody listed carries (a strip of dried meat
// the prose made up) is no claim. A gain of what a character already carries
// is marked `again`. null when the reply cannot be read at all.
// How much of a quote must stand in the narration, word for word and in a
// row, when it is not there whole.
const QUOTE_RUN = 4;
const QUOTE_SHARE = 0.6;

// The narration's own words for a quote the reader copied: the quote, when it
// is there whole; else the sentence that holds most of it in a row. A small
// reader copies with one word changed: "the little iron disk you just pulled
// out of that hidden panel" for the narration's "that little iron disk ...",
// and the hand-off it had found was thrown away for it, so a disk a rogue
// took never reached his pack (live table of 2026-12-12). Null when the
// narration does not say it.
export function standingQuote(text: string, quote: string): string | null {
  const words = (part: string) => squash(part).split(/\s+/).filter(Boolean);
  const asked = words(quote);
  const told = words(text);
  if (!asked.length) {
    return null;
  }
  if (told.join(" ").includes(asked.join(" "))) {
    return quote;
  }
  let best = 0;
  let from = 0;
  for (let start = 0; start < asked.length; start += 1) {
    for (let at = 0; at < told.length; at += 1) {
      let run = 0;
      while (start + run < asked.length && at + run < told.length && asked[start + run] === told[at + run]) {
        run += 1;
      }
      if (run > best) {
        best = run;
        from = start;
      }
    }
  }
  if (best < QUOTE_RUN || best < asked.length * QUOTE_SHARE) {
    return null;
  }
  const kept = asked.slice(from, from + best).join(" ");
  const sentence = (text.match(/[^.!?\n]+[.!?]*/g) ?? []).find((part) => words(part).join(" ").includes(kept));
  return sentence?.trim() ?? null;
}

export function checkItemMoves(reply: string, context: ItemContext): ItemClaim[] | null {
  const raw = parseReaderReply(reply);
  if (!raw) {
    return null;
  }
  const lines: Line[] = [...context.carried].map(([ref, line]) => ({ ref, ...line }));
  const kept: ItemClaim[] = [];
  for (const entry of raw) {
    const parsed = moveSchema.safeParse(entry);
    if (!parsed.success) {
      continue;
    }
    const claim = parsed.data;
    const name = context.party.get(claim.who);
    const quote = name ? standingQuote(context.text, claim.quote) : null;
    if (!name || !quote) {
      continue;
    }
    const base = { kind: "item" as const, character: claim.who, name, quote, ...(claim.said === true && claim.change !== "gains" && claim.change !== "loses" ? { said: true as const } : {}) };
    const copper = copperOf(claim.item);
    if (copper !== null) {
      if (copper > 0) {
        kept.push({ ...base, change: claim.change, item: claim.item, copper });
      }
      continue;
    }
    const qty = claim.qty ? { qty: claim.qty } : {};
    const line = lines.find((entry) => entry.ref === claim.item) ?? lineWritten(lines.filter((entry) => entry.characterId === claim.who), claim.item, context.language);
    if (claim.change === "gains") {
      // Another's line gained is named by its name: the ref is its giver's.
      // One of the character's own was dropped here as no gain at all, so a
      // fighter who carried a scimitar and a shortsword looted two more off
      // the fallen and the pack never counted them (issue 1690).
      kept.push({ ...base, change: "gains", item: line?.name ?? claim.item, ...qty, ...(line?.characterId === claim.who ? { again: true as const } : {}) });
      continue;
    }
    if (line?.characterId !== claim.who) {
      continue;
    }
    // Only another of the party is a receiver the engine can hand to.
    const to = claim.change === "gives" && claim.to && claim.to !== claim.who && context.party.has(claim.to) ? { to: claim.to } : {};
    kept.push({ ...base, change: claim.change, item: line.name, carried: true, ...qty, ...to });
  }
  return kept;
}

// ---- the second look ----

// A thing held out is not a thing taken, and the read above cannot be told
// so. On a 20B local reader (the 16 GB minimum, 2026-12-12) a pedlar holding
// a lantern out at a price, a key set on a counter "if you want it" and a
// pouch slid across a table on a condition were each read as the hero's
// gain, 25 times in 290 readings of 29 passages, and each sent the narrator
// back to grant what nobody had taken. The rule against it is in the ask
// already; said harder there, as one more rule, as a field for whether it is
// done, for who holds the thing at the end, or as a change of its own for
// what is only offered, it stopped at most half of them and cost real
// hand-offs: a ration given away turned into one lost, and a disk the hero
// had pulled from a panel was no longer found.
//
// So the read stays as it is, and what it found is asked about once more,
// one thing at a time and nothing else: has this character got it; have they
// parted with this money. Asked that alone, the same reader invented nothing
// in the same 290 readings and lost no real hand-off to it; asked instead
// whether "the hand-off has happened", it let the lantern through 8 times in
// 10. It is asked only of
// what would otherwise send the narrator back or leave it a note (a gain,
// and money, that no call recorded and the engine does not settle itself),
// so a turn that moves nothing, or moves it with its tools, asks nothing
// more. Like the read it rides the claims reader's system prompt, with its
// own job in the message.

// Whether a claim is one the second look is asked about: a thing or money a
// party character is read as gaining, money they are read as paying or
// losing, and a carried thing they are read as handing over or losing. A
// thing used up is held to the pack that holds it and needs no second look.
//
// A carried thing given or lost was once taken on the one reading. On the
// arc run of 2026-12-26 a waterskin offered with a bit of fish ("She takes
// the fish, does not drink, and sets both down") was read as given and left
// the hero's pack by the server's own hand, and a rope and a hammer set down
// by a door ("go across the threshold") were read as lost and sent the
// narrator back for a round. Asked alone whether the hero has parted with
// the thing, a reader has only that to weigh.
export function needsSecondLook(claim: ItemClaim): boolean {
  return claim.change === "gains" || claim.copper !== undefined || (claim.carried === true && (claim.change === "gives" || claim.change === "loses"));
}

// Whether a claim stands only when the second look says yes. Any other claim
// stands when the look could not be read or was not asked; one like a thing
// already carried is most often that very thing.
export function needsYes(claim: ItemClaim): boolean {
  return claim.again === true;
}

// The first line of each of the three questions, for what answers the reader
// in a test (scripts/lib/claims-reader.mjs).
export const ITEM_LOOK_STARTS = ["Ask: taken\n", "Ask: paid\n", "Ask: parted\n"] as const;

const LOOK_HEAD = "This message is a different job from the one described above. The claim kinds and the rules above do not apply to it: follow only what this message says.";

// The question for one claim: whether the character has the thing in their
// keeping when the narration ends, or, for money leaving them, whether they
// have parted with it.
export function secondLookRequest(claim: Pick<ItemClaim, "name" | "change" | "item" | "qty" | "copper" | "again">, said: string, narration: string): string {
  const name = claim.name;
  const thing = `${claim.qty && claim.qty > 1 ? `${claim.qty} ` : ""}${claim.item}`;
  const passage = `Character: ${name}\n\nPlayer's words:\n<<<\n${said.trim() || "(none)"}\n>>>\n\nNarration:\n<<<\n${narration}\n>>>`;
  if (claim.change === "gains" && claim.again) {
    return `${ITEM_LOOK_STARTS[0]}${LOOK_HEAD} Below are what the players wrote, the narration that answered them, and one thing in it. ${name} already carried one like it before this narration. Say whether ${name} comes by another in the narration, besides the one they had.

Answer with exactly one JSON object: {"has":"yes"|"no"}
- "yes": ${name} took it off a fallen foe, picked it up, bought it or was handed it, and it was not theirs before: they now have one more, however the narration tells it, a character's spoken words included.
- "no": it is the one ${name} already had, drawn, worn, used, thrown, put away, picked up again or handed back; or another is only seen, offered, shown or left lying and ${name} has not taken it.

Thing: ${thing}
${passage}`;
  }
  if (claim.change === "gains") {
    return `${ITEM_LOOK_STARTS[0]}${LOOK_HEAD} Below are what the players wrote, the narration that answered them, and one thing in it. Say whether ${name} has that thing in their keeping when the narration ends.

Answer with exactly one JSON object: {"has":"yes"|"no"}
- "yes": ${name} took it, picked it up, pocketed it or was handed it: it is in their hand, pack or purse now, however the narration tells it, a character's spoken words included.
- "no": it is only held out or slid toward them, set down for the taking, shown, named at a price, promised or offered on a condition, and ${name} has not yet taken it up, paid or agreed; or the one offering still has a hand on it.

Thing: ${thing}
${passage}`;
  }
  if (claim.copper === undefined) {
    return `${ITEM_LOOK_STARTS[2]}${LOOK_HEAD} Below are what the players wrote, the narration that answered them, and one thing ${name} carries. Say whether ${name} has parted with that thing when the narration ends.

Answer with exactly one JSON object: {"parted":"yes"|"no"}
- "yes": ${name} handed it over and the other keeps it, or it was taken from them, lost or destroyed: it is out of their keeping now, however the narration tells it, a character's spoken words included.
- "no": it was only offered, shown or lent for a moment and handed back or set down again; or ${name} drew it, put it away, threw it, set it down or left it lying where they can take it up again. ${name} still has it, or has only to pick it up.

Thing: ${thing}
${passage}`;
  }
  return `${ITEM_LOOK_STARTS[1]}${LOOK_HEAD} Below are what the players wrote, the narration that answered them, and an amount of money in it. Say whether ${name} has parted with that money when the narration ends.

Answer with exactly one JSON object: {"paid":"yes"|"no"}
- "yes": ${name} handed it over, counted it out or paid it, or it was taken from them: it is out of their purse now, however the narration tells it, a character's spoken words included.
- "no": it is only a price named, asked for, demanded or offered, and ${name} has not yet paid it or agreed to.

Money: ${thing}
${passage}`;
}

// What the second look answered: true when the hand-off stands, false when
// the thing was not taken or the money not paid, null when the reply says
// neither (the claim then stands as it was read: the narrator is asked, as
// it always was).
export function secondLookAnswer(reply: string): boolean | null {
  const record = replyJsonObject(reply);
  if (!record || typeof record !== "object") {
    return null;
  }
  const { has, paid, parted } = record as { has?: unknown; paid?: unknown; parted?: unknown };
  const answer = has ?? paid ?? parted;
  if (answer === true || answer === false) {
    return answer;
  }
  const word = typeof answer === "string" ? textKey(answer) : "";
  return word === "yes" ? true : word === "no" ? false : null;
}

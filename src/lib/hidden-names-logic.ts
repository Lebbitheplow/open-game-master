// A creature the GM keeps off the board is "someone unseen" in what a
// player's seat is sent (src/lib/dm/turn-lines-logic.ts tableName: "one the
// GM keeps off the board is 'someone unseen' there, as on the tracker and in
// the turn note"). Each line that names a creature used to call tableName
// where it was written, and the ones that did not (a roll's detail and its
// attacker, a sheet change's reason, an opportunity attack's line, the order
// entry of a creature that leaves) sent its name to every player (gap sweep
// 2026-11-09). src/lib/table-delivery.ts runs every event that can name a
// creature through this, once, so a new line is covered the day it lands.
//
// Pure, for the test suite.

import type { HazardKind, RollAttacker, RollKind } from "@/lib/db/rolls";
import { namesPattern, textKey } from "@/lib/language/text-logic";
import type { RollRow, RollTarget, RollUsed } from "@/lib/roll-parts";

export const UNSEEN_NAME = "someone unseen";

const NO_IDS: ReadonlySet<string> = new Set();

// The sentences of a roll or a waiting card whose parts make its words, as
// they read once its targets are replaced (src/lib/roll-words.ts
// seatSentences): `sent` is the record after the replacement, `kept` as it
// was. Null for a record whose words are a sentence its site wrote, which
// keeps the text replacement.
export type Reword = (sent: Record<string, unknown>, kept: Record<string, unknown>) => { detail: string; reason?: string } | null;

// A record that says its words in parts takes its sentences from them: the
// text replacement cannot tell a hidden "Bandit" from the word inside a
// seen "Bandit Captain", and the parts can. True when a sentence changed.
function reworded(out: Record<string, unknown>, record: Record<string, unknown>, reword: Reword | undefined): boolean {
  if (!reword || typeof record.detail !== "string" || !record.parts || typeof record.parts !== "object") {
    return false;
  }
  const said = reword(out, record);
  if (!said) {
    return false;
  }
  Object.assign(out, said);
  return out.detail !== record.detail || out.reason !== record.reason;
}

// A row written before the fight under way began (hideNames `since`).
function writtenBefore(record: Record<string, unknown>, since: string | undefined): boolean {
  return Boolean(since) && typeof record.createdAt === "string" && record.createdAt < (since as string);
}

// A saving throw's own words name creatures too (src/lib/roll-parts.ts
// RollSave): who rolls it (`who`) and whose effect it is against (`of`).
// Each is hidden as a target is. How it is said (`say`) is the id of one of
// the engine's sentences, and stays whatever a creature is called. What
// forces it (`from`) is read as any text is, since a GM may have named it
// in words that name a creature ("Bandit's poisoned dart"); but for the
// one sentence named below it never opens the save's words, so a name
// replaced at its start is in lower case there, as it was when the sentence
// itself was read. A check's own words
// (RollCheck) name creatures in the same places and are read the same way,
// and so do those of a die that is neither (RollDie). What a source threw
// (RollThrown) names no creature of its own: whom it lands on is among the
// roll's targets. What it names (`from`: a trap, a spell) is read as a
// save's is.
function isSaid(key: string, value: unknown): value is Record<string, unknown> {
  return (key === "save" || key === "check" || key === "die" || key === "thrown") && Boolean(value) && typeof value === "object" && !Array.isArray(value) && typeof (value as Record<string, unknown>).say === "string";
}
// Some of a check's sentences open with what they name (roll-words.ts
// CHECK_WORDS: `named`, a scene's check under the GM's own title, and a
// feature's check under the feature's name, `rerolled`, `feature` and
// `feature_advantage`), so there `from` does open the English words where
// nobody is named in front, and keeps its capital, as the stored sentence
// did. Another language may put a word before it ("relance de ..."), and
// reads the same capital there.
// Two sentences name an item first and are always said with their roller in
// front: the check an item's spell waits on (`item_check`) and the save of
// an item used past its count (SAVE_WORDS `used_again`). There `from` stands
// right after the roller's colon, where the replacement of a name in the
// stored sentence gave it a capital ("Aria: Someone unseen's Ring used
// again ..."), so it keeps one with or without a roller.
const SOURCE_OPENS: ReadonlySet<unknown> = new Set(["named", "rerolled", "feature", "feature_advantage"]);
const CHECK_SOURCE_FIRST: ReadonlySet<unknown> = new Set(["item_check"]);
const SAVE_SOURCE_FIRST: ReadonlySet<unknown> = new Set(["used_again"]);
// A die's sentences (roll-words.ts DIE_WORDS) open with what they name, or
// say it right after the roller's colon ("Aria: Serpent Venom", "Wand of
// Wonder: charges it holds"), so `from` keeps its capital there. One says it
// after other words ("hours of Serpent Venom"), and so does any that names
// whose it is in front of it ("Goblin's ...").
const DIE_SOURCE_LATER: ReadonlySet<unknown> = new Set(["hours_of"]);
// And the ones whose source opens them though they name whose a thing is
// after it ("Violent Attraction: Aria's hit", "Heroes' Feast: Aria's hit
// point maximum", "Slow: Aria casts Fire Bolt ...").
const DIE_SOURCE_BEFORE_OWNER: ReadonlySet<unknown> = new Set(["hit_harder", "hit_harder_on", "hp_maximum", "owner_regains", "owner_regained", "wakes_with", "slow_cast"]);
// One sentence of a roll nobody made opens with what it names (roll-words.ts
// THROWN_WORDS `cast`: "Burning Hands, 3d6 fire"), so `from` keeps its
// capital there; the other that names something says it after other words
// ("20 ft into Spiked Pit").
const THROWN_SOURCE_OPENS: ReadonlySet<unknown> = new Set(["cast"]);
// What a die says besides, and what a source threw: its dice, where they are written as dice are
// ("4d6", "2d10+3"), and a kind of harm that is one of the engine's thirteen
// (src/lib/dm/damage-logic.ts DAMAGE_TYPES, which scripts/test-roll-words.mjs
// holds this list to). Neither is text a creature's name can be in. Anything
// else in those two fields is read as any text is: a kind of harm a stat
// block wrote in other words.
export const DAMAGE_TYPE_IDS: ReadonlySet<unknown> = new Set(["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]);
const DICE_WRITTEN = /^[0-9d+\-\s]+$/;
const dieOwn = (field: string, key: string, inner: unknown) => (field === "die" || field === "thrown") && ((key === "dice" && typeof inner === "string" && DICE_WRITTEN.test(inner)) || (key === "type" && DAMAGE_TYPE_IDS.has(inner)));
// More dice a die says after its sentence (RollDie `plus`) are the engine's
// own ids, dice and numbers, and hold no text a creature's name can be in.
const morePlus = (field: string, key: string) => field === "die" && key === "plus";
// `unkey`: what leaves a key that names a hidden creature out of `from`
// (hideNames, below).
function saidSeen(field: string, save: Record<string, unknown>, seen: (target: unknown, opens?: boolean) => unknown, rest: (value: unknown) => unknown, unkey: (sent: unknown, kept: unknown) => unknown = (sent) => sent): Record<string, unknown> {
  const opens = field === "thrown" ? THROWN_SOURCE_OPENS.has(save.say) : field === "die" ? !DIE_SOURCE_LATER.has(save.say) && (!save.of || DIE_SOURCE_BEFORE_OWNER.has(save.say)) : field === "check" ? (SOURCE_OPENS.has(save.say) && !save.who) || CHECK_SOURCE_FIRST.has(save.say) : SAVE_SOURCE_FIRST.has(save.say);
  return Object.fromEntries(
    Object.entries(save).map(([key, inner]) => [
      key,
      key === "who" || key === "of" ? seen(inner, key === "who") : key === "say" || dieOwn(field, key, inner) || morePlus(field, key) ? inner : field === "thrown" && key === "type" ? afterDice(rest(inner), inner) : key === "from" ? unkey(opens ? (engineIds(key, inner, rest) ?? rest(inner)) : midSentence(engineIds(key, inner, rest) ?? rest(inner), inner), inner) : rest(inner),
    ]),
  );
}

// The engine's own ids in a roll's parts (src/lib/roll-parts.ts) are no text
// a creature's name can be in, and stay whatever a creature is called: a
// note's id ("hurt", a ray's "red"), the two aims, and the key of what was
// used where its kind has a closed list of them (an ability's "dex", a
// skill, the engine's name for what nobody named, a condition the engine
// enforces). Replaced, a hidden "Dex"
// made every Dexterity save read "SOMEONE UNSEEN save". A key made from a
// name (a spell's, a weapon's, an action's) is read as that name is: it may
// hold what a person typed. Undefined for a field that is none of these.
const CLOSED_KINDS: ReadonlySet<string> = new Set(["ability", "skill", "effect", "condition"]);
function engineIds(key: string, value: unknown, rest: (value: unknown) => unknown): unknown {
  if (key === "aim" && (value === "vs" || value === "on")) {
    return value;
  }
  if (key === "notes" && Array.isArray(value)) {
    // A typed note stands in brackets after the roll's words and never opens
    // them: a name replaced at its start is in lower case there, as it was
    // when the sentence itself was read.
    return value.map((note) => (note && typeof note === "object" && typeof (note as Record<string, unknown>).engine === "string" ? note : midSentence(rest(note), note, "typed")));
  }
  if ((key === "used" || key === "from") && value && typeof value === "object" && !Array.isArray(value)) {
    const used = value as Record<string, unknown>;
    if (typeof used.kind === "string" && CLOSED_KINDS.has(used.kind) && typeof used.key === "string") {
      // A condition has a key only where it is held under the engine's own
      // word alone (roll-parts.ts conditionUsed), so its name is that word
      // too: with a creature named "Prone" kept from the table, a save still
      // ends "prone".
      if (used.kind === "condition") {
        return value;
      }
      return Object.fromEntries(Object.entries(used).map(([field, inner]) => [field, field === "key" || field === "kind" ? inner : rest(inner)]));
    }
  }
  return undefined;
}
// What kind of thing a roll's record is (`kind`: a roll's "damage", its
// roller's "hazard", a target's "object", what was used's "trap") and what a
// source is (`hazard`: "fall", "trap", src/lib/roll-sources.ts) are the
// engine's own ids too. They are no text a creature's name can be in:
// replaced, a hidden "Trap" made a trap's roll name no source, and a hidden
// "Damage" took the kind off every damage roll. The lists are closed, and
// the types they are written against refuse one that misses an id or holds
// one more. Anything else under those two keys, in a roll or in any other
// record sent to a seat, is read as text, as it always was.
const ROLL_KIND_IDS: Record<RollKind | RollAttacker["kind"] | RollTarget["kind"] | RollUsed["kind"] | RollRow["kind"], true> = {
  skill_check: true,
  saving_throw: true,
  ability_check: true,
  attack: true,
  damage: true,
  initiative: true,
  custom: true,
  sheet: true,
  enemy: true,
  pet: true,
  hazard: true,
  mount: true,
  npc: true,
  object: true,
  unseen: true,
  unnamed: true,
  weapon: true,
  spell: true,
  feature: true,
  item: true,
  trap: true,
  skill: true,
  ability: true,
  tool: true,
  action: true,
  effect: true,
  condition: true,
};
const HAZARD_IDS: Record<HazardKind, true> = { fall: true, gm: true, trap: true, item: true, effect: true, named: true };
const ownId = (key: string, value: unknown) => typeof value === "string" && ((key === "kind" && Object.hasOwn(ROLL_KIND_IDS, value)) || (key === "hazard" && Object.hasOwn(HAZARD_IDS, value)));
// The same words where they open a sentence (the walk below writes them).
const OPENING_UNSEEN = "Someone unseen";
function midSentence(sent: unknown, kept: unknown, field: "name" | "typed" = "name"): unknown {
  const name = sent && typeof sent === "object" ? (sent as Record<string, unknown>)[field] : undefined;
  const was = kept && typeof kept === "object" ? (kept as Record<string, unknown>)[field] : undefined;
  // A source whose own words open so (a GM wrote them) keeps them as written.
  if (typeof name !== "string" || name === was || !name.startsWith(OPENING_UNSEEN) || (typeof was === "string" && was.startsWith(OPENING_UNSEEN))) {
    return sent;
  }
  return { ...(sent as Record<string, unknown>), [field]: `${UNSEEN_NAME}${name.slice(OPENING_UNSEEN.length)}` };
}

// A kind of harm a source threw that is none of the thirteen is text, and
// stands after the dice ("3d6 bile"): a name replaced at its start is in
// lower case there, as it was when the sentence itself was read.
function afterDice(sent: unknown, kept: unknown): unknown {
  return typeof sent === "string" && typeof kept === "string" ? (midSentence({ name: sent }, { name: kept }) as { name: string }).name : sent;
}

// A roll's own two fields that say a creature by id beside its words: who made
// it (`attacker`, src/lib/db/rolls.ts RollAttacker) and whom its damage
// landed on (`targetEnemyId`, on a roll and on a waiting card). A creature
// kept from the table is no id there either, as it is none among the roll's
// targets: by the id a seat could count the creatures it is not shown, tell
// one from another, and know an earlier "someone unseen" once the creature
// steps out. The public fight does the same for who dealt a hit
// (src/lib/db/encounter-view.ts lastHits).
function hiddenRoller(record: Record<string, unknown>, ids: ReadonlySet<string>): { kind: unknown; id: string } | null {
  const by = record.attacker && typeof record.attacker === "object" && !Array.isArray(record.attacker) ? (record.attacker as Record<string, unknown>) : null;
  return by && typeof by.id === "string" && ids.has(by.id) ? { kind: by.kind, id: by.id } : null;
}
const withoutId = (roller: unknown): unknown => Object.fromEntries(Object.entries(roller as Record<string, unknown>).filter(([field]) => field !== "id"));
const hiddenTarget = (key: string, value: unknown, ids: ReadonlySet<string>) => key === "targetEnemyId" && typeof value === "string" && ids.has(value);
// The roller a roll's words name, where it is that hidden creature in front
// of the card: no name and no id, and a word that it is the one in front, so
// the card says "someone unseen" once (src/lib/roll-words.ts inFront).
const UNSEEN_IN_FRONT = { kind: "unseen", front: true } as const;
const isRoller = (target: unknown, roller: { kind: unknown; id: string } | null) => Boolean(roller && target && typeof target === "object" && (target as Record<string, unknown>).id === roller.id && (target as Record<string, unknown>).kind === roller.kind);

// Only whom a roll is against, by id: for a payload no hidden name is in.
function hideTargets<T>(payload: T, ids: ReadonlySet<string>, reword?: Reword, since?: string): T {
  let changed = false;
  // The hidden creature that made the roll being read, while its fields are.
  let roller: { kind: unknown; id: string } | null = null;
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(walk);
    }
    if (value && typeof value === "object") {
      if (writtenBefore(value as Record<string, unknown>, since)) {
        return value;
      }
      const out: Record<string, unknown> = {};
      const outer = roller;
      // A record that says who made it is a roll of its own: one inside
      // another's is read by its own roller, hidden or seen.
      const own = hiddenRoller(value as Record<string, unknown>, ids);
      roller = "attacker" in value ? own : roller;
      const byId = (target: unknown, rolls = false): unknown => {
        const id = target && typeof target === "object" ? (target as Record<string, unknown>).id : undefined;
        if (typeof id === "string" && ids.has(id)) {
          changed = true;
          return rolls && isRoller(target, roller) ? UNSEEN_IN_FRONT : { kind: "unseen" };
        }
        return target;
      };
      for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
        if ((own && key === "attacker") || hiddenTarget(key, inner, ids)) {
          changed = true;
          out[key] = key === "attacker" ? withoutId(inner) : null;
          continue;
        }
        out[key] = key === "targets" && Array.isArray(inner) ? inner.map((one) => byId(one)) : isSaid(key, inner) ? saidSeen(key, inner, byId, walk) : walk(inner);
      }
      roller = outer;
      reworded(out, value as Record<string, unknown>, reword);
      return out;
    }
    return value;
  };
  const next = walk(payload);
  return changed ? (next as T) : payload;
}

// The names to keep from the table: the hidden ones, less any a creature the
// table does see (or a hero) also answers to, which the table must keep.
export function namesToHide(hidden: readonly string[], shown: readonly string[]): string[] {
  const kept = new Set(shown.map((name) => name.trim().toLowerCase()));
  return [...new Set(hidden.map((name) => name.trim()).filter((name) => name.length > 1 && !kept.has(name.toLowerCase())))]
    // The longest first, so "Bandit Captain" goes before "Bandit".
    .sort((a, b) => b.length - a.length);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Every text in the payload with each name in `names` as a whole word
// replaced by "someone unseen" ("Someone unseen" where it opens a sentence),
// and an order entry for a creature so named marked hidden. The same object
// when nothing in it names one.
// `ids` are the hidden creatures themselves: what a roll's target is matched
// by, where it says who it is. `reword` makes the sentences of a roll whose
// parts make its words (above).
//
// `since` is for what a seat reads outside the stream, which comes as rows
// that each say when they were written (a message, a roll, a sheet change).
// The stream replaces a name only in what it sends while the creature is
// hidden in the fight under way, so a row written before that fight began is
// left as it reads: with a bandit hidden, "the bandit camp" in an older page
// of the story stays what the table read.
export type HideOptions = { ids?: ReadonlySet<string>; reword?: Reword; since?: string };

export function hideNames<T>(payload: T, names: readonly string[], options: HideOptions = {}): T {
  const { ids = NO_IDS, reword, since } = options;
  if ((!names.length && !ids.size) || payload === null || typeof payload !== "object") {
    return payload;
  }
  if (!names.length) {
    // A hidden creature the table also knows by a seen one's name: no text
    // is its alone, and its id still is.
    return hideTargets(payload, ids, reword, since);
  }
  // Whole words, in either Unicode form and with whichever apostrophe or
  // hyphen the prose set the name with (text-logic.ts namesPattern).
  const pattern = namesPattern(names, "giu");
  let changed = false;
  // The hidden creature that made the roll being read, while its fields are.
  let roller: { kind: unknown; id: string } | null = null;
  // Whom a roll is against (src/lib/roll-parts.ts RollTarget). A creature
  // kept from the table is no name and no id there: the roll's words say
  // "someone unseen" for it, in the reader's language. Its name replaced in
  // the field would open that string, and read with a capital in the middle
  // of the card's words; and its id is what the table is not owed.
  // A creature is matched by what it is, never by its name inside another's:
  // with "Bandit" hidden, a "Bandit Captain" the table sees is still the
  // Captain. One that says its id is hidden or not by that id alone, and
  // keeps its name as it is. One sent by name only (a waiting card's, a
  // creature with no id yet) is hidden when the name is, whole, a hidden
  // creature's.
  const whole = new Set(names.map(textKey));
  // A key made from a name (a spell's, a weapon's, an item's: what a roll
  // was made with or is against, src/lib/roll-parts.ts RollUsed) is that name
  // through textKey, which has no capitals and no punctuation: the pattern
  // above finds "Bandit" in "bandit s ring" and misses "Half-Ogre" in "half
  // ogre s ring", and with both hidden it leaves "half ogre" in the key of a
  // "Goblin Half-Ogre Totem". Such a key would hand a seat a name the words
  // beside it no longer say. So a key made from a name is left out wherever
  // a hidden creature touched it: the replacement changed the key, or the
  // key names one once both are read through textKey, or the replacement
  // changed the name beside it. The last holds whatever the key says: a
  // line's key is the row it is, which may name the creature in another
  // language than the name carried ("Cape de la chauve-souris" is keyed
  // "cloak of the bat"), or without the bonus the name has ("Imp +1's
  // Ring" is keyed "imp s ring"). Nothing is lost by it: a weapon, a spell
  // or an item is read by its key only under its row's own name, so once
  // the name is replaced the words show it as it reads, key or no key. A
  // carried action is the one kind read otherwise: its key says which
  // attack the name ends with, so a beast form's "Wolf Bite" with a wolf
  // hidden is still the Bite, and reads so in the reader's language. Its
  // key stays unless it holds a word of a hidden name. Only what a roll was
  // made with or is against is read so (an object that says its kind,
  // under `used` or a save's or a check's `from`), and the engine's own ids
  // (engineIds) are no name, and stay.
  const keyed = [...whole].filter(Boolean);
  const inKey = keyed.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${keyed.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "u") : null;
  const hiddenWords = new Set(keyed.flatMap((name) => name.split(" ")).filter(Boolean));
  const holdsHiddenWord = (key: string) => key.split(" ").some((word) => hiddenWords.has(word));
  const unkeyed = (sent: unknown, kept: unknown): unknown => {
    const was = kept && typeof kept === "object" && !Array.isArray(kept) ? (kept as Record<string, unknown>) : null;
    const now = sent && typeof sent === "object" && !Array.isArray(sent) ? (sent as Record<string, unknown>) : null;
    if (!was || !now || typeof was.key !== "string" || typeof was.kind !== "string" || CLOSED_KINDS.has(was.kind)) {
      return sent;
    }
    const renamed = now.name !== was.name && (was.kind !== "action" || holdsHiddenWord(was.key));
    if (now.key === was.key && !inKey?.test(was.key) && !renamed) {
      return sent;
    }
    changed = true;
    return Object.fromEntries(Object.entries(now).filter(([field]) => field !== "key"));
  };
  const target = (value: unknown, opens = false): unknown => {
    const named = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
    if (!named || typeof named.name !== "string") {
      return walk(value);
    }
    // An object is named in a person's words, which are read as any text
    // is. It never opens a roll's words ("3d6 fire on the oak door"), so a
    // name replaced at its start is in lower case, as it was while the
    // roll's words were a sentence.
    if (named.kind === "object") {
      return midSentence({ ...named, name: walk(named.name) }, named);
    }
    const unseen = typeof named.id === "string" ? ids.has(named.id) : whole.has(textKey(named.name));
    if (unseen) {
      changed = true;
      return opens && isRoller(named, roller) ? UNSEEN_IN_FRONT : { kind: "unseen" };
    }
    // Someone of the story a check is about (kind "npc") is named from the
    // story's own roster, which is not among the creatures the table sees in
    // the fight: a hidden creature's name inside theirs is replaced as it is
    // in any text, and as it was while the roll's words were a sentence.
    // Where they roll and are named in front (`opens`: a die's `who`, "Mira:
    // whether they agree") the replacement keeps its capital; anywhere else
    // they stand after other words, and it is in lower case.
    if (named.kind === "npc") {
      const seen = { ...named, name: walk(named.name) };
      return opens ? seen : midSentence(seen, named);
    }
    return value;
  };
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      const next = value.replace(pattern, (_match, offset: number, whole: string) => {
        changed = true;
        const before = whole.slice(0, offset).trimEnd();
        return !before || /[.!?:]$/.test(before) ? "Someone unseen" : UNSEEN_NAME;
      });
      return next;
    }
    if (Array.isArray(value)) {
      return value.map(walk);
    }
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (writtenBefore(record, since)) {
        return value;
      }
      const out: Record<string, unknown> = {};
      const outer = roller;
      // A record that says who made it is a roll of its own: one inside
      // another's is read by its own roller, hidden or seen.
      const own = hiddenRoller(record, ids);
      roller = "attacker" in record ? own : roller;
      for (const [key, inner] of Object.entries(record)) {
        if (hiddenTarget(key, inner, ids)) {
          changed = true;
          out[key] = null;
          continue;
        }
        if (own && key === "attacker") {
          changed = true;
          out[key] = withoutId(walk(inner));
          continue;
        }
        // What a roll was made with opens its words, but beside a die: there
        // it is a second thing the die's sentence names after other words
        // ("Wild Magic Surge, ..."), so a name replaced at its start is in
        // lower case.
        const besideDie = key === "used" && isSaid("die", record.die);
        out[key] = ownId(key, inner) ? inner : key === "targets" && Array.isArray(inner) ? inner.map((one) => target(one)) : isSaid(key, inner) ? saidSeen(key, inner, target, walk, unkeyed) : key === "used" ? unkeyed(besideDie ? midSentence(engineIds(key, inner, walk) ?? walk(inner), inner) : (engineIds(key, inner, walk) ?? walk(inner)), inner) : (engineIds(key, inner, walk) ?? walk(inner));
      }
      roller = outer;
      // A tracker entry ({ name, hidden }) of a creature kept from the table.
      if (typeof record.name === "string" && "hidden" in record && out.name !== record.name) {
        out.hidden = true;
      }
      if (reworded(out, record, reword)) {
        changed = true;
      }
      return out;
    }
    return value;
  };
  const next = walk(payload);
  return changed ? (next as T) : payload;
}

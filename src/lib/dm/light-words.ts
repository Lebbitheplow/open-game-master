import type { ItemTag } from "@/lib/schemas/item-tags";
import { says, spokenAside } from "@/lib/dm/spoken-aside";

// What the players' own posts say of light (full epic run 2027-01-01). The
// server keeps one light burning for a group in the dark, and it asked only
// the sheets who should carry it. Hedda wrote "I light a torch" and Fen's was
// lit; Fen swam with his head under, and scouted unseen, with a torch in his
// hand; Vesper held her ring light up and a torch was lit beside it.
//
// The words are English, read at an English table only. Any other table goes
// by the sheets alone, as before: use_item lights a light there.
//
// Pure.

// A hero who is in the water, or keeps out of sight: nobody hands them a light.
const NO_LIGHT =
  /\b(?:(?<!\ba\s)swim|swims|swimming|dive|dives|diving|underwater|under\s+the\s+(?:surface|water)|head\s+under|(?:go|goes|going|slip|slips|slipping|climb|climbs|drop|drops|jump|jumps)\s+over\s+the\s+side|hide(?!\s+(?:things?|it|them|the|my|his|her|their|our|a|an)\b)|hides(?!\s+(?:things?|it|the|his|her|their|a|an)\b)|hiding|(?:stay|stays|keep|keeps|am|is)\s+hidden|unseen|sneak|sneaks|sneaking|creep|creeps|stealth|out\s+of\s+sight|(?:stay|stays|keep|keeps|keeping)\s+(?:low|quiet|to\s+the\s+shadows?)|quiet\s+as)\b/i;

export function keepsDark(post: string): boolean {
  return says(spokenAside(post), NO_LIGHT);
}

// Asked, wished, planned or somebody else's to do is no light yet: "Should I
// light a torch?", "I ask Fen to light a torch", "I light a torch if the lamp
// dies". The storyteller answers those, and lights what is lit by use_item.
const PLANNED =
  /\b(?:if|unless|until|when|once|before|as\s+soon\s+as)\b|\b(?:should|could|would|can|might|may)(?:\s+[\w'’-]+){0,2}\s*$|\b(?:ready|readies|prepare|prepares|plan|plans|want|wants|ask|asks|tell|tells|wait|waits|waiting|offer|offers|need|needs|like)\b(?:\s+[\w'’-]+){0,4}\s+to\s*$/i;
const ON_A_CONDITION = /^\s*,?\s*(?:if|unless|when|once|as\s+soon\s+as)\b/i;

// The words of a post that light something as a deed, or null.
function lighting(acts: string, pattern: RegExp): RegExpExecArray | null {
  for (const sentence of acts.split(/(?<=[.!?;])\s+|\n/)) {
    const found = /\?\s*$/.test(sentence) || !says(sentence, pattern) ? null : pattern.exec(sentence);
    if (found && !PLANNED.test(sentence.slice(0, found.index)) && !ON_A_CONDITION.test(sentence.slice(found.index + found[0].length))) {
      return found;
    }
  }
  return null;
}

// Not "a candle-sized glow".
const LIGHTS_NOUN = "(torch|lantern|lamp|candle)(?!-)";
const LIGHTING = new RegExp(`\\b(?:light|lights|relight|relights|kindle|kindles|strike|strikes)\\s+(?:up\\s+)?(?:a|an|one|my|his|her|their|our|another|the)\\s+(?:[\\w-]+\\s+){0,2}?${LIGHTS_NOUN}\\b`, "i");

export const LIGHT_TAGS: Readonly<Record<string, readonly ItemTag[]>> = {
  torch: ["torch"],
  lantern: ["lantern", "bullseye_lantern"],
  lamp: ["lamp"],
  candle: ["candle"],
};

// The light a post lights, and whose it is: the writer's own, or the one of
// the party a possessive names ("I relight Fen's torch"). Null for none, and
// for a light that hangs in the place ("the lantern" with the writer carrying
// none is the caller's to see: it looks for the thing in the pack).
export function lightLit(post: string, party: readonly { id: string; name: string }[], writer: string): { id: string; light: string } | null {
  const acts = spokenAside(post);
  for (const other of party) {
    const first = other.name.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{N}'’-]/gu, "") ?? "";
    const theirs = first.length >= 2 ? new RegExp(`\\b(?:light|lights|relight|relights)\\s+${first}['’]s\\s+${LIGHTS_NOUN}\\b`, "iu") : null;
    const found = theirs ? lighting(acts, theirs) : null;
    if (found) {
      return { id: other.id, light: found[1].toLowerCase() };
    }
  }
  const own = lighting(acts, LIGHTING);
  return own ? { id: writer, light: own[1].toLowerCase() } : null;
}

// Light made by magic, told in a post: a cantrip's glow on a ring, a cast
// Light. Nothing on the sheet says so, since no slot is spent and no tool is
// called for it.
const MAGIC_LIGHT =
  /\b(?:(?:ring|wand|staff|magic|magical|spell|witch|fairy)[- ]?light|(?:cast|casts)\s+(?:dancing\s+lights|light)\b|(?:light|lights|hold|holds|keep|keeps|raise|raises)\s+(?:up\s+)?(?:a|an|my|her|his|their)\s+(?:[\w-]+\s+){0,2}?glow|glow\s+on\s+(?:my|her|his|their)\s+\w+|prestidigitation['’]s\s+(?:\w+\s+)?(?:light|glow)|prestidigitation\s+(?:for|to\s+(?:make|light|shed|give))\s+(?:a\s+)?(?:[\w-]+\s+){0,2}?(?:light|glow))/i;
const LIGHT_ENDED = /\b(?:snuff|snuffs|douse|douses|put\s+out|puts\s+out|blow\s+out|blows\s+out|dim|dims|drop|drops)\s+(?:the|my|her|his|their|every|all)\s+(?:[\w-]+\s+)?(?:light|lights|lamp|glow)\b|\blights?\s+out\b/i;

// Whether a hero's posts, oldest first, leave a magic light of theirs
// burning: the newest word of it wins.
export function magicLightHeld(posts: readonly string[]): boolean {
  return posts.reduce((held, post) => {
    const acts = spokenAside(post);
    if (says(acts, LIGHT_ENDED)) {
      return false;
    }
    return held || lighting(acts, MAGIC_LIGHT) !== null;
  }, false);
}

// Whether a post lights anything: a torch, the lantern overhead, a glow.
export function lightPosted(post: string): boolean {
  const acts = spokenAside(post);
  return lighting(acts, LIGHTING) !== null || lighting(acts, MAGIC_LIGHT) !== null;
}

// The sense a check's own reason names beside sight. Dim light costs a check
// that relies on sight, and one made by ear or by touch does not: a hero
// under a boat "feels which way the current pulls and listens for bells" and
// rolled it at disadvantage for the dark water. "touch" stands for every
// sense but sight and hearing, which no light and no deafness costs.
const BY_EAR = /\b(?:listen|listens|listening|hear|hears|hearing|by\s+ear|overhear|overhears|eavesdrop|eavesdrops)\b/i;
const BY_TOUCH = /\b(?:feel|feels|feeling|touch|touches|by\s+touch|smell|smells|smelling|sniff|sniffs|sniffing|scent|taste|tastes|tasting)\b/i;

export function otherSense(reason: string): "hearing" | "touch" | null {
  return says(reason, BY_EAR) ? "hearing" : says(reason, BY_TOUCH) ? "touch" : null;
}

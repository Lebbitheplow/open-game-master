// Factions and reputation (docs/vtt-parity-implementation-plan.md section
// 6): the pure half. A faction has a stance toward the party and a power
// the world's arcs move; the party has a reputation with each, minus five
// to five, that leans every social check with one of its members.

import { containsPhrase, textKey } from "../language/text-logic.ts";
import { favourOf, rankForPrompt, topRank, type FactionKind, type FactionRank, type FactionValues, type FavourBook } from "./faction-ranks-logic.ts";

export const FACTION_ATTITUDES = ["hostile", "wary", "neutral", "friendly", "allied"] as const;
export type FactionAttitude = (typeof FACTION_ATTITUDES)[number];

export type Faction = {
  id: string;
  campaignId: string;
  name: string;
  blurb: string;
  // DM-only: what they are working toward.
  goal: string;
  attitude: FactionAttitude;
  // 0 (a rumour) to 5 (they run the city). DM-only.
  power: number;
  tags: string[];
  portraitPath: string;
  // A god is a faction whose standing each worshipper holds alone
  // (src/lib/dm/faction-ranks-logic.ts).
  kind: FactionKind;
  // What standing earns, lowest step first. Empty for a faction without.
  ranks: FactionRank[];
  // The deeds its people (or a god's worshippers) are judged by.
  values: FactionValues;
  // The party has not heard of it yet: no player is sent it, by name or
  // otherwise, until the story names it (src/lib/dm/factions-heard.ts) or
  // whoever steers the story shows it.
  hidden: boolean;
  // How far it reaches (the factions design, step 4), or "" while nobody
  // has said: an existing world reads as it always has. DM-only, as power
  // is, and power is read within it.
  reach: FactionReach;
  createdAt: string;
  updatedAt: string;
};

// Reach, narrowest first: "a street or village, a city, a region, a nation,
// many nations". It says how big a group is, where power says how strong it
// is at that size: "a gang at 5 rules its streets; an empire at 2 is a
// shaky empire and still dwarfs the gang".
export const FACTION_REACHES = ["local", "city", "region", "nation", "world"] as const;
export type FactionReach = (typeof FACTION_REACHES)[number] | "";

export function normalizeReach(raw: unknown): FactionReach {
  return FACTION_REACHES.includes(raw as (typeof FACTION_REACHES)[number]) ? (raw as FactionReach) : "";
}

// Widest first, unset last: the order the shelf sorts by.
export function reachOrder(reach: FactionReach): number {
  return reach ? FACTION_REACHES.length - 1 - FACTION_REACHES.indexOf(reach) : FACTION_REACHES.length;
}

const REACH_KEYS: Record<Exclude<FactionReach, "">, string> = { local: "A street or village", city: "A city", region: "A region", nation: "A nation", world: "Many nations" };

export function reachLabel(t: (key: string, vars?: Record<string, string | number>) => string, reach: FactionReach): string {
  return reach ? t(REACH_KEYS[reach]) : "";
}

// After "power 3/5" in the GM's block (English by protocol): the size that
// number is read within.
const REACH_WORDS: Record<Exclude<FactionReach, "">, string> = { local: " in a street or village", city: " in a city", region: " in a region", nation: " in a nation", world: " across many nations" };

// A group's power as the model is told it: the number, and the size it is
// read within where someone has said.
export function powerWords(faction: Pick<Faction, "power" | "reach">, of = "/"): string {
  return `power ${faction.power}${of}5${faction.reach ? REACH_WORDS[faction.reach] : ""}`;
}

export const REPUTATION_MIN = -5;
export const REPUTATION_MAX = 5;
export const POWER_MAX = 5;

export function clampReputation(value: number): number {
  return Math.max(REPUTATION_MIN, Math.min(REPUTATION_MAX, Math.round(value) || 0));
}

export function clampPower(value: number): number {
  return Math.max(0, Math.min(POWER_MAX, Math.round(value) || 0));
}

export function normalizeFactionAttitude(raw: unknown): FactionAttitude {
  return FACTION_ATTITUDES.includes(raw as FactionAttitude) ? (raw as FactionAttitude) : "neutral";
}

export function normalizeReputation(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (raw && typeof raw === "object") {
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      const number = Number(value);
      if (id && Number.isFinite(number) && number !== 0) {
        out[id] = clampReputation(number);
      }
    }
  }
  return out;
}

// The words a player sees for a standing, so the table never watches a
// number tick. The words are the dictionaries' (faction.standing.*); the
// showing surface passes its translator.
const STANDING_KEYS: Record<string, string> = {
  hunted: "hunted",
  disliked: "disliked",
  suspected: "suspected",
  unknown: "unknown",
  noticed: "noticed",
  trusted: "trusted",
  honoured: "honoured",
};

// The shape of a translator, as the pure sentence builders take it.
type T = (key: string, vars?: Record<string, string | number>) => string;

// The standing's raw word, which the DM's prompt quotes (English by
// protocol); reputationLabel is its reader-facing form.
function standingWord(value: number): string {
  if (value <= -4) return "hunted";
  if (value <= -2) return "disliked";
  if (value < 0) return "suspected";
  if (value === 0) return "unknown";
  if (value < 2) return "noticed";
  if (value < 4) return "trusted";
  return "honoured";
}

export function reputationLabel(t: T, value: number): string {
  return t(STANDING_KEYS[standingWord(value)] ?? "unknown");
}

// The standing's English word, pinned: the tool results and the prompt the
// model reads quote it (English by protocol), never the reader's language.
export function reputationWord(value: number): string {
  return standingWord(value);
}

// The attitude ladder's chip words, the same way (faction.attitude.*).
const ATTITUDE_KEYS: Record<FactionAttitude, string> = {
  hostile: "hostile",
  wary: "wary",
  neutral: "neutral",
  friendly: "friendly",
  allied: "allied",
};

export function attitudeLabel(t: T, attitude: FactionAttitude): string {
  return t(ATTITUDE_KEYS[attitude] ?? "neutral");
}

// A social check with a faction's member leans on the party's standing:
// each point of reputation is a point off the DC, each point against is a
// point on. Bounded by the reputation range itself.
export function reputationDcOffset(reputation: number): number {
  return 0 - clampReputation(reputation) || 0;
}

// The chapter tick (section 6): a faction's goal advances on background
// dice the way an NPC's does, and its power drifts with it. Returns the
// facts the world should record.
export function advanceFactionGoals(
  factions: Faction[],
  random: () => number = Math.random,
): Array<{ faction: Faction; power: number; fact: string }> {
  const out: Array<{ faction: Faction; power: number; fact: string }> = [];
  for (const faction of factions) {
    if (!faction.goal.trim()) {
      continue;
    }
    const roll = random();
    if (roll < 0.25) {
      const power = clampPower(faction.power + 1);
      out.push({ faction, power, fact: `${faction.name} gained ground toward: ${faction.goal}` });
    } else if (roll > 0.9) {
      const power = clampPower(faction.power - 1);
      out.push({ faction, power, fact: `${faction.name} suffered a setback in: ${faction.goal}` });
    }
  }
  return out;
}

// A world arc names a faction when the faction's whole name stands in the
// arc's own name or driver as whole words, never inside another word ("the
// Ashford Rebellion" names no Ash); a rung reached moves that faction's
// power.
export function factionsNamedBy(text: string, factions: Faction[]): Faction[] {
  return factions.filter((faction) => Boolean(textKey(faction.name)) && containsPhrase(text, faction.name));
}

// A line of play read for faction names: what it says and when.
export type NamedLine = { content: string; createdAt: string };
// An NPC who belongs to a faction: naming them deals with the faction.
export type FactionMember = { name: string; factionId: string };

function namesFaction(text: string, faction: Faction, members: readonly FactionMember[]): boolean {
  return (
    (Boolean(textKey(faction.name)) && containsPhrase(text, faction.name)) ||
    members.some((member) => member.factionId === faction.id && Boolean(textKey(member.name)) && containsPhrase(text, member.name))
  );
}

// How many of the lines name each faction, by its name or a member's,
// since its standing last moved (issue 870: 56 GM turns named one faction
// and its standing never moved, because nothing showed the GM it was being
// dealt with). Factions named in none are left out.
export function factionsNamedSince(
  factions: readonly Faction[],
  lines: readonly NamedLine[],
  members: readonly FactionMember[],
  movedAt: Readonly<Record<string, string>>,
): Map<string, number> {
  const named = new Map<string, number>();
  for (const faction of factions) {
    const since = movedAt[faction.id] ?? "";
    const count = lines.filter((line) => line.createdAt > since && namesFaction(line.content, faction, members)).length;
    if (count > 0) {
      named.set(faction.id, count);
    }
  }
  return named;
}

// The factions a chapter dealt with whose standing did not move during it:
// named in its play, unmoved since it began. The next GM turn is asked to
// settle each once (src/lib/dm/faction-attention.ts).
export function factionsToSettle(
  factions: readonly Faction[],
  transcript: string,
  members: readonly FactionMember[],
  movedAt: Readonly<Record<string, string>>,
  chapterStartedAt: string,
): string[] {
  return factions
    .filter((faction) => (movedAt[faction.id] ?? "") < chapterStartedAt && namesFaction(transcript, faction, members))
    .map((faction) => faction.id)
    .slice(0, 6);
}

// A faction named this often since its standing last moved is marked in the
// GM's block: once is a passing mention, twice is the party dealing with them.
export const NAMED_MARK_AT = 2;

// When standing moves, in the GM's block: the tool's description alone said
// how, never when, and a 589-turn campaign called it 0 times (issue 870).
// A deed relationship_beat records moves standing by itself (faction-
// deeds.ts), so the rule leaves those out and the tool is for the rest.
export const FACTION_RULE =
  "Standing (-5 to +5) moves through adjust_reputation, and a member's social checks lean on it; a deed recorded with relationship_beat moves it by itself. Call it for the rest a faction's people see or hear of: a bargain kept or broken, a job finished or failed for them, work for or against their goal. +1 or -1, +2 or -2 for one they will remember, before narrating their reaction; ordinary talk moves nothing.";

// Said only on a table with a god: its favour is each worshipper's own.
// The rest of the table knows whom they worship and nothing more, so the
// narration must not give it away (faction-ranks.ts).
const GOD_RULE = " A god's favour is each worshipper's own and private: adjust_reputation names the character, and only that player learns of it.";

// Each god's worshippers, for a god's line: who names it patron, and anyone
// whose favour with it has moved.
export type GodsView = { favour: FavourBook; patrons: Readonly<Record<string, string>>; characters: ReadonlyArray<{ id: string; name: string }>; namesOnly?: boolean };

function godLine(faction: Faction, gods: GodsView): string {
  if (gods.namesOnly) {
    const names = gods.characters.filter((character) => gods.patrons[character.id] === faction.id).map((character) => character.name);
    return `- ${faction.name} (a god; worshipped by ${names.length ? names.join(", ") : "nobody yet"})`;
  }
  const faithful = gods.characters
    .filter((character) => gods.patrons[character.id] === faction.id || favourOf(gods.favour, character.id, faction.id) !== 0)
    .map((character) => {
      const favour = favourOf(gods.favour, character.id, faction.id);
      const rank = topRank(faction.ranks ?? [], favour);
      return `${character.name}${gods.patrons[character.id] === faction.id ? "" : " (not a worshipper)"} ${favour >= 0 ? "+" : ""}${favour}${rank ? ` ${rank.name}` : ""}`;
    });
  return `- ${faction.name} (a god; favour: ${faithful.length ? faithful.join(", ") : "nobody worships it yet"})`;
}

// The factions block for the prompt: the DM's version carries power and
// goal, the player's carries only how each faction stands.
export function renderFactionsForPrompt(
  factions: Faction[],
  reputation: Record<string, number>,
  dmView: boolean,
  // The GM's view only: how often each faction was named since its standing
  // last moved, and the ones a chapter that just closed dealt with.
  // `scene`: the ones the scene itself brings in (the fight's, the place's).
  // Where it is given, a faction that does not matter in the scene gets a
  // short line (the factions design, step 4: "the AI gets full details only
  // for the groups that matter in the scene"); a caller that gives none
  // reads every line whole, as before. `recent`: the ones the lines name,
  // though their standing moved since; they matter in the scene too.
  attention: { named: ReadonlyMap<string, number>; settle: readonly string[]; scene?: ReadonlySet<string>; recent?: ReadonlySet<string> } = { named: new Map(), settle: [] },
  gods: GodsView = { favour: {}, patrons: {}, characters: [] },
  // How the groups stand in law and with one another (the factions design,
  // step 3; src/lib/world/law.ts). `mark`: "outlawed here" or "welcome
  // here" for the place the party stands in, said on every line, short ones
  // too: the party may walk in with a group nobody has named lately.
  // `tie`: one group's stance toward another ("enemy of X"), said only
  // where both matter in the scene; Ask and search_lore answer the rest.
  law: { mark: (factionId: string) => string; tie: (fromId: string, toId: string) => string } | null = null,
): string {
  if (!factions.length) {
    return "";
  }
  // The factions in play first, so the twelve listed are the ones that matter.
  // What matters in the scene: dealt with by the chapter that just closed,
  // named in the recent lines (itself or one of its people), brought in by
  // the scene, or a god a character serves or stands with (its favour is
  // rules, read every turn).
  const scene = attention.scene;
  const served = (faction: Faction) => faction.kind === "deity" && gods.characters.some((character) => gods.patrons[character.id] === faction.id || favourOf(gods.favour, character.id, faction.id) !== 0);
  const matters = (faction: Faction) => !scene || attention.settle.includes(faction.id) || (attention.named.get(faction.id) ?? 0) > 0 || attention.recent?.has(faction.id) || scene.has(faction.id) || served(faction);
  // After those, a served god, then whoever the party has standing with: on a
  // long shelf the ones left out are the ones with nothing between them.
  const inPlay = (faction: Faction) =>
    (attention.settle.includes(faction.id) ? 1000 : 0) +
    (scene?.has(faction.id) ? 100 : 0) +
    (attention.named.get(faction.id) ?? 0) +
    (served(faction) || attention.recent?.has(faction.id) ? 0.9 : 0) +
    Math.min(5, Math.abs(reputation[faction.id] ?? 0)) / 10;
  const ordered = dmView ? [...factions].sort((a, b) => inPlay(b) - inPlay(a)) : factions;
  const twelve = ordered.slice(0, 12);
  // A whole line weighs about three short ones. A fight, the land's ruler and
  // whoever holds the town can each bring one in at once, on the call with the
  // least room, so each whole line past the first (three at most: nine are
  // always listed) takes the place of a group off the scene that the party has
  // no standing with, never of any other.
  const stranger = (faction: Faction) => dmView && !matters(faction) && (reputation[faction.id] ?? 0) === 0;
  const listed = Math.max(twelve.filter((faction) => !stranger(faction)).length, 12 - Math.min(3, Math.max(0, twelve.filter(matters).length - 1)));
  const lines = (dmView && scene ? twelve.slice(0, listed) : twelve).map((faction) => {
    const standing = reputation[faction.id] ?? 0;
    // A rank part only where the faction has ranks: a table without pays
    // nothing for them.
    const rank = faction.kind === "deity" ? "" : rankForPrompt(faction.ranks ?? [], standing);
    const base =
      faction.kind === "deity"
        ? godLine(faction, dmView ? gods : { ...gods, namesOnly: true })
        : dmView && scene && standing === 0 && !rank
          ? // Nothing between them says so once, in the number.
            `- ${faction.name} (${faction.attitude} to the party, +0)`
          : `- ${faction.name} (${faction.attitude} to the party; the party is ${standingWord(standing)} to them, ${standing >= 0 ? "+" : ""}${standing}${rank ? `; ${rank}` : ""})`;
    const outlaw = law?.mark(faction.id);
    const inLaw = outlaw ? ` | ${outlaw}` : "";
    if (!dmView) {
      return `${base}${faction.blurb ? `: ${faction.blurb}` : ""}${inLaw}`;
    }
    const named = attention.named.get(faction.id) ?? 0;
    const size = powerWords(faction);
    // Off the scene: who they are to the party and how strong, no more. The
    // blurb and the goal come back the turn after the group is named.
    if (!matters(faction)) {
      return `${base} | ${size}${faction.hidden ? " | the party has not heard of it" : ""}${inLaw}`;
    }
    const ties = law ? factions.filter((other) => other.id !== faction.id && matters(other)).map((other) => law.tie(faction.id, other.id)).filter(Boolean).join(", ") : "";
    const mark = `${faction.hidden ? " | the party has not heard of it" : ""}${named >= NAMED_MARK_AT ? ` | named in ${named} recent lines since its standing last moved` : ""}`;
    return `${base}: ${faction.blurb}${faction.goal ? ` | GOAL (GM-only): ${faction.goal}` : ""} | ${size}${mark}${inLaw}${ties ? ` | ${ties}` : ""}`;
  });
  if (!dmView) {
    return `FACTIONS (standing shifts through adjust_reputation; a member's social checks lean on it):\n${lines.join("\n")}`;
  }
  const settle = attention.settle.map((id) => factions.find((faction) => faction.id === id)?.name).filter((name): name is string => Boolean(name));
  const settleLine = settle.length
    ? `\nThe chapter that just closed dealt with ${settle.join(", ")}, and the party's standing with ${settle.length === 1 ? "it" : "them"} did not move. Settle each once now with adjust_reputation if what the party did there earned regard or a grievance; leave it if nothing did.`
    : "";
  return `FACTIONS. ${FACTION_RULE}${factions.some((faction) => faction.kind === "deity") ? GOD_RULE : ""}\n${lines.join("\n")}${settleLine}`;
}

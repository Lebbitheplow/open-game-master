// The body of a tracked NPC, as the server keeps it:
// whether they are free or someone's prisoner, what holds them, and whether
// they stand, bleed, lie senseless or are dead. Before this sheet the only
// physical fact about an NPC was a free-text location the narrator rewrote
// when it remembered to, so a prisoner taken at the mill stayed "at the mill"
// in the record while the party marched him to town, fell off the roster's
// head, and was forgotten for a night of play. The GM declares a change with
// npc_state; the server stores it, keeps it self-consistent, and shows it on
// the NPC's roster line every turn. Ported from carlitose's fork (PR #1000).
//
// Dependency-free so scripts/test-npc-state.mjs can drive it.

import { containsPhrase, textKey } from "../language/text-logic.ts";
import { parseMindHolds, parseMindKnown, type MindHold, type MindKnown } from "./mind-hold-logic.ts";

export const NPC_CUSTODY = ["free", "captive"] as const;
export const NPC_RESTRAINTS = ["none", "bound", "chained", "locked_up"] as const;
export const NPC_CONDITIONS = ["up", "wounded", "unconscious", "dead"] as const;

export type NpcCustody = (typeof NPC_CUSTODY)[number];
export type NpcRestraint = (typeof NPC_RESTRAINTS)[number];
export type NpcCondition = (typeof NPC_CONDITIONS)[number];

// Story things they carry (a ledger, a key, a seal), not ordinary gear.
export const NPC_CARRIES_MAX = 8;
export const NPC_CARRIED_MAX_CHARS = 60;

export type NpcState = {
  custody: NpcCustody;
  // Who holds them, by name: a character or another NPC. "" while free.
  heldBy: string;
  restraint: NpcRestraint;
  condition: NpcCondition;
  // Travels with the party: their place follows the party's (followers).
  withParty: boolean;
  // Their weapons taken from them.
  disarmed: boolean;
  // What they carry that matters to the story; notes, not an inventory.
  carries: string[];
  // Cowed by a threat (social_check intimidate that worked): who made it and
  // where. They comply while the threat holds, which is while the party is
  // still at that place; set only while it stands (npcCowedBy).
  cowed?: { by: string; place: string };
  // Who had held them when they were last let go. Somebody the party held
  // goes along with it and is no fighter of its own (party-npcs-fight.ts).
  freedBy?: string;
  // What a spell or a feature has put on their mind, each until it ends
  // (mind-hold.ts), and the charm they found out about when it was over.
  minds?: MindHold[];
  known?: MindKnown;
};

export const DEFAULT_NPC_STATE: NpcState = { custody: "free", heldBy: "", restraint: "none", condition: "up", withParty: false, disarmed: false, carries: [] };

// A declared change; a field left out stays as it was.
export type NpcStatePatch = Partial<NpcState>;

function oneOf<T extends string>(values: readonly T[], value: unknown, fallback: T): T {
  return typeof value === "string" && (values as readonly string[]).includes(value) ? (value as T) : fallback;
}

// The stored column ('' or JSON) read back; anything unreadable is the default,
// so a row written before the sheet existed reads as a free, unbound, standing NPC.
export function parseNpcState(raw: string | null | undefined): NpcState {
  if (!raw) {
    return { ...DEFAULT_NPC_STATE };
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_NPC_STATE };
  }
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const custody = oneOf(NPC_CUSTODY, record.custody, DEFAULT_NPC_STATE.custody);
  const threat = record.cowed && typeof record.cowed === "object" ? (record.cowed as Record<string, unknown>) : null;
  const cowed = threat && typeof threat.by === "string" && threat.by.trim() ? { by: threat.by.trim().slice(0, 80), place: typeof threat.place === "string" ? threat.place.trim().slice(0, 120) : "" } : null;
  const minds = parseMindHolds(record.minds);
  const known = parseMindKnown(record.known);
  return {
    ...(cowed ? { cowed } : {}),
    ...(typeof record.freedBy === "string" && record.freedBy.trim() ? { freedBy: record.freedBy.trim().slice(0, 80) } : {}),
    ...(minds.length ? { minds } : {}),
    ...(known ? { known } : {}),
    custody,
    heldBy: custody === "captive" && typeof record.heldBy === "string" ? record.heldBy.trim().slice(0, 80) : "",
    restraint: oneOf(NPC_RESTRAINTS, record.restraint, DEFAULT_NPC_STATE.restraint),
    condition: oneOf(NPC_CONDITIONS, record.condition, DEFAULT_NPC_STATE.condition),
    withParty: record.withParty === true,
    disarmed: record.disarmed === true,
    carries: Array.isArray(record.carries)
      ? record.carries.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim().slice(0, NPC_CARRIED_MAX_CHARS)).slice(0, NPC_CARRIES_MAX)
      : [],
  };
}

export function isDefaultNpcState(state: NpcState): boolean {
  return (
    state.custody === DEFAULT_NPC_STATE.custody &&
    state.restraint === DEFAULT_NPC_STATE.restraint &&
    state.condition === DEFAULT_NPC_STATE.condition &&
    state.withParty === DEFAULT_NPC_STATE.withParty &&
    !state.disarmed &&
    state.carries.length === 0 &&
    !state.cowed &&
    !state.freedBy &&
    !state.minds?.length &&
    !state.known
  );
}

// '' for the default, so an untouched row keeps its empty column.
export function serializeNpcState(state: NpcState): string {
  return isDefaultNpcState(state) ? "" : JSON.stringify(state);
}

// The declared change applied, or why it cannot be: what to correct, in the
// words the GM reads. Freeing someone frees them of their bonds too; the dead
// are not taken prisoner or tied up anew, and stay dead.
export function applyNpcStatePatch(current: NpcState, patch: NpcStatePatch): { state: NpcState } | { error: string } {
  const next: NpcState = { ...current };
  if (patch.condition) {
    next.condition = patch.condition;
  }
  if (patch.custody === "free") {
    if (current.custody === "captive" && current.heldBy) {
      next.freedBy = current.heldBy;
    }
    next.custody = "free";
    next.heldBy = "";
    next.restraint = "none";
  } else if (patch.custody === "captive" || (patch.heldBy && patch.heldBy.trim())) {
    const heldBy = (patch.heldBy ?? (current.custody === "captive" ? current.heldBy : "")).trim();
    if (!heldBy) {
      return { error: "custody captive needs heldBy: the name of whoever holds them." };
    }
    next.custody = "captive";
    next.heldBy = heldBy.slice(0, 80);
  }
  if (patch.restraint) {
    next.restraint = patch.restraint;
  }
  if (typeof patch.withParty === "boolean") {
    next.withParty = patch.withParty;
  }
  if (typeof patch.disarmed === "boolean") {
    next.disarmed = patch.disarmed;
  }
  if (patch.carries) {
    const carries = patch.carries.map((item) => item.trim()).filter(Boolean);
    if (carries.length > NPC_CARRIES_MAX) {
      return { error: `carries lists ${carries.length} things, over the limit of ${NPC_CARRIES_MAX}: keep only what matters to the story.` };
    }
    const long = carries.find((item) => item.length > NPC_CARRIED_MAX_CHARS);
    if (long) {
      return { error: `"${long.slice(0, 40)}..." is over ${NPC_CARRIED_MAX_CHARS} characters: name the thing, not its story.` };
    }
    next.carries = carries;
  }
  if (current.condition === "dead" && next.condition !== "dead") {
    return { error: "they are dead on the record; the dead do not get up. Leave condition dead." };
  }
  if (current.condition === "dead" && (patch.custody === "captive" || patch.restraint)) {
    return { error: "they are dead on the record: a body is not taken prisoner or tied up. Leave them as they are." };
  }
  return { state: next };
}

const RESTRAINT_WORDS: Record<NpcRestraint, string> = { none: "", bound: "bound", chained: "in chains", locked_up: "locked up" };
const CONDITION_WORDS: Record<NpcCondition, string> = { up: "", wounded: "wounded", unconscious: "unconscious", dead: "dead" };

// The roster line's words for what is not the default ("prisoner of Mara,
// in chains, wounded"), '' for a free, unbound, standing NPC so their line
// reads exactly as before the sheet.
//
// `apart`: who of a split party they are with, when that is not the group the
// scene is with. In a scene at another place the line still read "with the
// party", and a storyteller put a guide who stood with the other three at
// the lone hero's side too, then told the three she had gone (arc run
// 2026-12-26).
export function npcStateWords(state: NpcState, apart = ""): string {
  return [
    state.custody === "captive" ? `prisoner of ${state.heldBy}` : "",
    RESTRAINT_WORDS[state.restraint],
    CONDITION_WORDS[state.condition],
    state.withParty ? (apart ? `with ${apart}, NOT IN THIS SCENE` : "with the party") : "",
    state.disarmed ? "disarmed" : "",
    state.carries.length ? `carries ${state.carries.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

// The same as the end of a sentence about them. What they carry is no state
// they are in: "Lobb is now carries the ledger" was told to the model as its
// own record (full epic run 2027-01-01, S2).
export function npcIsNow(state: NpcState): string {
  const words = npcStateWords({ ...state, carries: [] }) || "free and on their feet";
  return `is now ${words}${state.carries.length ? ` and carries ${state.carries.join("; ")}` : ""}`;
}

// Who cows them now, or null: the threat holds while the party is where it
// was made (a mark with no place holds until it is lifted). Intimidation
// makes someone comply, never a friend, and only while the one who made the
// threat is there to make it good (arc run 2026-12-26, F25).
export function npcCowedBy(state: NpcState, partyPlace: string, samePlace: (a: string, b: string) => boolean): string | null {
  if (!state.cowed) {
    return null;
  }
  return !state.cowed.place || !partyPlace || samePlace(state.cowed.place, partyPlace) ? state.cowed.by : null;
}

export function cowedWords(by: string): string {
  return `cowed by ${by}: complies while the threat holds, and is no friend for it`;
}

// Whether the roster keeps them near its head wherever the record puts them:
// a prisoner goes where their captor goes, and must not slide off the list.
export function npcStateKeepsInView(state: NpcState): boolean {
  return state.custody === "captive" || state.withParty;
}

export type FollowerCandidate = { id: string; name: string; aliases?: readonly string[]; state: NpcState };

// What a GM writes for the party itself as a prisoner's keeper, in the
// table languages: "the party", "us". Any keeper with "party" in it is the
// party's too ("the party's guards").
const PARTY_KEEPERS = new Set(
  ["party", "the party", "us", "we", "the heroes", "the group", "the company", "the adventurers", "il gruppo", "noi", "el grupo", "nosotros", "le groupe", "nous"].map(textKey),
);

// What joins two keepers in a list, in the table languages.
const KEEPER_JOINS = new Set(["and", "e", "y", "et"]);

// Whether a prisoner's keeper is the party: the party itself, or one or more
// of its characters, by full name or by one word of it ("Veyra" for Ser
// Veyra, "Mike and Veyra"). party is every character's name, companions
// included.
export function keptByParty(heldBy: string, party: readonly string[]): boolean {
  const key = textKey(heldBy);
  if (!key) {
    return false;
  }
  if (PARTY_KEEPERS.has(key) || containsPhrase(heldBy, "party")) {
    return true;
  }
  // Each keeper a list names, whole: "Mike and Veyra" is mike, veyra.
  const parts: string[] = [];
  let part: string[] = [];
  for (const word of key.split(" ")) {
    if (KEEPER_JOINS.has(word)) {
      parts.push(part.join(" "));
      part = [];
    } else {
      part.push(word);
    }
  }
  parts.push(part.join(" "));
  return party.some((name) => {
    const full = textKey(name);
    if (!full) {
      return false;
    }
    const words = full.split(" ").filter((word) => word.length >= 3);
    return containsPhrase(heldBy, name) || parts.some((part) => words.includes(part));
  });
}

// Who goes where the party goes, by id: whoever travels with them, and every
// prisoner whose keeper does (the party, one of its characters, or an NPC
// who is followed in turn). A prisoner held by someone staying behind stays
// with them, and so does one held by someone the record does not know (the
// town watch, a magistrate never registered): being unknown says nothing of
// being with the party, and taking such a keeper for a hero once marched a
// prisoner the watch had cuffed at Mallowcross into every fight after it
// (issue 1466). party is every character's name; a prisoner of no one known
// who does go along is set withParty.
export function partyFollowers(npcs: readonly FollowerCandidate[], party: readonly string[] = []): string[] {
  const byName = new Map<string, FollowerCandidate>();
  for (const npc of npcs) {
    for (const name of [npc.name, ...(npc.aliases ?? [])]) {
      if (name && !byName.has(textKey(name))) {
        byName.set(textKey(name), npc);
      }
    }
  }
  const partyKeys = new Set(party.map(textKey));
  const decided = new Map<string, boolean>();
  const follows = (npc: FollowerCandidate, path: Set<string>): boolean => {
    const known = decided.get(npc.id);
    if (known !== undefined) {
      return known;
    }
    let result = false;
    if (npc.state.withParty) {
      result = true;
    } else if (npc.state.custody === "captive") {
      const found = byName.get(textKey(npc.state.heldBy));
      // A companion is tracked as an NPC too, with no withParty of their
      // own: kept by one is kept by the party.
      const keeper = found && !partyKeys.has(textKey(found.name)) ? found : undefined;
      if (keeper) {
        result = keeper.id !== npc.id && !path.has(keeper.id) && follows(keeper, new Set([...path, npc.id]));
      } else {
        result = keptByParty(npc.state.heldBy, party);
      }
    }
    decided.set(npc.id, result);
    return result;
  };
  return npcs.filter((npc) => follows(npc, new Set([npc.id]))).map((npc) => npc.id);
}

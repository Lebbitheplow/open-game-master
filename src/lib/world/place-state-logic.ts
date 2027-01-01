import { textKey } from "../language/text-logic.ts";

// What has happened to a place (the living world, Dec 2026): held by a
// faction, besieged, razed, ruined, plagued or abandoned, with why and when,
// and the states it had before. Pure, so scripts/test-place-states.mjs loads
// it directly; the rim is src/lib/world/place-changes.ts.
//
// A small fixed set rather than free text: the region map draws each one, the
// GM picks one from a list, and an arc rung written by a model names one the
// code can check. "Held by" is the one state that needs a faction; the others
// may name the faction behind them (besieged by the Iron Hand).
//
// Every state is either heard (the party knows it) or not. One the party has
// not heard is the GM's secret: the map, the place card and the news show it
// only to whoever runs the story, until the party arrives somewhere the word
// has reached (src/lib/world/news-logic.ts) or the GM lets them hear it.

export const PLACE_STATES = ["held", "besieged", "razed", "ruined", "plagued", "abandoned"] as const;
export type PlaceStateKind = (typeof PLACE_STATES)[number];

// Who changed it: the GM by hand, an off-screen world arc reaching a rung, or
// a progress clock filling.
export type PlaceChangeBy = "gm" | "arc" | "clock";

// Who did it, as the story has it: the party as a whole, the characters named,
// a faction, or the world on its own (a fever, a flood, time). Apart from
// `by`, which is only the hand that wrote the change down. A change the party
// or its characters caused moves standing with the factions that had a stake
// in the place (src/lib/world/place-credit-logic.ts).
export type PlaceCause =
  | { kind: "party" }
  | { kind: "characters"; ids: string[]; names: string[] }
  | { kind: "faction"; id: string; name: string }
  | { kind: "world" };

export const PLACE_CAUSE_CHARACTERS_MAX = 8;

export function byTheParty(cause: PlaceCause | null | undefined): boolean {
  return cause?.kind === "party" || cause?.kind === "characters";
}

// A cause as stored or sent, kept sound. An entry written before causes were
// kept reads as its faction's doing when it names one, the world's otherwise.
export function normalizePlaceCause(raw: unknown, faction: { id: string; name: string }): PlaceCause {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (source.kind === "party") return { kind: "party" };
  if (source.kind === "characters") {
    const list = (value: unknown, cap: number) =>
      (Array.isArray(value) ? value : []).map((entry) => text(entry, cap)).filter(Boolean).slice(0, PLACE_CAUSE_CHARACTERS_MAX);
    const ids = list(source.ids, 64);
    return ids.length ? { kind: "characters", ids, names: list(source.names, 80) } : { kind: "party" };
  }
  if (source.kind === "faction" && (text(source.id, 64) || text(source.name, 80))) {
    return { kind: "faction", id: text(source.id, 64), name: text(source.name, 80) };
  }
  if (source.kind === "world") return { kind: "world" };
  return faction.id || faction.name ? { kind: "faction", id: faction.id, name: faction.name } : { kind: "world" };
}

export type PlaceState = {
  kind: PlaceStateKind;
  // The faction holding it or behind it, by id and by name as it was then
  // (a faction deleted later still reads in the history).
  factionId: string;
  factionName: string;
  why: string;
  by: PlaceChangeBy;
  // The in-world date it happened ("Bloom 12, year 1"), and the real time.
  when: string;
  at: string;
  // The party knows it.
  heard: boolean;
  // Who did it. Left off what a player seat is sent unless it was the party's
  // own doing: who is behind a thing is the GM's to reveal.
  cause?: PlaceCause;
  // A war (src/lib/world/war-ends.ts): whose the place was when this faction
  // besieged, took or razed it. Kept with the deed, because who rules a place
  // changes: read from today's ruler, a conqueror named the new ruler had
  // never been at war, and the next ruler inherited a siege it had no part in.
  against?: { id: string; name: string };
  // The World links ("allied with") this deed ended, by id: put back when the
  // deed is undone, and still standing to a party that has not heard of it.
  endedTies?: string[];
};

// A history entry: a state the place had, or its return to peace (kind null).
export type PlaceHistoryEntry = Omit<PlaceState, "kind"> & { kind: PlaceStateKind | null };

export const PLACE_WHY_MAX = 200;
export const PLACE_HISTORY_MAX = 12;
// One public and one secret alliance a side is four; a file may carry more.
const ENDED_TIES_MAX = 8;

function text(value: unknown, cap: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, cap) : "";
}

export function isPlaceStateKind(value: unknown): value is PlaceStateKind {
  return (PLACE_STATES as readonly string[]).includes(String(value));
}

// The words a model or an author may use for a state, read into one of the
// six. "Captured", "occupied", "seized" are held; "burned" is razed.
const STATE_WORDS: Record<string, PlaceStateKind> = {
  held: "held",
  hold: "held",
  occupied: "held",
  captured: "held",
  seized: "held",
  conquered: "held",
  taken: "held",
  besieged: "besieged",
  siege: "besieged",
  "under siege": "besieged",
  razed: "razed",
  burned: "razed",
  burnt: "razed",
  destroyed: "razed",
  ruined: "ruined",
  ruins: "ruined",
  plagued: "plagued",
  plague: "plagued",
  sick: "plagued",
  abandoned: "abandoned",
  deserted: "abandoned",
  emptied: "abandoned",
};

export function readPlaceStateKind(raw: unknown): PlaceStateKind | null {
  if (typeof raw !== "string") return null;
  return STATE_WORDS[textKey(raw)] ?? null;
}

function normalizeEntry(raw: unknown, allowPeace: boolean): PlaceHistoryEntry | null {
  const source = raw as Record<string, unknown> | null;
  if (!source || typeof source !== "object") return null;
  const kind = isPlaceStateKind(source.kind) ? source.kind : null;
  if (!kind && !allowPeace) return null;
  const by: PlaceChangeBy = source.by === "arc" || source.by === "clock" ? source.by : "gm";
  const at = text(source.at, 40);
  if (!at) return null;
  const faction = { id: text(source.factionId, 64), name: text(source.factionName, 80) };
  const against = source.against && typeof source.against === "object" ? (source.against as Record<string, unknown>) : {};
  const endedTies = (Array.isArray(source.endedTies) ? source.endedTies : []).map((id) => text(id, 64)).filter(Boolean).slice(0, ENDED_TIES_MAX);
  return {
    kind,
    factionId: faction.id,
    factionName: faction.name,
    why: text(source.why, PLACE_WHY_MAX),
    by,
    when: text(source.when, 60),
    at,
    heard: source.heard === true,
    cause: normalizePlaceCause(source.cause, faction),
    ...(text(against.id, 64) ? { against: { id: text(against.id, 64), name: text(against.name, 80) } } : {}),
    ...(endedTies.length ? { endedTies } : {}),
  };
}

export function parsePlaceState(raw: string | null | undefined): PlaceState | null {
  if (!raw) return null;
  try {
    const entry = normalizeEntry(JSON.parse(raw), false);
    return entry && entry.kind ? (entry as PlaceState) : null;
  } catch {
    return null;
  }
}

export function parsePlaceHistory(raw: string | null | undefined): PlaceHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return (Array.isArray(parsed) ? parsed : [])
      .map((entry) => normalizeEntry(entry, true))
      .filter((entry): entry is PlaceHistoryEntry => entry !== null)
      .slice(-PLACE_HISTORY_MAX);
  } catch {
    return [];
  }
}

export type PlaceChange = {
  // null returns the place to peace.
  kind: PlaceStateKind | null;
  factionId?: string;
  factionName?: string;
  why?: string;
  by: PlaceChangeBy;
  when: string;
  at: string;
  heard: boolean;
  cause?: PlaceCause;
  against?: { id: string; name: string };
  endedTies?: string[];
};

export type PlaceChangeCheck = { error: string } | { change: PlaceChange };

// What a change must carry: a place held is held by someone.
export function checkPlaceChange(change: PlaceChange): PlaceChangeCheck {
  if (change.kind === "held" && !change.factionId && !text(change.factionName, 80)) {
    return { error: "A place that is held needs the faction holding it." };
  }
  return { change: { ...change, why: text(change.why, PLACE_WHY_MAX), factionName: text(change.factionName, 80), factionId: text(change.factionId, 64) } };
}

// The same state over again (the same kind, held by the same faction) is no
// change: an arc rung and a clock that both say the town is besieged write
// it once.
export function sameState(current: PlaceState | null, change: Pick<PlaceChange, "kind" | "factionId" | "factionName">): boolean {
  if (!current) return change.kind === null;
  if (current.kind !== change.kind) return false;
  const faction = change.factionId || "";
  return faction ? current.factionId === faction : textKey(current.factionName) === textKey(change.factionName ?? "");
}

// The place's new state and history. The history keeps every state the
// place had, newest last, each with whether the party heard of it; the
// state it moves to is the current one, not yet history.
export function applyPlaceChange(
  current: PlaceState | null,
  history: PlaceHistoryEntry[],
  change: PlaceChange,
): { state: PlaceState | null; history: PlaceHistoryEntry[] } {
  const entry: PlaceHistoryEntry = {
    kind: change.kind,
    factionId: change.factionId ?? "",
    factionName: change.factionName ?? "",
    why: text(change.why, PLACE_WHY_MAX),
    by: change.by,
    when: text(change.when, 60),
    at: change.at,
    heard: change.heard,
    cause: normalizePlaceCause(change.cause, { id: change.factionId ?? "", name: change.factionName ?? "" }),
    ...(change.against?.id ? { against: change.against } : {}),
    ...(change.endedTies?.length ? { endedTies: change.endedTies } : {}),
  };
  const kept = current ? [...history, current] : history;
  // The return to peace is history in its own right ("the siege lifted on
  // day 9"), kept only when something had been wrong.
  const withPeace = !change.kind && current ? [...kept, entry] : kept;
  return {
    state: change.kind ? (entry as PlaceState) : null,
    history: withPeace.slice(-PLACE_HISTORY_MAX),
  };
}

// What a seat may see of a place's state: whoever runs the story sees it all,
// a player only what the party has heard. A state the party has not heard
// leaves them the last one they did hear of, so a town they knew as held
// does not read as peaceful when it has since been razed in secret.
export function placeStateForSeat(
  state: PlaceState | null,
  history: PlaceHistoryEntry[],
  secrets: boolean,
  // The factions the party has not heard of: a place one of them holds is
  // held, and by whom is not said.
  hidden: ReadonlySet<string> = new Set(),
): { state: PlaceState | null; history: PlaceHistoryEntry[] } {
  if (secrets) return { state, history };
  const told = <Entry extends Pick<PlaceState, "cause" | "against" | "endedTies" | "factionId" | "factionName">>(entry: Entry): Entry =>
    withoutSecretCause(entry.factionId && hidden.has(entry.factionId) ? { ...entry, factionId: "", factionName: "" } : entry);
  const heardHistory = history.filter((entry) => entry.heard).map(told);
  if (!state || state.heard) return { state: state ? told(state) : null, history: heardHistory };
  const last = heardHistory[heardHistory.length - 1];
  return {
    state: last && last.kind ? (last as PlaceState) : null,
    history: last && last.kind ? heardHistory.slice(0, -1) : heardHistory,
  };
}

// What a player may read of an entry: the party's own doing stays on it (they
// were there), any other cause is taken off. That a faction is behind a siege
// already reads in the state's own words once the party has heard of it; who
// set a plague loose is the GM's secret.
// Whom it was done to and the alliances it ended are never the players'
// copy's to carry: a tie is known to them by the World link alone.
function withoutSecretCause<Entry extends Pick<PlaceState, "cause" | "against" | "endedTies">>(entry: Entry): Entry {
  const rest = { ...entry };
  delete rest.against;
  delete rest.endedTies;
  if (!byTheParty(entry.cause)) delete rest.cause;
  return rest;
}

// Who has the place: the faction holding it now, or the one that held it
// before a siege, a plague or a razing came over it. Peace recorded since, or
// no holder ever, is nobody.
export function ownerOf(state: PlaceState | null, history: readonly PlaceHistoryEntry[]): { id: string; name: string } | null {
  for (const entry of [...(state ? [state] : []), ...[...history].reverse()]) {
    if (!entry.kind) return null;
    if (entry.kind === "held") return entry.factionId || entry.factionName ? { id: entry.factionId, name: entry.factionName } : null;
  }
  return null;
}

// "the party", "Brakka and Tam", "Iron Hand", "" for the world on its own.
export function placeCauseWords(cause: PlaceCause | null | undefined): string {
  if (!cause || cause.kind === "world") return "";
  if (cause.kind === "party") return "the party";
  if (cause.kind === "faction") return cause.name;
  const names = cause.names.filter(Boolean);
  return names.length ? new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(names) : "the party";
}

// Marks the current state and every history entry as heard.
export function hearPlaceState(
  state: PlaceState | null,
  history: PlaceHistoryEntry[],
): { state: PlaceState | null; history: PlaceHistoryEntry[]; changed: boolean } {
  const changed = Boolean(state && !state.heard) || history.some((entry) => !entry.heard);
  return {
    state: state ? { ...state, heard: true } : null,
    history: history.map((entry) => (entry.heard ? entry : { ...entry, heard: true })),
    changed,
  };
}

// The plain words for a state, in English for the prompt and the news: the
// screens say them through their own translator (PlaceStateChip.tsx).
export function placeStateWords(state: Pick<PlaceState, "kind" | "factionName">): string {
  const by = state.factionName ? ` by ${state.factionName}` : "";
  switch (state.kind) {
    case "held":
      return `held${by || " by another power"}`;
    case "besieged":
      return `besieged${by}`;
    case "razed":
      return `razed${by}`;
    case "ruined":
      return "in ruins";
    case "plagued":
      return "stricken by plague";
    case "abandoned":
      return "abandoned";
  }
}

// One news line for a change: "Millbrook is now held by the Iron Hand: the
// garrison opened the gates." A return to peace says what ended.
export function placeNewsText(place: string, change: Pick<PlaceChange, "kind" | "factionName" | "why">, before: PlaceState | null): string {
  const why = text(change.why, PLACE_WHY_MAX);
  const tail = why ? `: ${why.replace(/[.!]+$/, "")}.` : ".";
  if (!change.kind) {
    const ended = before ? `is no longer ${placeStateWords(before)}` : "is at peace";
    return `${place} ${ended}${tail}`;
  }
  return `${place} is now ${placeStateWords({ kind: change.kind, factionName: change.factionName ?? "" })}${tail}`;
}

// GAME STATE: one short line per place the party stands in or may head to,
// only for a place with a state. Lean: the place, the state, the day.
export function placeStateLine(place: string, state: PlaceState): string {
  const since = state.when ? ` since ${state.when}` : "";
  const why = state.why ? ` (${state.why.slice(0, 90)})` : "";
  const unheard = state.heard ? "" : " [the party has not heard]";
  return `${place}: ${placeStateWords(state)}${since}${why}${unheard}`;
}

// A faction's colour on the region map and the place card: a hue from its id,
// so it is the same on every screen and needs no field anyone has to fill.
export function factionHue(factionId: string): number {
  let hash = 0;
  for (const char of factionId || "none") {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return hash % 360;
}

// The places a GAME STATE line is written for: where the party stands (and
// the bigger place that is part of), and the places its known routes lead
// to, which is where it can be heading. Capped, so a crossroads town with
// eight roads costs no more than three lines.
export function placesThatMatter(
  current: { name: string; parentName: string | null; connections: string[] } | null,
  stated: ReadonlyArray<{ name: string }>,
  cap = 3,
): string[] {
  if (!current) return [];
  const wanted = [current.name, current.parentName ?? "", ...current.connections].filter(Boolean);
  const out: string[] = [];
  for (const name of wanted) {
    const match = stated.find((place) => textKey(place.name) === textKey(name));
    if (match && !out.some((entry) => textKey(entry) === textKey(match.name))) {
      out.push(match.name);
    }
    if (out.length >= cap) break;
  }
  return out;
}

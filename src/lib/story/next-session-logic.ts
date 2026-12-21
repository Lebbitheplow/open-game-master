// The "Next session" page: what a GM wants on one sheet before the table
// sits down, gathered from the workshop's prep and the campaign's state
// rather than written by a model. The method is the short prep most GM
// advice teaches: a strong start, the secrets still to reveal and their
// clues, who is likely to turn up, the fights prepared, the treasure not yet
// found, and the threads left hanging.
//
// Everything here is chosen by rules a GM can read and disagree with, so the
// page works on a table with no model at all. Each line carries where it came
// from, so the page can link back to the panel that edits it.
//
// Pure by design: the rim (src/lib/db/next-session.ts) reads the rows and
// hands them in; scripts/test-next-session.mjs drives every choice here.

import { clockLine } from "./clocks-logic.ts";

// Where a line came from, for the link back: the campaign panel that holds
// it. `id` is the row's, where the panel can open one row.
export type SourceKind = "clock" | "secret" | "quest" | "npc" | "encounter" | "beat" | "event" | "item" | "scene";
export type Source = { kind: SourceKind; id?: string };

export type Line = { id: string; text: string; detail?: string; source: Source };

export type SecretBlock = { id: string; title: string; clues: Line[] };

export type NextSessionInput = {
  scene: string;
  // The beat the arc is on, and what is pending after it.
  activeBeat: { index: number; text: string; cardId?: string; npcs: string[] } | null;
  pendingBeats: Array<{ index: number; text: string; npcs: string[] }>;
  events: Array<{ id: string; name: string; trigger: string; status: "pending" | "fired" | "dropped" }>;
  clocks: Array<{ id: string; name: string; segments: number; filled: number; fills: string; attachKind: string; attachName: string }>;
  revelations: Array<{ id: string; title: string; learned: boolean }>;
  clues: Array<{ id: string; revelationId: string; text: string; with: string; delivered: boolean }>;
  quests: Array<{ id: string; title: string; status: string; objectives: Array<{ text: string; done: boolean }> }>;
  npcs: Array<{ id: string; name: string; trait: string; lastSeen: string; archived: boolean }>;
  // Names said in the last few scenes of the transcript, lowercased.
  recentText: string;
  encounters: Array<{ id: string; name: string; roster: string; cued: boolean }>;
  treasure: Array<{ id: string; name: string; where: string }>;
  // Every item name the party carries, lowercased, to leave found treasure out.
  carried: string[];
};

export type NextSession = {
  strongStart: Line | null;
  secrets: SecretBlock[];
  npcs: Line[];
  encounters: Line[];
  treasure: Line[];
  threads: Line[];
};

const MAX_NPCS = 8;
const MAX_THREADS = 10;
const MAX_ENCOUNTERS = 8;

function key(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function mentions(text: string, name: string): boolean {
  const wanted = key(name);
  if (wanted.length < 3) return false;
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}])${escaped}([^\\p{L}]|$)`, "u").test(text);
}

// A strong start, in order of how much it pulls the table in: a clock that
// filled is the world acting, so the session opens on it; then the beat the
// story is on; then a moment waiting to fire; then where the party stood.
export function strongStartOf(input: NextSessionInput): Line | null {
  const due = input.clocks.find((clock) => clock.filled >= clock.segments);
  if (due) {
    return {
      id: `start:clock:${due.id}`,
      text: `Open on what "${due.name}" promised: ${due.fills}`,
      detail: "Its clock has filled, so the world moves first and the party answers it.",
      source: { kind: "clock", id: due.id },
    };
  }
  if (input.activeBeat) {
    return {
      id: `start:beat:${input.activeBeat.index}`,
      text: `Start in the middle of it: ${input.activeBeat.text}`,
      detail: "The beat the story is on. Open with something already happening, not with the party deciding what to do.",
      source: { kind: "beat", id: String(input.activeBeat.index) },
    };
  }
  const event = input.events.find((entry) => entry.status === "pending");
  if (event) {
    return {
      id: `start:event:${event.id}`,
      text: `Open with ${event.name}`,
      detail: event.trigger ? `It waits on this: ${event.trigger}` : "A planned moment waiting for its scene.",
      source: { kind: "event", id: event.id },
    };
  }
  if (input.scene.trim()) {
    return {
      id: "start:scene",
      text: `Pick up where they left off: ${input.scene.trim()}`,
      detail: "Nothing on the arc is waiting, so start from the scene and give it a jolt.",
      source: { kind: "scene" },
    };
  }
  return null;
}

// The secrets the party has not learned, each with the clues still to give.
// A secret with no clue left to give is listed too, with nothing under it:
// that is the one the GM most needs to see.
export function openSecretsOf(input: NextSessionInput): SecretBlock[] {
  return input.revelations
    .filter((revelation) => !revelation.learned)
    .map((revelation) => ({
      id: revelation.id,
      title: revelation.title,
      clues: input.clues
        .filter((clue) => clue.revelationId === revelation.id && !clue.delivered)
        .map((clue) => ({
          id: `clue:${clue.id}`,
          text: clue.text,
          ...(clue.with ? { detail: `Found with ${clue.with}` } : {}),
          source: { kind: "secret" as const, id: revelation.id },
        })),
    }));
}

// Who is likely to appear: a person the story ahead names (the beat the arc
// is on and the next ones, an open quest), then a person seen in the last
// scenes, most recently seen first. Archived people are gone from the story.
export function likelyNpcsOf(input: NextSessionInput): Line[] {
  const ahead = [input.activeBeat, ...input.pendingBeats.slice(0, 3)].filter(Boolean).flatMap((beat) => beat!.npcs.map(key));
  const questText = key(
    input.quests
      .filter((quest) => quest.status === "active")
      .flatMap((quest) => [quest.title, ...quest.objectives.filter((objective) => !objective.done).map((objective) => objective.text)])
      .join(" \n "),
  );
  const recent = key(input.recentText);
  const scored = input.npcs
    .filter((npc) => !npc.archived)
    .map((npc) => {
      const named = ahead.includes(key(npc.name));
      const quest = mentions(questText, npc.name);
      const seen = mentions(recent, npc.name);
      const why = named ? "The story ahead names them." : quest ? "An open quest names them." : seen ? "Seen in the last scenes." : "";
      return { npc, score: (named ? 4 : 0) + (quest ? 2 : 0) + (seen ? 1 : 0), why };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.npc.lastSeen.localeCompare(a.npc.lastSeen));
  return scored.slice(0, MAX_NPCS).map(({ npc, why }) => ({
    id: `npc:${npc.id}`,
    text: npc.trait ? `${npc.name}, ${npc.trait}` : npc.name,
    detail: why,
    source: { kind: "npc", id: npc.id },
  }));
}

export function preparedEncountersOf(input: NextSessionInput): Line[] {
  return [...input.encounters]
    .sort((a, b) => Number(b.cued) - Number(a.cued))
    .slice(0, MAX_ENCOUNTERS)
    .map((encounter) => ({
      id: `encounter:${encounter.id}`,
      text: encounter.name,
      detail: [encounter.cued ? "Cued for the storyteller to run." : "", encounter.roster ? `Foes: ${encounter.roster}.` : "No foes picked yet."].filter(Boolean).join(" "),
      source: { kind: "encounter", id: encounter.id },
    }));
}

// Treasure the prep names that nobody in the party carries yet.
export function unfoundTreasureOf(input: NextSessionInput): Line[] {
  const carried = new Set(input.carried.map(key));
  const seen = new Set<string>();
  return input.treasure
    .filter((item) => {
      const name = key(item.name);
      if (!name || carried.has(name) || seen.has(name)) return false;
      seen.add(name);
      return true;
    })
    .map((item) => ({
      id: `item:${item.id}`,
      text: item.name,
      ...(item.where ? { detail: item.where } : {}),
      source: { kind: "item", id: item.id },
    }));
}

// What is left hanging: a clock that filled and has not been played, clocks
// close to full, open quests with what they still need, and the moments
// still waiting.
export function threadsOf(input: NextSessionInput): Line[] {
  const lines: Line[] = [];
  const clocks = [...input.clocks].sort((a, b) => b.filled / b.segments - a.filled / a.segments);
  for (const clock of clocks) {
    const ratio = clock.filled / clock.segments;
    if (ratio < 0.5) continue;
    lines.push({
      id: `thread:clock:${clock.id}`,
      text: clockLine(clock),
      detail: clock.filled >= clock.segments
        ? "Full: what it promised is due."
        : `${clock.segments - clock.filled} to go${clock.attachName ? `, for ${clock.attachName}` : ""}.`,
      source: { kind: "clock", id: clock.id },
    });
  }
  for (const quest of input.quests.filter((entry) => entry.status === "active")) {
    const open = quest.objectives.filter((objective) => !objective.done);
    lines.push({
      id: `thread:quest:${quest.id}`,
      text: quest.title,
      ...(open.length ? { detail: `Still to do: ${open.map((objective) => objective.text).join("; ")}` } : {}),
      source: { kind: "quest", id: quest.id },
    });
  }
  for (const event of input.events.filter((entry) => entry.status === "pending")) {
    lines.push({
      id: `thread:event:${event.id}`,
      text: event.name,
      ...(event.trigger ? { detail: event.trigger } : {}),
      source: { kind: "event", id: event.id },
    });
  }
  return lines.slice(0, MAX_THREADS);
}

export function nextSessionOf(input: NextSessionInput): NextSession {
  return {
    strongStart: strongStartOf(input),
    secrets: openSecretsOf(input),
    npcs: likelyNpcsOf(input),
    encounters: preparedEncountersOf(input),
    treasure: unfoundTreasureOf(input),
    threads: threadsOf(input),
  };
}

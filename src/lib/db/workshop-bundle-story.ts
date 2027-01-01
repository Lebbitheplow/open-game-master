import { secretsIn } from "@/lib/db/card-secrets";
import { insertStoryClock, listStoryClocks } from "@/lib/db/story-clocks";
import { insertStoryClue, listStoryClues } from "@/lib/db/story-clues";
import { listBeats } from "@/lib/db/workshop-beats";
import { normalizeClock } from "@/lib/story/clocks-logic";
import type { WorkshopBundle } from "@/lib/workshop/bundle-schema";

// A workshop's clues and clocks, out to a bundle and in from one. Split from
// workshop-bundle-export.ts and workshop-bundle.ts, which are past their size,
// the way the themes and the realms were.
//
// Out: every pick becomes an index into the bundle's own arrays (the board,
// the cast, the places, the factions), so it lands on the row that index
// becomes on the other side. A clock's history travels whole: how a clock got
// to where it is is part of what the author shares. A clue's delivery does
// not travel, because a workshop is prep and nothing in it was given to
// anybody.

type IndexOf = (id: string) => number | null;

export function storyForBundle(
  workshopId: string,
  index: { beat: IndexOf; npc: IndexOf; location: IndexOf; faction: IndexOf },
  // Part of a workshop (src/lib/book/book-pick-logic.ts), or null for all.
  picks: ((kind: "clock" | "secret", id: string) => boolean) | null = null,
): Pick<WorkshopBundle, "clues" | "clocks"> & { clockIds: string[] } {
  const secrets = new Set([...secretsIn(workshopId).keys(), ...listBeats(workshopId).map((beat) => beat.links.secretId)]);
  // A clue goes with the secret it reveals; one that reveals nothing yet goes
  // with whoever or whatever it points at.
  const clueKept = (clue: ReturnType<typeof listStoryClues>[number]) =>
    clue.revelationId
      ? index.beat(clue.revelationId) !== null || Boolean(picks?.("secret", clue.revelationId))
      : Boolean(clue.target && clue.target.kind !== "item" && index[clue.target.kind](clue.target.id) !== null);
  const clues = listStoryClues(workshopId).filter((clue) => !picks || clueKept(clue)).map((clue) => ({
    revelation: clue.revelationId ? index.beat(clue.revelationId) : null,
    ...(secrets.has(clue.revelationId) ? { secret: clue.revelationId } : {}),
    text: clue.text,
    target: clue.target
      ? {
          kind: clue.target.kind,
          index: clue.target.kind === "item" ? null : index[clue.target.kind](clue.target.id),
          name: clue.target.name,
        }
      : null,
  }));
  const clockRows = listStoryClocks(workshopId).filter((clock) => !picks || picks("clock", clock.id));
  const clocks = clockRows.map((clock) => ({
    name: clock.name,
    segments: clock.segments,
    filled: clock.filled,
    attach: {
      kind: clock.attachKind,
      index: clock.attachKind === "faction" ? index.faction(clock.attachId) : clock.attachKind === "quest" ? index.beat(clock.attachId) : null,
    },
    fills: clock.fills,
    pace: clock.pace,
    history: clock.history,
    // By names (src/lib/story/clocks-logic.ts ClockPlaceEffect): they mean
    // the same in the workshop that opens the bundle.
    ...(clock.placeEffect ? { placeEffect: clock.placeEffect } : {}),
  }));
  return { clues, clocks, clockIds: clockRows.map((clock) => clock.id) };
}

// In: each index read back through the ids the import gave the rows. A pick
// whose index named nothing that arrived is dropped, and the clue or clock
// kept, which is what the board does with a card's broken link.
export function writeBundleStory(
  workshopId: string,
  bundle: Pick<WorkshopBundle, "clues" | "clocks">,
  ids: { beats: string[]; npcs: string[]; locations: string[]; factions: string[] },
  // The ids of the secrets the bundle's WorldForge document carries, and of
  // any its cards found in the shared workshop: a clue on one of them keeps
  // pointing at it, whether or not a card uses it too.
  secrets: ReadonlySet<string> = new Set(),
): number {
  const at = (list: string[], index: number | null) => (index === null ? "" : list[index] ?? "");
  let written = 0;
  for (const clue of bundle.clues ?? []) {
    const target = clue.target
      ? clue.target.kind === "item"
        ? clue.target.name
          ? { kind: "item" as const, id: clue.target.name, name: clue.target.name }
          : null
        : (() => {
            const list = clue.target.kind === "npc" ? ids.npcs : clue.target.kind === "location" ? ids.locations : ids.factions;
            const id = at(list, clue.target.index);
            return id ? { kind: clue.target.kind, id, name: clue.target.name } : null;
          })()
      : null;
    const revelationId = clue.secret && secrets.has(clue.secret) ? clue.secret : at(ids.beats, clue.revelation);
    const made = insertStoryClue(workshopId, { revelationId, text: clue.text, target });
    if (!("error" in made)) written += 1;
  }
  const now = new Date().toISOString();
  for (const raw of bundle.clocks ?? []) {
    const attachId = raw.attach.kind === "faction" ? at(ids.factions, raw.attach.index) : raw.attach.kind === "quest" ? at(ids.beats, raw.attach.index) : "";
    const clock = normalizeClock(
      { ...raw, attachKind: attachId ? raw.attach.kind : "threat", attachId, filledAt: raw.filled >= raw.segments ? now : null },
      now,
    );
    if (!clock) continue;
    const made = insertStoryClock(workshopId, clock);
    if (!("error" in made)) written += 1;
  }
  return written;
}

import { getCampaignById, setStoryArc, type Campaign } from "@/lib/db/campaigns";
import { upsertPrepCards } from "@/lib/db/prep-cards";
import {
  getStoryClue,
  listRevelations,
  setRevelationLearned,
  setStoryClueDelivered,
  type Revelation,
} from "@/lib/db/story-clues";
import { getStoryClock, listStoryClocks, saveStoryClockState } from "@/lib/db/story-clocks";
import { addPlannedEvents } from "@/lib/dm/arc-logic";
import { tableNote } from "@/lib/dm/between-io";
import type { ToolError } from "@/lib/dm/tool-errors";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { findNamed, textKey } from "@/lib/language/text-logic";
import { clockPlaceFaction, dawnTicks, moveClock, type ClockMover, type StoryClock } from "@/lib/story/clocks-logic";
import { changePlace } from "@/lib/world/place-changes";
import type { Clue } from "@/lib/story/clues-logic";

// Secrets, clues and clocks at the table: every change the GM or the
// storyteller makes goes through here, so each one is written once, lands in
// the turn's journal (a turn revert takes it back with the turn), and is
// announced the same way whoever made it.
//
//   a clue given      -> the clue's row, a line in the chronicle the party
//                        reads (they have it now), story_clues_updated
//   a secret learned  -> story_learned, a chronicle line, story_clues_updated
//   a clock moved     -> its row and history, story_clocks_updated (GM seats)
//   a clock filled    -> a prep card and a planned moment the storyteller
//                        reads in its arc, and story_clock_filled: the GM's
//                        notice, persisted so a GM who was away still sees it
//
// The words a player can read never include the clock: a clock is the GM's
// pacing, and what it promises is a spoiler until it happens.

export const CLOCK_CARD_PREFIX = "clock:";

type Mover = ClockMover;

export type ClockMoved = { clock: StoryClock; moved: number; filledNow: boolean };

function announceClocks(campaignId: string) {
  publishEphemeral(campaignId, "story_clocks_updated", { at: Date.now() });
}

function announceClues(campaignId: string) {
  publishEphemeral(campaignId, "story_clues_updated", { at: Date.now() });
}

// A filled clock becomes material the storyteller already knows how to use:
// a prep card read_card opens, and, on a table with an arc, a planned moment
// in the arc the prompt already carries. Nothing new is loaded into every
// turn for it.
function clockCameDue(campaign: Campaign, clock: StoryClock, by: Mover) {
  const cardId = `${CLOCK_CARD_PREFIX}${clock.id}`;
  upsertPrepCards(campaign.id, [
    {
      cardId,
      sourceId: "",
      sourceTitle: "",
      kind: "event",
      title: clock.name,
      body: `Its clock has filled (${clock.segments} of ${clock.segments}). What it promised now happens: ${clock.fills}`,
      cues: "",
      trigger: "Now: bring it in at the next natural moment.",
      role: "moment",
    },
  ]);
  const fresh = getCampaignById(campaign.id);
  if (fresh?.storyArc) {
    const joined = addPlannedEvents(fresh.storyArc, [
      {
        kind: "deadline",
        name: clock.name,
        detail: clock.fills,
        trigger: "Its clock has filled: bring it in at the next natural moment.",
        actHint: null,
        cardId,
      },
    ]);
    if (joined.added) {
      setStoryArc(campaign.id, joined.arc);
      publishEphemeral(campaign.id, "arc_updated", {});
    }
  }
  // A clock written with a place effect changes that place as it fills, by
  // code (src/lib/world/place-changes.ts): the storyteller is told by the
  // place's GAME STATE line, not asked to remember it.
  if (clock.placeEffect) {
    changePlace(campaign.id, {
      place: clock.placeEffect.place,
      kind: clock.placeEffect.state,
      faction: clockPlaceFaction(clock),
      why: clock.fills,
      by: "clock",
    });
  }
  publishPersisted(campaign.id, "story_clock_filled", { clockId: clock.id, name: clock.name, fills: clock.fills, by });
}

export function moveStoryClock(
  campaign: Campaign,
  clockId: string,
  delta: number,
  by: Mover,
  reason: string,
): ClockMoved | ToolError {
  const clock = getStoryClock(campaign.id, clockId);
  if (!clock) {
    return { error: "That clock is not in this campaign.", retry: true };
  }
  const result = moveClock(clock, delta, by, reason, new Date().toISOString());
  if ("error" in result) {
    return "retry" in result ? { error: result.error, retry: true } : { error: result.error, refused: result.refused };
  }
  saveStoryClockState(campaign.id, result.clock);
  if (result.filledNow && campaign.kind !== "workshop") {
    clockCameDue(campaign, result.clock, by);
  }
  announceClocks(campaign.id);
  return { clock: result.clock, moved: result.moved, filledNow: result.filledNow };
}

// The world moving while the party rests, travels or spends downtime: every
// dawn crossed is worth a segment to a clock that moves by the day, and a
// seventh of one to a clock that moves by the week. Called from the one place
// time moves (src/lib/db/clock.ts advanceClock), so a rest, a journey, a week
// of downtime and the GM's own "a day passes" all count alike.
export function tickStoryClocksAtDawn(campaignId: string, dawns: number): ClockMoved[] {
  if (dawns <= 0) return [];
  const campaign = getCampaignById(campaignId);
  if (!campaign || campaign.kind === "workshop") return [];
  const moved: ClockMoved[] = [];
  const at = new Date().toISOString();
  for (const clock of listStoryClocks(campaignId)) {
    const { ticks, carry } = dawnTicks(clock, dawns);
    if (!ticks) {
      if (carry !== clock.carry) saveStoryClockState(campaignId, { ...clock, carry });
      continue;
    }
    const result = moveClock({ ...clock, carry }, ticks, "time", dawns === 1 ? "a day went by" : `${dawns} days went by`, at);
    if ("error" in result) continue;
    saveStoryClockState(campaignId, result.clock);
    if (result.filledNow) clockCameDue(campaign, result.clock, "time");
    moved.push({ clock: result.clock, moved: result.moved, filledNow: result.filledNow });
  }
  if (moved.length) announceClocks(campaignId);
  return moved;
}

// ---- clues and secrets ----

function revelationById(campaignId: string, id: string): Revelation | null {
  return listRevelations(campaignId).find((revelation) => revelation.id === id) ?? null;
}

// The other revelations that say the same thing by the same whole title.
function sameSecret(revelations: Revelation[], revelation: Revelation): Revelation[] {
  return revelations.filter((entry) => entry.id !== revelation.id && textKey(entry.title) === textKey(revelation.title));
}

export function deliverClue(campaign: Campaign, clueId: string, how: string): Clue | ToolError {
  const clue = getStoryClue(campaign.id, clueId);
  if (!clue) {
    return { error: "That clue is not in this campaign.", retry: true };
  }
  if (clue.deliveredAt) {
    return { error: `The party already has the clue "${clue.text}". Give another, or let them act on it.`, refused: "rules" };
  }
  setStoryClueDelivered(campaign.id, clue.id, new Date().toISOString(), how);
  // The party has it now, so the chronicle says so in the words the author
  // wrote for them to find: a clue journal nobody has to keep by hand.
  tableNote(campaign, `A clue: ${clue.text}`, "cue-bell");
  announceClues(campaign.id);
  return getStoryClue(campaign.id, clue.id) as Clue;
}

// The GM taking a clue back that was marked by mistake. No chronicle line:
// the line that said it was found stays, as everything said at a table does.
export function undeliverClue(campaign: Campaign, clueId: string): Clue | ToolError {
  const clue = getStoryClue(campaign.id, clueId);
  if (!clue) {
    return { error: "That clue is not in this campaign.", retry: true };
  }
  setStoryClueDelivered(campaign.id, clue.id, null, "");
  announceClues(campaign.id);
  return getStoryClue(campaign.id, clue.id) as Clue;
}

export function learnRevelation(campaign: Campaign, ref: string, how: string): Revelation | ToolError {
  const revelations = listRevelations(campaign.id);
  const revelation = revelationById(campaign.id, ref) ?? findNamed(revelations, ref, (entry) => [entry.title]);
  if (!revelation) {
    return {
      error: revelations.length
        ? `No secret is called "${ref}". The secrets are: ${revelations.map((entry) => `"${entry.title}"`).join(", ")}.`
        : "This campaign has no prepared secrets.",
      retry: true,
    };
  }
  if (revelation.learnedAt) {
    return { error: `The party already knows "${revelation.title}".`, refused: "rules" };
  }
  setRevelationLearned(campaign.id, revelation, how);
  // The same secret written twice, as a hidden card and in WorldForge, is
  // one thing the party now knows: both are marked, so neither goes on
  // being told to the storyteller as unlearned.
  for (const twin of sameSecret(revelations, revelation)) {
    if (!twin.learnedAt) setRevelationLearned(campaign.id, twin, how);
  }
  tableNote(campaign, `Pieced together: ${revelation.title}`, "cue-bell");
  announceClues(campaign.id);
  return { ...revelation, learnedAt: new Date().toISOString(), learnedHow: how };
}

export function forgetRevelation(campaign: Campaign, id: string): ToolError | null {
  const revelation = revelationById(campaign.id, id);
  if (!revelation) {
    return { error: "That secret is not in this campaign.", retry: true };
  }
  setRevelationLearned(campaign.id, revelation, null);
  for (const twin of sameSecret(listRevelations(campaign.id), revelation)) {
    setRevelationLearned(campaign.id, twin, null);
  }
  announceClues(campaign.id);
  return null;
}

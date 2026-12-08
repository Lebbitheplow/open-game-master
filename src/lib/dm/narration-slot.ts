import { allocateSeq } from "@/lib/db/campaigns";
import { getDmTurn, getNarrationClaim, setNarrationClaim } from "@/lib/db/dm-turns";
import { publishEphemeral } from "@/lib/events";

// Where a DM narration sits in the transcript (issue 68). A turn streams its
// narration to the table call by call, but writes it as one message when the
// whole turn ends, and a message takes its seq when it is written. The tail
// of a turn can be long (the end of a fight: experience, loot, the floor
// opening), and a player who answered the narration they had already read
// landed above it, out of order for the table, for a reload and for the
// DM's next turn alike.
//
// So once a turn is running, the first message a person posts makes the
// narration claim the seq before theirs; finalize writes the narration into
// that slot. With nobody interjecting nothing changes: the narration takes
// its seq at the end, as it always has. The slot opens when the turn starts,
// not when its first words stream: a move posted while the model was still
// thinking otherwise sat above the narration that never read it, and the
// coalesced follow-up turn, finding the DM's message last, skipped it and
// left the move unanswered.
//
// The server's own table notes posted while the turn runs (a companion
// walking out over a killing blow, a death, an ultimatum, a condition
// ending) claim the slot too (tableNoteSeq). They were posted the moment
// the tool ran, while the roll cards that caused them ride on the
// narration written at the end, so "Sir Hollis walked out on the party"
// sat above the attack that made him leave (issue 668). Lives on
// globalThis like the
// DM queue (src/lib/dm/queue.ts), so dev-mode HMR cannot fork it.
//
// A restart takes the map, and a turn parked on a player's dice outlives it.
// Its narration then took a fresh seq under the line posted while it waited,
// the turn that line asked for found the GM's message last, and the line was
// never answered (audit 2026-12-06, E6). So a claim is also written on the
// turn's row (src/lib/db/dm-turns.ts NarrationClaim) until it is taken, and a
// starting server opens the slot of each turn still parked again from its
// row (restoreNarrationSlot, src/lib/dm/restart-recovery.ts).

// `person` is whether a person's message made the claim. A claim made by a
// table note alone keeps the narration above the note, but nobody posted
// while the turn ran (PR #625 reads this through takeNarrationSlot).
type Slot = { turnId: string; seq: number | null; person: boolean };

declare global {
  var __odmNarrationSlots: Map<string, Slot> | undefined;
}

function slots() {
  return (globalThis.__odmNarrationSlots ??= new Map<string, Slot>());
}

// The turn has started, or has put narration in front of the table.
export function narrationShown(campaignId: string, turnId: string): void {
  const slot = slots().get(campaignId);
  if (slot?.turnId !== turnId) {
    slots().set(campaignId, { turnId, seq: null, person: false });
  }
}

// A person's adjudication holds the slot while it runs (issue 713): the
// table notes it causes (a death, a companion walking out) claim it as they
// would an AI turn's, so the record of its rolls lands above them. Never
// over a turn of the AI's that is still running or waiting on dice, whose
// narration keeps its own claim (another person's call that threw left
// nothing to keep). True when the slot is this turn's.
export function holdNarrationSlot(campaignId: string, turnId: string): boolean {
  const slot = slots().get(campaignId);
  if (slot && slot.turnId !== turnId) {
    const held = getDmTurn(slot.turnId);
    if (held && held.actor !== "human_dm" && (held.status === "running" || held.status === "awaiting_rolls")) {
      return false;
    }
  }
  narrationShown(campaignId, turnId);
  return true;
}

// Called before a person's message takes its seq. Returns the seq the
// narration now holds (and tells the table, so the draft bubble moves above
// the message about to land), or null when no narration is showing. A turn
// parked for dice still counts (its narration finishes on resume); one that
// ended without writing (a crash, the table handed to a person) does not.
export function claimNarrationSeq(campaignId: string, by: "person" | "line" = "person"): number | null {
  const slot = slots().get(campaignId);
  if (!slot) {
    return null;
  }
  const status = getDmTurn(slot.turnId)?.status;
  if (status !== "running" && status !== "awaiting_rolls") {
    slots().delete(campaignId);
    return null;
  }
  if (by === "person") {
    slot.person = true;
  }
  if (slot.seq === null) {
    slot.seq = allocateSeq(campaignId);
    publishEphemeral(campaignId, "dm_draft_seq", { seq: slot.seq });
  }
  // Written each time, not only as the place is first held: a claim made
  // inside a tool call that then parked was rolled back with the call
  // (src/lib/dm/held-call.ts), and the next one writes it again.
  setNarrationClaim(slot.turnId, { seq: slot.seq, person: slot.person });
  return slot.seq;
}

// A starting server found this turn still parked (restart-recovery.ts): its
// narration is still to come, so its slot is open again, at the place its row
// says it held. True when a person's message made it hold that place: a line
// was posted while it waited.
export function restoreNarrationSlot(campaignId: string, turnId: string): boolean {
  const held = slots().get(campaignId);
  if (held?.turnId === turnId) {
    return held.person;
  }
  const kept = getNarrationClaim(turnId);
  slots().set(campaignId, { turnId, seq: kept?.seq ?? null, person: kept?.person ?? false });
  return kept?.person ?? false;
}

// The seq the running turn's narration already holds, claiming none: a
// place the turn moves the party to starts there, so its narration counts
// as the place's (src/lib/db/campaigns.ts markSceneStart).
export function heldNarrationSeq(campaignId: string): number | null {
  const slot = slots().get(campaignId);
  if (!slot || slot.seq === null) {
    return null;
  }
  const status = getDmTurn(slot.turnId)?.status;
  return status === "running" || status === "awaiting_rolls" ? slot.seq : null;
}

// The seq this turn's narration was made to claim while it ran, or null:
// whatever a person posted from then on has a later seq, and was in no
// prompt of this turn (player-word.ts sentMeanwhile).
export function claimedBy(campaignId: string, turnId: string): number | null {
  const slot = slots().get(campaignId);
  return slot && slot.turnId === turnId ? slot.seq : null;
}

// The seq for a server note posted to the table. While a turn's narration
// is on screen the note goes below it, and so below the rolls that caused
// it, the way a person's message does (issue 668); it shows live under the
// streaming draft. With no turn running (or once finalize has taken the
// slot) it is simply the next seq, as before.
export function tableNoteSeq(campaignId: string): number {
  claimNarrationSeq(campaignId, "line");
  return allocateSeq(campaignId);
}

// The turn is ending: the seq it claimed, if anything made it claim one,
// whether a person's message did, and the slot is cleared either way.
export function takeNarrationSlot(campaignId: string, turnId: string): { seq: number | null; person: boolean } {
  const slot = slots().get(campaignId);
  if (slot?.turnId !== turnId) {
    return { seq: null, person: false };
  }
  slots().delete(campaignId);
  if (slot.seq !== null) {
    // The place is spent: a retry of this turn must not find it on the row.
    setNarrationClaim(turnId, null);
  }
  return { seq: slot.seq, person: slot.person };
}

export function takeNarrationSeq(campaignId: string, turnId: string): number | null {
  return takeNarrationSlot(campaignId, turnId).seq;
}

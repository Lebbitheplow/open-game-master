import type { DiceChoices } from "@/lib/dice/held-rolls";
import type { NextSession } from "@/lib/dm/session-hold-logic";
import type { CampaignKind } from "@/lib/workshop/kind";
import { OFFER_NOTE_PREFIX } from "@/lib/dm/proposal-logic";
import { PACT_REVEAL_PREFIX } from "@/lib/dm/pact-logic";
import { isNarration } from "@/lib/dm/ooc-question";

export type SessionUser = {
  id: string;
  username: string;
  avatar?: { url: string } | null;
  isAdmin?: boolean;
  // False on a server whose admin starts every campaign (src/lib/shared-host.ts).
  canCreateCampaigns?: boolean;
  mustChangePassword?: boolean;
  // Set while the account is scheduled for deletion; the header banner
  // offers to keep it until then.
  deletionDueAt?: string | null;
};

export type CampaignStatus = "lobby" | "active" | "ended";

// How long a campaign's premise may be. The routes that take it and the
// cover painter that reads it share the number (audit F14): the painter cut
// at 300 of the 500 the creator took, so a premise's ending was never painted.
export const CAMPAIGN_DESCRIPTION_MAX = 500;

export const CAMPAIGN_DIFFICULTIES = ["easy", "normal", "hard", "deadly"] as const;
export type CampaignDifficulty = (typeof CAMPAIGN_DIFFICULTIES)[number];

export type CampaignSummary = {
  id: string;
  title: string;
  description: string;
  // 'campaign' plays; 'workshop' is a DM's prep space that reuses the same
  // row and the same content tables but never runs a turn. The rules live in
  // src/lib/workshop/kind.ts.
  kind: CampaignKind;
  status: CampaignStatus;
  inviteCode: string;
  maxPlayers: number;
  startingLevel: number;
  difficulty: CampaignDifficulty;
  theme: string;
  ownerUserId: string;
  // The player who steers the story and fixes stats when the AI DM errs.
  // Defaults to the owner; transferable.
  leadUserId: string;
  // Human-DM mode: the member running the game, and an optional co-DM.
  // Null on both means the AI runs it. What each seat may see and do is
  // decided in src/lib/dm/viewer.ts, never by comparing ids at a call site.
  dmUserId: string | null;
  assistantDmUserId: string | null;
  playerCount: number;
  role: "owner" | "player";
  // Cover art for the campaign tile and hero: an uploaded or painted image
  // under /uploads/, or null for the themed placeholder
  // (src/components/CampaignCover.tsx). On the summary rather than the full
  // campaign because the home screen and the shells list it without opening
  // the table.
  cover: CampaignCover | null;
  // The setting this table plays in, denormalized off gameSettings for the
  // same reason cover is here: a campaign with no painted cover draws the
  // plate for its genre, and the home screen picks that without opening the
  // table. Read through src/lib/placeholders.ts, never compared by hand.
  genre: string;
  createdAt: string;
  updatedAt: string;
};

export type CampaignCover = { id: string; url: string };

// The title screen's glance at a table (src/lib/db/home-glance.ts): the last
// narration, the open chapter, the newest painted scene and the party's
// faces. Rides GET /api/campaigns so the home can draw a table without
// opening it; the shells read the same list.
export type HomeGlanceFace = { name: string; url: string };
export type HomeGlance = {
  // The chapter in play, and the act it belongs to when the arc has one
  // (issue #31); actTitle is the act's player-safe name, "" when unnamed.
  chapter: { index: number; title: string; act: number | null; actTitle: string } | null;
  recap: string;
  recapAt: string | null;
  sceneImage: string | null;
  faces: HomeGlanceFace[];
  // Between sessions, and when the table meets next (issue 586): the home
  // says "between sessions" and the date instead of a bare "active". Absent
  // from a host older than the sessions feature.
  session?: { between: boolean; next: NextSession | null };
  // The newest session recap for the account reading the list, and whether
  // they have read it (src/lib/dm/session-recap.ts): the tile says "Recap
  // ready" and the title screen reads where the party left off. Absent when
  // no session has a recap, and from an older host.
  sessionRecap?: { number: number; unread: boolean; leftOff: string };
};

// What a player is doing when they hit send. Shared by the composer and the
// routes on purpose: this used to live in Composer.tsx while the actions
// route re-declared its own narrower enum, so the two could drift, and a
// mode the server did not recognise fell through to "do" silently.
//
// "lead" is labelled "Direct" in the UI and posts to /lead-note; everything
// else posts to /actions.
//
// Asking the DM a question is deliberately NOT in here. It is not a composer
// mode: it lives entirely in the Ask strip above the composer, which posts to
// /ask itself (src/app/campaigns/[campaignId]/AskPanel.tsx). Adding "ask"
// back would put a second Ask entry point in the same column as the first.
// "narrate" is the DM seat's only authoring mode and posts to /dm/narrate.
// It is in this union so the composer stays one component, and it can never
// reach /actions because that route validates against its own narrower enum.
export const INPUT_KINDS = ["do", "say", "ooc", "lead", "narrate"] as const;
export type InputKind = (typeof INPUT_KINDS)[number];

// The modes that do not consume the floor: table talk and lead directions
// work during a hold, a spotlight, another player's initiative turn, and
// while the DM is narrating. Asking is exempt too, but it never routes
// through here because it is not an InputKind.
// The DM is never subject to the floor they control, so "narrate" joins the
// exempt set alongside table talk and lead directions.
export const FLOOR_EXEMPT_KINDS: readonly InputKind[] = ["ooc", "lead", "narrate"];

export function isFloorExempt(kind: InputKind): boolean {
  return FLOOR_EXEMPT_KINDS.includes(kind);
}

// Marks system messages the party lead injected to steer the story; the DM
// prompt reframes them as authoritative table direction and the client
// styles them as a lead note.
export const LEAD_NOTE_PREFIX = "[Party lead direction] ";

// Opens the "Previously" recap a returning table is given
// (src/lib/dm/recap.ts). It is a system line, so the recap filter, the
// export and the voice all treat it as one, but the table draws it as a
// card at narration weight (MessageParts SystemMessage): in the faint
// italic of a system line it was easy to miss (issue 668). An app built
// before the card simply shows the old line.
export const RECAP_PREFIX = "Previously: ";

// The table note Begin posts. The table reads only this; the instruction
// that asks the AI DM for the opening scene travels with it in the prompt
// alone (src/lib/dm/prompt.ts), where the table never sees it. The cue holds
// the opening to where the table put the party (issue 1319): a premise that
// started them "before the workshop in the old lighthouse" was opened inside
// it, the keeper already having let them in, because the first move_party
// filed the place by the only noun the premise named, "Werkstatt im alten
// Leuchthaus", and the narration followed the place on record. No example
// name: given one in a draft of this cue, gpt-oss-20b filed "Outside the Old
// Mill" as the lighthouse workshop's place.
export const ADVENTURE_BEGINS_NOTE = "The party is assembled and the adventure begins.";
// A job the premise gives the party goes on the quest log even when the
// arc's planner left it off (issue 1318). Said as a job the premise already
// gives, so it does not undo "taking the job is theirs to choose" for one
// offered in the scene.
const OPENING_PLACE_CUE =
  "Open where the premise puts the party, or the current scene where the premise does not say, and take no step for them: going in, taking the job or following someone is theirs to choose. A place you file now is the spot where they stand: before a building is outside it, not inside.";
export const OPENING_SCENE_BASE_CUE = `Introduce the opening scene, set the premise, and give the party their first decision. ${OPENING_PLACE_CUE}`;
// The same for a table that has been read the prologue (src/lib/dm/prologue.ts):
// the world, the heroes and the errand are told, and a scene that tells them
// again is the prologue twice.
export const OPENING_AFTER_PROLOGUE_CUE = `Begin the first scene where the prologue left off. The table has just read it, so do not tell its world, its trouble or its heroes again: show this place as it is at this moment, let something happen in it or somebody speak to the party, and give them their first decision. ${OPENING_PLACE_CUE}`;
export const OPENING_JOB_CUE = "A job the premise already gives them goes on the quest log: add it with set_quest unless the quest log already holds it.";
export const OPENING_SCENE_CUE = `${OPENING_SCENE_BASE_CUE} ${OPENING_JOB_CUE}`;
// The cue as the opening turn reads it. A log that already holds an open
// quest (the arc's planner wrote the premise's job as its first thread) is
// not asked about one: asked, gpt-oss-20b restated the planner's quest with
// set_quest all the same and replaced its objective with lines of dots (live
// table of 2026-12-12), and the call cost the opening a model round.
export function openingSceneCue(logHoldsQuest: boolean, afterPrologue = false): string {
  const scene = afterPrologue ? OPENING_AFTER_PROLOGUE_CUE : OPENING_SCENE_BASE_CUE;
  return logHoldsQuest ? scene : `${scene} ${OPENING_JOB_CUE}`;
}

// The note the opening turn answers, with the prologue the table was read
// inside it: one message, so the transcript never ends on a line of the GM's
// own, which a backend may go on writing instead of answering.
export function adventureBeginsLine(prologue: string, logHoldsQuest: boolean): string {
  return prologue
    ? `[Table note] ${ADVENTURE_BEGINS_NOTE} The table has been read this prologue, and it is true:\n<prologue>\n${prologue}\n</prologue>\n${openingSceneCue(logHoldsQuest, true)}`
    : `[Table note] ${ADVENTURE_BEGINS_NOTE} ${openingSceneCue(logHoldsQuest)}`;
}

// Marks the system message a halted DM turn writes. The client pairs it with
// the message's dmTurnId to offer the lead a retry of that exact turn.
export const DM_HALTED_PREFIX = "The GM ran into a problem: ";
// The same mark in the wording halted turns were written with before the
// role was called the GM; those messages stay in old transcripts.
const LEGACY_DM_HALTED_PREFIX = "The DM ran into a problem: ";

// The halted-turn mark a system message starts with, either wording, or "".
export function haltedTurnPrefix(content: string): string {
  return [DM_HALTED_PREFIX, LEGACY_DM_HALTED_PREFIX].find((prefix) => content.startsWith(prefix)) ?? "";
}

// The notice a halted turn left, still offering its Retry: a system line
// linked to its turn that carries the mark. The link alone is not enough. A
// lair action the turn's own tool posts is linked to the turn too
// (src/lib/dm/legendary-tools.ts), and read as a halt it was left out of the
// chronicle, ended the turn's streaming draft mid-turn, and took the Retry's
// claim in place of the notice.
export function isHaltedTurnNotice(message: { authorType: string; dmTurnId?: string | null; content: string }): boolean {
  return message.authorType === "system" && Boolean(message.dmTurnId) && haltedTurnPrefix(message.content) !== "";
}

// Marks the system message announcing a mid-game joiner's new character.
// The lead's "new adventurer" banner derives from it: shown until a DM
// message lands after it (the DM had its "next natural moment").
export const JOIN_NOTE_PREFIX = "[New adventurer] ";

// A system line as a reader shows it: the markers the DM reads (a joiner,
// a settled offer) come off; the lead's direction keeps its prefix because
// the transcript draws that one as a card of its own.
export function systemNoteWords(content: string): string {
  for (const prefix of [JOIN_NOTE_PREFIX, OFFER_NOTE_PREFIX, PACT_REVEAL_PREFIX]) {
    if (content.startsWith(prefix)) {
      return content.slice(prefix.length);
    }
  }
  return content;
}

// The latest join announcement the DM has not yet narrated past, if any.
// Pure so tests can drive it; seq comparison decides "answered".
export function latestUnintroducedJoin<
  T extends { authorType: string; content: string; seq: number },
>(messages: T[]): T | null {
  let joinNotice: T | null = null;
  for (const message of messages) {
    if (message.authorType === "system" && message.content.startsWith(JOIN_NOTE_PREFIX)) {
      joinNotice = message;
    }
  }
  if (!joinNotice) {
    return null;
  }
  const notice = joinNotice;
  // An out-of-character answer does not introduce anyone.
  return messages.some((message) => isNarration(message) && message.seq > notice.seq)
    ? null
    : notice;
}

export type CampaignMember = {
  userId: string;
  username: string;
  avatar?: { url: string } | null;
  role: "owner" | "player";
  ready: boolean;
  useRealDice: boolean;
  // The player rolls some of their dice on screen (digital dice): those
  // rolls wait for them to release.
  holdRolls: boolean;
  // Who throws each kind of their rolls, once chosen with the dice picker
  // (src/lib/dice/held-rolls.ts). Absent until then, and from an older host:
  // the two flags above say it for every kind alike.
  diceRolls?: DiceChoices;
  // Muted by the party lead: reads along, cannot act, ask or side-chat.
  muted: boolean;
  // With several characters per player, the one they are running.
  activeCharacterId: string;
  // This member's own order for the Party panel's cards, sheet ids first
  // card first; empty is the campaign's order (src/lib/party-order.ts).
  partyOrder: string[];
  joinedAt: string;
};

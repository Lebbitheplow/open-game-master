// Who is allowed to see and do what, in one place.
//
// ODM has always had per-feature visibility rules: publicEncounter strips
// enemy numbers, the battle-map GET fogs per character, publicCampaign strips
// the secret arc, the arc and context routes sit behind a lead gate. Each of
// those is individually right, and each was written against a table where the
// only non-player was the AI.
//
// Human-DM mode adds a viewer who is *allowed* the secrets, which is exactly
// the shape of change where one forgotten branch leaks the arc to a player or
// hides enemy HP from the person running the fight. So the decision lives
// here, as one pure function over the campaign's seats, and every projection
// asks it rather than testing ids itself.
//
// Pure by design: no "@/" imports and no I/O, so scripts/test-viewer-roles.mjs
// can import it directly.

// "steered": the AI narrates every turn as in "ai", and a person holds the
// DM seat without playing a character: the arc, the console, directions to
// the AI and the last word on a disputed ruling are theirs, so no player
// has to carry the secrets to steer the story.
export type DmMode = "ai" | "steered" | "human" | "assisted";

// "ai" is not a user; it is the role the server assumes when it assembles the
// DM prompt, so prompt building reads the same rules the UI does.
export type ViewerRole = "player" | "lead" | "dm" | "ai";

// The seats a campaign has. Deliberately a plain record rather than the
// Campaign type, so this module stays free of DB imports.
export type CampaignSeats = {
  ownerUserId: string;
  leadUserId: string;
  // Null in an AI-run campaign.
  humanDmUserId: string | null;
  // A co-DM with the same in-game powers. Null when unused.
  assistantDmUserId: string | null;
  // A workshop's co-authors (src/lib/db/workshop-coauthors.ts): the owner
  // invited them to edit it, so they hold its DM seat as the owner does.
  // Absent for every campaign that is not a shared workshop.
  coAuthorUserIds?: readonly string[];
  dmMode: DmMode;
  // The lead of an AI-run table plays their own campaign unspoiled (issue
  // 1688, gameSettings.playUnspoiled): they keep steering and stop reading
  // the GM's side. Absent or false everywhere else.
  unspoiled?: boolean;
};

// The seats alone, for the rules that only need to know who is running the
// game: whether somebody is a DM, how many players that leaves, and what the
// lobby is still waiting on. A CampaignSeats satisfies this, so every caller
// that has the whole thing keeps passing it; callers that only hold the DM
// columns (the session's side panels) no longer have to invent an owner and a
// lead to ask.
export type DmSeats = Pick<CampaignSeats, "dmMode" | "humanDmUserId" | "assistantDmUserId" | "coAuthorUserIds">;

export type ViewerCaps = {
  role: ViewerRole;
  // Sees the GM's side: dmOutline, storyArc, the context trace, DM-only
  // facts, the untold news, the cast not met, the world's hidden truths, the
  // prep, and a roll made for the GM. In an AI campaign the party lead holds
  // this, because the lead is who steers the AI, unless they play unspoiled
  // (below). In a human-DM campaign the lead is just a player and only the
  // DM holds it. This is the ONE answer every projection of a secret reads;
  // steersStory says who may act, never who may read.
  secretStory: boolean;
  // Real enemy hit points, AC and stat blocks, rather than health words.
  enemyNumbers: boolean;
  // The battle map without fog of war.
  fullMap: boolean;
  // Story authority: floor control, lead directions, corrections,
  // force-ending an encounter. Whoever holds secretStory holds this; a lead
  // who plays unspoiled holds this alone, so the table still has someone to
  // unstick it.
  steersStory: boolean;
  // The tier above secretStory: what the storyteller keeps even from the
  // lead who steers an AI table (an NPC's act and its motive, who is open to
  // advances). The AI and a person running the table hold it; no player
  // does, the lead included. See "storyteller secrets" below.
  storytellerSecrets: boolean;
  // May post DM narration into the transcript.
  narrates: boolean;
  // May invoke engine adjudications directly (Phase 2's console).
  adjudicates: boolean;
  // The DM runs no character and holds no party slot.
  needsCharacter: boolean;
  countsInParty: boolean;
};

// True when the AI writes the narration. "assisted" still counts: the AI
// narrates the parts the DM delegates, so the turn pipeline stays wired.
export function narratorIsAi(mode: DmMode): boolean {
  return mode !== "human";
}

// True when a person holds the DM seat AND narrates, so player actions
// queue for them instead of waking a DM turn. A steering seat is a DM seat
// (isDmSeat) whose table the AI still runs turn by turn.
export function hasHumanDm(seats: DmSeats): boolean {
  return (seats.dmMode === "human" || seats.dmMode === "assisted") && Boolean(seats.humanDmUserId);
}

export function isDmSeat(seats: DmSeats, userId: string): boolean {
  if (seats.dmMode === "ai") {
    return false;
  }
  return userId === seats.humanDmUserId || userId === seats.assistantDmUserId || Boolean(userId && seats.coAuthorUserIds?.includes(userId));
}

// The DM proper, as distinct from a co-DM. Both hold every in-game power
// (isDmSeat counts them the same), and this is the one thing that separates
// them: handing the game to someone else is the boss's call, not a deputy's.
export function isPrimaryDm(seats: DmSeats, userId: string): boolean {
  return seats.dmMode !== "ai" && userId === seats.humanDmUserId;
}

export function viewerRoleFor(seats: CampaignSeats, userId: string): ViewerRole {
  if (isDmSeat(seats, userId)) {
    return "dm";
  }
  return userId === seats.leadUserId ? "lead" : "player";
}

const PLAYER_CAPS = {
  secretStory: false,
  enemyNumbers: false,
  fullMap: false,
  steersStory: false,
  storytellerSecrets: false,
  narrates: false,
  adjudicates: false,
  needsCharacter: true,
  countsInParty: true,
} as const;

export function capsForRole(role: ViewerRole, mode: DmMode, unspoiled = false): ViewerCaps {
  if (role === "ai") {
    return {
      role,
      secretStory: true,
      enemyNumbers: true,
      fullMap: true,
      steersStory: true,
      storytellerSecrets: true,
      narrates: true,
      adjudicates: true,
      needsCharacter: false,
      countsInParty: false,
    };
  }
  if (role === "dm") {
    return {
      role,
      secretStory: true,
      enemyNumbers: true,
      fullMap: true,
      steersStory: true,
      storytellerSecrets: true,
      narrates: true,
      adjudicates: true,
      needsCharacter: false,
      countsInParty: false,
    };
  }
  if (role === "lead") {
    // The lead steers the AI, so in an AI campaign they hold the story's
    // secrets exactly as they do today. Once a person is running the game the
    // lead is a player again: the secrets are the DM's, and "Direct" (a note
    // aimed at the AI) has nothing to aim at. Either way the lead plays a
    // character, so the storyteller's own secrets are never theirs.
    //
    // Playing unspoiled (issue 1688) splits the two: the lead keeps every
    // control that keeps the table running and reads the table as any other
    // player does. It is this one line, and every secret's projection asks
    // secretStory, so no screen or route decides it again.
    const steers = mode === "ai";
    return { ...PLAYER_CAPS, role, secretStory: steers && !unspoiled, steersStory: steers };
  }
  return { ...PLAYER_CAPS, role };
}

// ---- storyteller secrets ----
//
// One visibility tier above the lead's (issue 501, #503 Phase 0.2). At an AI
// table the lead holds the story's secrets (secretStory) because the lead
// steers the AI; but the lead also plays a character, and some secrets exist
// precisely to be kept from the characters: an NPC who only pretends to care
// for one of them, who opened their character to advances, and (#503) a
// companion's stored intent or a pact. Those are tagged STORYTELLER_SECRET
// and only a viewer with storytellerSecrets reads them: the AI, and a person
// running the table (at a table a person runs, that person IS the
// storyteller and sees it all).
//
// Everything that tags a secret uses this one tag, and every projection that
// strips one asks storytellerSees or withoutStorytellerSecrets, so a new
// kind of secret needs a tag, not a new rule:
//   - a fact: knownBy "storyteller" (src/lib/dm/fact-logic.ts factVisibleTo);
//   - a prompt section: a context-trace block with secret "storyteller"
//     (src/lib/dm/context-budget.ts traceForViewer), whose text the prompt
//     leaves out of an out-of-character answer to the table
//     (src/lib/dm/prompt.ts, DmGameState.withholdStorytellerSecrets);
//   - a relationship's act: src/lib/dm/scheme-logic.ts bondTruthFor.
export const STORYTELLER_SECRET = "storyteller" as const;
export type StorytellerSecret = typeof STORYTELLER_SECRET;

export function storytellerSees(caps: Pick<ViewerCaps, "storytellerSecrets">): boolean {
  return caps.storytellerSecrets === true;
}

// The items this viewer may read: those tagged a storyteller secret go,
// unless the viewer is the storyteller.
export function withoutStorytellerSecrets<T extends { secret?: StorytellerSecret | null }>(
  items: readonly T[],
  caps: Pick<ViewerCaps, "storytellerSecrets">,
): T[] {
  return storytellerSees(caps) ? [...items] : items.filter((item) => item.secret !== STORYTELLER_SECRET);
}

export function viewerCaps(seats: CampaignSeats, userId: string): ViewerCaps {
  return capsForRole(viewerRoleFor(seats, userId), seats.dmMode, seats.unspoiled === true);
}

// The role the server uses when it builds the AI DM's prompt.
export const AI_CAPS: ViewerCaps = capsForRole("ai", "ai");

// How many of a campaign's members occupy a party slot. The DM seats do not,
// so a five-player cap still means five players.
export function partySlotCount(seats: DmSeats, memberUserIds: string[]): number {
  return memberUserIds.filter((id) => !isDmSeat(seats, id)).length;
}

// ---- the lobby's start gate ----

// A seat as the lobby sees it, which is all the gate below needs: who it is,
// whether they said they were ready, and whether they have a character.
export type LobbySeat = { userId: string; ready: boolean; hasSheet: boolean };

// Why the adventure cannot open yet, or "" when nothing stands in the way.
//
// This lives here, with partySlotCount, because it is the same rule seen from
// the other side: a DM seat holds no party slot, so it is never asked for a
// character. Counting the DM as somebody who owed a sheet is what made a
// human-run table impossible to start, and the fix is only safe if the button
// and the route it calls read one function. Both do (Lobby.tsx and the
// campaign PATCH route).
//
// Readiness still counts every seat, DM included: the DM readies up to say the
// table is set, which is the whole point of their ready button.
//
// The caller binds the language: the lobby passes its own translator, the
// server route and the tests an English-bound one.
export function lobbyBlocker(
  t: (key: string, vars?: Record<string, string | number>) => string,
  seats: DmSeats,
  lobby: LobbySeat[],
): string {
  if (!lobby.length) {
    return t("The table is empty.");
  }
  // A DM alone at the table has nobody to run the game for.
  if (lobby.every((seat) => isDmSeat(seats, seat.userId))) {
    return t("Waiting for a player to join.");
  }
  if (lobby.some((seat) => !isDmSeat(seats, seat.userId) && !seat.hasSheet)) {
    return t("Every player needs a character before the adventure starts.");
  }
  if (lobby.some((seat) => !seat.ready)) {
    return t("Waiting for everyone to ready up.");
  }
  return "";
}

// ---- roll visibility ----

// A roll as one seat may see it. Every roll ODM has ever made is "public",
// and that stays the default; the other modes exist because a person running
// a table has always had a screen to roll behind, and taking that away is
// not "enforcing the rules", it is losing a tool.
//
// `blind` is the interesting one: the table SEES that a roll happened and
// what it was for, which is the tension a hidden roll is for, and does not
// see the number. Redacting rather than withholding is deliberate, because a
// roll that simply vanished would read as a bug.
export type RollView = {
  visibility: "public" | "dm" | "blind" | "self" | "secret";
  characterId: string | null;
};

export type RollAccess = "full" | "redacted" | "hidden";

export function rollAccessFor(
  roll: RollView,
  caps: Pick<ViewerCaps, "adjudicates" | "secretStory"> & Partial<Pick<ViewerCaps, "storytellerSecrets">>,
  // The sheets this viewer owns; a "self" roll is theirs to see.
  ownedCharacterIds: string[] = [],
): RollAccess {
  if (roll.visibility === "public") {
    return "full";
  }
  // A storyteller secret (a pact's recruiting, a player's secret action):
  // the storyteller and the player whose character it is for, and nobody
  // else, the lead who steers an AI table included. Not even redacted: that
  // a roll happened at all would give it away.
  if (roll.visibility === "secret") {
    return caps.storytellerSecrets === true || (roll.characterId !== null && ownedCharacterIds.includes(roll.characterId)) ? "full" : "hidden";
  }
  // Whoever is adjudicating rolled it, or reads the GM's side: they see
  // everything. A lead who plays unspoiled is neither, so an enemy's
  // initiative or save reaches them as it reaches any player (issue 1688).
  if (caps.adjudicates || caps.secretStory) {
    return "full";
  }
  if (roll.visibility === "blind") {
    return "redacted";
  }
  if (roll.visibility === "self") {
    return roll.characterId && ownedCharacterIds.includes(roll.characterId)
      ? "full"
      : "hidden";
  }
  return "hidden";
}

// The projection a player receives. A redacted roll keeps everything that
// says a roll happened and drops everything that says how it went.
export function redactRoll<
  T extends RollView & {
    total: number;
    success: boolean | null;
    breakdown: unknown;
    dc: number | null;
  },
>(roll: T): Omit<T, "total" | "success" | "breakdown" | "dc" | "parts"> & {
  total: null;
  success: null;
  breakdown: null;
  dc: null;
  parts: null;
  hidden: true;
} {
  // A roll's stored fields (src/lib/roll-parts.ts) are the rules' own and
  // can say more than its label: a blind save's `resists` names what it
  // was against. A seat not owed the number is not owed them either.
  return { ...roll, total: null, success: null, breakdown: null, dc: null, parts: null, hidden: true };
}

import type { Attitude } from "@/lib/db/npcs";

// Pure 5e social-interaction math: how hard a Charisma check is against an
// NPC's current attitude, when a check nudges that attitude, and how a first-
// meeting reaction roll seeds it. Kept dependency-light and table-driven so
// scripts/test-social.mjs can exercise it without a database.

// Worst to best, so a step is just an index move.
export const ATTITUDE_ORDER: readonly Attitude[] = ["hostile", "indifferent", "friendly"];

// The base DC to get an NPC to do what the party asks, set by how it already
// feels about them: a friendly NPC needs little convincing, a hostile one a
// great deal. Mirrors the DMG social-interaction guidance.
const ATTITUDE_DC: Record<Attitude, number> = {
  friendly: 10,
  indifferent: 15,
  hostile: 20,
};

export function socialCheckDc(attitude: Attitude): number {
  return ATTITUDE_DC[attitude];
}

// One step toward friendly (or hostile), clamped at the ends.
export function shiftAttitude(current: Attitude, direction: "up" | "down"): Attitude {
  const index = ATTITUDE_ORDER.indexOf(current);
  const next = direction === "up" ? index + 1 : index - 1;
  return ATTITUDE_ORDER[Math.max(0, Math.min(ATTITUDE_ORDER.length - 1, next))];
}

export type SocialOutcome = {
  success: boolean;
  // The attitude after this check, and whether it moved.
  attitude: Attitude;
  shifted: boolean;
  direction: "up" | "down" | null;
  // An intimidation that worked: they do what was demanded while the threat
  // holds, and their attitude does not warm for it.
  complies: boolean;
  // A decisive intimidation (the DC beaten by 5): they resent the one who
  // made it, where a decisive persuasion would have warmed them.
  resented: boolean;
  // A miss by 5 with somebody indifferent: their attitude to the party
  // holds, and the one who tried stands worse with them.
  soured: boolean;
  // A win that moved no attitude, with somebody not yet friendly: the one
  // who won stands better with them.
  warmed: boolean;
};

// Resolve a social check total against an attitude: meeting the DC succeeds,
// and a decisive result (beating it by 5, or missing by 5) nudges the NPC's
// attitude one step. A shift is only proposed here; the caller enforces the
// one-shift-per-exchange guard before committing it.
//
// One refusal makes nobody an enemy: a failed Persuasion took an indifferent
// ally to "hostile" and into a fight's other side, and somebody hostile who
// was talked round at 21 and 23 against 20 stayed hostile (arc run
// 2026-12-28, #19). A miss stops at indifferent, and costs the one who tried
// their own standing; hostile is the story's to say (set_npc). A win over
// somebody hostile lifts them a step, and any other win is felt by the one
// who made it.
//
// A threat never warms anyone: a grudging alderman went from indifferent to
// "friendly" after a hero put both fists on her table (arc run 2026-12-26,
// F25). Intimidation that works makes the person comply while the threat
// holds; a decisive one is resented, and a decisive miss sours them as any
// other does.
export function resolveSocialCheck(total: number, attitude: Attitude, approach: "persuasion" | "deception" | "intimidation" = "persuasion"): SocialOutcome {
  const dc = socialCheckDc(attitude);
  const success = total >= dc;
  const threat = approach === "intimidation";
  let direction: "up" | "down" | null = null;
  if (success && !threat && (total >= dc + 5 || attitude === "hostile")) {
    direction = "up";
  } else if (total <= dc - 5 && attitude === "friendly") {
    direction = "down";
  }
  const shifted = direction !== null && shiftAttitude(attitude, direction) !== attitude;
  return {
    success,
    attitude: direction ? shiftAttitude(attitude, direction) : attitude,
    shifted,
    direction: shifted ? direction : null,
    complies: threat && success,
    resented: threat && total >= dc + 5,
    soured: total <= dc - 5 && attitude === "indifferent",
    warmed: success && !threat && !shifted && attitude !== "friendly",
  };
}

// First-meeting reaction from a 2d6 (+ modifier) roll: 5 or less is hostile,
// 9 or more is friendly, the middle is indifferent. A cleaned-up reading of
// the classic reaction table.
export function reactionAttitude(rollTotal: number): Attitude {
  if (rollTotal <= 5) {
    return "hostile";
  }
  if (rollTotal >= 9) {
    return "friendly";
  }
  return "indifferent";
}

// What an attitude looks like in the scene that opens with it. A greeting
// rolled friendly was told as a shut door and an accusation (epic run
// 2027-01-01, B20): the word alone lost to the wary trait the GM had just
// written beside it. SRD 5.1 names the three attitudes nowhere, so the words
// are the table's usual ones.
export const ATTITUDE_SHOWS: Record<Attitude, string> = {
  friendly: "They want the party to do well: whatever their manner, they give something the party can use (an answer, a name, a fair price), refuse nothing without offering another way, and open with no accusation.",
  indifferent: "They neither help nor hinder: they deal fairly, and want a reason before they go out of their way.",
  hostile: "They work against the party where they can: they refuse, mislead or call others, which is not yet a fight.",
};

// The social skill each approach rolls.
export const APPROACH_SKILL: Record<string, "persuasion" | "deception" | "intimidation"> = {
  persuade: "persuasion",
  persuasion: "persuasion",
  deceive: "deception",
  deception: "deception",
  lie: "deception",
  intimidate: "intimidation",
  intimidation: "intimidation",
  threaten: "intimidation",
};

export function approachSkill(approach: string): "persuasion" | "deception" | "intimidation" | null {
  return APPROACH_SKILL[approach.trim().toLowerCase()] ?? null;
}

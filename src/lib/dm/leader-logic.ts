// Leaders the party has to find, the rules (issue 1501, step 5): whether a
// side's leader is plain to see, what the party knows of it, what a hero
// learns by studying the group, and who notices a leader that gives itself
// away by rallying. The engine rolls and records (src/lib/dm/leader.ts).
//
// The leader is morale's own (morale-logic.ts leaderOf): the one creature
// whose challenge rating is above every other's on its side. Nothing here
// picks another. This file only says whether the party can tell.
//
// Pure: no database and no dice, so scripts/test-leader-logic.mjs loads it
// directly.
import type { CreatureType } from "@/lib/bestiary/creature-type";
import { sizeRank } from "@/lib/bestiary/enemy-numbers";
import type { LeadWays } from "@/lib/dm/lead-ways-logic";
import { leaderNow } from "@/lib/dm/morale-logic";
import type { ToolError } from "@/lib/dm/tool-errors";

// The check that picks a leader out: a hero's Insight when they study the
// group, and a hero's passive Perception when the leader rallies. Morale's
// own flat number, and a first number like it, to be tuned after live play.
export const LEADER_DC = 10;

// What the party has read of the side, kept on the fight's row
// (encounters.leader_read): nothing yet, the id of the creature they found
// to lead it, or that they read the side and nobody in sight leads it, with
// how many of it were in sight then. The count, so that anyone joining the
// side in their sight makes it worth another look: asked again only when a
// leader joined, the card coming back told them that one had.
export const READ_NOTHING = "";
export function readNobody(side: ReadonlyArray<Pick<LedCreature, "seen">>): string {
  return `-${side.filter((creature) => creature.seen).length}`;
}

// One creature of the side as the rules here see it. `standing`: still in
// the fight. `seen`: on the party's board, which a creature the GM keeps off
// it is not.
export type LedCreature = {
  id: string;
  name: string;
  cr: number;
  // Its prepared fight names it the leader (EncounterEnemy.leads).
  leads?: boolean;
  standing: boolean;
  seen: boolean;
  // As the table sees them (leader-side.ts tableKind).
  kind?: CreatureType | null;
  size?: string | null;
};

// Whether a leader is plain to see, read from its kind and from the
// creatures it leads ("start from the creature's kind"). It shows when the
// party's eyes can tell it from the rest:
//   - a beast: a pack's leader holds its place in the open;
//   - bigger than every creature it leads (an ogre over goblins, "a
//     chieftain a head taller");
//   - of another kind than every creature it leads (a mage among its
//     zombies, a hobgoblin with its wolves).
// One of the same kind and size as its followers does not show: "one goblin
// among a ragtag dozen". The party finds that one. `led`: the rest of its
// side as it was fielded, fallen ones included, so the answer does not
// change as the fight thins.
export function leaderShows(
  leader: Pick<LedCreature, "kind" | "size">,
  led: ReadonlyArray<Pick<LedCreature, "kind" | "size">>,
): boolean {
  if (!led.length) {
    return false;
  }
  if (leader.kind === "beast") {
    return true;
  }
  if (led.every((creature) => sizeRank(leader.size ?? undefined) > sizeRank(creature.size ?? undefined))) {
    return true;
  }
  return Boolean(leader.kind) && led.every((creature) => Boolean(creature.kind) && creature.kind !== leader.kind);
}

export type LeaderFacts = {
  // The creature that leads the side now: morale's leader while it stands.
  // Null for a side of equals, a creature alone, and a side whose leader is
  // down or gone, which nobody leads any more.
  leaderId: string | null;
  // It is plain to see (leaderShows).
  shows: boolean;
  // The party knows it leads: it is on their board, and it shows or they
  // found it. The mark is drawn for them then.
  known: boolean;
  // The party could still learn something by studying the side: it is a
  // group they can see, no leader is marked for them, and they have not
  // already read it as it stands now. The Hand deals the card on this, and
  // it says nothing of whether there is a leader to find.
  open: boolean;
};

// The side, fallen ones included and in the order it was fielded, and what
// the party has read of it so far. `ways`: what the side's author said of
// its leader (issue 1500, lead-ways-logic.ts): whether it is plain to see,
// in place of what its kind says, and whether the next one takes over when
// it falls, who is then the leader the party has to find again.
export function leaderFacts(side: readonly LedCreature[], read: string, ways: LeadWays = {}): LeaderFacts {
  const now = leaderNow(side, ways.falls);
  const leader = side.find((creature) => creature.id === now && creature.standing) ?? null;
  const shows = leader ? (ways.shows ? ways.shows === "plain" : leaderShows(leader, side.filter((creature) => creature.id !== leader.id))) : false;
  const known = leader !== null && leader.seen && (shows || read === leader.id);
  const group = side.filter((creature) => creature.standing && creature.seen).length >= 2;
  // Read as it stands now: a leader that fell, or anyone who arrived since,
  // makes the old reading stale and the side worth studying again.
  const current = read === readNobody(side) || (leader !== null && read === leader.id);
  return { leaderId: leader?.id ?? null, shows, known, open: group && !known && !current };
}

// Why a study cannot be made: there is no group in sight to read, or the
// party has nothing left to learn from it.
export type StudyBar = "no_group" | "known" | "read_none";

export function studyBar(side: readonly LedCreature[], read: string, ways: LeadWays = {}): StudyBar | null {
  const facts = leaderFacts(side, read, ways);
  if (facts.open) {
    return null;
  }
  if (facts.known) {
    return "known";
  }
  return side.filter((creature) => creature.standing && creature.seen).length >= 2 ? "read_none" : "no_group";
}

// The refusal for a study that cannot be made. Each is the game saying no,
// and each says that the action was not spent.
export function studyRefusal(name: string, bar: StudyBar, leaderName: string | null): ToolError {
  const said: Record<StudyBar, string> = {
    no_group: `There is no group of enemies in sight for ${name} to study: picking out a leader needs two or more of them standing.`,
    known: `The party already knows who leads them${leaderName ? `: ${leaderName}` : ""}.`,
    read_none: `The party has already read this side: nobody in sight leads it.`,
  };
  return { error: `${said[bar]} Nothing was spent.`, refused: "rules" };
}

// What a study finds. A check under the number finds nothing. One that met it
// reads the creatures in sight, so a leader the GM keeps off the party's
// board is answered as a side with none is: nobody in sight leads them. It
// was answered as a check that fell short, beside a roll card that said
// "success", which told the table that someone unseen was there.
export type StudyFound = { found: "leader"; id: string; name: string } | { found: "nobody" } | { found: "unclear" };

export function studyOutcome(side: readonly LedCreature[], read: string, total: number, ways: LeadWays = {}): StudyFound {
  if (total < LEADER_DC) {
    return { found: "unclear" };
  }
  const { leaderId } = leaderFacts(side, read, ways);
  const leader = side.find((creature) => creature.id === leaderId && creature.seen);
  return leader ? { found: "leader", id: leader.id, name: leader.name } : { found: "nobody" };
}

// What the party has read once the study is done, for the fight's row. Null
// when it learned nothing and the row keeps what it had.
export function readAfterStudy(outcome: StudyFound, side: readonly LedCreature[]): string | null {
  return outcome.found === "leader" ? outcome.id : outcome.found === "nobody" ? readNobody(side) : null;
}

// What the take_action call's result says of a study, for the GM to narrate.
export function studyNote(name: string, total: number, outcome: StudyFound): string {
  const rolled = `${name} studies the enemy: Insight ${total} against DC ${LEADER_DC}.`;
  switch (outcome.found) {
    case "leader":
      return `${rolled} ${outcome.name} leads them, and is now marked as the leader on the party's board.`;
    case "nobody":
      return `${rolled} Nobody in sight leads them.`;
    case "unclear":
      return `${rolled} ${name} cannot tell who leads them, if anyone does. Name no leader.`;
  }
}

// One hero as a rally's call reaches them. `hears`: conscious, not deafened,
// and outside any Silence, as the rally's own listeners are read (rally.ts).
export type Listener = { name: string; passive: number; hears: boolean };

// Who picks out the creature that called a rally: each hero who heard it and
// whose passive Perception meets the number.
export function rallyNoticedBy(listeners: readonly Listener[]): string[] {
  return listeners.filter((hero) => hero.hears && hero.passive >= LEADER_DC).map((hero) => hero.name);
}

const listed = (names: readonly string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

// What the rally's result adds when the leader was one the party had not
// found: who caught it, or that nobody did and the GM names no leader.
export function rallyNoticeNote(leaderName: string, noticed: readonly string[]): string {
  return noticed.length
    ? `${listed(noticed)} (passive Perception) ${noticed.length === 1 ? "sees" : "see"} who called: ${leaderName} is now marked as the leader on the party's board.`
    : `No hero caught who called (passive Perception under ${LEADER_DC}): the party does not know ${leaderName} leads them. Say a voice called, and name no leader.`;
}

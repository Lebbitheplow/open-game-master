// The DB/model rim of the NPC state guard (the pure half and the why are in
// src/lib/dm/npc-state-guard-logic.ts): who the narration names and what the
// record says of them, one utility read, and what it found. Asked only with
// the table's outcome check on, and only when someone named is held or down,
// the prose shows a body changing, or the party moves while it holds anyone.
// A read that fails finds nothing.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { listNpcs } from "@/lib/db/npcs";
import { askReader } from "@/lib/dm/reader-call";
import { partyFollowers, npcStateWords } from "@/lib/dm/npc-state-logic";
import {
  parseStateReading,
  peopleNamed,
  stateGuardDue,
  stateReading,
  type GuardPerson,
  type StateReading,
} from "@/lib/dm/npc-state-guard-logic";
import { stripReasoningArtifacts } from "@/lib/story-prompt";

export type StateReader = (messages: { role: "system" | "user"; content: string }[]) => Promise<string | null>;

const PARTY_MOVES = new Set(["move_party", "travel"]);

const utilityReader =
  (campaign: Campaign, turn: DmTurn): StateReader =>
  async (messages) => {
    const reply = await askReader(campaign.settings, messages, { task: "npc_state_guard", turnId: turn.id });
    return reply === null ? null : stripReasoningArtifacts(reply);
  };

// What the narration does against the record, or null when nothing was asked
// or nothing could be read. heroes is every character's name.
export async function readStateGuard(
  campaign: Campaign,
  turn: DmTurn,
  heroes: readonly string[],
  narration: string,
  calls: ReadonlyArray<{ name: string; args: Record<string, unknown> }>,
  read: StateReader = utilityReader(campaign, turn),
): Promise<StateReading | null> {
  if (!campaign.gameSettings.narrationGuard || !narration.trim()) {
    return null;
  }
  const cast = listNpcs(campaign.id).filter((npc) => !npc.archived && !npc.companionSheetId);
  const record = (npc: (typeof cast)[number]) =>
    [npcStateWords(npc.state), npc.location ? `at ${npc.location}` : ""].filter(Boolean).join(", ");
  const people: GuardPerson[] = cast.map((npc) => ({ name: npc.name, aliases: npc.aliases, record: npcStateWords(npc.state) ? record(npc) : "" }));
  const named = peopleNamed(narration, people);
  const partyMoved = calls.some((call) => PARTY_MOVES.has(call.name));
  const followers = new Set(
    partyFollowers(
      cast.map((npc) => ({ id: npc.id, name: npc.name, aliases: npc.aliases, state: npc.state })),
      heroes,
    ),
  );
  // Everyone the record sends along when the party moves: its prisoners and
  // whoever travels with it. Only prisoners were asked about, so a magistrate
  // the story left at the lock workshop stayed "with the party" on the record,
  // walked to every place after it, and stood in every fight there (issue
  // 1466).
  const along = cast.filter((npc) => followers.has(npc.id));
  if (!stateGuardDue({ named, narration, partyMoved, partyFollowed: along.length > 0 })) {
    return null;
  }
  // They go along when it moves, named or not: leaving one behind is what
  // the read is for.
  const asked = [...named, ...(partyMoved ? along.map((npc) => people.find((person) => person.name === npc.name)).filter((person): person is GuardPerson => Boolean(person)) : [])];
  const unique = asked.filter((person, index) => asked.findIndex((other) => other.name === person.name) === index);
  const stateCalls = calls.filter((call) => call.name === "npc_state").map((call) => JSON.stringify(call.args));
  const reply = await read(stateReading({ narration, people: unique, calls: stateCalls, heroes }));
  if (reply === null) {
    console.warn(`[npc-state-guard] turn ${turn.id}: the reader call failed; nothing was checked`);
    return null;
  }
  const fight = getActiveEncounter(campaign.id);
  const fighting = fight ? listEnemies(fight.id).map((enemy) => enemy.displayName) : [];
  const reading = parseStateReading(reply, narration, unique, fighting);
  if (reading === null) {
    console.warn(`[npc-state-guard] turn ${turn.id}: the reader's reply was unreadable; nothing was checked`);
    return null;
  }
  if (reading.clashes.length || reading.unrecorded.length) {
    console.warn(`[npc-state-guard] turn ${turn.id}: ${reading.clashes.length} clash(es), ${reading.unrecorded.length} unrecorded change(s)`);
  }
  return reading;
}

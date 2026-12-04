// The spotlight's bookkeeping, without the database: who it names, who has
// answered, and whether it still waits. The floor route, the GM's
// request_player_input, the actions route and the screens all read a
// spotlight through these, so they agree on it.
//
// A spotlight names characters, and was kept as their players: under "All
// active" (gameSettings.multiCharacter) one player fields several heroes, so
// a spotlight on two of them was released by either one answering, and one
// on a single hero was answered by a sibling it never named (issue 1185).
// There the floor also keeps the characters, and each answers for itself.
// userIds and respondedUserIds stay filled in (a player is answered once
// every hero of theirs named has), so whatever reads the floor by player,
// an older app among them, still reads it right.
import type { SpotlightFloor } from "@/lib/db/campaigns";

type Seat = { id: string; userId: string };

// The spotlight on these characters. Per character only where a player may
// field several at once; elsewhere the player is the seat, and a player who
// switches heroes mid-spotlight still answers it.
export function spotlightOn(named: Seat[], prompt: string, perCharacter: boolean): SpotlightFloor {
  const userIds = [...new Set(named.map((sheet) => sheet.userId))];
  const characterIds = [...new Set(named.map((sheet) => sheet.id))];
  return {
    mode: "spotlight",
    userIds,
    prompt,
    respondedUserIds: [],
    ...(perCharacter ? { characterIds, respondedCharacterIds: [] } : {}),
  };
}

function perCharacter(floor: SpotlightFloor): floor is SpotlightFloor & { characterIds: string[] } {
  return Boolean(floor.characterIds?.length);
}

// Whether the spotlight names this character.
export function spotlightNames(floor: SpotlightFloor, sheet: Seat): boolean {
  return perCharacter(floor) ? floor.characterIds.includes(sheet.id) : floor.userIds.includes(sheet.userId);
}

// Whether this character has answered the spotlight.
export function spotlightAnsweredBy(floor: SpotlightFloor, sheet: Seat): boolean {
  return perCharacter(floor) ? (floor.respondedCharacterIds ?? []).includes(sheet.id) : floor.respondedUserIds.includes(sheet.userId);
}

// Someone named has answered: a release hands those answers to the GM.
export function spotlightHasAnswers(floor: SpotlightFloor): boolean {
  return floor.respondedUserIds.length > 0 || (floor.respondedCharacterIds?.length ?? 0) > 0;
}

// Whether the spotlight still waits on someone it names.
export function spotlightWaiting(floor: SpotlightFloor): boolean {
  return perCharacter(floor)
    ? !floor.characterIds.every((id) => (floor.respondedCharacterIds ?? []).includes(id))
    : !floor.userIds.every((id) => floor.respondedUserIds.includes(id));
}

// The spotlight once this player has answered as this character. A
// character it does not name answers nothing. An answer as no character (the
// lead's direction) is the player's, for every hero of theirs it names.
// ownerOf names each named character's player, so a player counts as
// answered once all of theirs have.
export function answeredSpotlight(
  floor: SpotlightFloor,
  userId: string,
  characterId: string | null | undefined,
  ownerOf: (characterId: string) => string | undefined,
): SpotlightFloor {
  if (!perCharacter(floor)) {
    return floor.userIds.includes(userId) && !floor.respondedUserIds.includes(userId)
      ? { ...floor, respondedUserIds: [...floor.respondedUserIds, userId] }
      : floor;
  }
  const before = floor.respondedCharacterIds ?? [];
  const answering = characterId ? [characterId] : floor.characterIds.filter((id) => ownerOf(id) === userId);
  const fresh = answering.filter((id) => floor.characterIds.includes(id) && !before.includes(id));
  if (!fresh.length) {
    return floor;
  }
  const respondedCharacterIds = [...before, ...fresh];
  const respondedUserIds = floor.userIds.filter((user) =>
    floor.characterIds.filter((id) => ownerOf(id) === user).every((id) => respondedCharacterIds.includes(id)),
  );
  return { ...floor, respondedUserIds, respondedCharacterIds };
}

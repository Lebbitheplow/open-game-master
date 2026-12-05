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
//
// A character somebody stands in for (issue 997, src/lib/lent-character-logic.ts)
// is answered for by that person: the seat a spotlight keeps is whoever
// plays the character now, and a spotlight naming one is kept per character,
// since its stand-in plays a hero of their own as well.
import type { SpotlightFloor } from "@/lib/db/campaigns";
import { playerIdOf, borrowerOf } from "@/lib/lent-character-logic";

type Seat = { id: string; userId: string; isCompanion?: boolean; playedBy?: string | null };

// Whoever answers for this character now: its stand-in, else its player.
function seatUser(sheet: Seat): string {
  return playerIdOf({ userId: sheet.userId, isCompanion: sheet.isCompanion === true, playedBy: sheet.playedBy });
}

function lent(sheet: Seat): boolean {
  return borrowerOf({ userId: sheet.userId, isCompanion: sheet.isCompanion === true, playedBy: sheet.playedBy }) !== null;
}

// The spotlight on these characters. Per character only where a player may
// field several at once, or stands in for one of those named; elsewhere the
// player is the seat, and a player who switches heroes mid-spotlight still
// answers it.
export function spotlightOn(named: Seat[], prompt: string, allActive: boolean): SpotlightFloor {
  const perCharacter = allActive || named.some(lent);
  const userIds = [...new Set(named.map(seatUser))];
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
  return perCharacter(floor) ? floor.characterIds.includes(sheet.id) : floor.userIds.includes(seatUser(sheet));
}

// Whether this character has answered the spotlight.
export function spotlightAnsweredBy(floor: SpotlightFloor, sheet: Seat): boolean {
  return perCharacter(floor) ? (floor.respondedCharacterIds ?? []).includes(sheet.id) : floor.respondedUserIds.includes(seatUser(sheet));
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

// The spotlight after a character it may name changed hands (issue 997): a
// stand-in was named for it, or it went back to its own player. Whoever
// plays it now is the one waited on, so the table is not left waiting on a
// player who is away. `sheets` are the table's characters as they stand
// after the change; `before` is who played this one until now.
export function spotlightRehanded(floor: SpotlightFloor, sheet: Seat, before: string, sheets: readonly Seat[]): SpotlightFloor {
  const now = seatUser(sheet);
  if (now === before) {
    return floor;
  }
  if (!perCharacter(floor)) {
    // The player was the seat, and the floor kept no characters: the one
    // waited on changes only when it was this character's player and they
    // have not answered yet.
    if (!floor.userIds.includes(before) || floor.respondedUserIds.includes(before)) {
      return floor;
    }
    // Their other characters, were they named, cannot be told from here, so
    // the spotlight is kept per character from now on, on this one.
    return {
      ...floor,
      userIds: [...new Set(floor.userIds.map((id) => (id === before ? now : id)))],
      characterIds: sheets.filter((entry) => !entry.isCompanion && (entry.id === sheet.id || (floor.userIds.includes(seatUser(entry)) && seatUser(entry) !== before && seatUser(entry) !== now))).map((entry) => entry.id),
      respondedCharacterIds: sheets.filter((entry) => !entry.isCompanion && entry.id !== sheet.id && floor.respondedUserIds.includes(seatUser(entry))).map((entry) => entry.id),
    };
  }
  if (!floor.characterIds.includes(sheet.id)) {
    return floor;
  }
  const playerOf = new Map(sheets.map((entry) => [entry.id, seatUser(entry)]));
  const answered = floor.respondedCharacterIds ?? [];
  const userIds = [...new Set(floor.characterIds.flatMap((id) => playerOf.get(id) ?? []))];
  return {
    ...floor,
    userIds,
    respondedUserIds: userIds.filter((user) => floor.characterIds.filter((id) => playerOf.get(id) === user).every((id) => answered.includes(id))),
  };
}

// The spotlight once a player has left the table (issue 997): it stops
// naming them and their characters, so the table is not left waiting on
// someone who is gone. `sheets` are the characters still at the table.
// Null when it named nobody else: the caller lets the spotlight go.
export function spotlightWithout(floor: SpotlightFloor, userId: string, goneIds: readonly string[], sheets: readonly Seat[]): SpotlightFloor | null {
  if (!perCharacter(floor)) {
    if (!floor.userIds.includes(userId)) {
      return floor;
    }
    const userIds = floor.userIds.filter((id) => id !== userId);
    return userIds.length ? { ...floor, userIds, respondedUserIds: floor.respondedUserIds.filter((id) => id !== userId) } : null;
  }
  const gone = new Set(goneIds);
  if (!floor.characterIds.some((id) => gone.has(id))) {
    return floor;
  }
  const characterIds = floor.characterIds.filter((id) => !gone.has(id));
  if (!characterIds.length) {
    return null;
  }
  const playerOf = new Map(sheets.map((entry) => [entry.id, seatUser(entry)]));
  const answered = (floor.respondedCharacterIds ?? []).filter((id) => !gone.has(id));
  const userIds = [...new Set(characterIds.flatMap((id) => playerOf.get(id) ?? []))];
  return {
    ...floor,
    userIds,
    characterIds,
    respondedCharacterIds: answered,
    respondedUserIds: userIds.filter((user) => characterIds.filter((id) => playerOf.get(id) === user).every((id) => answered.includes(id))),
  };
}

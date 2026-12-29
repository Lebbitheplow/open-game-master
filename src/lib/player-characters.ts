import type { CharacterSheet } from "@/lib/schemas/sheet";
import { dominatorOf } from "@/lib/dm/combat-sides-logic";
import { lentOut, borrows } from "@/lib/lent-character-logic";

export function ownedCharacters(sheets: CharacterSheet[], userId: string): CharacterSheet[] {
  return sheets.filter((sheet) => sheet.userId === userId && !sheet.isCompanion);
}

export function selectedCharacter(sheets: CharacterSheet[], userId: string, selectedId = ""): CharacterSheet | null {
  const own = ownedCharacters(sheets, userId);
  return own.find((sheet) => sheet.id === selectedId) ?? own[0] ?? null;
}

// The AI companions this player commands in fights (sheet.commandedBy,
// src/lib/dm/companion-command.ts): theirs to act as on the companion's own
// turn and only then. The DM plays them out of fights.
export function commandedCharacters(sheets: CharacterSheet[], userId: string): CharacterSheet[] {
  return userId ? sheets.filter((sheet) => sheet.isCompanion && !sheet.summon && sheet.commandedBy === userId) : [];
}

// The other players' characters this player stands in for (issue 997,
// src/lib/lent-character-logic.ts): theirs to play, in and out of fights, until
// the character goes back to its own player. The sheet itself stays the
// owner's.
export function borrowedCharacters(sheets: CharacterSheet[], userId: string): CharacterSheet[] {
  return sheets.filter((sheet) => borrows(sheet, userId));
}

// Viewing another sheet does not hand that character the initiative turn.
// The turn's character is one of the player's own, a character they stand
// in for, or a companion they command. One of their own that somebody
// stands in for is that person's turn, not theirs.
export function initiativeCharacter(sheets: CharacterSheet[], userId: string, characterId?: string | null): CharacterSheet | null {
  if (!characterId) return null;
  return (
    ownedCharacters(sheets, userId).find((sheet) => sheet.id === characterId && !lentOut(sheet, userId)) ??
    borrowedCharacters(sheets, userId).find((sheet) => sheet.id === characterId) ??
    commandedCharacters(sheets, userId).find((sheet) => sheet.id === characterId) ??
    null
  );
}

// The reactions a stand-in may take beside the character acting (issue
// 997): every character they stand in for, and while one of those acts,
// their own selected hero, who would otherwise be the one acting.
export function borrowerReactors(
  sheets: CharacterSheet[],
  userId: string,
  actingId: string | undefined,
  selectedId?: string,
): CharacterSheet[] {
  const borrowed = borrowedCharacters(sheets, userId);
  if (!borrowed.length) return [];
  const own = borrowed.some((sheet) => sheet.id === actingId) ? selectedCharacter(sheets, userId, selectedId) : null;
  return [...(own && !lentOut(own, userId) ? [own] : []), ...borrowed].filter((sheet) => sheet.id !== actingId);
}

// The companion whose turn it is when nobody at the table commands it: at a
// table a person runs, that person plays its turn, with its own Hand, as they
// play a hero's (src/lib/dm/companion-command.ts gmCompanionTurn is the
// server's word). The sheet's commandedBy is what the client can see of who
// commands it.
export function gmTurnCompanion(sheets: CharacterSheet[], characterId?: string | null): CharacterSheet | null {
  if (!characterId) return null;
  const sheet = sheets.find((entry) => entry.id === characterId);
  return sheet?.isCompanion && !(sheet.commandedBy && !sheet.summon) ? sheet : null;
}

// The hero whose turn it is when a Dominate spell from the other side holds
// them: at a table a person runs, that person plays the turn with the hero's
// own Hand (issue 685 audit, 4.G), as the server's gmCompanionTurn says. The
// same reading as its dominatedByFoe: the charm's meta names a Domination
// spell and its caster, and the fight puts the hero on the foes' side.
export function gmTurnDominated(
  sheets: CharacterSheet[],
  characterId: string | null | undefined,
  sides: Record<string, string> | null | undefined,
): CharacterSheet | null {
  if (!characterId || sides?.[characterId] !== "foe") return null;
  const sheet = sheets.find((entry) => entry.id === characterId);
  return sheet && !sheet.isCompanion && dominatorOf(sheet.conditions, sheet.conditionMeta) ? sheet : null;
}

// The person's other characters who may answer a hit with their reaction
// while another acts: every one of theirs but the one acting, when the table
// fields them all at once. With one fielded at a time only the selected one
// may act (resolveActionCharacter), and that one is the one acting.
export function offTurnReactors(
  sheets: CharacterSheet[],
  userId: string,
  actingId: string | undefined,
  multiCharacter: "off" | "one_active" | "all_active" | undefined,
): CharacterSheet[] {
  if (multiCharacter !== "all_active") return [];
  return ownedCharacters(sheets, userId).filter((sheet) => sheet.id !== actingId);
}

// The companions whose reactions this person plays between turns, beside the
// one acting (issue 685): the ones they command in fights, and from the GM
// seat at a table a person runs, every one nobody commands (gmTurnCompanion
// is the same rule for a companion's own turn). An AI-run table plays an
// uncommanded companion's reactions itself.
export function companionReactors(
  sheets: CharacterSheet[],
  userId: string,
  actingId: string | undefined,
  runsTable: boolean,
): CharacterSheet[] {
  return sheets.filter(
    (sheet) =>
      sheet.isCompanion &&
      sheet.id !== actingId &&
      ((!sheet.summon && Boolean(userId) && sheet.commandedBy === userId) || (runsTable && Boolean(gmTurnCompanion(sheets, sheet.id)))),
  );
}

// Whether this person may be asked for `sheet`'s reactions beside the one
// acting: any character of theirs, one they stand in for, a companion they
// command, and from the GM seat every companion. Wider than the three lists
// above, which also ask what the table fields: the board measures from each of
// these, and the Hand deals for those it may.
export function playsReactionsOf(sheet: CharacterSheet, userId: string, runsTable: boolean): boolean {
  if (sheet.isCompanion) return runsTable || (Boolean(userId) && sheet.commandedBy === userId);
  return Boolean(userId) && (sheet.userId === userId || borrows(sheet, userId));
}

// The heroes a typed line may speak for as a reaction (the composer's
// Speaking as, issue 685): the hero whose turn it is (their words are their
// turn's otherwise, and a reaction counted as their turn's word let the AI
// play that turn for them), the person's other heroes the table fields and
// the companions they command, with their reaction unspent, while a hit is
// still open: each one hit, and the one whose reaction card was handed to
// the box (`pinned`, "Edit in chat"), which may answer a hit on an ally
// (Protection, Cutting Words). Empty off the person's own turn: the box is
// shut then.
export function typedReactors(
  sheets: CharacterSheet[],
  userId: string,
  turnId: string | undefined,
  multiCharacter: "off" | "one_active" | "all_active" | undefined,
  encounter: { lastHits?: Array<{ characterId: string }>; reactionsUsed?: string[] } | null | undefined,
  pinned?: string | null,
): Array<{ id: string; name: string }> {
  if (!turnId || !userId || !encounter?.lastHits?.length) return [];
  const hit = new Set(encounter.lastHits.map((entry) => entry.characterId));
  const spent = new Set(encounter.reactionsUsed ?? []);
  const seen = new Set<string>();
  const turnHero = sheets.filter((sheet) => sheet.id === turnId);
  return [...turnHero, ...offTurnReactors(sheets, userId, turnId, multiCharacter), ...borrowerReactors(sheets, userId, turnId), ...commandedCharacters(sheets, userId)].flatMap((sheet) => {
    if (seen.has(sheet.id) || !(hit.has(sheet.id) || sheet.id === pinned) || spent.has(sheet.id)) return [];
    seen.add(sheet.id);
    return [{ id: sheet.id, name: sheet.name }];
  });
}

export function resolveActionCharacter({ sheets, userId, selectedId, characterId, initiativeId, reaction = false, talk = false, multiCharacter = "off" }: {
  sheets: CharacterSheet[];
  userId: string;
  selectedId?: string;
  characterId?: string;
  initiativeId?: string | null;
  reaction?: boolean;
  // Table talk: said by the person, so a character of theirs somebody
  // stands in for still names them.
  talk?: boolean;
  multiCharacter?: "off" | "one_active" | "all_active";
}): { sheet: CharacterSheet } | { error: string; status: number } {
  const selected = selectedCharacter(sheets, userId, selectedId);
  const expected = initiativeCharacter(sheets, userId, initiativeId);
  const lent = characterId ? ownedCharacters(sheets, userId).find((entry) => entry.id === characterId && lentOut(entry, userId)) : undefined;
  const sheet = characterId ? (initiativeCharacter(sheets, userId, characterId) ?? lent ?? null) : (!reaction && expected) || selected;
  if (!sheet) return { error: "That is not one of your characters.", status: 404 };
  // A character somebody stands in for is that person's to play (issue
  // 997): two people moving one hero is what the stand-in is there to stop.
  // Their own player takes them back first.
  if (!talk && lentOut(sheet, userId)) {
    return { error: `${sheet.name} is in another player's hands for now. Take them back in the Party tab to play them yourself.`, status: 409 };
  }
  // A character this person stands in for acts when named: on their own
  // turn while a fight holds the floor, with their reaction between turns,
  // and freely outside one. The stand-in's own selection stays their own
  // hero, so the "select them first" rule below is not asked of it.
  if (borrows(sheet, userId)) {
    return talk || !initiativeId || initiativeId === sheet.id || (reaction && characterId === sheet.id)
      ? { sheet }
      : { error: "Wait for that character's turn in the initiative order. Use OOC for table talk.", status: 409 };
  }
  // A companion takes orders on its own turn in a fight, and between turns
  // only its reaction (a reaction card, issue 685): its commander plays both.
  if (sheet.isCompanion) {
    return (reaction && characterId === sheet.id) || (!reaction && initiativeId === sheet.id)
      ? { sheet }
      : { error: `${sheet.name} follows your orders on their own turn in a fight, and with their reaction between turns; the GM plays them otherwise.`, status: 409 };
  }
  if (multiCharacter !== "all_active" && sheet.id !== selected?.id) {
    return { error: "Select that character before acting as them.", status: 409 };
  }
  if (!reaction && initiativeId && sheet.id !== initiativeId) {
    return { error: "Wait for that character's turn in the initiative order. Use OOC for table talk.", status: 409 };
  }
  return { sheet };
}

// The characters in play, without the database: with one character active
// per player, each player's selected one (else their first) and every
// companion; otherwise all of them. The server's fieldedSheets
// (src/lib/dm/roster.ts) reads the selections from the members table and
// asks this; the Party panel asks it with the members it already holds.
export function fieldedOf(
  sheets: CharacterSheet[],
  multiCharacter: "off" | "one_active" | "all_active" | undefined,
  activeOf: (userId: string) => string | undefined,
): CharacterSheet[] {
  if (multiCharacter !== "one_active") {
    return sheets;
  }
  const firstByUser = new Map<string, string>();
  for (const sheet of sheets) {
    if (!sheet.isCompanion && !firstByUser.has(sheet.userId)) {
      firstByUser.set(sheet.userId, sheet.id);
    }
  }
  return sheets.filter((sheet) => {
    if (sheet.isCompanion) {
      return true;
    }
    const selected = activeOf(sheet.userId);
    const chosen = sheets.some((entry) => entry.userId === sheet.userId && !entry.isCompanion && entry.id === selected)
      ? selected
      : firstByUser.get(sheet.userId);
    return !chosen || chosen === sheet.id;
  });
}

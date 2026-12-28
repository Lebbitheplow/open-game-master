// Who a WorldForge secret has reached: nobody, some of the party's
// characters, or the whole party. The one reading of it, so the Secrets
// view, the players' view, the storyteller's note, Ask, World Health and the
// lore entry the secret was told in never disagree.
//
// A secret told to some characters follows the character, not the player:
// whoever plays one of them now reads it, a player's other characters do not
// know it, and it is the party's only once the rest are told. Pure and free
// of "@/" imports, so the suites load it directly.

import type { Secret } from "./model.ts";

type Told = Pick<Secret, "partyKnows" | "toldTo">;

// "party": everyone has learned it. "some": only the characters in
// secretToldTo. "none": the GM's alone.
export type SecretReach = "party" | "some" | "none";

// The characters (sheet ids) who know it while the rest of the party does
// not. Empty once the party knows: there is no "rest" left to keep it from.
export function secretToldTo(secret: Told): string[] {
  return secret.partyKnows ? [] : (secret.toldTo ?? []);
}

export function secretReach(secret: Told): SecretReach {
  return secret.partyKnows ? "party" : secretToldTo(secret).length ? "some" : "none";
}

// Whether somebody playing these characters has been told it.
export function secretKnownTo(secret: Told, characterIds: readonly string[]): boolean {
  return secret.partyKnows || secretToldTo(secret).some((id) => characterIds.includes(id));
}

// A character as far as reading goes: its own player, and whoever stands in
// for them tonight (src/lib/lent-character-logic.ts).
export type ToldCharacter = { id: string; userId: string; isCompanion: boolean; playedBy?: string | null };

// The people who read what these characters were told: whoever plays each
// one now and its own player, as a whisper is read (src/lib/dm/whispers.ts
// whisperReaders). A character that left the table has no reader.
export function toldReaders(characterIds: readonly string[], characters: readonly ToldCharacter[]): string[] {
  const readers = new Set<string>();
  for (const sheet of characters) {
    if (!characterIds.includes(sheet.id)) continue;
    if (sheet.userId) readers.add(sheet.userId);
    if (!sheet.isCompanion && sheet.playedBy) readers.add(sheet.playedBy);
  }
  return [...readers];
}

// Who was told is the reveal's to write (src/lib/db/world-forge.ts
// revealSecret, tellSecret), never an editor's save: a secret keeps the list
// it had, whatever the save carried, so a page opened before the telling
// cannot take it back or open the entry to the table. The entry it was told
// in is kept with the list: a save that carried neither used to drop both,
// and the entry, with nothing left to keep it to anyone, opened to everyone.
export function keepToldFields<T extends { secrets: Secret[] }>(before: { secrets: Secret[] }, doc: T): T {
  const was = new Map(before.secrets.map((secret) => [secret.id, secret]));
  return {
    ...doc,
    secrets: doc.secrets.map((secret) => {
      const { toldTo: _sent, ...rest } = secret;
      void _sent;
      const kept = was.get(secret.id);
      return kept?.toldTo?.length && kept.revealedAs
        ? { ...rest, ...(kept.revealedAt ? { revealedAt: kept.revealedAt } : {}), revealedAs: kept.revealedAs, toldTo: kept.toldTo }
        : rest;
    }),
  };
}

// The names of the characters told, in the order given; one who has left the
// table is left out.
export function toldNames(secret: Told, nameOf: (characterId: string) => string): string[] {
  return secretToldTo(secret).map(nameOf).filter(Boolean);
}

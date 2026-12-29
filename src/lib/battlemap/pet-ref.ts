// The board's name for a creature bound to a character (a familiar, a
// ranger's companion, a drake): it has no sheet and no enemy row, so its
// token is found by its owner's id and its own name. Pure, for the board in
// the browser as much as for the engine.

import { textKey } from "@/lib/language/text-logic";

const PREFIX = "pet:";

export function petRef(ownerId: string, petName: string): string {
  return `${PREFIX}${ownerId}:${textKey(petName)}`;
}

// Whose pet a ref names, and the key of its name, or null for any other ref.
// A ridden drake's mount record is "pet:<name>" with no owner, and is none.
export function petRefParts(refId: string): { ownerId: string; key: string } | null {
  if (!refId.startsWith(PREFIX)) {
    return null;
  }
  const cut = refId.indexOf(":", PREFIX.length);
  return cut > PREFIX.length ? { ownerId: refId.slice(PREFIX.length, cut), key: refId.slice(cut + 1) } : null;
}

export function isPetToken(token: { kind: string; refId: string }): boolean {
  return token.kind === "npc" && petRefParts(token.refId) !== null;
}

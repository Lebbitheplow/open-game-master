// Whether a player's line holds words of their own.
//
// A card played in a fight is the whole line: the Hand writes its sentence
// and the player types nothing, so every reader of "what the player wrote"
// skips a line that has a card. Outside a fight a card can ride with a typed
// message (discussion 1762): "I search the desk" with Guidance attached is
// one line, and its words are the player's. Such a card keeps its own
// sentence in the intent's `attached`, and the line's content is what was
// typed. Read with a bare `!message.intent`, those words were nobody's: the
// check they named was never rolled, so the d4 the card had just given
// landed on nothing.
//
// One question, asked here, so a reader cannot answer it its own way. Pure.

type CardLike = { attached?: string } | null | undefined;

// The card when it is the whole line, null when the line has none or when
// it rides with typed words. Replaces a bare test of the intent in a reader
// that wants to know whether the content is a card's sentence.
export function cardAlone<T extends { attached?: string }>(intent: T | null | undefined): T | null {
  return intent && !intent.attached ? intent : null;
}

// Whether a card rides with words the player typed.
export function isAttachedCard(intent: CardLike): boolean {
  return Boolean(intent?.attached);
}

// What the player typed on this line: the content of a line with no card or
// with a card attached to it, and null for a card played alone, whose
// content is the Hand's sentence.
export function typedWordsOf(message: { content: string; intent?: CardLike }): string | null {
  return cardAlone(message.intent) ? null : message.content;
}

// The sentence a line's card wrote: the content of a card played alone, the
// intent's own for one attached to typed words, and null with no card.
export function cardSentenceOf(message: { content: string; intent?: CardLike }): string | null {
  if (!message.intent) {
    return null;
  }
  return message.intent.attached ?? message.content;
}

// ---- what may ride with a message ----

type AttachedIntent = {
  card?: "attack" | "rider" | "spell" | "reaction" | "feature" | "gear" | "basic";
  attached?: string;
  targetKind?: "enemy" | "ally" | "self";
  atX?: number;
  towardX?: number;
};

// Why a card may not ride with this message, or null when it may:
//   "kind"      sent with Say or as table talk, where a card resolved beside
//               the words would be an action nobody declared;
//   "reaction"  a reaction answers something, on its own;
//   "fight"     in a fight the Hand plays a card by itself, on its turn;
//   "unhelpful" an attack, a card aimed at an enemy or laid on a square,
//               which the ruling keeps out of the folded hand
//               (src/lib/battlemap/hand-out-of-fight-logic.ts).
// The server asks this of what it was sent, whatever screen sent it: before,
// a card sent with Say was dropped without a word and the line still went.
export type AttachedProblem = "kind" | "reaction" | "fight" | "unhelpful";

export function attachedCardProblem(intent: AttachedIntent | null | undefined, at: { kind: "do" | "say" | "ooc"; inFight: boolean }): AttachedProblem | null {
  if (!intent?.attached) {
    return null;
  }
  if (at.kind !== "do") {
    return "kind";
  }
  if (intent.card === "reaction") {
    return "reaction";
  }
  if (at.inFight) {
    return "fight";
  }
  if (intent.card === "attack" || intent.card === "rider" || intent.targetKind === "enemy" || intent.atX !== undefined || intent.towardX !== undefined) {
    return "unhelpful";
  }
  return null;
}

// A card spent by amount that asks for more than its pool has left: what is
// left, for the refusal. Null when the amount fits, the card names none, or
// the sheet keeps no pool under that name (the tool then has the last word).
export function amountOverPool(
  intent: { amount?: number } | null | undefined,
  pool: { max: number; used: number } | null | undefined,
): { left: number; asked: number } | null {
  if (!intent?.amount || !pool) {
    return null;
  }
  const left = Math.max(0, pool.max - pool.used);
  return intent.amount > left ? { left, asked: intent.amount } : null;
}

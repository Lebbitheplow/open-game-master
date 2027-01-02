// The cards a character holds outside a fight (discussion 1762).
//
// Outside a fight the player types what they do, and the fight's Hand is
// put away. That left the helpful things a sheet can do to the typed line
// alone: "I cast Guidance on Bram, then he searches the desk" was two
// things for the GM to read out of one sentence, and the d4 was often told
// and never rolled. One folded button by the message box now opens the
// cards that help: a picked card rides with the message, the engine
// resolves it first, and the words are answered with its effect in place.
//
// Which cards those are is the maintainer's ruling, kept here as one rule
// and a few names: anything that lands on the character or a party member
// is in, whether or not it asks who; attacks, reactions, anything aimed at
// an enemy and anything that needs a square on a board are out, and so are
// spells cast on a thing or a place (Knock), which stay typed. The cards
// are the fight Hand's own (deriveHand for a turn with no fight), so a card
// its builder already shuts outside a fight stays shut, with its reason.
//
// Pure: the cards in, the cards out. scripts/test-hand-out-of-fight.mjs.
import type { BasicActionId, HandCard } from "@/lib/battlemap/hand-core";
import { composeSentence, handReady, intentBody, type HandAim, type HandChoices, type HandIntentBody } from "@/lib/battlemap/hand-play";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";

// Why a card is left out, for the suite and for whoever reads a row of it.
export type LeftOut =
  // A weapon swing, a rider on one, a spell or feature that rolls to hit.
  | "attack"
  // Played when something calls for it, never on its own.
  | "reaction"
  // Aimed at an enemy, or forcing a save on one.
  | "enemy"
  // Laid on a square of a board, which only a fight has.
  | "square"
  // Named by the ruling: it helps only the fight that follows.
  | "named"
  // A basic action of a fight's turn (Dodge, Dash, End turn).
  | "turn"
  // Cast on a thing or a place, or calling a creature: said in words.
  | "typed"
  // The card needs a sentence finished by hand that no number finishes.
  | "words";

// The ruling's names. Divine Favor, Hunter's Mark and True Strike land on
// their caster and so pass the rule, but each only readies an attack.
const NAMED_OUT = ["Divine Favor", "Hunter's Mark", "True Strike"].map(textKey);

// The basic actions that help someone: the rest are a fight turn's.
const HELPING: ReadonlySet<BasicActionId> = new Set(["help", "stabilize", "wake"]);

const onParty = (card: HandCard) => card.target === "ally" || card.target === "self";

// A card whose sentence is finished with a number and nothing else: a pool
// spent by amount (Lay on Hands' hit points, a spend counted in ki or
// points). Attached to a message, the number rides in the card.
export function asksNumber(card: HandCard): boolean {
  return card.compose && card.intent.card === "feature" && (card.heals || card.unit !== undefined);
}

// What is left of the pool a number card spends from, the most its number
// field takes; null when the sheet keeps no such pool.
export function numberLeft(card: HandCard, sheet: Pick<CharacterSheet, "resources">): number | null {
  const state = card.pool ? sheet.resources[card.pool] : undefined;
  return state ? Math.max(0, state.max - state.used) : null;
}

function names(card: HandCard): string[] {
  const { intent } = card;
  return [card.name, card.engineName ?? "", intent.card === "spell" ? intent.spell : "", intent.card === "feature" ? intent.resourceId : ""].filter(Boolean).map(textKey);
}

// Why this card stays out of the folded hand, or null when it is dealt.
export function leftOut(card: HandCard): LeftOut | null {
  const { intent } = card;
  if (intent.card === "reaction" || card.cost === "reaction") {
    return "reaction";
  }
  if (intent.card === "attack" || intent.card === "rider" || intent.card === "monster" || card.type === "attack" || card.type === "rider" || card.cost === "rider") {
    return "attack";
  }
  if (names(card).some((name) => NAMED_OUT.includes(name))) {
    return "named";
  }
  if (card.target === "enemy" || card.save) {
    return "enemy";
  }
  if (card.toHit !== null || (card.damage !== null && !card.heals && card.type !== "ward")) {
    return "attack";
  }
  if (card.area || card.moves) {
    return "square";
  }
  switch (intent.card) {
    case "basic":
      return HELPING.has(intent.action) ? null : "turn";
    case "gear":
      // Drunk, eaten or applied, or handed to someone. Drawing, stowing and
      // dropping are a fight's object interactions.
      return intent.action === "use" || intent.action === "hand" ? null : "turn";
    case "spell":
      if (card.summon) {
        return "typed";
      }
      // With nobody to pick, only a spell that mends or wards lands on the
      // party (Mass Healing Word, Prayer of Healing): the rest is cast on a
      // thing or a place.
      return onParty(card) || card.heals || card.type === "mend" || card.type === "ward" ? null : "typed";
    case "feature":
      return card.compose && !asksNumber(card) ? "words" : null;
    default:
      return "attack";
  }
}

// The folded hand: the fight Hand's cards for a turn with no fight, less
// what the ruling leaves out. A card its builder shut keeps its reason.
export function outOfFightCards(cards: readonly HandCard[]): HandCard[] {
  return cards.filter((card) => leftOut(card) === null);
}

// Whether the button shows at all: only when something can be played. A
// hand of shut cards (no slot left, nothing to wake) is nothing to open.
export function hasOutOfFightHand(cards: readonly HandCard[]): boolean {
  return outOfFightCards(cards).some((card) => !card.disabled);
}

// ---- a card picked to ride with the message ----

// The one card by the message box: who it is for, its pick, and its number.
export type AttachedCard = { card: HandCard; aim: HandAim | null; choices: HandChoices; amount: number | null };

// The party members a card may be aimed at, out of everyone at the table:
// the dead for a spell that returns them and nobody else for it, the holder
// left out where the card says "other than yourself". A card that lands on
// its holder alone asks nobody.
export type PartyPick = { id: string; name: string; dead?: boolean };
export function attachAims(card: HandCard, selfId: string, party: readonly PartyPick[]): HandAim[] {
  if (card.target !== "ally") {
    return [];
  }
  return party
    .filter((entry) => (card.takesTheDead ? entry.dead === true : entry.dead !== true) && !(card.othersOnly && entry.id === selfId))
    .map((entry) => ({ id: entry.id, name: entry.name, kind: entry.id === selfId ? ("self" as const) : ("ally" as const) }));
}

// What still keeps the card from going, for the line under it: nobody
// picked, no number, or a number past what the pool has left.
export type AttachWait = "aim" | "number" | "over" | "shut";
export function attachWait(attached: AttachedCard, left: number | null): AttachWait | null {
  const { card, aim, choices, amount } = attached;
  if (card.disabled) {
    return "shut";
  }
  if (!handReady(card, aim, choices)) {
    return "aim";
  }
  if (asksNumber(card)) {
    if (!amount || amount < 1 || !Number.isInteger(amount)) {
      return "number";
    }
    if (left !== null && amount > left) {
      return "over";
    }
  }
  return null;
}

// The card's own sentence, as the fight Hand writes it, with its number in
// the gap a per-point card leaves for one.
export function attachedSentence(attached: AttachedCard): string {
  const { card, aim, choices, amount } = attached;
  const sentence = composeSentence(card, aim, [], choices);
  if (!asksNumber(card) || !amount) {
    return sentence;
  }
  // The gap is the two spaces composeSentence leaves where the player
  // would type the number (hand-play.ts).
  const [before, after] = sentence.split("  ");
  return after === undefined ? sentence : `${before} ${amount} ${after}`;
}

// What the actions route is sent. With words typed, they are the message
// and the card's sentence rides in the intent (`attached`); with none, the
// card goes alone under its own sentence, as a card always has.
export function attachedPost(attached: AttachedCard, typed: string): { content: string; intent: HandIntentBody & { attached?: string; amount?: number } } {
  const { card, aim, choices, amount } = attached;
  const sentence = attachedSentence(attached);
  const words = typed.trim();
  return {
    content: words || sentence,
    intent: {
      ...intentBody(card, aim, [], choices),
      ...(asksNumber(card) && amount ? { amount } : {}),
      ...(words ? { attached: sentence } : {}),
    },
  };
}

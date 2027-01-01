// The Hand's card for a feature that moves a creature: it picks the creature,
// when it moves another, and then the square, and the spend makes the move.
//
// Issue 1773 settled who such a feature may move and left the move to a
// second call (move_token), which a table could forget after the use was
// paid. On a live board the card now carries both picks: the creature among
// the characters the server says the feature reaches now
// (src/lib/dm/willing-move.ts movableNow, the same two answers a spend and a
// move_token are refused by), and the square, tapped on the board as Mantle
// of Inspiration's stride is (hand-area.ts HandArea.move). An NPC ally and a
// dominated creature are among them, sent by their enemyId. use_resource takes
// them as its target and its x and y (src/lib/dm/intent-logic.ts) and moves
// the creature in the spend (src/lib/dm/ar-ws-shadow-walk.ts jumpToSquare,
// resource-tools.ts, ar-ws-lunar-phenomenon.ts, ar-ws-transposition.ts).
//
// The square is judged where every teleport's is, by the board at the play
// (map-tools.ts teleportSquareRefusal): a refusal spends nothing and the card
// stays in the hand.
//
// A card that picks among options, one of which moves another creature
// (Hidden Paths: the druid, or a creature touched), stays one card: its
// creature and square are asked for only while that option is the pick
// (`when`, read by hand-play.ts paidMoveOff).
//
// With no board, or no token of the holder's on it, the server names nobody
// and the card is what it was: aimed at nothing, the move left to the GM. So
// is a card that must name its creature while nobody is in its reach. A pet
// and a loose object have no chip in the Hand, and stay a typed request.
//
// Pure. Read by hand-subclass.ts (an authored spend's card) and
// hand-spells.ts (a counter's card); the rows are srd/paid-move-rows.ts.
import type { HandArea } from "@/lib/battlemap/hand-area";
import type { HandBoardFacts, HandCard } from "@/lib/battlemap/hand-core";
import { paidMoveKey, type PaidMove } from "@/lib/srd/paid-move-rows";

type T = (key: string, vars?: Record<string, string | number>) => string;

// What the card gains on a live board, or nothing.
export function paidMoveAim(
  move: PaidMove | null,
  spend: { name: string; variant?: string | null; when?: string },
  board: HandBoardFacts | undefined,
  t: T,
): Partial<Pick<HandCard, "target" | "moves" | "area" | "range" | "othersOnly">> {
  const among = move ? board?.moves?.[paidMoveKey(spend.name, spend.variant)] : undefined;
  if (!move || !among) return {};
  // Nobody the feature can move now (none in reach, none seen): the card is
  // what it was, so the use can still be paid for a loose object or for a
  // creature with no chip, and the move asked for in words.
  if (move.needs === "both" && !among.length) return {};
  const area: HandArea = { spell: spend.name, slotLevel: null, pick: "point", shape: "sphere", tone: "radiant", summary: t("{feet} ft", { feet: move.feet }), move: true };
  // The creature moved must be named; one who only comes along, or is
  // swapped with, is offered when somebody is in reach.
  const aimed = move.needs === "both" || among.length > 0;
  return {
    area,
    moves: { needs: move.needs, among, ...(spend.when ? { when: spend.when } : {}) },
    ...(aimed ? { target: "ally" as const, othersOnly: true, range: move.withinFt ? t("{feet} ft", { feet: move.withinFt }) : "" } : {}),
  };
}

// Enemy intent as the board receives it (docs/visual-overhaul-plan.md 5.6).
//
// This file is the projection's SHAPE and the client's last check on it, not
// the engine feature. Nothing in the engine records an intent yet: the plan's
// two sources (a `declare_intent` DM tool, and `tactics.ts` deriving the
// likely one) and the redaction in `view.ts` are server work still to do.
// Until a projection carries `intents`, the board draws none.
//
// Pure: no DOM, no React. scripts/test-board-intent.mjs drives it.
import { translate } from "@/lib/messages-logic";

type Translator = (key: string, vars?: Record<string, string | number>) => string;
const enT: Translator = (key, vars) => translate("en", key, vars);

export type IntentSource = "declared" | "likely";

// What kind of thing is planned, which picks the badge's glyph.
export const INTENT_VERB_KINDS = ["melee", "ranged", "spell", "move", "other"] as const;
export type IntentVerbKind = (typeof INTENT_VERB_KINDS)[number];

export type TokenIntent = {
  actorTokenId: string;
  // The thing planned, as the table would say it: "Longsword", "Pounce".
  verb: string;
  verbKind?: IntentVerbKind;
  // Absent for an intent with no single mark (a breath weapon, a retreat).
  targetTokenId?: string | null;
  // The expected damage, when the viewer may see numbers. The projection
  // omits it for a seat that may not; the client never computes one.
  expected?: number | null;
  source: IntentSource;
  // The round it was declared for. An intent from an earlier round is stale.
  round?: number;
};

// The last line of defence, never the first: the server redacts an intent
// whose actor the viewer cannot perceive. This drops anything that still
// refers to a token the viewer's own projection does not contain, so a
// projection bug cannot draw an arc to an empty tile and give an ambusher
// away, and it drops intents left over from an earlier round.
export function visibleIntents(
  intents: TokenIntent[] | null | undefined,
  tokenIds: Iterable<string>,
  round?: number,
): TokenIntent[] {
  if (!intents?.length) {
    return [];
  }
  const known = new Set(tokenIds);
  const seen = new Set<string>();
  const out: TokenIntent[] = [];
  for (const intent of intents) {
    if (!known.has(intent.actorTokenId) || seen.has(intent.actorTokenId)) {
      continue;
    }
    if (intent.targetTokenId && !known.has(intent.targetTokenId)) {
      continue;
    }
    if (round !== undefined && intent.round !== undefined && intent.round !== round) {
      continue;
    }
    if (!intent.verb.trim()) {
      continue;
    }
    seen.add(intent.actorTokenId);
    out.push(intent);
  }
  return out;
}

// One way of saying a plan: the frame with a mark and the one without, and
// the placeholder the planned thing's name fills.
type IntentFrame = { slot: "attack" | "spell" | "ability" | "move"; marked: string; alone: string };

// The planned thing is a NAME ("Scimitar", "Fire Breath"), which one frame
// for every act set where a verb belongs: "Goblin will likely Scimitar
// Kara". So the kind of act picks the frame, in the words the GM's own hand
// uses for the same acts (monster-hand.ts monsterSentence). Only a move is
// said as written, being a verb already ("Retreat").
function intentFrame(intent: TokenIntent): IntentFrame {
  const likely = intent.source === "likely";
  if (intent.verbKind === "move") {
    return likely
      ? { slot: "move", marked: "{name} will likely {move}, targeting {who}", alone: "{name} will likely {move}" }
      : { slot: "move", marked: "{name} plans to {move}, targeting {who}", alone: "{name} plans to {move}" };
  }
  // Any other guess of the engine's is one of the block's own attacks
  // (src/lib/dm/intent.ts likelyIntent), a spell attack included: a
  // specter's Life Drain is an attack it makes, not a spell it casts.
  if (likely) {
    return {
      slot: "attack",
      marked: "{name} will likely attack {who} with its {attack}",
      alone: "{name} will likely attack with its {attack}",
    };
  }
  if (intent.verbKind === "spell") {
    return { slot: "spell", marked: "{name} plans to cast {spell} on {who}", alone: "{name} plans to cast {spell}" };
  }
  // What is none of its attacks and no spell or move is an ability by name:
  // a breath, a howl, a web.
  if (intent.verbKind === "other") {
    return { slot: "ability", marked: "{name} plans to use {ability} on {who}", alone: "{name} plans to use {ability}" };
  }
  // A melee or ranged attack, and an intent that names no kind, which the
  // badge draws as a melee attack too (BoardIntent.tsx).
  return {
    slot: "attack",
    marked: "{name} plans to attack {who} with its {attack}",
    alone: "{name} plans to attack with its {attack}",
  };
}

// "Hobgoblin Warlord plans to attack Ysolde with its Longsword", hedged when
// it is a guess. The frames are dictionary keys: the monster's, the mark's
// and the planned thing's names ride verbatim, as the aria reads them to the
// table.
export function intentSentence(intent: TokenIntent, actorName: string, targetName?: string | null, t: Translator = enT): string {
  const frame = intentFrame(intent);
  // The engine's own guess that a creature runs (src/lib/dm/intent.ts: its
  // nerve broke) is the one likely intent that is a move, and its verb is
  // the engine's word, not a stat block's: said in the reader's language.
  const act = intent.source === "likely" && intent.verbKind === "move" ? t("Flee") : intent.verb;
  return t(targetName ? frame.marked : frame.alone, {
    name: actorName,
    who: targetName ?? "",
    [frame.slot]: act,
  });
}

// A box in the board frame's own pixels.
export type FrameBox = { left: number; top: number; right: number; bottom: number };

export const INTENT_TOAST_MARGIN = 12;
const INTENT_TOAST_GAP = 6;

// How far down the frame the sentence stands on a narrow board. The frame's
// own chrome is fixed there (the turn's heading, pips and plate down the
// right, End turn and the camera's buttons in the corner), and on a phone
// the sentence ran under the pips: "Goblin will likely Scimitar Kar". It
// takes the highest band that touches none of it. Where no band is free,
// `yielding` gives way: the turn's heading, which the order beside the board
// says too. A frame with no room even then keeps it at the top, over the
// pips and never over the corner's buttons.
export function intentToastTop(
  toast: { left: number; right: number; height: number },
  chrome: FrameBox[],
  frameHeight: number,
  yielding: FrameBox[] = [],
): number {
  const free = (top: number, boxes: FrameBox[]) =>
    top + toast.height <= frameHeight - INTENT_TOAST_MARGIN &&
    !boxes.some((box) => box.right > toast.left && box.left < toast.right && box.bottom > top && box.top < top + toast.height);
  for (const boxes of [[...chrome, ...yielding], chrome]) {
    // A free band starts at the top or just under one of the boxes.
    const tops = [INTENT_TOAST_MARGIN, ...boxes.map((box) => box.bottom + INTENT_TOAST_GAP)].sort((a, b) => a - b);
    const top = tops.find((candidate) => candidate >= INTENT_TOAST_MARGIN && free(candidate, boxes));
    if (top !== undefined) {
      return top;
    }
  }
  return INTENT_TOAST_MARGIN;
}

export type ArcScale = { x: number; y: number; size: number; tone: string; delay: number };

export const ARC_STEPS = 30;
export const ARC_STAGGER_MS = 12;

// The diamond-scale arc from the actor to its mark: thirty scales along a
// raised curve, tapering in at the tail and out at the head, each lighting
// 12 ms after the last so the threat reads as travelling.
export function intentArc(
  from: { x: number; y: number },
  to: { x: number; y: number },
): { scales: ArcScale[]; head: string; headDelay: number } {
  const span = Math.hypot(to.x - from.x, to.y - from.y);
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2 - span * 0.3;
  const scales: ArcScale[] = [];
  for (let i = 0; i < ARC_STEPS; i += 1) {
    const t = i / (ARC_STEPS - 1);
    const inv = 1 - t;
    scales.push({
      x: inv * inv * from.x + 2 * inv * t * mx + t * t * to.x,
      y: inv * inv * from.y + 2 * inv * t * my + t * t * to.y,
      size: 2.6 + Math.sin(t * Math.PI) * 3.1,
      tone: t < 0.34 ? "#ef4444" : t < 0.7 ? "#b91c1c" : "#7f1d1d",
      delay: i * ARC_STAGGER_MS,
    });
  }
  const angle = Math.atan2(to.y - my, to.x - mx);
  const head = [
    `${to.x.toFixed(1)},${to.y.toFixed(1)}`,
    `${(to.x - Math.cos(angle - 0.5) * 15).toFixed(1)},${(to.y - Math.sin(angle - 0.5) * 15).toFixed(1)}`,
    `${(to.x - Math.cos(angle + 0.5) * 15).toFixed(1)},${(to.y - Math.sin(angle + 0.5) * 15).toFixed(1)}`,
  ].join(" ");
  return { scales, head, headDelay: ARC_STEPS * ARC_STAGGER_MS };
}

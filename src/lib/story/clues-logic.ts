import { findNamed, namesHolding } from "../language/text-logic.ts";
import { boardGraph, revelationIdOf, type Beat, type BoardNode } from "../workshop/board.ts";

// Secrets and clues: what the players need to learn, and the clues that can
// teach it, with no scene attached to any clue. The method is the one most
// GM prep advice teaches: write the revelations, write the clues, and decide
// where a clue turns up only at the table, from wherever the party is. For an
// AI storyteller that is the best kind of prep there is: a short list of true
// things it may hand over in any scene, instead of a script it must steer to.
//
// A revelation is a "Something hidden" card on the Storyboard (board.ts), so
// the board's arrows already say what depends on it: an arrow OUT of a hidden
// card to something that happens means the story goes on from what the party
// learns. Arrows INTO it are scenes that reveal it, and count as ways in, as
// a clue does. A card that uses a WorldForge secret is that secret: the clues
// on it are the card's, and it is counted once (board.ts revelationIdOf).
//
// The check is the Three Clue Rule: anything the story needs the party to
// learn should have at least three ways in, because players miss clues,
// misread them, or never open the drawer, and one missed clue must never
// stall a story.
//
// Pure by design: no "@/" imports and no I/O. scripts/test-story-clues.mjs
// drives it; the rim is src/lib/db/story-clues.ts.

export const CLUE_TEXT_MAX = 300;
export const MAX_CLUES = 200;
export const THREE_CLUE_RULE = 3;

// What a clue can be found with. Each is a row the workshop or campaign
// already holds, picked rather than typed.
export const CLUE_TARGET_KINDS = ["npc", "location", "item", "faction"] as const;
export type ClueTargetKind = (typeof CLUE_TARGET_KINDS)[number];
// `name` is the row's name when it was picked, so a clue still reads whole
// where the row does not travel (another GM's homebrew item, a deleted NPC).
export type ClueTarget = { kind: ClueTargetKind; id: string; name: string };

export type Clue = {
  id: string;
  // The hidden card it points to; "" when the author has not picked one yet.
  revelationId: string;
  text: string;
  target: ClueTarget | null;
  // Campaign state: when and how it reached the party. Always null in a
  // workshop, which is prep.
  deliveredAt: string | null;
  deliveredHow: string;
  createdAt: string;
};

export type ClueDraft = Pick<Clue, "revelationId" | "text" | "target">;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function normalizeClueTarget(raw: unknown): ClueTarget | null {
  const source = (raw ?? null) as { kind?: unknown; id?: unknown; name?: unknown } | null;
  if (!source || !(CLUE_TARGET_KINDS as readonly unknown[]).includes(source.kind)) return null;
  const id = text(source.id, 64);
  return id ? { kind: source.kind as ClueTargetKind, id, name: text(source.name, 120) } : null;
}

export type ClueCheck = { clue: ClueDraft } | { error: string };

// A clue needs words. Its revelation may be picked later, which is exactly
// the half-written state the board's orphan warning is for.
export function checkClue(raw: unknown): ClueCheck {
  const source = (raw ?? {}) as Record<string, unknown>;
  const clueText = text(source.text, CLUE_TEXT_MAX);
  if (!clueText) {
    return { error: "Write the clue in a few words, such as \"The ferryman's ledger has a page torn out\"." };
  }
  return {
    clue: {
      revelationId: text(source.revelationId, 64),
      text: clueText,
      target: normalizeClueTarget(source.target),
    },
  };
}

export type RevelationCheck = {
  cardId: string;
  // What its clues point at: the card, or the world secret it uses.
  revelationId: string;
  title: string;
  // Clues written for it.
  clues: number;
  // Clues the party has had (campaign only).
  delivered: number;
  // Cards that reveal it by an arrow into it.
  scenes: number;
  // Cards that wait on it: the titles of what the story goes on to.
  neededBy: string[];
};

const STORY_KINDS = new Set(["event", "hook", "encounter", "npc_moment"]);

function revelationOf(node: BoardNode, byId: Map<string, BoardNode>, clues: Clue[]): RevelationCheck {
  const revelationId = revelationIdOf(node);
  const own = clues.filter((clue) => clue.revelationId === revelationId);
  return {
    cardId: node.id,
    revelationId,
    title: node.title,
    clues: own.length,
    delivered: own.filter((clue) => clue.deliveredAt).length,
    scenes: node.in.length,
    neededBy: node.out
      .map((id) => byId.get(id))
      .filter((target): target is BoardNode => Boolean(target && STORY_KINDS.has(target.kind)))
      .map((target) => target.title),
  };
}

export function revelationsOf(beats: Beat[], clues: Clue[]): RevelationCheck[] {
  const board = boardGraph(beats);
  const byId = new Map(board.nodes.map((node) => [node.id, node]));
  return board.order
    .map((id) => byId.get(id) as BoardNode)
    .filter((node) => node?.kind === "secret")
    .map((node) => revelationOf(node, byId, clues));
}

export type ClueWarning = {
  // Stable across reloads, for a list key and a test.
  id: string;
  kind: "thin" | "orphan";
  aboutId: string;
  message: string;
};

// What the compile preview warns about, in plain words. Only a revelation the
// story waits on is held to three: a secret nothing depends on is colour, and
// nagging about colour teaches authors to ignore the panel.
export function clueWarnings(beats: Beat[], clues: Clue[]): ClueWarning[] {
  const warnings: ClueWarning[] = [];
  const revelations = revelationsOf(beats, clues);
  for (const revelation of revelations) {
    const ways = revelation.clues + revelation.scenes;
    if (revelation.neededBy.length && ways < THREE_CLUE_RULE) {
      const needed = revelation.neededBy.map((title) => `"${title}"`).join(" and ");
      warnings.push({
        id: `thin:${revelation.cardId}`,
        kind: "thin",
        aboutId: revelation.cardId,
        message:
          ways === 0
            ? `${needed} waits on the party learning "${revelation.title}", and nothing teaches it yet. Give it at least three clues, so one missed clue never stalls the story.`
            : `${needed} waits on the party learning "${revelation.title}", and only ${ways} ${ways === 1 ? "clue leads" : "clues lead"} to it. Give it at least three, so one missed clue never stalls the story.`,
      });
    }
  }
  const secretIds = new Set(revelations.map((revelation) => revelation.revelationId));
  for (const clue of clues) {
    if (!secretIds.has(clue.revelationId)) {
      warnings.push({
        id: `orphan:${clue.id}`,
        kind: "orphan",
        aboutId: clue.id,
        message: clue.revelationId
          ? `The clue "${clue.text}" pointed at a hidden card that is no longer on the board. Pick what it reveals, or delete it.`
          : `The clue "${clue.text}" does not point at anything hidden yet. Pick what it reveals, or the storyteller cannot use it.`,
      });
    }
  }
  return warnings;
}

// The clues a revelation still has to give, for the storyteller and the
// next-session page. A learned revelation has nothing left to give: its
// spare clues are spent, not waiting.
export function openClues(clues: Clue[], learned: ReadonlySet<string>): Clue[] {
  return clues.filter((clue) => !clue.deliveredAt && clue.revelationId && !learned.has(clue.revelationId));
}

// The clue a call named: by id, or by its whole words. A clue that only
// shares some words is offered back, never taken, so a paraphrase cannot
// mark the wrong clue given.
export function findClue(clues: Clue[], ref: string): Clue | { error: string; retry: true } {
  const byId = clues.find((clue) => clue.id === ref.trim());
  if (byId) return byId;
  const named = findNamed(clues, ref, (clue) => [clue.text]);
  if (named) return named;
  const near = namesHolding(clues, ref, (clue) => [clue.text]).slice(0, 4);
  return {
    error: near.length
      ? `No clue reads "${ref}" exactly. Did you mean ${near.map((clue) => `${clue.id} ("${clue.text}")`).join(", ")}? Name it by its id.`
      : `No clue reads "${ref}". read_card "clues" lists the ones still to give, with their ids.`,
    retry: true,
  };
}

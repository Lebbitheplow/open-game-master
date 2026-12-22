// Jumping into the chronicle from somewhere else at the table (a pinned
// memory, a line of the voice transcript): which line to land on, whether
// the table has to bring in older lines first, and where the scroller
// stops so the line sits in the middle of it. Pure, so the decisions are
// tested without a browser (scripts/test-chronicle.mjs).

// What a jump asks for: a message by id (a pin knows its message), a moment
// by seq (the transcript knows the story's line at or before it), or both.
export type JumpTarget = { messageId?: string; seq?: number };
// A line of the chronicle as the jump sees it: its id and its place.
export type JumpAnchor = { id: string; seq: number };

// The snapshot holds the newest hundred lines. Older ones come in a page
// at a time from /messages, and only as far as this: past it the table
// would draw thousands of passages to show one, so it says so instead.
export const JUMP_PAGE = 100;
export const JUMP_REACH = 1000;

// Where the target is relative to the lines the table holds. "here": drawn
// already (or, for a moment, between lines that are). "older": further back
// than the oldest line held. "missing": it should be among the held lines
// and is not, so it was taken back or removed.
export function jumpWhere(held: readonly JumpAnchor[], target: JumpTarget): "here" | "older" | "missing" {
  if (target.messageId && held.some((line) => line.id === target.messageId)) {
    return "here";
  }
  const oldest = held.length ? held[0].seq : null;
  if (target.seq !== undefined) {
    if (oldest !== null && target.seq >= oldest) {
      // A pin's message was in this stretch and is gone; a moment always
      // has a line at or before it.
      return target.messageId ? "missing" : "here";
    }
    return "older";
  }
  // An id alone can only be looked for further back.
  return target.messageId ? "older" : "missing";
}

// The line to land on among those drawn: the message itself when it is
// there, else the last line at or before the moment, else the first line
// after it (a moment before every line held lands on the story's start).
export function anchorFor(anchors: readonly JumpAnchor[], target: JumpTarget): string | null {
  if (target.messageId) {
    // A pin points at one message: no stand-in for one that is gone.
    return anchors.find((anchor) => anchor.id === target.messageId)?.id ?? null;
  }
  if (target.seq === undefined || !anchors.length) return null;
  let best: JumpAnchor | null = null;
  for (const anchor of anchors) {
    if (anchor.seq <= target.seq && (!best || anchor.seq > best.seq)) {
      best = anchor;
    }
  }
  if (best) return best.id;
  return anchors.reduce((first, anchor) => (anchor.seq < first.seq ? anchor : first)).id;
}

// Older lines joined to the held ones: one copy of each, in seq order.
export function mergeOlder<T extends { id: string; seq: number }>(held: readonly T[], older: readonly T[]): T[] {
  const ids = new Set(held.map((line) => line.id));
  return [...older.filter((line) => !ids.has(line.id)), ...held].sort((a, b) => a.seq - b.seq);
}

// The story's line for a moment of the transcript: the last thing told at
// or before it, else the first thing told after it, else none (nothing had
// been told yet).
export function storyJumpSeq(story: { before: readonly { seq: number }[]; after: readonly { seq: number }[] }): number | null {
  if (story.before.length) return story.before[story.before.length - 1].seq;
  if (story.after.length) return story.after[0].seq;
  return null;
}

// The scroller's top that puts a line in its middle. A line taller than the
// pane starts at its top with a little room, so its first words show. Kept
// inside what the pane can scroll to.
export function centeredTop(view: {
  scrollTop: number;
  scrollHeight: number;
  paneTop: number;
  paneHeight: number;
  lineTop: number;
  lineHeight: number;
}): number {
  const offset = view.scrollTop + (view.lineTop - view.paneTop);
  const wanted = view.lineHeight > view.paneHeight - 32 ? offset - 16 : offset - (view.paneHeight - view.lineHeight) / 2;
  return Math.round(Math.max(0, Math.min(wanted, view.scrollHeight - view.paneHeight)));
}

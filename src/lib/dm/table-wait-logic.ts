// Wait for the table (gameSettings.waitForTable): the pure half. After a
// narration on an open floor the DM's next turn is held until every present
// player has acted or passed, or the table has gone quiet for its timeout,
// and then one turn reads every answer that gathered. Without it the first
// post wakes the DM and the fastest player drives the story.
//
// The clock restarts with every post and pass: what one player says can
// change what the next one does, so a table still talking is never cut off.
//
// Nothing here reads the database or the clock; src/lib/dm/table-wait.ts
// gathers the facts and acts on the decision.

export const TABLE_WAIT_MIN_SECONDS = 15;
export const TABLE_WAIT_MAX_SECONDS = 900;
export const TABLE_WAIT_DEFAULT_SECONDS = 300;

// A seat is a player, or under "All active" (gameSettings.multiCharacter)
// one of the characters a player fields: each of them owes the beat its own
// action, so a post as one does not answer for the others (issue 1185).
export type TableSeat = { userId: string; name: string; characterId?: string };

// The seat an answer is held against: the character where seats are
// characters, the player otherwise.
export function seatKey(seat: { userId: string; characterId?: string | null }): string {
  return seat.characterId || seat.userId;
}

// What every seat is shown, and what the snapshot carries for a reload.
export type TableWaitView = {
  // Seats the DM still waits on, in seat order.
  waitingOn: TableSeat[];
  // Seats that acted or passed since the narration.
  answered: Array<TableSeat & { passed: boolean }>;
  // When the held turn fires if nobody else answers, as an ISO time; each
  // answer moves it. Null until the first post: an untouched table has
  // nothing for the DM to read yet.
  deadline: string | null;
};

export type TableWaitInput = {
  // Present players: a live tab or a live agent subscription. Someone who
  // answered counts as present whether or not they still are.
  present: TableSeat[];
  // In-character posts since the window opened, oldest first. Where seats
  // are characters a post answers for the character it was made as.
  posts: Array<TableSeat & { at: number }>;
  // Passes since the window opened, oldest first. A pass naming no character
  // answers for every seat of its player (a pass from before seats were
  // characters, or one made for all of them).
  passes: Array<TableSeat & { at: number }>;
  // The seats are the fielded characters, not the players.
  perCharacter?: boolean;
  // When the window opened (the narration landed), so a post made while the
  // DM was still writing does not start a clock that has mostly run out.
  openedAt: number;
  // The seats whose posts the last narration read (seatKey), and when it
  // landed: who has just been answered, and whose posts it overtook.
  heard?: ReadonlySet<string>;
  narratedAt?: number;
  seconds: number;
  now: number;
};

export type TableWaitDecision = {
  view: TableWaitView;
  // Two or more people are at the table (present, or answered this beat):
  // there is a table to gather. With one, a post is answered at once and
  // nothing is shown or waited on, however many characters they field.
  gathering: boolean;
  // The held turn should run now: there is something to answer, and either
  // nobody present is left, the time is up, or the story went past the posts
  // of those it has yet to answer (overtaken below).
  fire: boolean;
  // Epoch milliseconds, or null while nothing has been posted.
  deadline: number | null;
};

// Whether a post joins the gathering beat instead of waking the DM. Only an
// open floor gathers. A spotlight takes precedence: its named players answer
// it, the last answer releases it and fires the one coalesced turn as it
// always has, and nothing then waits a second time on the rest of the table.
// The gather opens again only after the next narration on an open floor.
// Table talk, a first action and the setting being off never hold.
export function holdsPostForTable(input: {
  floorBefore: "open" | "spotlight" | "initiative" | "hold";
  kind: "do" | "say" | "ooc";
  isFirstAction: boolean;
  waits: boolean;
}): boolean {
  return input.waits && input.floorBefore === "open" && input.kind !== "ooc" && !input.isFirstAction;
}

export function clampWaitSeconds(seconds: unknown): number {
  const value = Number(seconds);
  if (!Number.isFinite(value)) {
    return TABLE_WAIT_DEFAULT_SECONDS;
  }
  return Math.min(TABLE_WAIT_MAX_SECONDS, Math.max(TABLE_WAIT_MIN_SECONDS, Math.round(value)));
}

// Whether the posts in are ones the story went past, with nobody left to wait
// for who has not just been answered. A spotlight's answer, or a clock that
// ran out, starts a turn that reads some of the table; what the others post
// while it is written belongs to the next beat, and that beat held them for
// the very hero the story had just answered: three posts lay unread for
// minutes behind the one player who had already spoken (arc run 2026-12-28,
// #26). They are answered at once instead.
// Only somebody the last beat did not hear can call for it, so a player who
// posts again while the GM writes never runs ahead of the table, and only
// when no more are waited on than have posted.
function overtaken(input: TableWaitInput, waitingOn: readonly TableSeat[], posted: ReadonlyMap<string, TableSeat>, keyOf: (seat: TableSeat) => string): boolean {
  const { heard, narratedAt } = input;
  if (!heard?.size || narratedAt === undefined || !waitingOn.length || waitingOn.length > posted.size) {
    return false;
  }
  return waitingOn.every((seat) => heard.has(keyOf(seat))) && input.posts.some((post) => post.at < narratedAt && !heard.has(keyOf(post)));
}

export function decideTableWait(input: TableWaitInput): TableWaitDecision {
  // Keyed by seat. Where seats are players, a post's character is only its
  // name: any of the player's characters answers for the player.
  const keyOf = (answer: TableSeat) => (input.perCharacter ? seatKey(answer) : answer.userId);
  const asSeat = (answer: TableSeat): TableSeat =>
    input.perCharacter && answer.characterId
      ? { userId: answer.userId, name: answer.name, characterId: answer.characterId }
      : { userId: answer.userId, name: answer.name };
  const acted = new Map<string, TableSeat>();
  for (const post of input.posts) {
    if (!acted.has(keyOf(post))) {
      acted.set(keyOf(post), asSeat(post));
    }
  }
  // A pass after a post does not take the post back.
  const passed = new Map<string, TableSeat>();
  for (const pass of input.passes) {
    if (!acted.has(keyOf(pass)) && !passed.has(keyOf(pass))) {
      passed.set(keyOf(pass), asSeat(pass));
    }
  }
  // An answer naming no character stands for each of its player's seats.
  const answers = (map: Map<string, TableSeat>, seat: TableSeat) => map.has(keyOf(seat)) || map.has(seat.userId);
  const seen = new Set<string>();
  const waitingOn: TableSeat[] = [];
  for (const seat of input.present) {
    if (seen.has(keyOf(seat))) {
      continue;
    }
    seen.add(keyOf(seat));
    if (!answers(acted, seat) && !answers(passed, seat)) {
      waitingOn.push(seat);
    }
  }
  const answered = [
    ...[...acted.values()].map((seat) => ({ ...seat, passed: false })),
    ...[...passed.values()].map((seat) => ({ ...seat, passed: true })),
  ];
  // The clock runs from the latest answer, a pass included, and only once
  // there is a post for the DM to read.
  const latest = input.posts.length ? Math.max(...[...input.posts, ...input.passes].map((answer) => answer.at)) : null;
  const deadline = latest === null ? null : Math.max(latest, input.openedAt) + clampWaitSeconds(input.seconds) * 1000;
  // Whoever answered is at the table this beat, tab open or not. People,
  // not characters: one person fielding a whole party is answered at once,
  // as a post of theirs speaks for the party.
  const people = new Set([...input.present, ...acted.values(), ...passed.values()].map((seat) => seat.userId));
  const gathering = people.size >= 2;
  const fire = deadline !== null && (!gathering || waitingOn.length === 0 || input.now >= deadline || overtaken(input, waitingOn, acted, keyOf));
  return {
    view: { waitingOn, answered, deadline: deadline === null ? null : new Date(deadline).toISOString() },
    gathering,
    fire,
    deadline,
  };
}

// The banner's countdown: seconds under a minute, then minutes.
export function formatLeft(seconds: number): string {
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
}

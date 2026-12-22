import { inBounds, tileIndex, type XY } from "@/lib/battlemap/types";
import { BRUSHES, type Brush } from "@/lib/battlemap/paint";
import { DOOR_STATES, isStampId, parseDoorKey, type DoorState, type DoorStates } from "@/lib/battlemap/scene";

// The moving parts of a map: squares that change while the game is played. A
// floor that opens, a drawbridge on its lever, water that climbs a room, a
// chest that is no chest. One record says what changes, what sets it off and
// what happens afterwards; it is saved with the map, and the server runs it
// (src/lib/dm/moving-parts.ts) from the doors every walk and every round
// already pass, so nobody at the table has to remember it.
//
// Pure (no database), so the suites and the editor drive it directly. What a
// part does to the squares is planned in moving-parts-plan.ts.

export const PART_LIMITS = {
  parts: 24,
  name: 40,
  tiles: 100,
  pads: 40,
  // Rounds a part may wait, last, or repeat by.
  rounds: 20,
  dc: 30,
  // How far a platform may travel.
  travel: 20,
} as const;

// What the part does when it goes off.
//   ground  its squares turn to another kind of ground: all at once, or
//           (`each`) only the square stepped on (thin ice, a rotten floor)
//   grow    the same, and each time after it spreads one square further
//           (rising water, creeping lava)
//   close   the same, from the edge of its squares inward, one ring each time
//           (walls closing in, a floor that crumbles away)
//   move    its squares travel, with whoever stands on them
//   turn    a square block of the map makes a quarter turn, everyone with it
//   prop    the object on it becomes another object
//   creature the object on it was a creature all along
//   trap    a trap goes off, by its own numbers
//   map     the party goes to another map of the library
export type PartEffect =
  | { kind: "ground"; to: Brush; each: boolean }
  | { kind: "grow"; to: Brush }
  | { kind: "close"; to: Brush }
  | { kind: "move"; dx: number; dy: number; leaves: Brush }
  | { kind: "turn" }
  | { kind: "prop"; name: string; stamp: string }
  | { kind: "creature"; monster: string }
  | { kind: "trap"; trap: string }
  // By id, and by name where the id is another library's (a map that came
  // with a copied or downloaded workshop).
  | { kind: "map"; mapId: string; name: string };
export type PartEffectKind = PartEffect["kind"];
export const EFFECT_KINDS = ["ground", "grow", "close", "move", "turn", "prop", "creature", "trap", "map"] as const satisfies readonly PartEffectKind[];

export const PART_WHO = ["any", "party", "enemy", "large"] as const;
export type PartWho = (typeof PART_WHO)[number];

// What sets it off. Every part can also be worked by the GM at any time.
//   step   someone steps on one of its pads, or (`all`) every pad is covered
//          at once
//   leave  someone steps off a pad
//   use    someone beside a pad works it (a lever, a wheel), with a check
//          when it has one; `fails` sets it off on a failed check instead
//          (a lock picked badly)
//   round  a round of the fight begins, once or every so many rounds
//   found  someone finds it
//   broken the object it is named for is smashed
//   hand   only the GM
export type PartTrigger =
  | { kind: "step"; who: PartWho; all: boolean }
  | { kind: "leave"; who: PartWho }
  | { kind: "use"; check: PartCheck | null }
  | { kind: "round"; round: number; every: number }
  | { kind: "found" }
  | { kind: "broken" }
  | { kind: "hand" };
export type PartTriggerKind = PartTrigger["kind"];
export const TRIGGER_KINDS = ["step", "leave", "use", "round", "found", "broken", "hand"] as const satisfies readonly PartTriggerKind[];

export const PART_SKILLS = ["athletics", "sleight_of_hand", "investigation", "arcana", "perception"] as const;
export type PartSkill = (typeof PART_SKILLS)[number];
export type PartCheck = { skill: PartSkill; dc: number; fails: boolean };

// What happens after it went off.
//   once     it stays as it is
//   again    it can go off again, and goes further each time
//   toggles  the next time puts it back
//   returns  it goes back by itself after `rounds` rounds
//   held     it lasts while its pads are stood on
export const PART_AFTER = ["once", "again", "toggles", "returns", "held"] as const;
export type PartAfter = (typeof PART_AFTER)[number];

// How the change looks on the board.
export const PART_STYLES = ["flip", "crumble", "slide", "flood", "fade", "rise"] as const;
export type PartStyle = (typeof PART_STYLES)[number];

// What the part has done on a live board. A map in the library carries none.
export type PartState = {
  // Away from how it was drawn.
  on: boolean;
  // How often it has gone off, and the order it last did among the board's
  // parts (the board plays the newest one's look).
  fired: number;
  turn: number;
  // Rounds it is waiting for: to go off, to go back. A scene has no rounds;
  // there every walk counts as one (tickWalk).
  due: number | null;
  back: number | null;
  // The same wait for single squares of a part that goes one at a time:
  // square, round.
  waiting: Array<[number, number]>;
  lastRound: number | null;
  // Squares it changed: index, what lay there, what it put there; and the
  // states of the doors it opened or carried, so going back locks them again.
  squares: Array<[number, string, string]>;
  doors: DoorStates;
  // The object it changed, as it was (null: there was none, so going back
  // takes the new one away).
  prop: { id: string; name: string; stamp: string; made: boolean } | null;
  // Its pads were covered the last time anyone moved.
  covered: boolean;
  found: boolean;
  // The GM has switched it off (a jammed lever, a trap disarmed).
  off: boolean;
};

export type MovingPart = {
  id: string;
  name: string;
  // The squares that change.
  tiles: XY[];
  // The squares that set it off; none means the squares themselves.
  pads: XY[];
  does: PartEffect;
  on: PartTrigger;
  // Rounds between being set off and going off.
  delay: number;
  after: PartAfter;
  rounds: number;
  // The players see it from the start (a lever on the wall). Otherwise they
  // see nothing until it is found or goes off.
  shown: boolean;
  // The DC to find it, by passive Perception on the way in or by a search.
  spot: number | null;
  // The Dexterity save to leap clear of ground that opens; none means the
  // ground gives no warning.
  leap: number | null;
  style: PartStyle;
  state: PartState;
};

export const FRESH_STATE: PartState = {
  on: false,
  fired: 0,
  turn: 0,
  due: null,
  back: null,
  waiting: [],
  lastRound: null,
  squares: [],
  doors: {},
  prop: null,
  covered: false,
  found: false,
  off: false,
};

type Raw = Record<string, unknown>;

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  (list as readonly unknown[]).includes(value) ? (value as T) : fallback;

function whole(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" || (typeof value === "string" && value.trim()) ? Math.round(Number(value)) : NaN;
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

const wholeOrNull = (value: unknown, min: number, max: number): number | null =>
  value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : whole(value, min, max, min);

const words = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

// Off the map's edge: the border stays rock (paint.ts), so a part never
// changes it. A pad may lie there, where a lever is set in the outer wall.
const inside = (width: number, height: number, at: XY) => at.x > 0 && at.y > 0 && at.x < width - 1 && at.y < height - 1;

function squaresOf(raw: unknown, width: number, height: number, max: number, edge: boolean): XY[] {
  const seen = new Map<number, XY>();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const source = (entry ?? {}) as Raw;
    const at = { x: Math.round(Number(source.x)), y: Math.round(Number(source.y)) };
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y) || !inBounds(width, height, at.x, at.y) || (!edge && !inside(width, height, at))) {
      continue;
    }
    seen.set(tileIndex(width, at.x, at.y), at);
  }
  return [...seen.entries()].sort((a, b) => a[0] - b[0]).slice(0, max).map(([, at]) => at);
}

function effectOf(raw: unknown): PartEffect | null {
  const source = (raw ?? {}) as Raw;
  switch (oneOf(EFFECT_KINDS, source.kind, "ground")) {
    case "ground":
      return { kind: "ground", to: oneOf(BRUSHES, source.to, "pit"), each: source.each === true };
    case "grow":
    case "close":
      return { kind: source.kind === "grow" ? "grow" : "close", to: oneOf(BRUSHES, source.to, "water") };
    case "move": {
      const dx = whole(source.dx, -PART_LIMITS.travel, PART_LIMITS.travel, 0);
      const dy = whole(source.dy, -PART_LIMITS.travel, PART_LIMITS.travel, 0);
      return dx || dy ? { kind: "move", dx, dy, leaves: oneOf(BRUSHES, source.leaves, "chasm") } : null;
    }
    case "turn":
      return { kind: "turn" };
    case "prop": {
      const stamp = isStampId(source.stamp) ? source.stamp : "";
      const name = words(source.name, PART_LIMITS.name);
      return stamp || name ? { kind: "prop", name: name || stamp.replace(/-/g, " "), stamp } : null;
    }
    case "creature": {
      const monster = words(source.monster, 80);
      return monster ? { kind: "creature", monster } : null;
    }
    case "trap": {
      const trap = words(source.trap, 80);
      return trap ? { kind: "trap", trap } : null;
    }
    case "map": {
      const mapId = words(source.mapId, 80);
      const name = words(source.name, 120);
      return mapId || name ? { kind: "map", mapId, name } : null;
    }
  }
}

function checkOf(raw: unknown): PartCheck | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const source = raw as Raw;
  return { skill: oneOf(PART_SKILLS, source.skill, "athletics"), dc: whole(source.dc, 1, PART_LIMITS.dc, 15), fails: source.fails === true };
}

function triggerOf(raw: unknown): PartTrigger {
  const source = (raw ?? {}) as Raw;
  switch (oneOf(TRIGGER_KINDS, source.kind, "hand")) {
    case "step":
      return { kind: "step", who: oneOf(PART_WHO, source.who, "any"), all: source.all === true };
    case "leave":
      return { kind: "leave", who: oneOf(PART_WHO, source.who, "any") };
    case "use":
      return { kind: "use", check: checkOf(source.check) };
    case "round":
      return { kind: "round", round: whole(source.round, 1, 99, 2), every: whole(source.every, 0, PART_LIMITS.rounds, 0) };
    case "found":
      return { kind: "found" };
    case "broken":
      return { kind: "broken" };
    case "hand":
      return { kind: "hand" };
  }
}

function stateOf(raw: unknown, area: number): PartState {
  const source = (raw ?? {}) as Raw;
  const squares = (Array.isArray(source.squares) ? source.squares : []).flatMap((entry): PartState["squares"] => {
    const [index, was, now] = Array.isArray(entry) ? entry : [];
    return Number.isInteger(index) && (index as number) >= 0 && (index as number) < area && typeof was === "string" && was.length === 1 && typeof now === "string" && now.length === 1
      ? [[index as number, was, now]]
      : [];
  });
  const prop = source.prop && typeof source.prop === "object" ? (source.prop as Raw) : null;
  return {
    on: source.on === true,
    fired: whole(source.fired, 0, 9999, 0),
    turn: whole(source.turn, 0, 1_000_000, 0),
    due: wholeOrNull(source.due, -9999, 9999),
    back: wholeOrNull(source.back, -9999, 9999),
    waiting: (Array.isArray(source.waiting) ? source.waiting : []).flatMap((entry): PartState["waiting"] => {
      const [index, round] = Array.isArray(entry) ? entry : [];
      return Number.isInteger(index) && index >= 0 && index < area && Number.isInteger(round) ? [[index, round]] : [];
    }),
    lastRound: wholeOrNull(source.lastRound, 0, 9999),
    squares,
    doors: Object.fromEntries(
      Object.entries((source.doors && typeof source.doors === "object" ? source.doors : {}) as Raw).filter(([key, state]) => parseDoorKey(key) && DOOR_STATES.includes(state as DoorState)),
    ) as DoorStates,
    prop: prop ? { id: words(prop.id, 80), name: words(prop.name, PART_LIMITS.name), stamp: isStampId(prop.stamp) ? prop.stamp : "", made: prop.made === true } : null,
    covered: source.covered === true,
    found: source.found === true,
    off: source.off === true,
  };
}

// The look a change has when nobody chose one, by what it does.
export function styleFor(does: PartEffect): PartStyle {
  switch (does.kind) {
    case "move":
    case "turn":
      return "slide";
    case "prop":
    case "creature":
    case "trap":
    case "map":
      return "fade";
    default:
      return groundStyle(does.to);
  }
}

export function groundStyle(to: Brush): PartStyle {
  switch (to) {
    case "pit":
      return "flip";
    case "chasm":
    case "difficult":
      return "crumble";
    case "water":
    case "mirrorpool":
      return "flood";
    case "wall":
    case "lowwall":
    case "mirrorwall":
      return "rise";
    default:
      return "fade";
  }
}

// The after-lives that make sense for what a part does: a trap has nothing
// to put back, a creature revealed stays revealed.
export function afterChoices(does: PartEffect, on: PartTriggerKind): PartAfter[] {
  if (does.kind === "creature" || does.kind === "map" || goesBySquare(does)) {
    return ["once"];
  }
  if (does.kind === "trap") {
    return ["once", "again"];
  }
  const repeats: PartAfter[] = does.kind === "grow" || does.kind === "close" || does.kind === "turn" ? ["again"] : [];
  const held: PartAfter[] = on === "step" ? ["held"] : [];
  return ["once", ...repeats, "toggles", "returns", ...held];
}

export const goesBySquare = (does: PartEffect): boolean => does.kind === "ground" && does.each;

// A list cleaned, never refused, as every other layer of a map is
// (scene.ts). `live` keeps what each part has done on this board; without it
// (a map in the library, a bundle) every part comes back as it was drawn.
export function normalizeMovingParts(raw: unknown, width: number, height: number, options: { live?: boolean } = {}): MovingPart[] {
  const out: MovingPart[] = [];
  const ids = new Set<string>();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const source = (entry ?? {}) as Raw;
    const does = effectOf(source.does);
    const tiles = squaresOf(source.tiles, width, height, PART_LIMITS.tiles, false);
    if (!does || !tiles.length) {
      continue;
    }
    const on = triggerOf(source.on);
    // Going one square at a time only means something under someone's feet.
    if (does.kind === "ground" && on.kind !== "step" && on.kind !== "leave") {
      does.each = false;
    }
    const wanted = words(source.id, 40);
    const id = wanted && !ids.has(wanted) ? wanted : `part-${out.length + 1}-${ids.size + 1}`;
    ids.add(id);
    out.push({
      id,
      name: words(source.name, PART_LIMITS.name) || "Moving part",
      tiles,
      pads: squaresOf(source.pads, width, height, PART_LIMITS.pads, true),
      does,
      on,
      delay: whole(source.delay, 0, PART_LIMITS.rounds, 0),
      after: oneOf(afterChoices(does, on.kind), source.after, "once"),
      rounds: whole(source.rounds, 1, PART_LIMITS.rounds, 1),
      shown: source.shown === true,
      spot: wholeOrNull(source.spot, 1, PART_LIMITS.dc),
      leap: wholeOrNull(source.leap, 1, PART_LIMITS.dc),
      style: oneOf(PART_STYLES, source.style, styleFor(does)),
      state: options.live ? stateOf(source.state, width * height) : { ...FRESH_STATE },
    });
    if (out.length >= PART_LIMITS.parts) {
      break;
    }
  }
  return out;
}

// The parts of a board as they were drawn, and the ground under them put
// back: a board saved to the library is the map, not the moment.
export function asDrawn(parts: readonly MovingPart[], drawn: string): { parts: MovingPart[]; terrain: string } {
  const tiles = drawn.split("");
  // Newest first, so squares two parts changed come back in order.
  for (const part of [...parts].sort((a, b) => b.state.turn - a.state.turn)) {
    for (const [index, was, now] of part.state.squares) {
      if (tiles[index] === now) {
        tiles[index] = was;
      }
    }
  }
  return { parts: parts.map((part) => ({ ...part, state: { ...FRESH_STATE } })), terrain: tiles.join("") };
}

// ---- reading a part ----

export const padsOf = (part: MovingPart): XY[] => (part.pads.length ? part.pads : part.tiles);

// Whether being set off now would do anything: not switched off, not already
// on its way, and not spent.
export function canGoOff(part: MovingPart): boolean {
  if (part.state.off || part.state.due !== null) {
    return false;
  }
  if (goesBySquare(part.does)) {
    return true;
  }
  if (part.after === "again" || part.after === "toggles") {
    return true;
  }
  return !part.state.on && (part.after !== "once" || part.state.fired === 0);
}

// Whether the players know of it: in plain sight, found, or seen going off
// (what a floor did once is no secret).
export const partKnown = (part: MovingPart): boolean => part.shown || part.state.found || part.state.fired > 0;

// Whether someone at the table can work it by hand.
export const partUsable = (part: MovingPart): boolean => part.on.kind === "use" && partKnown(part) && canGoOff(part);

// The board has something only the fight's rounds move along.
export function partsWait(parts: readonly MovingPart[]): boolean {
  return parts.some((part) => !part.state.off && (part.state.due !== null || part.state.back !== null || part.state.waiting.length > 0 || part.on.kind === "round"));
}

// A walk on a scene, which has no rounds: every wait is one shorter. The
// waits are kept as rounds from the board's own, so a fight reads them too.
export function tickWalk(parts: readonly MovingPart[]): MovingPart[] {
  const sooner = (at: number | null) => (at === null ? null : at - 1);
  return parts.map((part) => ({
    ...part,
    state: { ...part.state, due: sooner(part.state.due), back: sooner(part.state.back), waiting: part.state.waiting.map(([index, at]) => [index, at - 1] as [number, number]) },
  }));
}

// What a tick brings: the parts whose wait is over, in the order they were
// drawn. `fight`: a round of a fight began, which some parts go by.
export type PartDue = { id: string; what: "go" | "back"; only?: number[] };
export function partsDue(parts: readonly MovingPart[], round: number, fight: boolean): PartDue[] {
  const reached = (at: number | null) => at !== null && at <= round;
  return parts.flatMap((part): PartDue[] => {
    if (part.state.off) {
      return [];
    }
    const only = part.state.waiting.filter(([, at]) => reached(at)).map(([index]) => index);
    if (only.length) {
      return [{ id: part.id, what: "go", only }];
    }
    if (reached(part.state.back)) {
      return [{ id: part.id, what: "back" }];
    }
    if (reached(part.state.due)) {
      return [{ id: part.id, what: "go" }];
    }
    if (part.on.kind !== "round" || !fight || round < part.on.round || !canGoOff(part)) {
      return [];
    }
    const { every } = part.on;
    const last = part.state.lastRound;
    const comes = last === null ? true : every > 0 && round - last >= every;
    return comes ? [{ id: part.id, what: "go" }] : [];
  });
}

export function whoCounts(who: PartWho, mover: { kind: string; large: boolean }): boolean {
  switch (who) {
    case "party":
      return mover.kind === "pc";
    case "enemy":
      return mover.kind === "enemy";
    case "large":
      return mover.large;
    case "any":
      return true;
  }
}

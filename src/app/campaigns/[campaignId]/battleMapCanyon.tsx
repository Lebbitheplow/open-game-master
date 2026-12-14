import type { ReactNode } from "react";
import { apparentWalls } from "@/lib/battlemap/unseen";
import { TERRAIN } from "@/lib/battlemap/types";
import { hashNoise, TILE } from "@/app/campaigns/[campaignId]/battleMapCells";

// The mirror canyon's squares on the play board
// (docs/mirror-canyon-audit-2026-12-13.md), split out of battleMapCells.tsx,
// which hands each of these squares here and draws everything else itself.
//
// The five kinds a canyon is drawn with arrive in the viewer's own terrain
// (src/lib/battlemap/unseen.ts shownTerrain): `_` the drop, `=` an unseen
// platform, `*` an unseen wall, `%` a mirror wall, `:` a mirror pool. A
// player's terrain carries `=` and `*` only where the party has found them
// (an unfound platform is `_` there, exactly like the drop), and the GM's
// carries them all. So everything drawn below is drawn from what the viewer
// already holds, and nothing here can show a player a square they have not
// found.
//
// The look is meant to read at a glance (the first version did not: a flat
// blue drop read as a lake, the platforms as buttons): the drop is a gorge
// seen from above, its far cliff face falling away into the dark; a platform
// is a stone slab floating over it, its shadow far below; an unseen wall is a
// thin pane of force; a mirror is polished glass in a frame. The map key
// (BoardMapKey.tsx) draws its swatches with these same pieces.

const CANYON_CHARS: ReadonlySet<string> = new Set([
  TERRAIN.chasm,
  TERRAIN.platform,
  TERRAIN.unseenwall,
  TERRAIN.mirrorwall,
  TERRAIN.mirrorpool,
]);

export function isCanyonChar(ch: string): boolean {
  return CANYON_CHARS.has(ch);
}

// Which sides of a drop square border ground a creature stands on, so the
// cliff is drawn there and nowhere else. The two upper corners matter too: a
// north face runs on round an inside corner of the rim.
type Rim = { n: boolean; s: boolean; e: boolean; w: boolean; nw: boolean; ne: boolean };

const NO_RIM: Rim = { n: false, s: false, e: false, w: false, nw: false, ne: false };

// The paint servers each drawing refers to. A board and each swatch of the
// map key define their own set under their own prefix, so a swatch never
// leans on the board's defs (which may sit in a hidden board).
function idsFor(prefix: string) {
  const url = (name: string) => `url(#${prefix}-${name})`;
  return {
    gorge: url("gorge"),
    faceN: url("face-n"),
    faceW: url("face-w"),
    faceE: url("face-e"),
    shadeS: url("shade-s"),
    slabLight: url("slab-light"),
    blur: url("blur"),
    mirror: url("mirror"),
    poolGlass: url("pool-glass"),
    poolSheen: url("pool-sheen"),
  };
}
type Ids = ReturnType<typeof idsFor>;

// What a square's marks need to know beyond its character.
export type Look = {
  painted: boolean;
  // The GM's own view: an unseen square is drawn faded with a dashed edge and
  // a "hidden from players" badge, since the players cannot see it.
  gm: boolean;
  // An unseen wall over the drop rather than over floor.
  overDrop: boolean;
  rim: Rim;
  // Found since the board last drew: shimmers in (board.css).
  revealed: boolean;
  // The character this many squares away, a space off the board.
  near: (dx: number, dy: number) => string;
  ids: Ids;
  // The board's floor tone, which a slab's stone leans toward, and its wall
  // tone, which a mirror is set in.
  floor: string;
  wall: string;
};

// A pool's box on the board, so its sky reflection runs across the whole
// pool instead of repeating in every square.
type Box = { x0: number; y0: number; x1: number; y1: number };

// Dim boulders on the floor far below, laid once into the gorge's pattern.
const FAR_ROCKS = Array.from({ length: 14 }, (_, k) => ({
  cx: 10 + hashNoise(k, 1, 201) * 76,
  cy: 10 + hashNoise(k, 2, 202) * 76,
  rx: 4 + hashNoise(k, 3, 203) * 8,
  ry: 2.5 + hashNoise(k, 4, 204) * 4,
  fill: k % 2 ? "#151d2a" : "#1e2838",
}));

// The gradients, the far floor's pattern and the blur the canyon fills with.
export function CanyonDefs({ prefix = "odm-canyon", pool = null }: { prefix?: string; pool?: Box | null }) {
  const id = (name: string) => `${prefix}-${name}`;
  return (
    <defs>
      <filter id={id("blur")} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation={2.4} />
      </filter>
      <filter id={id("far")} x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation={1.8} />
      </filter>
      {/* The ground far below: near black, a cold haze, dim blurred rocks. */}
      <pattern id={id("gorge")} patternUnits="userSpaceOnUse" width={96} height={96}>
        <rect width={96} height={96} fill="#070a11" />
        <g filter={`url(#${id("far")})`} opacity={0.85}>
          {FAR_ROCKS.map((rock, k) => (
            <ellipse key={k} cx={rock.cx} cy={rock.cy} rx={rock.rx} ry={rock.ry} fill={rock.fill} />
          ))}
        </g>
        <rect width={96} height={96} fill="#1f3356" opacity={0.16} />
      </pattern>
      {/* The far (north) face, lit rock at the lip falling to the dark. */}
      <linearGradient id={id("face-n")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#8f816b" />
        <stop offset="22%" stopColor="#62574a" />
        <stop offset="60%" stopColor="#2b261f" stopOpacity={0.85} />
        <stop offset="100%" stopColor="#07090f" stopOpacity={0} />
      </linearGradient>
      {/* The side faces, narrower: we look down on them at a slant. */}
      <linearGradient id={id("face-w")} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#5d5446" />
        <stop offset="55%" stopColor="#2a251f" stopOpacity={0.7} />
        <stop offset="100%" stopColor="#07090f" stopOpacity={0} />
      </linearGradient>
      <linearGradient id={id("face-e")} x1="1" y1="0" x2="0" y2="0">
        <stop offset="0%" stopColor="#7a6d59" />
        <stop offset="55%" stopColor="#332d25" stopOpacity={0.7} />
        <stop offset="100%" stopColor="#07090f" stopOpacity={0} />
      </linearGradient>
      {/* The near (south) rim's shadow thrown into the drop. */}
      <linearGradient id={id("shade-s")} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0%" stopColor="#000" stopOpacity={0.8} />
        <stop offset="100%" stopColor="#000" stopOpacity={0} />
      </linearGradient>
      <linearGradient id={id("slab-light")} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#fff" stopOpacity={0.24} />
        <stop offset="45%" stopColor="#fff" stopOpacity={0} />
        <stop offset="100%" stopColor="#000" stopOpacity={0.22} />
      </linearGradient>
      <linearGradient id={id("mirror")} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#f2f7fc" />
        <stop offset="30%" stopColor="#b3c6da" />
        <stop offset="55%" stopColor="#6e86a2" />
        <stop offset="80%" stopColor="#c5d4e4" />
        <stop offset="100%" stopColor="#eef4fa" />
      </linearGradient>
      <linearGradient id={id("pool-glass")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#15263d" />
        <stop offset="100%" stopColor="#050a12" />
      </linearGradient>
      {/* The sky caught in still water: one bright band across the pool. */}
      <linearGradient
        id={id("pool-sheen")}
        gradientUnits={pool ? "userSpaceOnUse" : "objectBoundingBox"}
        x1={pool ? pool.x0 : 0}
        y1={pool ? pool.y0 : 0}
        x2={pool ? pool.x1 : 1}
        y2={pool ? pool.y1 : 1}
      >
        <stop offset="0%" stopColor="#dbe7f3" stopOpacity={0.05} />
        <stop offset="26%" stopColor="#dbe7f3" stopOpacity={0.12} />
        <stop offset="36%" stopColor="#eef5fc" stopOpacity={0.7} />
        <stop offset="44%" stopColor="#ffffff" stopOpacity={0.2} />
        <stop offset="54%" stopColor="#cddcec" stopOpacity={0.42} />
        <stop offset="66%" stopColor="#cddcec" stopOpacity={0} />
      </linearGradient>
    </defs>
  );
}

// Thin uneven lines across a cliff face: the rock's layers.
function Strata({ px, py, x, y, along, depth }: { px: number; py: number; x: number; y: number; along: "x" | "y"; depth: number }) {
  const lines: ReactNode[] = [];
  const steps = along === "x" ? [3.2, 6.4, 9.4, 12.2] : [2.4, 5];
  steps.forEach((at, k) => {
    if (at > depth - 1) {
      return;
    }
    const wobble = (hashNoise(x, y, 300 + k) - 0.5) * 1.6;
    const fade = 0.5 * (1 - at / depth);
    const d =
      along === "x"
        ? `M ${px} ${py + at} Q ${px + TILE / 2} ${py + at + wobble} ${px + TILE} ${py + at}`
        : `M ${px + at} ${py} Q ${px + at + wobble} ${py + TILE / 2} ${px + at} ${py + TILE}`;
    const lit =
      along === "x"
        ? `M ${px} ${py + at + 0.9} Q ${px + TILE / 2} ${py + at + 0.9 + wobble} ${px + TILE} ${py + at + 0.9}`
        : `M ${px + at + 0.9} ${py} Q ${px + at + 0.9 + wobble} ${py + TILE / 2} ${px + at + 0.9} ${py + TILE}`;
    lines.push(
      <g key={k}>
        <path d={d} stroke="#000" strokeOpacity={fade + 0.1} strokeWidth={0.8} fill="none" />
        <path d={lit} stroke="#e2d3b4" strokeOpacity={fade * 0.35} strokeWidth={0.5} fill="none" />
      </g>,
    );
  });
  return <>{lines}</>;
}

const FACE_N = 15;
const FACE_SIDE = 8;
const SHADE_S = 10;

// The drop seen from above: the dim floor far below, the cliff faces falling
// away under each rim (widest on the north, the far wall we look down at),
// the near rim's shadow, and a lit rocky lip along every edge. `bare` leaves
// the floor out, over a picture that already shows what is down there.
export function Gorge({ x, y, px, py, rim, ids, bare = false }: { x: number; y: number; px: number; py: number; rim: Rim; ids: Ids; bare?: boolean }) {
  return (
    <>
      {bare ? (
        <rect x={px} y={py} width={TILE} height={TILE} fill="#05070d" opacity={0.6} />
      ) : (
        <rect x={px} y={py} width={TILE} height={TILE} fill={ids.gorge} />
      )}
      {rim.s ? <rect x={px} y={py + TILE - SHADE_S} width={TILE} height={SHADE_S} fill={ids.shadeS} /> : null}
      {rim.w ? (
        <>
          <rect x={px} y={py} width={FACE_SIDE} height={TILE} fill={ids.faceW} />
          <Strata px={px} py={py} x={x} y={y} along="y" depth={FACE_SIDE} />
        </>
      ) : null}
      {rim.e ? (
        <>
          <rect x={px + TILE - FACE_SIDE} y={py} width={FACE_SIDE} height={TILE} fill={ids.faceE} />
          <g transform={`translate(${2 * px + TILE} 0) scale(-1 1)`}>
            <Strata px={px} py={py} x={x} y={y} along="y" depth={FACE_SIDE} />
          </g>
        </>
      ) : null}
      {rim.n ? (
        <>
          <rect x={px} y={py} width={TILE} height={FACE_N} fill={ids.faceN} />
          <Strata px={px} py={py} x={x} y={y} along="x" depth={FACE_N} />
        </>
      ) : null}
      {/* An inside corner of the rim: the north face runs on round it. */}
      {!rim.n && !rim.w && rim.nw ? <rect x={px} y={py} width={FACE_SIDE} height={FACE_N} fill={ids.faceN} /> : null}
      {!rim.n && !rim.e && rim.ne ? <rect x={px + TILE - FACE_SIDE} y={py} width={FACE_SIDE} height={FACE_N} fill={ids.faceN} /> : null}
      {rim.n ? (
        <>
          <line x1={px} y1={py + 0.7} x2={px + TILE} y2={py + 0.7} stroke="#ecdfc4" strokeOpacity={0.8} strokeWidth={1.4} />
          <line x1={px} y1={py + 1.9} x2={px + TILE} y2={py + 1.9} stroke="#000" strokeOpacity={0.35} strokeWidth={0.8} />
        </>
      ) : null}
      {rim.w ? <line x1={px + 0.7} y1={py} x2={px + 0.7} y2={py + TILE} stroke="#ddd0b5" strokeOpacity={0.65} strokeWidth={1.3} /> : null}
      {rim.e ? <line x1={px + TILE - 0.7} y1={py} x2={px + TILE - 0.7} y2={py + TILE} stroke="#cbbd9f" strokeOpacity={0.55} strokeWidth={1.3} /> : null}
      {rim.s ? <line x1={px} y1={py + TILE - 0.7} x2={px + TILE} y2={py + TILE - 0.7} stroke="#cdbfa3" strokeOpacity={0.6} strokeWidth={1.3} /> : null}
    </>
  );
}

// The GM's "hidden from players" badge: an eye with a line through it.
function HiddenBadge({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g pointerEvents="none">
      <circle cx={cx} cy={cy} r={4.8} fill="#0b1220" fillOpacity={0.92} stroke="#7dd3fc" strokeWidth={0.8} />
      <path
        d={`M ${cx - 3} ${cy} Q ${cx} ${cy - 2.6} ${cx + 3} ${cy} Q ${cx} ${cy + 2.6} ${cx - 3} ${cy} Z`}
        fill="none"
        stroke="#e0f2fe"
        strokeWidth={0.7}
      />
      <circle cx={cx} cy={cy} r={0.9} fill="#e0f2fe" />
      <line x1={cx - 2.9} y1={cy + 2.9} x2={cx + 2.9} y2={cy - 2.9} stroke="#e0f2fe" strokeWidth={0.9} strokeLinecap="round" />
    </g>
  );
}

// The dashed edge round a square the players cannot see.
function HiddenEdge({ px, py }: { px: number; py: number }) {
  return (
    <rect
      x={px + 1.5}
      y={py + 1.5}
      width={TILE - 3}
      height={TILE - 3}
      rx={3}
      fill="none"
      stroke="#7dd3fc"
      strokeOpacity={0.95}
      strokeWidth={1.1}
      strokeDasharray="3 2"
    />
  );
}

// A platform: a slab of stone floating over the drop. Its soft shadow lies
// well below it on the far floor (which is what says "floating"), its lower
// edge shows the slab's thickness, and a faint cyan glow along its edges says
// it is footing nobody could see.
export function Slab({ x, y, px, py, ids, floor }: { x: number; y: number; px: number; py: number; ids: Ids; floor: string }) {
  const crackA = hashNoise(x, y, 410);
  const crackB = hashNoise(x, y, 411);
  return (
    <>
      <rect x={px + 9} y={py + 13} width={20} height={17} rx={6} fill="#000" opacity={0.75} filter={ids.blur} />
      <rect x={px + 4} y={py + 6} width={24} height={22} rx={3.5} fill="#3b352d" />
      <rect x={px + 4} y={py + 6} width={24} height={22} rx={3.5} fill={floor} opacity={0.22} />
      <rect x={px + 4} y={py + 3} width={24} height={20} rx={3.5} fill="#8a8173" />
      <rect x={px + 4} y={py + 3} width={24} height={20} rx={3.5} fill={floor} opacity={0.28} />
      <rect x={px + 4} y={py + 3} width={24} height={20} rx={3.5} fill={ids.slabLight} />
      <path
        d={`M ${px + 8 + crackA * 6} ${py + 6} l ${2 + crackB * 3} ${4} l ${-2} ${4} l ${3} ${3}`}
        stroke="#3a342c"
        strokeOpacity={0.55}
        strokeWidth={0.7}
        fill="none"
      />
      <circle cx={px + 20 + crackB * 4} cy={py + 9 + crackA * 8} r={0.9} fill="#2f2a24" opacity={0.5} />
      <circle cx={px + 12 + crackA * 8} cy={py + 18} r={0.7} fill="#e8e0cf" opacity={0.35} />
      <rect x={px + 4} y={py + 3} width={24} height={20} rx={3.5} fill="none" stroke="#67e8f9" strokeOpacity={0.3} strokeWidth={3} />
      <rect x={px + 4} y={py + 3} width={24} height={20} rx={3.5} fill="none" stroke="#a5f3fc" strokeOpacity={0.8} strokeWidth={0.8} />
      {/* Two small runes in opposite corners. */}
      <path
        d={`M ${px + 6.5} ${py + 8} l 1.4 -2.4 l 1.4 2.4 M ${px + 7.9} ${py + 5.6} v 3.4`}
        stroke="#a5f3fc"
        strokeOpacity={0.75}
        strokeWidth={0.6}
        fill="none"
      />
      <path
        d={`M ${px + 22.6} ${py + 18} l 1.4 2.4 l 1.4 -2.4 M ${px + 24} ${py + 17.4} v 3.4`}
        stroke="#a5f3fc"
        strokeOpacity={0.75}
        strokeWidth={0.6}
        fill="none"
      />
    </>
  );
}

const ORTHOGONAL: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL: ReadonlyArray<readonly [number, number]> = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

// An unseen wall: a pane of force seen edge-on from above, a bright thin
// core with a soft glow, joined to each neighbouring unseen wall so a run of
// them reads as one barrier, the way the low-wall rails join up.
export function ForcePane({ x, y, px, py, near }: { x: number; y: number; px: number; py: number; near: (dx: number, dy: number) => string }) {
  const cx = px + TILE / 2;
  const cy = py + TILE / 2;
  const wall = (dx: number, dy: number) => near(dx, dy) === TERRAIN.unseenwall;
  const joins = ORTHOGONAL.filter(([dx, dy]) => wall(dx, dy));
  // A diagonal neighbour joins only where no square beside both already does.
  for (const [dx, dy] of DIAGONAL) {
    if (wall(dx, dy) && !wall(dx, 0) && !wall(0, dy)) {
      joins.push([dx, dy]);
    }
  }
  // The one neighbour a run's end joins, and the way the sparkles lie.
  const [lead] = joins;
  let d = "";
  if (joins.length === 0) {
    d = `M ${px + 5} ${cy} L ${px + TILE - 5} ${cy}`;
  } else if (joins.length === 1) {
    // The end of a run: the pane stops short of the far side.
    const [dx, dy] = lead;
    d = `M ${cx - dx * 11} ${cy - dy * 11} L ${cx + (dx * TILE) / 2} ${cy + (dy * TILE) / 2}`;
  } else {
    d = joins.map(([dx, dy]) => `M ${cx} ${cy} L ${cx + (dx * TILE) / 2} ${cy + (dy * TILE) / 2}`).join(" ");
  }
  const sparkles = [0, 1].map((k) => {
    const along = (hashNoise(x, y, 520 + k) - 0.5) * 18;
    const [dx, dy] = lead ?? [1, 0];
    const sx = cx + dx * along * 0.6 + (k ? 1.5 : -1.5);
    const sy = cy + dy * along * 0.6 + (k ? -1.2 : 1.2);
    const r = 1.6 + hashNoise(x, y, 530 + k) * 1.2;
    return (
      <path
        key={k}
        d={`M ${sx - r} ${sy} L ${sx} ${sy - 0.35} L ${sx + r} ${sy} L ${sx} ${sy + 0.35} Z M ${sx} ${sy - r} L ${sx + 0.35} ${sy} L ${sx} ${sy + r} L ${sx - 0.35} ${sy} Z`}
        fill="#f0fdff"
      />
    );
  });
  return (
    <>
      <path d={d} stroke="#38bdf8" strokeOpacity={0.2} strokeWidth={11} strokeLinecap="butt" fill="none" />
      <path d={d} stroke="#bae6fd" strokeOpacity={0.4} strokeWidth={5} strokeLinecap="butt" fill="none" />
      <path d={d} stroke="#f0fdff" strokeOpacity={1} strokeWidth={1.6} strokeLinecap="round" fill="none" />
      <g className="board-unseen-shimmer">{sparkles}</g>
    </>
  );
}

// The sides of a mirror wall that face open ground, where its polished face is.
function openSides(near: (dx: number, dy: number) => string) {
  const open = (dx: number, dy: number) => {
    const c = near(dx, dy);
    return c !== TERRAIN.wall && c !== TERRAIN.mirrorwall && c !== " ";
  };
  return { n: open(0, -1), s: open(0, 1), w: open(-1, 0), e: open(1, 0), open };
}

// A mirror wall's polished face: silver-blue glass in a thin dark frame on
// each side that faces open ground, with crisp diagonal glints. A run of
// mirror squares facing the same way is one long pane, framed only at its
// ends.
export function MirrorFaces({ x, y, px, py, near, ids }: { x: number; y: number; px: number; py: number; near: (dx: number, dy: number) => string; ids: Ids }) {
  const sides = openSides(near);
  const depth = 11;
  const panes: ReactNode[] = [];
  const pane = (key: string, horizontal: boolean, at: number, outer: number) => {
    // The run continues where the next square is a mirror facing the same way.
    const before = horizontal
      ? near(-1, 0) === TERRAIN.mirrorwall && sides.open(-1, outer > 0 ? 1 : -1)
      : near(0, -1) === TERRAIN.mirrorwall && sides.open(outer > 0 ? 1 : -1, -1);
    const after = horizontal
      ? near(1, 0) === TERRAIN.mirrorwall && sides.open(1, outer > 0 ? 1 : -1)
      : near(0, 1) === TERRAIN.mirrorwall && sides.open(outer > 0 ? 1 : -1, 1);
    const start = before ? 0 : 2.5;
    const end = after ? TILE : TILE - 2.5;
    const rect = horizontal
      ? { x: px + start, y: at, width: end - start, height: depth }
      : { x: at, y: py + start, width: depth, height: end - start };
    const glint = 4 + hashNoise(x, y, 610) * 12;
    const lines = horizontal
      ? [
          [px + glint, rect.y + depth - 1, px + glint + 7, rect.y + 1, 1.1, 0.9],
          [px + glint + 6, rect.y + depth - 1, px + glint + 12, rect.y + 1, 2.2, 0.45],
        ]
      : [
          [rect.x + 1, py + glint + 7, rect.x + depth - 1, py + glint, 1.1, 0.9],
          [rect.x + 1, py + glint + 13, rect.x + depth - 1, py + glint + 6, 2.2, 0.45],
        ];
    // The edge toward open ground catches the light; the edge into the wall
    // is the frame's shadow.
    const edge = horizontal
      ? { x1: rect.x, x2: rect.x + rect.width, y1: outer > 0 ? rect.y + depth - 0.5 : rect.y + 0.5, y2: outer > 0 ? rect.y + depth - 0.5 : rect.y + 0.5 }
      : { y1: rect.y, y2: rect.y + rect.height, x1: outer > 0 ? rect.x + depth - 0.5 : rect.x + 0.5, x2: outer > 0 ? rect.x + depth - 0.5 : rect.x + 0.5 };
    panes.push(
      <g key={key}>
        <rect x={rect.x - 1.2} y={rect.y - 1.2} width={rect.width + 2.4} height={rect.height + 2.4} rx={1.5} fill="#15110c" />
        <rect {...rect} fill={ids.mirror} />
        {lines.map(([x1, y1, x2, y2, w, o], k) => (
          <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ffffff" strokeOpacity={o} strokeWidth={w} strokeLinecap="round" />
        ))}
        <line {...edge} stroke="#ffffff" strokeOpacity={0.9} strokeWidth={0.7} />
      </g>,
    );
  };
  // A run's ends face open ground too, but a pane round the end of a run
  // read as a rail: the glass goes only along the run's long side.
  const runX = near(-1, 0) === TERRAIN.mirrorwall || near(1, 0) === TERRAIN.mirrorwall;
  const runY = near(0, -1) === TERRAIN.mirrorwall || near(0, 1) === TERRAIN.mirrorwall;
  const alongX = !(runY && !runX);
  const alongY = !(runX && !runY);
  if (sides.s && alongX) pane("s", true, py + TILE - depth - 2, 1);
  if (sides.n && alongX) pane("n", true, py + 2, -1);
  if (sides.w && alongY) pane("w", false, px + 2, -1);
  if (sides.e && alongY) pane("e", false, px + TILE - depth - 2, 1);
  return <>{panes}</>;
}

// A mirror pool: dark, still, glassy water, the sky caught across it as one
// bright band, and a crisp silver rim where it meets the shore.
export function MirrorPool({ x, y, px, py, near, ids }: { x: number; y: number; px: number; py: number; near: (dx: number, dy: number) => string; ids: Ids }) {
  const shore = (dx: number, dy: number) => near(dx, dy) !== TERRAIN.mirrorpool;
  const rim = { stroke: "#f1f6fb", strokeOpacity: 0.9, strokeWidth: 1.3 };
  const dark = { stroke: "#000", strokeOpacity: 0.45, strokeWidth: 1.6 };
  return (
    <>
      <rect x={px} y={py} width={TILE} height={TILE} fill={ids.poolGlass} />
      <rect x={px} y={py} width={TILE} height={TILE} fill={ids.poolSheen} />
      {hashNoise(x, y, 710) > 0.45 ? (
        <line x1={px + 7} y1={py + 22} x2={px + 15} y2={py + 14} stroke="#ffffff" strokeOpacity={0.55} strokeWidth={0.8} strokeLinecap="round" />
      ) : null}
      {shore(0, -1) ? <><line x1={px} y1={py + 2.4} x2={px + TILE} y2={py + 2.4} {...dark} /><line x1={px} y1={py + 0.8} x2={px + TILE} y2={py + 0.8} {...rim} /></> : null}
      {shore(0, 1) ? <><line x1={px} y1={py + TILE - 2.4} x2={px + TILE} y2={py + TILE - 2.4} {...dark} /><line x1={px} y1={py + TILE - 0.8} x2={px + TILE} y2={py + TILE - 0.8} {...rim} /></> : null}
      {shore(-1, 0) ? <><line x1={px + 2.4} y1={py} x2={px + 2.4} y2={py + TILE} {...dark} /><line x1={px + 0.8} y1={py} x2={px + 0.8} y2={py + TILE} {...rim} /></> : null}
      {shore(1, 0) ? <><line x1={px + TILE - 2.4} y1={py} x2={px + TILE - 2.4} y2={py + TILE} {...dark} /><line x1={px + TILE - 0.8} y1={py} x2={px + TILE - 0.8} y2={py + TILE} {...rim} /></> : null}
    </>
  );
}

// A found platform or unseen wall. For the GM, who sees them all, each is
// faded to a ghost and marked hidden from players: a dashed edge round a
// slab, and the eye badge on a slab and once on each run of wall.
function UnseenMark({ ch, x, y, px, py, look }: { ch: string; x: number; y: number; px: number; py: number; look: Look }) {
  const slab = ch === TERRAIN.platform;
  // The first square of a wall run in reading order carries its badge.
  const runHead = !slab && [[-1, 0], [0, -1], [-1, -1], [1, -1]].every(([dx, dy]) => look.near(dx, dy) !== TERRAIN.unseenwall);
  return (
    <g className={look.revealed ? "board-unseen-reveal" : undefined}>
      <g opacity={look.gm ? 0.45 : 1}>
        {slab ? (
          <Slab x={x} y={y} px={px} py={py} ids={look.ids} floor={look.floor} />
        ) : (
          <ForcePane x={x} y={y} px={px} py={py} near={look.near} />
        )}
      </g>
      {look.gm && slab ? <HiddenEdge px={px} py={py} /> : null}
      {look.gm && (slab || runHead) ? <HiddenBadge cx={px + TILE - 5.5} cy={py + 5.5} /> : null}
    </g>
  );
}

// Reads a viewer's terrain once per board build and answers, for each square
// of the canyon's five kinds, what its marks need: null for any other square,
// which battleMapCells.tsx draws as before.
export function canyonLooks(input: {
  terrain: string;
  width: number;
  height: number;
  gm: boolean;
  painted: boolean;
  revealed: ReadonlySet<number>;
  floor: string;
  wall: string;
}): { has: boolean; pool: Box | null; lookAt: (idx: number, ch: string) => Look | null } {
  const { terrain, width, height } = input;
  let has = false;
  let pool: Box | null = null;
  for (let idx = 0; idx < terrain.length; idx += 1) {
    const ch = terrain[idx];
    if (!CANYON_CHARS.has(ch)) {
      continue;
    }
    has = true;
    if (ch === TERRAIN.mirrorpool) {
      const px = (idx % width) * TILE;
      const py = Math.floor(idx / width) * TILE;
      pool = pool
        ? { x0: Math.min(pool.x0, px), y0: Math.min(pool.y0, py), x1: Math.max(pool.x1, px + TILE), y1: Math.max(pool.y1, py + TILE) }
        : { x0: px, y0: py, x1: px + TILE, y1: py + TILE };
    }
  }
  if (!has) {
    return { has, pool, lookAt: () => null };
  }
  // What each unseen wall stands over, as the server's own apparentWalls
  // reads it: the drop for one hung in the canyon's air, floor for one across
  // a corridor. The board draws its pane over that ground, so finding a wall
  // changes nothing under it.
  const under = terrain.indexOf(TERRAIN.unseenwall) >= 0 ? apparentWalls(terrain, width, height) : new Map<number, string>();
  const charAt = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? " " : terrain[y * width + x]);
  // The drop as the eye reads it: a platform floats over it, and an unseen
  // wall hung in the canyon's air has the drop below it.
  const dropAt = (x: number, y: number) => {
    const c = charAt(x, y);
    return c === TERRAIN.chasm || c === TERRAIN.platform || (c === TERRAIN.unseenwall && under.get(y * width + x) === TERRAIN.chasm);
  };
  // The cliff runs only where the drop meets ground someone has seen: not
  // along the board's edge and not into the fog.
  const ledge = (x: number, y: number) => charAt(x, y) !== " " && !dropAt(x, y);
  const ids = idsFor("odm-canyon");
  return {
    has,
    pool,
    lookAt(idx, ch) {
      if (!CANYON_CHARS.has(ch)) {
        return null;
      }
      const x = idx % width;
      const y = Math.floor(idx / width);
      return {
        painted: input.painted,
        gm: input.gm,
        overDrop: ch === TERRAIN.unseenwall && under.get(idx) === TERRAIN.chasm,
        rim: dropAt(x, y)
          ? { n: ledge(x, y - 1), s: ledge(x, y + 1), w: ledge(x - 1, y), e: ledge(x + 1, y), nw: ledge(x - 1, y - 1), ne: ledge(x + 1, y - 1) }
          : NO_RIM,
        revealed: input.revealed.has(idx),
        near: (dx, dy) => charAt(x + dx, y + dy),
        ids,
        floor: input.floor,
        wall: input.wall,
      };
    },
  };
}

// A canyon square over a picture (an uploaded backdrop or the painted
// board). The painted picture already shows the drop, the mirrors and the
// ground every unseen square looks like (render/renderer.js), and never a
// platform or an unseen wall, since one picture serves the GM and the
// players alike: over it only the found slabs and panes are drawn.
export function canyonArtTile(idx: number, px: number, py: number, ch: string, look: Look): ReactNode {
  const x = px / TILE;
  const y = py / TILE;
  const unseen = ch === TERRAIN.platform || ch === TERRAIN.unseenwall;
  if (look.painted) {
    return unseen ? (
      <g key={idx} pointerEvents="none">
        <UnseenMark ch={ch} x={x} y={y} px={px} py={py} look={look} />
      </g>
    ) : null;
  }
  if (ch === TERRAIN.chasm || ch === TERRAIN.platform || (ch === TERRAIN.unseenwall && look.overDrop)) {
    // The drop over a picture: a dark wash and the cliff, so the canyon's
    // outline reads whatever the art shows there.
    return (
      <g key={idx} pointerEvents="none">
        <Gorge x={x} y={y} px={px} py={py} rim={look.rim} ids={look.ids} bare />
        {unseen ? <UnseenMark ch={ch} x={x} y={y} px={px} py={py} look={look} /> : null}
      </g>
    );
  }
  if (ch === TERRAIN.unseenwall) {
    return (
      <g key={idx} pointerEvents="none">
        <UnseenMark ch={ch} x={x} y={y} px={px} py={py} look={look} />
      </g>
    );
  }
  if (ch === TERRAIN.mirrorwall) {
    return (
      <g key={idx} pointerEvents="none">
        <MirrorFaces x={x} y={y} px={px} py={py} near={look.near} ids={look.ids} />
      </g>
    );
  }
  return (
    <g key={idx} pointerEvents="none" opacity={0.85}>
      <MirrorPool x={x} y={y} px={px} py={py} near={look.near} ids={look.ids} />
    </g>
  );
}

// A canyon square on the drawn board. `floor` is the board's own floor tile,
// for an unseen wall that stands across ground.
export function canyonTile(input: { idx: number; x: number; y: number; ch: string; look: Look; floor: ReactNode }): ReactNode {
  const { idx, x, y, ch, look } = input;
  const px = x * TILE;
  const py = y * TILE;
  if (ch === TERRAIN.mirrorwall) {
    // A wall block with its polished face toward the open ground.
    return (
      <g key={idx} pointerEvents="none">
        <rect x={px} y={py} width={TILE} height={TILE} fill={look.wall} />
        <rect x={px + 1.5} y={py + 1.5} width={TILE - 3} height={TILE - 3} rx={2} fill="#ffffff" opacity={0.06} />
        <MirrorFaces x={x} y={y} px={px} py={py} near={look.near} ids={look.ids} />
      </g>
    );
  }
  if (ch === TERRAIN.mirrorpool) {
    return (
      <g key={idx} pointerEvents="none">
        <MirrorPool x={x} y={y} px={px} py={py} near={look.near} ids={look.ids} />
      </g>
    );
  }
  // The drop, with a found platform's slab or a found wall's pane over the
  // ground it stands on.
  return (
    <g key={idx} pointerEvents="none">
      {ch === TERRAIN.unseenwall && !look.overDrop ? input.floor : <Gorge x={x} y={y} px={px} py={py} rim={look.rim} ids={look.ids} />}
      {ch === TERRAIN.chasm ? null : <UnseenMark ch={ch} x={x} y={y} px={px} py={py} look={look} />}
    </g>
  );
}

// A square one step off the edge (MoveTraits.brink) is quiet until it is
// pointed at: a lit column along the whole rim drowned the map. The cells
// lay only this invisible target there, which keeps the square tappable;
// BrinkStep marks the one under the pointer or the aimed tap.
export function BrinkHit({ x, y }: { x: number; y: number }) {
  return (
    <rect x={x * TILE} y={y * TILE} width={TILE} height={TILE} fill="transparent" className="cursor-pointer" data-tile-x={x} data-tile-y={y} />
  );
}

// The step off the edge under the pointer: the walk ends there and the mover
// either finds an unseen platform or falls, so it is marked apart from an
// ordinary step, a red-amber dashed edge with a chevron pointing down, and a
// tap on it asks first (BattleMapPanel.tsx moveTo). The tint sits in
// fill-opacity so the pulse's opacity (board.css board-brink) breathes over it.
export function BrinkStep({ x, y }: { x: number; y: number }) {
  const px = x * TILE;
  const py = y * TILE;
  return (
    <g pointerEvents="none" className="board-brink-in" data-brink-marker="">
      <rect
        x={px + 2}
        y={py + 2}
        width={TILE - 4}
        height={TILE - 4}
        rx={4}
        fill="#ef4444"
        fillOpacity={0.2}
        stroke="#fb923c"
        strokeOpacity={0.95}
        strokeWidth={1.4}
        strokeDasharray="4 2.5"
        className="board-brink"
      />
      <path
        d={`M ${px + 10} ${py + 12} L ${px + TILE / 2} ${py + 19} L ${px + TILE - 10} ${py + 12}`}
        stroke="#fed7aa"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </g>
  );
}

// A map key swatch (BoardMapKey.tsx): one square drawn with the board's own
// pieces, its own defs under its own prefix.
export type SwatchKind = "chasm" | "platform" | "unseenwall" | "mirrorwall" | "mirrorpool" | "hidden";

export function CanyonSwatch({ kind, floor, wall }: { kind: SwatchKind; floor: string; wall: string }) {
  const prefix = `odm-key-${kind}`;
  const ids = idsFor(prefix);
  // A neighbourhood that shows each kind at its best: a run of wall or
  // mirror either side, open ground below a mirror, shore round a pool.
  const near = (dx: number, dy: number) => {
    if (kind === "unseenwall") return dy === 0 ? TERRAIN.unseenwall : TERRAIN.floor;
    if (kind === "mirrorwall") return dy === 0 ? TERRAIN.mirrorwall : dy > 0 ? TERRAIN.floor : TERRAIN.wall;
    if (kind === "mirrorpool") return TERRAIN.floor;
    return TERRAIN.chasm;
  };
  const open: Rim = { ...NO_RIM };
  // The drop's swatch shows its north rim: a strip of ground, then the cliff.
  const viewBox = kind === "chasm" ? "0 -8 32 32" : "0 0 32 32";
  return (
    <svg viewBox={viewBox} className="board-map-key-swatch" aria-hidden="true" focusable="false">
      <CanyonDefs prefix={prefix} />
      {kind === "chasm" ? (
        <>
          <rect x={0} y={-8} width={32} height={8} fill={floor} />
          <rect x={0} y={-8} width={32} height={8} fill="#8a7a5a" opacity={0.25} />
          <Gorge x={0} y={0} px={0} py={0} rim={{ ...open, n: true }} ids={ids} />
        </>
      ) : null}
      {kind === "platform" || kind === "hidden" ? (
        <>
          <Gorge x={0} y={0} px={0} py={0} rim={open} ids={ids} />
          <g opacity={kind === "hidden" ? 0.45 : 1}>
            <Slab x={3} y={5} px={0} py={0} ids={ids} floor={floor} />
          </g>
          {kind === "hidden" ? (
            <>
              <HiddenEdge px={0} py={0} />
              <HiddenBadge cx={TILE - 5.5} cy={5.5} />
            </>
          ) : null}
        </>
      ) : null}
      {kind === "unseenwall" ? (
        <>
          <rect width={32} height={32} fill={floor} />
          <ForcePane x={2} y={3} px={0} py={0} near={near} />
        </>
      ) : null}
      {kind === "mirrorwall" ? (
        <>
          <rect width={32} height={32} fill={wall} />
          <MirrorFaces x={4} y={1} px={0} py={0} near={near} ids={ids} />
        </>
      ) : null}
      {kind === "mirrorpool" ? <MirrorPool x={1} y={1} px={0} py={0} near={near} ids={ids} /> : null}
    </svg>
  );
}

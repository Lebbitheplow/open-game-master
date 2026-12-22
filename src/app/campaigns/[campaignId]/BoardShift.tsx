"use client";

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { HostSvgImage } from "@/components/ui/HostSvgImage";
import { PALETTES, TILE, hashNoise, shade } from "@/app/campaigns/[campaignId]/battleMapCells";
import { PitCrop } from "@/app/campaigns/[campaignId]/battleMapPit";
import { PitDefs, PitTile } from "@/app/campaigns/[campaignId]/battleMapPitDrawn";
import type { PitLook } from "@/app/campaigns/[campaignId]/usePitPicture";
import { PlankSquare } from "@/app/campaigns/[campaignId]/BoardPlanks";
import { calmMotion } from "@/app/campaigns/[campaignId]/terrainCanvasParts";
import { backdropRect } from "@/lib/battlemap/backdrop";
import { SHIFT_MS, borrowFrom, shiftPlay, type ShiftCell, type ShiftPlay } from "@/lib/battlemap/shift-play";
import type { PartStyle } from "@/lib/battlemap/moving-parts";
import { TERRAIN } from "@/lib/battlemap/types";
import { laid, type Laid, type MapGenre } from "@/lib/battlemap/plank-lay";
import type { PlayerMapView } from "@/lib/battlemap/view-types";

// The ground changing, played once over the squares it changed on
// (src/lib/battlemap/shift-play.ts says which): flags flip on their pins, a
// rotten floor drops in pieces, a gate slides, water wells up, an illusion
// thins out, a wall rises, a platform glides. The cells under it already hold
// the new ground; this is the old one leaving, cut from the very picture the
// board was showing. Under reduced motion or low effects the ground is simply
// changed. The keyframes: src/app/styles/board-parts.css.

type Picture = { href: string; x: number; y: number; width: number; height: number };

// The squares' own pixels off the painted board, before it is repainted.
function copyOf(painted: HTMLCanvasElement, squares: number[], width: number, height: number): Picture | null {
  const xs = squares.map((index) => index % width);
  const ys = squares.map((index) => Math.floor(index / width));
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: 0, h: 0 };
  box.w = Math.max(...xs) - box.x + 1;
  box.h = Math.max(...ys) - box.y + 1;
  const side = painted.width / width;
  if (!side || !painted.height) {
    return null;
  }
  try {
    const copy = document.createElement("canvas");
    copy.width = Math.round(box.w * side);
    copy.height = Math.round(box.h * side);
    copy.getContext("2d")?.drawImage(painted, box.x * side, box.y * (painted.height / height), box.w * side, box.h * (painted.height / height), 0, 0, copy.width, copy.height);
    return { href: copy.toDataURL("image/webp", 0.9), x: box.x * TILE, y: box.y * TILE, width: box.w * TILE, height: box.h * TILE };
  } catch {
    // A canvas the browser will not read back: the flat tones stand in.
    return null;
  }
}

function toneOf(ch: string, palette: (typeof PALETTES)[keyof typeof PALETTES]): string {
  switch (ch) {
    case TERRAIN.wall:
    case TERRAIN.mirrorwall:
      return shade(palette.wall, 16);
    case TERRAIN.water:
      return palette.water;
    case TERRAIN.difficult:
    case TERRAIN.climb:
      return palette.difficult;
    case TERRAIN.door:
      return "#6b4f2a";
    case TERRAIN.chasm:
      return "#070a11";
    case TERRAIN.mirrorpool:
      return "#0b1626";
    default:
      return palette.floor;
  }
}

// One of each, so a board without a bridge is handed the same one every time.
const NO_DECKS: readonly number[] = [];
const NO_PLANKS: ReadonlyMap<number, Laid> = new Map();

const vars = (values: Record<string, string>) => values as CSSProperties;
// Three pieces a square of floor breaks into, in a square of 32.
const SHARDS = ["M0 0 L20 0 L12 14 L0 19 Z", "M20 0 L32 0 L32 22 L17 32 L12 14 Z", "M0 19 L12 14 L17 32 L0 32 Z"];

export function BoardShift({ view, painted, pits, genre }: { view: PlayerMapView; painted: HTMLCanvasElement | null; pits: PitLook; genre?: MapGenre }) {
  const n = view.moving?.shift?.n ?? 0;
  const decks = view.moving?.decks ?? NO_DECKS;
  const [seen, setSeen] = useState<{ mapId: string; terrain: string; n: number; decks: readonly number[]; play: ShiftPlay | null; planks: ReadonlyMap<number, Laid> }>({ mapId: view.mapId, terrain: view.terrain, n, decks, play: null, planks: NO_PLANKS });
  // Read from one terrain to the next while rendering, the way the grid finds
  // the squares that were just found (BattleMapGrid.tsx).
  if (seen.mapId !== view.mapId || seen.terrain !== view.terrain || seen.n !== n) {
    const same = seen.mapId === view.mapId;
    const play = same && !calmMotion() ? shiftPlay(seen, { terrain: view.terrain, width: view.width, shift: view.moving?.shift ?? null }) : null;
    // The bridges on either side of the change: one that comes down, one that lifts.
    const planks = play ? new Map([...laid(seen.decks, seen.terrain, view.width), ...laid(decks, view.terrain, view.width)]) : seen.planks;
    setSeen({ mapId: view.mapId, terrain: view.terrain, n, decks, play: play ?? (same ? seen.play : null), planks });
  }
  const { play, planks } = seen;
  const playing = play?.key;
  useEffect(() => {
    if (!playing) {
      return;
    }
    const timer = setTimeout(() => setSeen((current) => (current.play?.key === playing ? { ...current, play: null } : current)), SHIFT_MS);
    return () => clearTimeout(timer);
  }, [playing]);

  const { width, height, backdrop } = view;
  // Taken once a play begins, before the new picture is painted.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const copy = useMemo(() => (play && painted && !backdrop ? copyOf(painted, [...play.cells.map((cell) => cell.index), ...(play.ride?.from ?? [])], width, height) : null), [play]);
  // The pits as they were: the hook that paints them is a change behind.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const holes = useMemo(() => pits, [play]);
  // What each square became, off the nearest square that already was that: the
  // painted picture catches up a beat later, and flat tones would flash.
  const borrowed = useMemo(() => {
    const out = new Map<number, { from: number; picture: Picture }>();
    if (play && painted && !backdrop) {
      const copies = new Map<number, Picture | null>();
      for (const cell of play.cells) {
        const from = cell.now === TERRAIN.pit ? null : borrowFrom(cell, play.cells, view.terrain, width);
        if (from !== null) {
          const picture = copies.get(from) ?? copyOf(painted, [from], width, height);
          copies.set(from, picture);
          if (picture) {
            out.set(cell.index, { from, picture });
          }
        }
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play]);
  if (!play) {
    return null;
  }
  const palette = PALETTES[view.theme] ?? PALETTES.field;
  const picture: Picture | null = backdrop ? { href: backdrop.path, ...backdropRect(backdrop.transform, width, height, TILE) } : copy;
  // A square's old ground, or the new one where it comes back: drawn at the
  // origin of its own 32 by 32 box.
  const face = (index: number, ch: string, pictured: boolean): ReactNode => {
    const lent = pictured ? null : borrowed.get(index);
    const x = (lent?.from ?? index) % width;
    const y = Math.floor((lent?.from ?? index) / width);
    const shown = lent?.picture ?? (pictured ? picture : null);
    if (ch === TERRAIN.pit) {
      if (holes && holes !== "soon" && holes.squares.has(index)) {
        return <PitCrop look={holes} index={index} width={width} side={TILE} />;
      }
      return holes ? <rect width={TILE} height={TILE} fill="#120e0a" /> : <PitTile x={x} y={y} px={0} py={0} near={() => TERRAIN.pit} prefix="odm-shift-pit" />;
    }
    return (
      <>
        <rect width={TILE} height={TILE} fill={toneOf(ch, palette)} />
        {shown ? (
          <svg width={TILE} height={TILE} viewBox={`${x * TILE} ${y * TILE} ${TILE} ${TILE}`}>
            <HostSvgImage {...shown} preserveAspectRatio="none" />
          </svg>
        ) : (
          <rect x={0.5} y={0.5} width={TILE - 1} height={TILE - 1} fill="none" stroke="#000" strokeOpacity={0.35} />
        )}
      </>
    );
  };
  const spot = (index: number) => `translate(${(index % width) * TILE} ${Math.floor(index / width) * TILE})`;

  return (
    <g pointerEvents="none" data-board-shift={play.style} key={play.key}>
      <PitDefs prefix="odm-shift-pit" />
      <defs>
        {SHARDS.map((d, k) => (
          <clipPath key={k} id={`odm-shard-${k}`}>
            <path d={d} />
          </clipPath>
        ))}
        <clipPath id="odm-shift-area">
          {play.cells.map(({ index }) => (
            <rect key={index} x={(index % width) * TILE} y={Math.floor(index / width) * TILE} width={TILE} height={TILE} />
          ))}
        </clipPath>
      </defs>
      {/* The painted picture catches up a beat later; until then the new
          ground wears a neighbour's. */}
      {picture && !backdrop
        ? play.cells
            .filter(({ now }) => now !== TERRAIN.pit)
            .map(({ index, was, now }) => (
              <g key={index} transform={spot(index)} className="board-shift-under">
                {/* A bridge comes down over what it crosses. */}
                {planks.has(index) && now === TERRAIN.floor ? face(index, was, true) : face(index, now, false)}
              </g>
            ))
        : null}
      {play.ride ? (
        <Ride ride={play.ride} play={play} width={width} face={face} spot={spot} before={(index) => play.cells.find((cell) => cell.index === index)?.was ?? view.terrain[index]} />
      ) : (
        <g clipPath={play.style === "slide" ? "url(#odm-shift-area)" : undefined}>
          {play.cells.map((cell) => (
            <g key={cell.index} transform={spot(cell.index)}>
              <Square cell={cell} style={play.style} width={width} face={face} palette={palette} under={pits ? <PlankSquare genre={genre} /> : null} plank={planks.get(cell.index)} genre={genre} />
            </g>
          ))}
        </g>
      )}
    </g>
  );
}

type Face = (index: number, ch: string, pictured: boolean) => ReactNode;

function Square({ cell, style, width, face, palette, under, plank, genre }: { under: ReactNode; plank: Laid | undefined; genre: MapGenre; cell: ShiftCell; style: PartStyle; width: number; face: Face; palette: (typeof PALETTES)[keyof typeof PALETTES] }) {
  const { index, was, now, shuts, delay } = cell;
  const wait = vars({ "--shift-wait": `${delay}ms` });
  // The board's picture of a pit is the floor that opened, so the same
  // pixels serve when it shuts.
  const ground = shuts ? face(index, now, was === TERRAIN.pit) : face(index, was, true);
  switch (style) {
    case "flip":
      return (
        <>
          <g className={shuts ? "board-shift-flip-shut" : "board-shift-flip"} style={wait}>
            {ground}
          </g>
          <g className={shuts ? "board-shift-back-shut" : "board-shift-back"} style={wait}>
            {/* The underside: the painted set's boards, in shade. */}
            {under}
            <rect width={TILE} height={TILE} fill="#120d09" fillOpacity={under ? 0.4 : 1} stroke="#0d0b09" strokeWidth={2} />
          </g>
        </>
      );
    case "crumble":
      return shuts ? (
        <g className="board-shift-rise" style={wait}>{ground}</g>
      ) : (
        <>
          {SHARDS.map((_, k) => (
            <g
              key={k}
              className="board-shift-shard"
              style={{
                ...wait,
                ...vars({
                  "--shard-x": `${Math.round((hashNoise(index, k, 71) - 0.5) * 14)}px`,
                  "--shard-turn": `${Math.round((hashNoise(index, k, 72) - 0.5) * 120)}deg`,
                  "--shard-late": `${Math.round(hashNoise(index, k, 73) * 160)}ms`,
                }),
              }}
            >
              <g clipPath={`url(#odm-shard-${k})`}>{ground}</g>
            </g>
          ))}
        </>
      );
    case "slide": {
      // A bridge runs out from its bank in one piece; a floor parts.
      if (plank) {
        const bank = vars({ "--slide-x": `${plank.dx * TILE}px`, "--slide-y": `${plank.dy * TILE}px` });
        return (
          <g className={shuts ? "board-shift-slide-shut" : "board-shift-slide"} style={{ ...wait, ...bank }}>
            <PlankSquare genre={genre} turned={plank.across} />
          </g>
        );
      }
      const away = vars({ "--slide-x": `${(index % width) % 2 ? TILE : -TILE}px` });
      return <g className={shuts ? "board-shift-slide-shut" : "board-shift-slide"} style={{ ...wait, ...away }}>{ground}</g>;
    }
    case "flood":
      return (
        <>
          <g className="board-shift-fade" style={wait}>{ground}</g>
          {shuts ? null : <circle cx={TILE / 2} cy={TILE / 2} r={TILE / 2} fill={shade(palette.water, 40)} className="board-shift-well" style={wait} />}
        </>
      );
    case "rise":
      return shuts || now === was ? (
        <g className="board-shift-rise" style={wait}>{ground}</g>
      ) : (
        <>
          <g className="board-shift-fade" style={wait}>{ground}</g>
          <g className="board-shift-rise" style={wait}>{face(index, now, false)}</g>
        </>
      );
    case "fade":
      return <g className={shuts ? "board-shift-fade-shut" : "board-shift-fade"} style={wait}>{ground}</g>;
  }
}

// A platform on its way, or a room turning: the squares travel as one piece
// over the place they left, and the place they come to waits for them.
function Ride({ ride, play, width, face, spot, before }: { ride: NonNullable<ShiftPlay["ride"]>; play: ShiftPlay; width: number; face: Face; spot: (index: number) => string; before: (index: number) => string }) {
  const from = new Set(ride.from);
  const xs = ride.from.map((index) => index % width);
  const ys = ride.from.map((index) => Math.floor(index / width));
  const centre = ride.from.length ? `${((Math.min(...xs) + Math.max(...xs) + 1) / 2) * TILE}px ${((Math.min(...ys) + Math.max(...ys) + 1) / 2) * TILE}px` : "0px 0px";
  return (
    <>
      {play.cells
        .filter((cell) => !from.has(cell.index))
        .map((cell) => (
          <g key={cell.index} transform={spot(cell.index)} className="board-shift-wait">
            {face(cell.index, cell.was, true)}
          </g>
        ))}
      <g
        className={ride.turn ? "board-shift-turn" : "board-shift-ride"}
        style={{ transformOrigin: centre, ...vars({ "--ride-x": `${ride.dx * TILE}px`, "--ride-y": `${ride.dy * TILE}px`, "--ride-turn": `${ride.turn * 90}deg` }) }}
      >
        {ride.from.map((index) => (
          <g key={index} transform={spot(index)}>
            {face(index, before(index), true)}
          </g>
        ))}
      </g>
    </>
  );
}

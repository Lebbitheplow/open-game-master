"use client";

import { memo } from "react";
import { HostSvgImage } from "@/components/ui/HostSvgImage";
import { TILE, hashNoise } from "@/app/campaigns/[campaignId]/battleMapCells";
import type { MovingPart } from "@/lib/battlemap/moving-parts";
import { partKnown } from "@/lib/battlemap/part-state";
import type { MapGenre } from "@/lib/battlemap/plank-lay";
import type { ViewParts } from "@/lib/battlemap/view-parts";
import { BoardDecks } from "@/app/campaigns/[campaignId]/BoardPlanks";

// A board's moving parts, marked on the ground under the figures: the levers,
// plates and ways this viewer knows of, the squares about to give way, and
// for the GM the squares of every part, the hidden ones too, in the violet
// the board keeps for what only they see.

const OBJECTS = "/assets/props/objects";
const ART = { lever: `${OBJECTS}/lever.webp`, plate: `${OBJECTS}/pressure-plate.webp`, way: `${OBJECTS}/trapdoor-open.webp` } as const;
const GROWN = { lever: 7, plate: -2, way: -1 } as const;

function Crack({ index, width }: { index: number; width: number }) {
  const x = (index % width) * TILE;
  const y = Math.floor(index / width) * TILE;
  const at = (salt: number, span: number) => (hashNoise(index % width, Math.floor(index / width), salt) - 0.5) * span;
  const cx = x + TILE / 2 + at(81, 8);
  const cy = y + TILE / 2 + at(82, 8);
  const arms = [0, 1, 2, 3, 4].map((k) => {
    const turn = ((k + at(83 + k, 0.7)) / 5) * Math.PI * 2;
    const reach = TILE * (0.36 + Math.abs(at(90 + k, 0.24)));
    const bend = turn + at(96 + k, 0.9);
    return `M ${cx} ${cy} l ${Math.cos(bend) * reach * 0.5} ${Math.sin(bend) * reach * 0.5} L ${cx + Math.cos(turn) * reach} ${cy + Math.sin(turn) * reach}`;
  });
  return (
    <g className="board-part-crack" style={{ animationDelay: `${-Math.round(Math.abs(at(99, 1400)))}ms` }}>
      <path d={arms.join(" ")} stroke="#e9d9b4" strokeOpacity={0.35} strokeWidth={2.6} fill="none" strokeLinecap="round" />
      <path d={arms.join(" ")} stroke="#0b0806" strokeOpacity={0.9} strokeWidth={1.5} fill="none" strokeLinecap="round" />
    </g>
  );
}

// One line round a set of squares, whatever their shape.
function outline(squares: ReadonlyArray<{ x: number; y: number }>): string {
  const has = new Set(squares.map(({ x, y }) => `${x},${y}`));
  return squares
    .flatMap(({ x, y }) => {
      const [l, t, r, b] = [x * TILE, y * TILE, (x + 1) * TILE, (y + 1) * TILE];
      return [
        has.has(`${x},${y - 1}`) ? "" : `M ${l} ${t} H ${r}`,
        has.has(`${x},${y + 1}`) ? "" : `M ${l} ${b} H ${r}`,
        has.has(`${x - 1},${y}`) ? "" : `M ${l} ${t} V ${b}`,
        has.has(`${x + 1},${y}`) ? "" : `M ${r} ${t} V ${b}`,
      ];
    })
    .filter(Boolean)
    .join(" ");
}

export const BoardPartMarks = memo(function BoardPartMarks({ moving, all, terrain, width, genre }: { moving: ViewParts | undefined; all: readonly MovingPart[] | undefined; terrain: string; width: number; genre?: MapGenre }) {
  if (!moving && !all?.length) {
    return null;
  }
  return (
    <g pointerEvents="none">
      {moving?.decks?.length ? <BoardDecks decks={moving.decks} terrain={terrain} width={width} genre={genre} /> : null}
      {moving?.cracks.map((index) => <Crack key={index} index={index} width={width} />)}
      {all?.map((part) => (
        <g key={part.id} opacity={part.state.off ? 0.4 : 1} data-part-outline={part.id}>
          <path d={outline(part.tiles)} stroke="#c4b5fd" strokeOpacity={0.85} strokeWidth={1.4} strokeDasharray="4 3" fill="none" />
          {partKnown(part) ? null : part.pads.map((pad) => <circle key={`${pad.x},${pad.y}`} cx={(pad.x + 0.5) * TILE} cy={(pad.y + 0.5) * TILE} r={TILE * 0.3} fill="rgba(139, 92, 246, 0.25)" stroke="#c4b5fd" strokeWidth={1.2} strokeDasharray="2 2" />)}
        </g>
      ))}
      {moving?.parts.map((part) => {
        const { mark } = part;
        return (
          <g key={part.id} data-part-mark={part.id}>
            {mark === "ground" ? (
              <path d={outline(part.pads)} stroke="#f0b35a" strokeOpacity={0.8} strokeWidth={1.4} strokeDasharray="3 3" fill="none" />
            ) : (
              part.pads.map((pad) => (
                <g key={`${pad.x},${pad.y}`}>
                  {part.use && part.reach ? <circle cx={(pad.x + 0.5) * TILE} cy={(pad.y + 0.5) * TILE} r={TILE * 0.52} fill="none" stroke="#fbbf24" strokeWidth={1.6} className="board-part-ready" /> : null}
                  <g
                    // A pulled lever leans the other way.
                    transform={mark === "lever" && part.on ? `translate(${(2 * pad.x + 1) * TILE} 0) scale(-1 1)` : undefined}
                    opacity={mark === "plate" && part.on ? 0.75 : 1}
                  >
                    {/* The lever is small on its slab, so it is drawn past its square. */}
                    <HostSvgImage href={ART[mark]} x={pad.x * TILE - GROWN[mark]} y={pad.y * TILE - GROWN[mark]} width={TILE + 2 * GROWN[mark]} height={TILE + 2 * GROWN[mark]} />
                  </g>
                </g>
              ))
            )}
          </g>
        );
      })}
    </g>
  );
});

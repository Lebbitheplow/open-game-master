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
const CRACK = "/assets/props/marks/cracked-ground.webp";
const GROWN = { lever: 0, plate: -1, way: -1 } as const;

// One painted crack, turned and mirrored by its square so a whole floor about
// to go does not repeat itself.
function Crack({ index, width }: { index: number; width: number }) {
  const [col, row] = [index % width, Math.floor(index / width)];
  const at = (salt: number) => hashNoise(col, row, salt);
  const turn = Math.floor(at(81) * 4) * 90 + Math.round((at(82) - 0.5) * 24);
  return (
    <g className="board-part-crack" style={{ animationDelay: `${-Math.round(at(99) * 700)}ms` }}>
      <g transform={`translate(${(col + 0.5) * TILE} ${(row + 0.5) * TILE}) rotate(${turn}) scale(${at(83) < 0.5 ? -1 : 1} 1)`}>
        <HostSvgImage href={CRACK} x={-TILE / 2} y={-TILE / 2} width={TILE} height={TILE} />
      </g>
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

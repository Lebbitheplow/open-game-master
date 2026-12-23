"use client";

import { useId } from "react";
import { HostSvgImage } from "@/components/ui/HostSvgImage";
import { TILE } from "@/app/campaigns/[campaignId]/battleMapCells";
import { plankTile, spans, type MapGenre } from "@/lib/battlemap/plank-lay";

// Boards a moving part is made of, from the painted set's own planks and
// plates: a drawbridge that came down over the water, and the underside of a
// floor that flips (BoardShift.tsx). The ink line and the lit edge are the
// ones the painter gives the rest of the board (render/renderer.js).

export function PlankSquare({ genre, turned = false }: { genre: MapGenre; turned?: boolean }) {
  return <HostSvgImage href={plankTile(genre)} width={TILE} height={TILE} preserveAspectRatio="none" transform={turned ? `rotate(90 ${TILE / 2} ${TILE / 2})` : undefined} />;
}

export function BoardDecks({ decks, terrain, width, genre }: { decks: readonly number[]; terrain: string; width: number; genre: MapGenre }) {
  const id = useId();
  return (
    <>
      {spans(decks, terrain, width).map((span, k) => {
        const [x, y, w, h] = [span.x * TILE, span.y * TILE, span.width * TILE, span.height * TILE];
        return (
          <g key={`${span.x},${span.y}`} className="board-part-deck" data-part-deck="">
            <clipPath id={`${id}-${k}`}>
              {span.squares.map((index) => <rect key={index} x={(index % width) * TILE} y={Math.floor(index / width) * TILE} width={TILE} height={TILE} />)}
            </clipPath>
            <g clipPath={`url(#${id}-${k})`}>
              {span.squares.map((index) => (
                <g key={index} transform={`translate(${(index % width) * TILE} ${Math.floor(index / width) * TILE})`}>
                  <PlankSquare genre={genre} turned={span.across} />
                </g>
              ))}
              {/* The two long sides, where the deck ends over the drop. */}
              {(span.across ? [[x, y, w, 0], [x, y + h, w, 0]] : [[x, y, 0, h], [x + w, y, 0, h]]).map(([lx, ly, dx, dy], side) => (
                <g key={side}>
                  <path d={`M ${lx} ${ly} l ${dx} ${dy}`} stroke="#0d0b09" strokeWidth={3.4} />
                  <path d={`M ${lx + (dy ? (side ? -2.4 : 2.4) : 0)} ${ly + (dx ? (side ? -2.4 : 2.4) : 0)} l ${dx} ${dy}`} stroke="#fff3e0" strokeOpacity={0.35} strokeWidth={0.9} />
                </g>
              ))}
            </g>
          </g>
        );
      })}
    </>
  );
}

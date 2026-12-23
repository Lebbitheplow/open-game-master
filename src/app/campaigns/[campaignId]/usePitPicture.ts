"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { paintPits } from "@/lib/battlemap/render/painted";
import { mapSkinKey, type MapSkin } from "@/lib/battlemap/skins";
import { TERRAIN } from "@/lib/battlemap/types";
import { onPaintedMapsChange, paintedMapsOn } from "@/lib/painted-maps";

// The pits of a board, painted (src/lib/battlemap/render/pits.ts) apart from
// the ground, so a floor that opens shows the hole without waiting for the
// whole picture. `squares` are the ones it was painted for: the board can be a
// change ahead of it. "soon" while it is being painted, null where nothing is
// painted and the board draws its own (battleMapPit.tsx).
export type PitImage = { href: string; x: number; y: number; width: number; height: number; squares: ReadonlySet<number> };
export type PitLook = PitImage | "soon" | null;

export type PitBoard = { terrain: string; width: number; height: number; theme: string; skin?: MapSkin | null };

export function pitSquares(terrain: string): number[] {
  const out: number[] = [];
  for (let at = terrain.indexOf(TERRAIN.pit); at >= 0; at = terrain.indexOf(TERRAIN.pit, at + 1)) {
    out.push(at);
  }
  return out;
}

export function usePitPicture(board: PitBoard | null, genre: string | null | undefined, paused = false): PitLook {
  const [look, setLook] = useState<PitLook>("soon");
  const enabled = useSyncExternalStore(onPaintedMapsChange, paintedMapsOn, () => true);
  const has = Boolean(board?.terrain.includes(TERRAIN.pit));
  const skinKey = mapSkinKey(board?.skin);
  useEffect(() => {
    if (!board || !has || !enabled || paused) {
      return;
    }
    let cancelled = false;
    const squares = new Set(pitSquares(board.terrain));
    void paintPits({ ...board, genre, quality: window.matchMedia("(pointer: coarse)").matches ? "low" : "full" }).catch(() => null).then((picture) => {
      if (!cancelled) {
        setLook(picture ? { href: picture.canvas.toDataURL("image/webp", 0.92), x: picture.x, y: picture.y, width: picture.width, height: picture.height, squares } : null);
      }
    });
    return () => {
      cancelled = true;
    };
    // The view object changes every tick; the holes depend only on these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.terrain, board?.width, board?.height, board?.theme, has, enabled, paused, genre, skinKey]);
  return enabled ? look : null;
}

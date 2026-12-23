"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { paintCanvas, paintKey, releaseCanvas, type PaintQuality } from "@/lib/battlemap/render/painted";
import { mapSkinKey } from "@/lib/battlemap/skins";
import type { PlayerMapView } from "@/lib/battlemap/view";
import { onPaintedMapsChange, paintedMapsOn } from "@/lib/painted-maps";

function qualityNow(): PaintQuality | null {
  if (typeof window === "undefined" || !paintedMapsOn()) return null;
  const low = document.documentElement.dataset.effects === "low" || window.matchMedia("(pointer: coarse)").matches;
  return low ? "low" : "full";
}

// How long a new picture takes to rise over what was there, and how long the
// old one is kept at the most when nobody is there to see it rise.
const RISES_MS = 420;
const KEPT_MS = 5000;

type Picture = { mapId: string; canvas: HTMLCanvasElement };

// The painted picture for a board, as the canvas it was painted on, or null
// while it is being painted, when the map carries its own backdrop, or when
// painting is off. The board puts the canvas itself under its grid
// (BattleMapGrid.tsx), so a repaint costs the render and nothing more: no
// WebP encode, no object URL, no second decode. The previous picture stays
// up while a newly explored room is painted, so walking through a door never
// flashes the board back to flat tiles. Paused (an addon's view covers the
// board) nothing new is painted; a picture already painted stays, for when
// the board shows again.
export function usePaintedMap(view: PlayerMapView | null, genre: string | null | undefined, paused = false): HTMLCanvasElement | null {
  const [picture, setPicture] = useState<Picture | null>(null);
  // The device setting, so flipping it repaints or clears an open board at once.
  const enabled = useSyncExternalStore(onPaintedMapsChange, paintedMapsOn, () => true);
  const shown = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const mapId = view?.mapId ?? null;
  const terrain = view?.terrain ?? "";
  // The skin the DM chose for this map; a change repaints the board.
  const skinKey = mapSkinKey(view?.skin);
  const wanted = Boolean(view) && !view?.backdrop && enabled;

  useEffect(() => {
    if (!view || !wanted || paused) {
      return;
    }
    const quality = qualityNow();
    if (!quality) {
      return;
    }
    const request = { width: view.width, height: view.height, terrain, theme: view.theme, genre, seedKey: view.mapId, quality, skin: view.skin };
    const key = paintKey(request);
    if (shown.current?.key === key) {
      return;
    }
    let cancelled = false;
    // Off the critical path: the board is usable on its drawn tiles first.
    const timer = window.setTimeout(() => {
      void paintCanvas(request).then((next) => {
        if (cancelled || !next) {
          if (next) releaseCanvas(next);
          return;
        }
        // Dressed for the board's slot: stretched to it (the old <image> had
        // preserveAspectRatio none) and rising in the way the picture always has.
        next.style.display = "block";
        next.style.width = "100%";
        next.style.height = "100%";
        // One cell for the old picture and the new (BattleMapGrid.tsx).
        next.style.gridArea = "1 / 1";
        next.style.animation = `overlay-in ${RISES_MS}ms ease-out both`;
        // Named, so the picture can be told from the sky's particle canvas
        // (scripts/browser/scenarios/02-board-enlarged.mjs looks for it).
        next.dataset.paintedMap = "";
        const previous = shown.current;
        shown.current = { key, canvas: next };
        setPicture({ mapId: view.mapId, canvas: next });
        if (previous) {
          // The old picture lies under the new one (BattleMapGrid.tsx) until
          // that has risen: by the animation's own end, since on a busy
          // machine it starts late and a clock would bare the board between.
          const drop = () => {
            previous.canvas.remove();
            releaseCanvas(previous.canvas);
          };
          next.addEventListener("animationend", drop, { once: true });
          window.setTimeout(drop, KEPT_MS);
        }
      });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // The view object changes every tick; the picture depends only on these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapId, terrain, wanted, paused, genre, skinKey, view?.width, view?.height, view?.theme]);

  useEffect(
    () => () => {
      if (shown.current) releaseCanvas(shown.current.canvas);
      shown.current = null;
    },
    [mapId],
  );

  // A picture painted for another map is never shown over this one; the
  // board falls back to its drawn tiles until the new paint lands.
  return wanted && picture && picture.mapId === mapId ? picture.canvas : null;
}

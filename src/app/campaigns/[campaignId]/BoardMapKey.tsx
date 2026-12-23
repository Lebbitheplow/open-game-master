"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronUp, MapIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { TERRAIN } from "@/lib/battlemap/types";
import type { MapTheme } from "@/lib/battlemap/generate";
import { PALETTES } from "@/app/campaigns/[campaignId]/battleMapCells";
import { CanyonSwatch, type SwatchKind } from "@/app/campaigns/[campaignId]/battleMapCanyon";
import { BoardPits, PitCrop } from "@/app/campaigns/[campaignId]/battleMapPit";
import { usePitPicture } from "@/app/campaigns/[campaignId]/usePitPicture";
import type { MapSkin } from "@/lib/battlemap/skins";

// The map key: what the canyon's ground means, on the board itself
// (docs/mirror-canyon-audit-2026-12-13.md). A gorge, a floating slab, a pane
// of force and a mirror are new to most tables, and nothing on the board said
// which was which, for the players or the GM. It shows only on a board that
// has one of those kinds, one row per kind the viewer's own terrain holds
// (so it names nothing a player has not found), and it folds down to one
// small button whose state is kept on this device.

const OPEN_KEY = "odm.board.mapKey.closed";
const STORE_EVENT = "odm-board-map-key";

function subscribe(callback: () => void) {
  window.addEventListener(STORE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(STORE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

// "1" folded, "0" open, null when this device has not chosen.
function readChoice(): string | null {
  try {
    return window.localStorage.getItem(OPEN_KEY);
  } catch {
    return null;
  }
}

function writeOpen(open: boolean) {
  try {
    window.localStorage.setItem(OPEN_KEY, open ? "0" : "1");
  } catch {
    // Storage can be denied; the choice then lasts as long as the page.
  }
  window.dispatchEvent(new Event(STORE_EVENT));
}

// Narrower than this, the open card would cover much of the board.
const NARROW_PX = 640;

type KeyKind = SwatchKind | "pit";

const KINDS: ReadonlyArray<readonly [string, KeyKind]> = [
  [TERRAIN.pit, "pit"],
  [TERRAIN.chasm, "chasm"],
  [TERRAIN.platform, "platform"],
  [TERRAIN.unseenwall, "unseenwall"],
  [TERRAIN.mirrorwall, "mirrorwall"],
  [TERRAIN.mirrorpool, "mirrorpool"],
];

// The kinds a terrain holds, in the key's order.
export function mapKeyKinds(terrain: string, gm: boolean): KeyKind[] {
  const present = new Set<string>();
  for (let index = 0; index < terrain.length; index += 1) {
    present.add(terrain[index]);
  }
  const kinds = KINDS.filter(([ch]) => present.has(ch)).map(([, kind]) => kind);
  if (gm && (present.has(TERRAIN.platform) || present.has(TERRAIN.unseenwall))) {
    kinds.push("hidden");
  }
  return kinds;
}

// One square of pit in the middle of a floor, as this board shows it.
const PIT_SAMPLE = "....&....";

function PitSwatch({ theme, genre, skin }: { theme: MapTheme; genre: string | null | undefined; skin: MapSkin | null | undefined }) {
  const look = usePitPicture({ terrain: PIT_SAMPLE, width: 3, height: 3, theme, skin }, genre);
  return (
    <svg viewBox="0 0 32 32" className="board-map-key-swatch" aria-hidden="true" focusable="false">
      {look === "soon" ? null : look ? (
        <PitCrop look={look} index={PIT_SAMPLE.indexOf(TERRAIN.pit)} width={3} side={32} />
      ) : (
        <svg width={32} height={32} viewBox="32 32 32 32">
          <BoardPits look={null} pits={[PIT_SAMPLE.indexOf(TERRAIN.pit)]} terrain={PIT_SAMPLE} width={3} side={32} />
        </svg>
      )}
    </svg>
  );
}

export function BoardMapKey({ terrain, gm, theme, genre, skin, raised = false }: { terrain: string; gm: boolean; theme: MapTheme; genre?: string | null; skin?: MapSkin | null; raised?: boolean }) {
  const t = useT();
  const cardId = useId();
  const choice = useSyncExternalStore(subscribe, readChoice, () => null);
  // Until this device chooses, the key starts open on a board with room
  // round it, so a first look at a canyon explains it, and folded on a narrow
  // one (a phone, the side panel), where the open card would cover the map.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  const kinds = useMemo(() => mapKeyKinds(terrain, gm), [terrain, gm]);
  // The key may arrive in the middle of play, when a floor opens.
  const has = kinds.length > 0;
  useLayoutEffect(() => {
    const frame = rootRef.current?.parentElement;
    if (!frame) {
      return;
    }
    const measure = () => setNarrow(frame.clientWidth < NARROW_PX);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [has]);
  const open = choice === null ? !narrow : choice === "0";
  if (!has) {
    return null;
  }
  const palette = PALETTES[theme] ?? PALETTES.field;
  const rows: Record<KeyKind, { name: string; says: string }> = {
    pit: { name: t("Pit"), says: t("A hole 10 feet deep. Climbing down or out costs double.") },
    chasm: { name: t("Chasm"), says: t("A deep drop. Anyone who steps off falls.") },
    platform: { name: t("Platform"), says: t("Solid footing over the drop.") },
    unseenwall: { name: t("Unseen wall"), says: t("Blocks the way, not sight.") },
    mirrorwall: { name: t("Mirror"), says: t("Shows hidden platforms and walls it faces.") },
    mirrorpool: { name: t("Mirror pool"), says: t("Still water that works like a mirror.") },
    hidden: { name: t("Dashed and faded"), says: t("Hidden from players.") },
  };
  return (
    <div ref={rootRef} className={cn("board-map-key", raised && "board-map-key-raised")} data-open={open ? "" : undefined}>
      <div id={cardId} className="board-map-key-card" inert={!open}>
        <ul>
          {kinds.map((kind) => (
            <li key={kind}>
              {kind === "pit" ? <PitSwatch theme={theme} genre={genre} skin={skin} /> : <CanyonSwatch kind={kind} floor={palette.floor} wall={palette.wall} />}
              <span>
                <strong>{rows[kind].name}</strong>
                <span>{rows[kind].says}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={() => writeOpen(!open)}
        aria-expanded={open}
        aria-controls={cardId}
        aria-label={open ? t("Hide the map key") : t("Show the map key")}
        className="board-map-key-button motion-press"
      >
        <MapIcon className="size-3.5" aria-hidden="true" />
        <span className="font-display text-[10px] font-semibold uppercase tracking-[0.16em]">{t("Map key")}</span>
        <ChevronUp className="board-map-key-chevron size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import type { PartMark } from "@/app/campaigns/[campaignId]/partsDraw";
import { MovingPartsPanel, type PartsPanelLists } from "@/app/campaigns/[campaignId]/MovingPartsPanel";
import type { MovingPart } from "@/lib/battlemap/moving-parts";
import { PRESET_LABELS, padsNeeded, type PartPreset } from "@/lib/battlemap/moving-parts-presets";
import { addPart, dragSquares, partAt, pickSquares, wantsPads } from "@/lib/battlemap/part-edit-logic";
import type { XY } from "@/lib/battlemap/types";
import { useT } from "@/lib/locale";

// The moving-part tool of both map editors (docs live with the pieces:
// moving-parts.ts says what a part is, MovingPartsPanel.tsx what the GM
// chooses). Pick a kind, drag over the squares, tap the lever: three presses
// and it works. This holds what is in hand and turns a drag into an edit; the
// list goes to the server whole and comes back as it was kept.

export type PartDeed = "go" | "back" | "off" | "on";
export type PartPicking = "tiles" | "pads" | null;

const NONE: readonly MovingPart[] = [];

export function useMovingParts({
  parts = NONE,
  width,
  height,
  active,
  save,
  refuse,
  onDeed,
  lists,
}: {
  parts: readonly MovingPart[] | undefined;
  width: number;
  height: number;
  // The tool is in hand.
  active: boolean;
  save: (parts: MovingPart[]) => Promise<boolean>;
  // A sentence over the canvas, where the server's own refusals show.
  refuse: (text: string) => void;
  // Working one on the live board; the library has nobody to fall in.
  onDeed?: (partId: string, deed: PartDeed) => void;
  lists: PartsPanelLists;
}): { marks: PartMark[]; onPart: (from: XY, to: XY) => void; panel: ReactNode } {
  const t = useT();
  // What was just asked for, until the server has it.
  const [sent, setSent] = useState<readonly MovingPart[] | null>(null);
  const shown = sent ?? parts;
  const [heldId, setHeldId] = useState<string | null>(null);
  const [preset, setPreset] = useState<PartPreset | null>(null);
  const [mapId, setMapId] = useState("");
  const [picking, setPicking] = useState<PartPicking>(null);
  const held = shown.find((part) => part.id === heldId) ?? null;

  // One save at a time, in the order they were made, and the list in hand is
  // let go only by the last: an edit made while the one before was on its way
  // starts from it, not from what the server still had.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function keep(next: MovingPart[]) {
    setSent(next);
    const mine = queue.current.then(() => save(next)).finally(() => {
      if (queue.current === mine) {
        setSent(null);
      }
    });
    queue.current = mine;
  }

  function edit(id: string, patch: Partial<MovingPart>) {
    const before = shown.find((part) => part.id === id);
    if (!before) {
      return;
    }
    const after = { ...before, ...patch };
    keep(shown.map((part) => (part.id === id ? after : part)));
    // A part told to work by a lever wants to know where the lever is.
    if (patch.on && wantsPads(after)) {
      setPicking("pads");
    } else if (patch.on && padsNeeded(after.on) === "none") {
      setPicking(null);
    }
  }

  function hold(id: string | null) {
    setHeldId(id);
    setPreset(null);
    setPicking(null);
  }

  function onPart(from: XY, to: XY) {
    if (preset) {
      const way = lists.maps.find((map) => map.id === mapId);
      const made = addPart(
        shown,
        {
          preset,
          name: t(PRESET_LABELS[preset]),
          id: `part-${Date.now().toString(36)}`,
          tiles: dragSquares(from, to, width, height, false),
          ...(preset === "way" && way ? { set: { does: { kind: "map" as const, mapId: way.id, name: way.name } } } : {}),
        },
        width,
        height,
      );
      if ("error" in made) {
        refuse(
          made.error === "full"
            ? t("This map has as many moving parts as it can hold. Take one away first.")
            : made.error === "answer"
              ? t("Choose which map it leads to first.")
              : t("Drag over squares inside the map's border, 100 at the most."),
        );
        return;
      }
      setPreset(null);
      setHeldId(made.part.id);
      setPicking(wantsPads(made.part) ? "pads" : null);
      keep(made.parts);
      return;
    }
    if (held && picking) {
      const next = pickSquares(held[picking], dragSquares(from, to, width, height, picking === "pads"), width);
      if (picking === "tiles" && !next.length) {
        refuse(t("A moving part needs at least one square. Take the whole part away instead."));
        return;
      }
      edit(held.id, { [picking]: next });
      return;
    }
    hold(partAt(shown, to)?.id ?? null);
  }

  // The parts are drawn while the tool is in hand; on any other tool they
  // would be one more thing between the brush and the ground.
  const marks = useMemo(() => (active ? shown.map((part) => ({ part, held: part.id === heldId })) : []), [active, shown, heldId]);

  return {
    marks,
    onPart,
    panel: (
      <MovingPartsPanel
        parts={shown}
        held={held}
        preset={preset}
        picking={picking}
        mapId={mapId}
        lists={lists}
        onMap={setMapId}
        onPreset={(next) => {
          hold(null);
          setPreset(next);
        }}
        onHold={hold}
        onPicking={setPicking}
        onEdit={edit}
        onRemove={(id) => {
          hold(null);
          keep(shown.filter((part) => part.id !== id));
        }}
        onDeed={onDeed}
      />
    ),
  };
}

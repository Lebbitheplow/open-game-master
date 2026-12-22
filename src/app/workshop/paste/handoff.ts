"use client";

import type { PastePreview } from "@/lib/paste-import/paste";

// A pasted block read in one tool and made in another (a creature pasted
// in Homebrew is the Bestiary's): parked here while the workshop opens the
// other tool, whose panel takes it when asked to ("land-paste",
// src/lib/tours/prepare.ts). One at a time; taking it clears it.

let parked: PastePreview | null = null;

export function parkPaste(preview: PastePreview): void {
  parked = preview;
}

export function takePaste(kind: "bestiary" | "homebrew"): PastePreview | null {
  if (!parked) return null;
  const mine = (parked.kind === "monster") === (kind === "bestiary");
  if (!mine) return null;
  const taken = parked;
  parked = null;
  return taken;
}

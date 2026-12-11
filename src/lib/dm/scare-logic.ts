// The pop scare: a picture the Game Master asks to land on every screen at
// once, instead of waiting quietly under its passage. Pure, so
// scripts/test-pop-scare.mjs can hold the gates without a table.
//
// It is the ordinary scene picture with one flag on its request
// (ImageRequest.scare): the same queue paints it, the same boundary keeps
// things out of it, and it ends up under its passage like any other. Only
// the moment it arrives differs.

import type { StorySettings } from "../types.ts";

type Boundaries = "family" | "standard" | "mature";

// Whether this table plays scares at all. Off unless the table switched
// them on (a sudden full-screen picture is not something to meet by
// surprise, and can be a health matter), never without pictures, and never
// at a family table, whose pictures already leave horror out
// (safety-logic.ts boundaryNegativeTerms).
export function scaresOn(
  settings: Pick<StorySettings, "imageGenerationEnabled" | "popScares">,
  boundaries: Boundaries | undefined,
): boolean {
  return Boolean(settings.imageGenerationEnabled && settings.popScares && boundaries !== "family");
}

// A scare works once. A Game Master model handed a dramatic tool reaches
// for it every turn, and the third lunging face in five minutes is a
// nuisance, not a fright: one is let through, then none for this long. A
// scare asked for sooner is painted as an ordinary picture.
export const SCARE_COOLDOWN_MS = 10 * 60_000;

export function scareReady(lastAt: number | undefined, now: number): boolean {
  return lastAt === undefined || now - lastAt >= SCARE_COOLDOWN_MS;
}

// How long a scare stays a moment. One that reaches a screen later than
// this (a slow link, a tab woken from sleep) is history: the picture is
// under its passage and nothing jumps.
export const SCARE_FRESH_MS = 20_000;

export function scareFresh(at: number, now: number): boolean {
  return now - at >= 0 ? now - at <= SCARE_FRESH_MS : at - now <= SCARE_FRESH_MS;
}

// A scare that changes (two stills): the calm picture hangs under its
// passage at least this long before it turns, so it has been looked at. The
// edit usually takes longer than this by itself.
export const SWAP_DWELL_MS = 4_000;

// How long after the scare lands the passage's own picture is replaced by
// the frightening one: past the beat the overlay holds on the calm picture.
export const SWAP_SETTLE_MS = 1_500;

// What the edit is asked for: the same view, with the prompt's thing in it.
// The model is told what to keep, because left alone it redraws the scene.
export function swapPrompt(prompt: string): string {
  return `Keep this exact picture: the same view, framing, setting, light and style. Nothing already in it moves. Change only this: ${prompt}`;
}

// The sound a Game Master model's scare lands with when it named none: the
// sudden sound is half of the fright, and a model that set the flag and
// forgot the sound would otherwise land a silent picture. The close scream
// is loud from its first instant and over in a few seconds, as the picture
// is.
export const DEFAULT_SCARE_STING = "scream_close";

// The close scream is newer than the sound pack an app may already hold
// (the apps keep their pack across upgrades), and a sting with no file plays
// nothing. Where it is missing, the far scream it was cut from stands in.
export const FALLBACK_SCARE_STING = "scream";

export function defaultScareSting(installed: (cueId: string) => boolean): string {
  return installed(DEFAULT_SCARE_STING) ? DEFAULT_SCARE_STING : FALLBACK_SCARE_STING;
}

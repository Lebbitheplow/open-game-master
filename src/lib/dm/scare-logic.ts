// The pop scare: a picture that lands on every screen at once, instead of
// waiting quietly under its passage. Pure, so scripts/test-pop-scare.mjs can
// hold the gates without a table.
//
// It is the ordinary scene picture with one flag on its request
// (ImageRequest.scare): the same queue paints it, the same boundary keeps
// things out of it, and it ends up under its passage like any other. Only
// the moment it arrives differs.
//
// A Game Master model is never told about it. The picture tool it is shown
// is the same at every table, so a table that switched scares on pays not
// one token more on a local model's window (issue 1343). The server makes
// the scare from two calls the model already has: a picture, and a startling
// sting played with it in the same turn (catalog.ts AmbienceCue.startle). A person at the
// console ticks "Pop scare" on the Illustrate form instead, which no prompt
// carries.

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

// A scare works once. A Game Master that screams with a picture every few
// turns would make the third lunging face in five minutes a nuisance, not a
// fright: one is let through, then none for this long. A picture and a
// scream sooner are an ordinary picture and an ordinary sting.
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

// A scare that changes: where the backend can change a picture, the scene's
// last picture turns into the frightening one. The table has already looked
// at it, which is what makes the turn land. It must be of the place the
// party is at, or the turn is a cut to somewhere else, and recent, or nobody
// remembers it.
export const CALM_LOOKBACK = 8;

type Pictured = { createdAt: string; generatedImage?: { url: string } | null };

// The picture the scare turns from: the newest earlier passage with a
// picture, at most CALM_LOOKBACK passages back, told since the party came
// to the place it is at (`arrivedAt`, that place's last change; null when
// the table has no place). `earlier` is newest first.
export function calmPicture<T extends Pictured>(earlier: readonly T[], arrivedAt: string | null): T["generatedImage"] | null {
  for (const message of earlier.slice(0, CALM_LOOKBACK)) {
    if (message.generatedImage?.url) {
      return !arrivedAt || message.createdAt >= arrivedAt ? message.generatedImage : null;
    }
  }
  return null;
}

// How long after the scare lands the passage's own picture is replaced by
// the frightening one: past the beat the overlay holds on the calm picture.
export const SWAP_SETTLE_MS = 1_500;

// What the edit is asked for: the same view, with the prompt's thing in it.
// The model is told what to keep, because left alone it redraws the scene.
export function swapPrompt(prompt: string): string {
  return `Keep this exact picture: the same view, framing, setting, light and style. Nothing already in it moves. Change only this: ${prompt}`;
}

// What a ComfyUI turn repaints its region from (issue 1343): the scene
// picture's own prompt, which says who and what is in it, then the scare's
// words. A repaint reads a description, not an instruction. Told only the
// scare, it painted over the hero standing in the region and left his head
// on the lantern (the first table test); told the scene as well, it painted
// him again beside the thing rising from the water, in thirteen scenes of
// thirteen. A narrator's scare need not repeat the party.
export function repaintPrompt(scene: string, scare: string): string {
  const said = scene.trim().replace(/[\s.]+$/, "");
  return said ? `${said}. ${scare.trim()}` : scare.trim();
}

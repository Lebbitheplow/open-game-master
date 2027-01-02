// The sounds the app plays by itself, and what the table has just heard.
//
// The storyteller's model has a story to tell and forgets the sounds: in two
// full adventures (2026-12-28 and 2027-01-01) it played none. So the app
// plays what it knows happened: a potion drunk, coins paid, a trap sprung, a
// spell cast, and the blows of a fight with no board to draw them on.
//
// It also remembers the last few minutes of sounds, so the storyteller who
// asks for the fireball the app has just played does not play it again.
import { publishEphemeral } from "@/lib/events";
import { sameMoment } from "@/lib/ambience/sting-words-logic";
import type { Campaign } from "@/lib/db/campaigns";

type Heard = { cue: string; at: number; by: "app" | "gm" };

declare global {
  var __odmSoundsHeard: Map<string, Heard[]> | undefined;
}

// On globalThis so a route and a turn, bundled apart, share one memory.
const heardBy = (): Map<string, Heard[]> => (globalThis.__odmSoundsHeard ??= new Map());

const REMEMBER_MS = 15 * 60 * 1000;

// What a table hears is noted here whoever plays it: an effect on the board
// (fx.ts), a title card (scene-state.ts), a sound by itself (playSound).
export function noteSound(campaignId: string, cue: string, by: Heard["by"] = "app") {
  const now = Date.now();
  const kept = (heardBy().get(campaignId) ?? []).filter((entry) => now - entry.at < REMEMBER_MS).slice(-40);
  heardBy().set(campaignId, [...kept, { cue, at: now, by }]);
}

// Ephemeral by nature: a sting is only true while it is happening, so a
// client that reconnects a minute later must not be made to jump.
export function playSound(campaignId: string, cue: string, by: Heard["by"]) {
  noteSound(campaignId, cue, by);
  publishEphemeral(campaignId, "ambience_sting", { cue, at: Date.now() });
}

// Whether the app has played this moment since then.
export function appPlayed(campaignId: string, cue: string, since: number): boolean {
  return (heardBy().get(campaignId) ?? []).some((entry) => entry.by === "app" && entry.at >= since && sameMoment(entry.cue, cue));
}

// Four purses filled by one reward, or four victims of one trap, are one
// sound; the storyteller's own, asked for a moment before the thing was done,
// is not played twice either.
const ONCE_MS = 10_000;
const GM_FIRST_MS = 45_000;

// A thing the app knows happened, heard once. Silent where the table's sound
// is off, and where the GM sets it by hand ("Off leaves every change to the
// GM", GameSettingsGroups.tsx).
export function playMoment(campaign: Campaign, cue: string | null) {
  if (!cue || !campaign.gameSettings.ambienceEnabled || !campaign.gameSettings.ambienceAuto) {
    return;
  }
  const now = Date.now();
  const again = (heardBy().get(campaign.id) ?? []).some((entry) =>
    entry.by === "app" ? entry.cue === cue && now - entry.at < ONCE_MS : sameMoment(entry.cue, cue) && now - entry.at < GM_FIRST_MS,
  );
  if (!again) {
    playSound(campaign.id, cue, "app");
  }
}

// One blow's sound, once, however many it strikes in the same breath.
const SAME_BREATH_MS = 300;

export function playBlow(campaignId: string, cue: string) {
  const now = Date.now();
  if (!(heardBy().get(campaignId) ?? []).some((entry) => entry.by === "app" && entry.cue === cue && now - entry.at < SAME_BREATH_MS)) {
    playSound(campaignId, cue, "app");
  }
}

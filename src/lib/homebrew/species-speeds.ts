import type { MagicItemEffect } from "@/lib/srd/magic-items";

// A workshop species' flying, swimming and climbing speeds, and the ones an
// option of its player's choice gives (a winged lineage among others). A
// species could only store its walking speed, so an author wrote "You have a
// swimming speed of 30 feet." into a trait and hoped the board read the
// words. Each is now a speed picked as "equal to its walking speed" or a
// number of feet, held as the speed effect a magic item gives (SRD 5.1,
// Winged Boots: "a flying speed equal to your walking speed"), so the sheet,
// the board, the underwater rules and the fall read it where they read an
// item's (src/lib/srd/magic-items.ts itemSpeeds; src/lib/srd/workshop-effects.ts).
//
// Pure and light: the editor, the save and the table read the same answer.

export const SPEED_MODES = ["fly", "swim", "climb"] as const;
export type SpeedMode = (typeof SPEED_MODES)[number];
// Feet, or the walking speed, whatever it is after armor and size.
export type SpeciesSpeed = number | "walk";
export type SpeciesSpeeds = Partial<Record<SpeedMode, SpeciesSpeed>>;

// The feet a speed may be: a pixie's 10 to a roc's 120, in 5-foot steps.
export const SPEED_FEET = { min: 5, max: 120, step: 5 } as const;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function oneSpeed(raw: unknown): SpeciesSpeed | null {
  if (raw === "walk") return "walk";
  const feet = Number(raw);
  if (!Number.isFinite(feet) || feet <= 0) return null;
  return Math.min(SPEED_FEET.max, Math.max(SPEED_FEET.min, Math.round(feet / SPEED_FEET.step) * SPEED_FEET.step));
}

// The speeds a stored speed block holds besides walking: { walk: 30, fly:
// "walk", swim: 40 } gives fly and swim. A mode left out or zero is none.
export function readSpeciesSpeeds(raw: unknown): SpeciesSpeeds {
  if (!isRecord(raw)) return {};
  const out: SpeciesSpeeds = {};
  for (const mode of SPEED_MODES) {
    const speed = oneSpeed(raw[mode]);
    if (speed !== null) out[mode] = speed;
  }
  return out;
}

// The effects that give them, as a magic item's speed effect is written.
export function speedEffectsOf(speeds: SpeciesSpeeds): MagicItemEffect[] {
  return SPEED_MODES.flatMap((mode) => {
    const feet = speeds[mode];
    return feet === undefined ? [] : [{ kind: "speed" as const, mode, feet }];
  });
}

export function speciesSpeedEffects(raw: unknown): MagicItemEffect[] {
  return speedEffectsOf(readSpeciesSpeeds(raw));
}

// Each option of a player's choice that gives speeds, by the record its pick
// writes on the sheet ("Lineage (Skyborn)", src/lib/content/species-variants.ts),
// read by its shape: the save checked it.
export function variantSpeedEffects(raw: unknown): Array<{ record: string; effects: MagicItemEffect[] }> {
  if (!isRecord(raw) || typeof raw.label !== "string" || !Array.isArray(raw.options)) return [];
  const label = raw.label.trim();
  return raw.options.flatMap((option) => {
    if (!isRecord(option) || typeof option.name !== "string") return [];
    const effects = speciesSpeedEffects(option.speeds);
    return effects.length ? [{ record: `${label} (${option.name.trim()})`, effects }] : [];
  });
}

const MODE_WORDS: Record<SpeedMode, string> = { fly: "flies", swim: "swims", climb: "climbs" };

// "flies at its walking speed, swims 40 ft.", or "" for none.
export function speedWords(speeds: SpeciesSpeeds): string {
  return SPEED_MODES.flatMap((mode) => {
    const feet = speeds[mode];
    return feet === undefined ? [] : [`${MODE_WORDS[mode]} ${feet === "walk" ? "at its walking speed" : `${feet} ft.`}`];
  }).join(", ");
}

// An option's speeds checked for the save: each "walk" or feet from 5 to 120.
export function checkSpeedsOf(raw: unknown, where: string): { speeds?: SpeciesSpeeds } | { error: string } {
  if (raw == null) return {};
  if (!isRecord(raw)) return { error: `${where}: its speeds are flying, swimming and climbing, each its walking speed or a number of feet.` };
  const out: SpeciesSpeeds = {};
  for (const [mode, value] of Object.entries(raw)) {
    if (!(SPEED_MODES as readonly string[]).includes(mode)) {
      return { error: `${where}: "${mode}" is not a speed; a species flies, swims or climbs besides walking.` };
    }
    if (value == null || value === "" || value === 0) continue;
    const feet = Number(value);
    if (value !== "walk" && (!Number.isFinite(feet) || feet < SPEED_FEET.min || feet > SPEED_FEET.max)) {
      return { error: `${where}: a speed is its walking speed or ${SPEED_FEET.min} to ${SPEED_FEET.max} feet, not "${String(value)}".` };
    }
    out[mode as SpeedMode] = value === "walk" ? "walk" : (oneSpeed(feet) as number);
  }
  return Object.keys(out).length ? { speeds: out } : {};
}

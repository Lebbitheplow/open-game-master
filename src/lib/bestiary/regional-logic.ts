import { isValidExpression } from "@/lib/dice";

// Regional effects: what a great creature's presence does to the land
// around its home (poisoned springs, vermin swarming, fog that never
// lifts). The books print them as their own section beside the lair's
// actions, and they are not fight rules: they hold while the creature
// lives, and fade after it dies. Kept on the stat block so a copy, a bundle
// and a pack carry them; the world reads them (src/lib/db/regional-marks.ts).
//
// Pure: the field's checks and the readers for the printed section.

export const MAX_REGIONAL = 6;
export const REGIONAL_LINE_MAX = 400;
// The fading the books print for their dragons ("fade over the course of
// 1d10 days"), used when a block says nothing of its own.
export const DEFAULT_FADE = "1d10";

export type RegionalEffects = {
  effects: string[];
  // Days the effects take to fade after the creature dies, as dice; "0" for
  // effects that end the moment it does.
  fadeDays: string;
};

function line(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, REGIONAL_LINE_MAX) : "";
}

// A fade a person typed or a book printed, as dice the table can roll.
export function fadeDice(raw: unknown): string {
  const value = typeof raw === "number" && Number.isFinite(raw) ? String(Math.max(0, Math.round(raw))) : String(raw ?? "").replace(/\s+/g, "").toLowerCase();
  if (value === "0") {
    return "0";
  }
  return value && isValidExpression(value) && /d|^\d+$/.test(value) ? value.slice(0, 20) : DEFAULT_FADE;
}

export function normalizeRegional(raw: unknown): RegionalEffects | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const source = raw as Record<string, unknown>;
  const effects = [...new Set((Array.isArray(source.effects) ? source.effects : []).map(line).filter(Boolean))].slice(0, MAX_REGIONAL);
  return effects.length ? { effects, fadeDays: fadeDice(source.fadeDays) } : undefined;
}

// "these effects fade over the course of 1d10 days", "end immediately",
// "dissipate over 2d4 days": the dice, else the default. Null when the text
// says nothing of an ending.
export function fadeIn(text: string): string | null {
  if (/\b(?:end|fade|vanish|dissipate|cease)s?\s+(?:immediately|at once|instantly)\b/i.test(text)) {
    return "0";
  }
  const dice = /\b(?:fade|end|dissipate|vanish|recede|disappear|cease)s?\b[^.]*?\b(\d+d\d+|\d+)\s+days?\b/i.exec(text);
  return dice ? fadeDice(dice[1]) : null;
}

// The effects in a printed section: its list items, else its sentences that
// are neither the lead-in ("... one or more of the following effects:") nor
// the ending. A book with no list still keeps its effects.
export function regionalFromSection(section: string): RegionalEffects | undefined {
  const lines = section
    .split(/\n+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const bullets = lines.filter((entry) => /^[-*\u2022]\s+/.test(entry)).map((entry) => entry.replace(/^[-*\u2022]\s+/, ""));
  const ending = lines.find((entry) => fadeIn(entry) !== null && /\bdies?\b|\bdeath\b|\bdestroyed\b/i.test(entry)) ?? "";
  const effects = bullets.length
    ? bullets
    : lines.filter((entry) => entry !== ending && !/:\s*$/.test(entry) && !/^#+\s/.test(entry));
  return normalizeRegional({ effects, fadeDays: fadeIn(ending) ?? DEFAULT_FADE });
}

// A pack row's lore with a "Regional Effects" heading (Tome of Beasts prints
// nineteen), read as the section under it.
export function regionalEffectsOf(lore: string): RegionalEffects | undefined {
  const heading = /#+\s*Regional Effects\s*\n/i.exec(lore);
  if (!heading) {
    return undefined;
  }
  return regionalFromSection(lore.slice(heading.index + heading[0].length).split(/\n#+\s/)[0]);
}

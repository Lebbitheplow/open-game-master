// The Level Up add-on's own words for what a creature carries: two tracks of
// seven levels, fatigue and strife, and two conditions SRD 5.1 does not have,
// rattled and doomed (issue #1586). A table that plays SRD 5.1 switches them
// on in its own settings (gameSettings.levelUp), and everything the SRD
// prints stays the SRD's: exhaustion is still exhaustion.
//
// Kept on a creature as ordinary conditions ("fatigue 3"), as a monster's
// exhaustion is, so every engine that reads conditions reads them too
// (src/lib/srd/level-up-conditions.ts holds what each does).
//
// Switched off, nothing is deleted: the database keeps the rows and hands
// out a list without them (shownConditions), and a write to a creature
// carries them along untouched (keptDormant). So no prompt, chip or roll
// meets them, and switching on again brings back what was there.
//
// Pure and database-free.

import { textKey } from "@/lib/language/text-logic";

export const LEVEL_TRACKS = ["fatigue", "strife"] as const;
export type LevelTrack = (typeof LEVEL_TRACKS)[number];

export const TRACK_MAX = 7;

// Stored with their brackets, so that a table without the add-on whose GM
// calls a hero "rattled" or "doomed" keeps the story condition it always had.
export const RATTLED = "rattled (no reactions)";
export const DOOMED = "doomed (to die)";

// textKey drops brackets, so a stored name is compared by its key.
const RATTLED_KEY = textKey(RATTLED);
const DOOMED_KEY = textKey(DOOMED);
const TRACK_NAME = /^(fatigue|strife) ([1-7])$/;

// The track and level a stored condition is, or null.
export function trackOf(condition: string): { track: LevelTrack; level: number } | null {
  const found = TRACK_NAME.exec(textKey(condition));
  return found ? { track: found[1] as LevelTrack, level: Number(found[2]) } : null;
}

// Whether a stored condition belongs to the add-on.
export function isLevelUpCondition(condition: string): boolean {
  const name = textKey(condition);
  return name === RATTLED_KEY || name === DOOMED_KEY || TRACK_NAME.test(name);
}

// A quick look at the stored text, so that a sheet with nothing of the
// add-on's on it (every sheet at most tables) asks the database nothing more.
export function mayHoldLevelUp(storedConditions: string): boolean {
  return /fatigue|strife|rattled|doomed/.test(storedConditions);
}

// The track a tool's word names ("fatigue", "Strife 2", "a level of
// fatigue", "fatigued"), and the level it asks for when it gives one.
export function namedTrack(raw: string): { track: LevelTrack; level?: number } | null {
  const found = /^(?:(?:a|one) level of )?(fatigued?|strife)(?: (?:level )?([1-7]))?$/.exec(textKey(raw));
  if (!found) {
    return null;
  }
  return {
    track: found[1] === "strife" ? "strife" : "fatigue",
    ...(found[2] ? { level: Number(found[2]) } : {}),
  };
}

// The add-on's stored name for a plain word, or null: "rattled" is the
// add-on's condition at a table that plays it.
export function levelUpName(raw: string): string | null {
  const name = textKey(raw);
  if (name === "rattled" || name === RATTLED_KEY) {
    return RATTLED;
  }
  return name === "doomed" || name === DOOMED_KEY ? DOOMED : null;
}

export function trackLevel(conditions: readonly string[], track: LevelTrack): number {
  return conditions.reduce((most, entry) => {
    const held = trackOf(entry);
    return held?.track === track ? Math.max(most, held.level) : most;
  }, 0);
}

// The list with this track at `level`, in the place it had, 0 taking it off.
// One entry a track: the level is the whole of what it does.
export function withTrackLevel(conditions: readonly string[], track: LevelTrack, level: number): string[] {
  const next = Math.max(0, Math.min(TRACK_MAX, Math.round(level)));
  const name = `${track} ${next}`;
  const out: string[] = [];
  let placed = next === 0;
  for (const entry of conditions) {
    if (trackOf(entry)?.track !== track) {
      out.push(entry);
    } else if (!placed) {
      out.push(name);
      placed = true;
    }
  }
  return placed ? out : [...out, name];
}

// One level off each track, as a long rest and coming back from the dead
// take, or null when there is nothing to take.
export function tracksEased(conditions: readonly string[]): { conditions: string[]; eased: Array<{ track: LevelTrack; level: number }> } | null {
  let next = [...conditions];
  const eased: Array<{ track: LevelTrack; level: number }> = [];
  for (const track of LEVEL_TRACKS) {
    const level = trackLevel(next, track);
    if (level > 0) {
      next = withTrackLevel(next, track, level - 1);
      eased.push({ track, level: level - 1 });
    }
  }
  return eased.length ? { conditions: next, eased } : null;
}

type Meta = Record<string, unknown>;

// What a table without the add-on is shown of a stored list.
export function shownConditions<M extends Meta>(conditions: string[], meta: M): { conditions: string[]; meta: M } {
  const hidden = conditions.filter(isLevelUpCondition);
  if (!hidden.length) {
    return { conditions, meta };
  }
  return {
    conditions: conditions.filter((entry) => !isLevelUpCondition(entry)),
    meta: Object.fromEntries(Object.entries(meta).filter(([name]) => !isLevelUpCondition(name))) as M,
  };
}

// A write at a table without the add-on, with what the row already held of
// it carried along. The writer read a list without them and cannot have
// meant to take them off. One the writer does name (an undo putting back a
// list from before the switch) is the newer word and stands, and so is one
// the write it takes back had laid (`undone`, that write's own list): kept,
// a level undone while the add-on was off came back with the switch.
export function keptDormant<M extends Meta>(
  written: { conditions: string[]; meta: M },
  stored: { conditions: string[]; meta: Meta },
  undone: readonly string[] = [],
): { conditions: string[]; meta: M } {
  const identity = (entry: string) => trackOf(entry)?.track ?? textKey(entry);
  const named = new Set([...written.conditions, ...undone].filter(isLevelUpCondition).map(identity));
  const dormant = stored.conditions.filter((entry) => isLevelUpCondition(entry) && !named.has(identity(entry)));
  if (!dormant.length) {
    return written;
  }
  const meta: Meta = { ...written.meta };
  for (const entry of dormant) {
    if (stored.meta[entry] !== undefined) {
      meta[entry] = stored.meta[entry];
    }
  }
  return { conditions: [...written.conditions, ...dormant], meta: meta as M };
}

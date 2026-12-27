// The light of a Light cantrip or a Continual Flame, kept on the sheet of the
// one who carries it.
//
// The casting used to be written to the caster's token on the battle map and
// nowhere else (zone-cast.ts lightTheCaster): cast out of a fight it lit
// nothing the engine could see, so a check by sight beside it still read
// "stands in darkness" (arc run 2026-12-26, #18, F137), and cast in a fight
// it went out with the board though the spell lasts an hour. While it burns
// the caster's sheet carries this condition, counted down by the same clocks
// as any other, and every reader of a carried light (light-timers.ts) reads
// it: a check off the board, the token as a new board is laid.
//
// Pure: no database.
import { isConditionNamed } from "@/lib/srd/feature-names";

export const SPELL_LIGHT = "shedding light";

type Lit = { conditions?: readonly string[] };
type Light = { radius: number; dim: number; minutes: number };

export function shedsSpellLight(sheet: Lit): boolean {
  return (sheet.conditions ?? []).some((entry) => isConditionNamed(entry, SPELL_LIGHT));
}

// Bright light 20 feet and dim 20 more (SRD 5.1, Light), in tiles. No minutes
// of its own: the condition's count is its hour, so no torch record burns.
export const SPELL_LIGHT_SHED: Light = { radius: 4, dim: 8, minutes: 0 };

// The light a character carries with the spell's counted: the spell's when
// it is at least as bright, so a torch in the pack is not lit beside it.
export function withSpellLight<T extends Light>(sheet: Lit, carried: T): T | Light {
  return shedsSpellLight(sheet) && carried.radius <= SPELL_LIGHT_SHED.radius ? SPELL_LIGHT_SHED : carried;
}

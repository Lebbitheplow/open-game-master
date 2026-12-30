// The board's token menu (TokenHud.tsx) asks the same questions the Hand's
// cards ask before it composes a sentence: may this character act at all
// (canAct), is the action or the Attack action still there (spendAction,
// spendAttack), can they cast in this state (casterStateProblem), and do they
// hold a spell. A refused sigil carries the engine's sentence instead of
// filling the box with an action the engine will refuse.
//
// Pure; scripts/test-hand-engine.mjs drives it.
import { casterStateProblem } from "@/lib/dm/cast-rules";
import { effectiveSpeed } from "@/lib/dm/condition-logic";
import { castRefusalLine } from "@/lib/battlemap/cast-refusal-words";
import { translate, type Locale } from "@/lib/messages-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { attackGate, attacksAllowed, costGate, standingGate, type Gate, type HandTurn } from "@/lib/battlemap/hand-core";
import { spellNames } from "@/lib/battlemap/hand-spell-names";
import { turnFromEncounter, type FloorView } from "@/lib/battlemap/hand-table";
import { thirstingBladeAttacks } from "@/lib/srd/pact-weapon";
import { autoLoaderOpen } from "@/lib/srd/genre-b-steampunk-attacks";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export type HudGateId = "attack" | "cast" | "dodge" | "dash" | "disengage" | "help";

const first = (...gates: Gate[]): string | null => gates.find((gate) => gate !== null)?.reason ?? null;

export function hudGates(sheet: CharacterSheet, turn: HandTurn, t: T = enT): Record<HudGateId, string | null> {
  const action = (name: string, shown: string) => first(standingGate(sheet, turn, "action", t), costGate("action", turn, sheet, name, t, shown));
  const casting = casterStateProblem(sheet);
  return {
    attack: first(standingGate(sheet, turn, "attack", t), attackGate(turn, attacksAllowed(sheet, turn) + autoLoaderOpen(sheet, null, turn.marks ?? []), sheet, { pact: thirstingBladeAttacks(sheet) > 0 }, t)),
    cast: spellNames(sheet).length
      ? first(standingGate(sheet, turn, "cast", t), casting ? { reason: castRefusalLine(casting.error, t, (t as { locale?: Locale }).locale ?? "en"), spent: false } : null)
      : t("{name} has no spells to cast.", { name: sheet.name }),
    dodge: action("Dodge", t("Dodge")),
    dash:
      action("Dash", t("Dash")) ??
      (effectiveSpeed(sheet.conditions, sheet.speed) === 0 ? t("Your speed is 0, so a Dash goes nowhere.") : null),
    disengage: action("Disengage", t("Disengage")),
    help: action("Help", t("Help")),
  };
}

// The gates for the board's own player, read from the encounter the way the
// Hand reads it (hand-table.ts turnFromEncounter).
export function boardHudGates(
  sheet: CharacterSheet,
  encounter: Parameters<typeof turnFromEncounter>[0],
  floor: FloorView,
  t: T = enT,
): Record<HudGateId, string | null> {
  return hudGates(sheet, turnFromEncounter(encounter, sheet, floor), t);
}

// The rest of a declaration one entry stands for. Flurry of Blows is two
// strikes and Eldritch Blast at 5th level two beams, bought together, and a
// call that named one of them left the others unthrown: the GM told a whole
// flurry on one roll, and a warlock's card threw one beam of two (arc run
// 2026-12-28, #47 and #48). So the entries a call leaves out are made at the
// creature the last one aimed at, by whoever calls: the model, a player's card,
// an agent program, a person running the table.
//
// They are kept back when they are the player's to place (leftToPlayer), and
// when the creature is down before the last of them: the answer then says how
// many are left.
import { calledNames } from "@/lib/dm/encounter-logic";
import { spellEngineName, spellMechanicsFor } from "@/lib/content";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import type { AttackFeatureKind } from "@/lib/dm/action-parts-logic";
import { openAreaCast } from "@/lib/dm/area-casting";
import { foesStanding } from "@/lib/dm/combatant";
import { holdsRow } from "@/lib/dm/mt-mr-turn";
import { playerLinesSinceDm } from "@/lib/dm/player-lines";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { attacksAllowedFor, budgetFor } from "@/lib/dm/turn-budget";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { authoredFlurryStrikes } from "@/lib/srd/authored-economy";
import { conditionTurnShape } from "@/lib/srd/condition-effects";

// The entry a copy was made from, by its place in the call (0 the first): kept
// on the part while it waits and on its answer, so a reader of the call's
// parts knows which creature it was aimed at (action-parts-logic.ts splitParts).
export const COPY_OF = "copyOf";

// What a player chooses for one attack, and what is spent on it: no copy
// chooses it again. What holds for every strike of the flurry (its Open Hand
// rider) and every beam goes with each.
const FOR_ONE = new Set(["approach", "charged", "stunningStrike", "luck", "useInspiration", "strokeOfLuck", "smite", "maneuver", "hurlThroughHell", "rapidStrike", "overchannel", "secondTargetEnemyId", "endTurn"]);

type Part = Record<string, unknown>;

// What a part belongs to that holds several attacks: the flurry, or the spell.
type Several = { key: string; name: string; unit: "strike" | "attack roll"; left: number };

function severalOf(campaign: Campaign, sheet: CharacterSheet, part: Part, kind: AttackFeatureKind | null): Several | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return null;
  }
  if (kind === "flurry") {
    const left = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions))?.flurryStrikes ?? 0;
    return { key: "flurry", name: "Flurry of Blows", unit: "strike", left };
  }
  if (typeof part.spell !== "string") {
    return null;
  }
  const authors = spellAuthorsFor(campaign);
  const name = spellEngineName(part.spell, authors);
  return spellMechanicsFor({ spell: part.spell, userIds: authors })?.mech.attacks ? { key: `spell ${textKey(name)}`, name, unit: "attack roll", left: openAreaCast(encounter, sheet.id, name)?.left ?? 0 } : null;
}

// Whether the player's own words name a standing foe none of these parts aims
// at: the rest are then the player's to place, not the server's.
function namesAnother(campaign: Campaign, sheetId: string, aimed: ReadonlySet<unknown>): boolean {
  const encounter = getActiveEncounter(campaign.id);
  const lines = playerLinesSinceDm(campaign.id).filter((line) => line.characterId === sheetId);
  return Boolean(encounter && lines.length && foesStanding(campaign.id, encounter).some((foe) => !aimed.has(foe.id) && lines.some((line) => calledNames(foe.name).some((name) => containsPhrase(line.content, name)))));
}

// Open Hand's push sends the creature 15 feet off, out of the monk's reach: on
// the first strike it cost the second. So where another strike of the flurry
// is to follow at the same creature, the push waits for the last of them.
export function pushWaits(campaign: Campaign, sheet: CharacterSheet, parts: readonly Part[], at: number, kindOf: (part: Part) => AttackFeatureKind | null): boolean {
  const part = parts[at];
  if (part.openHand !== "push" || kindOf(part) !== "flurry") {
    return false;
  }
  const later = parts.slice(at + 1).filter((entry) => kindOf(entry) === "flurry");
  if (later.length || part[COPY_OF] !== undefined) {
    return later.some((entry) => entry.targetEnemyId === part.targetEnemyId);
  }
  const open = severalOf(campaign, sheet, part, "flurry")?.left ?? 0;
  return (open || (authoredFlurryStrikes(sheet) ?? 2)) > 1 && !leftToPlayer(campaign, sheet, parts, "flurry");
}

// The strikes and rolls a call leaves out are the player's to place: they
// named a creature it has not aimed at, or their flurry strikes can heal
// instead (Flurry of Healing), and they say which of them do.
function leftToPlayer(campaign: Campaign, sheet: CharacterSheet, parts: readonly Part[], key: string): boolean {
  return (key === "flurry" && holdsRow(sheet, "monk::Hand of Healing") !== null) || namesAnother(campaign, sheet.id, new Set(parts.map((entry) => entry.targetEnemyId)));
}

// The copies to make once `parts[at]` has been made: none while a later part
// is of the same flurry or casting: it says where they go.
// `from` is the place in the call of the first of `parts` (those queued behind
// a roll are the call's later ones).
export function restOf(campaign: Campaign, sheet: CharacterSheet, parts: readonly Part[], at: number, from: number, kindOf: (part: Part) => AttackFeatureKind | null): Part[] {
  const part = parts[at];
  const several = part[COPY_OF] === undefined ? severalOf(campaign, sheet, part, kindOf(part)) : null;
  if (!several?.left) {
    return [];
  }
  if (parts.slice(at + 1).some((later) => severalOf(campaign, sheet, later, kindOf(later))?.key === several.key)) {
    return [];
  }
  if (leftToPlayer(campaign, sheet, parts, several.key)) {
    return [];
  }
  const copy = Object.fromEntries(Object.entries(part).filter(([key]) => !FOR_ONE.has(key)));
  return Array.from({ length: several.left }, () => ({ ...copy, [COPY_OF]: from + at }));
}

// What the call's flurry and castings still hold once it is done, or null.
export function restLine(campaign: Campaign, sheet: CharacterSheet, parts: readonly Part[], kindOf: (part: Part) => AttackFeatureKind | null): string | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !foesStanding(campaign.id, encounter).length) {
    return null;
  }
  const found = new Map<string, Several>();
  for (const part of parts) {
    const several = severalOf(campaign, sheet, part, kindOf(part));
    if (several?.left) {
      found.set(several.key, several);
    }
  }
  const lines = [...found.values()].map(
    ({ key, name, unit, left }) =>
      `${left} ${name} ${unit}${left === 1 ? "" : "s"} paid for and not yet made: one entry each with ${key === "flurry" ? `feature "${name}"` : `spell "${name}"`}, at a creature still standing.`,
  );
  return lines.length ? lines.join(" ") : null;
}

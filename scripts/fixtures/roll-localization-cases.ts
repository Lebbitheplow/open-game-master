import skills from "../../src/lib/srd/skills.json";
import type { StoredRoll } from "../../src/lib/db/rolls";

export const HERO_NAME = "Искра Лесная";
export const TARGET_NAME = "Капитан Ива";
export const OUTCOME_CASES = [
  { id: "success", face: 12, dc: 13, success: true },
  { id: "failure", face: 6, dc: 13, success: false },
  { id: "natural20", face: 20, dc: 13, success: true },
  { id: "natural1", face: 1, dc: 13, success: false },
  // Ability checks and ordinary saving throws use the server's outcome,
  // including these cases where it differs from the face's highlight.
  { id: "natural20-failure", face: 20, dc: 30, success: false },
  { id: "natural1-success", face: 1, dc: 5, success: true },
  { id: "unjudged", face: 12, dc: null, success: null },
  { id: "hidden", face: 12, dc: 13, success: true },
] as const;

export type RollCase = {
  id: string;
  variant: string;
  skill?: string;
  ability?: string;
  authored?: boolean;
  roll: StoredRoll & { hidden?: boolean };
};

function makeCase(id: string, kind: StoredRoll["kind"], detail: string, outcome: (typeof OUTCOME_CASES)[number]): RollCase {
  const face = outcome.face;
  const total = face + 5;
  const roll: RollCase["roll"] = {
    parts: null,
    id: `${id}-${outcome.id}`, campaignId: "roll-localization", characterId: "hero",
    requestedBy: "dm", kind, detail, expression: "1d20+5", advantage: "none", dc: outcome.dc,
    total, success: outcome.success, visibility: "public", messageId: null, targetEnemyId: null,
    applied: true, attacker: kind === "attack" || kind === "damage" ? { kind: "sheet", id: "hero", name: HERO_NAME } : null,
    createdAt: "2025-01-01T00:00:00Z",
    breakdown: { expression: "1d20+5", total, natural: face,
      ...(face === 20 ? { crit: "nat20" as const } : face === 1 ? { crit: "nat1" as const } : {}),
      terms: [{ kind: "dice", sign: 1, count: 1, sides: 20, dice: [{ sides: 20, value: face, kept: true }], subtotal: face }, { kind: "modifier", sign: 1, value: 5 }] },
    ...(outcome.id === "hidden" ? { hidden: true } : {}),
  };
  return { id: roll.id, variant: outcome.id, roll };
}

export const ROLL_CASES: RollCase[] = [
  ...skills.skills.flatMap(skill => OUTCOME_CASES.map(outcome => ({ ...makeCase(skill.id, "skill_check", `${HERO_NAME}: ${skill.id} toward ${TARGET_NAME}`, outcome), skill: skill.id }))),
  ...["str", "dex", "con", "int", "wis", "cha"].flatMap(ability => (["ability_check", "saving_throw"] as const).flatMap(kind => OUTCOME_CASES.map(outcome => ({ ...makeCase(`${kind}-${ability}`, kind, `${HERO_NAME}: ${ability.toUpperCase()} ${kind === "saving_throw" ? "save" : "check"}`, outcome), ability })))),
  ...OUTCOME_CASES.filter(outcome => !["natural20-failure", "natural1-success"].includes(outcome.id)).map(outcome => makeCase("attack", "attack", `Longsword vs ${TARGET_NAME}`, outcome)),
  ...OUTCOME_CASES.filter(outcome => ["unjudged", "hidden"].includes(outcome.id)).map(outcome => {
    const row = makeCase("damage", "damage", `Longsword vs ${TARGET_NAME}`, outcome);
    row.roll.expression = "1d8+3"; row.roll.total = 7; row.roll.dc = null; row.roll.success = null;
    row.roll.breakdown = { expression: "1d8+3", total: 7, terms: [{ kind: "dice", sign: 1, count: 1, sides: 8, dice: [{ sides: 8, value: 4, kept: true }], subtotal: 4 }, { kind: "modifier", sign: 1, value: 3 }] };
    return row;
  }),
  ...(["initiative", "custom"] as const).flatMap(kind => OUTCOME_CASES.filter(outcome => ["natural20", "natural1", "unjudged"].includes(outcome.id)).map(outcome => {
    const row = makeCase(kind, kind, kind === "custom" ? "My authored check vs Captain_Name" : "initiative", outcome);
    row.roll.dc = null; row.roll.success = null;
    return { ...row, ...(kind === "custom" ? { authored: true } : {}) };
  })),
  ...OUTCOME_CASES.filter(outcome => ["success", "failure", "natural20", "natural1"].includes(outcome.id)).map(outcome => makeCase("death", "saving_throw", "death", outcome)),
];

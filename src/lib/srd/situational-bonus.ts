import { isValidExpression } from "@/lib/dice";
import { textKey } from "@/lib/language/text-logic";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { heldFeatureEffects, type EffectHolder } from "@/lib/srd/workshop-effects";

// A bonus that applies only when something holds (research report "Feature
// actions composed from engine primitives": "ask at roll time"). An author
// gives a feature or a magic item "+2 to attack rolls when charging", and the
// engine asks whoever rolls whether it holds as the roll happens, with one
// tap, instead of the author writing a rule for it: on the card a thrown roll
// waits on (after-roll-logic.ts, the same card Lucky and Bardic Inspiration
// use) for an attack, a save or a check, and for its damage on the hit; and
// on the card a hit on its holder deals (hand-react.ts) for its AC, as Shield
// answers a hit. It is asked only where it can change what happens: a roll
// that already succeeds, or a hit it cannot turn, asks nothing.
//
// Stored as a standing effect of the feature or the item (kind "situational",
// magic-items.ts MagicItemEffect), so the workshop's "Always on" block holds
// it and the table reads it where it reads the rest. Pure and client-safe.

export const SITUATIONAL_APPLIES = ["attack", "damage", "save", "check", "ac"] as const;
export type SituationalApplies = (typeof SITUATIONAL_APPLIES)[number];
export type SituationalBonus = Extract<MagicItemEffect, { kind: "situational" }>;

// The after-roll card's id for these (after-roll-table.ts), and how many a
// roll may take.
export const SITUATIONAL_ID = "situational";
// The name use_reaction takes an AC bonus's answer by (src/lib/dm/situational-ac.ts).
export const SITUATIONAL_AC = "Situational AC";
export const WHEN_MAX = 80;

// What authors most often mean, offered as picks; any words are kept.
export const SITUATIONAL_WHEN_PICKS = [
  "attacking a creature that has not acted yet this fight",
  "you moved at least 20 feet straight toward the target this turn",
  "an ally stands within 5 feet of the target",
  "you are below half your hit points",
  "you are in dim light or darkness",
  "the target is frightened of you",
  "you are wielding a weapon in each hand",
  "you are mounted",
  "the target is larger than you",
  "you can see the creature attacking you",
  "the target is prone",
  "the target is below half its hit points",
] as const;

// The conditions the engine reads off the table itself, by the words of the
// picks above: for a sheet the storyteller plays, a bonus on one of these is
// applied when it holds and left when it does not, asking nobody
// (src/lib/dm/situational-auto.ts). Any other words are a person's call: the
// player's, or the GM's for a sheet nobody at the table plays.
export const SITUATIONAL_CHECKS = {
  "an ally stands within 5 feet of the target": "ally_near_target",
  "you are below half your hit points": "self_bloodied",
  "the target is frightened of you": "target_frightened",
  "the target is prone": "target_prone",
  "the target is below half its hit points": "target_bloodied",
} as const;
export type SituationalCheck = (typeof SITUATIONAL_CHECKS)[keyof typeof SITUATIONAL_CHECKS];
const CHECK_KEYS = new Map<string, SituationalCheck>(Object.entries(SITUATIONAL_CHECKS).map(([words, check]) => [textKey(words), check]));

export function situationalCheckOf(when: string): SituationalCheck | null {
  return CHECK_KEYS.get(textKey(when)) ?? null;
}

// Whether a check holds, from what the engine knows of the roll: the roller's
// hit points, the target's conditions and hit points, and whether an ally of
// the roller stands within 5 feet of it (read by the caller off the board).
// A check about the target with no target known does not hold.
export type SituationalScene = {
  self: { currentHp: number; maxHp: number; id: string };
  target?: { currentHp: number; maxHp: number; conditions: readonly string[]; conditionMeta?: Record<string, unknown> } | null;
  allyNearTarget?: boolean;
};
export function situationalHolds(check: SituationalCheck, scene: SituationalScene): boolean {
  const target = scene.target ?? null;
  const has = (condition: string) => Boolean(target?.conditions.some((entry) => entry.toLowerCase() === condition));
  switch (check) {
    case "self_bloodied":
      return scene.self.currentHp * 2 < scene.self.maxHp;
    case "target_bloodied":
      return Boolean(target) && target!.currentHp * 2 < target!.maxHp;
    case "target_prone":
      return has("prone");
    case "target_frightened": {
      // Of the roller: a fear another laid names its source.
      const source = (target?.conditionMeta?.frightened as { source?: unknown } | undefined)?.source;
      return has("frightened") && (source === undefined || source === scene.self.id);
    }
    case "ally_near_target":
      return Boolean(target) && scene.allyNearTarget === true;
  }
}

// "2" or "1d4": a flat bonus from 1 to 10, or one or two dice of a d12 or less.
export function checkSituationalAmount(raw: unknown): string | null {
  const said = String(raw ?? "").replace(/\s+/g, "").toLowerCase();
  if (/^\d{1,2}$/.test(said)) {
    const value = Number(said);
    return value >= 1 && value <= 10 ? String(value) : null;
  }
  const dice = /^([12])d(4|6|8|10|12)$/.exec(said);
  return dice && isValidExpression(said) ? said : null;
}

export function checkSituational(raw: unknown): SituationalBonus | null {
  const source = (raw ?? {}) as Record<string, unknown>;
  const applies = (SITUATIONAL_APPLIES as readonly string[]).includes(String(source.applies)) ? (source.applies as SituationalApplies) : null;
  const amount = checkSituationalAmount(source.amount);
  const when = String(source.when ?? "").replace(/\s+/g, " ").trim().slice(0, WHEN_MAX);
  // An AC bonus is a number: it is weighed against a hit already rolled.
  if (!applies || !amount || when.length < 3 || (applies === "ac" && !/^\d+$/.test(amount))) return null;
  return { kind: "situational", applies, amount, when };
}

const APPLIES_WORDS: Record<SituationalApplies, string> = {
  attack: "attack rolls",
  damage: "damage",
  save: "saving throws",
  check: "ability checks",
  ac: "AC",
};

export function describeSituational(bonus: SituationalBonus): string {
  return `+${bonus.amount} to ${APPLIES_WORDS[bonus.applies]} when ${bonus.when} (asked at the roll)`;
}

// ---- held ----

export type HeldSituational = { key: string; source: string; bonus: SituationalBonus };

type Holder = EffectHolder & {
  equipment?: ReadonlyArray<{ name: string; equipped?: boolean; attuned?: boolean; gear?: { magic?: { requiresAttunement?: boolean; effects?: readonly MagicItemEffect[] } } | null }>;
};

// The key a pick on the card names, within the 40 letters a tool's variant
// holds: the source's first words, what it adds to, and a hash of the whole,
// so two of one feature stay apart.
function keyOf(source: string, bonus: SituationalBonus): string {
  let hash = 0x811c9dc5;
  for (const char of textKey(`${source} ${bonus.applies} ${bonus.amount} ${bonus.when}`)) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193);
  }
  const slug = textKey(source).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20);
  return `${slug}-${bonus.applies}-${((hash >>> 0) % 36 ** 6).toString(36)}`;
}

// Every situational bonus the character holds: its workshop features' and
// its equipped magic items' (attuned, when they ask for it).
export function heldSituational(holder: Holder): HeldSituational[] {
  const out: HeldSituational[] = [];
  const take = (source: string, effects: readonly MagicItemEffect[]) => {
    for (const effect of effects) {
      if (effect.kind !== "situational") continue;
      const key = keyOf(source, effect);
      if (!out.some((entry) => entry.key === key)) out.push({ key, source, bonus: effect });
    }
  };
  for (const held of heldFeatureEffects(holder)) take(held.name, held.effects);
  for (const row of holder.equipment ?? []) {
    const magic = row.gear?.magic;
    if (!magic?.effects?.length || row.equipped !== true || (magic.requiresAttunement && row.attuned !== true)) continue;
    take(row.name, magic.effects);
  }
  return out;
}

// ---- asked at the roll ----

export type SituationalOption = { id: typeof SITUATIONAL_ID; pick: string; label: string; note: string };

const most = (amount: string) => {
  const dice = /^(\d)d(\d+)$/.exec(amount);
  return dice ? Number(dice[1]) * Number(dice[2]) : Number(amount);
};

// The bonuses a thrown roll may still take, asked on its card. `short`: how
// far the roll falls short of its target, null for a roll with no known
// target (a check with no DC asks). A bonus that cannot reach it is not asked;
// one already taken is not asked again (`taken`: picks spent on this roll).
// `unchecked`: only the bonuses whose condition the engine cannot read, the
// ones a GM settles for a sheet the storyteller plays.
export function situationalOptions(
  held: readonly HeldSituational[],
  roll: { kind: "attack" | "save" | "check" | "damage"; short: number | null; taken: readonly string[]; unchecked?: boolean },
): SituationalOption[] {
  return held
    .filter((entry) => entry.bonus.applies === roll.kind && !roll.taken.includes(entry.key))
    .filter((entry) => !roll.unchecked || !situationalCheckOf(entry.bonus.when))
    .filter((entry) => roll.kind === "damage" || roll.short === null || (roll.short > 0 && most(entry.bonus.amount) >= roll.short))
    .map((entry) => ({
      id: SITUATIONAL_ID,
      pick: entry.key,
      label: `${entry.bonus.when}? +${entry.bonus.amount}`,
      note: `${entry.source}: +${entry.bonus.amount} to ${APPLIES_WORDS[entry.bonus.applies]} when ${entry.bonus.when}. Take it only if that holds now.`,
    }));
}

export const takenKey = (pick: string) => `${SITUATIONAL_ID}:${pick}`;
export const takenPicks = (spent: readonly string[] | undefined) => (spent ?? []).flatMap((entry) => (entry.startsWith(`${SITUATIONAL_ID}:`) ? [entry.slice(SITUATIONAL_ID.length + 1)] : []));

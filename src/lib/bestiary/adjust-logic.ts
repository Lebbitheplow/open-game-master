import { applyTheme, swapDamage, THEME_IDS, type Theme } from "@/lib/bestiary/adjust-themes-logic";
import { CR_TABLE, crRowIndex, damagePerRound, deriveCr } from "@/lib/bestiary/derive-cr";
import { DRAGON_COLORS } from "@/lib/bestiary/half-dragon";
import { DAMAGE_TYPES } from "@/lib/bestiary/kit";
import { MAX_TRAITS, type MonsterDraft } from "@/lib/bestiary/monster-draft";
import { scaleAttackDamage, scaleDice, scaleLine, shiftDc, shiftHit } from "@/lib/bestiary/scale-dice-logic";
import type { EnemyAttack, SaveAbility } from "@/lib/bestiary/statblock";
import { legendaryProfile } from "@/lib/dm/legendary-logic";
import { xpForCr } from "@/lib/srd/encounter-math";
import { averageOf } from "@/lib/srd/odds";

// The quick changes the bestiary's Adjust panel offers: a damage type played
// as another, a theme, a part in the fight (a minion, an elite, a boss) and
// a challenge rating. Together they are a recipe, and a recipe is always
// laid over the creature as it was before any of them (origin-logic.ts), so
// going from CR 5 to 8 and back gives the creature it started as instead of
// one worn down by rounding. What comes out is an ordinary draft. Pure.

export const ROLE_IDS = ["minion", "elite", "boss"] as const;
export type RoleId = (typeof ROLE_IDS)[number];

export type AdjustRecipe = {
  damage?: { from: string; to: string };
  theme?: Theme;
  role?: RoleId;
  // The rating asked for. Left out, the rating moves as far as the other
  // changes move the numbers.
  cr?: number;
};

export function isPlainRecipe(recipe: AdjustRecipe): boolean {
  return !recipe.damage && !recipe.theme && !recipe.role && recipe.cr === undefined;
}

// A recipe from a client or a stored row, kept to what this can lay.
export function normalizeRecipe(raw: unknown): AdjustRecipe {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: AdjustRecipe = {};
  const damage = (source.damage ?? {}) as Record<string, unknown>;
  const known = (value: unknown) => DAMAGE_TYPES.find((type) => type === value);
  const from = known(damage.from);
  const to = known(damage.to);
  if (from && to && from !== to) {
    out.damage = { from, to };
  }
  const theme = (source.theme ?? {}) as Record<string, unknown>;
  const id = THEME_IDS.find((entry) => entry === theme.id);
  if (id) {
    const color = DRAGON_COLORS.find((entry) => entry === theme.color);
    out.theme = id === "half-dragon" ? { id, color: color ?? DRAGON_COLORS[0] } : { id };
  }
  const role = ROLE_IDS.find((entry) => entry === source.role);
  if (role) {
    out.role = role;
  }
  if (typeof source.cr === "number" && Number.isFinite(source.cr)) {
    out.cr = CR_TABLE[crRowIndex(source.cr)].cr;
  }
  return out;
}

// What a creature of each rating has in the published SRD 5.1 bestiary: the
// median hit points and damage a round of its 322 creatures, smoothed where
// a rating has only one or two. The DMG's own table (derive-cr.ts) is what a
// rating is worth and asks for far more hit points at low ratings than any
// published creature has, so a goblin scaled by it became a wall: this is
// the shape a scaled creature should keep.
const TYPICAL: ReadonlyArray<{ hp: number; damage: number; ac: number; hit: number }> = [
  [3, 1.5, 11, 2], [9, 4, 12, 4], [13, 5.5, 12, 4], [22, 8, 12, 4], [28, 10, 12, 4],
  [45, 13, 13, 5], [60, 17, 14, 5], [78, 22, 14, 5], [95, 28, 15, 6], [112, 33, 15, 7],
  [127, 38, 16, 7], [140, 43, 16, 8], [155, 47, 17, 9], [165, 51, 17, 9], [174, 54, 17, 10],
  [182, 57, 18, 10], [190, 60, 18, 11], [198, 62, 18, 11], [210, 65, 19, 12], [225, 68, 19, 12],
  [245, 72, 19, 13], [257, 75, 19, 13], [272, 79, 19, 14], [300, 84, 20, 14], [350, 88, 21, 15],
  [410, 91, 21, 16], [470, 95, 22, 16], [530, 100, 22, 17], [555, 102, 22, 17], [580, 103, 23, 18],
  [605, 105, 23, 18], [630, 106, 24, 18], [653, 107, 24, 19], [676, 108, 25, 19],
].map(([hp, damage, ac, hit]) => ({ hp, damage, ac, hit }));

type Shift = {
  hp: number;
  damage: number;
  ac: number;
  // Attack bonus, save DCs, saving throws and trained skills.
  bonus: number;
};

const clampTo = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

// The numbers nested in what a hit or an ability does besides its dice: a
// save's DC, the DC to break a grapple, damage of its own.
function shiftEffect<T>(value: T, shift: Shift): T {
  if (Array.isArray(value)) {
    return value.map((entry) => shiftEffect(entry, shift)) as T;
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => {
      if ((key === "dc" || key === "escapeDc") && typeof entry === "number") return [key, shiftDc(entry, shift.bonus)];
      if (key === "damage" && typeof entry === "string") return [key, scaleDice(entry, shift.damage)];
      return [key, shiftEffect(entry, shift)];
    }),
  ) as T;
}

function shiftAttack(attack: EnemyAttack, shift: Shift): EnemyAttack {
  return {
    ...scaleAttackDamage(attack, shift.damage),
    toHit: shiftHit(attack.toHit, shift.bonus),
    ...(attack.onHit ? { onHit: shiftEffect(attack.onHit, shift) } : {}),
    ...(attack.alternatives ? { alternatives: attack.alternatives.map((entry) => scaleAttackDamage(entry, shift.damage)) } : {}),
  };
}

function shiftBlock(draft: MonsterDraft, shift: Shift): MonsterDraft {
  const stats = draft.stats;
  const line = (text: string) => scaleLine(text, shift.damage, shift.bonus);
  const saves = stats.saveMods ? (Object.fromEntries(Object.entries(stats.saveMods).map(([ability, mod]) => [ability, clampTo(mod + shift.bonus, -5, 20)])) as Record<SaveAbility, number>) : undefined;
  const printed = stats.printed;
  const entries = <T extends { desc: string }>(rows: T[]) => rows.map((row) => ({ ...row, desc: line(row.desc) }));
  const casting = stats.spellcasting;
  return {
    ...draft,
    stats: {
      ...stats,
      ac: clampTo(stats.ac + shift.ac, 5, 30),
      maxHp: clampTo(stats.maxHp * shift.hp, 1, 2000),
      ...(saves ? { saveMods: saves } : {}),
      attacks: stats.attacks.map((attack) => shiftAttack(attack, shift)),
      ...(stats.legendaryAttacks ? { legendaryAttacks: stats.legendaryAttacks.map((attack) => shiftAttack(attack, shift)) } : {}),
      ...(stats.specials ? { specials: stats.specials.map((ability) => shiftEffect(ability, shift)) } : {}),
      ...(casting
        ? {
            spellcasting: {
              ...casting,
              ...(casting.dc ? { dc: shiftDc(casting.dc, shift.bonus) } : {}),
              ...(casting.attack !== undefined ? { attack: shiftHit(casting.attack, shift.bonus) } : {}),
            },
          }
        : {}),
      ...(stats.regeneration ? { regeneration: { ...stats.regeneration, amount: clampTo(stats.regeneration.amount * shift.hp, 1, 200) } } : {}),
      ...(stats.skills ? { skills: Object.fromEntries(Object.entries(stats.skills).map(([skill, mod]) => [skill, clampTo(mod + shift.bonus, -5, 20)])) } : {}),
      traits: stats.traits.map(line),
      ...(stats.fullTraits ? { fullTraits: stats.fullTraits.map(line) } : {}),
      ...(stats.fullLegendary ? { fullLegendary: stats.fullLegendary.map(line) } : {}),
      ...(stats.lairOptions ? { lairOptions: stats.lairOptions.map(line) } : {}),
      // The fights read some rules from the printed lines (a swallow's acid),
      // so they follow; the book's own words stay on the origin.
      ...(printed
        ? {
            printed: {
              ...printed,
              traits: entries(printed.traits),
              actions: entries(printed.actions),
              ...(printed.bonus ? { bonus: entries(printed.bonus) } : {}),
              reactions: entries(printed.reactions),
              legendary: entries(printed.legendary),
            },
          }
        : {}),
    },
    extraDamagePerRound: clampTo(draft.extraDamagePerRound * shift.damage, 0, 400),
  };
}

// ---- a part in the fight ----

const ROLES: Record<RoleId, Shift> = {
  minion: { hp: 0.25, damage: 0.75, ac: -1, bonus: -1 },
  elite: { hp: 2, damage: 1.15, ac: 0, bonus: 1 },
  boss: { hp: 2.5, damage: 1.15, ac: 1, bonus: 1 },
};
const BOSS_ACTIONS = 2;

function applyRole(draft: MonsterDraft, role: RoleId): MonsterDraft {
  const shifted = shiftBlock(draft, ROLES[role]);
  // One that is legendary already has its own way to act out of turn.
  if (role !== "boss" || legendaryProfile(draft.stats)) {
    return shifted;
  }
  const stats = shifted.stats;
  const swings = stats.attacks.filter((attack) => !attack.bonusAction);
  const best = swings.length ? swings.reduce((top, attack) => (averageOf(attack.damage) > averageOf(top.damage) ? attack : top)) : null;
  const bare = best ? best.name.replace(/\s*\([^)]*\)/g, "").trim() : "";
  const lines = [
    "Legendary Resistance (3/Day): If the creature fails a saving throw, it can choose to succeed instead.",
    ...(best
      ? [
          `Legendary actions: The creature can take ${BOSS_ACTIONS} legendary actions a round.`,
          `Legendary action: ${bare} Attack. The creature makes one ${bare.toLowerCase()} attack.`,
        ]
      : []),
  ];
  return {
    ...shifted,
    stats: { ...stats, traits: [...stats.traits, ...lines].slice(0, MAX_TRAITS) },
    // The rating counts the attacks of its own turn; these come on top.
    extraDamagePerRound: best ? clampTo(shifted.extraDamagePerRound + averageOf(best.damage) * BOSS_ACTIONS, 0, 400) : shifted.extraDamagePerRound,
  };
}

// ---- a rating ----

// How far off the two ratings may drift before the scaling is nudged: the
// rating is worked out in whole rows, so a row either way is rounding.
const DRIFT = 1;

const derivedRow = (draft: MonsterDraft) => crRowIndex(deriveCr(draft.stats, { extraDamagePerRound: draft.extraDamagePerRound }).cr);

function scaleToRow(draft: MonsterDraft, fromRow: number, toRow: number): MonsterDraft {
  if (fromRow === toRow) {
    return draft;
  }
  const from = TYPICAL[fromRow];
  const to = TYPICAL[toRow];
  const wanted = derivedRow(draft) + (toRow - fromRow);
  const at = (push: number) =>
    shiftBlock(draft, {
      hp: (to.hp / from.hp) * push,
      damage: (to.damage / from.damage) * push,
      ac: to.ac - from.ac,
      bonus: to.hit - from.hit,
    });
  let best = at(1);
  let off = derivedRow(best) - wanted;
  // Hit points and damage are pushed together, so a glass cannon stays one.
  for (let step = 1; step <= 10 && Math.abs(off) > DRIFT; step += 1) {
    const next = at(off < 0 ? 1 + step * 0.07 : 1 - step * 0.05);
    const nextOff = derivedRow(next) - wanted;
    if (Math.abs(nextOff) < Math.abs(off)) {
      best = next;
      off = nextOff;
    }
  }
  return best;
}

// How often a creature is hit and how often it hits belong to its rating.
// What a part in the fight adds (a boss's extra attacks and hit points) is
// paid for out of its hit points and damage, never out of those: a boss
// brought down to its rating whole rows at a time came out easier to hit and
// worse at hitting than a plain creature of the same rating (AC 12 and +2 at
// challenge 7, where the plain one had AC 15 and +6).
//
// `leastHp`: hit points it never pays below, a plain creature's of the rating.
export function payInToughness(draft: MonsterDraft, row: number, leastHp = 1): MonsterDraft {
  const held = leastHp / draft.stats.maxHp;
  let best = held > 1 ? shiftBlock(draft, { hp: held, damage: 1, ac: 0, bonus: 0 }) : draft;
  const over = derivedRow(best) > row;
  let off = derivedRow(best) - row;
  for (let step = 1; step <= 30 && off !== 0; step += 1) {
    const push = over ? 1 - step * 0.025 : 1 + step * 0.05;
    const next = shiftBlock(draft, { hp: Math.max(held, push), damage: push, ac: 0, bonus: 0 });
    const nextOff = derivedRow(next) - row;
    if (Math.abs(nextOff) < Math.abs(off)) {
      best = next;
      off = nextOff;
    }
  }
  return best;
}

// The Armor Class, the attack bonus and the save DC a creature made from
// nothing has at least at its rating: the published creatures' own, and a
// boss's or an elite's a step over them. A minion is meant to be less.
export function atItsRating(draft: MonsterDraft, cr: number, role?: RoleId): MonsterDraft {
  if (role === "minion") {
    return draft;
  }
  const typical = TYPICAL[crRowIndex(cr)];
  const step = role ? ROLES[role] : { ac: 0, bonus: 0 };
  const hit = typical.hit + step.bonus;
  const dc = CR_TABLE[crRowIndex(cr)].saveDc + step.bonus;
  const stats = draft.stats;
  // Its two best saves are ones it is trained in: a published creature's best
  // is +5 at challenge 5 and +13 at 20, where a made one's stood at +3 and +5.
  const saves = stats.saveMods ? { ...stats.saveMods } : null;
  if (saves) {
    const order: SaveAbility[] = ["con", "wis", "str", "cha", "dex", "int"];
    for (const ability of order.sort((a, b) => saves[b] - saves[a]).slice(0, 2)) {
      saves[ability] = Math.max(saves[ability], Math.round(3 + cr * 0.45) + step.bonus);
    }
  }
  return {
    ...draft,
    stats: {
      ...stats,
      ...(saves ? { saveMods: saves } : {}),
      ac: Math.max(stats.ac, typical.ac + step.ac),
      attacks: stats.attacks.map((attack) => ({
        ...attack,
        toHit: Math.max(attack.toHit, hit),
        ...(attack.onHit?.dc ? { onHit: { ...attack.onHit, dc: Math.max(attack.onHit.dc, dc) } } : {}),
      })),
    },
  };
}

// ---- the whole recipe ----

export function applyRecipe(original: MonsterDraft, recipe: AdjustRecipe): MonsterDraft {
  if (isPlainRecipe(recipe)) {
    return original;
  }
  let draft = original;
  if (recipe.damage) draft = swapDamage(draft, recipe.damage.from, recipe.damage.to);
  if (recipe.theme) draft = applyTheme(draft, recipe.theme);
  // A boss or an elite asked for at a rating is a plain creature of that
  // rating first, and the part it plays is laid over it (payInToughness).
  const lead = recipe.role && recipe.role !== "minion" && recipe.cr !== undefined ? recipe.role : null;
  if (recipe.role && !lead) draft = applyRole(draft, recipe.role);
  const stated = crRowIndex(original.stats.cr);
  const settled = Math.min(CR_TABLE.length - 1, Math.max(0, stated + derivedRow(draft) - derivedRow(original)));
  const row = recipe.cr === undefined ? settled : crRowIndex(recipe.cr);
  draft = scaleToRow(draft, settled, row);
  if (lead) draft = payInToughness(applyRole(draft, lead), derivedRow(draft), draft.stats.maxHp);
  const cr = row === stated ? original.stats.cr : CR_TABLE[row].cr;
  return { ...draft, stats: { ...draft.stats, cr, xp: cr === original.stats.cr ? original.stats.xp : xpForCr(cr) } };
}

// The few numbers the panel shows before and after.
export type AdjustGlance = { cr: number; ac: number; maxHp: number; toHit: number | null; perRound: number };

export function glanceOf(draft: MonsterDraft): AdjustGlance {
  const damage = damagePerRound(draft.stats, draft.extraDamagePerRound);
  return {
    cr: draft.stats.cr,
    ac: draft.stats.ac,
    maxHp: draft.stats.maxHp,
    toHit: draft.stats.attacks.length ? damage.attackBonus : null,
    perRound: Math.round(damage.perRound),
  };
}

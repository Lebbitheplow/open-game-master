import { rollExpression, type DieRng } from "@/lib/dice";
import { plannedSwings } from "@/lib/dm/enemy-profile";
import { critDamageExpression } from "@/lib/dm/encounter-logic";
import { damageAdjust } from "@/lib/dm/damage-logic";
import { averageOf } from "@/lib/srd/odds";
import type { EncounterVerdict } from "@/lib/srd/encounter-math";
import type { EnemyAttack } from "@/lib/bestiary/statblock";
import { phaseShift } from "@/lib/bestiary/phase-logic";
import { foeKit, type FoeKit, type HeroAttack, type HeroKit, type HeroSpell } from "@/lib/workshop/fight-sim-kit-logic";

// The workshop's fight simulator: a prepared fight played out many times by
// the rules, with no model and no table (the workshop's Test fight sheet).
//
// The XP budget (src/lib/srd/encounter-math.ts) says what a roster costs,
// and the workbench's forecast (src/lib/dm/encounter-workbench.ts) what it
// does on average to a baseline party. Neither says how often this party,
// with these sheets, loses someone: a fight's danger is in its spread, a
// crit on the wizard in round one, and only playing it shows that. Each
// fight rolls initiative, attacks, saves, damage and death saves with the
// engine's own dice grammar, and plays both sides with plain tactics a
// table would recognise:
//
// - the heroes focus the weakest foe still standing, pick up a fallen
//   friend before anything else, spend a slot when the spell beats what
//   they can do for free and the fight is not already won, and use Second
//   Wind, Rage, Action Surge and Lay on Hands when they matter;
// - the foes press whoever they are fighting, reach the front line first,
//   leave the fallen where they lie, and use a breath or other limited
//   blow whenever it is ready.
//
// It plays no movement, cover, reactions, conditions, concentration or
// spells that neither deal damage nor heal, so a real party, which uses
// all of those, usually does a little better than this one; the readout
// says so under its numbers (FightSimReadout.tsx).
//
// Pure: no database, and every die from the rng it is handed, so a seed
// plays the same fights every time.

// What a raging barbarian resists (SRD 5.1, Rage), in the words a stat
// block's resistances are written in.
const RAGE_RESISTS = "bludgeoning, piercing, slashing";

// A fight still going after this many rounds is called a stalemate (a foe
// nobody in the party can hurt, a party that only heals).
const ROUND_CAP = 30;

type Hero = HeroKit & { downs: number; dead: boolean; stable: boolean; saves3: { ok: number; fail: number }; raging: boolean; spent: number };
type Foe = FoeKit & { ready: Set<string>; usesLeft: Map<string, number>; target: string | null };

export type FightOutcome = {
  result: "won" | "lost" | "stalemate";
  rounds: number;
  heroes: Array<{ id: string; downs: number; dead: boolean; hp: number }>;
  slotsSpent: number;
};

const d20 = (die: DieRng) => die(20);

function roll(expression: string, die: DieRng): number {
  try {
    return Math.max(0, rollExpression(expression, die).total);
  } catch {
    return Math.max(0, Math.round(averageOf(expression)));
  }
}

const hitChance = (toHit: number, ac: number) => Math.min(0.95, Math.max(0.05, (21 - (ac - toHit)) / 20));

// The chance a save is failed: no natural 20 or 1 rule on a save.
const failChance = (dc: number, mod: number) => Math.min(1, Math.max(0, (dc - mod - 1) / 20));

function attackValue(attack: { toHit: number; damage: string }, ac: number): number {
  return hitChance(attack.toHit, ac) * averageOf(attack.damage) + 0.05 * averageOf(attack.damage);
}

function spellValue(spell: HeroSpell, foe: Foe): number {
  const average = averageOf(spell.damage);
  if (spell.resolve === "attack") return attackValue(spell, foe.ac);
  if (spell.resolve === "auto") return average;
  const fail = failChance(spell.dc, foe.saves[spell.save]);
  return fail * average + (1 - fail) * (spell.halfOnSave ? average / 2 : 0);
}

const standing = <T extends { hp: number }>(list: T[]) => list.filter((entry) => entry.hp > 0);

function weakest(foes: Foe[]): Foe | null {
  return standing(foes).sort((a, b) => a.hp - b.hp)[0] ?? null;
}

// ---- damage both ways ----

function hurtFoe(foe: Foe, amount: number, type: string, magical: boolean, spell = false) {
  const adjusted = damageAdjust(amount, type, foe.resist, foe.immune, foe.vulnerable, { magical: magical || spell, spell }).amount;
  foe.hp -= adjusted;
  enterPhases(foe);
}

// A blow that crosses a phase's line switches the block, as the table's
// damage code does (src/lib/dm/enemy-phase.ts): from here it fights with the
// phase's armour, attacks and defences, stands again on a fresh pool where
// the phase gives one, and what the phase brings is ready. Without this a
// boss with a second form was played as its first alone, and the readout
// called the fight easier than it is.
function enterPhases(foe: Foe) {
  const shift = phaseShift(foe.stats, { currentHp: Math.max(0, foe.hp), maxHp: foe.maxHp, dropped: foe.hp <= 0 });
  if (!shift) return;
  const next = foeKit(foe.id, foe.name, shift.stats);
  const had = new Set(foe.specials.map((special) => special.name));
  const brought = new Set(shift.entered.flatMap((phase) => (phase.specials ?? []).map((special) => special.name)));
  // Its place in the order and whom it is pressing are the fight's, not the block's.
  Object.assign(foe, next, { initiative: foe.initiative, maxHp: shift.maxHp, hp: shift.currentHp });
  for (const special of next.specials) {
    if (had.has(special.name) && !brought.has(special.name)) continue;
    foe.ready.add(special.name);
    foe.usesLeft.set(special.name, special.uses);
  }
}

function hurtHero(hero: Hero, amount: number, type: string, crit: boolean) {
  if (hero.dead) return;
  // Rage's resistance, read by the engine's own damage rule.
  let damage = hero.raging ? damageAdjust(amount, type, RAGE_RESISTS, "", "").amount : amount;
  if (hero.hp <= 0) {
    // A foe that strikes a fallen hero: a failed death save, two on a crit.
    hero.saves3.fail += crit ? 2 : 1;
    if (hero.saves3.fail >= 3) hero.dead = true;
    return;
  }
  const absorbed = Math.min(hero.tempHp, damage);
  hero.tempHp -= absorbed;
  damage -= absorbed;
  hero.hp -= damage;
  if (hero.hp <= 0) {
    // Massive damage: what is left over after 0 reaches the hit point maximum.
    if (-hero.hp >= hero.maxHp) hero.dead = true;
    hero.hp = 0;
    hero.downs += 1;
    hero.stable = false;
    hero.raging = false;
    hero.saves3 = { ok: 0, fail: 0 };
  }
}

function heal(hero: Hero, amount: number) {
  if (hero.dead) return;
  hero.hp = Math.min(hero.maxHp, Math.max(0, hero.hp) + amount);
  hero.saves3 = { ok: 0, fail: 0 };
  hero.stable = false;
}

// ---- a hero's turn ----

function swingWeapon(hero: Hero, attack: HeroAttack, foes: Foe[], die: DieRng, sneak: { open: boolean }) {
  const target = weakest(foes);
  if (!target) return;
  const natural = d20(die);
  if (natural === 1 || (natural !== 20 && natural + attack.toHit < target.ac)) return;
  const crit = natural === 20;
  let damage = roll(crit ? critDamageExpression(attack.damage) : attack.damage, die);
  if (hero.raging && attack.melee && hero.rage) damage += hero.rage.bonus;
  if (sneak.open && hero.sneakDice) {
    sneak.open = false;
    damage += roll(crit ? critDamageExpression(hero.sneakDice) : hero.sneakDice, die);
  }
  hurtFoe(target, damage, attack.type, attack.magical);
}

function castAt(spell: HeroSpell, foes: Foe[], die: DieRng) {
  const targets = standing(foes).sort((a, b) => a.hp - b.hp).slice(0, spell.targets);
  const damage = roll(spell.damage, die);
  for (const target of targets) {
    if (spell.resolve === "attack") {
      const natural = d20(die);
      if (natural === 1 || (natural !== 20 && natural + spell.toHit < target.ac)) continue;
      hurtFoe(target, natural === 20 ? roll(critDamageExpression(spell.damage), die) : damage, spell.type, true, true);
    } else if (spell.resolve === "save") {
      const saved = d20(die) + target.saves[spell.save] >= spell.dc;
      if (!saved || spell.halfOnSave) hurtFoe(target, saved ? Math.floor(damage / 2) : damage, spell.type, true, true);
    } else {
      hurtFoe(target, damage, spell.type, true, true);
    }
  }
}

// The lowest slot that casts a spell of this level, the pact's first.
function slotFor(hero: Hero, level: number): number | "pact" | null {
  if (hero.pact && hero.pact.left > 0 && hero.pact.level >= level) return "pact";
  for (let slot = level; slot <= 9; slot += 1) if (hero.slots[slot] > 0) return slot;
  return null;
}

function spendSlot(hero: Hero, slot: number | "pact") {
  if (slot === "pact" && hero.pact) hero.pact.left -= 1;
  else if (typeof slot === "number") hero.slots[slot] -= 1;
  hero.spent += 1;
}

// One action: the best of a weapon, a cantrip, or a spell worth a slot.
function takeAction(hero: Hero, foes: Foe[], die: DieRng, sneak: { open: boolean }): "weapon" | "spell" | null {
  const focus = weakest(foes);
  if (!focus) return null;
  const weapon = [...hero.attacks].sort((a, b) => attackValue(b, focus.ac) - attackValue(a, focus.ac))[0] ?? null;
  const weaponValue = weapon
    ? attackValue(weapon, focus.ac) * hero.attacksPerAction + (hero.sneakDice ? hitChance(weapon.toHit, focus.ac) * averageOf(hero.sneakDice) : 0)
    : 0;
  const cantrip = [...hero.cantrips].filter((spell) => !spell.bonus).sort((a, b) => spellValue(b, focus) - spellValue(a, focus))[0] ?? null;
  const freeValue = Math.max(weaponValue, cantrip ? spellValue(cantrip, focus) : 0);
  const foesLeft = standing(foes);
  const hpLeft = foesLeft.reduce((sum, foe) => sum + foe.hp, 0);
  let bestSpell: HeroSpell | null = null;
  let bestValue = 0;
  for (const spell of hero.spells) {
    if (spell.bonus || slotFor(hero, spell.level) === null) continue;
    const value = spellValue(spell, focus) * Math.min(spell.targets, foesLeft.length);
    if (value > bestValue) {
      bestSpell = spell;
      bestValue = value;
    }
  }
  // A slot is spent when the spell does clearly more than a free action and
  // the fight still has the hit points to soak it up.
  if (bestSpell && bestValue >= freeValue * 1.4 && hpLeft >= bestValue * 0.6) {
    const slot = slotFor(hero, bestSpell.level);
    if (slot !== null) {
      spendSlot(hero, slot);
      castAt(bestSpell, foes, die);
      return "spell";
    }
  }
  if (weapon && weaponValue >= (cantrip ? spellValue(cantrip, focus) : 0)) {
    for (let swing = 0; swing < hero.attacksPerAction; swing += 1) swingWeapon(hero, weapon, foes, die, sneak);
    return "weapon";
  }
  if (cantrip) {
    castAt(cantrip, foes, die);
    return "spell";
  }
  return null;
}

function heroTurn(hero: Hero, party: Hero[], foes: Foe[], die: DieRng) {
  if (hero.dead) return;
  if (hero.hp <= 0) {
    if (hero.stable) return;
    const natural = d20(die);
    if (natural === 20) {
      heal(hero, 1);
    } else if (natural === 1) {
      hero.saves3.fail += 2;
    } else if (natural >= 10) {
      hero.saves3.ok += 1;
    } else {
      hero.saves3.fail += 1;
    }
    if (hero.saves3.fail >= 3) hero.dead = true;
    else if (hero.saves3.ok >= 3) hero.stable = true;
    return;
  }
  let action = true;
  let bonus = true;
  const fallen = party.find((other) => other.hp <= 0 && !other.dead);
  if (fallen) {
    // Picking up the fallen comes first: a bonus-action heal if there is
    // one, else the action.
    const healing = [...hero.heals].sort((a, b) => Number(b.bonus) - Number(a.bonus));
    for (const spell of healing) {
      const slot = slotFor(hero, spell.level);
      if (slot === null || (!spell.bonus && !action)) continue;
      spendSlot(hero, slot);
      const amount = roll(spell.dice, die);
      const friends = [fallen, ...party.filter((other) => other !== fallen && !other.dead).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)];
      for (const friend of friends.slice(0, Math.max(1, spell.targets))) heal(friend, amount);
      if (spell.bonus) bonus = false;
      else action = false;
      break;
    }
    if (action && bonus && hero.layOnHands > 0) {
      const amount = Math.min(hero.layOnHands, Math.max(5, Math.ceil(fallen.maxHp / 3)));
      hero.layOnHands -= amount;
      heal(fallen, amount);
      action = false;
    }
  }
  if (bonus && hero.secondWind && hero.secondWind.left > 0 && hero.hp < hero.maxHp / 2) {
    hero.secondWind.left -= 1;
    heal(hero, roll(hero.secondWind.dice, die));
    bonus = false;
  }
  if (bonus && hero.rage && hero.rage.left > 0 && !hero.raging && hero.attacks.some((attack) => attack.melee)) {
    hero.rage.left -= 1;
    hero.raging = true;
    bonus = false;
  }
  if (!action) return;
  const sneak = { open: true };
  const did = takeAction(hero, foes, die, sneak);
  if (hero.actionSurge > 0 && standing(foes).reduce((sum, foe) => sum + foe.hp, 0) > hero.maxHp / 2) {
    hero.actionSurge -= 1;
    takeAction(hero, foes, die, sneak);
  }
  if (bonus && did === "weapon" && hero.offHand) {
    swingWeapon(hero, hero.offHand, foes, die, sneak);
    bonus = false;
  }
  if (bonus) {
    const quick = hero.spells.find((spell) => spell.bonus && slotFor(hero, spell.level) !== null) ?? hero.cantrips.find((spell) => spell.bonus);
    if (quick) {
      const slot = quick.level ? slotFor(hero, quick.level) : null;
      if (slot !== null) spendSlot(hero, slot);
      castAt(quick, foes, die);
    }
  }
}

// ---- a foe's turn ----

function pickTarget(foe: Foe, party: Hero[], die: DieRng): Hero | null {
  const up = standing(party).filter((hero) => !hero.dead);
  if (!up.length) return null;
  const kept = up.find((hero) => hero.id === foe.target);
  if (kept) return kept;
  // The front line is met first: twice as likely to be the one engaged.
  const weights = up.map((hero) => (hero.front ? 2 : 1));
  let pick = die(weights.reduce((sum, weight) => sum + weight, 0));
  for (let index = 0; index < up.length; index += 1) {
    pick -= weights[index];
    if (pick <= 0) {
      foe.target = up[index].id;
      return up[index];
    }
  }
  return up[0];
}

function strike(attack: EnemyAttack, hero: Hero, die: DieRng) {
  const natural = d20(die);
  if (natural === 1 || (natural !== 20 && natural + attack.toHit < hero.ac)) return;
  const crit = natural === 20;
  hurtHero(hero, roll(crit ? critDamageExpression(attack.damage) : attack.damage, die), attack.type.split("/")[0] ?? "", crit);
  const rider = attack.onHit;
  if (rider?.damage && hero.hp > 0) {
    const saved = rider.save && rider.dc ? d20(die) + hero.saves[rider.save] >= rider.dc : false;
    const amount = roll(rider.damage, die);
    if (!saved) hurtHero(hero, amount, rider.damageType ?? "", false);
    else if (rider.halfOnSave) hurtHero(hero, Math.floor(amount / 2), rider.damageType ?? "", false);
  }
}

function foeTurn(foe: Foe, party: Hero[], die: DieRng) {
  if (foe.hp <= 0) return;
  if (foe.regeneration) foe.hp = Math.min(foe.maxHp, foe.hp + foe.regeneration);
  for (const special of foe.specials) {
    if (special.recharge && !foe.ready.has(special.name) && die(6) >= special.recharge) foe.ready.add(special.name);
  }
  const special = foe.specials.find((entry) => foe.ready.has(entry.name) && (foe.usesLeft.get(entry.name) ?? 0) > 0);
  const up = standing(party).filter((hero) => !hero.dead);
  if (special && up.length) {
    if (!special.recharge) foe.usesLeft.set(special.name, (foe.usesLeft.get(special.name) ?? 1) - 1);
    else foe.ready.delete(special.name);
    const damage = roll(special.damage, die);
    for (const hero of up.sort(() => die(2) - 1.5).slice(0, 2)) {
      const saved = d20(die) + hero.saves[special.save] >= special.dc;
      if (!saved) hurtHero(hero, damage, special.type, false);
      else if (special.halfOnSave) hurtHero(hero, Math.floor(damage / 2), special.type, false);
    }
    return;
  }
  const swings = plannedSwings(foe.stats, foe.stats.attacks, null, { rollCount: (dice) => roll(dice, die) });
  for (const swing of swings) {
    const target = pickTarget(foe, party, die);
    if (!target) return;
    strike(swing, target, die);
    if (target.hp <= 0) foe.target = null;
  }
}

// ---- one fight, then many ----

export function runFight(heroKits: HeroKit[], foeKits: FoeKit[], die: DieRng): FightOutcome {
  const heroes: Hero[] = heroKits.map((kit) => ({
    ...structuredClone(kit),
    downs: 0,
    dead: false,
    stable: false,
    saves3: { ok: 0, fail: 0 },
    raging: false,
    spent: 0,
  }));
  const foes: Foe[] = foeKits.map((kit) => ({
    ...kit,
    specials: kit.specials,
    ready: new Set(kit.specials.map((special) => special.name)),
    usesLeft: new Map(kit.specials.map((special) => [special.name, special.uses])),
    target: null,
  }));
  type Turn = { kind: "hero"; who: Hero } | { kind: "foe"; who: Foe };
  const order: Array<Turn & { at: number }> = [
    ...heroes.map((who) => ({ kind: "hero" as const, who, at: d20(die) + who.initiative + 0.01 * who.initiative })),
    ...foes.map((who) => ({ kind: "foe" as const, who, at: d20(die) + who.initiative })),
  ].sort((a, b) => b.at - a.at);
  const partyDown = () => heroes.every((hero) => hero.hp <= 0 || hero.dead);
  const foesDown = () => foes.every((foe) => foe.hp <= 0);
  let rounds = 0;
  let result: FightOutcome["result"] = "stalemate";
  outer: while (rounds < ROUND_CAP) {
    rounds += 1;
    for (const turn of order) {
      if (turn.kind === "hero") heroTurn(turn.who, heroes, foes, die);
      else foeTurn(turn.who, heroes, die);
      if (foesDown()) {
        result = "won";
        break outer;
      }
      if (partyDown()) {
        result = "lost";
        break outer;
      }
    }
    // Legendary actions, spent at the round's end: as many swings of its
    // legendary attack as it takes legendary actions a round.
    for (const foe of foes) {
      if (foe.hp <= 0 || !foe.legendary) continue;
      for (let use = 0; use < foe.legendaryUses; use += 1) {
        const target = pickTarget(foe, heroes, die);
        if (target) strike(foe.legendary, target, die);
      }
      if (partyDown()) {
        result = "lost";
        break outer;
      }
    }
  }
  return {
    result,
    rounds,
    heroes: heroes.map((hero) => ({ id: hero.id, downs: hero.downs, dead: hero.dead, hp: Math.max(0, hero.hp) })),
    slotsSpent: heroes.reduce((sum, hero) => sum + hero.spent, 0),
  };
}

export type SimHeroLine = { id: string; name: string; className: string; ally: boolean; downed: number; died: number };

export type SimSummary = {
  runs: number;
  won: number;
  lost: number;
  stalemates: number;
  // Rounds a fight took, won or lost: the middle one, and the range most
  // fall in (the 10th to the 90th).
  rounds: { median: number; low: number; high: number };
  // Fights in which at least one hero dropped to 0 hit points, and in which
  // one died.
  someoneDowned: number;
  someoneDied: number;
  // Of the hit points the party came in with, what the won fights left on
  // average (0 to 1): a worn-down party is measured against what it had.
  hpLeft: number;
  // Of the slots the party came in with, what a fight spent on average (0
  // to 1); null for a party with no slots.
  slotsSpent: number | null;
  heroes: SimHeroLine[];
  // The played-out difficulty, in the XP budget's own words.
  verdict: EncounterVerdict;
};

export function verdictOf(summary: Pick<SimSummary, "runs" | "won" | "someoneDowned" | "someoneDied" | "hpLeft">): EncounterVerdict {
  const share = (count: number) => (summary.runs ? count / summary.runs : 0);
  const won = share(summary.won);
  const died = share(summary.someoneDied);
  const downed = share(summary.someoneDowned);
  if (won < 0.5) return "beyond_deadly";
  if (won < 0.85 || died > 0.1) return "deadly";
  if (died > 0.02 || downed > 0.5) return "hard";
  if (downed > 0.1 || summary.hpLeft < 0.6) return "medium";
  if (downed > 0.02 || summary.hpLeft < 0.85) return "easy";
  return "trivial";
}

const percentile = (sorted: number[], at: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(at * sorted.length))] : 0);

export function simulateFights(input: { heroes: HeroKit[]; foes: FoeKit[]; runs: number; rng: () => number }): SimSummary {
  const die: DieRng = (sides) => 1 + Math.floor(input.rng() * sides);
  const slotsHeld = input.heroes.reduce((sum, hero) => sum + hero.slots.reduce((total, count) => total + count, 0) + (hero.pact?.left ?? 0), 0);
  const startHp = input.heroes.reduce((sum, hero) => sum + Math.max(0, hero.hp), 0);
  const lines = new Map<string, SimHeroLine>(
    input.heroes.map((hero) => [hero.id, { id: hero.id, name: hero.name, className: hero.className, ally: hero.ally, downed: 0, died: 0 }]),
  );
  const rounds: number[] = [];
  let won = 0;
  let lost = 0;
  let someoneDowned = 0;
  let someoneDied = 0;
  let hpLeft = 0;
  let slotsSpent = 0;
  for (let run = 0; run < input.runs; run += 1) {
    const fight = runFight(input.heroes, input.foes, die);
    if (fight.result !== "stalemate") rounds.push(fight.rounds);
    if (fight.result === "won") {
      won += 1;
      hpLeft += startHp ? Math.min(1, fight.heroes.reduce((sum, hero) => sum + (hero.dead ? 0 : hero.hp), 0) / startHp) : 0;
    } else if (fight.result === "lost") {
      lost += 1;
    }
    if (fight.heroes.some((hero) => hero.downs > 0)) someoneDowned += 1;
    if (fight.heroes.some((hero) => hero.dead)) someoneDied += 1;
    for (const hero of fight.heroes) {
      const line = lines.get(hero.id);
      if (!line) continue;
      if (hero.downs > 0) line.downed += 1;
      if (hero.dead) line.died += 1;
    }
    slotsSpent += slotsHeld ? fight.slotsSpent / slotsHeld : 0;
  }
  rounds.sort((a, b) => a - b);
  const summary = {
    runs: input.runs,
    won,
    lost,
    stalemates: input.runs - won - lost,
    rounds: { median: percentile(rounds, 0.5), low: percentile(rounds, 0.1), high: percentile(rounds, 0.9) },
    someoneDowned,
    someoneDied,
    hpLeft: won ? hpLeft / won : 0,
    slotsSpent: slotsHeld ? slotsSpent / input.runs : null,
    heroes: [...lines.values()],
  };
  return { ...summary, verdict: verdictOf(summary) };
}

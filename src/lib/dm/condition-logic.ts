// Pure condition mechanics: what each SRD condition actually does to
// attacks, checks, saves, speed, and turns, plus round/save-ends duration
// bookkeeping and resistance damage math. Database-free like
// encounter-logic.ts so scripts/test-condition-logic.mjs can exercise every
// branch; both the PC and enemy sides of combat read from this one table.

import { RAGING } from "@/lib/srd/class-resources";
import { conditionIncomingAttackState, conditionSpeed } from "@/lib/srd/condition-effects";
import { benefitsFromInvisible, conditionSeesInvisible } from "@/lib/srd/condition-effect-queries";
import { itemAbilityScore, type Wearer } from "@/lib/srd/magic-items";
import { textKey } from "@/lib/language/text-logic";
import type { CreatureHold } from "@/lib/bestiary/hold-text";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { CALTROPS_WOUND } from "@/lib/battlemap/zones-gear";
import { pluralOf } from "@/lib/messages-logic";
import { maxHpCannotFall } from "@/lib/dm/ar-ws-inured-logic";

export {
  DAMAGE_TYPES,
  damageAdjust,
  resistsAllDamage,
  wearsHeavyArmor,
} from "@/lib/dm/damage-logic";
export { pcImmunities, pcResistances } from "@/lib/dm/pc-defenses";

export type AdvantageState = "none" | "advantage" | "disadvantage";
export type SaveAbilityId = "str" | "dex" | "con" | "int" | "wis" | "cha";

// Duration metadata keyed by condition name, stored NEXT TO the plain
// string conditions list (character_sheets.condition_meta_json /
// encounter_enemies.condition_meta_json) so every existing consumer of
// `conditions` keeps working on names alone.
export type ConditionMeta = {
  // Expires when the counter reaches 0 at a round wrap.
  rounds?: number;
  // Ends at the start of this combatant's next turn instead of by count.
  untilTurnOf?: string;
  // Ends at the END of this combatant's next turn (Stunning Strike, Guiding
  // Bolt): turnBegun is set as that turn starts, and the turn's end then
  // takes it (src/lib/dm/turn-end.ts).
  untilTurnEndOf?: string;
  turnBegun?: boolean;
  // In a fight, whose turn a count with no combatant for its source began
  // on: its rounds are counted as that turn comes round again, as a
  // source's are (tickConditions `counts`). Without it a sourceless
  // "stunned for 1 round" was counted at the round's wrap, and ran out
  // before the turn it was meant to cost (audit 2026-11-13, T04).
  countsOn?: string;
  // A condition that stacks (a Sword of Wounding's wounds): how many, and the
  // turn (encounters.ts turnKey) the last was laid on, for a once-per-turn
  // rider (src/lib/dm/sword-wounding.ts).
  stacks?: number;
  woundedOn?: string;
  // The hit points a mark holds back from every healing but a rest (a Sword
  // of Wounding's, src/lib/dm/sword-wounding-logic.ts).
  heldHp?: number;
  // An Oathbow's oath (src/lib/dm/oathbow.ts): the clock instants it was
  // sworn at and its sworn enemy died at.
  oath?: { swornAt: number; diedAt?: number };
  // Re-save at each round wrap; success ends the condition.
  // `or`: a second ability the creature may roll instead, choosing again at
  // each save (Nature's Wrath: Strength or Dexterity; see likelierSave).
  // `beyondFeet`: the save comes only at the end of a turn the holder ends
  // farther than this from the source (Dreadful Aspect: 30 feet).
  // `unseen`: only at the end of a turn the holder ends where it cannot see
  // the source (Fear).
  saveEnds?: { ability: SaveAbilityId; dc: number; or?: SaveAbilityId; beyondFeet?: number; unseen?: boolean };
  // A turn of its holder has ended under it: off the board, an `unseen` save
  // comes from the end of the holder's second turn (unseen-save.ts).
  turnEnded?: boolean;
  // Who or what put the condition there: the characterId or enemyId of the
  // charmer, the grappler or the source of the fear, or an engine word
  // ("stable" on the unconscious of a stabilized creature). Optional, and
  // absent on everything written before it existed.
  source?: string;
  // Ready (readied-kinds.ts): the action the trigger releases ("move",
  // "help", "item"...). Absent on a readied attack, and on everything
  // written before it existed; a readied spell carries `spell` instead.
  holds?: string;
  // Rage only: the barbarian has taken damage since their last turn ended,
  // which keeps the rage going through a turn with no attack in it.
  stoked?: boolean;
  // Spell effects (src/lib/dm/spell-effects.ts): the spell that laid it
  // down and its slot, ending on damage, or a new save on damage.
  spell?: string;
  slotLevel?: number;
  // A casting of a minute or more held across turns is a ritual: it spends
  // no slot when it completes (src/lib/dm/long-casting-logic.ts).
  ritual?: boolean;
  // A casting going into a Ring of Spell Storing, or coming out of one
  // (src/lib/dm/spell-storing.ts).
  storeIn?: string;
  storeInHolder?: string;
  fromRing?: string;
  endsOnDamage?: boolean;
  // Held while its source stands within this many feet: ends when the source
  // is down, dead or incapacitated, or farther (src/lib/dm/condition-leash.ts).
  leashFeet?: number;
  // The leash only ends the condition past its feet; the creature may walk off (Panache).
  leashEnds?: boolean;
  // Compelled Duel: the round its creature last saved to walk out of the
  // duel, and whether it may (src/lib/dm/compelled-duel.ts).
  duelSave?: { round: number; freed: boolean };
  // Lasts while this barbarian rages: "until the rage ends" (Call the Hunt,
  // Ancestral Protectors), src/lib/dm/rage-bound.ts.
  whileRagingOf?: string;
  // The weapon the effect rides (Sacred Weapon): gone from the sheet, the
  // effect ends (src/lib/dm/mt-srd-unconscious.ts).
  weapon?: string;
  // Ends when its holder ends a turn farther than this from the source, or
  // out of its sight (Intimidating Presence), src/lib/dm/mt-srd-barbarian.ts.
  turnEndBeyondFeet?: number;
  // Ends once the creature holding it is both blinded and deafened: it can
  // no longer see or hear its source (src/lib/dm/ar-ws-senses-logic.ts).
  endsUnsensed?: boolean;
  saveOnDamage?: { ability: SaveAbilityId; dc: number; advantage?: boolean };
  // Hunter's Mark and Hex: the enemyId of the marked creature, the only one
  // the extra die rides against.
  quarry?: string;
  // Ends when its holder is incapacitated (Hexblade's Curse: "or you are
  // incapacitated"), as concentration does (set-condition.ts).
  endsIfIncapacitated?: boolean;
  // Flesh to Stone: the saves counted at the ends of the creature's turns
  // (src/lib/dm/spell-turn-end.ts).
  tally?: { passed: number; failed: number };
  // A Creation bard's inspiration die carries a mote (authored-mote.ts).
  mote?: boolean;
  // A monster's grapple: its printed escape DC (grapple.ts).
  escapeDc?: number;
  // What holds a restrained creature: the check that breaks it and the
  // thing as an object (a giant spider's webbing, creature-hold.ts).
  hold?: CreatureHold;
  // Laid by magic with no spell named (set_enemy_condition magical): its
  // repeat saves meet Magic Resistance as the first one did
  // (condition-tick.ts).
  magical?: boolean;
  // Manacles the party's foes put on: their one key is the foes', not the
  // party's (manacles.ts).
  keyWithFoes?: boolean;
  // The Grappler feat's pin, on the grappler's own restraint: the creature
  // they hold pinned (grappler-pin.ts).
  pinning?: string;
  // Ends when the creature finishes a long rest (a succubus's Draining Kiss,
  // a wight's Life Drain): src/lib/dm/rest-logic.ts.
  untilLongRest?: boolean;
  // Ends when the rest it was raised for ends, short or long (Hearth of
  // Moonlight and Shadow: "until the rest ends"): src/lib/dm/rest-logic.ts.
  untilRestEnds?: boolean;
  // A drained score's value before the first drain (creature-drain-logic.ts).
  scoreFrom?: number;
  // Each character a creature has withstood, where one mark answers several
  // (Instinctive Charm).
  sources?: string[];
  // A knocked-out creature's 1d4 hours to coming to with 1 hit point (SRD
  // 5.1, Knocking a Creature Out), on its unconscious: counted against the
  // world clock between fights (foe-carry-logic.ts, issue #667). Not a count
  // of rounds, which the fight would tick away and the tracker would show.
  wakeAfterHours?: number;
  // The location a ward was set at (src/lib/dm/genre-gh-wards.ts).
  place?: string;
  // A once-a-turn or once-a-fight use spent: the turn or the fight it went in
  // (Emboldening Bond's die, Whispered Names: src/lib/dm/genre-gh-names.ts).
  usedTurn?: string;
  // The temporary hit points this effect granted, which go when it ends
  // (False Life, Heroism): src/lib/db/sheets.ts patchSheet.
  tempHp?: number;
  // A Dominate spell's standing order: the combatant its creature was told
  // to attack (combat-sides-logic.ts dominationOrderOf).
  order?: string;
  // Confusion's lash-out: the creature its d10 picked for this round's melee
  // attack (src/lib/dm/confusion.ts).
  lashOut?: { target: string; round: number };
  // Swallowed whole (src/lib/dm/swallow.ts): the damage dealt the swallower
  // from inside, by the creature whose turn it landed in (the swallower's
  // own, the character's the pointer rests on, another creature's), each
  // read at its turn's end for a regurgitation; and the feet of movement out
  // of its corpse.
  swallow?: { turns?: Record<string, number>; escapeFeet?: number };
  // A Cloud Rune knight's answers at the stops before hits' damage (cloud-rune.ts).
  cloudTurns?: Array<{ attackerId: string; struckId: string; swing: number; onto: string | null }>;
  // The clock instant (in-world minutes) the running hour of a commanding
  // charm began at: Command Undead's hourly save
  // (src/lib/dm/ar-ws-command-hours.ts).
  hourFrom?: number;
  // Mummy rot (src/lib/dm/mummy-rot-logic.ts): the clock instant the curse
  // took hold, and the hit point maximum its days have eaten, given back
  // when the curse is lifted (maxHpRiders).
  rotFrom?: number;
  rotDrain?: number;
  // Further sources of the same condition. SRD 5.1: the effects of the same
  // spell (or the same condition) don't combine, but each keeps its own
  // source and lifetime, so ending one leaves the others holding. Each entry
  // is a whole instance and carries no `others` of its own; the condition
  // holds while any instance does (instancesOf below).
  others?: ConditionMeta[];
};
export type ConditionMetaMap = Record<string, ConditionMeta>;

// ---- maximum hit points that ride conditions ----

// Aid and Heroes' Feast raise the maximum while they last, and carry the
// amount in the condition's name ("aided (+10)"); a wight's Life Drain or a
// succubus's kiss lowers it ("max hp reduced (-7)") until a long rest.
// SRD 5.1: castings of the same spell do not combine, so a family counts its
// strongest instance; different spells add up; every drain counts.
const MAX_HP_BONUS = [
  { family: "aid", match: /^aided \(\+(\d+)\)$/i },
  { family: "heroes' feast", match: /^heroes' feast \(\+(\d+)\)$/i },
];
export const MAX_HP_DRAIN = /^max hp reduced \(-(\d+)\)$/i;

export function maxHpRiders(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
): { bonus: number; drain: number } {
  const strongest = new Map<string, number>();
  let drain = 0;
  for (const name of conditions) {
    const trimmed = name.trim();
    for (const rider of MAX_HP_BONUS) {
      const hit = rider.match.exec(trimmed);
      if (hit) {
        strongest.set(rider.family, Math.max(strongest.get(rider.family) ?? 0, Number(hit[1])));
      }
    }
    const drained = MAX_HP_DRAIN.exec(trimmed);
    if (drained) {
      drain += Number(drained[1]) * instancesOf(meta?.[name]).length;
    }
    // What a curse's days have eaten (mummy rot), on the curse itself.
    drain += Math.max(0, meta?.[name]?.rotDrain ?? 0);
  }
  return { bonus: [...strongest.values()].reduce((sum, value) => sum + value, 0), drain };
}

// ---- temporary hit points an effect holds ----

// How many instances claim the temporary hit points as theirs.
export function tempHpClaims(conditions: string[], meta: ConditionMetaMap | undefined): number {
  return conditions.reduce((sum, name) => sum + instancesOf(meta?.[name]).filter((entry) => entry.tempHp).length, 0);
}

// The instance of `name` that `spell` (cast by `source`) laid now claims the
// pool it granted, so the pool goes when that instance ends.
export function withTempHpClaim(meta: ConditionMetaMap, name: string, owner: { spell: string; source: string }, amount: number): ConditionMetaMap {
  const entry = meta[name];
  if (!entry) {
    return meta;
  }
  const mine = (instance: ConditionMeta) => textKey(instance.spell ?? "") === textKey(owner.spell) && instance.source === owner.source;
  const list = instancesOf(entry).map((instance) => (mine(instance) ? { ...instance, tempHp: amount } : instance));
  return { ...meta, [name]: packInstances(list) ?? entry };
}

// No instance claims the pool any more: a new pool from elsewhere took its
// place, and an effect's ending is no longer what takes it away.
export function withoutTempHpClaims(meta: ConditionMetaMap): ConditionMetaMap {
  return Object.fromEntries(
    Object.entries(meta).map(([name, entry]) => [
      name,
      packInstances(instancesOf(entry).map((instance) => {
        const copy = { ...instance };
        delete copy.tempHp;
        return copy;
      })) ?? {},
    ]),
  );
}

// ---- one condition, several sources ----

// Every instance of a condition: the entry itself and its others. A held
// condition with no metadata is one bare instance (until something ends it).
export function instancesOf(entry: ConditionMeta | undefined): ConditionMeta[] {
  if (!entry) {
    return [{}];
  }
  const { others, ...primary } = entry;
  return [primary, ...(others ?? [])];
}

// The stored shape of a list of instances: the first carries the rest.
export function packInstances(list: ConditionMeta[]): ConditionMeta | undefined {
  if (!list.length) {
    return undefined;
  }
  const [primary, ...rest] = list.map((entry) => {
    const copy = { ...entry };
    delete copy.others;
    return copy;
  });
  return rest.length ? { ...primary, others: rest } : primary;
}

// What makes two instances the same one: the same spell (or effect) from the
// same source. A recast by the same caster refreshes its instance.
export function instanceIdentity(entry: ConditionMeta): string {
  return `${textKey(entry.spell ?? "")}|${entry.source ?? ""}`;
}

// Lays one instance of a condition. A condition not yet held is simply
// added; one already held keeps every instance it has and gains this one,
// unless this one is the same source's (then it replaces it).
export function addConditionInstance(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  name: string,
  incoming: ConditionMeta | undefined,
): { conditions: string[]; meta: ConditionMetaMap; stacked: boolean } {
  const nextMeta: ConditionMetaMap = { ...(meta ?? {}) };
  const held = conditions.find((entry) => entry.toLowerCase() === name.toLowerCase());
  if (!held) {
    if (incoming && Object.keys(incoming).length) {
      nextMeta[name] = packInstances([incoming]) as ConditionMeta;
    }
    return { conditions: [...conditions, name], meta: nextMeta, stacked: false };
  }
  // A held condition with no metadata lasts until something ends it, and so
  // does one a bare instance (no duration at all) lands on: nothing can
  // expire it, so the entry is the bare one.
  const existing = meta?.[held];
  if (!existing) {
    return { conditions, meta: nextMeta, stacked: false };
  }
  if (!incoming || !Object.keys(incoming).length) {
    delete nextMeta[held];
    return { conditions, meta: nextMeta, stacked: false };
  }
  const list = instancesOf(existing);
  const identity = instanceIdentity(incoming);
  const same = list.findIndex((entry) => instanceIdentity(entry) === identity);
  // The same source again (a recast, or an unnamed source twice) keeps the
  // longer of its two counts; a new source joins with its own.
  const merged =
    same >= 0
      ? list.map((entry, index) => (index === same ? longerOf(entry, incoming) : entry))
      : [...list, incoming];
  nextMeta[held] = packInstances(merged) as ConditionMeta;
  return { conditions, meta: nextMeta, stacked: same < 0 };
}

// Of two instances of one source, the one that lasts longer: no count at
// all outlasts a count, a repeat save with no count outlasts a count.
function longerOf(held: ConditionMeta, incoming: ConditionMeta): ConditionMeta {
  const reach = (entry: ConditionMeta) =>
    entry.untilTurnOf || entry.untilTurnEndOf
      ? 1
      : typeof entry.rounds === "number"
        ? entry.rounds
        : entry.saveEnds
          ? Number.MAX_SAFE_INTEGER
          : Number.POSITIVE_INFINITY;
  return reach(incoming) >= reach(held) ? incoming : held;
}

// Removes the instances `pick` chooses from one condition. The name leaves
// the list only when no instance is left.
export function removeConditionInstances(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  name: string,
  pick: (entry: ConditionMeta) => boolean,
): { conditions: string[]; meta: ConditionMetaMap; ended: boolean; removed: number } {
  const held = conditions.find((entry) => entry.toLowerCase() === name.toLowerCase());
  const nextMeta: ConditionMetaMap = { ...(meta ?? {}) };
  if (!held) {
    return { conditions, meta: nextMeta, ended: false, removed: 0 };
  }
  const list = instancesOf(meta?.[held]);
  const kept = list.filter((entry) => !pick(entry));
  if (kept.length === list.length) {
    return { conditions, meta: nextMeta, ended: false, removed: 0 };
  }
  if (!kept.length) {
    delete nextMeta[held];
    return {
      conditions: conditions.filter((entry) => entry !== held),
      meta: nextMeta,
      ended: true,
      removed: list.length,
    };
  }
  const packed = packInstances(kept);
  if (packed && Object.keys(packed).length) {
    nextMeta[held] = packed;
  } else {
    delete nextMeta[held];
  }
  return { conditions, meta: nextMeta, ended: false, removed: list.length - kept.length };
}

// The instances that end because these combatants' turns are starting
// (Dodge, Shield, the Protection style: untilTurnOf). A condition another
// source still holds stays. The pointer runs it over the creatures' rows, the
// sheets and the pets (condition-tick.ts endTurnStartHolds, pet-conditions.ts).
export function endInstancesBoundTo(
  conditions: string[],
  meta: ConditionMetaMap,
  starting: Set<string>,
): { conditions: string[]; meta: ConditionMetaMap; ended: string[]; changed: boolean } {
  let nextConditions = conditions;
  let nextMeta = meta;
  const ended: string[] = [];
  let changed = false;
  for (const name of conditions) {
    const result = removeConditionInstances(nextConditions, nextMeta, name, (instance) =>
      Boolean(instance.untilTurnOf && starting.has(instance.untilTurnOf)),
    );
    if (result.removed) {
      changed = true;
      nextConditions = result.conditions;
      nextMeta = result.meta;
      if (result.ended) {
        ended.push(name);
      }
    }
  }
  return { conditions: nextConditions, meta: nextMeta, ended, changed };
}

// Banished is among them: "While there, the target is incapacitated" (SRD
// 5.1, Banishment), and so is every banishment that borrows the word (Banishing
// Arrow: "it is incapacitated"; Arcane Abjuration "as the banishment spell";
// a Mortal Bulwark or a violet ray sending one home). Only the spell laid an
// incapacitated beside it, so a creature the arrow sent off still reacted.
const INCAPACITATING = ["incapacitated", "paralyzed", "stunned", "unconscious", "petrified", "banished"];
// Each of these says "can't move" (or speed 0) in its own text (SRD 5.1,
// Conditions); bare "incapacitated" takes actions and reactions only.
// A hunting trap's jaws too (src/lib/srd/trap-specs.ts): the creature
// caught must "stop moving", held after by a chain "typically 3 feet long",
// so it cannot leave its square; it walked off with the trap on its leg.
const SPEED_ZERO = ["grappled", "restrained", "paralyzed", "stunned", "unconscious", "petrified", "caught in a hunting trap"];
const AUTO_FAIL_STR_DEX = ["paralyzed", "stunned", "unconscious", "petrified"];
// Attacks against these have advantage. Each of them says so in its own
// text; bare "incapacitated" only takes away actions and reactions.
const TARGET_GRANTS_ADVANTAGE = [
  "restrained",
  "blinded",
  "paralyzed",
  "stunned",
  "unconscious",
  "petrified",
];
// Melee hits within 5 ft of these are automatic critical hits.
const AUTO_CRIT_TARGETS = ["paralyzed", "unconscious"];
// The attacker's own attack rolls suffer disadvantage.
const ATTACKER_DISADVANTAGE = ["prone", "restrained", "poisoned", "blinded", "frightened"];
// The condition blindsight sees past.
const BLIND = ["blinded"];
// The Dodge action's condition: attacks against them roll at disadvantage
// and they get advantage on DEX saves. Applied by take_action
// (src/lib/dm/action-tools.ts); named here because the mechanics are here.
export const DODGING = "dodging";

// "You lose this benefit if you are incapacitated or if your speed drops to
// 0" (SRD 5.1, Dodge). Only the enemies' swings dropped it at speed 0
// (opportunity.ts withLiveDodge), so a goblin that dodged and was then
// grappled still turned a hero's sword and still saved with advantage.
function dodgeHolds(conditions: string[]): boolean {
  return Boolean(has(conditions, [DODGING])) && !isIncapacitated(conditions) && effectiveSpeed(conditions, 30) > 0;
}
// Ability checks suffer disadvantage.
const CHECK_DISADVANTAGE = ["poisoned", "frightened"];

// A condition held under any spelling a sheet writes it, a bracket note
// included ("invisible (potion)"): the one reading enemy-reactions.ts
// attackerUnseen makes too, so the attack's advantage and a creature's Parry
// agree on who is unseen (finding L822-invisible-in-brackets).
function has(conditions: string[], names: string[]): string | null {
  return names.find((name) => conditions.some((entry) => isConditionNamed(entry, name))) ?? null;
}

// What a viewer's senses reach of another creature past what eyes need
// (attack-light.ts sensesReaching measures it on the board): blindsight
// perceives without eyes, so neither blindness nor invisibility stops it;
// truesight sees the invisible.
// `invisible`: a sense that shows the invisible and nothing more reaches it
// (Revelation in Flesh's 60 feet, src/lib/dm/ar-ws-revelation.ts).
export type PastSight = { blindsight?: boolean; truesight?: boolean; invisible?: boolean };

// Whether a viewer sees an invisible creature: See Invisibility or True
// Seeing among its conditions, or blindsight or truesight that reaches it.
// The one rule an attack roll, a Dodge, "a creature you can see" and an
// opportunity attack all read.
export function seesInvisible(viewerConditions: string[], senses: PastSight = {}): boolean {
  return Boolean(senses.blindsight || senses.truesight || senses.invisible || conditionSeesInvisible(viewerConditions));
}

// Why the conditions keep one creature from seeing another, or null: it is
// blinded, or the other is hidden, or invisible to a viewer that cannot see
// the invisible (seesInvisible). Walls, fog and darkness are the board's part
// (authored-saves.ts seesOnBoard). A feature for "a creature you can see"
// read the board alone, so Nature's Wrath took an invisible goblin and spent
// the Channel Divinity on it. `hidden: false` when hiding does not count: an
// attacker its own attack gave away, or an ally hidden from the foes and not
// from its friends.
export function sightBlockedBy(
  viewerConditions: string[],
  seenConditions: string[],
  options: PastSight & { hidden?: boolean } = {},
): "blinded" | "invisible" | "hidden" | null {
  if (has(viewerConditions, ["blinded"]) && !options.blindsight) {
    return "blinded";
  }
  if (benefitsFromInvisible(seenConditions) && !seesInvisible(viewerConditions, options)) {
    return "invisible";
  }
  return options.hidden !== false && has(seenConditions, ["hidden"]) ? "hidden" : null;
}

// Whether a hit within 5 ft is critical only because the target is
// unconscious (paralysis would make it critical all the same): the blow a
// reaction later finds landing on a target standing is an ordinary hit
// (issue 685, src/lib/dm/reaction-refund.ts).
export function critOnlyWhileUnconscious(targetConditions: string[]): boolean {
  return has(targetConditions, ["unconscious"]) !== null && has(targetConditions, ["paralyzed"]) === null;
}

// Unconscious laid by name on a creature that still has hit points is sleep,
// and the sleep the table usually means (Sleep, Eyebite's Asleep, Symbol's
// Sleep, a drow's poison) ends when the sleeper takes damage. Laid by
// set_condition with a duration or a save and nothing else, a sleeper slept
// on through every blow (issue 761). Not every sleep in SRD 5.1 ends so: long-
// term madness's "No amount of jostling or damage can wake the character" is
// one, so an effect that lays its own carries its own word (set-condition.ts).
// At 0 hit points it is the dying's, which damage does not end.
export function wakesOnDamage(condition: string, currentHp: number): boolean {
  return condition === "unconscious" && currentHp > 0;
}

export function isIncapacitated(conditions: string[]): boolean {
  return has(conditions, INCAPACITATING) !== null;
}

// The condition that stops this combatant acting, for refusal messages.
export function incapacitatedBy(conditions: string[]): string | null {
  return has(conditions, INCAPACITATING);
}

// `whole`: a speed nothing reduces (conditionSpeed), which the hard zeroes
// still hold.
export function effectiveSpeed(conditions: string[], baseSpeed: number, whole = false): number {
  // Effect conditions adjust the speed (haste x2, longstrider +10) before
  // the hard zeroes (grappled, restrained, incapacitated) override.
  return has(conditions, SPEED_ZERO) ? 0 : conditionSpeed(conditions, baseSpeed, whole);
}

// Merges advantage sources 5e-style: any advantage plus any disadvantage
// cancels to a straight roll, no matter how many of each.
export function mergeAdvantage(sources: AdvantageState[]): AdvantageState {
  const advantage = sources.includes("advantage");
  const disadvantage = sources.includes("disadvantage");
  if (advantage && disadvantage) {
    return "none";
  }
  return advantage ? "advantage" : disadvantage ? "disadvantage" : "none";
}

// Advantage, auto-crit, and the explanations for one attack, derived from
// both combatants' conditions plus whatever the model claimed situationally.
export function attackContext(input: {
  attackerConditions: string[];
  targetConditions: string[];
  melee: boolean;
  // Attacker within 5 ft of the target (true for resolved melee attacks).
  adjacent: boolean;
  requested: AdvantageState;
  // An enemy attacker's creature type (Protection from Evil and Good).
  attackerType?: string;
  // False when the board's light keeps the target from seeing the attacker
  // (src/lib/dm/attack-light.ts attackSight): a Dodge then does nothing.
  targetSeesAttacker?: boolean;
  // What each side's blindsight or truesight reaches of the other
  // (attack-light.ts attackSenses). Without them a blindsight monster still
  // swung at an invisible character at disadvantage, and a blinded one with
  // blindsight swung blind.
  attackerSenses?: PastSight;
  targetSenses?: PastSight;
  // The target holds the Alert feat: "an attacker hidden from your sight
  // gets no advantage against you merely because you cannot see it".
  targetAlert?: boolean;
}): { advantage: AdvantageState; sources: AdvantageState[]; autoCrit: boolean; notes: string[] } {
  // Every source is kept for the caller to merge with its own: advantage
  // and disadvantage cancel once, over all of them (SRD 5.1), so a
  // collapsed answer must never be merged again.
  const sources: AdvantageState[] = [input.requested];
  const notes: string[] = [];

  // Blindsight that reaches the target perceives it without eyes: a blinded
  // attacker with it does not swing blind.
  const attackerSees = { ...input.attackerSenses };
  const targetSees = { ...input.targetSenses };
  const attackerDown = has(input.attackerConditions, attackerSees.blindsight ? ATTACKER_DISADVANTAGE.filter((name) => !BLIND.includes(name)) : ATTACKER_DISADVANTAGE);
  if (attackerDown) {
    sources.push("disadvantage");
    notes.push(`attacker is ${attackerDown}: disadvantage`);
  }
  // See Invisibility and True Seeing see the invisible (condition-effects-last.ts).
  // Outlined by Faerie Fire, invisibility counts for nothing (benefitsFromInvisible).
  if (benefitsFromInvisible(input.attackerConditions) && !seesInvisible(input.targetConditions, targetSees)) {
    if (input.targetAlert) notes.push("attacker is invisible: no advantage against an Alert target");
    else {
      sources.push("advantage");
      notes.push("attacker is invisible: advantage");
    }
  }
  // Attacking from hiding: advantage, and the attack gives the position
  // away (the caller clears the condition).
  if (has(input.attackerConditions, ["hidden"])) {
    if (input.targetAlert) notes.push("attacker is hidden: no advantage against an Alert target, and the attack reveals them");
    else {
      sources.push("advantage");
      notes.push("attacker is hidden: advantage, and the attack reveals them");
    }
  }

  // An unconscious creature has fallen prone, whether or not anything wrote
  // the second word down.
  if (has(input.targetConditions, ["prone", "unconscious"])) {
    sources.push(input.adjacent ? "advantage" : "disadvantage");
    notes.push(
      input.adjacent ? "target is prone: advantage up close" : "target is prone: disadvantage at range",
    );
  }
  const targetOpen = has(input.targetConditions, targetSees.blindsight ? TARGET_GRANTS_ADVANTAGE.filter((name) => !BLIND.includes(name)) : TARGET_GRANTS_ADVANTAGE);
  if (targetOpen) {
    sources.push("advantage");
    notes.push(`target is ${targetOpen}: advantage`);
  }
  if (benefitsFromInvisible(input.targetConditions) && !seesInvisible(input.attackerConditions, attackerSees)) {
    sources.push("disadvantage");
    notes.push("target is invisible: disadvantage");
  }
  // A hidden creature is an unseen target (SRD 5.1, Unseen Attackers and
  // Targets): the attacker is guessing where it is.
  if (has(input.targetConditions, ["hidden"])) {
    sources.push("disadvantage");
    notes.push("target is hidden: disadvantage");
  }
  // Dodge only helps a target who can actually see it coming: an
  // incapacitated dodger gets nothing, per the SRD, and "any attack roll
  // made against you has disadvantage if you can see the attacker" (SRD
  // 5.1, Dodge): not while blinded, nor against an invisible attacker it
  // cannot see through or a hidden one, nor one the dark hides.
  const dodgerSees = !sightBlockedBy(input.targetConditions, input.attackerConditions, targetSees) && input.targetSeesAttacker !== false;
  if (dodgeHolds(input.targetConditions) && dodgerSees) {
    sources.push("disadvantage");
    notes.push("target is dodging: disadvantage");
  }
  // Effect conditions on the target (blur, faerie fire, protected).
  const incoming = conditionIncomingAttackState(input.targetConditions, input.attackerType, Boolean(attackerSees.blindsight || attackerSees.truesight));
  sources.push(...incoming.sources);
  notes.push(...incoming.notes);

  const critName = has(input.targetConditions, AUTO_CRIT_TARGETS);
  const autoCrit = Boolean(critName && input.adjacent);
  if (autoCrit) {
    notes.push(`target is ${critName}: any hit within 5 ft is a critical hit`);
  }
  return { advantage: mergeAdvantage(sources), sources, autoCrit, notes };
}

// Condition effects on a requested d20 roll (skill/ability checks, saves,
// initiative). autoFail covers paralyzed/stunned/unconscious STR and DEX
// saves; no dice are rolled for those.
export function rollDerivation(
  conditions: string[],
  kind: "skill_check" | "ability_check" | "saving_throw" | "initiative",
  ability?: SaveAbilityId,
  // What the conditions alone cannot say: a raging barbarian in heavy armor
  // gets none of the rage's benefits (the caller knows what is worn).
  options?: { rageSuppressed?: boolean },
): { advantage: AdvantageState; sources: AdvantageState[]; autoFail: boolean; notes: string[] } {
  // Kept for the caller's one merge, as attackContext keeps its own.
  const sources: AdvantageState[] = [];
  const notes: string[] = [];
  if (kind === "saving_throw") {
    if ((ability === "str" || ability === "dex") && has(conditions, AUTO_FAIL_STR_DEX)) {
      const name = has(conditions, AUTO_FAIL_STR_DEX);
      return {
        advantage: "none",
        sources: [],
        autoFail: true,
        notes: [`${name}: automatically fails ${ability?.toUpperCase()} saves`],
      };
    }
    if (ability === "dex" && has(conditions, ["restrained"])) {
      sources.push("disadvantage");
      notes.push("restrained: disadvantage on DEX saves");
    }
    // The other half of the Dodge action.
    if (ability === "dex" && dodgeHolds(conditions)) {
      sources.push("advantage");
      notes.push("dodging: advantage on DEX saves");
    }
  } else {
    const down = has(conditions, CHECK_DISADVANTAGE);
    if (down) {
      sources.push("disadvantage");
      notes.push(`${down}: disadvantage on ability checks`);
    }
  }
  // Rage: advantage on Strength checks and Strength saves (not attacks;
  // those get the damage bonus instead).
  if (
    ability === "str" &&
    kind !== "initiative" &&
    has(conditions, [RAGING]) &&
    !options?.rageSuppressed
  ) {
    sources.push("advantage");
    notes.push("raging: advantage on Strength checks and saves");
  }
  return { advantage: mergeAdvantage(sources), sources, autoFail: false, notes };
}

// A round is six seconds, so in-world minutes convert to the one duration
// unit conditions are stored in. Combat ticks one round at a time; the
// clock outside combat ticks minutes * 10 (issue #30).
export const ROUNDS_PER_MINUTE = 10;
// A year: spells last days (Geas's thirty), and "until dispelled" carries no
// count at all (src/lib/schemas/condition-meta.ts ROUND_CEILING).
export const MAX_CONDITION_ROUNDS = 365 * 24 * 60 * ROUNDS_PER_MINUTE;

export function conditionRoundsFrom(input: {
  rounds?: number;
  minutes?: number;
  hours?: number;
  days?: number;
}): number | undefined {
  const total =
    (input.rounds ?? 0) +
    (input.minutes ?? 0) * ROUNDS_PER_MINUTE +
    (input.hours ?? 0) * 60 * ROUNDS_PER_MINUTE +
    (input.days ?? 0) * 24 * 60 * ROUNDS_PER_MINUTE;
  return total > 0 ? Math.min(MAX_CONDITION_ROUNDS, Math.round(total)) : undefined;
}

// A count of rounds as set_condition's arguments take it: rounds up to a
// hundred, then days, hours or minutes, whichever says it exactly.
export function durationArgsFor(rounds: number): { rounds?: number; minutes?: number; hours?: number; days?: number } {
  if (rounds <= 100) {
    return { rounds };
  }
  const day = 24 * 60 * ROUNDS_PER_MINUTE;
  if (rounds % day === 0) {
    return { days: rounds / day };
  }
  if (rounds % (60 * ROUNDS_PER_MINUTE) === 0 && rounds <= day) {
    return { hours: rounds / (60 * ROUNDS_PER_MINUTE) };
  }
  return { minutes: Math.ceil(rounds / ROUNDS_PER_MINUTE) };
}

// Rounds left as people say them: "3 rounds", "45 min", "2 h 30 min".
export function describeConditionDuration(
  rounds: number,
  t?: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const tp = pluralOf(t);
  if (rounds < ROUNDS_PER_MINUTE) {
    return t ? tp("{count} round", "{count} rounds", { count: rounds }) : `${rounds} round${rounds === 1 ? "" : "s"}`;
  }
  const minutes = Math.ceil(rounds / ROUNDS_PER_MINUTE);
  if (minutes < 60) {
    return t ? t("{minutes} min", { minutes }) : `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) {
    const days = Math.floor(hours / 24);
    const leftHours = hours % 24;
    if (leftHours) {
      return t ? tp("{count} day {hours} h", "{count} days {hours} h", { count: days, hours: leftHours }) : `${days} days ${leftHours} h`;
    }
    return t ? tp("{count} day", "{count} days", { count: days }) : `${days} days`;
  }
  const rest = minutes % 60;
  if (rest) {
    return t ? t("{hours} h {minutes} min", { hours, minutes: rest }) : `${hours} h ${rest} min`;
  }
  return t ? t("{hours} h", { hours }) : `${hours} h`;
}

// One tick of `by` rounds (a round wrap in combat, or the in-world clock
// moving outside it): decrements timed conditions (0 = expired and removed)
// and lists the save-ends conditions due a new save. The caller rolls those
// saves and removes successes via removeConditions.
//
// A condition bound to a turn (untilTurnOf) is not counted in rounds: in a
// fight the pointer ends it (condition-tick.ts endInstancesBoundTo). Time
// passing with no fight running has no turns left to wait for, so the clock
// passes endTurnBound and they end with it.
//
// Each instance of a condition (instancesOf) counts on its own: the
// condition expires when its last instance does, and every save-ends
// instance asks its own save (`key` names the instance).
//
// In a fight a count belongs to a turn, not to the round's wrap: an instance
// whose source is in the initiative order counts down as that combatant's
// turn starts (so "1 minute" ends where it began), and a save to end it is
// made at the end of the holder's own turn. The caller says which counts
// this tick runs (`counts`) and whether it asks the saves (`saves`).
export type TickOptions = {
  endTurnBound?: boolean;
  // Only instances whose source passes count down this tick.
  counts?: (source: string | undefined) => boolean;
  // Whether this tick asks the save-ends saves (default true).
  saves?: boolean;
};

export type SaveDue = { name: string; ability: SaveAbilityId; dc: number; key: string; or?: SaveAbilityId };

// Of two saves a creature may choose between, the one it is likelier to pass:
// its modifier against the DC, with what its conditions do to each. A save
// they fail outright counts as lost, and one rolled at disadvantage (a
// restrained creature's Dexterity) is weighed as two dice taking the lower.
// Without this a creature caught by Nature's Wrath on its Dexterity rolled
// every save to break free on Dexterity, at disadvantage, though Strength was
// open to it.
export function likelierSave(conditions: string[], first: SaveAbilityId, second: SaveAbilityId, dc: number, modOf: (ability: SaveAbilityId) => number): SaveAbilityId {
  const chance = (ability: SaveAbilityId) => {
    const derivation = rollDerivation(conditions, "saving_throw", ability);
    if (derivation.autoFail) {
      return 0;
    }
    const one = Math.min(0.95, Math.max(0.05, (21 + modOf(ability) - dc) / 20));
    const lean = mergeAdvantage(derivation.sources);
    return lean === "disadvantage" ? one * one : lean === "advantage" ? 1 - (1 - one) * (1 - one) : one;
  };
  return chance(second) > chance(first) ? second : first;
}

export function tickConditions(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  by = 1,
  options?: TickOptions,
): {
  conditions: string[];
  meta: ConditionMetaMap;
  expired: string[];
  savesDue: SaveDue[];
} {
  const nextMeta: ConditionMetaMap = {};
  const expired: string[] = [];
  const savesDue: SaveDue[] = [];
  for (const name of conditions) {
    const entry = meta?.[name];
    if (!entry) {
      continue;
    }
    const kept: ConditionMeta[] = [];
    for (const instance of instancesOf(entry)) {
      if (instance.untilTurnOf || instance.untilTurnEndOf) {
        if (!options?.endTurnBound) {
          kept.push(instance);
        }
        continue;
      }
      const counting = typeof instance.rounds === "number" && (options?.counts ? options.counts(instance.countsOn ?? instance.source) : true);
      if (counting) {
        const left = (instance.rounds as number) - by;
        if (left <= 0) {
          continue;
        }
        kept.push({ ...instance, rounds: left });
      } else {
        kept.push(instance);
      }
      if (instance.saveEnds && options?.saves !== false) {
        savesDue.push({ name, ability: instance.saveEnds.ability, dc: instance.saveEnds.dc, key: instanceIdentity(instance), ...(instance.saveEnds.or ? { or: instance.saveEnds.or } : {}) });
      }
    }
    if (!kept.length) {
      expired.push(name);
      continue;
    }
    const packed = packInstances(kept);
    if (packed) {
      nextMeta[name] = packed;
    }
  }
  return {
    conditions: conditions.filter((name) => !expired.includes(name)),
    meta: nextMeta,
    expired,
    savesDue,
  };
}

// Removes named conditions and their metadata together.
export function removeConditions(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  names: string[],
): { conditions: string[]; meta: ConditionMetaMap } {
  const drop = new Set(names.map((name) => name.toLowerCase()));
  const nextMeta: ConditionMetaMap = {};
  for (const [key, value] of Object.entries(meta ?? {})) {
    if (!drop.has(key.toLowerCase())) {
      nextMeta[key] = value;
    }
  }
  return {
    conditions: conditions.filter((name) => !drop.has(name.toLowerCase())),
    meta: nextMeta,
  };
}

// What lasts "until the creature regains at least 1 hit point" (SRD 5.1
// Caltrops: the 10 feet of walking speed the spikes took), ended by a rise
// in hit points from `before` to `after`, whatever healed it: a potion, a
// troll's regeneration, a drain, a golem's absorption, the GM's correction.
// The written lists come back without it, or null when nothing ends. The
// two places hit points are written call it (db/encounters.ts patchEnemyHp,
// db/sheets.ts patchSheet), so every creature's wound mends the same way.
const ENDS_ON_REGAIN = [CALTROPS_WOUND];

export function endedByRegain(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  before: number,
  after: number,
): { conditions: string[]; meta: ConditionMetaMap } | null {
  if (!(after > before)) {
    return null;
  }
  const mended = removeConditions(conditions, meta, ENDS_ON_REGAIN);
  return mended.conditions.length < conditions.length ? mended : null;
}

// Prunes metadata entries whose condition no longer exists (update_sheet
// full replacements, clear_condition fuzzy removals).
export function pruneMeta(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
): ConditionMetaMap {
  const keep = new Set(conditions.map((name) => name.toLowerCase()));
  const next: ConditionMetaMap = {};
  for (const [key, value] of Object.entries(meta ?? {})) {
    if (keep.has(key.toLowerCase())) {
      next[key] = value;
    }
  }
  return next;
}

// 5e exhaustion table, as pure helpers keyed by level (0-6). Level 6 is
// death, handled by the caller through the death engine.
export function exhaustionSpeed(level: number, baseSpeed: number): number {
  if (level >= 5) {
    return 0;
  }
  if (level >= 2) {
    return Math.floor(baseSpeed / 2);
  }
  return baseSpeed;
}

export function exhaustionMaxHp(level: number, maxHp: number): number {
  return level >= 4 ? Math.max(1, Math.floor(maxHp / 2)) : maxHp;
}

// The hit point maximum a character really has right now. The stored maxHp
// is the sheet's own number; exhaustion level 4 halves it for as long as it
// lasts. Healing, both rests and the massive damage rule all ask this, so the
// halving is decided in one place.
//
// An item that sets Constitution (an Amulet of Health) raises the maximum by
// the change in the modifier for every level, as a higher score would: the
// stored maxHp is the character's own, and the item's share is added here
// while it is worn and attuned. A caller without the scores or the gear to
// hand gets the stored number.
//
// A drain on the maximum (a wight's Life Drain: "its hit point maximum is
// reduced by an amount equal to the damage taken"; mummy rot, Harm) is off
// the stored number already (maxHpRiders). Exhaustion 4 halves the maximum
// and the drain takes its whole amount off that: halving the stored number
// halved the drain too, so at exhaustion 4 a 10-point drain cost 5, healing
// filled past the maximum the drain left, and a drain as large as the halved
// maximum killed nobody. Read from the sheet's conditions; a caller without
// them gets the stored number halved.
export function effectiveMaxHp(sheet: {
  maxHp: number;
  exhaustion?: number | null;
  level?: number;
  abilities?: Record<"str" | "dex" | "con" | "int" | "wis" | "cha", number>;
  equipment?: Array<{ name: string; equipped?: boolean; attuned?: boolean }>;
  conditions?: string[];
  conditionMeta?: unknown;
}): number {
  let max = sheet.maxHp;
  if (sheet.abilities && sheet.equipment?.length && sheet.level) {
    // An Amulet of Health's 19, or a Belt of Dwarvenkind's +2 to at most 20.
    const set = itemAbilityScore("con", sheet.abilities.con, sheet.equipment, sheet as Wearer);
    if (set > sheet.abilities.con) {
      const modOf = (score: number) => Math.floor((score - 10) / 2);
      max += (modOf(set) - modOf(sheet.abilities.con)) * sheet.level;
    }
  }
  // Inured to Undeath: a maximum that cannot be reduced is not halved
  // (ar-ws-inured-logic.ts).
  const level = sheet.exhaustion ?? 0;
  if (level < 4 || maxHpCannotFall(sheet)) {
    return level >= 4 ? max : exhaustionMaxHp(level, max);
  }
  const drain = sheet.conditions ? maxHpRiders(sheet.conditions, sheet.conditionMeta as ConditionMetaMap | undefined).drain : 0;
  // Never below 1 by the halving: the drain that takes the last of it kills,
  // and says so itself (enemy-hit.ts drainMaxHp).
  return drain > 0 ? Math.max(1, exhaustionMaxHp(level, max + drain) - drain) : exhaustionMaxHp(level, max);
}

// Advantage effect of exhaustion on a d20 roll: level 1+ = disadvantage on
// ability checks (and skill checks); level 3+ = disadvantage on attacks and
// saves too.
export function exhaustionRollState(
  level: number,
  kind: "skill_check" | "ability_check" | "saving_throw" | "initiative" | "attack",
): { advantage: AdvantageState; note: string | null } {
  if (level >= 3 && (kind === "saving_throw" || kind === "attack")) {
    return {
      advantage: "disadvantage",
      note: `exhaustion ${level}: disadvantage on ${kind === "attack" ? "attack rolls" : "saving throws"}`,
    };
  }
  if (level >= 1 && (kind === "skill_check" || kind === "ability_check" || kind === "initiative")) {
    return { advantage: "disadvantage", note: `exhaustion ${level}: disadvantage on ability checks` };
  }
  return { advantage: "none", note: null };
}

// One-line summary for prompts and panels.
export function describeExhaustion(level: number): string {
  const effects = [
    level >= 1 ? "disadvantage on ability checks" : null,
    level >= 2 ? "speed halved" : null,
    level >= 3 ? "disadvantage on attacks and saves" : null,
    level >= 4 ? "hit point maximum halved" : null,
    level >= 5 ? "speed 0" : null,
    // SRD 5.1: "6: Death." Listed as level 5, a hero at 6 read as one who
    // could not move.
    level >= 6 ? "death" : null,
  ].filter(Boolean);
  return `exhaustion level ${level}${effects.length ? ` (${effects.join("; ")})` : ""}`;
}

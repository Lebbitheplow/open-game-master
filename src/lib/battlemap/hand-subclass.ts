// The subclass features the authored layer resolves (src/lib/srd/authored-
// effects.ts), as the Hand and the sheet offer them: each spend a card
// played with use_resource by the feature's own name (Kensei's Shot, Shadow
// Step, Psychic Blades...), Intimidating Presence aimed at a creature, and the
// once-chosen options (Totem Spirit, Aspect of the Beast...) as a pick on the
// sheet. Each card carries the engine's own gate and pool, so a card is never
// offered for a spend use_resource would refuse for want of the feature.
//
// Pure; scripts/test-hand-engine.mjs drives it.
import { paidMoveAim } from "@/lib/battlemap/hand-paid-move";
import { spendPaidMove } from "@/lib/srd/paid-move-rows";
import { hasMessage, type Locale } from "@/lib/i18n/translate";
import { attunedItems } from "@/lib/dm/soul-of-artifice";
import { SNEAK_HIT, WEAPON_HIT } from "@/lib/dm/action-budget";
import { DIVINE_SMITE_LANDED } from "@/lib/dm/divine-marks";
import { heldFlames } from "@/lib/dm/cauterizing-flames-logic";
import { NATURAL_HIT, chargedFeet } from "@/lib/srd/mt-fb-run";
import { pendingSurge, surgeOf } from "@/lib/srd/mt-fb-surge-state";
import { BOW_HIT, NO_ROLL, shotsKnown } from "@/lib/srd/mt-fb-arcane-shot";
import { spellHurt } from "@/lib/dm/spell-damage-logic";
import { chaosFaces, WILD_SURGE_TABLE } from "@/lib/srd/ar-ws-wild-surge-table";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { castFirstReason, levelledCastThisTurn } from "@/lib/dm/ar-ws-tempest-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { translate } from "@/lib/messages-logic";

type T = ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale };
const enT: T = (key, vars) => translate("en", key, vars);
import { computeSheetDerived } from "@/lib/srd";
import { formulaMods } from "@/lib/srd/proficiency";
import { authoredSpendFor, gateHolds, heldAuthored, resolveFormula, type AuthoredSpend, type HeldAuthored } from "@/lib/srd/authored-effects";
import { resourceDef, resourceName, type ResourceDef } from "@/lib/srd/class-resources";
import { classFeatureName } from "@/lib/content/names";
import { resourceDisplayName, resourceGuidance } from "@/lib/srd/class-resources-fr";
import { otherPrice } from "@/lib/srd/counter-rules";
import type { SpendAction } from "@/lib/srd/authored-effects-types";
import { holdsFeature } from "@/lib/srd/trait-rules";
import {
  CHOSEN_CREATURES,
  costGate,
  gated,
  primaryClass,
  standingGate,
  type Gate,
  type HandBoardFacts,
  type HandCard,
  type HandCost,
  type HandShares,
  type HandTarget,
  type HandTurn,
  failedSaveGate,
  rerollGate,
} from "@/lib/battlemap/hand-core";
import { mrCardGate } from "@/lib/battlemap/mt-mr-hand";
import { textKey } from "@/lib/language/text-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { DISARMED, freeSpendKey } from "@/lib/srd/genre-b-steampunk-attacks";
import { iconPath, isPainted } from "@/lib/icons";
import { inFightOf } from "@/lib/battlemap/hand-counters";
import { TRIGGERED_COUNTERS } from "@/lib/srd/trigger-table";
import { dealtByTrigger } from "@/lib/battlemap/hand-react-triggers";
import { taleAimsAt } from "@/lib/srd/spirit-tales-table";
import { DARK_FANTASY_AIM } from "@/lib/srd/genre-a-dark-fantasy-plays";

type SpendDoes = AuthoredSpend["does"];

const COST: Record<string, HandCost> = { action: "action", bonus: "bonus", reaction: "reaction", none: "free" };

// A variant's word as a pick reads on a card: "bear" as "Bear".
export const pickLabel = (value: string, t: T = enT) => {
  const label = value.replace(/^./, (c) => c.toUpperCase());
  return hasMessage(t.locale, label, "ability.option") && ["attack", "check", "save"].includes(value) ? t(label, { context: "ability.option" }) : label;
};

// A localized choice keeps the original phrase label for composeSentence.
export function pickOption(value: string, t: T = enT) {
  const label = pickLabel(value, t), engineLabel = pickLabel(value);
  return { value, label, ...(label !== engineLabel ? { engineLabel } : {}) };
}

function targetOf(does: SpendDoes): HandTarget {
  if (does.kind === "buff") {
    // A quarry (Hexblade's Curse) marks a creature, and the engine asks which.
    return does.target === "enemy" || does.quarry ? "enemy" : does.target === "ally" || does.target === "creature" ? "ally" : "self";
  }
  if (does.kind === "save_effect" || does.kind === "insight_contest" || does.kind === "die_damage") return "enemy";
  // A spirit tale is told at a foe, or at a friend for one that heals: the
  // tale held decides, read in spendCards (spirit-tales-table.ts taleAimsAt).
  if (does.kind === "release_tale") return "enemy";
  // The creatures of the player's choice: aimed at one, the others added.
  if (does.kind === "save_area" && does.chosen) return "enemy";
  // The creature the hit landed on (Blade Flourish, Gathered Swarm's push),
  // and the creatures an area report rolls for (counter-saves.ts): the
  // engine asks for targetEnemyId, which a card aimed at nothing never sent.
  if (does.kind === "flourish" || does.kind === "swarm_push" || does.kind === "aoe_report") return "enemy";
  // A heal only (an Experimental Elixir's healing) goes to the creature fed it.
  if (does.kind === "flames" && does.healOnly) return "ally";
  // A slot given back to the creature touched (Bolstering Magic).
  if (does.kind === "regain_slot") return "ally";
  // The creature Hunter's Sense reads (authored-spend-divine.ts).
  if (does.kind === "reveal_defenses") return "enemy";
  // The ally Inspiring Smite shares its temporary hit points with.
  if (does.kind === "smite_temp_hp") return "ally";
  // The creature whose armor or weapon Blessing of the Forge blesses.
  if (does.kind === "forge_blessing") return "ally";
  // The creature standing in a spectral flame: healed or burned.
  if (does.kind === "cauterizing") return does.mode === "heal" ? "ally" : "enemy";
  // The creature whose thoughts Read Thoughts reads (authored-spend-divine-clr.ts).
  if (does.kind === "read_thoughts") return "enemy";
  // A monk's or a rogue's own spend says who it is aimed at.
  if (does.kind === "mr") return does.aims ?? "none";
  // The creature warded (Bastion of Law), the holder or an ally in reach.
  if (does.kind === "damage_ward") return "ally";
  // The charmed creature whose memory Alter Memories reaches (ar-ws-alter-memories.ts).
  if (does.kind === "strip_memory") return "enemy";
  if (does.kind === "dark_fantasy") return DARK_FANTASY_AIM[does.play];
  // A horror counter says what it is aimed at (genre-a-horror-spends.ts).
  if (does.kind === "horror_spend") return does.aim ?? "none";
  // A mystery class's own spend says what it is aimed at (genre-b-mystery-spends.ts).
  if (does.kind === "mystery") return does.target ?? "none";
  // The creator audit's second genre pass (genre-cc-a-spends.ts).
  if (does.kind === "genre_cc") return does.aim ?? "none";
  // A sermon that names its ally (Flock's Shepherd).
  if (does.kind === "wastes") return does.target ?? "none";
  return "none";
}

// A save whose failure makes the creature attack another of the holder's
// choice (Infectious Fury: src/lib/dm/mt-fb-spend.ts forcedStrikePlan): the
// card is aimed at the creature that saves and takes the one it attacks as
// a second creature, sent with it in targetEnemyIds.
const forcedVictim = (does: SpendDoes) => does.kind === "save_effect" && Boolean(does.strikes);
const VICTIM: HandShares = { count: 2, unit: "creature", stack: false, min: 2, attacks: true };

// The kinds the engine resolves only on a creature in a fight.
const FIGHT_ONLY = new Set<SpendDoes["kind"]>(["save_effect", "die_damage", "flourish", "swarm_push", "insight_contest", "reveal_defenses", "strip_memory"]);
// The effects that read their feature's own choice (Storm Aura's environment,
// src/lib/dm/authored-spend-effects.ts stormAura): with nothing chosen the
// engine refuses them, so their card is shut until the choice is made. A
// spend beside a choice it does not read (Bottled Respite beside the genie's
// kind) is taken either way and stays open.
const READS_CHOICE = new Set<SpendDoes["kind"]>(["storm_aura"]);

// The summons built out of a fight only: the steel defender is made as a long
// rest ends, or rebuilt after the fight (src/lib/dm/summon-defender.ts).
const BUILT_OUT_OF_A_FIGHT = [textKey("Steel Defender")];

// The option an aim plays, or the spend's own.
function aimDoes(does: SpendDoes, variant: string | undefined): SpendDoes {
  return does.kind === "variants" && variant ? (does.options[variant]?.does ?? does) : does;
}

// A spend aimed at a creature the holder must see (its row's sight flag), which
// the engine refuses while they are blinded. One that takes the allies it sees
// (Watcher's Will) leaves the unseen out instead, so it stays open.
function sightBound(does: SpendDoes): boolean {
  if (!("sight" in does) || !does.sight) return false;
  // The creatures of the player's choice that they can see (Champion
  // Challenge): a blinded holder sees none, and the engine finds nothing in reach.
  if (does.kind === "save_area") return Boolean(does.chosen) && does.sight === true;
  return does.kind === "save_effect" || does.kind === "reveal_defenses" || (does.kind === "buff" && (does.target === "enemy" || Boolean(does.quarry)));
}

// The sight a card aimed at a foe carries (HandCard.sight): the spend's own
// flag, which use_resource reads (authored-spend-effects.ts unseenBecause),
// for one creature (sightBound) or the creatures of the player's choice an
// area takes (Champion Challenge leaves the unseen out of its reach).
function sightOf(does: SpendDoes, target: HandTarget): Pick<HandCard, "sight"> {
  if (target !== "enemy" || !("sight" in does) || !does.sight) return {};
  // A "seesHolder" area of the player's choice (Charm Animals and Plants) is
  // not shut by a blinded holder, but its chips still follow the board.
  if (!sightBound(does) && !(does.kind === "save_area" && does.chosen)) return {};
  return { sight: does.sight === "seesHolder" ? "seesHolder" : true };
}

// The reach a spend holds its creatures to, printed on the card.
function reachOf(does: SpendDoes, t: T = enT): string {
  // Options aimed alike share one card, which says the widest reach.
  const feet = does.kind === "variants"
    ? Math.max(0, ...Object.values(does.options).map((option) => ("rangeFt" in option.does && typeof option.does.rangeFt === "number" ? option.does.rangeFt : 0))) || null
    : "rangeFt" in does && typeof does.rangeFt === "number" ? does.rangeFt : null;
  return feet ? t("{feet} ft", { feet }) : "";
}

function linesOf(does: SpendDoes, t: T = enT): { dice: string; condition: string } {
  switch (does.kind) {
    case "buff":
      // A buff with variants names none on its face: the player picks.
      if (does.variants) return { dice: "", condition: "" };
      return { dice: typeof does.condition === "string" ? does.condition : does.condition[0]?.[1] ?? "", condition: typeof does.condition === "string" ? does.condition : "" };
    case "save_effect":
    case "save_area":
    case "aoe_report":
      return { dice: t("{ability} save", { ability: does.save.toUpperCase(), context: "table.hand.spell.saveOnly" }), condition: "condition" in does ? (does.condition ?? "") : "" };
    case "temp_hp":
      return { dice: t("temp hp"), condition: "" };
    case "teleport":
      return { dice: t("{feet} ft", { feet: does.feet }), condition: "" };
    case "die_damage":
      return { dice: `+${typeof does.dice === "string" ? does.dice : "dice"} ${does.type}`, condition: "" };
    default:
      return { dice: "", condition: "" };
  }
}

// Whether a spend is played from the Hand as its own card: subclassSpendCards
// deals it, and hand-spells.ts featureCards leaves its counter to this card, so
// the card carries the spend's name, target and gate. A counter's own card sent
// its id and no target, and a capstone spent its use for nothing.
export function playedAsSpendCard(sheet: CharacterSheet, name: string): boolean {
  const found = authoredSpendFor(sheet, name);
  if (!found) return false;
  const { spend, held } = found;
  return spend.fight !== "out" && spend.does.kind !== "choose" && (spendAction(spend) !== "reaction" || aimedReaction(spend)) && !triggeredSpend(spend) && gateHolds(spend.gate, sheet, held);
}

// A spend paid from a counter trigger-table.ts holds (authored-spends.ts
// answers its record before anything is spent).
function triggeredSpend(spend: AuthoredSpend): boolean {
  return Boolean(spend.pool && TRIGGERED_COUNTERS.includes(spend.pool.id));
}

// A reaction that heals one creature or burns another (Cauterizing Flames): one
// card per aim, as Arcane Jolt has. As one plain reaction card it sent neither
// the pick nor a target, and the engine refused it every time.
function aimedReaction(spend: AuthoredSpend): boolean {
  // Cauterizing Flames' heal or burn, each aimed at the creature in a flame.
  const options = spend.does.kind === "variants" ? Object.values(spend.does.options) : [];
  return spendAction(spend) === "reaction" && (spend.does.kind === "flames" || (options.length > 0 && options.every((option) => option.does.kind === "cauterizing")));
}

// The turn's cost as the engine charges it (authored-spends.ts prepareCost):
// the spend's own, else its same-named counter's; a spend that names none
// costs nothing of the turn (Arcane Jolt rides the hit, Psychic Blades the
// attack), and one with variants is priced by the variant played.
function spendAction(spend: AuthoredSpend): SpendAction | NonNullable<ResourceDef["action"]> {
  return spend.action ?? ownCounter(spend)?.action ?? (spend.does.kind === "variants" ? "action" : "none");
}

// The counter of a spend's own name (Elder Champion's sub_elder_champion),
// or null for a spend paid from a shared pool (ki, Bardic Inspiration).
function ownCounter(spend: AuthoredSpend) {
  const own = spend.pool ? resourceDef(spend.pool.id) : null;
  return own?.displayName === spend.name ? own : null;
}

// One card per spend the character holds that is played in a fight. `taken`
// names the cards dealt before these (a spend with a counter of its own name
// is dealt where that counter's card sat, counterSpendCards) so none shows
// twice.
export function subclassSpendCards(sheet: CharacterSheet, turn: HandTurn, taken: Set<string>, board?: HandBoardFacts, t: T = enT): HandCard[] {
  const cards: HandCard[] = [];
  for (const held of heldAuthored(sheet)) {
    for (const spend of held.entry.spends ?? []) {
      if (taken.has(textKey(spend.name))) continue;
      const dealt = spendCards(sheet, turn, held, spend, board, t);
      if (dealt.length) taken.add(textKey(spend.name));
      cards.push(...dealt);
    }
  }
  return cards;
}

// The cards of the spend a counter of its own name stands for, dealt in the
// counter's place among the feature cards (hand-spells.ts featureCards): dealt
// after every other feature, a level 20 paladin's capstone went behind More.
export function counterSpendCards(sheet: CharacterSheet, turn: HandTurn, name: string, t: T = enT, board?: HandBoardFacts): HandCard[] {
  const found = authoredSpendFor(sheet, name);
  // Only who a move reaches is passed on (hand-paid-move.ts): these cards
  // were dealt with no other fact of the board, and still are.
  return found ? spendCards(sheet, turn, found.held, found.spend, board?.moves ? { moves: board.moves } : undefined, t) : [];
}

// The ways a spend aims, each its own card: one, or for a spend that either
// burns a creature or heals one (Arcane Jolt: "either deal an extra 2d6 force
// damage to the target, or ... restores a number of hit points equal to 2d6"),
// one at an enemy and one at an ally, so each posts the target it needs.
// `key`: what tells two aims of one spend apart on the card's id when no variant does.
type Aim = { variant?: string; key?: string; label?: string; target: HandTarget; dice: string; heals: boolean; afterWeaponHit?: boolean; action?: SpendAction; reach?: string };

function aimsOf(does: SpendDoes, level: number, mods: Record<string, number>, t: T = enT): Aim[] {
  if (does.kind === "flames") {
    const dice = resolveFormula(does.formula, level, mods);
    const heal = { variant: "heal", label: t("healing"), target: "ally" as const, dice: t("heals {dice}", { dice }), heals: true };
    return does.healOnly ? [{ ...heal, variant: undefined, label: undefined }] : [{ variant: "burn", label: does.type, target: "enemy", dice: `+${dice} ${does.type}`, heals: false }, heal];
  }
  // Turn the Tide, Balm of Peace: every hurt ally in reach, with no aim.
  if (does.kind === "heal_area") {
    return [{ target: "none", dice: t("heals {dice}", { dice: resolveFormula(does.formula, level, mods) }), heals: true }];
  }
  // Options aimed differently (Telekinetic Adept's thrust at the creature
  // hit, its leap at the psi warrior): one card each, so each sends its aim.
  if (does.kind === "variants") {
    const options = Object.entries(does.options);
    // Cauterizing Flames: its fire card and its healing card, worded as the
    // flames the druid raises (cauterizing-flames.ts).
    if (options.length && options.every(([, option]) => option.does.kind === "cauterizing")) {
      return options.flatMap(([variant, option]): Aim[] => {
        const flame = option.does;
        if (flame.kind !== "cauterizing") return [];
        const dice = resolveFormula(flame.formula, level, mods);
        return flame.mode === "heal"
          ? [{ variant, label: "healing", target: "ally" as const, dice: `heals ${dice}`, heals: true }]
          : [{ variant, label: flame.type, target: "enemy" as const, dice: `${dice} ${flame.type}`, heals: false }];
      });
    }
    const targets = new Set(options.map(([, option]) => targetOf(option.does)));
    if (targets.size > 1 || options.some(([, option]) => forcedVictim(option.does))) {
      return options.map(([variant, option]) => ({ variant, label: pickLabel(variant, t), target: targetOf(option.does), dice: linesOf(option.does, t).dice, heals: false, afterWeaponHit: option.afterWeaponHit, action: option.action, reach: reachOf(option.does, t) }));
    }
  }
  const lines = linesOf(does, t);
  if (does.kind === "buff" && does.target === "creature") {
    return [{ target: "ally", dice: lines.dice, heals: false }, { key: "foe", label: t("foe"), target: "enemy", dice: lines.dice, heals: false }];
  }
  return [{ target: targetOf(does), dice: lines.dice, heals: false }];
}

function spendCards(sheet: CharacterSheet, turn: HandTurn, held: HeldAuthored, spend: AuthoredSpend, board?: HandBoardFacts, t: T = enT): HandCard[] {
  const does = spend.does;
  // The counter of this spend's own name. Its card's id, cost and uses line
  // carry over, so a seat the player arranged holds and Hidden Paths, whose
  // variants price themselves, stays a bonus action.
  const counter = ownCounter(spend);
  const locale = t.locale ?? "en";
  const featureLabel = classFeatureName(primaryClass(sheet), held.feature, locale);
  const spendLabel = classFeatureName(primaryClass(sheet), spend.name, locale);
  const poolLabel = (id: string) => resourceDisplayName(id, locale) ?? resourceName(id);
  // A spend that answers a record (Master of Hexes after the cursed creature's
  // death) is dealt by the trigger cards when it is open (hand-react-triggers.ts).
  // A spend whose counter waits on a trigger (Call the Hunt's rage just
  // entered) is dealt when the trigger opens (hand-react-triggers.ts), never
  // on the holder's own turn: the engine refuses it until then.
  if (triggeredSpend(spend)) return [];
  // A spend a feature makes free once a turn costs nothing while that use is
  // unspent (src/lib/srd/genre-b-steampunk-attacks.ts, as use_resource charges it).
  const action = freeSpendKey(sheet, spend.name, turn.myTurn ? (turn.marks ?? []) : undefined) ? "none" : spendAction(spend);
  if (spend.gm || spend.fight === "out" || does.kind === "choose" || (action === "reaction" && !aimedReaction(spend)) || !gateHolds(spend.gate, sheet, held) || dealtByTrigger(spend.name)) return [];
  // Backup Rig answers a disarm: its card is dealt while the holder carries
  // the mark, never on a turn with nothing to take back (the engine refuses
  // it there, src/lib/dm/genre-b-steampunk-spends.ts rearm).
  if (does.kind === "steampunk" && does.what === "rearm" && !sheet.conditions.some((entry) => isConditionNamed(entry, DISARMED))) return [];
  const cost = COST[action] ?? "action";
  const pool = spend.pool;
  const state = pool ? sheet.resources[pool.id] : undefined;
  const left = state ? state.max - state.used : null;
  const lines = linesOf(does, t);
  const perUnit = Boolean(pool?.perUnit);
  const need = pool?.optional ? 0 : pool?.amount ?? 1;
  const poolGate: Gate =
    // The other price the counter's row names still pays (counter-rules.ts
    // otherPrice), as authored-spends.ts charges it.
    state && left !== null && left < need && !perUnit && !(pool && ownOtherPrice(pool.id, sheet))
      ? {
          // A counter of the spend's own name is its uses, not a raw id.
          reason: counter
            ? t("{spend} has no use left ({left}/{max}). It comes back after a rest.", { spend: spendLabel, left, max: state!.max })
            : t("{spend} needs {need} and {name} has {left} {pool} left. It comes back after a rest.", { spend: spendLabel, need, name: sheet.name, left, pool: poolLabel(pool!.id) }),
          spent: true,
        }
      : null;
  const fixed = spend.variantFrom ? (heldAuthored(sheet).find((entry) => textKey(entry.feature) === textKey(spend.variantFrom!))?.choice ?? null) : null;
  const aims = aimsOf(does, held.level, formulaMods(computeSheetDerived(sheet)), t)
    .filter((aim) => !fixed || !aim.variant || textKey(aim.variant) === textKey(fixed))
    .map((aim) => (does.kind === "release_tale" ? { ...aim, target: taleAimsAt(sheet) } : aim));
  return aims.map((aim) => {
    const aimCost = aim.action ? (COST[aim.action] ?? cost) : cost;
    const card: HandCard = {
      id: `${counter ? `feature:${counter.id}` : `feature:authored:${textKey(spend.name).replace(/\s+/g, "-")}`}${(aim.variant ?? aim.key) && aims.length > 1 ? `:${aim.variant ?? aim.key}` : ""}`,
      type: aim.heals ? "mend" : does.kind === "save_effect" || does.kind === "save_area" ? (lines.condition ? "control" : "spell") : does.kind === "buff" ? "ward" : "feature",
      name: aim.label && aims.length > 1 ? `${spend.name} (${aim.label})` : spend.name,
      ...(does.kind === "save_area" && does.chosen ? { shares: CHOSEN_CREATURES } : {}),
      ...(forcedVictim(aimDoes(does, aim.variant)) ? { shares: VICTIM } : {}),
      cost: aimCost,
      range: aim.reach || reachOf(does, t) || (aim.target === "self" || aim.target === "none" ? t("Self", { context: "table.hand.range.self" }) : ""),
      // A reaction's fire is the whole of it, not a rider's extra damage.
      dice: action === "reaction" ? aim.dice.replace(/^\+/, "") : aim.dice,
      roll: does.kind === "save_effect" || does.kind === "save_area" ? t("no attack") : t("no roll", { context: "table.hand.roll.none" }),
      rules: t("{feature}: the server resolves it.", { feature: featureLabel }),
      // The counter's reminder, which its own card used to show on hover.
      ...(counter ? { description: resourceGuidance(counter.id, locale) ?? counter.guidance } : {}),
      resource: counter && state && left !== null ? t("Uses {left}/{max}", { left, max: state.max }) : state && left !== null ? `${poolLabel(pool!.id)} ${left}/${state.max}` : "",
      condition: lines.condition,
      // A shared pool's option with no painting of its own wears the pool's, as
      // its option card did (hand-options.ts).
      icon: { kind: "feature", key: pool && !isPainted(iconPath("feature", spend.name)) && isPainted(iconPath("feature", resourceName(pool.id))) ? resourceName(pool.id) : spend.name, family: `class-${primaryClass(sheet)}` },
      target: aim.target,
      toHit: null,
      damage: null,
      damageType: "",
      heals: aim.heals,
      save: null,
      melee: false,
      disabled: null,
      spent: false,
      // A spend by amount (Sharpen the Blade, Touch of the Long Death): the
      // player says how much in the box.
      // Performance of Creation: the player names the item in the box.
      compose: perUnit || does.kind === "create_item",
      ...(perUnit ? { unit: pool!.id === "ki" ? "ki" : "points" } : {}),
      ...(pool ? { pool: pool.id } : {}),
      intent:
        action === "reaction"
          ? { card: "reaction", feature: spend.name, ...(aim.variant ? { variant: aim.variant } : {}) }
          : { card: "feature", resourceId: spend.name, ...(aim.variant ? { variant: aim.variant } : {}) },
      ...((does.kind === "buff" || does.kind === "wastes") && does.othersOnly ? { othersOnly: true } : {}),
      ...sightOf(aimDoes(does, aim.variant), aim.target),
      // Alter Memories reaches a creature the wizard has charmed: the aim bar
      // offers the charmed alone, and the engine judges whose charm it is.
      ...(does.kind === "strip_memory" ? { aimHolds: "charmed" } : {}),
    };
    // A spend that moves a creature picks it and its square on a live board
    // (hand-paid-move.ts).
    // The option played: the card's own, else the one a choice made elsewhere
    // fixes (Lunar Phenomenon releases the phase Lunar Embodiment is in).
    const played = aim.variant ?? (does.kind === "variants" && fixed ? Object.keys(does.options).find((option) => textKey(option) === textKey(fixed)) : undefined);
    // One option of a card that picks among several (Hidden Paths' touch,
    // beside the option that moves the druid) asks for its creature only
    // while that option is the pick: `when`. Its own option goes with no
    // square picked, as it did.
    const picks: Array<[string | undefined, SpendDoes]> = played || does.kind !== "variants" ? [[played, aimDoes(does, played)]] : Object.entries(does.options).map(([variant, option]) => [variant, option.does]);
    for (const [variant, moved] of picks) {
      const move = spendPaidMove(moved);
      if (move && action !== "reaction" && !(move.alone && variant && !played)) {
        Object.assign(card, paidMoveAim(move, { name: spend.name, variant, ...(variant && !played ? { when: variant } : {}) }, board, t));
        break;
      }
    }
    // Controlled Chaos picks one of the two wild magic rolls the surge left.
    if (does.kind === "chaos_pick") {
      card.choice = { arg: "variant", label: t("Surge", { context: "table.hand.pick.surge" }), options: chaosFaces(sheet).map((face) => ({ value: String(face), label: `${face}: ${WILD_SURGE_TABLE[face - 1]?.name ?? "?"}` })) };
    }
    // Soul of Artifice readies one of the items attuned.
    if (does.kind === "soul_ready") {
      card.choice = { arg: "variant", label: t("Attunement to end"), options: attunedItems(sheet).map((name) => ({ value: name, label: name })) };
    }
    if (does.kind === "buff" && does.variants) {
      // One pick per outcome: Adjust Density's "halve" is another word for "lighter".
      const seen = new Set<string>();
      const options = Object.entries(does.variants).filter(([, outcome]) => !seen.has(outcome) && Boolean(seen.add(outcome)));
      card.choice = {
        arg: "variant",
        label: t("Choose"),
        options: options.map(([value]) => pickOption(value, t)),
      };
    }
    if (does.kind === "variants" && aims.length === 1) {
      card.choice = {
        arg: "variant",
        label: t("Choose"),
        options: Object.entries(does.options)
          .filter(([, option]) => option.does.kind !== "wild_surge" || !option.does.pick || (pendingSurge(sheet) ?? []).includes(option.does.pick) || !pendingSurge(sheet))
          .filter(([, option]) => option.does.kind !== "arcane_shot" || shotsKnown(sheet.features).includes(option.does.option))
          // The option a choice made elsewhere fixes is the only one the
          // engine takes (Lunar Phenomenon's phase): the card offered all
          // three, and sent the first whatever the phase was.
          .filter(([value]) => !played || value === played)
          .map(([value]) => pickOption(value, t)),
      };
    }
    return gated(
      card,
      does.kind === "reroll_save" ? rerollGate(sheet, turn, t) : standingGate(sheet, turn, cost === "reaction" ? "reaction" : cost === "bonus" ? "bonus" : cost === "free" ? "free" : "action", t),
      poolGate,
      (aim.afterWeaponHit ?? spend.afterWeaponHit) && turn.myTurn && !(turn.marks ?? []).some((mark) => mark.startsWith(WEAPON_HIT))
        ? { reason: t("{name} rides a weapon hit: land one this turn first.", { name: spend.name }), spent: false }
        : null,
      // What brings a pool back waits for the pool to be short, as the engine
      // does (authored-spend-effects.ts restore): Psionic Recovery with every
      // die in hand has nothing to regain.
      (() => {
        const aimed = aimDoes(does, aim.variant);
        const back = aimed.kind === "restore" ? sheet.resources[aimed.pool] : undefined;
        return aimed.kind === "restore" && back && back.used <= 0
          ? { reason: t("{name}'s {pool} is full: {feature} has nothing to bring back.", { name: sheet.name, pool: poolLabel(aimed.pool), feature: spend.name }), spent: false }
          : null;
      })(),
      // Cauterizing Flames answers a creature in one of the druid's flames.
      does.kind === "chaos_pick" && !chaosFaces(sheet).length
        ? { reason: t("{name} picks between two wild magic rolls a surge has just made, and none is waiting.", { name: spend.name }), spent: false }
        : null,
      does.kind === "soul_ready" && !attunedItems(sheet).length
        ? { reason: t("{feature} ends an attunement, and {name} is attuned to nothing.", { feature: spend.name, name: sheet.name }), spent: false }
        : null,
      aimDoes(does, aim.variant).kind === "cauterizing" && !heldFlames(sheet).length
        ? { reason: t("{feature} answers a creature entering a spectral flame, and none burns for {name} now.", { feature: spend.name, name: sheet.name }), spent: false }
        : null,
      // Inspiring Smite comes right after a Divine Smite (authored-spend-divine.ts).
      aimDoes(does, aim.variant).kind === "smite_temp_hp" && !(turn.marks ?? []).includes(DIVINE_SMITE_LANDED)
        ? { reason: t("{name} comes right after a Divine Smite: land one this turn first.", { name: spend.name }), spent: false }
        : null,
      // What rides a natural weapon's hit waits for one, and what ends a
      // condition waits for the condition, as the engine does
      // (src/lib/dm/mt-fb-charge.ts naturalHitRefusal, mt-fb-spend.ts cleanse).
      // Mantle of Inspiration with nobody the bard can see in reach, as the
      // spend refuses it (authored-spend-effects.ts temp_hp).
      board?.alone?.includes(spend.name)
        ? { reason: t("{feature} takes creatures {name} can see, and there is none in reach.", { feature: spend.name, name: sheet.name }), spent: false }
        : null,
      spend.afterNaturalHit && turn.myTurn && !(turn.marks ?? []).some((mark) => mark.startsWith(NATURAL_HIT))
        ? { reason: t("{name} rides a hit of a natural weapon (bite, claws or tail): land one this turn first.", { name: spend.name }), spent: false }
        : null,
      (() => {
        const aimed = aimDoes(does, aim.variant);
        return aimed.kind === "cleanse" && !sheet.conditions.some((entry) => aimed.conditions.some((name) => isConditionNamed(entry, name)))
          ? { reason: t("{feature} ends being {conditions}, and {name} is neither.", { feature: spend.name, conditions: aimed.conditions.map((name) => conditionWord(name, t, (t as { locale?: Locale }).locale ?? "en")).join(t(" or ")), name: sheet.name }), spent: false }
          : null;
      })(),
      // An Arcane Shot goes with an option the archer knows, on an arrow that
      // hit this turn; the two loosed with no attack roll need no hit
      // (src/lib/dm/mt-fb-arcane-shot.ts).
      (() => {
        if (does.kind !== "variants" || !Object.values(does.options).some((option) => option.does.kind === "arcane_shot")) {
          return null;
        }
        const known = shotsKnown(sheet.features);
        if (!known.length) {
          return { reason: t("{name} needs its options chosen on the sheet first.", { name: spend.name }), spent: false };
        }
        const rides = (turn.marks ?? []).some((mark) => mark.startsWith(BOW_HIT));
        return turn.myTurn && !rides && !known.some((shot) => NO_ROLL.includes(shot))
          ? { reason: t("{name} rides an arrow from a shortbow or longbow that hit this turn: land one first.", { name: spend.name }), spent: false }
          : null;
      })(),
      // A Wild Surge's choice waits for two rolls, and its repeat for its
      // effect to be the surge in force (src/lib/srd/mt-fb-surge-state.ts).
      does.kind === "variants" && Object.values(does.options).some((option) => option.does.kind === "wild_surge") && !pendingSurge(sheet)
        ? { reason: t("{name} chooses between two Wild Surge rolls, and none is waiting.", { name: spend.name }), spent: false }
        : null,
      does.kind === "wild_surge" && does.again && surgeOf(sheet) !== does.again
        ? { reason: t("{name} repeats Wild Surge's effect {effect}, which is not the surge in force.", { name: spend.name, effect: does.again }), spent: false }
        : null,
      // A spend that rides a charge waits for the run, as the engine does
      // (src/lib/dm/mt-fb-charge.ts).
      spend.chargeFeet && turn.myTurn && chargedFeet(turn.marks) < spend.chargeFeet
        ? { reason: t("{name} follows a run of at least {feet} feet straight at the creature, then a hit on it.", { name: spend.name, feet: spend.chargeFeet }), spent: false }
        : null,
      // What answers a Sneak Attack waits for the hit that dealt it, as the
      // engine does (src/lib/dm/sneak-answer.ts).
      (() => {
        const aimed = aimDoes(does, aim.variant);
        return aimed.kind === "die_damage" && aimed.afterSneak && turn.myTurn && !(turn.marks ?? []).some((mark) => mark.startsWith(SNEAK_HIT));
      })()
        ? { reason: t("{name} answers a Sneak Attack: land one this turn first.", { name: spend.name }), spent: false }
        : null,
      // An attack added to the Attack action waits for that action to begin,
      // as the engine does (turn-budget.ts grantActionAttack).
      aimDoes(does, aim.variant).kind === "action_attack" && (!turn.myTurn || turn.attacksMade <= 0 || turn.castThisAction === true)
        ? { reason: t("{name} adds an attack to the Attack action: make its first attack first.", { name: spend.name }), spent: false }
        : null,
      // Power Surge: after a wizard spell of this turn hurt a creature.
      spend.afterSpellDamage && turn.myTurn && !spellHurt(turn.marks).length
        ? { reason: t("{name} rides a wizard spell's damage: hurt a creature with one this turn first.", { name: spend.name }), spent: false }
        : null,
      // Tempestuous Magic: in a fight, after a spell of 1st level or higher
      // cast this turn (out of one no turn is kept, and the engine takes it).
      spend.afterLevelledCast && inFightOf(turn) === true && turn.myTurn && !levelledCastThisTurn(turn.marks)
        ? { reason: castFirstReason(spend.name, sheet.name), spent: false }
        : null,
      // Aimed at a creature of the fight (the engine answers "there is no
      // fight" out of one): shut until a fight is on. So is a spend whose own
      // counter's row says it is used only in a fight (ResourceDef.fightOnly,
      // the flag the counter's plain card reads: The Crown Descends).
      inFightOf(turn) === false && (aim.afterWeaponHit || spend.afterWeaponHit || spend.afterSpellDamage || FIGHT_ONLY.has(aimDoes(does, aim.variant).kind) || counter?.fightOnly)
        ? { reason: t("{name} is used in a fight, on a creature in it.", { name: spend.name }), spent: false }
        : null,
      // Built out of a fight (the engine answers "it cannot be made in the
      // middle of one"): shut while a fight is on.
      does.kind === "summon" && BUILT_OUT_OF_A_FIGHT.includes(textKey(does.form)) && inFightOf(turn) === true
        ? { reason: t("{name} is built at the end of a long rest, or rebuilt after the fight: not in the middle of one.", { name: spend.name }), spent: false }
        : null,
      // Nothing chosen yet for an effect that reads its feature's choice.
      (() => {
        const choice = READS_CHOICE.has(does.kind) && !held.choice ? held.entry.spends?.find((other) => other.does.kind === "choose") : undefined;
        return choice ? { reason: t("{feature} takes {name}'s {choice}, and none is chosen yet.", { feature: spend.name, name: sheet.name, choice: choice.name }), spent: false } : null;
      })(),
      // "A creature you can see": none while the holder is blinded.
      sightBound(aimDoes(does, aim.variant)) && sheet.conditions.some((entry) => isConditionNamed(entry, "blinded"))
        ? { reason: t("{name} takes a creature {who} can see, and they are blinded.", { name: spend.name, who: sheet.name }), spent: false }
        : null,
      mrCardGate(sheet, turn, spend, board, t),
      aimCost === "free" ? null : costGate(aimCost, turn, sheet, spend.name, t),
      does.kind === "reroll_save" ? failedSaveGate(spend.name, turn, t) : null,
    );
  });
}

// Intimidating Presence (Berserker 10): the action, one creature within 30
// feet, a WIS save against 8 + proficiency + CHA or frightened until the end
// of the barbarian's next turn (use_resource with targetEnemyId; the engine's
// combat-features.ts rolls it).
export function intimidatingPresenceCards(sheet: CharacterSheet, turn: HandTurn, t: T = enT): HandCard[] {
  if (!holdsFeature(sheet, "intimidating presence")) return [];
  const derived = computeSheetDerived(sheet);
  const dc = 8 + derived.proficiencyBonus + derived.abilityMods.cha;
  const card: HandCard = {
    id: "feature:intimidating-presence",
    type: "control",
    name: "Intimidating Presence",
    cost: "action",
    range: t("{feet} ft", { feet: 30 }),
    dice: t("{ability} save DC {dc}", { ability: "WIS", dc, context: "table.hand.spell.saveDc" }),
    roll: t("no attack"),
    rules: t("Frightened until the end of your next turn; a creature that saves cannot be frightened by it for 24 hours."),
    resource: "",
    condition: t("Frightened"),
    icon: { kind: "feature", key: "Intimidating Presence", family: "class-barbarian" },
    target: "enemy",
    toHit: null,
    damage: null,
    damageType: "",
    heals: false,
    save: { ability: "WIS", dc },
    melee: false,
    disabled: null,
    spent: false,
    compose: false,
    intent: { card: "feature", resourceId: "Intimidating Presence" },
    // "choose one creature that you can see": the chips follow the board's
    // sight, as the engine's refusal does (combat-features.ts).
    sight: true,
  };
  return [
    gated(
      card,
      standingGate(sheet, turn, "action", t),
      sheet.conditions.some((entry) => isConditionNamed(entry, "blinded"))
        ? { reason: t("Intimidating Presence takes a creature {name} can see, and they are blinded.", { name: sheet.name }), spent: false }
        : null,
      costGate("action", turn, sheet, "Intimidating Presence", t),
    ),
  ];
}

// The once-chosen options of the subclass features a character holds
// (Totem Spirit, Aspect of the Beast, Totemic Attunement, Transmuter's Stone,
// Elemental Gift, Armor Model): use_resource by the feature's name with the
// option as the variant, outside a fight. `chosen` is the option the sheet's
// feature name already carries ("Totem Spirit (Bear)"), or null.
export type FeatureChoice = { feature: string; spend: string; options: string[]; chosen: string | null };

export function featureChoices(sheet: CharacterSheet): FeatureChoice[] {
  const out: FeatureChoice[] = [];
  for (const held of heldAuthored(sheet)) {
    for (const spend of held.entry.spends ?? []) {
      if (spend.does.kind !== "choose") continue;
      out.push({ feature: held.feature, spend: spend.name, options: spend.does.options, chosen: held.choice });
    }
  }
  return out;
}

function ownOtherPrice(counterId: string, sheet: CharacterSheet): boolean {
  const def = resourceDef(counterId);
  return Boolean(def && otherPrice(def, sheet));
}

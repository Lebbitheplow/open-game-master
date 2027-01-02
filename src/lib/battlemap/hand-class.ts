// The class options the engine resolves on a player's attack, as the Hand
// offers them: Reckless Attack, Stunning Strike and a blow that knocks out as
// toggles on an attack card, Martial Arts' and Frenzy's bonus-action strikes
// and a monk's Flurry of Blows as cards of their own. Each is judged by the
// engine's own pure checks (checkAttackOptions in
// src/lib/dm/pc-attack-options.ts, spendAttack and spendAction in
// src/lib/dm/action-budget.ts), so a refusal on a card is the sentence
// pc_attack would give. Pure; scripts/test-hand-engine.mjs drives it.
import { hasMessage, type Locale } from "@/lib/i18n/translate";
import { holdsDeathOrGlory } from "@/lib/dm/genre-death-or-glory";
import { racialNaturalWeapon } from "@/lib/srd/racial-weapons";
import { spendAttack, UNARMED_HIT } from "@/lib/dm/action-budget";
import { QUIVERING, QUIVERING_KI } from "@/lib/dm/quivering-logic";
import { translate } from "@/lib/messages-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);
import { hasOpenHandTechnique, hurlProblem, OPEN_HAND_NOT_FLURRY } from "@/lib/dm/attack-choice-rules";
import { inspirationProblem, strokeOfLuckProblem, swingBasis } from "@/lib/dm/attack-features";
import { weaponAttackProfile, type AttackProfile } from "@/lib/dm/attack-logic";
import { dmgWithType } from "@/lib/battlemap/hand";
import { handsRuling, longRangeTilesOf } from "@/lib/dm/attack-rules";
import { hasFastHands, holdsSteadyAim, kiLeft } from "@/lib/dm/bonus-routes";
import { checkAttackOptions, martialArtsApplies, type AnyBonusAttack } from "@/lib/dm/pc-attack-options";
import { heldInspiration } from "@/lib/dm/roll-riders";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { acBreakdownFor, computeSheetDerived, type SheetDerived } from "@/lib/srd";
import { activeAuthored } from "@/lib/srd/authored-effects";
import { authoredBonusAttackProblem } from "@/lib/srd/authored-economy";
import { hasRapidStrike } from "@/lib/srd/authored-effects-more";
import type { CombatRiders } from "@/lib/srd/feature-effects";
import { classLevelOf, holdsFeature } from "@/lib/srd/trait-rules";
import type { SrdWeapon } from "@/lib/srd/weapons";
import {
  budgetOf,
  costGate,
  failedSaveGate,
  gated,
  handsRulingReason,
  rerollGate,
  standingGate,
  type Gate,
  type HandAttackOption,
  type HandCard,
  type HandTurn,
} from "@/lib/battlemap/hand-core";
import { textKey } from "@/lib/language/text-logic";
import { subclassNamed } from "@/lib/srd/subclass-name";
import { attackDamageLine, attackReach, attackRollLine } from "@/lib/battlemap/hand-attack-lines";
import { magicItemRiders } from "@/lib/srd/magic-items";
import { FEAT_BONUS_ATTACK_RULES } from "@/lib/srd/feat-combat";
import { featAttackOptions, featBonusStrikes } from "@/lib/battlemap/hand-feats";

const holds = (sheet: CharacterSheet, name: string) =>
  sheet.features.some((feature) => [feature.name, feature.name.replace(/\s*\(.*$/, "")].some((held) => textKey(held) === name));

type OptionArgs = { stunningStrike?: boolean; reckless?: boolean; nonlethal?: boolean; bonusAttack?: AnyBonusAttack };

// The bonus strike's range line in the reader's words, from the same reading
// attackReach makes (hand-attack-lines.ts), as attackCards prints it (hand.ts):
// melee feet, a thrown weapon's reach then its span.
function strikeRange(profile: AttackProfile, t: T): string {
  const reachFt = profile.reachTiles * 5;
  if (!profile.ranged && !profile.thrown) return t("{feet} ft", { feet: reachFt });
  const normalFt = profile.rangeTiles * 5;
  const longFt = longRangeTilesOf(profile) * 5;
  const span = longFt > normalFt ? t("{range}/{long} ft", { range: normalFt, long: longFt }) : t("{feet} ft", { feet: normalFt });
  return profile.ranged ? span : t("{reach} ft / {span}", { reach: reachFt, span });
}

// Open Hand Technique's three riders, as the aim bar offers them. The
// labels and notes are display words keyed here; the option ids are what
// pc_attack reads.
const OPEN_HAND_OPTIONS: Array<{ id: HandAttackOption["id"]; labelKey: string; noteKey: string }> = [
  { id: "openHand:prone", labelKey: "Knock prone", noteKey: "Open Hand Technique: on a hit it makes a DEX save or falls prone." },
  { id: "openHand:push", labelKey: "Push 15 ft", noteKey: "Open Hand Technique: on a hit it makes a STR save or is pushed up to 15 feet away." },
  {
    id: "openHand:no reactions",
    labelKey: "No reactions",
    noteKey: "Open Hand Technique: on a hit it cannot take reactions until the end of your next turn.",
  },
];

// The engine's verdict on a swing carrying these options, or null when it
// would be accepted.
function optionRefusal(
  sheet: CharacterSheet,
  turn: HandTurn,
  profile: AttackProfile,
  derived: SheetDerived,
  args: OptionArgs,
): string | null {
  const verdict = checkAttackOptions({
    sheet,
    args,
    profile,
    kind: "weapon",
    atRange: profile.ranged,
    derived,
    budget: turn.myTurn ? budgetOf(turn, sheet) : null,
  });
  return "refused" in verdict ? verdict.refused.error : null;
}

// The toggles an attack card offers: only the ones the sheet could ever use
// on this kind of swing, each with the engine's refusal when not now.
export function attackOptionsFor(
  sheet: CharacterSheet,
  turn: HandTurn,
  profile: AttackProfile,
  derived: SheetDerived,
  // The swings the Attack action grants, and whether this card is a
  // bonus-action strike (which is never one of Flurry of Blows' strikes).
  swing: { allowed: number; bonusStrike?: boolean } = { allowed: 1 },
  t: T = enT,
): HandAttackOption[] {
  const options: HandAttackOption[] = [];
  const melee = !profile.ranged;
  // Inspiration: offered while the DM's award is held; the refusal is the
  // engine's (attack-features.ts inspirationProblem). Its label is the same
  // word in both locales.
  if (heldInspiration(sheet)) {
    options.push({
      id: "useInspiration",
      label: "Inspiration",
      note: t("Spend your Inspiration: advantage on this attack roll."),
      disabled: inspirationProblem(sheet, true)?.error ?? null,
    });
  }
  // Stroke of Luck (rogue 20): a miss becomes a hit; spent only on a miss.
  if (classLevelOf(sheet, "rogue") >= 20 || holdsFeature(sheet, "stroke of luck")) {
    options.push({
      id: "strokeOfLuck",
      label: t("Stroke of Luck"),
      note: t("If this attack misses, it hits instead. Spent only on a miss; back on a short or long rest."),
      disabled: strokeOfLuckProblem(sheet, true)?.error ?? null,
    });
  }
  // Hurl Through Hell (Fiend 14): the hit creature is gone until the end of
  // your next turn, then 10d10 psychic unless it is a fiend.
  if (holdsFeature(sheet, "hurl through hell") || (classLevelOf(sheet, "warlock") >= 14 && subclassNamed(sheet.subclass ?? "", "The Fiend"))) {
    options.push({
      id: "hurlThroughHell",
      label: t("Hurl Through Hell"),
      note: t("On a hit: gone through the lower planes until the end of your next turn, then 10d10 psychic unless a fiend. Once a long rest."),
      disabled: hurlProblem(sheet, true)?.error ?? null,
    });
  }
  // Rapid Strike (Samurai 15): this swing's advantage traded for one more
  // attack of the action, once a turn. pc_attack refuses it on a swing with
  // no advantage ("this attack has none to forgo"), so it is shut as dealt
  // and opened by the aim's own advantage (hand-odds.ts aimedCard): it was
  // open on every plain swing.
  const rapid = hasRapidStrike(sheet);
  if (rapid && !swing.bonusStrike) {
    options.push({
      id: "rapidStrike",
      label: t("Rapid Strike"),
      note: t("{feature}: give up this attack's advantage for one more attack this turn. Only with advantage, once a turn.", { feature: rapid }),
      disabled: t("Rapid Strike trades this attack's advantage for one more attack, and it has none here. Aim at a creature you attack with advantage."),
      needsAdvantage: true,
    });
  }
  // Open Hand Technique rides an unarmed strike paid for by Flurry of Blows:
  // asked of spendAttack exactly as pc_attack asks it.
  if (hasOpenHandTechnique(sheet) && profile.weapon === "Unarmed strike" && !swing.bonusStrike) {
    const before = turn.flurryStrikes ?? 0;
    const spend = spendAttack(budgetOf(turn, sheet, swing.allowed), sheet.name, { unarmed: true });
    const flurry = spend.ok && (spend.budget.flurryStrikes ?? 0) < before;
    for (const option of OPEN_HAND_OPTIONS) {
      options.push({
        ...option,
        label: t(option.labelKey),
        note: t(option.noteKey),
        group: "openHand",
        disabled: flurry ? null : OPEN_HAND_NOT_FLURRY.error,
      });
    }
  }
  // A road warrior's Death or Glory is the same option, on any melee attack
  // (src/lib/dm/genre-death-or-glory.ts).
  const glory = !holds(sheet, "reckless attack") && holdsDeathOrGlory(sheet);
  if ((holds(sheet, "reckless attack") || glory) && melee) {
    options.push({
      id: "reckless",
      label: glory ? t("Death or Glory") : t("Reckless"),
      note: glory
        ? holds(sheet, "ride eternal")
          ? t("Advantage on your melee attacks this turn.")
          : t("Advantage on your melee attacks this turn; attacks against you have advantage until your next turn.")
        : t("Advantage on your Strength melee attacks this turn; attacks against you have advantage until your next turn."),
      disabled: optionRefusal(sheet, turn, profile, derived, { reckless: true }),
    });
  }
  if (holds(sheet, "stunning strike") && melee) {
    const dc = 8 + derived.proficiencyBonus + derived.abilityMods.wis;
    options.push({
      id: "stunningStrike",
      label: t("Stunning Strike"),
      note: t("1 ki on a hit: CON save DC {dc} or stunned until your next turn.", { dc }),
      disabled: optionRefusal(sheet, turn, profile, derived, { stunningStrike: true }),
    });
  }
  if (melee) {
    options.push({
      id: "nonlethal",
      label: t("Knock out"),
      note: t("A blow that drops it leaves it unconscious at 0 hit points instead of dead."),
      disabled: optionRefusal(sheet, turn, profile, derived, { nonlethal: true }),
    });
  }
  // The feats' chips: the power attack, Lucky's point, Stunning Sniper.
  options.push(...featAttackOptions(sheet, profile, derived, t));
  return options;
}

type Carried = { name: string; srd: SrdWeapon };

// Martial Arts' bonus unarmed strike and Frenzy's bonus melee attack, for the
// characters who have them. Refused, until the engine would take them, with
// the engine's own sentence.
export function bonusStrikeCards(
  sheet: CharacterSheet,
  turn: HandTurn,
  riders: CombatRiders,
  carried: Carried[],
  // What an ally's aura adds to the roll here (HandBoardFacts.attackAura).
  aura?: { bonus: number; features: string[] } | null,
  t: T = enT,
): HandCard[] {
  const derived = computeSheetDerived(sheet);
  const cards: HandCard[] = [];
  const standing = standingGate(sheet, turn, "bonus", t);
  // A two-handed weapon is not swung at all with a shield on the arm, as
  // build() in hand.ts shuts the Attack action's cards (handsRuling in
  // src/lib/dm/attack-rules.ts). A strike is drawn with a weapon the hands
  // allow when the pack holds one, and shut in the engine's words when not.
  const shieldName = acBreakdownFor(sheet).shieldName;
  const handsProblem = (weapon: string, srd: SrdWeapon | null): string | null => {
    if (!srd) return null;
    const ruled = handsRuling({ who: sheet.name, weapon, properties: srd.properties ?? [], lance: false, mounted: false, twoHandedAsked: false, shieldName });
    return "error" in ruled ? ruled.error : null;
  };
  const pick = (fits: (entry: Carried) => boolean): Carried | undefined =>
    carried.find((entry) => fits(entry) && handsProblem(entry.name, entry.srd) === null) ?? carried.find(fits);
  const strike = (
    bonusAttack: AnyBonusAttack,
    weapon: string,
    srd: SrdWeapon | null,
    name: string,
    rules: string,
    key = "",
    // A feat's strike: the swing as pc_attack shapes it, and the feat's own
    // sentence for what earns it in place of the engine's general refusal.
    feat: { shape?: (profile: AttackProfile) => AttackProfile; refusal: string } | null = null,
    engineFeature?: string,
  ): HandCard => {
    const basis = swingBasis(sheet, { displayName: weapon, srd, unarmed: srd === null }, derived);
    const made = weaponAttackProfile(
      basis.derived,
      basis.weapons,
      basis.resolved,
      { riders, martialArts: martialArtsApplies(sheet), worn: magicItemRiders(sheet.equipment, sheet).weaponRiders },
    );
    const profile = feat?.shape ? feat.shape(made) : made;
    const verdict = optionRefusal(sheet, turn, profile, derived, { bonusAttack });
    const refused = verdict && feat ? feat.refusal : verdict;
    // Rage, the riders and the roll as pc_attack makes them, as the Attack
    // action's cards read them (hand-attack-lines.ts): a raging Frenzy card
    // left the Rage bonus out.
    const line = attackDamageLine({ sheet, turn, profile, riders, kind: "weapon" });
    const rolled = attackRollLine(sheet, profile.toHit, aura, profile, undefined, t);
    const notes = [...line.notes, ...rolled.notes];
    const card: HandCard = {
      id: `attack:${textKey(weapon)}:${bonusAttack.replace(/\s+/g, "-")}${key ? `:${key}` : ""}`,
      type: "attack",
      name,
      ...(engineFeature ? { engineName: `${engineFeature} attack` } : {}),
      cost: "bonus",
      ...attackReach(profile, t),
      range: strikeRange(profile, t),
      dice: dmgWithType(line.damage, profile.damageType, t),
      roll: t("{bonus} to hit", { bonus: `${(rolled.toHit ?? 0) >= 0 ? "+" : ""}${rolled.toHit ?? 0}${rolled.toHitDice ?? ""}` }),
      rules,
      ...(notes.length ? { description: [rules, ...notes].join(" ") } : {}),
      resource: "",
      condition: "",
      // A bonus strike is dealt by the ability that grants it. Ordinary
      // weapon and unarmed strikes keep their own artwork in hand.ts.
      icon: { kind: feat ? "feat" : "feature", key: engineFeature ?? bonusAttack },
      target: "enemy",
      toHit: rolled.toHit,
      ...(rolled.toHitDice ? { toHitDice: rolled.toHitDice } : {}),
      ...(rolled.rollAdvantage ? { rollAdvantage: rolled.rollAdvantage } : {}),
      damage: line.damage,
      damageType: profile.damageType,
      heals: false,
      save: null,
      melee: !profile.ranged,
      disabled: null,
      spent: false,
      compose: false,
      intent: { card: "attack", weapon, attack: { bonusAttack } },
      options: attackOptionsFor(sheet, turn, profile, derived, { allowed: 1, bonusStrike: true }, t).filter(
        (option) => option.id !== "reckless",
      ),
    };
    const refusedGate: Gate = refused ? { reason: refused, spent: false } : null;
    const hands = handsProblem(weapon, srd);
    const handsGate: Gate = hands ? { reason: handsRulingReason(hands, weapon, sheet.name, shieldName, t), spent: false } : null;
    return gated(card, standing, handsGate, costGate("bonus", turn, sheet, name, t), refusedGate);
  };
  if (holds(sheet, "martial arts")) {
    cards.push(
      strike(
        "martial arts",
        "Unarmed strike",
        null,
        t("Martial Arts strike"),
        t("After the Attack action with an unarmed strike or a monk weapon: one more unarmed strike."),
      ),
    );
  }
  if (holds(sheet, "frenzy")) {
    const melee = pick((entry) => entry.srd.kind === "melee");
    cards.push(
      strike(
        "frenzy",
        melee?.name ?? "Unarmed strike",
        melee?.srd ?? null,
        t("Frenzy attack"),
        t("While raging in a frenzy: one melee weapon attack as a bonus action. Exhaustion when the rage ends."),
      ),
    );
  }
  // A subclass's bonus weapon attack (Battle Magic, War Magic, Sudden Strike,
  // Curving Shot...): pc_attack's feature by its name, judged by the authored
  // layer's own check (src/lib/srd/authored-effects.ts).
  const offers = activeAuthored(sheet, "bonus_attack");
  if (offers.length) {
    const verdict = authoredBonusAttackProblem(sheet, turn.myTurn ? budgetOf(turn, sheet) : null);
    const feature = "feature" in verdict ? verdict.feature : offers[0].held.feature;
    const weapon = pick(() => true);
    cards.push(
      strike(
        "feature",
        weapon?.name ?? "Unarmed strike",
        weapon?.srd ?? null,
        t("{feature} attack", { feature: t(feature) }),
        t("{feature}: one weapon attack as a bonus action.", { feature: t(feature) }),
        "",
        null,
        feature,
      ),
    );
  }
  // The bonus attacks with a use, a trigger or a weapon of their own (War
  // Priest, Unwavering Mark, Hungry Jaws, Pistol and Blade), judged by the
  // engine's own check (src/lib/dm/feature-bonus-attacks.ts). `feature` is
  // the sheet's own name (the card's id reads it); `label` is the chip word
  // the card's name and rules show.
  const melee = pick((entry) => entry.srd.kind === "melee");
  const own: Array<{ feature: string; label: string; weapon: Carried | null; rules: string }> = [];
  if (holds(sheet, "war priest")) {
    own.push({ feature: "War Priest", label: t("War Priest"), weapon: pick(() => true) ?? null, rules: t("After the Attack action: one weapon attack as a bonus action, a use of {feature}.", { feature: t("War Priest") }) });
  }
  if (holds(sheet, "unwavering mark")) {
    own.push({ feature: "Unwavering Mark", label: t("Unwavering Mark"), weapon: melee ?? null, rules: t("Against your marked creature that struck someone else: a melee attack with advantage and +half your fighter level damage.") });
  }
  if (holds(sheet, "hungry jaws")) {
    const bite = racialNaturalWeapon(sheet.features, "bite", sheet.feats);
    if (bite) own.push({ feature: "Hungry Jaws", label: t("Hungry Jaws"), weapon: { name: bite.srd.name, srd: bite.srd } as Carried, rules: t("A bite as a bonus action; on a hit you gain your Constitution modifier in temporary hit points.") });
  }
  if (holds(sheet, "pistol and blade")) {
    const firearm = pick((entry) => entry.srd.category === "firearm");
    if (firearm) own.push({ feature: "Pistol and Blade", label: t("Pistol and Blade"), weapon: firearm, rules: t("After a melee weapon attack: one firearm attack as a bonus action.") });
  }
  for (const entry of own) {
    cards.push(
      strike("feature", entry.weapon?.name ?? "Unarmed strike", entry.weapon?.srd ?? null, t("{feature} attack", { feature: entry.label }), entry.rules, textKey(entry.feature).replace(/\s+/g, "-"), null, entry.feature),
    );
  }
  // The feats' bonus attacks (Polearm Master's butt end, Crossbow Expert's
  // hand crossbow, Charger after a Dash, Great Weapon Master after a crit or
  // a kill: hand-feats.ts), shut in the feat's own words until the turn
  // opens them.
  for (const entry of featBonusStrikes(sheet, pick)) {
    const feature = t(entry.feat);
    cards.push(
      strike("feature", entry.weapon?.name ?? "Unarmed strike", entry.weapon?.srd ?? null, t("{feature} attack", { feature }), t(entry.rules), textKey(entry.feat).replace(/\s+/g, "-"), {
        shape: entry.shape,
        refusal: t(FEAT_BONUS_ATTACK_RULES[entry.feat]),
      }, entry.feat),
    );
  }
  return cards;
}

// Fast Hands (Thief 3): Cunning Action's bonus action also Uses an Object
// (take_action use_object with bonus, which the engine prices through
// hasFastHands).
export function fastHandsCards(sheet: CharacterSheet, turn: HandTurn, t: T = enT): HandCard[] {
  if (!hasFastHands(sheet)) return [];
  const card: HandCard = {
    id: "basic:use-object:bonus",
    type: "basic",
    name: t("Fast Hands: Use an object", { context: "table.hand.action" }),
    ...(hasMessage((t as { locale?: Locale }).locale, "Fast Hands: Use an object", "table.hand.action") ? { engineName: "Fast Hands: Use an object" } : {}),
    cost: "bonus",
    range: t("Self", { context: "table.hand.range.self" }),
    dice: "",
    roll: t("no roll", { context: "table.hand.roll.none" }),
    rules: `${t("Drink, pull, light, throw: say what.")} ${t("Fast Hands: a bonus action.")}`,
    resource: "",
    condition: "",
    icon: { kind: "feature", key: "Fast Hands" },
    target: "none",
    toHit: null,
    damage: null,
    damageType: "",
    heals: false,
    save: null,
    melee: false,
    disabled: null,
    spent: false,
    compose: true,
    intent: { card: "basic", action: "use-object", bonus: true },
  };
  return [gated(card, standingGate(sheet, turn, "bonus", t), costGate("bonus", turn, sheet, "Fast Hands (Use an Object)", t, card.engineName ? card.name : undefined))];
}

// Steady Aim (rogue 3, take_action steady_aim): shut once the board says they
// have walked this turn, as the engine refuses it then.
export function steadyAimCards(sheet: CharacterSheet, turn: HandTurn, moved: boolean, t: T = enT): HandCard[] {
  if (!holdsSteadyAim(sheet)) return [];
  const card: HandCard = {
    id: "basic:steady-aim",
    type: "basic",
    name: t("Steady Aim"),
    cost: "bonus",
    range: t("Self", { context: "table.hand.range.self" }),
    dice: "",
    roll: t("no roll", { context: "table.hand.roll.none" }),
    rules: t("A bonus action, before you move: advantage on your next attack this turn, and your speed is 0 until the turn ends."),
    resource: "",
    condition: "",
    icon: { kind: "feature", key: "Steady Aim", family: "class-rogue" },
    target: "none",
    toHit: null,
    damage: null,
    damageType: "",
    heals: false,
    save: null,
    melee: false,
    disabled: null,
    spent: false,
    compose: false,
    intent: { card: "basic", action: "steady-aim" },
  };
  const walked = moved ? { reason: t("{name} has already moved this turn. Steady Aim is only for a turn spent standing still.", { name: sheet.name }), spent: false } : null;
  return [gated(card, standingGate(sheet, turn, "bonus", t), costGate("bonus", turn, sheet, "Steady Aim", t, t("Steady Aim")), walked)];
}

// Flurry of Blows: 1 ki and the bonus action, after the Attack action, for
// two unarmed strikes. Played at a creature it is both of them, each shown as
// the Unarmed strike card shows one (`unarmed`), with the Open Hand rider asked
// once for the two. A strike left over (the creature fell to the first) is
// played with the Unarmed strike card, which the engine's spendAttack pays
// from the flurry. With no `unarmed` (an older host) the card only spends the
// ki, as it does for a monk who may heal in a strike's place (Hand of
// Healing): they say which strike is which.
export function kiCards(sheet: CharacterSheet, turn: HandTurn, t: T = enT, unarmed: HandCard | null = null): HandCard[] {
  // A ki counter is a monk's (Ki, monk 2), and Flurry of Blows comes with it.
  const ki = sheet.resources.ki;
  if (!ki) {
    return [];
  }
  const left = kiLeft(sheet) ?? 0;
  const bought = (turn.flurryStrikes ?? 0) > 0;
  const strikes = holds(sheet, "hand of healing") ? null : unarmed;
  const plain: HandCard = {
    id: "feature:ki:flurry",
    type: "feature",
    name: t("Flurry of Blows", { context: "table.hand.action" }),
    ...(hasMessage((t as { locale?: Locale }).locale, "Flurry of Blows", "table.hand.action") ? { engineName: "Flurry of Blows" } : {}),
    cost: "bonus",
    range: t("5 ft"),
    dice: t("2 unarmed strikes"),
    roll: strikes ? strikes.roll : t("then play Unarmed strike"),
    rules: t("After the Attack action: two unarmed strikes as a bonus action."),
    resource: t("Ki {left}/{max} · 1 ki", { left, max: ki.max }),
    condition: "",
    icon: { kind: "feature", key: "Flurry of Blows", family: "class-monk" },
    target: "none",
    toHit: null,
    damage: null,
    damageType: "",
    heals: false,
    save: null,
    melee: true,
    disabled: null,
    spent: false,
    compose: false,
    pool: "ki",
    intent: { card: "feature", resourceId: "ki", variant: "flurry of blows" },
  };
  // Aimed at an enemy only here: the ki cards below are made like the plain one.
  const card: HandCard = strikes
    ? {
        ...plain,
        range: strikes.range,
        target: "enemy" as const,
        toHit: strikes.toHit,
        ...(strikes.toHitDice ? { toHitDice: strikes.toHitDice } : {}),
        ...(strikes.rollAdvantage ? { rollAdvantage: strikes.rollAdvantage } : {}),
        ...(strikes.shot ? { shot: strikes.shot } : {}),
        damage: strikes.damage,
        damageType: strikes.damageType,
        shares: { count: 2, unit: "strike" as const, stack: true },
        ...(hasOpenHandTechnique(sheet)
          ? { options: OPEN_HAND_OPTIONS.map((option) => ({ id: option.id, label: t(option.labelKey), note: t(option.noteKey), group: "openHand", disabled: null })) }
          : {}),
      }
    : plain;
  const afterAttack: Gate =
    turn.attacksMade > 0 || bought
      ? null
      : { reason: t("Flurry of Blows follows the Attack action: attack first, then spend the ki."), spent: false };
  return [
    gated(
      card,
      standingGate(sheet, turn, "bonus", t),
      left >= 1 ? null : { reason: t("{name} has no ki point left for {feature}. It comes back after a rest.", { name: sheet.name, feature: "Flurry of Blows" }), spent: true },
      costGate("bonus", turn, sheet, "Flurry of Blows", t),
      afterAttack,
    ),
    ...kiFeatureCards(sheet, turn, plain, { left, max: ki.max }, t),
  ];
}

// The monk's features that spend ki through use_resource with nothing else on
// the Hand for them: Diamond Soul's reroll, Empty Body, and Quivering Palm's
// two moments (the ki on the hit, and the action that ends the vibrations).
// Each is shut by what its spend refuses (feature-spends.ts, srd-feature-spends.ts).
function kiFeatureCards(sheet: CharacterSheet, turn: HandTurn, like: HandCard, ki: { left: number; max: number }, t: T): HandCard[] {
  const make = (name: string, id: string, price: number, parts: Partial<HandCard>): HandCard => ({
    ...like,
    id: `feature:ki:${id}`,
    name: t(name),
    engineName: name,
    range: t("Self", { context: "table.hand.range.self" }),
    dice: "",
    roll: t("no roll", { context: "table.hand.roll.none" }),
    resource: price ? t("Ki {left}/{max} · {price} ki", { ...ki, price }) : "",
    icon: { kind: "feature", key: name, family: "class-monk" },
    melee: false,
    intent: { card: "feature", resourceId: "ki", variant: textKey(name) },
    ...parts,
  });
  const kiGate = (name: string, price: number): Gate =>
    ki.left >= price ? null : { reason: t("{feature} takes {price} ki and {name} has {left}. Ki comes back after a rest.", { feature: t(name), price, name: sheet.name, left: ki.left }), spent: true };
  const cards: HandCard[] = [];
  if (holdsFeature(sheet, "diamond soul")) {
    cards.push(
      gated(
        make("Diamond Soul", "diamond-soul", 1, { cost: "free", rules: t("Reroll a saving throw you just failed and take the second result.") }),
        rerollGate(sheet, turn, t),
        kiGate("Diamond Soul", 1),
        failedSaveGate(t("Diamond Soul"), turn, t),
      ),
    );
  }
  if (holdsFeature(sheet, "empty body")) {
    cards.push(
      gated(
        make("Empty Body", "empty-body", 4, { type: "ward", cost: "action", target: "self", condition: "invisible", rules: t("Invisible for 1 minute, with resistance to all damage but force.") }),
        standingGate(sheet, turn, "action", t),
        kiGate("Empty Body", 4),
        costGate("action", turn, sheet, "Empty Body", t, t("Empty Body")),
      ),
    );
  }
  if (holdsFeature(sheet, "quivering palm")) {
    const palm = "Quivering Palm";
    const hit = (turn.marks ?? []).filter((mark) => mark.startsWith(UNARMED_HIT)).map((mark) => mark.slice(UNARMED_HIT.length));
    cards.push(
      gated(
        make(palm, "quivering-palm", QUIVERING_KI, {
          cost: "free",
          range: "",
          target: "enemy",
          aimAmong: hit,
          rules: t("On a creature your unarmed strike just hit: set lethal vibrations in its body, which wait until you end them."),
          intent: { card: "feature", resourceId: palm },
        }),
        standingGate(sheet, turn, "free", t),
        kiGate(palm, QUIVERING_KI),
        hit.length ? null : { reason: t("Quivering Palm rides an unarmed strike that hits: land one this turn first."), spent: false },
      ),
    );
    if (turn.vibrating) {
      const derived = computeSheetDerived(sheet);
      const dc = 8 + derived.proficiencyBonus + derived.abilityMods.wis;
      cards.push(
        gated(
          make(palm, "quivering-palm:end", 0, {
            name: t("Quivering Palm: end the vibrations"),
            engineName: "Quivering Palm: end the vibrations",
            type: "spell",
            cost: "action",
            range: "",
            target: "enemy",
            aimHolds: QUIVERING,
            dice: t("{dice}, {ability} save", { dice: "10d10 necrotic", ability: "CON" }),
            roll: t("no attack"),
            damage: "10d10",
            damageType: "necrotic",
            save: { ability: "CON", dc },
            rules: t("It drops to 0 hit points on a failed save, or takes 10d10 necrotic damage on a success."),
            intent: { card: "feature", resourceId: palm },
          }),
          standingGate(sheet, turn, "action", t),
          costGate("action", turn, sheet, palm, t, t(palm)),
        ),
      );
    }
  }
  return cards;
}

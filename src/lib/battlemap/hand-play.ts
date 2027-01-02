// What a card says once it is chosen: the outcome preview, the sentence the
// engine reads, the structured intent beside it, and the turn bookkeeping
// (docs/visual-overhaul-plan.md 5.2 and 5.3). Pure, tested by
// scripts/test-hand.mjs.
import { READIED_WORDS, type Readiable } from "@/lib/dm/readied-kinds";
import { ACTION_SURGED, spendAction, spendAttack } from "@/lib/dm/action-budget";
import { spendCantripAttack } from "@/lib/dm/ar-ws-cantrip-attack";
import { BONUS_SPELL, LEVELLED_SPELL } from "@/lib/dm/cast-rules";
import type { PastSight } from "@/lib/dm/condition-logic";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { asPercent, averageDetail } from "@/lib/srd/odds";
import type { TargetSight } from "@/lib/battlemap/view-tactics";
import { attackOddsWithDice, chosenTrade, previewAdvantage, shotRange } from "@/lib/battlemap/hand-odds";
import { weaponNamed } from "@/lib/srd/weapons";
import {
  budgetOf,
  grantedRideMark,
  type HandAttackOption,
  type HandAttackOptionId,
  type HandCard,
  type HandCost,
  type HandIntent,
  type HandTurn,
} from "@/lib/battlemap/hand-core";
import { areaArgs, describePick, hasPick, pickWords, type AreaPick, type HandArea } from "@/lib/battlemap/hand-area";
import type { HandShare } from "@/lib/battlemap/hand-intent";
import { cardDisplayName, conditionWord } from "@/lib/battlemap/hand-display";
import { shareWords } from "@/lib/battlemap/played-sentence-words";
import { contentName } from "@/lib/content/names";
import { textKey } from "@/lib/language/text-logic";
import { translate, type Locale } from "@/lib/messages-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { summonIntent, summonReady, summonWords, type SummonChoices } from "@/lib/battlemap/hand-summon";
import type { BoardControlId, BoardPanel } from "@/lib/addons/board-bridge";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

// Who a card is aimed at. `ac` only ever arrives in the DM's projection; a
// player's preview works from the challenge rating, which they can see.
// `edge` is the board's own verdict on the line from the player's token to
// this one (src/lib/battlemap/view-tactics.ts, the engine's coverFor and
// flanking): absent off the map.
export type HandAim = {
  id: string;
  name: string;
  kind: "enemy" | "ally" | "self";
  ac?: number;
  cr?: number;
  conditions?: string[];
  edge?: { cover: 0 | 2 | 5; flanking: boolean; adjacent: boolean; blocked?: boolean; hostileBeside?: boolean; feet?: number; senses?: { attacker: PastSight; target: PastSight }; gale?: true };
  // Sight as the roll reads it against this creature (PlayerMapView.sight).
  sight?: TargetSight;
  // The attacker's features that give advantage against it (hand-edge.ts).
  advantage?: string[];
};

// What the player chose on the raised card beyond its target.
export type HandChoices = {
  options?: HandAttackOptionId[];
  trigger?: string;
  // The card's one pick (HandCard.choice): a spell's form, a readied spell.
  choice?: string;
  // How many a summoning card brings of the creature picked, the kind it is
  // (Find Steed's fey), and a per-target spell's forms (HandCard.summon).
  count?: number;
  kind?: string;
  mix?: Record<string, number>;
  // Where an area spell is laid (HandCard.area), picked on the board.
  area?: AreaPick;
  // The darts, rays or creatures given to creatures beside the one aimed at
  // (HandCard.shares): the aimed creature takes what they leave.
  shares?: HandShare[];
};

// The casting shared out (HandCard.shares, issue 570): the creature aimed
// at first, with what the others leave of a stack of darts, rays or beams
// (never fewer than one), then the others the player gave a share; a
// creature is taken once, up to the casting's count. Empty with no aim, or
// for a card that holds one.
export function shareList(card: HandCard, aim: HandAim | null, choices: HandChoices = {}): HandShare[] {
  const shares = card.shares;
  if (!shares || !aim) return [];
  const others = (choices.shares ?? []).filter((share) => share.id !== aim.id && share.count > 0);
  if (!shares.stack) {
    const taken = others.slice(0, shares.count - 1).map((share) => ({ ...share, count: 1 }));
    return [{ id: aim.id, name: aim.name, count: 1 }, ...taken];
  }
  const given: HandShare[] = [];
  let left = shares.count - 1;
  for (const share of others) {
    const count = Math.min(share.count, left);
    if (count > 0) given.push({ ...share, count });
    left -= count;
  }
  return [{ id: aim.id, name: aim.name, count: shares.count - given.reduce((sum, share) => sum + share.count, 0) }, ...given];
}

// One press on a creature's share: a stack gives it one more or one fewer
// (the aimed creature keeps at least one); a creature taken once is added
// or taken back. What comes back is the others' shares, for HandChoices.
export function stepShare(card: HandCard, aim: HandAim | null, current: HandShare[], target: { id: string; name: string }, delta: 1 | -1): HandShare[] {
  const shares = card.shares;
  if (!shares || !aim || target.id === aim.id) return current;
  const list = shareList(card, aim, { shares: current }).slice(1);
  const mine = list.find((share) => share.id === target.id)?.count ?? 0;
  const given = list.reduce((sum, share) => sum + share.count, 0);
  const room = shares.stack ? shares.count - 1 - given : shares.count - 1 - list.length;
  const next = shares.stack ? Math.max(0, mine + (delta > 0 && room > 0 ? 1 : delta < 0 ? -1 : 0)) : delta > 0 && room > 0 ? 1 : 0;
  const rest = list.filter((share) => share.id !== target.id);
  return next > 0 ? [...rest, { id: target.id, name: target.name, count: next }] : rest;
}

// The shares in the sentence: "Goblin 1 (2 darts) and Goblin 2 (1 dart)",
// or "Kara, Rook and Sefa"; in the reader's words when `t` is theirs.
export function sharePhrase(card: HandCard, list: HandShare[], t: T = enT): string {
  return shareWords(list, card.shares?.stack ? card.shares.unit : null, t);
}

// Why a sight-bound card (HandCard.sight) cannot be aimed at this creature,
// or null: the board's verdict on the engine's own gate (view-tactics.ts
// TargetSight.unseen / unseenBy, which is authored-saves.ts unseenBecause,
// the call use_resource refuses by). One answer for the aim bar and the play,
// so the Hand never offers an invisible foe's chip the engine then refuses.
export function aimUnseen(card: HandCard, aim: Pick<HandAim, "kind" | "sight"> | null): string | null {
  if (!card.sight || aim?.kind !== "enemy") return null;
  return (card.sight === "seesHolder" ? aim.sight?.unseenBy : aim.sight?.unseen) ?? null;
}

// The chips a raised card offers among those given: a sight-bound card leaves
// out the creatures its holder cannot see (aimUnseen).
export function seenChips<T extends Pick<HandAim, "id" | "kind" | "sight" | "conditions">>(card: HandCard, chips: T[]): T[] {
  return card.sight || card.aimHolds || card.aimAmong ? chips.filter((chip) => !aimUnseen(card, chip) && !aimLacks(card, chip)) : chips;
}

// Why a card that reaches only a creature holding a condition (HandCard.
// aimHolds: Alter Memories' charmed creature) cannot be aimed at this one,
// or null. The engine judges whose charm it is; the aim bar offers only the
// creatures the board shows holding the condition at all.
export function aimLacks(card: HandCard, aim: Pick<HandAim, "id" | "kind" | "conditions"> | null): string | null {
  if (card.aimAmong && aim?.kind === "enemy" && !card.aimAmong.includes(aim.id)) {
    return `${card.name} does not reach that creature now.`;
  }
  if (!card.aimHolds || aim?.kind !== "enemy") return null;
  return (aim.conditions ?? []).some((entry) => isConditionNamed(entry, card.aimHolds!)) ? null : `${card.name} reaches only a creature that is ${card.aimHolds}.`;
}

// A card whose move belongs to one option of its pick (HandCard.moves.when:
// Hidden Paths' touch), with another option picked: it asks for no creature
// and no square.
export function paidMoveOff(card: HandCard, choices: HandChoices = {}): boolean {
  return card.moves?.when !== undefined && chosenValue(card, choices) !== card.moves.when;
}

export function handReady(card: HandCard, aim: HandAim | null, choices: HandChoices = {}): boolean {
  if (paidMoveOff(card, choices)) return true;
  return (!(card.target === "enemy" || card.target === "ally") || aim !== null || hasPick(card.area, choices.area ?? {}))
    // A move goes nowhere until its square is picked.
    && (!card.area?.move || hasPick(card.area, choices.area ?? {}) || (card.moves?.needs === "either" && aim !== null))
    // A feature that moves another creature goes with that creature named.
    && (card.moves?.needs !== "both" || aim !== null)
    // A card that needs a second creature named (HandShares.min) waits for it.
    && (!card.shares?.min || shareList(card, aim, choices).length >= card.shares.min)
    && !aimUnseen(card, aim)
    && !aimLacks(card, aim)
    && (card.asks !== "trigger" || Boolean(choices.trigger?.trim()))
    // A summoning card goes with its creature picked (hand-summon.ts).
    && (!card.summon || summonReady(card, summonChoicesOf(card, choices)));
}

// A summoning card's picks, as hand-summon.ts reads them.
function summonChoicesOf(card: HandCard, choices: HandChoices): SummonChoices {
  return { form: chosenValue(card, choices), count: choices.count, kind: choices.kind, mix: choices.mix };
}

// The value a card's pick sends: the player's, else the card's fallback,
// else its first option.
export function chosenValue(card: HandCard, choices: HandChoices = {}): string | null {
  const choice = card.choice;
  if (!choice) return null;
  const picked = choices.choice;
  if (picked !== undefined && choice.options.some((option) => option.value === picked)) return picked;
  return choice.fallback ?? choice.options[0]?.value ?? null;
}

function chosenLabel(card: HandCard, choices: HandChoices, canonical = false): string | null {
  // A per-target summoning names its forms, with no one creature picked.
  if (card.summon?.mix) return summonWords(card, summonChoicesOf(card, choices));
  const value = chosenValue(card, choices);
  if (!value) return null;
  // A summoning card's creature with its number: "Wolf, 8 of them".
  if (card.summon) return summonWords(card, summonChoicesOf(card, choices));
  const option = card.choice?.options.find((option) => option.value === value);
  return (canonical ? option?.engineLabel : undefined) ?? option?.label ?? value;
}

export type PreviewRow = {
  key: string;
  value: string;
  tone: "damage" | "heal" | "plain" | "save" | "muted" | "applies" | "cost";
  // The Cost row's cost, so it wears that cost's colour (issue 529).
  cost?: HandCost;
};

// The armour class a creature of this challenge usually carries (the SRD's
// monster statistics by challenge rating). An estimate, and labelled as one.
export function typicalAcForCr(cr: number): number {
  if (cr < 4) return 13;
  if (cr < 5) return 14;
  if (cr < 8) return 15;
  if (cr < 10) return 16;
  if (cr < 13) return 17;
  if (cr < 17) return 18;
  return 19;
}

// The cost words, keyed so a French reader's preview and customize rows read
// in their own words (the same keys the card corner's pip uses — one word
// means one thing across the hand). The engine's own HandCost stays as the
// data word everywhere it is sent.
const COST_KEY: Record<HandCost, string> = {
  action: "Action",
  bonus: "Bonus",
  reaction: "Reaction",
  rider: "Rider",
  free: "Free",
  legendary: "Legendary action",
  lair: "Lair action",
};

export function costLabel(cost: HandCost, t: T = enT): string {
  return t(COST_KEY[cost]);
}

// The save ability as the reader's abbreviation: the card carries the engine's
// own (SAVE_LABEL's "WIS"), which is itself the catalogs' key for the
// reader's print ("SAG"). The dotted saveAbbr id this used to look up had no
// entry in any catalog, so every reader got the English (issue 1232). A code
// that is not one of the six keeps the card's own spelling.
const SAVE_CODES: Record<string, string> = { str: "STR", dex: "DEX", con: "CON", int: "INT", wis: "WIS", cha: "CHA" };
function saveAbbr(ability: string, t: T): string {
  const code = SAVE_CODES[ability.trim().toLowerCase()];
  return code ? t(code) : ability;
}

function mean(expression: string): string | null {
  const detail = averageDetail(expression);
  return Number.isFinite(detail.average) && detail.exact ? detail.average.toFixed(1) : null;
}

// The rows of the outcome preview. Arithmetic, not hints: the mean of the
// dice, the real d20 odds against the armour class, the save and its DC.
// The row labels and the frames around the numbers are keyed (the numbers
// and the engine words ride as variables or through damageTypeWord /
// conditionWord), so a French reader's preview reads in their own words.
export function previewRows(
  card: HandCard,
  aim: HandAim | null,
  attackerConditions: string[] = [],
  choices: HandChoices = {},
  t: T = enT,
  locale: Locale = "en",
): PreviewRow[] {
  const rows: PreviewRow[] = [];
  // Aimed past a thrown weapon's reach, the throw rolls without the melee
  // bonuses (hand.ts thrownDamage), so the preview reads that sum.
  const feet = aim && aim.kind === "enemy" ? aim.edge?.feet : undefined;
  const thrownNow = card.thrownDamage && card.shot && feet !== undefined && shotRange(card.shot, feet) !== "reach";
  // The power attack chosen on the card moves the bonus and the damage.
  const trade = chosenTrade(card, choices);
  const rolled = thrownNow ? card.thrownDamage! : card.damage;
  const damage = rolled && trade ? `${rolled}+${trade.damage}` : rolled;
  if (card.dice) {
    const foe = card.eitherSide;
    const effect = foe?.effect && chosenValue(card, choices) === foe.choice ? foe.effect : card.dice;
    const dice = thrownNow ? `${card.thrownDamage} ${card.damageType}`.trim() : effect;
    rows.push({ key: card.heals ? t("Restores") : card.damage ? t("Damage", { context: "table.hand.preview.damage" }) : t("Effect"), value: trade ? `${dice} +${trade.damage}` : dice, tone: card.heals ? "heal" : card.damage ? "damage" : "plain" });
  }
  if (damage) {
    const expected = mean(damage);
    if (expected) rows.push({ key: card.heals ? t("Expected") : t("Expected dmg"), value: card.heals ? `+${expected}` : expected, tone: "plain" });
  }
  if (card.save) {
    const ability = saveAbbr(card.save.ability, t);
    rows.push({ key: t("Save", { context: "table.hand.preview.save" }), value: card.save.dc ? t("{ability} save vs DC {dc}", { ability, dc: card.save.dc }) : t("{ability} save", { ability, context: "table.hand.preview.saveOnly" }), tone: "save" });
  } else if (card.toHit !== null) {
    const toHit = card.toHit + (trade?.toHit ?? 0);
    const bonus = `${toHit >= 0 ? `+${toHit}` : `${toHit}`}${card.toHitDice ?? ""}`;
    const enemy = aim && aim.kind === "enemy" ? aim : null;
    const known = enemy?.ac;
    const base = known ?? (enemy?.cr !== undefined ? typicalAcForCr(enemy.cr) : null);
    if (base === null) {
      rows.push({ key: t("To hit"), value: bonus, tone: "plain" });
    } else {
      const edge = enemy?.edge;
      const { advantage, melee, range } = previewAdvantage(card, enemy, attackerConditions, choices);
      const cover = edge?.cover ?? 0;
      const ac = base + cover;
      const odds = attackOddsWithDice({ attackBonus: toHit, dice: card.toHitDice ?? "", ac, advantage });
      // The mark rides its own separator, so a straight roll's frame is
      // exactly the odds and nothing more.
      const mark =
        advantage === "none"
          ? ""
          : ` · ${t(advantage === "advantage" ? "advantage" : "disadvantage")}`;
      rows.push({
        key: t("To hit"),
        value: edge?.blocked
          ? t("no line to it (total cover)")
          : range === "beyond"
            ? t("out of range ({feet} ft, it reaches {reach} ft)", { feet: edge?.feet ?? 0, reach: card.shot?.longFt ?? 0 })
            : t("{bonus} vs AC {ac} · {odds}{mark}", { bonus, ac: `${known === undefined ? "~" : ""}${ac}`, odds: asPercent(odds.hit), mark }),
        tone: "plain",
      });
      if (range === "long" && !edge?.blocked) {
        rows.push({ key: t("Range"), value: t("{feet} ft, past {normal}: disadvantage", { feet: edge?.feet ?? 0, normal: t("{feet} ft", { feet: card.shot?.normalFt ?? 0 }) }), tone: "muted" });
      }
      if (cover && !edge?.blocked) {
        rows.push({ key: t("Cover", { context: "table.hand.preview.cover" }), value: t(cover === 2 ? "half +{cover} AC" : "three-quarters +{cover} AC", { cover }), tone: "muted" });
      }
      if (edge?.flanking && melee) {
        rows.push({ key: t("Flanking", { context: "table.hand.preview.flanking" }), value: t("an ally opposite: advantage"), tone: "muted" });
      }
      if (enemy?.advantage?.length) {
        rows.push({ key: t("Advantage", { context: "table.hand.preview.advantageLabel" }), value: enemy.advantage.join(", "), tone: "muted" });
      }
    }
  } else if (card.roll) {
    rows.push({ key: t("Roll", { context: "table.hand.preview.roll" }), value: card.roll, tone: "muted" });
  }
  if (card.damageType)
    rows.push({
      key: t("Type", { context: "table.hand.preview.type" }),
      value: card.secondType ? t("{first} and {second}", { first: damageTypeWord(card.damageType, locale), second: damageTypeWord(card.secondType, locale) }) : damageTypeWord(card.damageType, locale),
      tone: "muted",
    });
  if (card.condition) rows.push({ key: t("Applies"), value: conditionWord(card.condition, t, locale), tone: "applies" });
  // What a summoning card brings, once its creature is picked.
  const brings = card.summon ? chosenLabel(card, choices) : null;
  if (brings) rows.push({ key: t("Brings"), value: brings, tone: "plain" });
  rows.push({ key: t("Cost", { context: "table.hand.preview.cost" }), value: card.resource ? `${costLabel(card.cost, t)} · ${card.resource}` : costLabel(card.cost, t), tone: "cost", cost: card.cost });
  return rows;
}

// ---- the sentence ----

function riderClause(rider: HandCard): string {
  if (rider.intent.card !== "rider") return "";
  if (rider.intent.rider === "Divine Smite") {
    const slot = rider.intent.slotLevel ? ` with a level ${rider.intent.slotLevel} slot` : "";
    return ` If it hits, I use Divine Smite${slot}.`;
  }
  return ` I use ${rider.intent.rider} on this attack.`;
}

// The prose the engine reads. Written the way the token HUD already writes
// it ("I attack Wight 1."), so the DM's tools see nothing new; names are left
// exactly as the sheet and the tracker spell them, because the engine matches
// on them.
const OPTION_CLAUSE: Record<HandAttackOptionId, string> = {
  reckless: " I attack recklessly.",
  stunningStrike: " If it hits, I use Stunning Strike.",
  nonlethal: " I strike to knock them out, not to kill.",
  useInspiration: " I spend my Inspiration on it.",
  strokeOfLuck: " If it misses, I use Stroke of Luck.",
  hurlThroughHell: " If it hits, I use Hurl Through Hell.",
  rapidStrike: " I trade its advantage for Rapid Strike.",
  powerAttack: " I trade accuracy for damage on it.",
  luck: " I spend a luck point on it.",
  stunShot: " If it is a critical hit, I stun them instead of doubling the damage.",
  "openHand:prone": " If it hits, Open Hand Technique knocks them prone.",
  "openHand:push": " If it hits, Open Hand Technique pushes them away.",
  "openHand:no reactions": " If it hits, Open Hand Technique takes their reactions.",
};

const BONUS_ATTACK_NAME: Record<string, string> = { frenzy: "Frenzy", "martial arts": "Martial Arts" };

export function composeSentence(
  card: HandCard,
  aim: HandAim | null,
  riders: HandCard[] = [],
  choices: HandChoices = {},
): string {
  const who = aim?.kind === "self" ? "myself" : aim?.name ?? "";
  const intent = card.intent;
  if (intent.card === "attack") {
    const how = intent.weapon === "Unarmed strike" ? "an unarmed strike" : `my ${intent.weapon}`;
    const bonusAttack = intent.attack?.bonusAttack;
    const lead = intent.offHand
      ? `I make my off-hand attack${who ? ` against ${who}` : ""} with ${how} as a bonus action.`
      : bonusAttack
        ? `I attack ${who || "the nearest enemy"} with ${how} as a bonus action (${BONUS_ATTACK_NAME[bonusAttack] ?? (card.engineName ?? card.name).replace(/ attack$/, "")}).`
        : `I attack ${who || "the nearest enemy"} with ${how}.`;
    const options = (choices.options ?? []).map((id) => OPTION_CLAUSE[id]).join("");
    return lead + options + riders.map(riderClause).join("");
  }
  if (intent.card === "reaction") {
    const at = !who ? "" : aim?.kind === "enemy" ? ` at ${who}` : ` for ${who}`;
    if (intent.spell && intent.item) return `I cast ${intent.spell} from my ${intent.item}${at} as a reaction.`;
    return intent.spell
      ? `I cast ${intent.spell}${at} as a reaction${intent.slotLevel && intent.slotLevel > 1 ? ` using a level ${intent.slotLevel} slot` : ""}.`
      : `I use ${intent.feature}${at} as my reaction.`;
  }
  if (intent.card === "spell") {
    // Several creatures share the casting: they are named, each with its share.
    const shared = shareList(card, aim, choices);
    const named = shared.length > 1 || (shared.length === 1 && shared[0].count > 1) ? sharePhrase(card, shared) : who;
    const where = !named ? "" : aim?.kind === "enemy" ? ` at ${named}` : ` on ${named}`;
    const slot = intent.item ? "" : intent.slotLevel ? ` using a level ${intent.slotLevel} slot` : "";
    const ring = intent.item ? ` from my ${intent.item}` : "";
    const how = card.cost === "bonus" ? " as a bonus action" : card.cost === "reaction" ? " as a reaction" : "";
    const picked = chosenLabel(card, choices, true);
    // The square the player picked on the board, in the engine's (x,y).
    const laid = card.area && hasPick(card.area, choices.area) ? ` ${describePick(card.area, choices.area ?? {})}` : "";
    return `I cast ${intent.spell}${ring}${picked ? ` (${picked})` : ""}${where}${laid}${how}${slot}.${card.ridden ? riders.map(riderClause).join("") : ""}`;
  }
  if (intent.card === "feature") {
    // The creatures of the player's choice, every one named (CHOSEN_CREATURES).
    const shared = shareList(card, aim, choices);
    const chosen = shared.length > 1 ? sharePhrase(card, shared) : who;
    const where = !chosen || aim?.kind === "self" ? "" : ` on ${chosen}`;
    const how = card.cost === "bonus" ? " as a bonus action" : "";
    // A pool is spent by amount; the blank is where the player says how much.
    const picked = chosenLabel(card, choices, true);
    const named = `${card.engineName ?? card.name}${picked ? ` (${picked})` : ""}`;
    const options = (choices.options ?? []).map((id) => OPTION_CLAUSE[id]).join("");
    // The square a feature moves a creature to (hand-paid-move.ts), in the
    // engine's (x,y); a swap goes with its creature alone.
    const to = card.area?.move && hasPick(card.area, choices.area) && !(card.moves?.needs === "either" && aim) ? ` ${describePick(card.area, choices.area ?? {})}` : "";
    return card.compose ? `I use ${named}${where} for  ${card.unit ?? "hit points"}.` : `I use ${named}${where}${to}${how}.${options}`;
  }
  if (intent.card === "rider") {
    return `I use ${intent.rider} on my next hit.`;
  }
  // The DM's monster cards write their own line (monster-hand.ts) and go
  // to the console's route, so there is no player sentence for them.
  if (intent.card === "monster") {
    return "";
  }
  if (intent.card === "gear") {
    const item = chosenLabel(card, choices, true) ?? "it";
    switch (intent.action) {
      case "equip":
        return card.id === "gear:don-shield" ? `I strap on my ${item}.` : `I draw my ${item}.`;
      case "unequip":
        return card.id === "gear:doff-shield" ? `I take off my ${item}.` : `I stow my ${item}.`;
      case "drop":
        return `I drop my ${item}.`;
      case "pick_up":
        return `I pick up the ${item}.`;
      case "hand":
        return `I hand my ${item} to ${who || "my ally"}.`;
      case "use":
        if (card.id.startsWith("gear:kindle:")) {
          return `I speak the command word of my ${item}.`;
        }
        if (card.id === "gear:consume") {
          return aim && aim.kind !== "self" ? `I use my ${item} on ${who}.` : `I use my ${item}.`;
        }
        return aim && aim.kind !== "self" ? `I give ${who} my ${item} to drink.` : `I drink my ${item}.`;
    }
  }
  // The feature that routes it to the bonus action is the card's name
  // before the colon ("Cunning Action: Dash").
  const route = intent.bonus ? (card.engineName ?? card.name).split(":")[0].trim() : "";
  const bonus = route ? ` as a bonus action (${route})` : "";
  switch (intent.action) {
    case "dodge":
      return `I take the Dodge action${bonus}.`;
    case "dash":
      return `I Dash${bonus}.`;
    case "disengage":
      return `I Disengage${bonus} and step away.`;
    case "help":
      return `I take the Help action for ${who || "my ally"}.`;
    case "hide":
      return `I Hide${bonus}.`;
    case "search":
      return "I take the Search action.";
    case "escape":
      // A spell's hold names its spell on the card ("Escape: Web").
      return (card.engineName ?? card.name).startsWith("Escape: ") ? `I try to break free of ${(card.engineName ?? card.name).slice("Escape: ".length)}.` : "I try to escape the grapple.";
    case "ready": {
      const trigger = choices.trigger?.trim().replace(/\.$/, "");
      const picked = chosenValue(card, choices) ?? "";
      // An "@" pick is one of take_action's readied actions; a name is a spell.
      const held = picked.startsWith("@") ? (READIED_WORDS[picked.slice(1) as Readiable] ?? picked.slice(1)) : picked || "an attack";
      return trigger ? `I ready ${held} for when ${trigger}.` : "I ready an action: ";
    }
    case "grapple":
      return `I try to grapple ${who || "the nearest enemy"}${bonus}.`;
    case "shove":
      return `I shove ${who || "the nearest enemy"}${bonus}.`;
    case "use-object":
      return `I use an object${bonus}: `;
    case "end-turn":
      return "I end my turn.";
    case "stand-up":
      return "I stand up.";
    case "stabilize":
      return `I try to stabilize ${who || "my dying ally"}.`;
    case "wake":
      return `I shake ${who || "my ally"} awake.`;
    case "study":
      return "I study the enemy to tell who leads them.";
    case "steady-aim":
      return "I hold still and take Steady Aim.";
    case "dismount":
      return "I dismount.";
    case "mount": {
      const steed = chosenValue(card, choices) ?? intent.mount;
      return steed ? `I mount ${steed}.` : "I mount up.";
    }
  }
}

// The localized display sentence shown in the Aim Bar preview while keeping
// `composeSentence` untouched for engine parsing.
export function composeDisplaySentence(
  card: HandCard,
  aim: HandAim | null,
  riders: HandCard[] = [],
  choices: HandChoices = {},
  t: T = enT,
  locale: Locale = "en",
): string {
  if (locale === "en") return composeSentence(card, aim, riders, choices);
  const who = aim?.kind === "self" ? t("myself") : aim?.name ?? "";
  const intent = card.intent;
  const displayCard = cardDisplayName(card, locale);
  if (intent.card === "attack") {
    const weapon = intent.weapon === "Unarmed strike" ? t("an unarmed strike") : contentName("items", intent.weapon, locale);
    const bonusAttack = intent.attack?.bonusAttack;
    const target = who || t("the nearest enemy");
    const lead = intent.offHand
      ? who
        ? t("I make my off-hand attack against {who} with {weapon} as a bonus action.", { who, weapon })
        : t("I make my off-hand attack with {weapon} as a bonus action.", { weapon })
      : bonusAttack
        ? t("I attack {who} with {weapon} as a bonus action ({feature}).", { who: target, weapon, feature: t(BONUS_ATTACK_NAME[bonusAttack] ?? (card.engineName ?? card.name).replace(/ attack$/, "")) })
        : t("I attack {who} with {weapon}.", { who: target, weapon });
    const options = (choices.options ?? []).map((id) => ` ${t(OPTION_CLAUSE[id].trim())}`).join("");
    const riderNotes = riders
      .map((rider) => {
        if (rider.intent.card !== "rider") return "";
        if (rider.intent.rider === "Divine Smite") {
          return rider.intent.slotLevel
            ? ` ${t("If it hits, I use Divine Smite with a level {level} slot.", { level: rider.intent.slotLevel })}`
            : ` ${t("If it hits, I use Divine Smite.")}`;
        }
        return ` ${t("I use {rider} on this attack.", { rider: cardDisplayName(rider, locale) })}`;
      })
      .join("");
    return lead + options + riderNotes;
  }
  if (intent.card === "spell") {
    const spell = contentName("spells", intent.spell, locale);
    const shared = shareList(card, aim, choices);
    const named = shared.length > 1 || (shared.length === 1 && shared.every((share) => share.count > 1)) ? sharePhrase(card, shared, t) : who;
    const where = !named ? "" : aim?.kind === "enemy" ? ` ${t("at {who}", { who: named })}` : ` ${t("on {who}", { who: named })}`;
    const slot = intent.item ? "" : intent.slotLevel ? ` ${t("using a level {level} slot", { level: intent.slotLevel })}` : "";
    const ring = intent.item ? ` ${t("from my {item}", { item: contentName("items", intent.item, locale) })}` : "";
    const how = card.cost === "bonus" ? ` ${t("as a bonus action")}` : card.cost === "reaction" ? ` ${t("as a reaction")}` : "";
    const picked = chosenLabel(card, choices);
    const laid = card.area && hasPick(card.area, choices.area) ? ` ${pickWords(t, card.area, choices.area ?? {})}` : "";
    const smiting = card.ridden && riders.some((rider) => rider.intent.card === "rider" && rider.intent.rider === "Divine Smite") ? ` ${t("If it hits, I use Divine Smite.")}` : "";
    return (
      t("I cast {spell}{ring}{picked}{where}{laid}{how}{slot}.", {
        spell,
        ring,
        picked: picked ? ` (${picked})` : "",
        where,
        laid,
        how,
        slot,
      }) + smiting
    );
  }
  if (intent.card === "reaction") {
    const at = !who ? "" : aim?.kind === "enemy" ? ` ${t("at {who}", { who })}` : ` ${t("for {who}", { who })}`;
    if (intent.spell && intent.item) {
      return t("I cast {spell} from my {item}{at} as a reaction.", { spell: contentName("spells", intent.spell, locale), item: contentName("items", intent.item, locale), at });
    }
    return intent.spell
      ? t("I cast {spell}{at} as a reaction{slot}.", { spell: contentName("spells", intent.spell, locale), at, slot: intent.slotLevel && intent.slotLevel > 1 ? ` ${t("using a level {level} slot", { level: intent.slotLevel })}` : "" })
      : t("I use {feature}{at} as my reaction.", { feature: displayCard, at });
  }
  if (intent.card === "feature") {
    const shared = shareList(card, aim, choices);
    const chosen = shared.length > 1 ? sharePhrase(card, shared, t) : who;
    const where = !chosen || aim?.kind === "self" ? "" : ` ${t("on {who}", { who: chosen })}`;
    const how = card.cost === "bonus" ? ` ${t("as a bonus action")}` : "";
    const picked = chosenLabel(card, choices);
    const named = `${displayCard}${picked ? ` (${picked})` : ""}`;
    const to = card.area?.move && hasPick(card.area, choices.area) && !(card.moves?.needs === "either" && aim) ? ` ${pickWords(t, card.area, choices.area ?? {})}` : "";
    return card.compose ? t("I use {named}{where} for  {unit}.", { named, where, unit: t(card.unit ?? "hit points") }) : t("I use {named}{where}{how}.", { named, where: `${where}${to}`, how }) + (choices.options ?? []).map((id) => ` ${t(OPTION_CLAUSE[id].trim())}`).join("");
  }
  if (intent.card === "rider") return t("I use {rider} on my next hit.", { rider: displayCard });
  if (intent.card === "monster") return "";
  if (intent.card === "gear") {
    const rawItem = chosenLabel(card, choices) ?? "";
    const item = rawItem ? contentName("items", rawItem, locale) : t("it");
    switch (intent.action) {
      case "equip":
        return card.id === "gear:don-shield" ? t("I strap on my {item}.", { item }) : t("I draw my {item}.", { item });
      case "unequip":
        return card.id === "gear:doff-shield" ? t("I take off my {item}.", { item }) : t("I stow my {item}.", { item });
      case "drop":
        return t("I drop my {item}.", { item });
      case "pick_up":
        return t("I pick up the {item}.", { item });
      case "hand":
        return t("I hand my {item} to {who}.", { item, who: who || t("my ally") });
      case "use":
        if (card.id.startsWith("gear:kindle:")) {
          return t("I speak the command word of my {item}.", { item });
        }
        if (card.id === "gear:consume") {
          return aim && aim.kind !== "self" ? t("I use my {item} on {who}.", { who, item }) : t("I use my {item}.", { item });
        }
        return aim && aim.kind !== "self" ? t("I give {who} my {item} to drink.", { who, item }) : t("I drink my {item}.", { item });
    }
  }
  const route = intent.bonus ? card.name.replace(/:.*/, "").trim() : "";
  const bonus = route ? ` ${t("as a bonus action ({route})", { route: t(route) })}` : "";
  switch (intent.action) {
    case "dodge":
      return t("I take the Dodge action{bonus}.", { bonus });
    case "dash":
      return t("I Dash{bonus}.", { bonus });
    case "disengage":
      return t("I Disengage{bonus} and step away.", { bonus });
    case "help":
      return t("I take the Help action for {who}.", { who: who || t("my ally") });
    case "hide":
      return t("I Hide{bonus}.", { bonus });
    case "search":
      return t("I take the Search action.");
    case "escape":
      return card.name.slice(0, 8) === "Escape: "
        ? t("I try to break free of {spell}.", { spell: contentName("spells", card.name.slice("Escape: ".length), locale) })
        : t("I try to escape the grapple.");
    case "ready": {
      const trigger = choices.trigger?.trim().replace(/\.$/, "");
      const picked = chosenValue(card, choices) ?? "";
      const held = picked.slice(0, 1) === "@" ? t(READIED_WORDS[picked.slice(1) as Readiable] ?? picked.slice(1)) : picked ? contentName("spells", picked, locale) : t("an attack");
      return trigger ? t("I ready {held} for when {trigger}.", { held, trigger }) : t("I ready an action: ");
    }
    case "grapple":
      return bonus
        ? t("I try to grapple {who}{bonus}.", { who: who || t("the nearest enemy"), bonus })
        : t("I try to grapple {who}.", { who: who || t("the nearest enemy") });
    case "shove":
      return bonus
        ? t("I shove {who}{bonus}.", { who: who || t("the nearest enemy"), bonus })
        : t("I shove {who}.", { who: who || t("the nearest enemy") });
    case "use-object":
      return t("I use an object{bonus}: ", { bonus });
    case "end-turn":
      return t("I end my turn.");
    case "stand-up":
      return t("I stand up.");
    case "stabilize":
      return t("I try to stabilize {who}.", { who: who || t("my dying ally") });
    case "wake":
      return t("I shake {who} awake.", { who: who || t("my ally") });
    case "study":
      return t("I study the enemy to tell who leads them.");
    case "steady-aim":
      return t("I hold still and take Steady Aim.");
    case "dismount":
      return t("I dismount.");
    case "mount": {
      const steed = chosenValue(card, choices) ?? intent.mount;
      return steed ? t("I mount {steed}.", { steed }) : t("I mount up.");
    }
  }
}

// The optional structured half of the commit. The action route validates
// `content` and `kind` and drops what it does not know, so this costs an
// older server nothing and gives a newer one the card without parsing prose.
export type HandIntentBody = HandIntent & {
  targetId?: string;
  targetName?: string;
  targetKind?: HandAim["kind"];
  riders?: string[];
};

export function intentBody(
  card: HandCard,
  aim: HandAim | null,
  riders: HandCard[] = [],
  choices: HandChoices = {},
): HandIntentBody {
  const chosen = (choices.options ?? []).filter((id) =>
    card.options?.some((option) => option.id === id && !option.disabled),
  );
  // "openHand:push" is pc_attack's openHand "push"; the rest are flags.
  const args = Object.fromEntries(
    chosen.map((id) => {
      const [key, value] = id.split(":");
      return [key, value ?? true];
    }),
  );
  // Divine Smite's slot rides with the swing under pc_attack's own `smite`
  // (issue 685), so the engine takes the attack and the smite in one call;
  // the riders list below names the card and no more.
  const smiting = riders.find((rider) => rider.intent.card === "rider" && rider.intent.rider === "Divine Smite")?.intent;
  const smite = smiting?.card === "rider" ? smiting.slotLevel : undefined;
  const attack =
    (card.intent.card === "attack" || card.ridden || card.options) && (chosen.length || (card.intent.card === "attack" && card.intent.attack) || smite)
      ? { attack: { ...(card.intent.card === "attack" ? card.intent.attack : {}), ...args, ...(smite ? { smite } : {}) } }
      : {};
  const trigger = card.asks === "trigger" && choices.trigger?.trim() ? { trigger: choices.trigger.trim() } : {};
  const value = chosenValue(card, choices);
  const pick =
    // A summoning card's creature, kind, number or forms (issue 685), under
    // cast_buff's own names.
    card.summon
      ? summonIntent(card, summonChoicesOf(card, choices))
      : !value || !card.choice
      ? {}
      : card.choice.arg === "readySpell"
        ? value.startsWith("@")
          ? { readyAction: value.slice(1) }
          : { readySpell: value, ...(card.choice.levels?.[value] ? { readyLevel: card.choice.levels[value] } : {}) }
        : { [card.choice.arg]: value };
  // A swap (Benign Transposition) goes with its creature alone: a square sent
  // beside it would be the plain jump instead (hand-paid-move.ts).
  // A move that belongs to another option of the pick names nobody.
  const who = paidMoveOff(card, choices) ? null : aim;
  const area = card.area && choices.area && !(card.moves?.needs === "either" && who) ? areaArgs(card.area, choices.area) : {};
  // Sent even for one creature taking every dart or ray, so the engine
  // throws them all rather than one (issue 570).
  const shared = shareList(card, aim, choices);
  return {
    ...card.intent,
    ...attack,
    ...trigger,
    ...pick,
    ...area,
    ...(shared.length ? { shares: shared } : {}),
    ...(who ? { targetId: who.id, targetName: who.name, targetKind: who.kind } : {}),
    ...(riders.length ? { riders: riders.map((rider) => rider.name) } : {}),
  };
}

// A press on an option chip: a flag turns on or off; an option of a group
// (Open Hand's three riders) replaces the one chosen before it, and a second
// press takes it back.
export function toggleOption(
  options: HandAttackOption[],
  current: HandAttackOptionId[],
  id: HandAttackOptionId,
): HandAttackOptionId[] {
  if (current.includes(id)) return current.filter((entry) => entry !== id);
  const group = options.find((option) => option.id === id)?.group;
  const kept = group ? current.filter((entry) => options.find((option) => option.id === entry)?.group !== group) : current;
  return [...kept, id];
}

// ---- the turn as the engine will count it ----

// What playing this card would spend, in the engine's own marks. The Hand
// itself never keeps this (the engine's projection is the count); the tests
// use it to walk a turn card by card. `allowed` is the swings the Attack
// action grants (1 + Extra Attack).
export function afterCommit(turn: HandTurn, card: HandCard, allowed = 1): HandTurn {
  const intent = card.intent;
  // A strike a condition grants is a swing only when it costs the action
  // (Flame Blade); Spiritual Weapon's is a bonus action, or rides its casting.
  // Flame Blade's is the whole action, which Extra Attack does not repeat.
  const swing = intent.card === "attack" && !intent.offHand && !intent.attack?.bonusAttack && card.cost !== "bonus" && card.cost !== "free" && !card.wholeAction;
  const contest = intent.card === "basic" && (intent.action === "grapple" || intent.action === "shove");
  // The engine's own spend functions do the counting (Extra Attack, Haste's
  // one weapon attack, Action Surge, Flurry of Blows).
  const budget = budgetOf(turn, { id: "hand" }, allowed);
  const result =
    card.attackCantrip
      ? spendCantripAttack(budget, card.name, "")
      : swing || contest
      ? spendAttack(budget, "", { unarmed: intent.card === "attack" && intent.weapon === "Unarmed strike", hasteOk: !contest })
      : card.cost === "action" || card.cost === "bonus" || card.cost === "reaction"
        ? spendAction(budget, card.cost, card.name, "")
        : null;
  // A gear card that is the object interaction marks it; once it is gone,
  // the card's cost is the Use an Object action and is spent above.
  const interacts = card.interaction === true;
  const spent = result && result.ok ? result.budget : budget;
  const next: HandTurn = {
    ...turn,
    actionUsed: spent.actionUsed,
    bonusUsed: spent.bonusUsed,
    reactionUsed: spent.reactionUsed,
    attacksMade: spent.attacksMade,
    extraActions: spent.extraActions,
    grantedActions: spent.grantedActions,
    flurryStrikes: spent.flurryStrikes,
    marks: spent.oncePerTurn,
    ...(turn.interactionUsed || interacts ? { interactionUsed: true } : {}),
  };
  // What the Attack action was made with, as the engine records it
  // (pc-attack-spend.ts) and the public turn says it: the off-hand card
  // reads it (issue 210).
  if (swing && result?.ok && intent.card === "attack") {
    const properties = weaponNamed(intent.weapon ?? "")?.properties ?? [];
    const wielded = card.melee && intent.weapon !== "Unarmed strike";
    next.lightMeleeAttack = Boolean(turn.lightMeleeAttack) || (wielded && properties.includes("light"));
    next.oneHandMeleeAttack = Boolean(turn.oneHandMeleeAttack) || (wielded && !properties.includes("two-handed"));
  }
  // The cast guard's marks (cast-rules.ts turnCharge): a bonus-action spell,
  // or a levelled spell with the action, leaves room for a cantrip only.
  // A spell out of a ring leaves neither: use_item spends the action alone.
  if (card.intent.card === "spell" && !card.intent.item && (card.cost === "action" || card.cost === "bonus")) {
    const mark = card.cost === "bonus" ? BONUS_SPELL : card.resource !== "Cantrip" ? LEVELLED_SPELL : null;
    if (mark && !(next.marks ?? []).includes(mark)) next.marks = [...(next.marks ?? []), mark];
  }
  // The strike that came with its casting, once a turn (pc-attack-spend.ts).
  if (intent.card === "attack" && card.cost === "free") {
    const mark = grantedRideMark(intent.weapon);
    if (!(next.marks ?? []).includes(mark)) next.marks = [...(next.marks ?? []), mark];
  }
  // Action Surge grants a whole additional action (the engine's
  // grantedActions), not Haste's restricted one.
  if (card.intent.card === "feature" && card.intent.resourceId === "action_surge") {
    next.grantedActions = (turn.grantedActions ?? 0) + 1;
    if (!(next.marks ?? []).includes(ACTION_SURGED)) next.marks = [...(next.marks ?? []), ACTION_SURGED];
  }
  return next;
}

// ---- a target picked on the board ----

// The board's targeting mode already reaches the composer as a sentence
// ("I attack Wight 1.", "I cast  at Wight 1."). While a card is raised that
// sentence is read as the pick, so a tap on the map aims the card without the
// board knowing the Hand exists. Longest name first, so "Wight 12" is never
// taken for "Wight 1".
export function targetFromComposedText(text: string, names: string[]): string | null {
  const match = /^I (?:attack|cast\s+at)\s+(.+?)\.?\s*$/i.exec(text.trim());
  if (!match) return null;
  const said = textKey(match[1]);
  const sorted = [...names].sort((a, b) => b.length - a.length);
  return sorted.find((name) => textKey(name) === said) ?? null;
}

// Window events a board can use to aim a raised card directly: the Hand
// announces the aim, and listens for a pick by tracker id or by name.
export const HAND_AIM_EVENT = "odm:hand-aim";
export const HAND_TARGET_EVENT = "odm:hand-target";
export const HAND_BOARD_ACTION_EVENT = "odm:hand-board-action";
export const HAND_BOARD_STATUS_EVENT = "odm:hand-board-status";
export type HandBoardAction = "attack" | "cast" | "dodge" | "dash" | "disengage" | "help";
export const HAND_BOARD_CONTROL_EVENT = "odm-hand-board-control";
export const HAND_BOARD_SURFACE_EVENT = "odm-hand-board-surface";
export type HandBoardActionDetail = { campaignId: string; action: HandBoardAction; targetId?: string; nativeChoices?: boolean };
export type HandBoardControlDetail = { campaignId: string; signature: string; actionId: BoardControlId; value?: string };
export type HandBoardStatus = { campaignId: string; sending: boolean; notice: string; panel?: BoardPanel | null; signature?: string };
export type HandAimDetail = {
  active: boolean;
  cardId: string | null;
  target: HandCard["target"] | null;
  // An area spell's shape and the squares picked for it so far, so the board
  // can take the taps and draw the area (src/lib/battlemap/hand-area.ts).
  area?: HandArea | null;
  pick?: AreaPick;
  // The creature the card is aimed at, by id: the board centres an area on
  // it (or points one at it) until a square is tapped.
  aimId?: string | null;
};
export type HandTargetDetail = { id?: string; name?: string };

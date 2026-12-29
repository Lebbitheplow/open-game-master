// The Hand's gear cards (issue #424): what a character does with the things
// in their hands during a fight, each sent to the tool that keeps the count
// (handle_item, use_item, stabilize, dismount), so the card costs what the
// engine charges.
//
// SRD 5.1: drawing or stowing a weapon, picking something up and handing it
// over are the one free object interaction a turn; a second takes the Use an
// Object action. Dropping something costs nothing. A shield is an action to
// don or doff; armor takes minutes, so it has no card. Drinking a potion or
// feeding one to an ally is an action, and so is stabilizing a dying ally.
// Dismounting costs half the rider's speed.
//
// Pure and database-free: scripts/test-hand-gear.mjs drives it.
import { contentName } from "@/lib/content/names";
import { translate, type Locale } from "@/lib/messages-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);
// An item as the reader names it, inside a sentence.
const itemWord = (name: string, t: T) => contentName("items", name, (t as { locale?: Locale }).locale ?? "en");
import { guessedRehand, guessStands, handsFullError, handsFullFor, rehandIsAChoice, spendInteraction, gearKindOf, inHand } from "@/lib/dm/gear-hands";
import type { SpendResult } from "@/lib/dm/action-budget";
import { dualWields } from "@/lib/dm/attack-rules";
import { hasFastHands } from "@/lib/dm/bonus-routes";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { wearingIsExplicit } from "@/lib/srd/armor";
import { healsByEntry, healsOf, itemTags } from "@/lib/srd/item-tags";
import { textKey } from "@/lib/language/text-logic";
import { commandWordProblem } from "@/lib/dm/command-word";
import { gearDefOfRow } from "@/lib/srd/magic-gear";
import {
  budgetOf,
  costGate,
  gated,
  signed,
  standingGate,
  type Gate,
  type HandCard,
  type HandChoice,
  type HandCost,
  type HandGearContext,
  type HandTurn,
} from "@/lib/battlemap/hand-core";
import type { HandGearAction } from "@/lib/battlemap/hand-intent";
import { LEADER_DC } from "@/lib/dm/leader-logic";
import { computeSheetDerived } from "@/lib/srd";

// A pick of more than this many rows is cut to the first ones: the pills
// sit in the aim bar, and a pack's whole contents is not a choice.
const MAX_PICKS = 8;

const BLANK = {
  range: "Self",
  dice: "",
  roll: "no roll",
  resource: "",
  condition: "",
  toHit: null,
  damage: null,
  damageType: "",
  heals: false,
  save: null,
  melee: false,
  disabled: null,
  spent: false,
  compose: false,
} as const;

function card(
  id: string,
  name: string,
  action: HandGearAction,
  cost: HandCost,
  rules: string,
  icon: HandCard["icon"],
  extra: Partial<HandCard> = {},
  t: T = enT,
): HandCard {
  return {
    ...BLANK,
    range: t("Self", { context: "table.hand.range.self" }),
    roll: t("no roll", { context: "table.hand.roll.none" }),
    id: `gear:${id}`,
    type: "basic",
    name,
    cost,
    rules,
    icon,
    target: "none",
    intent: { card: "gear", action },
    ...extra,
  };
}

function pick(label: string, rows: Array<{ value: string; label: string; note?: string }>): HandChoice {
  return { arg: "item", label, options: rows.slice(0, MAX_PICKS) };
}

function once<T>(rows: T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const name = textKey(key(row));
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

const rowPick = (item: EquipmentItem) => ({ value: item.name, label: item.name, ...(item.qty > 1 ? { note: `×${item.qty}` } : {}) });

// A potion by either tag: one tagged only a healing potion is still drunk
// (use_item heals it by that tag, src/lib/dm/item-logic.ts).
const isPotion = (item: EquipmentItem) => {
  const tags = itemTags(item);
  return tags.includes("potion") || tags.includes("healing_potion");
};

// A row that heals says how much beside its count, so a player picks the loaf
// that heals 5 over the potion that heals 2d4+2 without opening either.
const healPick = (item: EquipmentItem, t: T) => {
  const heals = healsOf(item);
  const detail = [item.qty > 1 ? `×${item.qty}` : "", heals ? t("heals {dice}", { dice: heals }) : ""].filter(Boolean).join(" · ");
  return { value: item.name, label: item.name, ...(detail ? { note: detail, detail } : {}) };
};

// What the interaction costs now: nothing while it is unspent, the Use an
// Object action after (Fast Hands' bonus action for a thief), in the
// engine's own words when neither is left.
function interactionCost(sheet: CharacterSheet, turn: HandTurn, t: T = enT): { cost: HandCost; note: string; gate: Gate } {
  if (!turn.interactionUsed) {
    return { cost: "free", note: t("Your free object interaction this turn."), gate: null };
  }
  const result = spendInteraction(budgetOf(turn, sheet), {
    what: "another object",
    who: sheet.name,
    fastHands: hasFastHands(sheet),
    dualWielder: dualWields(sheet.feats, sheet.campaignId),
  });
  const bonus = result.ok && result.budget.bonusUsed && !turn.bonusUsed;
  return {
    cost: bonus ? "bonus" : "action",
    note: bonus
      ? t("Your free object interaction is spent: Fast Hands makes this one your bonus action.")
      : t("Your free object interaction is spent: this one takes the Use an Object action."),
    gate: interactionGate(result, sheet.name, "another object", t),
  };
}

// The engine's refusals the gear cards carry (src/lib/dm/gear-hands.ts),
// matched exactly and carried into the reader's words; a sentence the
// mapping has not met keeps the engine's English. Each mapping, refusal → key:
//   handsFullError, a draw with no hand free → table.hand.gear.handsFull
//   spendInteraction, the action gone → table.hand.gear.interactionSpentAction
//   spendInteraction, an attack cannot draw too → table.hand.gear.interactionSpentAttack
// The "already went on" clause names what the budget spent, which the Hand
// always builds as "an object" (budgetOf); a different wording falls back.
function handsFullReason(who: string, what: string, full: readonly string[], t: T, firstChange = false): string {
  const items = full.join(" and ");
  // While the hands are the engine's guess, stowing one is free (the Stow
  // card says so), so the way out is not the object interaction.
  if (firstChange) {
    return t("{name}'s hands are full ({items}), so {what} cannot be drawn yet. Put one of them away first: nobody had said which weapon was out, so this first change costs nothing.", { name: who, items, what });
  }
  if (
    handsFullError(who, what, full, "drawn", "player") ===
    `${who}'s hands are full (${items}), so ${what} cannot be drawn yet. Dropping one is free; putting one away takes your object interaction this turn.`
  ) {
    return t("{name}'s hands are full ({items}), so {what} cannot be drawn yet. Dropping one is free; putting one away takes your object interaction this turn.", { name: who, items, what });
  }
  // The player's words (gear-hands.ts WAYS_OUT): a player never reads a
  // tool's name.
  return handsFullError(who, what, full, "drawn", "player");
}

function interactionGate(result: SpendResult, who: string, what: string, t: T): Gate {
  if (result.ok) {
    return null;
  }
  const spent = `${who}'s free object interaction this turn already went on an object`;
  if (result.error === `${spent}, and ${what} would be a second: that takes the Use an Object action, which ${who} has already spent. It can wait for their next turn.`) {
    return { reason: t("{name}'s free object interaction this turn already went on an object, and {what} would be a second: that takes the Use an Object action, which {name} has already spent. It can wait for their next turn.", { name: who, what }), spent: true };
  }
  if (result.error === `${spent}, and ${what} would be a second, which takes the Use an Object action: an attack cannot draw it as well. ${who} attacks with what they hold, or draws it on their next turn.`) {
    return { reason: t("{name}'s free object interaction this turn already went on an object, and {what} would be a second, which takes the Use an Object action: an attack cannot draw it as well. {name} attacks with what they hold, or draws it on their next turn.", { name: who, what }), spent: true };
  }
  return { reason: result.error, spent: true };
}

// `walled`: who beside this character a wall stands between (HandBoardFacts).
export function gearCards(sheet: CharacterSheet, turn: HandTurn, context: HandGearContext = {}, walled: readonly string[] = [], t: T = enT, silence: string | null = null, kindles = true): HandCard[] {
  const standing = standingGate(sheet, turn, "action", t);
  const free = standingGate(sheet, turn, "free", t);
  const interaction = interactionCost(sheet, turn, t);
  const touch = { cost: interaction.cost, resource: interaction.cost === "free" ? t("Interaction", { context: "table.hand.gear.interaction" }) : "", interaction: true };
  const cards: HandCard[] = [];
  const equipment = sheet.equipment;
  const explicit = wearingIsExplicit(equipment);
  const weapons = once(equipment.filter((item) => gearKindOf(item) === "weapon"), (item) => item.name);
  const held = weapons.filter((item) => inHand(item, equipment));
  const stowed = explicit ? weapons.filter((item) => item.equipped !== true) : [];
  // While the hands are the engine's guess, the first draw or stow is free
  // and a draw puts the guessed weapons in its way away (gear-hands.ts
  // guessedRehand), as handle_item charges it.
  const guess = guessStands(equipment);
  const guessNote = t("Free this once: nobody has said which weapon is out, so the first change from the game's pick costs nothing.");
  const handle = guess ? { cost: "free" as const, resource: "", interaction: false } : touch;

  // The shield: on the arm or off it, an action either way.
  const shield = equipment.find((item) => gearKindOf(item) === "shield");
  if (shield) {
    const worn = inHand(shield, equipment);
    cards.push(
      gated(
        card(
          worn ? "doff-shield" : "don-shield",
          worn ? t("Take off {name}", { name: shield.name }) : t("Strap on {name}", { name: shield.name }),
          worn ? "unequip" : "equip",
          "action",
          worn ? t("An action to take it off: your AC drops by its bonus, and the hand is free.") : t("An action to strap it on: its bonus to AC, and that hand is taken."),
          { kind: "item", key: shield.name, family: "item-armor" },
          { choice: pick(t("Shield"), [rowPick(shield)]) },
          t,
        ),
        standing,
        costGate("action", turn, sheet, worn ? `taking off ${shield.name}` : `strapping on ${shield.name}`, t, worn ? t("taking off {item}", { item: itemWord(shield.name, t) }) : t("strapping on {item}", { item: itemWord(shield.name, t) })),
      ),
    );
  }

  if (stowed.length) {
    // Only what a free hand can take; with none free, the card says how to
    // free one (dropping is free, putting one away is the interaction).
    // While the guess stands, a draw that would have to choose which held
    // weapon goes back is not offered: handle_item asks for that choice
    // (gear-hands.ts rehandIsAChoice), and the free Stow card makes it.
    const fits = stowed.filter((item) => {
      if (!guess) return !handsFullFor(equipment, item).length;
      const rehand = guessedRehand(equipment, item);
      return rehand !== null && !rehandIsAChoice(equipment, item, rehand);
    });
    const full: Gate = fits.length ? null : { reason: handsFullReason(sheet.name, "another weapon", handsFullFor(equipment, stowed[0]), t, guess), spent: false };
    cards.push(
      gated(
        card("draw", t("Draw a weapon"), "equip", handle.cost, `${guess ? guessNote : interaction.note} ${t("A hand holds one weapon; a two-handed one takes both.")}`, { kind: "action", key: "use-object" }, {
          resource: handle.resource,
          interaction: handle.interaction,
          choice: pick(t("Weapon"), (fits.length ? fits : stowed).map(rowPick)),
        }, t),
        standing,
        full,
        guess ? null : interaction.gate,
      ),
    );
  }
  if (held.length) {
    cards.push(
      gated(
        card("stow", t("Stow a weapon"), "unequip", handle.cost, `${guess ? guessNote : interaction.note} ${t("Sheathed or slung, it is ready to draw again.")}`, { kind: "action", key: "use-object" }, {
          resource: handle.resource,
          interaction: handle.interaction,
          choice: pick(t("Weapon"), held.map(rowPick)),
        }, t),
        standing,
        guess ? null : interaction.gate,
      ),
    );
    // Letting go costs nothing, and the thing lies where it fell.
    cards.push(
      gated(
        card("drop", t("Drop"), "drop", "free", t("Free: it falls at your feet and lies there to be picked up."), { kind: "action", key: "use-object" }, {
          choice: pick(t("Item"), held.map(rowPick)),
        }, t),
        free,
      ),
    );
  }

  const reach = (context.drops ?? []).filter((drop) => drop.reach);
  if (reach.length) {
    cards.push(
      gated(
        card("pick-up", t("Pick up"), "pick_up", touch.cost, `${interaction.note} ${t("Something within 5 feet of you.")}`, { kind: "action", key: "use-object" }, {
          resource: touch.resource,
          interaction: touch.interaction,
          choice: pick(t("Item"), once(reach, (drop) => drop.name).map((drop) => ({ value: drop.id, label: drop.name }))),
        }, t),
        standing,
        interaction.gate,
      ),
    );
  }

  // Something passed to an ally within 5 feet: a weapon, a potion, a scroll.
  const passable = once(
    equipment.filter((item) => {
      const kind = gearKindOf(item);
      if (kind === "armor" || kind === "shield" || (kind === "worn" && item.equipped === true)) return false;
      const tags = itemTags(item);
      return kind === "weapon" || isPotion(item) || tags.includes("scroll") || tags.includes("consumable") || healsByEntry(item);
    }),
    (item) => item.name,
  );
  if (passable.length && (context.allies ?? 0) > 0) {
    cards.push(
      gated(
        card("hand", t("Hand to an ally"), "hand", touch.cost, `${interaction.note} ${t("They must be within 5 feet; it is theirs to use on their turn.")}`, { kind: "action", key: "help" }, {
          resource: touch.resource,
          interaction: touch.interaction,
          target: "ally",
          range: t("5 ft"),
          choice: pick(t("Item"), passable.map(rowPick)),
        }, t),
        standing,
        interaction.gate,
      ),
    );
  }

  // A Flame Tongue in hand, lit or put out by its command word: a bonus action
  // (use_item, src/lib/dm/kindle-item.ts).
  for (const blade of held.filter((item) => kindles && item.attuned && gearDefOfRow(item)?.weapon?.kindles)) {
    const mute = commandWordProblem(sheet, blade, silence);
    cards.push(
      gated(
        card(
          `kindle:${textKey(blade.name)}`,
          blade.ablaze ? t("Put out {name}", { name: blade.name }) : t("Light {name}", { name: blade.name }),
          "use",
          "bonus",
          blade.ablaze ? t("A bonus action and its command word: the flames go out.") : t("A bonus action and its command word: every hit burns until you put it out, drop it or put it away."),
          { kind: "item", key: blade.name, family: "item-gear" },
          { intent: { card: "gear", action: "use", bonus: true }, choice: pick(t("Item"), [rowPick(blade)]) },
          t,
        ),
        mute ? { reason: mute, spent: false } : null,
        standingGate(sheet, turn, "bonus", t),
        costGate("bonus", turn, sheet, "speaking a command word", t, t("speaking a command word")),
      ),
    );
  }

  // A potion, drunk or poured down an ally's throat: an action (use_item).
  const potions = once(equipment.filter(isPotion), (item) => item.name);
  if (potions.length) {
    cards.push(
      gated(
        card("potion", t("Drink a potion"), "use", "action", t("An action, for you or an ally within reach: a dying ally drinks too."), { kind: "item", key: potions[0].name, family: "item-gear" }, {
          target: "ally",
          range: t("Touch"),
          choice: pick(t("Potion"), potions.map((item) => healPick(item, t))),
        }, t),
        standing,
        costGate("action", turn, sheet, "drinking a potion", t),
      ),
    );
  }

  // A workshop item that heals and is no potion (a baker's loaf, a salve):
  // eaten or put on yourself or an ally within reach, an action, as a potion
  // is (use_item rolls what its entry heals).
  const healers = once(equipment.filter((item) => healsByEntry(item) && !isPotion(item)), (item) => item.name);
  if (healers.length) {
    cards.push(
      gated(
        card("consume", t("Use a healing item"), "use", "action", t("An action, for you or an ally within reach: it is used up, and heals what it says."), { kind: "item", key: healers[0].name, family: "item-gear" }, {
          target: "ally",
          range: t("Touch"),
          choice: pick(t("Item"), healers.map((item) => healPick(item, t))),
        }, t),
        standing,
        costGate("action", turn, sheet, "using an item", t, t("using an item")),
      ),
    );
  }

  // Basics that only matter now and then.
  const dying = context.dying ?? [];
  if (dying.some((ally) => ally.id !== sheet.id)) {
    cards.push(
      gated(
        {
          ...BLANK,
          id: "basic:stabilize",
          type: "basic",
          name: t("Stabilize"),
          cost: "action",
          range: t("Touch"),
          dice: t("Medicine DC 10"),
          roll: t("skill check"),
          rules: t("An action: a DC 10 Medicine check, or a healer's kit with no roll, and they stop dying."),
          icon: { kind: "action", key: "help" },
          target: "ally",
          intent: { card: "basic", action: "stabilize" },
        },
        standing,
        costGate("action", turn, sheet, "stabilizing", t, t("stabilizing")),
      ),
    );
  }
  // Wake: only beside an ally Sleep or Hypnotic Pattern holds, within 5 feet
  // as take_action's reach says, and with no wall between, which it refuses
  // too (Y21); off the board nothing measures it (shake-awake.ts).
  const wakeable = (ally: { id: string; feet?: number }) =>
    ally.id !== sheet.id && (ally.feet === undefined || ally.feet <= 5) && !walled.includes(ally.id);
  if ((context.sleepers ?? []).some(wakeable)) {
    cards.push(
      gated(
        {
          ...BLANK,
          id: "basic:wake",
          type: "basic",
          name: t("Wake"),
          cost: "action",
          range: t("5 ft"),
          rules: t("An action: shake an ally within 5 ft out of Sleep or Hypnotic Pattern. They wake still prone."),
          icon: { kind: "action", key: "help" },
          target: "ally",
          // take_action refuses a shake of oneself: the aim bar leaves out
          // the holder's own chip.
          othersOnly: true,
          intent: { card: "basic", action: "wake" },
        },
        standing,
        costGate("action", turn, sheet, "shaking them awake", t, t("shaking them awake")),
      ),
    );
  }
  // Study: only while the enemy in sight is a group the party has not read
  // for a leader. The card is dealt whether or not there is one to find, so
  // holding it tells nobody that there is (issue 1501, step 5,
  // src/lib/dm/leader.ts). It aims at nothing: the study is of the group.
  if (context.unreadFoes) {
    const derived = computeSheetDerived(sheet);
    cards.push(
      gated(
        {
          ...BLANK,
          id: "basic:study",
          type: "basic",
          name: t("Study"),
          cost: "action",
          dice: t("Insight {mod}", { mod: signed(derived.skills.insight ?? derived.abilityMods.wis) }),
          roll: t("skill check"),
          rules: t("An action: an Insight check, DC {dc}, to tell who leads the enemy. A success marks the leader for the whole party.", { dc: LEADER_DC }),
          icon: { kind: "action", key: "search" },
          target: "none",
          intent: { card: "basic", action: "study" },
        },
        standing,
        costGate("action", turn, sheet, "studying the enemy", t, t("studying the enemy")),
      ),
    );
  }
  if (context.mount) {
    cards.push(
      gated(
        {
          ...BLANK,
          id: "basic:dismount",
          type: "basic",
          name: t("Dismount"),
          cost: "free",
          range: t("Self", { context: "table.hand.range.self" }),
          rules: t("Off {mount}: half your speed.", { mount: context.mount }),
          icon: { kind: "action", key: "stand-up" },
          target: "none",
          intent: { card: "basic", action: "dismount" },
        },
        standingGate(sheet, turn, "move", t),
      ),
    );
  }
  // Mount: the other half of Dismount, dealt only beside a creature that
  // would carry this character (hand-mount-logic.ts). One creature is named
  // on the card; with several the aim bar asks which.
  const steeds = context.mount ? [] : context.steeds ?? [];
  if (steeds.length) {
    const one = steeds.length === 1 ? steeds[0].name : null;
    cards.push(
      gated(
        {
          ...BLANK,
          id: "basic:mount",
          type: "basic",
          // The verb, getting on; "Mount" alone is the creature (a French
          // table read "Monture" on a card that mounts).
          name: t("Mount", { context: "table.hand.card.mount" }),
          cost: "free",
          range: t("5 ft"),
          rules: one ? t("Onto {mount}: half your speed.", { mount: one }) : t("Onto a creature beside you: half your speed."),
          icon: { kind: "action", key: "stand-up" },
          target: "none",
          intent: { card: "basic", action: "mount", ...(one ? { mount: one } : {}) },
          ...(one ? {} : { choice: { arg: "mount" as const, label: t("Mount"), options: steeds.map((steed) => ({ value: steed.name, label: steed.name })) } }),
        },
        standingGate(sheet, turn, "move", t),
      ),
    );
  }
  return cards;
}

// What playing a packed weapon's card does while the hands are still the
// engine's guess: the words for the card, or null when the normal draw holds.
export function guessDrawNote(sheet: CharacterSheet, weapon: string, t: T = enT): string | null {
  const row = sheet.equipment.find((item) => textKey(item.name) === textKey(weapon));
  const guessed = row && row.equipped !== true ? guessedRehand(sheet.equipment, row) : null;
  if (!row || !guessed) return null;
  return guessed.putAway.length
    ? t("Packed away: playing it puts away {items} and takes it up, free this once, as nobody has said which weapon is out.", { items: guessed.putAway.map((name) => itemWord(name, t)).join(t(" and ")) })
    : t("Packed away: playing it takes it up, free this once, as nobody has said which weapon is out.");
}

// Where a carried weapon is, for its attack card: in hand, or packed away
// so the attack draws it. Nothing on a sheet that has not said what it holds,
// nor for a name no weapon row carries (a lineage's claws, a beast's bite).
export function wieldOf(sheet: CharacterSheet, weapon: string): "in-hand" | "stowed" | undefined {
  if (!wearingIsExplicit(sheet.equipment)) return undefined;
  const row = sheet.equipment.find((item) => textKey(item.name) === textKey(weapon));
  if (!row || gearKindOf(row) !== "weapon") return undefined;
  return row.equipped === true ? "in-hand" : "stowed";
}

// The Attack action draws the weapon it swings with when a hand is free and
// the interaction is too (pc-attack-plan.ts); otherwise a stowed weapon is
// not swung this turn, in the engine's own words.
export function undrawnGate(sheet: CharacterSheet, turn: HandTurn, weapon: string, t: T = enT): Gate {
  if (!wearingIsExplicit(sheet.equipment)) return null;
  const row = sheet.equipment.find((item) => textKey(item.name) === textKey(weapon));
  if (!row || gearKindOf(row) !== "weapon" || row.equipped === true) return null;
  // The engine's guess at what is in hand never shuts a card: the first
  // weapon played while it stands is taken up free (gear-hands.ts).
  if (guessedRehand(sheet.equipment, row)) return null;
  const full = handsFullFor(sheet.equipment, row);
  if (full.length) return { reason: handsFullReason(sheet.name, row.name, full, t), spent: false };
  if (!turn.interactionUsed) return null;
  const result = spendInteraction(budgetOf(turn, sheet), { what: `drawing ${row.name}`, who: sheet.name, withAction: false });
  return interactionGate(result, sheet.name, `drawing ${row.name}`, t);
}

// The cards for the reactions and triggered uses whose trigger is not a hit
// (src/lib/srd/trigger-table.ts holds the table): dealt when one of
// their triggers is open in the encounter's view (PublicEncounter.lastHits and
// lastSaves, the same records the engine's door reads), and never as a card
// on the holder's own turn with nothing to answer. Misty Escape after damage,
// Tokens of the Departed after a death, Skirmisher and Perfected Armor after
// an enemy's turn ends beside them, Hurl Through Hell after a hit.
//
// Pure; hand-react.ts reactionCards deals these with the hit reactions.
import { sizeRank } from "@/lib/bestiary/enemy-numbers";
import { BEFORE_ROLL_COUNTERS } from "@/lib/dm/before-roll-logic";
import type { PublicLastHit, PublicSave } from "@/lib/db/encounter-view";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { costGate, gated, standingGate, type HandCard, type HandCost, type HandTarget, type HandTurn } from "@/lib/battlemap/hand-core";
import { eventOfRecord, openFor, quarryOf, TRIGGERED_COUNTERS, triggerKey, triggerSpecFor, type TriggerEvent, type TriggerSpec } from "@/lib/srd/trigger-table";
import { resourceDef } from "@/lib/srd/class-resources";
import { gateHolds, heldAuthored } from "@/lib/srd/authored-effects";
import { findNamed, textKey } from "@/lib/language/text-logic";
import type { Gate } from "@/lib/battlemap/hand-core";
import { translate } from "@/lib/messages-logic";
import { heldFeatureActions } from "@/lib/srd/workshop-actions";
import { actionTriggerSpec } from "@/lib/srd/feature-actions";
import { actionCard } from "@/lib/battlemap/hand-actions";

// Like hand-react.ts, the card's own words (table.hand.trigger.*) are read
// with the translator of the component that draws the hand, so a language
// switch rewords them with everything else. Pure otherwise: the ids, the
// gates and the intents are untouched. The trigger `what` lines stay the
// trigger table's own English — the engine matches them.
type Translator = (key: string, vars?: Record<string, string | number>) => string;
const enT: Translator = (key, vars) => translate("en", key, vars);

// A hit as the trigger table reads it. The view keeps no advantage, so a
// roll's edge (Restore Balance) is the engine's to see; the card waits for it.
function eventOfHit(hit: PublicLastHit): TriggerEvent {
  return {
    id: hit.id ?? `${hit.characterId}:${hit.attackerId ?? ""}`,
    kind: hit.hit ? "hit" : "miss",
    characterId: hit.characterId,
    creatureId: hit.attackerId,
    creatureName: hit.attacker,
    damaged: hit.hit && hit.damage > 0,
    melee: !hit.ranged,
    answered: hit.answeredBy ?? hit.answered,
  };
}

const costOf = (action: string | undefined): HandCost => (action === "reaction" ? "reaction" : action === "bonus" ? "bonus" : action === "none" ? "free" : "action");

function card(sheet: CharacterSheet, turn: HandTurn, input: { id: string; name: string; cost: HandCost; spec: TriggerSpec; event: TriggerEvent; intent: HandCard["intent"]; rules: string; resource: string; onAlly?: boolean; aimEnemy?: boolean; anyTurn?: boolean }, t: Translator = enT): HandCard {
  const { event, spec } = input;
  // `aimEnemy`: the player picks the creature (Master of Hexes' new quarry).
  const target: HandTarget = input.onAlly ? "ally" : input.aimEnemy || (spec.aimsAt && event.creatureId) ? "enemy" : "none";
  const base: HandCard = {
    id: `reaction:${textKey(input.name).replace(/\s+/g, "-")}:${event.id}`,
    type: "ward",
    name: input.name,
    cost: input.cost,
    range: target === "none" ? t("Self", { context: "table.hand.react.selfRange" }) : "",
    dice: "",
    roll: t("no roll", { context: "table.hand.react.noRoll" }),
    rules: input.rules,
    resource: input.resource,
    condition: "",
    icon: { kind: "feature", key: input.name, family: null },
    target,
    toHit: null,
    damage: null,
    damageType: "",
    heals: false,
    save: null,
    melee: false,
    disabled: null,
    spent: false,
    compose: false,
    intent: input.intent,
    prompt: t("{name}: {what}", { name: event.creatureName, what: t(spec.what) }),
    ...(event.creatureId ? { answers: { characterId: event.characterId || sheet.id, attackerId: event.creatureId, attacker: event.creatureName } } : {}),
  };
  // `anyTurn`: a spend that costs nothing of the turn and answers a record on
  // anyone's turn (Empowered Healing after an ally's healing roll) is asked as
  // a reaction is, and spends none (ar-ws-empowered-healing.ts asks the same).
  const kind = input.cost === "reaction" || input.anyTurn ? "reaction" : input.cost === "bonus" ? "bonus" : input.cost === "free" ? "free" : "action";
  return gated(base, standingGate(sheet, turn, kind, t), costGate(input.cost, turn, sheet, input.name, t));
}

// Every trigger card the moment offers this character, one per open trigger.
export function triggerCards(
  sheet: CharacterSheet,
  turn: HandTurn,
  hits: PublicLastHit[],
  saves: PublicSave[],
  near: (id: string, feet: number) => boolean,
  // Who on the board the character cannot see (hand-react.ts reactionCards):
  // a reaction whose text needs its creature seen (authored `sees: "attacker"`,
  // Halo of Spores) is not dealt for them, as authored-reactions.ts refuses it.
  unseen?: { has(id: string): boolean },
  t: Translator = enT,
): HandCard[] {
  const events = [...hits.map(eventOfHit), ...saves.map(eventOfRecord)];
  if (!events.length) return [];
  const context = (label: string) => ({ holderId: sheet.id, near, quarry: (mark: string) => quarryOf(sheet, mark), label });
  const cards: HandCard[] = [];
  for (const id of TRIGGERED_COUNTERS) {
    // Cosmic Omen and Restore Balance are used before the roll, at the hold
    // and the watch stop (before-roll-logic.ts, issue #908): a card dealt
    // once the roll is on record answers it later than either allows.
    if (BEFORE_ROLL_COUNTERS.includes(id)) continue;
    const state = sheet.resources[id];
    const def = resourceDef(id);
    const spec = triggerSpecFor(def?.displayName ?? id, { counterId: id });
    if (!state || !def || !spec || state.max <= state.used) continue;
    const cost = costOf(def.action);
    // A use that lands on another creature (Cosmic Omen's die) answers a roll
    // that creature made; the engine refuses the holder's own.
    const onAlly = def.effect.kind === "inspire" || (def.effect.kind === "buff" && def.effect.target === "ally");
    for (const event of openFor(spec, events, context(triggerKey(id, sheet.id))).slice(-2)) {
      if (onAlly && (!event.characterId || event.characterId === sheet.id)) continue;
      cards.push(card(sheet, turn, {
        id,
        name: def.displayName,
        cost,
        spec,
        event,
        intent: cost === "reaction" ? { card: "reaction", feature: def.displayName } : { card: "feature", resourceId: id },
        rules: def.guidance.split(". ")[0].replace(/\.?$/, "."),
        resource: def.atWill ? "" : t("Uses {left}/{max}", { left: state.max - state.used, max: state.max }),
        onAlly,
      }, t));
    }
  }
  // A workshop feature's reaction action (src/lib/srd/feature-actions.ts):
  // its own card, with its numbers and cost, aimed at the creature the
  // trigger puts before it.
  for (const held of heldFeatureActions(sheet)) {
    const spec = actionTriggerSpec(held.action);
    if (!spec) continue;
    for (const event of openFor(spec, events, context(triggerKey(textKey(held.action.name), sheet.id))).slice(-1)) {
      // The engine lays a reaction's area, and picks its further creatures,
      // from the trigger (feature-action-reach.ts): nothing to pick here.
      const { area: _area, shares: _shares, ...dealt } = actionCard(sheet, turn, held, {}, t);
      void _area;
      void _shares;
      const laid = held.action.target.kind === "area";
      const base = laid ? { ...dealt, target: "none" as const, targetWords: held.action.range.kind === "self" ? t("Around you, from where you stand") : t("Laid on {creature}", { creature: event.creatureName }) } : dealt;
      const aimed = (base.target === "enemy" || laid) && Boolean(event.creatureId);
      cards.push({
        ...base,
        id: `reaction:${textKey(held.action.name).replace(/\s+/g, "-")}:${event.id}`,
        prompt: t("{name}: {what}", { name: event.creatureName, what: t(spec.what) }),
        ...(aimed ? { answers: { characterId: event.characterId || sheet.id, attackerId: event.creatureId!, attacker: event.creatureName } } : {}),
      });
    }
  }
  for (const held of heldAuthored(sheet)) {
    // A spend that opens with its trigger (Master of Hexes): dealt while the
    // record it answers is open, never on the holder's own turn without one.
    for (const spend of held.entry.spends ?? []) {
      const spec = triggerSpecFor(spend.name);
      if (!spec || !gateHolds(spend.gate, sheet, held)) continue;
      for (const event of openFor(spec, events, context(triggerKey(textKey(spend.name), sheet.id))).slice(-1)) {
        cards.push(card(sheet, turn, { id: spend.name, name: spend.name, cost: costOf(spend.action), spec, event, intent: { card: "feature", resourceId: spend.name }, rules: t("{name} answers {what}.", { name: spend.name, what: t(spec.what) }), resource: "", aimEnemy: spend.does.kind === "buff" && Boolean(spend.does.quarry), anyTurn: spend.does.kind === "reroll_heal" }, t));
      }
    }
    for (const reaction of held.entry.reactions ?? []) {
      if ((reaction.usedBy ?? "holder") !== "holder" || !gateHolds(reaction.gate, sheet, held)) continue;
      // A bond's reaction for the pet's own damage (Reflexive Resistance for the
      // drake): its card names the pet, which the engine answers.
      const does = reaction.does;
      if (does.kind === "resist_instance" && does.bond) {
        const pool = reaction.pool;
        const left = !pool || !("id" in pool) || (sheet.resources[pool.id]?.max ?? 0) - (sheet.resources[pool.id]?.used ?? 0) >= (pool.amount ?? 1);
        const petSpec: TriggerSpec = { on: [{ kind: "pet_damage" }], what: t("damage your {bond} has just taken", { bond: does.bond }) };
        for (const event of left ? openFor(petSpec, events, context(triggerKey(textKey(reaction.name), sheet.id))).slice(-1) : []) {
          cards.push(card(sheet, event.landed ? { ...turn, reactionUsed: false } : turn, { id: reaction.name, name: reaction.name, cost: "reaction", spec: petSpec, event: { ...event, creatureId: null, creatureName: event.petName ?? does.bond }, intent: { card: "reaction", feature: reaction.name, variant: event.petName ?? does.bond }, rules: t("Resistance to the damage your {bond} just took: half of it comes back.", { bond: does.bond }), resource: "" }, t));
        }
      }
      const spec = triggerSpecFor(reaction.name, { gateCondition: reaction.gate?.condition });
      const pool = reaction.pool;
      if (!spec || (pool && "id" in pool && (sheet.resources[pool.id]?.max ?? 0) - (sheet.resources[pool.id]?.used ?? 0) < (pool.amount ?? 1))) continue;
      for (const event of openFor(spec, events, context(triggerKey(textKey(reaction.name), sheet.id))).slice(-2)) {
        if (reaction.sees === "attacker" && event.creatureId && unseen?.has(event.creatureId)) continue;
        // "A Huge or smaller creature": none for one too big, as the engine
        // refuses it (mt-fb-spend.ts sizeRefusal).
        if (does.kind === "save_condition" && typeof does.maxSize === "string" && event.size && sizeRank(event.size) > sizeRank(does.maxSize)) continue;
        // Slayer's Counter is made before the save: the Hand's player was asked
        // at the stop the server makes for it (src/lib/dm/foresight.ts), and a
        // card after the save has landed would only be refused.
        if (does.kind === "attack" && does.turnsSave) continue;
        // An attack made with the reaction reaches only so far (Slayer's
        // Counter's weapon attack), as authored-reactions.ts refuses it beyond.
        if (does.kind === "attack" && does.rangeFt && event.creatureId && !near(event.creatureId, does.rangeFt)) continue;
        cards.push(card(sheet, turn, { id: reaction.name, name: reaction.name, cost: "reaction", spec, event, intent: { card: "reaction", feature: reaction.name }, rules: t("{name} answers {what}.", { name: reaction.name, what: t(spec.what) }), resource: "" }, t));
      }
    }
  }
  return cards;
}

// Whether an authored reaction is dealt here rather than by the hit cards.
export function dealtByTrigger(name: string, gateCondition?: string): boolean {
  return triggerSpecFor(name, { gateCondition }) !== null;
}

// The moments a card comes up for (hand-react.ts). Counterspell names the spell it
// answers, which no card can yet, so it is asked for in words as it always was.
// The spell names stay English — findNamed matches the sheet's own records —
// and each moment's words are keyed for the refusal the reader sees.
const COMES_UP_WHEN = [
  { spell: "Shield", whenKey: "an attack hits you" },
  { spell: "Hellish Rebuke", whenKey: "a creature damages you" },
  { spell: "Feather Fall", whenKey: "you fall" },
];

// A reaction spell's card in the fan, from a ring or the caster's own slots
// (hand-spells.ts spellCard): shut, since the reaction strip deals it when its
// moment comes (hand-react.ts), and open there it was refused in every state.
// `runsAs`: the published spell a workshop copy runs as, whose moment the
// copy's card comes up for too (hand-react.ts heldAs).
export function waitsForTrigger(spell: string, fromRing = true, t: Translator = enT, runsAs?: string): Gate {
  const moment = findNamed(COMES_UP_WHEN, runsAs ?? spell, (row) => [row.spell]);
  return {
    reason: moment
      ? t("{spell} is cast as a reaction: its card comes up when {when}.", { spell, when: t(moment.whenKey) })
      : t("{spell} is cast as a reaction: say so in your own words when its trigger comes{ring}.", { spell, ring: fromRing ? t(", and it is cast from the ring") : "" }),
    spent: false,
  };
}

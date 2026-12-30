// The card a creature warded by Bastion of Law is dealt while damage on
// record against it is open: its ward's dice, spent off that blow for no
// reaction (src/lib/dm/ar-ws-bastion.ts spendWardDice, which the card names
// with the variant the engine reads). The number of dice is the composer's;
// sent with none, the engine spends one.
//
// Pure; hand-react.ts reactionCards deals it with the hit reactions.
import type { PublicLastHit } from "@/lib/db/encounter-view";
import { gated, standingGate, type HandCard, type HandTurn } from "@/lib/battlemap/hand-core";
import { BASTION_OF_LAW, WARD_DIE, WARD_REDUCE, wardOn } from "@/lib/dm/ar-ws-bastion-logic";
import { textKey } from "@/lib/language/text-logic";
import { translate } from "@/lib/messages-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { triggerKey } from "@/lib/srd/trigger-table";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export function wardCards(sheet: CharacterSheet, turn: HandTurn, hits: PublicLastHit[], t: T = enT): HandCard[] {
  const ward = wardOn(sheet);
  const key = triggerKey(textKey(BASTION_OF_LAW), sheet.id);
  // The heaviest blow still unanswered by the ward, as the engine picks it.
  const [hit] = hits
    .filter((entry) => entry.characterId === sheet.id && entry.hit && entry.damage > 0 && !(entry.answeredBy ?? entry.answered).includes(key))
    .sort((a, b) => b.damage - a.damage);
  if (!ward || !hit || sheet.deathSaves?.dead) return [];
  const card: HandCard = {
    id: `reaction:bastion-of-law:${hit.id ?? hit.characterId}`,
    type: "ward",
    name: BASTION_OF_LAW,
    cost: "free",
    range: t("Self", { context: "table.hand.range.self" }),
    dice: t("-1{die} a die", { die: WARD_DIE }),
    roll: t("no roll", { context: "table.hand.roll.none" }),
    rules: t("Spend dice of your ward ({dice} left) to take their total off the damage. It costs no reaction.", { dice: `${ward.dice}${WARD_DIE}` }),
    resource: t("Ward {dice}", { dice: `${ward.dice}${WARD_DIE}` }),
    condition: "",
    icon: { kind: "feature", key: BASTION_OF_LAW, family: null },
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
    unit: "dice",
    intent: { card: "feature", resourceId: BASTION_OF_LAW, variant: WARD_REDUCE },
    prompt: t("{attacker}: {damage} damage from {attack}", { attacker: hit.attacker, damage: hit.damage, attack: hit.attack }),
  };
  // Open on anyone's turn and to a creature the blow dropped: only the dead spend none.
  return [sheet.currentHp > 0 ? gated(card, standingGate(sheet, turn, "reaction", t)) : card];
}

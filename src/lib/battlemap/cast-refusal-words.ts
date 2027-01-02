// The cast guard's refusals in the reader's language (issue #1499). The
// engine composes them in English (src/lib/dm/cast-rules.ts and the casting
// half of action-budget.ts): the model reads them as the protocol's words, the
// Hand shuts a spell card with them, and the actions route answers a refused
// card with them. So they stay English where they are made and are read here,
// where a player sees them: the engineRefusalKey pattern
// (src/app/api/campaigns/[campaignId]/actions/route.ts). A sentence this file
// does not know, or one worded for the model (the ritual and unknown-spell
// refusals, a slot "Ask the player which"), keeps the engine's English.
//
// The other sentences the engine shuts a card with are read here too: what an
// action's price finds missing, a ring nobody wears, a creature no bestiary
// holds, a square too bright, a spell that must come first.
//
// Each pattern below is the engine's sentence with its names as captures;
// the spell, the armor and the condition named in it read through the name
// tables too. Pure and database-free.
import { contentName } from "@/lib/content/names";
import { conditionWord } from "@/lib/battlemap/hand-display";
import type { Locale } from "@/lib/messages-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;

type Words = { item: (name: string) => string; spell: (name: string) => string; armor: (worn: string) => string; condition: (word: string) => string; t: T };

type Refusal = { re: RegExp; line: (m: RegExpExecArray, w: Words) => string };

// A material's sentence carries two optional clauses: the same hand making
// the gestures, and War Caster. Each mix is its own whole sentence to translate.
const MATERIAL: Record<string, string> = {
  "": "{spell} needs a free hand for its material component, and both of {name}'s hands are full. They must put a weapon away or lower the shield first (unequip it on the sheet).",
  g: "{spell} needs a free hand for its material component (the same hand makes the gestures), and both of {name}'s hands are full. They must put a weapon away or lower the shield first (unequip it on the sheet).",
  w: "{spell} needs a free hand for its material component, and both of {name}'s hands are full; War Caster frees the gestures, not the material. They must put a weapon away or lower the shield first (unequip it on the sheet).",
  gw: "{spell} needs a free hand for its material component (the same hand makes the gestures), and both of {name}'s hands are full; War Caster frees the gestures, not the material. They must put a weapon away or lower the shield first (unequip it on the sheet).",
};

const REFUSALS: Refusal[] = [
  {
    // cast-rules.ts casterStateProblem
    re: /^(.+) is raging and cannot cast spells or concentrate on them\. They can cast once the rage ends\.$/,
    line: (m, w) => w.t("{name} is raging and cannot cast spells or concentrate on them. They can cast once the rage ends.", { name: m[1] }),
  },
  {
    re: /^(.+) is wearing armor they are not trained in \((.+)\) and cannot cast spells in it\. They cast again once it is off\.$/,
    line: (m, w) => w.t("{name} is wearing armor they are not trained in ({armor}) and cannot cast spells in it. They cast again once it is off.", { name: m[1], armor: w.armor(m[2]) }),
  },
  {
    // cast-rules.ts componentProblem
    re: /^(.+) has a verbal component and (.+) is ([^:]+): they cannot speak the words\. A spell with no verbal component could still be cast\.$/,
    line: (m, w) => w.t("{spell} has a verbal component and {name} is {condition}: they cannot speak the words. A spell with no verbal component could still be cast.", { spell: w.spell(m[1]), name: m[2], condition: w.condition(m[3]) }),
  },
  {
    re: /^(.+) needs a free hand for its gestures, and both of (.+)'s hands are full\. They must put a weapon away or lower the shield first \(unequip it on the sheet\)\.$/,
    line: (m, w) => w.t("{spell} needs a free hand for its gestures, and both of {name}'s hands are full. They must put a weapon away or lower the shield first (unequip it on the sheet).", { spell: w.spell(m[1]), name: m[2] }),
  },
  {
    re: /^(.+) needs a free hand for its material component( \(the same hand makes the gestures\))?, and both of (.+)'s hands are full(; War Caster frees the gestures, not the material)?\. They must put a weapon away or lower the shield first \(unequip it on the sheet\)\.$/,
    line: (m, w) => w.t(MATERIAL[`${m[2] ? "g" : ""}${m[4] ? "w" : ""}`], { spell: w.spell(m[1]), name: m[3] }),
  },
  {
    // cast-rules.ts silenceRefusal
    re: /^(.+) stands inside (?:(.+)'s )?Silence, where no sound is made: (.+) has a verbal component and cannot be cast there\. Step out of the silence first, or cast a spell with no verbal component\. Nothing was spent\.$/,
    line: (m, w) =>
      m[2]
        ? w.t("{name} stands inside {caster}'s Silence, where no sound is made: {spell} has a verbal component and cannot be cast there. Step out of the silence first, or cast a spell with no verbal component. Nothing was spent.", { name: m[1], caster: m[2], spell: w.spell(m[3]) })
        : w.t("{name} stands inside Silence, where no sound is made: {spell} has a verbal component and cannot be cast there. Step out of the silence first, or cast a spell with no verbal component. Nothing was spent.", { name: m[1], spell: w.spell(m[3]) }),
  },
  {
    // cast-rules.ts spentSlotRefusal, when no usable slot is left at all
    re: /^(.+) has no spell slot of level (\d) or higher left for (.+); spent slots come back on a long rest \(a Pact Magic slot on a short one\)\.$/,
    line: (m, w) => w.t("{name} has no spell slot of level {level} or higher left for {spell}; spent slots come back on a long rest (a Pact Magic slot on a short one).", { name: m[1], level: m[2], spell: w.spell(m[3]) }),
  },
  {
    // cast-rules.ts turnCharge, a reaction spell
    re: /^(.+) has already used their reaction; it comes back at the start of their next turn\. (.+) is not cast\.$/,
    line: (m, w) => w.t("{name} has already used their reaction; it comes back at the start of their next turn. {spell} is not cast.", { name: m[1], spell: w.spell(m[2]) }),
  },
  {
    // cast-rules.ts bonusSpellProblem and reactionSpellOnOwnTurn
    re: /^(.+) has already cast a levelled spell this turn, so (.+) cannot be cast with the bonus action: beside a bonus action spell the only other spell of the turn is a cantrip\.$/,
    line: (m, w) => w.t("{name} has already cast a levelled spell this turn, so {spell} cannot be cast with the bonus action: beside a bonus action spell the only other spell of the turn is a cantrip.", { name: m[1], spell: w.spell(m[2]) }),
  },
  {
    re: /^(.+) has cast a spell with their bonus action this turn, so the only other spell they can cast is a cantrip with a casting time of one action\. (.+) waits for another turn\.$/,
    line: (m, w) => w.t("{name} has cast a spell with their bonus action this turn, so the only other spell they can cast is a cantrip with a casting time of one action. {spell} waits for another turn.", { name: m[1], spell: w.spell(m[2]) }),
  },
  {
    re: /^(.+) has cast a spell with their bonus action this turn, so the only other spell they can cast on it is a cantrip with a casting time of one action; (.+) on their own turn is not one\.$/,
    line: (m, w) => w.t("{name} has cast a spell with their bonus action this turn, so the only other spell they can cast on it is a cantrip with a casting time of one action; {spell} on their own turn is not one.", { name: m[1], spell: w.spell(m[2]) }),
  },
  {
    // action-budget.ts, the turn's room for the casting
    re: /^(.+) has already used their bonus action this turn; casting (.+) needs one\.$/,
    line: (m, w) => w.t("{name} has already used their bonus action this turn; casting {spell} needs one.", { name: m[1], spell: w.spell(m[2]) }),
  },
  {
    re: /^(.+) has already used their action this turn; casting (.+) needs one\. Extra Attack gives more weapon attacks, not a second casting\.$/,
    line: (m, w) => w.t("{name} has already used their action this turn; casting {spell} needs one. Extra Attack gives more weapon attacks, not a second casting.", { name: m[1], spell: w.spell(m[2]) }),
  },
  {
    // action-cost.ts actionPrice
    re: /^(.+) spends a charge of (.+), which holds none\.$/,
    line: (m, w) => w.t("{action} spends a charge of {item}, which holds none.", { action: m[1], item: w.item(m[2]) }),
  },
  {
    re: /^(.+) spends a use of (.+), which has no uses on (.+)'s sheet\.$/,
    line: (m, w) => w.t("{action} spends a use of {feature}, which has no uses on {name}'s sheet.", { action: m[1], feature: m[2], name: m[3] }),
  },
  {
    re: /^(.+) spends (.+), and (.+) has none\.$/,
    line: (m, w) => w.t("{action} spends {pool}, and {name} has none.", { action: m[1], pool: m[2], name: m[3] }),
  },
  {
    // action-cost.ts actionPriceShort; the card drops its last sentence.
    re: /^(.+) has (\d+)\/(\d+) (.+) left, and (.+) spends (\d+)\.(?: Nothing was spent\.)?$/,
    line: (m, w) => w.t("{name} has {left}/{max} {pool} left, and {action} spends {need}.", { name: m[1], left: m[2], max: m[3], pool: m[4], action: m[5], need: m[6] }),
  },
  {
    re: /^(.+) has no charges left for (.+?)\.(?: Nothing was spent\.)?$/,
    line: (m, w) => w.t("{item} has no charges left for {action}.", { item: w.item(m[1]), action: m[2] }),
  },
  {
    // content/index.ts, an action that summons a creature of a workshop
    re: /^(.+) summons (.+), and no bestiary of this table's GMs holds a creature of that name \(it may have been renamed, deleted, or never brought with the action\)\. Nothing was spent: the GM builds \2 in the workshop's Bestiary, or picks another creature in the action\.$/,
    line: (m, w) => w.t("{action} summons {creature}, and no bestiary of this table's GMs holds a creature of that name (it may have been renamed, deleted, or never brought with the action). Nothing was spent: the GM builds {creature} in the workshop's Bestiary, or picks another creature in the action.", { action: m[1], creature: m[2] }),
  },
  {
    // srd/spell-storing.ts ringBarrier
    re: /^(.+) works only for someone attuned to it, and (.+) is not; attuning takes a short rest with the item\. Nothing was spent\.$/,
    line: (m, w) => w.t("{item} works only for someone attuned to it, and {name} is not; attuning takes a short rest with the item. Nothing was spent.", { item: w.item(m[1]), name: m[2] }),
  },
  {
    re: /^(.+) casts its spells only while it is worn, and (.+) is not wearing it\. Nothing was spent\.$/,
    line: (m, w) => w.t("{item} casts its spells only while it is worn, and {name} is not wearing it. Nothing was spent.", { item: w.item(m[1]), name: m[2] }),
  },
  {
    // ar-ws-tempest-logic.ts castFirstReason
    re: /^(.+) follows a spell of 1st level or higher, and (.+) has cast none this turn: cast the spell first\.$/,
    line: (m, w) => w.t("{feature} follows a spell of 1st level or higher, and {name} has cast none this turn: cast the spell first.", { feature: m[1], name: m[2] }),
  },
  {
    // one-with-shadows.ts brightSquare, joined by hand.ts darkBound
    re: /^(.+) stands in bright light at \((\d+),(\d+)\); (.+) works only in dim light or darkness\.$/,
    line: (m, w) => w.t("{name} stands in bright light at ({x},{y}); {feature} works only in dim light or darkness.", { name: m[1], x: m[2], y: m[3], feature: m[4] }),
  },
];

// A cast guard refusal as the reader reads it; any other text unchanged.
export function castRefusalLine(error: string, t: T, locale: Locale): string {
  if (!error || locale === "en") return error;
  const words: Words = {
    t,
    spell: (name) => contentName("spells", name, locale),
    item: (name) => contentName("items", name, locale),
    // cast-rules.ts joins the armor and the shield with " and ", and names
    // "their armor" when neither is known. The two read joined by the
    // reader's own "and".
    armor: (worn) => {
      if (worn === "their armor") return t("their armor");
      const [first, second] = worn.split(" and ").map((item) => contentName("items", item, locale));
      return second ? t("{first} and {second}", { first, second }) : first;
    },
    condition: (word) => conditionWord(word, t, locale),
  };
  for (const refusal of REFUSALS) {
    const m = refusal.re.exec(error);
    if (m) return refusal.line(m, words);
  }
  return error;
}

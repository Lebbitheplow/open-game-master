// Haste's extra action pays for Dash, Disengage and Hide once the action is
// spent. The Hand asked that rule by the card's translated name, which the
// rule does not know, so a hasted hero saw the three cards shut at a table in
// any language but English. The Hand asks by the English name now, and the
// reason a shut card gives still names it as the reader does.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");

const LOCALES = ["en", "fr", "es", "de", "zh", "tr", "ru"];
for (const code of LOCALES.slice(1)) await import(`../src/lib/i18n/${code}-catalog.ts`);
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });

const hero = { id: "s1", name: "Mira", equipment: [], conditions: [], feats: [], attacks: [], saves: [], skills: [], spells: [], acOverride: true, ac: 12, initiative: 0, speed: 30, race: "", subclass: "", classes: [{ id: "fighter", class: "fighter", name: "fighter", level: 5, subclass: "" }], features: [], maxHp: 40, currentHp: 40, proficiencies: { saves: [], skills: [], weapons: [], armor: [], tools: [] }, class: "fighter", level: 5, abilities: { str: 16, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, resources: {}, spellcasting: null };
const spent = { ...FRESH_TURN, myTurn: true, actionUsed: true };
const reason = (turn, id, locale) => deriveHand(hero, turn, {}, tFor(locale), locale).find((card) => card.id === `basic:${id}`).disabled;

for (const locale of LOCALES) {
  // SRD 5.1, Haste: the extra action takes the Attack (one weapon attack only),
  // Dash, Disengage, Hide, or Use an Object action.
  for (const id of ["dash", "disengage", "hide"]) {
    assert.equal(reason({ ...spent, extraActions: 1 }, id, locale), null, `${locale}: Haste pays for ${id}`);
    assert.ok(reason(spent, id, locale), `${locale}: ${id} is shut with no Haste`);
  }
  const dodge = reason({ ...spent, extraActions: 1 }, "dodge", locale);
  assert.ok(dodge?.includes(translate(locale, "Dodge")), `${locale}: Haste does not pay for a Dodge, named as the reader does: ${dodge}`);
}

console.log("hand-haste-languages: passed");

import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
await import("../src/lib/i18n/ru-catalog.ts");
const { reactionStopDisplay } = await import("../src/lib/i18n/reaction-stop-display-logic.ts");
const { offTurnReactionCards } = await import("../src/lib/battlemap/hand-react.ts");
const { turnFromEncounter } = await import("../src/lib/battlemap/hand-table.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
try {
  const hero = world.addHero({
    user: world.owner, name: "Искра Without Translation", class: "wizard", level: 10, maxHp: 80, ac: 12, acOverride: true,
    classes: [{ id: "wizard", level: 5, subclass: "" }, { id: "rogue", level: 5, subclass: "" }], proficiencies: TRAINED,
    abilities: { str: 10, dex: 14, con: 14, int: 16, wis: 10, cha: 10 },
    features: [{ name: "Uncanny Dodge", source: "class", level: 5, classId: "rogue" }],
    spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 }, 3: { max: 2, used: 0 } }, known: ["Shield", "Counterspell"], prepared: ["Shield", "Counterspell"], cantrips: [] },
  });
  const kit = await combatKit(world);
  await kit.fight(1, { heroFaces: { [hero.id]: 3 } });
  const [enemy] = world.enemies();
  kit.place(hero.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  kit.freshRound();
  world.dice(16, 4);
  const hit = await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: hero.id });
  world.clearDice();
  assert.equal(hit.ok, true, hit.error);
  const sheet = world.sheet(hero.id), sheets = world.sheets();
  const encounter = activePublicEncounter(world.campaignId);
  const cards = offTurnReactionCards([{ sheet, turn: turnFromEncounter(encounter, sheet, { myTurn: false }) }], encounter.lastHits, sheets, encounter.lastSaves ?? []);
  const shield = cards.find(card => card.name === "Shield");
  const dodge = cards.find(card => card.name === "Uncanny Dodge");
  assert.ok(shield && dodge, "Real engine facts offer both the spell and the multiclass feature");
  const stop = { reason: `${shield.prompt}.`, watch: { power: "reaction", choices: [{ name: "Shield" }, { name: "Uncanny Dodge" }] } };
  const before = JSON.stringify({ sheet, sheets, encounter, stop });
  const ru = reactionStopDisplay(stop, sheet, sheets, encounter, "ru");
  assert.deepEqual(ru.choiceNames, ["Щит", "Невероятное уклонение"]);
  assert.match(ru.reason, /Искра Without Translation/);
  assert.match(ru.reason, /Попадание|попала/);
  assert.doesNotMatch(ru.reason, /\bClub\b|\bhit\b|\bbludgeoning\b/);
  assert.deepEqual(ru.reason.match(/\d+/g), stop.reason.match(/\d+/g));
  const spellEncounter = { ...encounter, lastHits: encounter.lastHits.map(value => ({ ...value, attack: "Fire Bolt", spell: true })) };
  const spellCards = offTurnReactionCards([{ sheet, turn: turnFromEncounter(spellEncounter, sheet, { myTurn: false }) }], spellEncounter.lastHits, sheets, spellEncounter.lastSaves ?? []);
  const spellHit = { ...stop, reason: `${spellCards.find(card => card.name === "Shield").prompt}.` };
  assert.match(reactionStopDisplay(spellHit, sheet, sheets, spellEncounter, "ru").reason, /Огненный снаряд/);
  const attacker = encounter.lastHits[0].attacker;
  const duplicate = { ...stop, watch: { ...stop.watch, choices: [{ name: `Uncanny Dodge (${attacker})` }] } };
  assert.deepEqual(reactionStopDisplay(duplicate, sheet, sheets, encounter, "ru").choiceNames, [`Невероятное уклонение (${attacker})`]);
  const casting = { reason: `${encounter.enemies[0].name} is casting Fireball.`, watch: { power: "reaction", choices: [{ name: "Counterspell" }] } };
  const counter = reactionStopDisplay(casting, sheet, sheets, encounter, "ru");
  assert.deepEqual(counter.choiceNames, ["Контрзаклинание"]);
  assert.equal(counter.reason, `${encounter.enemies[0].name} накладывает заклинание «Огненный шар».`);
  for (const locale of ["en", "fr", "es", "de"]) for (const value of [stop, casting]) {
    assert.deepEqual(reactionStopDisplay(value, sheet, sheets, encounter, locale), { reason: value.reason, choiceNames: value.watch.choices.map(choice => choice.name) });
  }
  for (const value of [
    { ...stop, watch: { ...stop.watch, power: "portent" } },
    { reason: "My authored English sentence.", watch: { power: "reaction", choices: [{ name: "My own Ward" }] } },
    { reason: "Unknown NPC is casting Fireball.", watch: { power: "reaction", choices: [{ name: "Counterspell" }] } },
  ]) assert.equal(reactionStopDisplay(value, sheet, sheets, encounter, "ru").reason, value.reason);
  assert.equal(reactionStopDisplay(stop, sheet, sheets, null, "ru").reason, stop.reason, "A missing encounter does not authorize reconstruction");
  assert.equal(reactionStopDisplay(stop, undefined, sheets, encounter, "ru").reason, stop.reason);
  const edited = { reason: `${stop.reason} My own addition.`, watch: { power: "reaction", choices: [{ name: "My own Ward" }] } };
  assert.deepEqual(reactionStopDisplay(edited, sheet, sheets, encounter, "ru"), { reason: edited.reason, choiceNames: ["My own Ward"] });
  assert.equal(JSON.stringify({ sheet, sheets, encounter, stop }), before, "No reaction, resource, effect, hit or pending choice is spent or rewritten");
  if (process.env.OGM_REACTION_FIXTURE_OUTPUT) {
    fs.writeFileSync(process.env.OGM_REACTION_FIXTURE_OUTPUT, JSON.stringify({ source: "Synthetic combatKit fixture, no real game data", sheet, sheets, encounter, stop, casting, spellEncounter, spellHit }, null, 2) + "\n");
  }
  console.log("Reaction stop RU: engine-produced spell/feature choices, complete hit and casting frames, duplicate attacker suffixes, ru/en/fr/es/de, author/stale negatives and mechanical-state preservation passed.");
} finally {
  world.close();
}

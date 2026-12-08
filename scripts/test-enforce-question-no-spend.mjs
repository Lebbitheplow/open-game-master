// A question spends nothing (audit of 2026-12-06, finding B5).
//
// On gpt-oss-20b, "What does this potion do?" and "Does Second Wind come back
// on a short rest?" ended with the potion drunk or the feature spent in 3 of
// 6 turns: the model answered the question by using the thing. Out of a
// fight nothing held the AI's use_item or use_resource to the player's words
// (a deed's check was held, issue 1189; a companion's cast, issue 1214).
//
//   - the AI's use_item / use_resource for a player's character is refused,
//     with nothing used, while the players' lines since the GM spoke only ask;
//   - a line that asks leave to do it ("Can I drink it?"), a line that does it
//     ("I drink the potion."), a character whose player wrote nothing, a
//     companion the AI plays and a person at the console all use it as before.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-question-no-spend");
const { onlyAskedAbout } = await import("../src/lib/dm/player-word-logic.ts");

async function table(language = "english") {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: language } });
  const ai = await aiEngine(world);
  const brom = world.addHero({ name: "Brom", class: "fighter", level: 3, maxHp: 30, equipment: [{ name: "Potion of Healing", qty: 1 }] });
  const kara = world.addHero({ name: "Kara", class: "rogue", level: 3, maxHp: 24, equipment: [{ name: "Potion of Healing", qty: 1 }] });
  world.patch(brom.id, { currentHp: 13 });
  const potions = (who) => world.sheet(who.id).equipment.find((item) => item.name === "Potion of Healing")?.qty ?? 0;
  const asks = async (who, line, name, args) => {
    world.say("dm", "The road forks at a split oak.");
    if (line) {
      world.say("player", line, who);
    }
    ai.fresh();
    world.dice(3, 3);
    const out = await ai.invoke(name, args);
    world.clearDice();
    return out;
  };
  const refusal = (out) => (out.ok === false ? String(out.error) : typeof out.result?.error === "string" ? out.result.error : null);
  return { world, ai, brom, kara, potions, asks, refusal };
}

await test("What only asks about a thing: a question, never one that asks leave to do it.", () => {
  const lines = (...texts) => texts.map((content) => ({ content, card: null }));
  for (const line of ["What does this potion do?", "Does Second Wind come back on a short rest?", "How much would it heal?"]) {
    assert.equal(onlyAskedAbout(lines(line), true), true, line);
  }
  for (const line of ["Can I drink the potion?", "I drink the potion.", "What does it do? I drink it anyway.", "Could we use the scroll now?"]) {
    assert.equal(onlyAskedAbout(lines(line), true), false, line);
  }
  for (const line of ["Was bewirkt dieser Trank?", "Qu'est-ce que fait cette potion ?", "¿Qué hace esta poción?"]) {
    assert.equal(onlyAskedAbout(lines(line), false), true, line);
  }
  for (const line of ["Darf ich den Trank trinken?", "Je peux la boire ?", "¿Puedo beberla?"]) {
    assert.equal(onlyAskedAbout(lines(line), false), false, line);
  }
});

await test("A potion the player only asked about is not drunk, and Second Wind they only asked about is not spent.", async () => {
  const { world, brom, potions, asks, refusal } = await table();
  const drunk = await asks(brom, "What does this potion do?", "use_item", { characterId: brom.id, item: "Potion of Healing" });
  assert.match(refusal(drunk) ?? "", /only asked a question/, JSON.stringify(drunk));
  assert.equal(potions(brom), 1, "the potion was drunk for a question");
  assert.equal(world.sheet(brom.id).currentHp, 13);
  const wind = await asks(brom, "Does Second Wind come back on a short rest?", "use_resource", { characterId: brom.id, resource: "Second Wind" });
  assert.match(refusal(wind) ?? "", /only asked a question/, JSON.stringify(wind));
  assert.equal(world.sheet(brom.id).currentHp, 13, "Second Wind was spent for a question");
  world.close();
});

await test("The same at a German table.", async () => {
  const { brom, potions, asks, refusal } = await table("german");
  const drunk = await asks(brom, "Was bewirkt dieser Trank?", "use_item", { characterId: brom.id, item: "Potion of Healing" });
  assert.match(refusal(drunk) ?? "", /only asked a question/, JSON.stringify(drunk));
  assert.equal(potions(brom), 1);
});

await test("Leave asked, a deed declared, another player's silence and the console all use it as before.", async () => {
  const { world, brom, kara, potions, asks, refusal } = await table();
  const leave = await asks(brom, "Can I drink the potion?", "use_item", { characterId: brom.id, item: "Potion of Healing" });
  assert.equal(refusal(leave), null, JSON.stringify(leave));
  assert.equal(potions(brom), 0, "a potion the player asked leave to drink stayed in the pack");
  // Kara's player wrote nothing: the question was Brom's, about his own things.
  world.patch(kara.id, { currentHp: 10 });
  const other = await asks(brom, "What does Second Wind do?", "use_item", { characterId: kara.id, item: "Potion of Healing" });
  assert.equal(refusal(other), null, JSON.stringify(other));
  assert.equal(potions(kara), 0);
  const declared = await asks(brom, "I catch my breath: Second Wind.", "use_resource", { characterId: brom.id, resource: "Second Wind" });
  assert.equal(refusal(declared), null, JSON.stringify(declared));
  world.close();

  const console_ = await table();
  console_.world.say("dm", "The road forks at a split oak.");
  console_.world.say("player", "What does this potion do?", console_.brom);
  const byHand = await console_.world.invoke("use_item", { characterId: console_.brom.id, item: "Potion of Healing" });
  assert.equal(byHand.ok, true, JSON.stringify(byHand));
  assert.equal(console_.potions(console_.brom), 0, "a person at the console keeps a free hand");
  console_.world.close();
});

await finish();

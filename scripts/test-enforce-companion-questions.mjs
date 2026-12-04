import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { describeSheet } = await import("../src/lib/dm/prompt.ts");
const { dmSystemText } = await import("../src/lib/dm/prompt-rules.ts");
const { getClock } = await import("../src/lib/db/clock.ts");

const { test, finish } = suite("test-enforce-companion-questions");
const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "german" } });
const model = await fakeModel();
model.pointAt(world);
const hero = world.addHero({ name: "Avery", level: 1 });
const joined = await world.invoke("add_companion", {
  name: "Rowan", class: "wizard", race: "human", gender: "Unknown", level: 1,
  personality: "Careful, explains the costs of a spell.", kind: "party",
});
assert.equal(joined.ok, true, joined.error);
const id = joined.result.characterId;
const sheet = world.sheet(id);
world.patch(id, {
  spellcasting: { ...sheet.spellcasting, known: ["Detect Magic"], prepared: ["Detect Magic", "Mage Armor"], spellbook: ["Detect Magic", "Mage Armor", "Alarm", "Shield"], slots: { 1: { max: 2, used: 0 } } },
});
const used = () => world.sheet(id).spellcasting.slots[1].used;
const now = () => getClock(world.campaignId).instant;
const cast = (ritual = false) => call("use_spell_slot", { characterId: id, spell: "Detect Magic", ritual });
let clericId = null;

try {
  await test("Both narrator rule profiles keep companion independence and reason about time and resources.", () => {
    const table = { inEncounter: false, groups: new Set(), caster: true, companion: true };
    for (const context of [null, table, { ...table, brief: true }]) {
      const rules = dmSystemText(false, context);
      assert.match(rules, /A clear go-ahead for the option just discussed/);
      assert.match(rules, /prefer a ritual when the companion can cast it and there is enough safe time/);
      assert.match(rules, /Use a faster cast when the situation is urgent/);
      assert.match(rules, /respect an explicit choice of method/);
      assert.match(rules, /Do not invent urgency/);
    }
    // A fight, or a table with no companion, does not carry it; the brief
    // rules keep it out of their numbered steps.
    for (const context of [{ ...table, inEncounter: true }, { ...table, companion: false }, { ...table, brief: true, companion: false }]) {
      assert.doesNotMatch(dmSystemText(false, context), /A clear go-ahead/);
    }
    assert.doesNotMatch(dmSystemText(false, { ...table, caster: false }), /prefer a ritual/);
    assert.match(dmSystemText(false, { ...table, brief: true }), /1\. Read the newest player line[^\n]*\n2\. If the attempt/);
  });

  await test("Wizard book-only rituals are presented as legal but missing and non-ritual spells are not.", () => {
    const text = describeSheet(world.sheet(id), "AI companion", false);
    assert.match(text, /Ritual options \(no slot\):[^\n]*Detect Magic \(10 minutes as a ritual; normal casting: an action\)/);
    assert.match(text, /Alarm \(11 minutes as a ritual; ritual only until prepared\)/);
    assert.doesNotMatch(text, /Ritual options[^\n]*(Mage Armor|Shield|Identify)/);
    assert.match(text, /in spellbook, not prepared \(NOT castable normally\): Alarm, Shield/);
  });

  await test("Another companion gets options from their own class and spells, not the wizard's list.", async () => {
    const other = await world.invoke("add_companion", {
      name: "Ash", class: "cleric", race: "human", gender: "Unknown", level: 1,
      personality: "Keeps track of the party's supplies.", kind: "guest",
    });
    assert.equal(other.ok, true, other.error);
    const cleric = world.sheet(other.result.characterId);
    clericId = cleric.id;
    world.patch(cleric.id, {
      spellcasting: { ...cleric.spellcasting, known: [], prepared: ["Purify Food and Drink", "Bless", "Cure Wounds"], slots: { 1: { max: 2, used: 0 } } },
    });
    const text = describeSheet(world.sheet(cleric.id), "AI companion", false);
    assert.match(text, /Ritual options \(no slot\): Purify Food and Drink/);
    assert.doesNotMatch(text, /Ritual options[^\n]*(Bless|Detect Magic|Alarm)/);
    const start = now();
    model.script([
      reply({ calls: [call("use_spell_slot", { characterId: cleric.id, spell: "Purify Food and Drink", ritual: true })] }),
      reply({ text: "Ash beendet das Ritual am Proviant, während du am Tisch wartest." }),
    ]);
    await model.turn(world, "„Ash, bitte reinige unser Essen. Wir haben genug Zeit.“", hero.id, hero.userId);
    assert.equal(world.sheet(cleric.id).spellcasting.slots[1].used, 0);
    assert.equal(now() - start, 10, "the cleric's different ritual also landed");
  });

  await test("The safeguard distinguishes a capability question from a request, a card and another addressee.", async () => {
    const { companionCastIsOnlyAQuestion } = await import("../src/lib/dm/companion-question-logic.ts");
    const asks = (content, name = "Rowan") =>
      companionCastIsOnlyAQuestion([{ content }], name, true);
    assert.equal(asks("Can you cast Detect Magic?"), true);
    assert.equal(asks("Rowan, kannst du Magie entdecken wirken?"), true);
    assert.equal(asks("Could you please cast Detect Magic?"), false);
    assert.equal(asks("Rowan, could you please cast Detect Magic?"), false);
    assert.equal(asks("Can you cast Detect Magic, please?"), false);
    assert.equal(asks("Kannst du bitte Magie entdecken wirken?"), false);
    assert.equal(asks("Can you cast Detect Magic? Cast it as a ritual."), false);
    assert.equal(asks("Can you see beyond the door?"), false);
    assert.equal(asks("Pip, can you cast Detect Magic?"), false);
    // The tables that play in French and Spanish ask in their own words.
    assert.equal(asks("Rowan, peux-tu lancer Détection de la magie ?"), true);
    assert.equal(asks("Est-ce que tu connais un sort pour voir la magie ?"), true);
    assert.equal(asks("Peux-tu lancer Détection de la magie, s'il te plaît ?"), false);
    assert.equal(asks("Rowan, ¿puedes lanzar Detectar magia?"), true);
    assert.equal(asks("¿Conoces algún hechizo de luz?"), true);
    assert.equal(asks("¿Puedes lanzar Detectar magia, por favor?"), false);
    assert.equal(asks("¿Puedes abrir la puerta?"), false);
    // A question that aims the spell or wants it now is a request at a table.
    for (const request of [
      "Rowan, can you cast Cure Wounds on him?", "Can you cast Detect Magic on the chest?",
      "Can you cast Fire Bolt at the door?", "Can you cast Detect Magic right now?",
      "Kannst du jetzt Magie entdecken wirken?", "Kannst du Magie entdecken auf die Truhe wirken?",
      "Peux-tu lancer Détection de la magie sur le coffre ?", "Peux-tu lancer Détection de la magie maintenant ?",
      "¿Puedes lanzar Detectar magia sobre el cofre?", "¿Puedes lanzar Curar heridas a Aria?", "¿Puedes lanzar Detectar magia ahora?",
    ]) {
      assert.equal(asks(request), false, request);
    }
    // A pure capability question stays one.
    for (const question of ["Can you cast Detect Magic?", "Do you know Identify? Any magic like that?", "Are you good at magic?", "Can you cast spells at all?", "Kannst du Magie entdecken wirken?"]) {
      assert.equal(asks(question), true, question);
    }
    // The live go-ahead after a question (a statement, then speech) opens the cast.
    assert.equal(asks('We have all the time in the world down here and nothing is chasing us. "Alright Rowan, go ahead."'), false);
    assert.equal(companionCastIsOnlyAQuestion([
      { content: "Can you cast Detect Magic?" }, { content: "Proceed.", intent: { card: "spell" } },
    ], "Rowan", true), false);
  });

  for (const [question, ritual] of [
    ["„Rowan, kannst du Magie entdecken wirken?“", false],
    ["«Can you cast Detect Magic as a ritual?»", true],
  ]) {
    await test(`A capability question does not cast (${question})`, async () => {
      const before = world.sheet(id);
      const start = now();
      model.script([
        reply({ calls: [cast(ritual)] }),
        reply({ text: 'Rowan antwortet: „Ja, entweder als Ritual oder mit einem Zauberplatz. Was möchtest du?“' }),
      ]);
      await model.turn(world, question, hero.id, hero.userId);
      assert.equal(used(), before.spellcasting.slots[1].used, "no slot was used");
      assert.equal(now(), start, "no ritual time elapsed");
      assert.deepEqual(world.sheet(id).conditionMeta, before.conditionMeta, "no new spell condition");
      assert.equal(world.sheet(id).concentratingOn, before.concentratingOn, "no spell concentration");
      assert.ok(model.requests.flatMap((request) => request.messages).some((message) =>
        message.role === "tool" && String(message.content).includes("asked about capability, not for a cast")
      ), "the GM is told to answer instead of casting");
    });
  }

  // Every spell tool spends through the same guard (use_spell_slot): a heal or
  // a buff answering a question is refused before its effect lands too.
  await test("A heal or a buff asked about is not cast either, and nothing of it lands.", async () => {
    world.patch(hero.id, { currentHp: 1 });
    const hp = world.sheet(hero.id).currentHp;
    const ash = world.sheet(clericId).spellcasting.slots[1].used;
    const rowan = used();
    const ac = world.sheet(hero.id).conditionMeta;
    model.script([
      reply({ calls: [
        call("heal", { characterId: hero.id, casterId: clericId, spell: "Cure Wounds", level: 1 }),
        call("cast_buff", { characterId: id, spell: "Mage Armor", targetCharacterIds: [hero.id] }),
      ] }),
      reply({ text: "Ash nickt: \"Ja, das kann ich. Soll ich?\"" }),
    ]);
    await model.turn(world, "Can you heal, Ash? And Rowan, can you cast Mage Armor?", hero.id, hero.userId);
    assert.equal(world.sheet(hero.id).currentHp, hp, "no healing landed");
    assert.equal(world.sheet(clericId).spellcasting.slots[1].used, ash, "the cleric spent no slot");
    assert.equal(used(), rowan, "the wizard spent no slot");
    assert.deepEqual(world.sheet(hero.id).conditionMeta, ac, "no buff landed");
    const told = model.requests.at(-1).messages.filter((message) => message.role === "tool").map((message) => String(message.content));
    assert.equal(told.filter((text) => text.includes("asked about capability")).length, 2, told.join("\n"));
    world.patch(hero.id, { currentHp: world.sheet(hero.id).maxHp });
  });

  await test("An unambiguous go-ahead in a safe scene permits the ritual without a slot.", async () => {
    const before = used();
    const start = now();
    model.script([
      reply({ calls: [cast(true)] }),
      reply({ text: "Rowan folgt deiner Bitte und vollendet das Ritual im stillen Torbogen." }),
    ]);
    await model.turn(world, "Wir sind hier sicher und haben Zeit. „Dann mach mal.“", hero.id, hero.userId);
    const prompt = JSON.stringify(model.requests[0]?.messages);
    assert.match(prompt, /enough safe time/);
    assert.match(prompt, /Ritual options \(no slot\):/);
    assert.match(prompt, /Dann mach mal/);
    assert.equal(used(), before, "a ritual does not spend a slot");
    assert.equal(now() - start, 10, "the ritual uses game time, not a slot");
    assert.equal(world.sheet(id).concentratingOn, "Detect Magic", "the requested ritual was cast");
  });

  await test("With time pressure, a go-ahead permits a faster slot cast.", async () => {
    const before = used();
    const start = now();
    model.script([
      reply({ calls: [cast()] }),
      reply({ text: "Rowan wirkt den Zauber sofort, ohne das Ritual abzuwarten." }),
    ]);
    await model.turn(world, "Die Wachen kommen gleich zurück. „Dann mach mal, wir haben nur eine Minute.“", hero.id, hero.userId);
    assert.match(JSON.stringify(model.requests[0]?.messages), /nur eine Minute/);
    assert.equal(used(), before + 1, "the requested cast spends a slot");
    assert.equal(now(), start, "the faster cast does not wait ten minutes");
  });
} finally {
  model.close();
}
await finish();

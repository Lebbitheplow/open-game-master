import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { describeSheet } = await import("../src/lib/dm/prompt.ts");
const { dmSystemText } = await import("../src/lib/dm/prompt-rules.ts");
const { getClock } = await import("../src/lib/db/clock.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");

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
// A scene out of a fight takes a few minutes by itself (src/lib/dm/scene-time.ts,
// arc run 2026-12-26 #27): what these measure is that no ritual's ten passed.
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
    const text = describeSheet(world.sheet(id), "AI companion");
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
    const text = describeSheet(world.sheet(cleric.id), "AI companion");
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
    // A greeting or a call for attention before the name still asks, and so
    // does the companion's first name alone (issue 1214: "Hey Rowan, kannst
    // du Detect Magic?" read as no question, and the cast went through).
    for (const question of [
      "„Hey Rowan, kannst du Detect Magic?“", "Hallo Rowan, sag mal, kannst du Magie entdecken?",
      "Hey, can you cast Detect Magic?", "Dis-moi Rowan, peux-tu lancer Détection de la magie ?", "Oye Rowan, ¿puedes lanzar Detectar magia?",
    ]) {
      assert.equal(asks(question), true, question);
    }
    assert.equal(asks("Hey Pip, can you cast Detect Magic?"), false, "a greeting to someone else asks them");
    assert.equal(asks("Hey Rowan, could you please cast Detect Magic?"), false, "a polite request behind a greeting is a request");
    assert.equal(companionCastIsOnlyAQuestion([{ content: "Rowan, kannst du Magie entdecken?" }], "Rowan Ashby", false), true);
    // A spell on the companion's sheet, named with no word for magic beside
    // it, is a spell asked about; a verb that shares a spell's name is not.
    const known = ["Identify", "Cure Wounds", "Shield", "Light"];
    assert.equal(companionCastIsOnlyAQuestion([{ content: "Rowan, do you know Identify?" }], "Rowan", true, known), true);
    assert.equal(companionCastIsOnlyAQuestion([{ content: "„Kennst du Cure Wounds?“" }], "Rowan", false, known), true);
    assert.equal(companionCastIsOnlyAQuestion([{ content: "Rowan, do you know Identify?" }], "Rowan", true), false, "no sheet, no spell named");
    for (const question of ["Can you shield me?", "Can you light the way?"]) {
      assert.equal(companionCastIsOnlyAQuestion([{ content: question }], "Rowan", true, known), false, question);
    }
    // The live go-ahead after a question (a statement, then speech) opens the cast.
    assert.equal(asks('We have all the time in the world down here and nothing is chasing us. "Alright Rowan, go ahead."'), false);
    assert.equal(companionCastIsOnlyAQuestion([
      { content: "Can you cast Detect Magic?" }, { content: "Proceed.", intent: { card: "spell" } },
    ], "Rowan", true), false);
  });

  // Audit 2026-12-06 (B3): the commonest ways to ask were not read as asking,
  // and the cast went through: French in statement order, German Sie and ihr,
  // a conditional, the companion named as the subject, a leading "¿", a
  // compound of "zauber", and a question typed with no mark.
  await test("A capability question is one in the forms a table asks it: statement order, Sie and ihr, the companion as subject, a leading ¿, and no question mark.", async () => {
    const { companionCastIsOnlyAQuestion } = await import("../src/lib/dm/companion-question-logic.ts");
    const asks = (content, english = false) => companionCastIsOnlyAQuestion([{ content }], "Rowan Ashby", english, ["Detect Magic", "Identify"]);
    for (const question of [
      "Rowan, tu peux lancer Détection de la magie ?", "Tu sais lancer Détection de la magie ?", "Rowan, tu connais des sorts de détection ?",
      "Rowan, tu as un sort pour détecter la magie ?", "Vous pouvez lancer Détection de la magie ?", "Rowan, saurais-tu lancer Détection de la magie ?",
      "Est-ce que Rowan peut lancer Détection de la magie ?",
      "Können Sie Magie entdecken wirken, Rowan?", "Könnt ihr Magie entdecken wirken?", "Kennt ihr Heilzauber?",
      "Rowan, beherrschst du eigentlich Erkenntniszauber?", "Rowan, beherrschst du Heilzauber?", "Kann Rowan eigentlich Magie entdecken?",
      "Rowan, ¿sabrías lanzar Detectar magia?", "¿Rowan, puedes lanzar Detectar magia?", "¿Rowan puede lanzar Detectar magia?", "¿Oye Rowan, puedes lanzar Detectar magia?",
      "Rowan, ¿te sabes Detectar magia?", "Rowan, ¿serías capaz de lanzar Detectar magia?",
      "Rowan, would you be able to cast Detect Magic?", "Have you got Detect Magic, Rowan?", "Can Rowan cast Detect Magic?", "Does Rowan know Identify?",
      "Rowan, can you cast Detect Magic", "Rowan, könntest du Magie entdecken wirken", "Can Rowan cast Detect Magic",
    ]) {
      assert.equal(asks(question), true, question);
      assert.equal(asks(question, true), true, `${question} (english table)`);
    }
    for (const [other, why] of [
      ["Can Pip cast Detect Magic?", "another companion is asked about"],
      ["Rowan can cast Detect Magic.", "a statement"],
      ["Tu peux lancer Détection de la magie.", "a go-ahead in statement order, with no mark"],
      ["Puedes lanzar Detectar magia.", "a go-ahead, with no mark"],
      ["Rowan, can you cast Detect Magic. Do it.", "a second sentence that tells them to"],
      ["Would you cast Detect Magic?", "a polite request"],
      ["Can Rowan cast Cure Wounds on him?", "aimed at someone"],
      ["Könnt ihr die Tür öffnen?", "no magic asked about"],
      ["Kann Rowan die Tür öffnen?", "no magic asked about"],
    ]) {
      assert.equal(asks(other), false, `${other}: ${why}`);
    }
  });

  // Audit 2026-12-06 (B4): a plain request was held as a capability question
  // unless it said please, now, or aimed the spell.
  await test("A request in a table's plain words is a request: mal, kurz, uns, for us, go ahead and, so we can see, damit, nous, pour qu', para que.", async () => {
    const { companionCastIsOnlyAQuestion } = await import("../src/lib/dm/companion-question-logic.ts");
    const asks = (content, english = false) => companionCastIsOnlyAQuestion([{ content }], "Rowan Ashby", english, ["Detect Magic", "Light"]);
    for (const request of [
      "Rowan, can you cast Light so we can see?", "Rowan, can you cast Light so that we can see?", "Rowan, can you cast Detect Magic for us?", "Can you cast Light for me?",
      "Rowan, can you go ahead and cast Detect Magic?",
      "Rowan, kannst du mal Magie entdecken wirken?", "Rowan, kannst du kurz Magie entdecken wirken?", "Kannst du eben Licht zaubern?", "Kannst du schnell Licht zaubern?",
      "Rowan, kannst du uns Licht zaubern?", "Kannst du mir Licht zaubern?", "Kannst du uns mal Licht zaubern?", "Könntest du mal Magie entdecken?", "Könnt ihr uns Licht zaubern?",
      "Kannst du Licht zaubern, damit wir etwas sehen?",
      "Rowan, peux-tu nous lancer Lumière ?", "Peux-tu me lancer Lumière ?", "Rowan, est-ce que tu peux lancer Lumière pour qu'on y voie ?", "Tu peux lancer Lumière pour que je voie ?",
      "Rowan, ¿puedes lanzar Luz para que veamos?",
    ]) {
      assert.equal(asks(request), false, request);
      assert.equal(asks(request, true), false, `${request} (english table)`);
    }
    // The forms that only ask stay questions.
    for (const question of [
      "Rowan, can you cast Detect Magic?", "Rowan, kannst du Magie entdecken wirken?", "Hallo Rowan, sag mal, kannst du Magie entdecken?",
      "Rowan, peux-tu lancer Détection de la magie ?", "Rowan, ¿puedes lanzar Detectar magia?", "Könnt ihr Magie entdecken wirken?", "Can you cast spells at all?",
    ]) {
      assert.equal(asks(question), true, question);
    }
  });

  await test("A plain request casts: \"Rowan, kannst du mal Magie entdecken wirken?\"", async () => {
    const before = used();
    model.script([reply({ calls: [cast()] }), reply({ text: "Rowan nickt und wirkt den Zauber; in der Truhe glimmt etwas." })]);
    await model.turn(world, "Rowan, kannst du mal Magie entdecken wirken?", hero.id, hero.userId);
    assert.equal(used(), before + 1, "the request was held as a capability question");
    world.patch(id, { spellcasting: { ...world.sheet(id).spellcasting, slots: { 1: { max: 2, used: before } } }, concentratingOn: null });
  });

  for (const [question, ritual] of [
    ["„Rowan, kannst du Magie entdecken wirken?“", false],
    ["«Can you cast Detect Magic as a ritual?»", true],
    ["Kann Rowan eigentlich Magie entdecken?", false],
    ["Rowan, könntest du Magie entdecken wirken", false],
    ["Rowan, tu peux lancer Détection de la magie ?", false],
    ["¿Rowan, puedes lanzar Detectar magia?", false],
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
      assert.ok(now() - start < 10, "no ritual time elapsed");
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

  // Issue 1214: asked "Hey [companion], kannst du Detect Magic?", the GM
  // rolled the companion's Religion and narrated the auras, a cast in all
  // but name.
  await test("A capability question behind a greeting gets no cast and no check in the spell's place.", async () => {
    const rolled = listRecentRolls(world.campaignId, 500).length;
    const slots = used();
    const start = now();
    model.script([
      reply({ calls: [
        call("request_roll", { characterId: id, kind: "skill_check", skill: "religion", dc: 10, reason: "sense the magic here" }),
        call("group_check", { characterIds: [id], skill: "arcana", dc: 10, reason: "sense the magic here" }),
        cast(true),
      ] }),
      reply({ text: 'Rowan nickt: „Ja, Magie entdecken kann ich, als Ritual in zehn Minuten. Soll ich?“' }),
    ]);
    await model.turn(world, "„Hey Rowan, kannst du Detect Magic?“", hero.id, hero.userId);
    assert.equal(listRecentRolls(world.campaignId, 500).length, rolled, "no check was rolled");
    assert.equal(used(), slots, "no slot was used");
    assert.ok(now() - start < 10, "no ritual time elapsed");
    const told = model.requests.at(-1).messages.filter((message) => message.role === "tool").map((message) => String(message.content));
    assert.equal(told.filter((text) => text.includes("a check answers no such question")).length, 2, told.join("\n"));
    assert.ok(told.some((text) => text.includes("asked about capability, not for a cast")), told.join("\n"));
    assert.ok(told.every((text) => text.includes("Rowan named as the one speaking")), "the answer is the companion's own line");
  });

  // Issue 1214: the companion offered, "Ja, mach mal" answered, and the cast
  // went to the player's fighter, whose refusal was narrated as the fighter
  // trying and failing.
  await test("A cast the player's fighter cannot make names the companion who holds the spell.", async () => {
    assert.equal(world.sheet(hero.id).spellcasting ?? null, null, "the hero is no caster");
    const slots = used();
    model.script([
      reply({ calls: [
        call("use_spell_slot", { characterId: hero.id, spell: "Detect Magic", ritual: true }),
        call("cast_buff", { characterId: hero.id, spell: "Mage Armor", targetCharacterIds: [hero.id] }),
        call("use_spell_slot", { characterId: hero.id, spell: "Fireball" }),
      ] }),
      reply({ text: "Rowan legt die Hände zusammen und beginnt das Ritual." }),
    ]);
    await model.turn(world, "„Ja, mach mal, wir haben ja gerade Zeit.“", hero.id, hero.userId);
    assert.equal(used(), slots, "nothing was spent");
    const told = model.requests.at(-1).messages.filter((message) => message.role === "tool").map((message) => String(message.content));
    assert.equal(told.length, 3, told.join("\n"));
    assert.match(told[0], new RegExp(`Rowan \\(characterId ${id}\\) can cast Detect Magic`));
    assert.match(told[0], /"retry":\s*true/);
    assert.match(told[1], new RegExp(`Rowan \\(characterId ${id}\\) can cast Mage Armor`));
    // No companion holds Fireball: the fighter's refusal stands as the rules' no.
    assert.doesNotMatch(told[2], /can cast Fireball/);
    assert.match(told[2], /"refused":\s*"rules"/);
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

  await test("A utility ritual sent as a self buff spends time but no slot, even with no slots left.", async () => {
    const current = world.sheet(id).spellcasting;
    const spell = "Detect Magic";
    const selfRitual = () => call("cast_buff", { characterId: id, spell, ritual: true, targetCharacterIds: [id] });
    world.patch(id, { spellcasting: { ...current, slots: { 1: { max: 2, used: 2 } } }, concentratingOn: null });
    try {
      const start = now();
      const rolls = listRecentRolls(world.campaignId, 100).length;
      model.script([reply({ calls: [selfRitual()] }), reply({ text: "Rowan erklärt beide Möglichkeiten und wartet." })]);
      await model.turn(world, "Hey Rowan, kannst du Detect Magic?", hero.id, hero.userId);
      assert.ok(now() - start < 10, "a question does not cast a ritual");
      assert.equal(world.sheet(id).concentratingOn ?? null, null);
      assert.match(model.requests.flatMap((request) => request.messages).filter((m) => m.role === "tool").map((m) => m.content).join(" "), /asked about capability, not for a cast/);
      assert.equal(listRecentRolls(world.campaignId, 100).length, rolls);

      // Measured from here: the question's own scene took its minutes.
      const asked = now();
      model.script([reply({ calls: [selfRitual()] }), reply({ text: "Rowan wirkt das Ritual und schaut sich im Vorraum um." })]);
      await model.turn(world, "Ja, Rowan, bitte wirke Detect Magic als Ritual. Hier haben wir genug Zeit.", hero.id, hero.userId);
      assert.equal(now() - asked, 10, "the wrongly routed but legal ritual should resolve through the cast guard");
      assert.equal(used(), 2, "no slot was spent");
      assert.equal(world.sheet(id).concentratingOn, spell);
    } finally {
      world.patch(id, { spellcasting: current });
    }
  });

  await test("A different self ritual uses the same path but an invalid target is never auto-cast.", async () => {
    const caster = world.sheet(clericId);
    const spell = "Detect Poison and Disease";
    world.patch(caster.id, {
      spellcasting: { ...caster.spellcasting, prepared: [...caster.spellcasting.prepared, spell] },
      equipment: [...caster.equipment, { name: "Component Pouch", qty: 1 }],
      concentratingOn: null,
    });
    try {
      const start = now();
      const castAt = (target) => call("cast_buff", {
        characterId: caster.id, spell, ritual: true, targetCharacterIds: [target],
      });
      model.script([reply({ calls: [castAt(hero.id)] }), reply({ text: "Ash hält inne und korrigiert das Ziel." })]);
      await model.turn(world, "Ash, bitte wirke Detect Poison and Disease.", hero.id, hero.userId);
      assert.ok(now() - start < 10, "the wrongly targeted call must not cast");
      assert.equal(world.sheet(caster.id).concentratingOn ?? null, null);

      // Measured from here: the refused call's own scene took its minutes.
      const refused = now();
      model.script([reply({ calls: [castAt(caster.id)] }), reply({ text: "Ash vollendet das Ritual am Proviant." })]);
      await model.turn(world, "Ash, bitte wirke das Ritual jetzt auf dich selbst.", hero.id, hero.userId);
      assert.equal(now() - refused, 10);
      assert.equal(world.sheet(caster.id).spellcasting.slots[1].used, caster.spellcasting.slots[1].used);
      assert.equal(world.sheet(caster.id).concentratingOn, spell);
    } finally {
      world.patch(caster.id, { spellcasting: caster.spellcasting, equipment: caster.equipment, concentratingOn: caster.concentratingOn ?? null });
    }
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
    assert.ok(now() - start < 10, "the faster cast does not wait ten minutes");
  });
} finally {
  model.close();
}
await finish();

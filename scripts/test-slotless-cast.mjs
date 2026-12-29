// A spell the story cast with no tool behind it gets cast, instead of the
// guard writing it out of the story (issue 570). The guard used to send
// every such cast back for a rewrite with no tool, so a spell the player had
// asked for quietly vanished. Now one its caster's player asked for is cast:
// the turn sends the model back to the spell's tool once, and a cast still
// unpaid at the end of the turn is cast by the server itself when the
// player's words fix the call (src/lib/dm/slotless-cast-logic.ts,
// src/lib/dm/turn-casts.ts castSlotlessFor). One the player never asked for is
// still written out: the model never acts for a player.
//
// Pure checks of the logic, then whole DM turns against the scripted fake
// model (scripts/lib/enforce-narrator.mjs), the claims reader answering what
// a reader would read in the prose.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED, combatKit } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-slotless-cast");
const logic = await import("../src/lib/dm/slotless-cast-logic.ts");

// ---- the logic ----

await test("A spell counts as asked for when the player's words or card name it, and the one creature their words name is its target.", () => {
  const lines = [{ content: "I cast Bless on Kara and keep my shield up." }];
  assert.equal(logic.castDeclared(["Bless"], lines), true);
  assert.equal(logic.castDeclared(["Shield of Faith"], lines), false);
  assert.equal(logic.castDeclared(["Hold Person"], [{ content: "Go!", intent: { card: "spell", spell: "Hold Person" } }]), true);
  assert.equal(logic.castCarded("Hold Person", [{ content: "Go!", intent: { card: "spell", spell: "Hold Person" } }]), true);
  const kara = { id: "k", name: "Kara", kind: "ally" };
  const rook = { id: "r", name: "Rook", kind: "ally" };
  assert.deepEqual(logic.namedCreature(lines, [kara, rook]), kara);
  assert.equal(logic.namedCreature([{ content: "I cast Bless on Kara and Rook." }], [kara, rook]), null, "two named: the server does not guess which");
});

await test("Words that name a spell only to ask about it, or to turn it down, ask for no cast (audit 2026-12-06, B2).", () => {
  const says = (content) => [{ content }];
  // A question, at any table.
  assert.equal(logic.castDeclared(["Detect Magic"], says("Would Detect Magic show anything in here, or is that a waste of a slot?")), false);
  assert.equal(logic.castDeclared(["Detect Magic"], says("What does Detect Magic do?")), false);
  assert.equal(logic.castDeclared(["Magie entdecken"], says("Würde Magie entdecken hier etwas zeigen?"), "german"), false);
  assert.equal(logic.castDeclared(["Détection de la magie"], says("« Détection de la magie montrerait quelque chose ici ? »"), "french"), false);
  assert.equal(logic.castDeclared(["Detectar magia"], says("¿Detectar magia mostraría algo aquí?"), "spanish"), false);
  // Turned down, in English.
  assert.equal(logic.castDeclared(["Detect Magic"], says("I don't want to waste Detect Magic here. I just look around.")), false);
  assert.equal(logic.castDeclared(["Fireball"], says("No Fireball this time, they are too close.")), false);
  assert.equal(logic.castDeclared(["Bless"], says("I won't cast Bless yet.")), false);
  // Asked for: the words still declare it.
  assert.equal(logic.castDeclared(["Bless"], says("I cast Bless on Kara.")), true);
  assert.equal(logic.castDeclared(["Bless"], says("Would Bless help her? I cast it on Kara.")), true, "a question and then the cast");
  assert.equal(logic.castDeclared(["Fire Bolt"], says("I can't reach him, so I cast Fire Bolt.")), true, "a not about something else");
  assert.equal(logic.castDeclared(["Bless"], says("I don't wait: I cast Bless on Kara.")), true);
  assert.equal(logic.castDeclared(["Bless"], says("I cast Bless on Kara, not on Rook.")), true);
  assert.equal(logic.castDeclared(["Bless"], says("I cast Bless on Kara, ok?")), true, "a cast said with a tag question");
  assert.equal(logic.castDeclared(["Bless"], [{ content: "What does Bless do?" }, { content: "Bless on Kara." }]), true, "a later line asks for it");
  assert.equal(logic.castDeclared(["Magie entdecken"], says("Ich wirke Magie entdecken."), "german"), true);
  // A card is an ask whatever the line beside it says.
  assert.equal(logic.castDeclared(["Hold Person"], [{ content: "Will this work?", intent: { card: "spell", spell: "Hold Person" } }]), true);
});

await test("A spell named as the table's language prints it, in any of its cases, is asked for; refused in that language, it is not (issue 1568).", () => {
  const says = (content) => [{ content }];
  const asked = (names, line, language) => logic.castDeclared(names, says(line), language);
  assert.equal(asked(["Cure Wounds", "Лечение ран"], "Я прячу сердце в рюкзак и пытаюсь исцелить пса от гнили, применяя заклинание Лечение ран.", "russian"), true, "the reported line");
  assert.equal(asked(["Cure Wounds"], "применяя заклинание Лечение ран", "russian"), false, "what the English name alone read");
  assert.equal(asked(["Magic Missile", "Волшебная стрела"], "Кастую Волшебную стрелу в гоблина.", "russian"), true);
  assert.equal(asked(["Protection from Evil and Good", "Защита от добра и зла"], "Накладываю Защиту от добра и зла на Кару.", "russian"), true, "an 'and' inside the name");
  assert.equal(asked(["Bless", "Segen"], "Ich wirke Segen auf Kara.", "german"), true);
  assert.equal(asked(["Bless", "Kutsa"], "Kara'ya Kutsa büyüsünü yapıyorum.", "turkish"), true);
  for (const [name, line, language] of [
    ["Лечение ран", "Я не буду применять Лечение ран.", "russian"],
    ["Лечение ран", "Обойдусь без Лечения ран.", "russian"],
    ["Segen", "Ich wirke Segen nicht.", "german"],
    ["Segen", "Ich will keinen Segen verschwenden.", "german"],
    ["Bénédiction", "Je ne lance pas Bénédiction.", "french"],
    ["Bendición", "No lanzo Bendición todavía.", "spanish"],
    ["Kutsa", "Kutsa büyüsünü kullanmayacağım.", "turkish"],
    // The words of refusing a player uses beside the plain "not".
    ["Bénédiction", "Ni Bénédiction ni attaque.", "french"],
    ["Bénédiction", "J'attaque plutôt que de lancer Bénédiction.", "french"],
    ["Segen", "Ich verzichte auf Segen.", "german"],
    ["Bendición", "Tampoco lanzo Bendición.", "spanish"],
    ["Bendición", "En vez de Bendición, ataco.", "spanish"],
    ["Benedizione", "Neanche Benedizione serve.", "italian"],
    ["Bênção", "Nem Bênção nem ataque.", "portuguese"],
    ["Zegen", "In plaats van Zegen val ik aan.", "dutch"],
    ["Välsignelse", "Inga fler Välsignelse nu.", "swedish"],
    ["Velsignelse", "Eg kastar ikkje Velsignelse.", "norwegian"],
    ["Áldás", "Semmi Áldás.", "hungarian"],
    ["Berkat", "Aku nggak pakai Berkat.", "indonesian"],
    ["Berkat", "Gak usah Berkat.", "indonesian"],
    ["Kutsa", "Kutsa gerekmez.", "turkish"],
    ["Kutsa", "Biz Kutsa kullanmayalım.", "turkish"],
  ]) {
    assert.equal(asked([name], line, language), false, line);
  }
  // A name that holds a "not" of its own turns nothing down.
  assert.equal(asked(["Pass Without Trace"], "I cast Pass Without Trace on us all.", "english"), true);
  assert.equal(asked(["Pass Without Trace"], "I don't cast Pass Without Trace yet.", "english"), false);
  assert.equal(asked(["Pass Without Trace", "Passage sans trace"], "Je lance Passage sans trace sur le groupe.", "french"), true);
  assert.equal(asked(["Pass Without Trace", "Passage sans trace"], "Je ne lance pas Passage sans trace.", "french"), false);
  assert.equal(asked(["Invisibility", "Görünmezlik"], "Kara'ya Görünmezlik büyüsünü yapıyorum.", "turkish"), true);
  // Turkish hides its "not" in the verb, and healing holds the same letters.
  assert.equal(asked(["Yaraları İyileştirme"], "Kara'ya Yaraları İyileştirme yapıyorum.", "turkish"), true);
  // A refusal of something else, in its own clause, turns no spell down.
  assert.equal(asked(["Лечение ран"], "Я не жду, применяю Лечение ран.", "russian"), true);
  assert.equal(asked(["Segen"], "Ich warte nicht und wirke Segen auf Kara.", "german"), true);
  const kara = { id: "k", name: "Кара", kind: "ally" };
  assert.deepEqual(logic.namedCreature(says("Лечу Кару."), [kara], "russian"), kara);
});

await test("A line is read in the language it is written in, which is not always the table's.", async () => {
  const { foreignLanguageOf } = await import("../src/lib/story-translation-logic.ts");
  for (const [line, table, language] of [
    ["I cast Bless on Kara.", "english", null],
    ["Bless Kara!", "english", null],
    ["Lanzo Bendición sobre Kara y levanto mi símbolo.", "english", "spanish"],
    ["Ich wirke Bless heute nicht.", "english", "german"],
    ["Я не буду применять Лечение ран.", "english", "russian"],
    ["我对卡拉施放祝福术", "english", "other"],
    ["I won't cast Bless on her.", "russian", "english"],
    ["Кастую Bless на Кару.", "russian", null],
    ["Ich wirke Segen auf Kara.", "german", null],
  ]) {
    assert.equal(foreignLanguageOf(line, table), language, line);
  }
});

await test("What the reader says of the player's aim is the caster, a creature the server keeps, or a stranger; a pet or nobody is left to the narrator.", async () => {
  const { aimedAt, parseCastAsked } = await import("../src/lib/dm/cast-asked-logic.ts");
  const caster = { id: "s1", name: "Sefa" };
  const kara = { id: "k", name: "Kara", kind: "ally" };
  assert.equal(aimedAt("self", caster, [kara], [], "russian").kind, "self");
  assert.equal(aimedAt("kara", caster, [kara], [], "russian"), kara);
  assert.deepEqual(aimedAt("пёс", caster, [kara], ["Fang"], "russian"), { id: "", name: "пёс", kind: "stranger" });
  assert.equal(aimedAt("Fang", caster, [kara], ["Fang"], "russian"), null);
  assert.equal(aimedAt(null, caster, [kara], [], "russian"), null);
  assert.equal(aimedAt("him", caster, [kara], [], "russian"), null, "a pronoun names nobody");
  assert.equal(aimedAt("него", caster, [kara], [], "russian"), null);
  assert.deepEqual(parseCastAsked('```json\n{"casts":true,"on":"dog"}\n```'), { casts: true, on: "dog" });
  assert.equal(parseCastAsked("I think so."), null);
});

await test("The call casts what the words fix: a utility spell spends its slot, a buff on its caster casts, a spell at a creature needs that creature, an area is the model's.", () => {
  const goblin = { id: "g1", name: "Goblin", kind: "enemy" };
  assert.deepEqual(logic.slotlessCastCall({ resolution: "utility" }, "s1", "Detect Magic", null, false), { name: "use_spell_slot", args: { characterId: "s1", spell: "Detect Magic" } });
  assert.deepEqual(logic.slotlessCastCall({ resolution: "buff", buff: { condition: "shielded", target: "self", rounds: 1 } }, "s1", "Shield", null, false).name, "cast_buff");
  assert.equal(logic.slotlessCastCall({ resolution: "save" }, "s1", "Hold Person", null, false), null, "no creature named");
  assert.deepEqual(logic.slotlessCastCall({ resolution: "save" }, "s1", "Hold Person", goblin, false), { name: "cast_at_enemy", args: { characterId: "s1", targetEnemyId: "g1", spell: "Hold Person" } });
  assert.equal(logic.slotlessCastCall({ resolution: "save", area: true }, "s1", "Fireball", goblin, true), null);
  const dog = { id: "", name: "the dog", kind: "stranger" };
  assert.deepEqual(logic.slotlessCastCall({ resolution: "heal" }, "s1", "Cure Wounds", dog, false), { name: "use_spell_slot", args: { characterId: "s1", spell: "Cure Wounds", onNpc: "the dog" } });
  assert.equal(logic.slotlessCastCall({ resolution: "heal" }, "s1", "Cure Wounds", null, false), null, "nobody named");
  assert.equal(logic.slotlessCastCall({ resolution: "save" }, "s1", "Hold Person", dog, false), null, "a save needs a stat block");
  assert.match(logic.unpaidCastPrompt({ caster: "Sefa", casterId: "s1", spell: "Bless", quote: "a blessing settles" }, "cast_buff"), /Sefa's player asked for it: cast it now with cast_buff for characterId=s1/);
});

// ---- whole turns ----

const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const model = await fakeModel();
model.pointAt(world);
const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, maxHp: 30, abilities: { str: 16 }, proficiencies: TRAINED });
const sefa = world.addHero({
  name: "Sefa",
  class: "cleric",
  level: 3,
  maxHp: 24,
  abilities: { wis: 16 },
  equipment: [{ name: "Mace", qty: 1, equipped: true }],
  spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds", "Bless", "Hold Person"], cantrips: ["Sacred Flame"] },
});

const LONG = " The lantern light steadies over the ford, and the rushes stop their whispering as if the river itself listened.";
// Each turn tells it in its own words: a narration that repeats an earlier
// one nearly word for word is sent back for that alone.
const WAYS = [
  "lifts her holy symbol high",
  "raises the silver sun disc",
  "presses her palm to the amulet",
  "whispers the old hymn of dawn",
  "touches the shrine stone twice",
  "kneels and murmurs a quiet prayer",
  "sings the river psalm softly",
  "draws the warding sign in the air",
  "bows her head over the reliquary",
  "breathes the name of her goddess",
  "opens her hands toward the reeds",
  "traces a circle of salt on the stones",
  "lights the last of the temple candles",
  "holds the silver sun against her brow",
];
const prose = (n) => `Sefa ${WAYS[n % WAYS.length]}, and a blessing settles over Kara like warm light.${LONG}`;
const QUOTE = "a blessing settles over Kara like warm light";
const castClaim = { kind: "cast", caster: sefa.id, spell: "Bless", quote: QUOTE };
const asked = () => model.requests.flatMap((request) => request.messages).filter((message) => message.role === "user").map((message) => String(message.content));
const slots = () => world.sheet(sefa.id).spellcasting.slots[1].used;
const fresh = () => world.patch(sefa.id, { spellcasting: { ...world.sheet(sefa.id).spellcasting, slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } } }, conditions: [], conditionMeta: {} });

await test("A spell the player asked for, narrated with nothing behind it, sends the model back once to the spell's tool, and the cast spends its slot.", async () => {
  fresh();
  model.script([
    reply({ text: prose(1) }),
    reply({ calls: [call("cast_buff", { characterId: sefa.id, spell: "Bless", targetCharacterIds: [kara.id] })] }),
    reply({ text: prose(2) }),
  ]);
  model.claims([[castClaim]]);
  await model.turn(world, "I cast Bless on Kara.", sefa.id, sefa.userId);
  assert.ok(asked().some((text) => /no tool cast it this turn/.test(text) && /cast_buff/.test(text)), asked().join("\n---\n").slice(0, 600));
  assert.equal(slots(), 1, "Bless was cast and its slot spent");
});

await test("A cast still unpaid when the turn ends is cast by the server from the player's words, and the story stands with no rewrite.", async () => {
  fresh();
  model.script([reply({ text: prose(3) }), reply({ text: prose(4) }), reply({ text: "unused rewrite" })]);
  model.claims([[castClaim], [castClaim], [castClaim], [castClaim]]);
  const message = await model.turn(world, "I cast Bless on Kara.", sefa.id, sefa.userId);
  assert.equal(slots(), 1, "the server cast Bless and spent the slot");
  assert.ok(!asked().some((text) => /contradicts what the dice and tools actually resolved/.test(text)), "no rewrite: the cast rolled nothing");
  assert.match(message?.content ?? "", /blessing settles over Kara/);
});

await test("At a table left on English, a cast asked for in the player's own language is cast, and one refused in it is not (issue 1568).", async () => {
  const cast = async (line, reading, n) => {
    fresh();
    world.patch(sefa.id, { concentratingOn: null });
    world.patch(kara.id, { conditions: [], conditionMeta: {} });
    model.script([reply({ text: prose(n) }), reply({ text: prose(n + 1) }), reply({ text: "Sefa keeps her place by the ford." + LONG })]);
    model.claims([[castClaim], [castClaim], [castClaim], [castClaim]]);
    model.castAsked([reading, reading]);
    await model.turn(world, line, sefa.id, sefa.userId);
    return slots();
  };
  assert.equal(await cast("Lanzo Bendición sobre Kara y levanto mi símbolo.", { casts: true, on: "Kara" }, 10), 1, "asked for in Spanish, and written out of the story");
  assert.equal(await cast("Ich wirke Bless heute nicht, ich halte nur Wache.", { casts: false, on: null }, 12), 0, "turned down in German, and cast");
});

await test("A spell the player never asked for is still written out of the story: the model does not act for a player.", async () => {
  fresh();
  model.script([reply({ text: prose(5) }), reply({ text: "Sefa watches the river, her symbol quiet in her hand." + LONG })]);
  model.claims([[castClaim], [castClaim]]);
  await model.turn(world, "I keep watch by the ford.", sefa.id, sefa.userId);
  assert.equal(slots(), 0, "nothing was cast");
  assert.ok(!asked().some((text) => /no tool cast it this turn/.test(text)), "no call back to a tool");
  assert.ok(asked().some((text) => /no spell slot or resource was spent/.test(text)), "the guard wrote it out");
});

for (const [line, why] of [
  ["Would Bless help Kara here, or is that a waste of a slot?", "only asked about"],
  ["I don't want to waste Bless here. I just keep watch.", "turned down"],
]) {
  await test(`A spell the player ${why} is written out of the story, never cast for them (audit 2026-12-06, B2): ${line}`, async () => {
    fresh();
    // The casts above left Bless up; this one starts with nothing running.
    world.patch(sefa.id, { concentratingOn: null });
    world.patch(kara.id, { conditions: [], conditionMeta: {} });
    const n = why === "turned down" ? 8 : 6;
    // The narrator keeps casting it when asked again, as a model set on it does.
    model.script([reply({ text: prose(n) }), reply({ text: prose(n + 1) }), reply({ text: "Sefa keeps her place by the ford." + LONG })]);
    model.claims([[castClaim], [castClaim], [castClaim], [castClaim]]);
    await model.turn(world, line, sefa.id, sefa.userId);
    assert.equal(slots(), 0, "the slot was spent on a spell nobody asked for");
    assert.equal(world.sheet(sefa.id).concentratingOn ?? null, null, "concentration was set");
    assert.ok(!asked().some((text) => /no tool cast it this turn/.test(text)), "the model was sent to cast it");
    assert.ok(asked().some((text) => /no spell slot or resource was spent/.test(text)), "the guard did not write it out");
  });
}

await test("A save spell still unpaid at the end is cast at the creature the player named, and the rewrite tells the save the dice rolled.", async () => {
  fresh();
  const kit = await combatKit(world);
  await kit.fight(1);
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { maxHp: 200, currentHp: 200 });
  kit.place(sefa.id, 2, 2);
  kit.place(kara.id, 2, 3);
  kit.place(goblin.id, 5, 2);
  kit.giveTurn(sefa.id);
  const held = `Sefa speaks a word of binding and ${goblin.displayName} locks rigid mid-stride.${LONG}`;
  const quote = `${goblin.displayName} locks rigid mid-stride`;
  const claim = { kind: "cast", caster: sefa.id, spell: "Hold Person", quote };
  model.script([reply({ text: held }), reply({ text: held.replace("binding", "holding") }), reply({ text: `Sefa's word rings out against ${goblin.displayName}, and the dice decide how it holds.${LONG}` })]);
  model.claims([[claim], [claim], [claim], [claim]]);
  await model.turn(world, `I cast Hold Person on ${goblin.displayName}.`, sefa.id, sefa.userId);
  assert.equal(world.sheet(sefa.id).spellcasting.slots[2].used, 1, "Hold Person was cast from a 2nd-level slot");
  assert.ok(asked().some((text) => /has now been cast by the server, as their player asked/.test(text)), "the rewrite was told to narrate the real save");
  await kit.endFight();
});

model.close();
await finish();

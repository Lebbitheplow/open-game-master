// A healing spell told at a table that does not play in English, on someone
// with no sheet (issue 1568): a level 1 druid at a Russian table healed a
// rotting dog with "Лечение ран", the story told it healed, and the slot was
// never spent. Two things stood in the way. The player's words were searched
// for the English name alone, so neither the correction nor the server's own
// cast ran, and only a rewrite with no tools was left. And no tool could cast
// it in any language: heal needs a sheet, and use_spell_slot sent it to heal.
//
// The tools first, as the AI reaches them, then whole turns against the
// scripted fake model.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";
import { aiEngine, call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-cast-on-stranger");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true, tableLanguage: "russian" } });
const model = await fakeModel();
model.pointAt(world);
const kara = world.addHero({ name: "Кара", class: "fighter", level: 1, maxHp: 12, proficiencies: TRAINED });
const druid = world.addHero({
  name: "Торн",
  class: "druid",
  level: 1,
  maxHp: 10,
  abilities: { wis: 16 },
  spellcasting: { ability: "wis", slots: { 1: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds", "Bless", "Lesser Restoration"], cantrips: [] },
});
const used = () => world.sheet(druid.id).spellcasting.slots[1].used;
const fresh = () => {
  world.patch(druid.id, { currentHp: 4, conditions: [], conditionMeta: {}, concentratingOn: null, spellcasting: { ...world.sheet(druid.id).spellcasting, slots: { 1: { max: 2, used: 0 } } } });
  world.patch(kara.id, { currentHp: 5, conditions: [], conditionMeta: {} });
};
const asked = () => model.requests.flatMap((request) => request.messages).filter((message) => message.role === "user").map((message) => String(message.content));

// ---- the tools ----

const ai = await aiEngine(world);
const invoke = async (name, args) => {
  ai.fresh();
  const outcome = await ai.invoke(name, args);
  return outcome.result ?? outcome;
};

await test("use_spell_slot sends healing to heal and says how to cast it on someone with no sheet; onNpc then casts it there and spends the slot.", async () => {
  fresh();
  const sent = await invoke("use_spell_slot", { characterId: druid.id, spell: "Cure Wounds" });
  assert.match(JSON.stringify(sent), /resolve it with heal.*onNpc/);
  assert.equal(used(), 0);
  const cast = await invoke("use_spell_slot", { characterId: druid.id, spell: "Cure Wounds", onNpc: "Пёс" });
  assert.match(JSON.stringify(cast), /"target":"Пёс"/);
  assert.equal(used(), 1);
});

await test("onNpc naming a party character is no way around heal: nothing is spent, and heal is where it goes.", async () => {
  fresh();
  assert.match(JSON.stringify(await invoke("use_spell_slot", { characterId: druid.id, spell: "Cure Wounds", onNpc: "кара" })), /resolve it with heal/);
  assert.equal(used(), 0);
});

await test("heal and cast_buff given someone with no sheet spend nothing and name the tool that can.", async () => {
  fresh();
  assert.match(JSON.stringify(await invoke("heal", { characterId: "Пёс", casterId: druid.id, spell: "Cure Wounds", reason: "x" })), /onNpc/);
  assert.match(JSON.stringify(await invoke("cast_buff", { characterId: druid.id, spell: "Bless", targetCharacterIds: ["Старик"] })), /onNpc/);
  assert.equal(used(), 0);
});

await test("A buff on someone who is dead is refused, and never lands on its caster instead.", async () => {
  fresh();
  world.patch(kara.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  assert.match(JSON.stringify(await invoke("cast_buff", { characterId: druid.id, spell: "Bless", targetCharacterIds: [kara.id] })), /DEAD/);
  world.patch(kara.id, { deathSaves: null });
  assert.equal(used(), 0);
  assert.deepEqual(world.sheet(druid.id).conditions, [], "Bless landed on the caster");
});

await test("A heal sent as dice whose reason names a held spell in the table's language is sent to the spell, not healed for free.", async () => {
  fresh();
  const healed = await invoke("heal", { characterId: kara.id, dice: "1d8", reason: "Лечение ран" });
  assert.match(JSON.stringify(healed), /Cure Wounds/);
  assert.equal(world.sheet(kara.id).currentHp, 5, "healed with no slot spent");
});

// ---- whole turns ----

const LINE = "Я прячу сердце в рюкзак и пытаюсь исцелить пса от гнили, применяя заклинание Лечение ран.";
const QUOTE = "серое на спине осело, стало тусклым";
// Each telling in its own words: one that repeats an earlier one nearly word
// for word is sent back for that alone.
const TELLINGS = [
  "Гниль не закричала. Она отступила: @, и там проступила новая, тёмная шерсть.",
  "Под твоими ладонями что-то дрогнуло, @, и пёс впервые вздохнул всей грудью.",
  "Терновник вокруг притих; @, а белёсый глаз повернулся к тебе без страха.",
  "Ты держишь руки на холодной шкуре, пока @, и запах болота уходит в землю.",
  "Старые рубцы стянулись один за другим, @, и хвост ударил по мокрым прутьям.",
  "Утренний туман сполз по склону к дороге, @, и зверь поднялся на лапы сам.",
  "Капли росы дрожат на ветвях, @, и пёс кладёт морду тебе на колено.",
  "Слышно, как внизу в овраге бежит вода, @, и хриплое дыхание выровнялось.",
  "Где-то вскрикнула птица и смолкла, @, и лапы перестали дрожать.",
  "Мох под коленями тёплый и сырой, @, и зверь моргает, будто проснулся.",
  "Солнце пробилось сквозь колючие ветви, @, и на морде не осталось следа болезни.",
  "Ты чувствуешь, как уходит чужой холод, @, и пёс тихо скулит от облегчения.",
  "Прутья круга скрипнули под его весом, @, и он сделал первый твёрдый шаг.",
  "Время тянется медленно, как смола, @, и наконец зверь отряхивается от носа до хвоста.",
];
let next = 0;
const told = () => TELLINGS[next++ % TELLINGS.length].replace("@", QUOTE);
const claim = { kind: "cast", caster: druid.id, spell: "Cure Wounds", quote: QUOTE };

await test("The reported turn: the model is sent back to the spell's tool, casts it on the dog, and the slot is spent.", async () => {
  fresh();
  model.script([reply({ text: told() }), reply({ calls: [call("use_spell_slot", { characterId: druid.id, spell: "Cure Wounds", onNpc: "Пёс" })] }), reply({ text: told() })]);
  model.claims([[claim]]);
  model.castAsked([]);
  await model.turn(world, LINE, druid.id, druid.userId);
  assert.ok(asked().some((text) => /no tool cast it this turn/.test(text) && /onNpc/.test(text)), "not sent back to the tool");
  assert.equal(model.castAskedRequests.length, 0, "the name was in the words: no reader was needed");
  assert.equal(used(), 1);
});

await test("Told again with no call, the server casts it on the dog the player named, and the story stands.", async () => {
  fresh();
  model.script([reply({ text: told() }), reply({ text: told() }), reply({ text: "unused rewrite" })]);
  model.claims([[claim], [claim], [claim], [claim]]);
  model.castAsked([{ casts: true, on: "пёс" }]);
  const message = await model.turn(world, LINE, druid.id, druid.userId);
  assert.equal(used(), 1, "the slot was not spent");
  assert.match(message?.content ?? "", /серое на спине осело/);
  assert.ok(!asked().some((text) => /no spell slot or resource was spent/.test(text)), "sent for a rewrite");
});

await test("With nobody the server can tell it is for, nothing is spent and the story is sent back without the spell.", async () => {
  fresh();
  model.script([reply({ text: told() }), reply({ text: told() }), reply({ text: "Торн медлит над псом, и ладони его пусты. Ветер шевелит траву у края оврага, и зверь ждёт, не сводя с него глаз." })]);
  model.claims([[claim], [claim]]);
  model.castAsked([{ casts: true, on: null }]);
  await model.turn(world, "Применяю Лечение ран на него.", druid.id, druid.userId);
  assert.equal(used(), 0);
  assert.ok(asked().some((text) => /no spell slot or resource was spent/.test(text)), "an unpaid cast the player asked for was left standing");
});

await test("A party member named in another case is healed through heal: Кару is Кара.", async () => {
  fresh();
  model.script([reply({ text: told() }), reply({ text: told() }), reply({ text: told() })]);
  model.claims([[claim], [claim], []]);
  model.castAsked([]);
  await model.turn(world, "Лечу Кару: Лечение ран.", druid.id, druid.userId);
  assert.equal(used(), 1);
  assert.ok(world.sheet(kara.id).currentHp > 5, "Кара was not healed");
});

await test("A spell turned down in the table's language is never cast for its player, and the reader is asked before it is written out.", async () => {
  fresh();
  model.script([reply({ text: told() }), reply({ text: told() }), reply({ text: told() })]);
  model.claims([[claim], [claim], [claim], [claim]]);
  model.castAsked([{ casts: false, on: null }]);
  await model.turn(world, "Я не буду тратить Лечение ран, просто глажу пса.", druid.id, druid.userId);
  assert.equal(used(), 0);
  assert.ok(!asked().some((text) => /no tool cast it this turn/.test(text)));
});

await test("A name no list of names holds is read by the utility model, once a turn.", async () => {
  fresh();
  model.script([reply({ text: told() }), reply({ text: told() }), reply({ text: "unused" })]);
  model.claims([[claim], [claim], [claim], [claim]]);
  model.castAsked([{ casts: true, on: "пёс" }]);
  await model.turn(world, "Кастую на пса лечилку, ту что Кюр Вундс.", druid.id, druid.userId);
  assert.equal(used(), 1);
  assert.equal(model.castAskedRequests.length, 1);
});

model.close();
await finish();

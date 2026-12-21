// A bonus that holds only when something does, asked at the roll (research
// report "Feature actions composed from engine primitives": "ask at roll
// time"). An author gives a workshop feature "+2 to attack rolls when
// charging" as a standing effect, and the engine asks whoever rolls whether it
// holds, with one tap, on the card a roll waits on (the after-roll card Lucky
// uses), only where it can change what happens (src/lib/srd/
// situational-bonus.ts). An AC bonus is asked on the hit, as Shield is, and
// costs no reaction (src/lib/dm/situational-ac.ts).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call } from "./lib/enforce-campaign.mjs";

const { test, finish } = suite("test-enforce-situational-bonus");
const world = await openWorld({ campaign: { maxPlayers: 16 } });
const kit = await combatKit(world);
const homebrew = await world.route("homebrew");
const afterRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/after-roll");
const { listOpenPendingRolls, getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { forgetTableUses } = await import("../src/lib/db/table-uses.ts");
const { heldSituational, checkSituational, SITUATIONAL_AC } = await import("../src/lib/srd/situational-bonus.ts");
const { afterAttackOptions, afterRollOptions } = await import("../src/lib/dm/after-roll-logic.ts");

async function brew(kind, name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind, name, data }) }));
  forgetTableUses();
  return { status: response.status, body: await response.json() };
}

const CHARGE = { kind: "situational", applies: "attack", amount: "2", when: "you moved 20 feet straight toward the target" };
const NERVE = { kind: "situational", applies: "save", amount: "1d4", when: "an ally stands within 5 feet of you" };
const GUARD = { kind: "situational", applies: "ac", amount: "2", when: "you can see the creature attacking you" };
const BRUTE = { kind: "situational", applies: "damage", amount: "3", when: "the target is prone" };

await test("The workshop keeps a feat's situational bonuses, and drops one it cannot read.", async () => {
  const made = await brew("feat", "Shieldwall Drill", { desc: "Drilled to hold the line.", prerequisite: "", effects: [CHARGE, NERVE, GUARD, BRUTE, { kind: "situational", applies: "ac", amount: "1d4", when: "never" }] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.deepEqual(made.body.entry.data.effects, [CHARGE, NERVE, GUARD, BRUTE], "an AC bonus in dice was kept");
  assert.equal(checkSituational({ ...CHARGE, amount: "20" }), null);
  assert.equal(checkSituational({ ...CHARGE, when: "" }), null);
});

const hero = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 16, dex: 12 }, proficiencies: TRAINED, feats: ["Shieldwall Drill"], equipment: [{ name: "Longsword", qty: 1 }] });
const { rollExpression } = await import("../src/lib/dice.ts");
// A thrown 1d20+6 whose d20 shows `natural`.
const roll = (total, natural = total - 6) => {
  world.dice(natural);
  const out = rollExpression("1d20+6");
  world.clearDice();
  return out;
};

await test("Its holder holds the four, and a miss the +2 can carry is asked on the card; one it cannot reach is not.", () => {
  const sheet = world.sheet(hero.id);
  assert.deepEqual(heldSituational(sheet).map((entry) => entry.bonus.applies).sort(), ["ac", "attack", "damage", "save"]);
  const close = afterAttackOptions(sheet, { outcome: roll(14, 8), ac: 15, critRange: 20 });
  const asked = close.find((option) => option.id === "situational");
  assert.ok(asked, JSON.stringify(close));
  assert.match(asked.label, /you moved 20 feet straight toward the target\? \+2/);
  assert.equal(afterAttackOptions(sheet, { outcome: roll(10, 4), ac: 15, critRange: 20 }).some((option) => option.id === "situational"), false, "a miss by 5 was asked for +2");
  assert.equal(afterAttackOptions(sheet, { outcome: roll(7, 1), ac: 8, critRange: 20 }).some((option) => option.id === "situational"), false, "a natural 1 was asked");
  const hit = afterAttackOptions(sheet, { outcome: roll(18, 12), ac: 15, critRange: 20 });
  assert.ok(hit.some((option) => option.id === "situational_hit" && /the target is prone\? \+3/.test(option.label)), JSON.stringify(hit));
  const save = afterRollOptions(sheet, { kind: "saving_throw", outcome: roll(12, 6), dc: 14 });
  assert.ok(save.some((option) => option.id === "situational" && /\+1d4/.test(option.label)), JSON.stringify(save));
  assert.equal(afterRollOptions(sheet, { kind: "saving_throw", outcome: roll(9, 3), dc: 14 }).some((option) => option.id === "situational"), false, "a save short by 5 was asked for 1d4");
  assert.equal(afterRollOptions(sheet, { kind: "saving_throw", outcome: roll(15, 9), dc: 14 }).length, 0, "a save that succeeds was asked");
});

await test("Played: the attack waits on its card, the tap adds the +2 and the hit lands; the bonus is not asked twice.", async () => {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [hero.id]: 19 } });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { ac: 16, maxHp: 100, currentHp: 100 });
  kit.place(hero.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  world.dice(9);
  const out = await kit.attack(hero.id, enemy.id, { weapon: "Longsword" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const waiting = listOpenPendingRolls(world.campaignId).find((entry) => entry.kind === "attack" && entry.thrown);
  assert.ok(waiting, "the attack did not wait on its card");
  const option = waiting.thrown.options.find((entry) => entry.id === "situational");
  assert.ok(option?.pick, JSON.stringify(waiting.thrown.options));
  world.signIn(world.owner);
  world.dice(4);
  const chosen = await call(afterRoute, "POST", { use: "situational", pick: option.pick }, { campaignId: world.campaignId, pendingRollId: waiting.id });
  world.clearDice();
  assert.equal(chosen.status, 200, JSON.stringify(chosen.json));
  const after = getPendingRoll(waiting.id);
  assert.ok(kit.enemy(enemy.id).currentHp < 100 || after.thrown?.options?.every((entry) => entry.pick !== option.pick), `the +2 did not carry the 15 to 17 (${JSON.stringify(after)})`);
  const again = await call(afterRoute, "POST", { use: "situational", pick: option.pick }, { campaignId: world.campaignId, pendingRollId: waiting.id });
  assert.notEqual(again.status, 200, "the bonus was taken twice");
});

await test("An AC bonus answers a hit it beats, at no reaction; one it cannot beat is refused and changes nothing.", async () => {
  await kit.endFight();
  await kit.fight(1);
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 100 });
  world.patch(hero.id, { ac: 15, acOverride: true, currentHp: 44 });
  kit.freshRound();
  kit.place(hero.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  const key = heldSituational(world.sheet(hero.id)).find((entry) => entry.bonus.applies === "ac").key;
  // A goblin's +4: 12 + 4 = 16 against 15 hits by one.
  world.dice(12, 5);
  const hit = await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: hero.id });
  world.clearDice();
  assert.equal(hit.ok, true, hit.error);
  assert.equal(hit.result.hit, true, JSON.stringify(hit.result));
  const hurt = world.sheet(hero.id).currentHp;
  assert.ok(hurt < 44);
  const out = await world.invoke("use_reaction", { characterId: hero.id, feature: SITUATIONAL_AC, variant: key });
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(hero.id).currentHp, 44, "the blow it turned still landed");
  assert.equal(world.encounter().reactionsUsed.includes(hero.id), false, "a reaction was spent");
  kit.freshRound();
  world.dice(19, 5);
  await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: hero.id });
  world.clearDice();
  const before = world.sheet(hero.id).currentHp;
  const refused = await world.invoke("use_reaction", { characterId: hero.id, feature: SITUATIONAL_AC, variant: key });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /does not turn that hit/);
  assert.equal(world.sheet(hero.id).currentHp, before);
});

world.close();
finish();

// Full hands and casting (cast-rules.ts componentProblem, weaponToStow;
// cast-guard.ts).
//
// Arc run F67: Guidance was refused on the stairs, out of any fight, because
// Tobin "held" a warhammer and a shield: "They must put a weapon away or
// lower the shield first (unequip it on the sheet)". The whole action was
// lost for a round. F81: the same in a fight, where nothing on the card did
// the unequipping. Outside a fight full hands no longer stop a spell; in one
// the caster puts a weapon away with the free object interaction and casts.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { cleric } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-stow-and-cast");
const world = await openWorld();
const kit = await combatKit(world);
const { weaponToStow } = await import("../src/lib/dm/cast-rules.ts");

const ARMED = [
  { name: "Warhammer", qty: 1, equipped: true },
  { name: "Shield", qty: 1, equipped: true },
  { name: "Chain Mail", qty: 1, equipped: true },
];
const tobin = world.addHero(cleric(3, { name: "Tobin", proficiencies: TRAINED, equipment: ARMED, spellcasting: { cantrips: ["Guidance", "Sacred Flame"], prepared: ["Bless", "Detect Magic"] } }));
const pip = world.addHero({ name: "Pip", class: "rogue", level: 3, maxHp: 24, proficiencies: TRAINED });
const held = () => world.sheet(tobin.id).equipment.filter((item) => item.equipped).map((item) => item.name);
const rearm = () => world.patch(tobin.id, { equipment: ARMED });

await test("which weapon goes away: the weapon beside a shield, the second of two, none with a hand free", () => {
  assert.equal(weaponToStow(world.sheet(tobin.id))?.name, "Warhammer");
  assert.equal(weaponToStow({ ...world.sheet(tobin.id), equipment: [{ name: "Shortsword", qty: 1, equipped: true }, { name: "Dagger", qty: 1, equipped: true }] })?.name, "Dagger");
  assert.equal(weaponToStow({ ...world.sheet(tobin.id), equipment: [{ name: "Warhammer", qty: 1, equipped: true }] }), null);
});

await test("out of a fight, hammer and shield in hand do not stop Guidance, and nothing changes on the sheet", async () => {
  const out = await world.invoke("cast_buff", { characterId: tobin.id, spell: "Guidance", targetCharacterIds: [pip.id] });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.stowed, undefined);
  assert.deepEqual(held(), ["Warhammer", "Shield", "Chain Mail"]);
});

await test("in a fight, on his turn: the hammer goes on the belt with the free object interaction, and the spell is cast", async () => {
  rearm();
  await kit.fight(1, { heroFaces: { [tobin.id]: 19, [pip.id]: 3 }, enemyFace: 1 });
  kit.place(tobin.id, 5, 5);
  kit.place(pip.id, 5, 6);
  const out = await world.invoke("cast_buff", { characterId: tobin.id, spell: "Guidance", targetCharacterIds: [pip.id] });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.stowed ?? "", /Tobin puts Warhammer away to free a hand for the spell: their free object interaction this turn\./, JSON.stringify(out.result).slice(0, 400));
  assert.deepEqual(held(), ["Shield", "Chain Mail"]);
  assert.equal(world.encounter().turnBudget.interaction?.what, "Warhammer");
  assert.ok(world.sheet(pip.id).conditions.includes("guidance"));
  const { listAllMessages } = await import("../src/lib/db/messages.ts");
  assert.ok(listAllMessages(world.campaignId).some((message) => message.authorType === "system" && message.content === "Tobin puts Warhammer away to cast Guidance."), "the table was not told");
});

await test("with the interaction already spent, the hands are full and the cast is refused unspent", async () => {
  await kit.endFight();
  rearm();
  await kit.fight(1, { heroFaces: { [tobin.id]: 19, [pip.id]: 3 }, enemyFace: 1 });
  kit.place(tobin.id, 5, 5);
  kit.place(pip.id, 5, 6);
  kit.giveTurn(tobin.id);
  const encounter = world.encounter();
  const { budgetFor } = await import("../src/lib/dm/turn-budget.ts");
  encounter.turnBudget = { ...budgetFor(encounter, tobin.id, 1), interaction: { what: "a door", weapons: 0 } };
  kit.saveEncounter(encounter);
  const out = await world.invoke("cast_buff", { characterId: tobin.id, spell: "Guidance", targetCharacterIds: [pip.id] });
  assert.equal(out.ok, false);
  assert.match(out.error, /Guidance needs a free hand for its gestures, and both of Tobin's hands are full/);
  assert.deepEqual(held(), ["Warhammer", "Shield", "Chain Mail"]);
  await kit.endFight();
});

await test("a casting held across turns puts the weapon away as it begins, as one finished at once does", async () => {
  rearm();
  await kit.fight(1, { heroFaces: { [tobin.id]: 19, [pip.id]: 3 }, enemyFace: 1 });
  kit.giveTurn(tobin.id);
  kit.freshTurn();
  const out = await world.invoke("use_spell_slot", { characterId: tobin.id, spell: "Detect Magic", ritual: true });
  assert.equal(out.ok, true, out.error);
  assert.ok(out.result.roundsLeft > 0, `the ritual was to be held across turns: ${JSON.stringify(out.result).slice(0, 300)}`);
  assert.match(out.result.stowed ?? "", /Tobin puts Warhammer away to free a hand for the spell/, JSON.stringify(out.result).slice(0, 400));
  assert.deepEqual(held(), ["Shield", "Chain Mail"]);
  assert.equal(world.encounter().turnBudget.interaction?.what, "Warhammer");
  await kit.endFight();
});

finish();

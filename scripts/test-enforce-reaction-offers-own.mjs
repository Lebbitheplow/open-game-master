// Every reaction a character is offered for a hit on themselves is one the
// server takes: scripts/lib/reaction-offers.mjs says what is walked and why.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { getDatabase, holders, kit, set, STATES, table, takeAll, world } from "./lib/reaction-offers.mjs";

const { test, finish } = suite("test-enforce-reaction-offers-own");
const seen = new Map();
const t0 = Date.now();
// The holders with an answer to a hit on themselves: nothing worse than a
// plain blow or arrow gives another one, so the rest are walked once.
const answering = [];
const lap = (what) => process.env.REACTION_OFFERS_DEBUG && console.log(`${Date.now() - t0} ms, ${what}: ${seen.get(what)} taken`);
// The holder is the one hit, by a club beside them and by a bow across the room.
for (const [state, setup] of Object.entries(STATES)) {
  for (const [how, apart, attack] of [["a blow", 1, null], ...(state ? [] : [["an arrow", 12, { name: "Longbow", toHit: 6, damage: "1d8+2", type: "piercing", range: "150/600 ft." }]])]) {
    await test(`Every reaction offered for a hit on oneself is one the server takes: ${how}${state}.`, async () => {
      const refused = [];
      let taken = 0;
      // What a creature can hear, or be charmed by, is Cutting Words' alone.
      const walked = /deafened|charms/.test(state) ? holders.filter(({ who }) => who.subclass === "College of Lore") : state ? answering : holders;
      const enemy = set(apart, setup, true);
      if (attack) kit.setEnemy(enemy.id, { stats: { attacks: [attack], ...(setup.stats ?? {}) } });
      for (const holder of walked) {
        getDatabase().exec("SAVEPOINT blow");
        kit.place(holder.who.id, 1 + apart, 3);
        await table.strike(enemy, holder.who, [18, 4, 4]);
        const took = await takeAll(refused, `${how}${state}`, [holder]);
        if (took && !answering.includes(holder)) answering.push(holder);
        taken += took;
        getDatabase().exec("ROLLBACK TO blow; RELEASE blow");
      }
      seen.set(`${how}${state}`, taken);
      lap(`${how}${state}`);
      assert.deepEqual(refused, []);
    });
  }
}

await test("The walk is not empty: a blow and an arrow are answered, and a sheep has no answer.", async () => {
  assert.ok(seen.get("a blow") >= 12, `only ${seen.get("a blow")} reactions were taken for a holder's own hit`);
  assert.ok(seen.get("an arrow") >= 5, `only ${seen.get("an arrow")} reactions were taken for an arrow`);
  assert.equal(seen.get("a blow, polymorphed"), 0);
});

// ---- the engine's half ----

await test("A rogue who is a sheep has no Uncanny Dodge: the server refuses it, and nothing is spent.", async () => {
  const rogue = holders.find((entry) => entry.label === "Uncanny Dodge").who;
  await table.strike(set(1, STATES[", polymorphed"]), rogue, [18, 4]);
  const out = await world.invoke("use_reaction", { characterId: rogue.id, feature: "Uncanny Dodge" });
  assert.equal(out.ok, false, "a sheep dodged uncannily");
  assert.match(out.error, /Sheep/);
  assert.equal(world.encounter().reactionsUsed.includes(rogue.id), false);
});

finish();

// A Hide refused for being in plain sight names where to go
// (hide-traits.ts hidingSpotsNear).
//
// Arc run F185: Pip's Cunning Action Hide was refused twice with "move out of
// its sight, behind cover or into darkness first"; the GM moved him beside a
// pillar that still left him in view, because nothing said which squares the
// pillar hid. The engine knows the sight lines; the refusal now lists the
// nearest squares out of them.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-hide-spots");
const world = await openWorld();
const kit = await combatKit(world);
const { hidingSpotsNear, hideRefusal } = await import("../src/lib/dm/hide-traits.ts");

const pip = world.addHero({
  name: "Pip", class: "rogue", level: 3, maxHp: 24, proficiencies: { ...TRAINED, skills: ["stealth"] },
  abilities: { str: 8, dex: 16, con: 12, int: 12, wis: 12, cha: 12 },
  equipment: [{ name: "Shortbow", qty: 1 }],
});

// A pillar two squares wide between the rogue's side and the foe; the rogue
// stands clear of it, in view.
async function stage() {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [pip.id]: 19 }, enemyFace: 1 });
  const [foe] = world.enemies();
  kit.openField([[5, 7, "#"], [6, 7, "#"]]);
  kit.place(foe.id, 5, 10);
  kit.place(pip.id, 9, 5);
  return foe;
}
const hide = () => world.invoke("take_action", { characterId: pip.id, action: "hide" });

await test("the refusal names the nearest squares out of every foe's sight", async () => {
  await stage();
  const out = await hide();
  assert.equal(out.ok, false);
  assert.match(out.error, /Pip cannot hide: .+ sees them clearly\. They move out of its sight, behind cover or into darkness first, then hide\. Nearest squares out of every foe's sight: \(\d+,\d+\), \d+ ft away/);
  const spots = hidingSpotsNear(world.encounter().id, pip.id);
  assert.ok(spots.length >= 1 && spots.length <= 3, JSON.stringify(spots));
  assert.ok(spots.every((spot, index) => index === 0 || spot.tiles >= spots[index - 1].tiles), "nearest first");
  for (const spot of spots) {
    assert.ok(out.error.includes(`(${spot.x},${spot.y}), ${spot.tiles * 5} ft away`), out.error);
  }
});

await test("standing on a named square, the Hide is no longer refused", async () => {
  await stage();
  const [spot] = hidingSpotsNear(world.encounter().id, pip.id);
  kit.place(pip.id, spot.x, spot.y);
  world.dice(15);
  const out = await hide();
  world.clearDice();
  assert.equal(out.ok, true, out.error);
});

await test("on an open field it says there is none, and the Hand's card keeps the short line", async () => {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [pip.id]: 19 }, enemyFace: 1 });
  const [foe] = world.enemies();
  kit.openField();
  kit.place(foe.id, 5, 10);
  kit.place(pip.id, 9, 5);
  const out = await hide();
  assert.equal(out.ok, false);
  assert.match(out.error, /No square within 30 feet is out of every foe's sight\.$/);
  const card = hideRefusal(world.campaign(), world.encounter().id, world.sheet(pip.id));
  assert.match(card.error, /then hide\.$/);
  await kit.endFight();
});

finish();

// The creatures a spell calls appear where its caster calls them (arc run
// 2026-12-28, G117): "two dire wolves shoulder out of the fog on either side
// of Sarn" put both beside the druid, nine squares off, and the story told
// them at his side.
//
// SRD 5.1, Conjure Animals: the creatures "appear in unoccupied spaces that
// you can see within range"; Range: 60 feet.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { board, holdTurn, tokenOf } from "./lib/enforce-zones.mjs";

const { test, finish } = suite("test-enforce-summon-place");
const { tilesApart } = await import("../src/lib/dm/board-reach.ts");
const { placeSaid } = await import("../src/lib/dm/summon-place-logic.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");

const WREN = { name: "Wren", class: "druid", level: 6, maxHp: 40, spellcasting: { ability: "wis", slots: { 3: { max: 3, used: 0 } }, known: [], prepared: ["Conjure Animals"], cantrips: [] } };
const SARN = { name: "Sarnivax", class: "paladin", level: 6, maxHp: 60 };
const AT = { 0: { x: 16, y: 5 }, 1: { x: 6, y: 5 }, e0: { x: 5, y: 5 } };
const REASON = "Wren drives her staff into the glass and calls two dire wolves out of the fog to flank the soldier Sarnivax is fighting";
const LINE = "Wren drives her staff at the ground and calls: two dire wolves shoulder out of the fog on either side of Sarn, and go for the soldier he is fighting.";
const call = (world, args) => world.invoke("cast_buff", { spell: "Conjure Animals", level: 3, variant: "dire wolf", count: 2, ...args });
const apart = (world, a, b) => tilesApart(tokenOf(world, a), tokenOf(world, b));

async function table(at = AT) {
  const kit = await board([WREN, SARN], at, { count: 1 });
  holdTurn(kit.world, kit.sheets[0].id);
  return { ...kit, wren: kit.sheets[0], sarn: kit.sheets[1], foe: kit.enemies[0] };
}

await test("The run's own call sets the two wolves beside Sarnivax, one on each side of him, and the answer says where they stand.", async () => {
  const { world, wren, sarn, foe } = await table();
  const out = await call(world, { characterId: wren.id, reason: REASON });
  assert.equal(out.ok, true, out.error);
  const wolves = out.result.summoned;
  assert.equal(wolves.length, 2);
  for (const wolf of wolves) {
    assert.equal(apart(world, wolf.characterId, sarn.id), 1, `${wolf.name} is not beside him`);
    assert.equal(apart(world, wolf.characterId, foe.id), 1, `${wolf.name} cannot bite his foe`);
    const token = tokenOf(world, wolf.characterId);
    assert.equal(wolf.at, `${token.x},${token.y}`);
    assert.match(wolf.beside, /Sarnivax/);
  }
  const [one, two] = wolves.map((wolf) => tokenOf(world, wolf.characterId).y);
  assert.ok(Math.min(one, two) < 5 && Math.max(one, two) > 5, `both on one side: rows ${one} and ${two}`);
  world.close();
});

await test("With no reason sent, the player's own line places them: Sarn is Sarnivax.", async () => {
  const { world, wren, sarn } = await table();
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "player", userId: wren.userId, characterId: wren.id, content: LINE });
  const out = await call(world, { characterId: wren.id });
  assert.equal(out.ok, true, out.error);
  for (const wolf of out.result.summoned) {
    assert.equal(apart(world, wolf.characterId, sarn.id), 1);
  }
  world.close();
});

await test("A creature or a square the call names outranks the words, and nobody named leaves them beside their caster.", async () => {
  for (const [args, near] of [[{ targetEnemyId: "foe" }, "foe"], [{ targetCharacterIds: ["sarn"] }, "sarn"], [{ atX: 12, atY: 7 }, null], [{}, "wren"]]) {
    const kit = await table();
    const { world } = kit;
    const named = JSON.parse(JSON.stringify(args).replace('"foe"', `"${kit.foe.id}"`).replace('"sarn"', `"${kit.sarn.id}"`));
    const out = await call(world, { characterId: kit.wren.id, count: 1, reason: near === "wren" ? "calls a wolf" : `beside ${near === "sarn" ? "herself" : "Sarnivax"}`, ...named });
    assert.equal(out.ok, true, out.error);
    const [wolf] = out.result.summoned;
    if (near) {
      assert.equal(apart(world, wolf.characterId, kit[near].id), 1, `not beside ${near}`);
    } else {
      assert.equal(wolf.at, "12,7");
    }
    world.close();
  }
});

await test("Past the spell's range they come as near as it reaches.", async () => {
  const { world, wren, sarn } = await table({ 0: { x: 22, y: 5 }, 1: { x: 6, y: 5 }, e0: { x: 5, y: 5 } });
  const out = await call(world, { characterId: wren.id, reason: REASON });
  assert.equal(out.ok, true, out.error);
  for (const wolf of out.result.summoned) {
    assert.equal(apart(world, wolf.characterId, wren.id), 12, "not at the edge of 60 feet");
    assert.ok(apart(world, wolf.characterId, sarn.id) > 1);
  }
  world.close();
});

await test("Only words about the casting place them.", () => {
  const fighters = [{ ref: "s", name: "Sarnivax" }, { ref: "i", name: "Isk" }, { ref: "g", name: "Glass Soldier" }];
  const said = (line, reason = "") => placeSaid(reason, [line], "Conjure Animals", ["Dire Wolf"], fighters)?.ref ?? null;
  assert.equal(said(LINE), "s");
  assert.equal(said("Isk keeps to the shadows. Wren calls two dire wolves out of the fog."), null);
  assert.equal(said("I cast Conjure Animals next to the glass soldier."), "g");
  assert.equal(said("", REASON), "s");
  // A short piece two of them share is neither's.
  assert.equal(placeSaid("wolves beside Sarn", [], "Conjure Animals", ["Wolf"], [...fighters, { ref: "t", name: "Sarnath" }]), null);
});

finish();

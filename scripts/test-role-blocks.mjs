// A person of the story with no stat block has their role's, where the bestiary
// has one of exactly that name, and a commoner's where it has not. With the
// books installed the bestiary's wider search answered too: a clerk was rolled,
// slept and fought as a Kobold Spellclerk, a merchant as a Merchant Captain of
// the sixth challenge (found beside epic run 2027-01-01, #21).
//
// A small pack built with the importer's own schema, so it runs without one.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";

const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-role-blocks-"));
const pack = path.join(packDir, "open5e.sqlite");
{
  const importer = fs.readFileSync(path.join(import.meta.dirname, "import-open5e.mjs"), "utf8");
  const schema = /db\.exec\(`(\s*CREATE TABLE spells[\s\S]*?)`\);/.exec(importer)?.[1];
  assert.ok(schema, "the importer's schema is found");
  const db = new Database(pack);
  db.exec(schema);
  const row = db.prepare(`INSERT INTO monsters (slug, name, document_slug, cr, type, data_json) VALUES (?, ?, ?, ?, 'humanoid', ?)`);
  const monster = (slug, name, cr, hp) =>
    row.run(slug, name, "wotc-srd", cr, JSON.stringify({ name, armor_class: 12, hit_points: hp, hit_dice: "2d6", strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, challenge_rating: String(cr), cr, type: "humanoid", actions: [{ name: "Club", desc: "Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d4) bludgeoning damage." }] }));
  monster("commoner", "Commoner", 0, 4);
  monster("guard", "Guard", 0.125, 11);
  monster("kobold-spellclerk", "Kobold Spellclerk", 0.5, 21);
  monster("npc:-merchant-captain", "Npc: Merchant Captain", 6, 104);
  db.close();
}
process.env.CONTENT_DB_PATH = pack;

const { suite } = await import("./lib/enforce-harness.mjs");
const { openWorld } = await import("./lib/enforce-world.mjs");
const { removeTempDir } = await import("./lib/remove-temp-dir.mjs");
process.on("exit", () => removeTempDir(packDir));
const { createNpcFromDraft } = await import("../src/lib/db/npcs.ts");
const { normalizeNpcDraft } = await import("../src/lib/npcs/forge.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");
const { trackedOpponent } = await import("../src/lib/dm/tracked-opponent.ts");

const { test, finish } = suite("test-role-blocks");
const world = await openWorld();
world.addHero({ name: "Hedda Karrow" });
await world.invoke("move_party", { name: "Candlewick", description: "A river town.", kind: "town" });
for (const [name, role] of [["Aldous Peen", "clerk"], ["Muriella", "merchant"], ["Bren", "Guard"]]) {
  createNpcFromDraft(world.campaignId, normalizeNpcDraft({ name, role, attitude: "friendly", location: "Candlewick" }).draft);
}

await test("A clerk and a merchant have a commoner's hit points, and a guard a guard's.", () => {
  const hitPoints = (name) => trackedOpponent(world.campaign(), name).stats.maxHp;
  assert.equal(hitPoints("Aldous Peen"), 4);
  assert.equal(hitPoints("Muriella"), 4);
  assert.equal(hitPoints("Bren"), 11);
});

await test("The storyteller's own word for a creature still finds the nearest block.", () => {
  assert.equal(resolveMonster("spellclerk", {}).slug, "kobold-spellclerk");
});

await test("A friendly clerk swept up in a fight stands there as a commoner.", async () => {
  world.say("dm", "Aldous Peen leans at his shutter as the door bursts open.");
  const fight = await world.invoke("start_encounter", { enemies: [{ monster: "guard", name: "Jory Quill" }], summary: "Jory Quill comes through the door at Aldous Peen and the party" });
  assert.equal(fight.ok, true, fight.error);
  const clerk = world.enemies().find((row) => row.displayName === "Aldous Peen");
  assert.ok(clerk, "he is in the fight");
  assert.equal(clerk.maxHp, 4);
});

world.close();
finish();

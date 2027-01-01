// Who a roll names, wherever it is read: the chronicle card (blind or not),
// cinematic mode's toast and chronicle line, the DM's GAME STATE, the beat
// drafts and the post-fight summary. An attack or damage roll names its
// attacker in front and its target in the detail; a roll without an attacker
// (the roll tools, a roll stored before the attacker was recorded) reads as
// it always has, with the sheet it concerns in front.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-roll-labels");
const world = await openWorld();
const { getDatabase } = await import("../src/lib/db/core.ts");
const { insertRoll, listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { listMembers } = await import("../src/lib/db/campaigns.ts");
const { rollExpression } = await import("../src/lib/dice.ts");
const { redactRoll } = await import("../src/lib/dm/viewer.ts");
const { buildGameStateBlock } = await import("../src/lib/dm/prompt.ts");
const { beatSourceLines } = await import("../src/lib/dm/beats.ts");
const { computeEncounterSummary } = await import("../src/lib/dm/encounter-summary.ts");
const { rollCardLabel, rollChronicleLead, rollKindLabel, rollToastLead } = await import("../src/lib/roll-labels.ts");

const { translate } = await import("../src/lib/messages-logic.ts");

// The dictionaries' English, for the worded builders under test.
const enT = (key, vars) => translate("en", key, vars);

const aria = world.addHero({ name: "Aria" });
world.addHero({ name: "Bren" });
world.addHero({ name: "Cora" });
const sera = world.addHero({ name: "Sera", class: "wizard" });
const sheetName = (roll) => (roll.characterId ? world.sheet(roll.characterId)?.name : undefined);

function store(faces, expression, fields) {
  world.dice(...faces);
  const result = rollExpression(expression);
  world.clearDice();
  return insertRoll({ campaignId: world.campaignId, requestedBy: "dm", result, ...fields });
}

const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });
const goblin = { kind: "enemy", id: "enemy-goblin", name: "Goblin" };
const wizard = { kind: "enemy", id: "enemy-wizard", name: "Wizard" };
const shaman = { kind: "enemy", id: "enemy-shaman", name: "Shaman" };
const wolf = { kind: "pet", id: aria.id, name: "Wolf" };

// The eight pinned rolls, with characterId as the engine stores it: the PC
// the roll concerns (the target of an enemy's blow), null for an area.
const eight = [
  store([12], "1d20+5", { characterId: aria.id, kind: "attack", detail: "Longsword vs Goblin", attacker: asSheet(aria) }),
  store([6], "1d8+3", { characterId: aria.id, kind: "damage", detail: "Longsword vs Goblin", attacker: asSheet(aria) }),
  store([20], "1d20+4", { characterId: aria.id, kind: "attack", detail: "Club vs Aria", attacker: goblin }),
  store([5], "1d6+2", { characterId: aria.id, kind: "damage", detail: "Club vs Aria", attacker: goblin }),
  store([3, 4, 5, 6, 2, 1, 3, 4], "8d6", { characterId: null, kind: "damage", detail: "Fireball on Goblin 1, Goblin 2", attacker: asSheet(sera) }),
  store([6, 6, 6, 6, 6, 6, 6, 6], "8d6", { characterId: null, kind: "damage", detail: "Fireball on Aria, Bren, Cora", attacker: wizard }),
  store([20], "1d20+4", { characterId: aria.id, kind: "attack", detail: "Bite vs Goblin", attacker: wolf }),
  store([7], "1d8", { characterId: aria.id, kind: "damage", detail: "Sacred Flame vs Aria", attacker: shaman }),
];

await test("The chronicle card puts the attacker in front and names each creature once.", () => {
  assert.deepEqual(eight.map((roll) => rollCardLabel(enT, roll, sheetName(roll))), [
    "Aria · Attack roll (Longsword vs Goblin)",
    "Aria · Damage (Longsword vs Goblin)",
    "Goblin · Attack roll (Club vs Aria)",
    "Goblin · Damage (Club vs Aria)",
    "Sera · Damage (Fireball on Goblin 1, Goblin 2)",
    "Wizard · Damage (Fireball on Aria, Bren, Cora)",
    "Wolf · Attack roll (Bite vs Goblin)",
    "Shaman · Damage (Sacred Flame vs Aria)",
  ]);
});

await test("A blind roll keeps the names and loses the numbers.", () => {
  const blind = redactRoll(eight[2]);
  assert.equal(blind.total, null);
  assert.equal(blind.breakdown, null);
  assert.deepEqual(blind.attacker, goblin);
  assert.equal(rollCardLabel(enT, blind, sheetName(blind)), "Goblin · Attack roll (Club vs Aria)");
});

await test("Cinematic mode's toast and chronicle line name the attacker the same way.", () => {
  const leads = [
    "Aria · Longsword vs Goblin",
    "Aria · Longsword vs Goblin",
    "Goblin · Club vs Aria",
    "Goblin · Club vs Aria",
    "Sera · Fireball on Goblin 1, Goblin 2",
    "Wizard · Fireball on Aria, Bren, Cora",
    "Wolf · Bite vs Goblin",
    "Shaman · Sacred Flame vs Aria",
  ];
  assert.deepEqual(eight.map((roll) => rollToastLead(enT, roll, sheetName(roll))), leads);
  assert.deepEqual(eight.map((roll) => rollChronicleLead(enT, roll, sheetName(roll))), leads);
});

const gameState = (rolls) =>
  buildGameStateBlock({ campaign: world.campaign(), members: listMembers(world.campaignId), sheets: world.sheets(), recentRolls: rolls, storySummary: "" })
    .split("\n")
    .filter((line) => / rolled -?\d+/.test(line));

await test("The DM's GAME STATE names the attacker as the roller.", () => {
  // The block shows the last five rolls, so the eight go in two reads.
  assert.deepEqual([...gameState(eight.slice(0, 4)), ...gameState(eight.slice(4))], [
    "- Aria: attack (Longsword vs Goblin) rolled 17",
    "- Aria: damage (Longsword vs Goblin) rolled 9",
    "- Goblin: attack (Club vs Aria) rolled 24 (natural 20)",
    "- Goblin: damage (Club vs Aria) rolled 7",
    "- Sera: damage (Fireball on Goblin 1, Goblin 2) rolled 28",
    "- Wizard: damage (Fireball on Aria, Bren, Cora) rolled 48",
    "- Wolf: attack (Bite vs Goblin) rolled 24 (natural 20)",
    "- Shaman: damage (Sacred Flame vs Aria) rolled 7",
  ]);
});

await test("The beat drafts name the attacker as the roller.", () => {
  const lines = beatSourceLines(world.campaignId, "").map((line) => line.text).filter((text) => text.startsWith("Roll:"));
  assert.deepEqual(lines, [
    "Roll: Aria rolled Longsword vs Goblin for 17.",
    "Roll: Aria rolled Longsword vs Goblin for 9.",
    "Roll: Goblin rolled Club vs Aria for 24.",
    "Roll: Goblin rolled Club vs Aria for 7.",
    "Roll: Sera rolled Fireball on Goblin 1, Goblin 2 for 28.",
    "Roll: Wizard rolled Fireball on Aria, Bren, Cora for 48.",
    "Roll: Wolf rolled Bite vs Goblin for 24.",
    "Roll: Shaman rolled Sacred Flame vs Aria for 7.",
  ]);
});

// A combat roll stored with no attacker: the row a roll tool writes, and the
// row every roll stored before the column has (NULL).
const legacy = store([20], "1d20+4", { characterId: aria.id, kind: "attack", detail: "Goblin: Club", attacker: null });
const check = store([11], "1d20+2", { characterId: aria.id, kind: "skill_check", detail: "Aria: Perception" });

await test("A roll without an attacker reads exactly as it did before.", () => {
  const raw = getDatabase().prepare("SELECT attacker_json FROM rolls WHERE id = ?").get(legacy.id);
  assert.equal(raw.attacker_json, null);
  assert.equal(listRecentRolls(world.campaignId, 1)[0].attacker, null);
  assert.equal(rollCardLabel(enT, legacy, "Aria"), "Aria · Attack roll (Goblin: Club)");
  assert.equal(rollToastLead(enT, legacy, "Aria"), "Aria · Goblin: Club");
  assert.equal(rollChronicleLead(enT, legacy, "Aria"), "Goblin: Club");
  assert.equal(rollCardLabel(enT, check, "Aria"), "Aria · Skill check (Aria: Perception)");
  assert.equal(rollChronicleLead(enT, { ...check, detail: "" }, "Aria"), "Aria · Skill check");
  // One table names a roll kind, on the cards and in cinematic mode alike.
  assert.equal(rollChronicleLead(enT, { ...legacy, detail: "" }, "Aria"), "Aria · Attack roll");
  assert.equal(rollToastLead(enT, { ...check, characterId: null, detail: "" }, undefined), "The GM · Skill check");
  assert.deepEqual(gameState([legacy, check]), ["- Aria: attack (Goblin: Club) rolled 24 (natural 20)", "- Aria: skill check (Aria: Perception) rolled 13"]);
  const beats = beatSourceLines(world.campaignId, "").map((line) => line.text).filter((text) => text.startsWith("Roll:"));
  assert.deepEqual(beats.slice(-2), ["Roll: Aria rolled Goblin: Club for 24.", "Roll: Aria rolled Aria: Perception for 13."]);
});

await test("The post-fight summary credits a natural 20 to the PC who rolled it, and damage dealt is unchanged.", () => {
  const rolls = [
    ...eight.map((roll) => ({ characterId: roll.characterId, attacker: roll.attacker, kind: roll.kind, total: roll.total, applied: roll.applied, crit: roll.breakdown.crit ?? null })),
    // Aria's own natural 20 and her applied damage.
    { characterId: aria.id, attacker: asSheet(aria), kind: "attack", total: 25, crit: "nat20" },
    { characterId: aria.id, attacker: asSheet(aria), kind: "damage", total: 11, applied: true, targetEnemyId: "goblin", crit: null },
    // A roll with no attacker is the characterId sheet's, as before.
    { characterId: sera.id, kind: "attack", total: 1, crit: "nat1" },
  ];
  const summary = computeEncounterSummary({
    outcome: "victory", rounds: 2, startedAt: "2026-10-01T10:00:00.000Z", endedAt: "2026-10-01T10:05:00.000Z",
    enemies: [{ status: "dead" }], sheets: world.sheets().map((sheet) => ({ id: sheet.id, name: sheet.name })), rolls, audits: [],
  });
  const line = (sheet) => summary.fighters.find((fighter) => fighter.characterId === sheet.id);
  // The goblin's and the wolf's natural 20s are not Aria's.
  assert.equal(line(aria).nat20s, 1);
  assert.equal(line(aria).dealt, 11);
  assert.equal(line(sera).nat1s, 1);
  assert.equal(summary.totals.nat20s, 1);
});

// Issue 915, ruling 2: a roll nobody at the table made names its source.
const source = (hazard, name) => ({ kind: "hazard", id: null, name, hazard });
const sourced = [
  store([4, 5], "2d10", { characterId: aria.id, kind: "damage", detail: "2d10 piercing on Aria", attacker: source("trap", "Spiked Pit") }),
  store([2, 2, 2], "3d6", { characterId: aria.id, kind: "damage", detail: "30 ft, 3d6 bludgeoning on Aria", attacker: source("fall", "the fall") }),
  store([20], "1d20+8", { characterId: aria.id, kind: "attack", detail: "Attack vs Aria, AC 16", attacker: source("trap", "Poison Darts") }),
  store([3, 3], "2d6", { characterId: aria.id, kind: "damage", detail: "2d6 fire on Aria", attacker: source("gm", "the GM") }),
];

// The fall and the GM's own dice are stored by a name that sits inside a
// sentence ("the fall"), and are worded in front of a roll by what they are.
await test("A roll nobody at the table made puts its source in front, where it read as the roll of the character it lands on.", () => {
  assert.deepEqual(sourced.map((roll) => rollCardLabel(enT, roll, sheetName(roll))), [
    "Spiked Pit · Damage (2d10 piercing on Aria)",
    "The fall · Damage (30 ft, 3d6 bludgeoning on Aria)",
    "Poison Darts · Attack roll (Attack vs Aria, AC 16)",
    "The GM · Damage (2d6 fire on Aria)",
  ]);
  const leads = [
    "Spiked Pit · 2d10 piercing on Aria",
    "The fall · 30 ft, 3d6 bludgeoning on Aria",
    "Poison Darts · Attack vs Aria, AC 16",
    "The GM · 2d6 fire on Aria",
  ];
  assert.deepEqual(sourced.map((roll) => rollToastLead(enT, roll, sheetName(roll))), leads);
  assert.deepEqual(sourced.map((roll) => rollChronicleLead(enT, roll, sheetName(roll))), leads);
  assert.deepEqual(gameState(sourced), [
    "- Spiked Pit: damage (2d10 piercing on Aria) rolled 9",
    "- The fall: damage (30 ft, 3d6 bludgeoning on Aria) rolled 6",
    "- Poison Darts: attack (Attack vs Aria, AC 16) rolled 28 (natural 20)",
    "- The GM: damage (2d6 fire on Aria) rolled 6",
  ]);
});

await test("No file but roll-sources.ts writes a source out: every other one asks it for one.", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = path.join(import.meta.dirname, "..", "src");
  // The module that builds them, the type that describes them, and two of the same word that are no roll: a visual effect and a homebrew book's shelf of hazards.
  const allowed = new Set(["lib/roll-sources.ts", "lib/db/rolls.ts", "lib/battlemap/fx-plan.ts", "lib/book/book-entry-logic.ts"]);
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.tsx?$/.test(entry.name)) {
        const rel = path.relative(root, full).split(path.sep).join("/");
        if (!allowed.has(rel) && /kind:\s*"hazard"/.test(fs.readFileSync(full, "utf8"))) {
          found.push(rel);
        }
      }
    }
  };
  walk(root);
  assert.deepEqual(found, [], `a source is written out by hand in: ${found.join(", ")}`);
});

await test("The two sources that are never given a name are read in the table's language, by what they are and never by their name; a trap of the engine's own reads by its name there, and one the GM named keeps its name.", async () => {
  await import("../src/lib/i18n/fr-catalog.ts");
  const frT = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
  assert.ok(rollCardLabel(frT, sourced[1], "Aria").startsWith("La chute · "), rollCardLabel(frT, sourced[1], "Aria"));
  assert.ok(rollToastLead(frT, sourced[3], "Aria").startsWith("Le MJ · "), rollToastLead(frT, sourced[3], "Aria"));
  assert.ok(rollChronicleLead(frT, sourced[1], "Aria").startsWith("La chute · "), rollChronicleLead(frT, sourced[1], "Aria"));
  assert.ok(rollCardLabel(frT, sourced[0], "Aria").startsWith("Fosse hérissée de pieux · "), rollCardLabel(frT, sourced[0], "Aria"));
  // A creature, or a hazard the GM named, that happens to be called "The fall" keeps its name.
  assert.ok(rollCardLabel(frT, { ...sourced[1], attacker: { kind: "enemy", id: "e", name: "The fall" } }, "Aria").startsWith("The fall · "));
  assert.ok(rollCardLabel(frT, { ...sourced[1], attacker: source("named", "The fall") }, "Aria").startsWith("The fall · "));
  // And the fall is the fall whatever its stored name says.
  assert.ok(rollCardLabel(frT, { ...sourced[1], attacker: source("fall", "the fall") }, "Aria").startsWith("La chute · "));
  assert.ok(rollCardLabel(enT, { ...sourced[1], attacker: source("fall", "the fall") }, "Aria").startsWith("The fall · "));
  // The GM's own dice for a trap nothing named: a sentence calls it "a trap", and its roll is the GM's.
  assert.ok(rollCardLabel(enT, { ...sourced[3], attacker: source("gm", "a trap") }, "Aria").startsWith("The GM · "));
  assert.ok(rollCardLabel(frT, { ...sourced[3], attacker: source("gm", "a trap") }, "Aria").startsWith("Le MJ · "));
});

await test("The post-fight summary does not give a character a trap's natural 20 against them.", () => {
  const rolls = sourced.map((roll) => ({ characterId: roll.characterId, attacker: roll.attacker, kind: roll.kind, total: roll.total, applied: true, targetEnemyId: null, crit: roll.breakdown.crit ?? null }));
  const summary = computeEncounterSummary({
    outcome: "victory", rounds: 1, startedAt: "2026-10-01T10:00:00.000Z", endedAt: "2026-10-01T10:05:00.000Z",
    enemies: [{ status: "dead" }], sheets: world.sheets().map((sheet) => ({ id: sheet.id, name: sheet.name })), rolls, audits: [],
  });
  const line = summary.fighters.find((fighter) => fighter.characterId === aria.id);
  assert.equal(line.nat20s, 0);
  // Stored with no attacker, as these were, the natural 20 was Aria's.
  const unnamed = computeEncounterSummary({
    outcome: "victory", rounds: 1, startedAt: "2026-10-01T10:00:00.000Z", endedAt: "2026-10-01T10:05:00.000Z",
    enemies: [{ status: "dead" }], sheets: world.sheets().map((sheet) => ({ id: sheet.id, name: sheet.name })), rolls: rolls.map((roll) => ({ ...roll, attacker: null })), audits: [],
  });
  assert.equal(unnamed.fighters.find((fighter) => fighter.characterId === aria.id).nat20s, 1);
});

// Issue #622: the beat drafts read the newest changes, and a fight's rounds
// write a time-only tick for each character every round. The ticks are no
// beat, and they must not crowd the changes that are out of the forty read.
await test("The beat drafts list real changes, never the rounds' time-only ticks, however many came after them.", async () => {
  const { insertSheetAudit } = await import("../src/lib/db/sheet-audit.ts");
  const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
  const write = (kind, delta, reason) =>
    insertSheetAudit({ campaignId: world.campaignId, characterId: aria.id, kind, delta, reason, seq: allocateSeq(world.campaignId) });
  write("apply_damage", { amount: 6 }, "the ogre's club");
  for (let n = 0; n < 60; n += 1) write("condition_clock", { ended: [], added: [] }, "time counted down on their conditions");
  const changes = beatSourceLines(world.campaignId, "").map((line) => line.text).filter((text) => text.startsWith("Change:"));
  assert.ok(changes.includes("Change: Aria, apply_damage (the ogre's club)."), changes.join(" | "));
  assert.ok(!changes.some((text) => text.includes("condition_clock")), changes.join(" | "));
});

world.close();
finish();

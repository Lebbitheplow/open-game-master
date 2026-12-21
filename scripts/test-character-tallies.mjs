// Character tallies (the notes wave, P1): what the record says each
// character did, counted by code (src/lib/tallies-logic.ts), for the whole
// campaign and for each session, the way the after-fight card counts a fight.
//
//   - Damage dealt is damage the server landed on an enemy, by its roller;
//     an enemy's roll, a pet's and a hidden roll count for nobody.
//   - A foe downed is the last landed blow on an enemy that died.
//   - Critical hits are attack rolls on a natural 20; natural 1s are any.
//   - One casting is one spell, however many rolls it made.
//   - Healing goes to the healer the record names: the heal tool now writes
//     who healed, and a heal that names nobody is nobody's.
//   - Sessions are the table's own session events; each tally counts within
//     its session, and a session attended is one in which they did anything.
//   - Every member reads the party's tallies; nobody outside the table does.
import assert from "node:assert/strict";

const { openWorld } = await import("./lib/enforce-world.mjs");
const { suite } = await import("./lib/enforce-harness.mjs");
const { test, finish } = suite("test-character-tallies");

const { countTallies, sessionsFrom, sessionsAttended, tallyLeaders, tallyLine, emptyCounts } = await import("../src/lib/tallies-logic.ts");
const { pluralOf, translate } = await import("../src/lib/messages-logic.ts");

const at = (seconds) => new Date(Date.UTC(2026, 11, 21, 18, 0, seconds)).toISOString();
const roll = (over) => ({ rollerId: "aria", kind: "damage", total: 0, landedOn: null, crit: null, spell: "", at: at(0), open: true, ...over });
const audit = (over) => ({ characterId: "aria", kind: "heal", amount: 0, by: null, spell: "", at: at(0), ...over });
const count = (input) => countTallies({ characterIds: ["aria", "bren"], rolls: [], audits: [], dead: new Set(), ...input });

await test("Damage dealt is what the server landed on an enemy, by whoever rolled it; an enemy's, a pet's and a hidden roll count for nobody", () => {
  const tallies = count({
    rolls: [
      roll({ total: 7, landedOn: "goblin-1" }),
      roll({ total: 5, landedOn: null }),
      roll({ rollerId: null, total: 9, landedOn: "goblin-1" }),
      roll({ total: 11, landedOn: "goblin-2", open: false }),
      roll({ rollerId: "bren", total: 4, landedOn: "goblin-2" }),
    ],
  });
  assert.equal(tallies.get("aria").dealt, 7);
  assert.equal(tallies.get("bren").dealt, 4);
});

await test("A foe downed is the last blow landed on an enemy that died, credited to its roller", () => {
  const tallies = count({
    rolls: [
      roll({ total: 6, landedOn: "goblin-1", at: at(1) }),
      roll({ rollerId: "bren", total: 3, landedOn: "goblin-1", at: at(2) }),
      roll({ total: 8, landedOn: "ogre", at: at(3) }),
    ],
    dead: new Set(["goblin-1"]),
  });
  assert.equal(tallies.get("bren").downed, 1, "the final blow");
  assert.equal(tallies.get("aria").downed, 0, "the ogre still stands");
});

await test("Critical hits are attack rolls on a natural 20; a natural 1 counts on any roll of theirs", () => {
  const tallies = count({
    rolls: [
      roll({ kind: "attack", crit: "nat20" }),
      roll({ kind: "saving_throw", crit: "nat20" }),
      roll({ kind: "skill_check", crit: "nat1" }),
      roll({ kind: "attack", crit: "nat1" }),
      roll({ kind: "attack", crit: "nat20", rollerId: null }),
    ],
  });
  assert.equal(tallies.get("aria").crits, 1);
  assert.equal(tallies.get("aria").nat1s, 2);
});

await test("One casting is one spell: the slot and its dice, or three rays, count once; the next turn's casting counts again", () => {
  const tallies = count({
    rolls: [
      roll({ kind: "attack", spell: "Scorching Ray", at: at(1) }),
      roll({ kind: "attack", spell: "Scorching Ray", at: at(1) }),
      roll({ kind: "attack", spell: "Scorching Ray", at: at(2) }),
      roll({ kind: "attack", spell: "Fire Bolt", at: at(50) }),
      roll({ kind: "damage", spell: "Fire Bolt", at: at(51) }),
      roll({ kind: "attack", spell: "Fire Bolt", at: at(110) }),
    ],
    audits: [audit({ kind: "use_spell_slot", spell: "Scorching Ray", at: at(0) }), audit({ kind: "use_spell_slot", spell: "Bless", characterId: "bren", at: at(5) })],
  });
  assert.equal(tallies.get("aria").spells, 3, "Scorching Ray once, Fire Bolt twice");
  assert.equal(tallies.get("bren").spells, 1);
});

await test("Healing is the healer's when the record names one; damage taken is the sheet's own", () => {
  const tallies = count({
    audits: [
      audit({ characterId: "bren", amount: 9, by: "aria" }),
      audit({ characterId: "aria", amount: 4, by: null }),
      audit({ characterId: "aria", kind: "apply_damage", amount: 12 }),
    ],
  });
  assert.equal(tallies.get("aria").healed, 9);
  assert.equal(tallies.get("bren").healed, 0);
  assert.equal(tallies.get("aria").taken, 12);
});

await test("Sessions come from the table's own session events, and a tally counts within its session", () => {
  assert.deepEqual(sessionsFrom([]), [{ number: 1, from: null, to: null }], "a table that never ended a session is one, still going");
  const sessions = sessionsFrom([
    { type: "session_ended", number: 1, at: at(10) },
    { type: "session_started", number: 2, at: at(20) },
  ]);
  assert.deepEqual(sessions, [
    { number: 1, from: null, to: at(10) },
    { number: 2, from: at(20), to: null },
  ]);
  const rolls = [roll({ total: 5, landedOn: "a", at: at(5) }), roll({ total: 8, landedOn: "b", at: at(30) })];
  assert.equal(count({ rolls, session: sessions[0] }).get("aria").dealt, 5);
  assert.equal(count({ rolls, session: sessions[1] }).get("aria").dealt, 8);
  assert.equal(count({ rolls }).get("aria").dealt, 13);
  const attended = sessionsAttended(sessions, [
    { characterId: "aria", at: at(5) },
    { characterId: "aria", at: at(25) },
    { characterId: "bren", at: at(26) },
    { characterId: "bren", at: at(15) },
  ]);
  assert.deepEqual(attended.get("aria"), [1, 2]);
  assert.deepEqual(attended.get("bren"), [2], "between sessions is no session");
});

await test("A leader is the one clear top; a tie or nobody leads nothing", () => {
  const a = { ...emptyCounts(), dealt: 30, healed: 5 };
  const b = { ...emptyCounts(), dealt: 12, healed: 5 };
  const leaders = tallyLeaders([{ id: "aria", counts: a }, { id: "bren", counts: b }]);
  assert.equal(leaders.dealt, "aria");
  assert.equal(leaders.healed, undefined);
  assert.equal(leaders.crits, undefined);
});

await test("A session in one line, the counts that tell the most first, for a recap", () => {
  const tp = pluralOf((key, vars) => translate("en", key, vars));
  assert.equal(tallyLine(tp, { ...emptyCounts(), dealt: 42, downed: 2, crits: 1 }), "42 damage, 2 foes down, 1 critical hit");
  assert.equal(tallyLine(tp, emptyCounts()), "");
});

// ---- on a real table ----

const world = await openWorld();
const { insertRoll, markRollApplied } = await import("../src/lib/db/rolls.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { campaignTallies, sessionTallies } = await import("../src/lib/tallies.ts");
const { endSession, startSession } = await import("../src/lib/dm/session-hold.ts");

const cleric = world.addHero({ name: "Aria", class: "cleric" });
const fighter = world.addHero({ name: "Bren", class: "fighter" });
const route = await world.route("campaigns/[campaignId]/tallies");
async function read(as) {
  world.signIn({ id: as.id });
  const response = await route.GET(new Request("http://local/"), { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, body: await response.json() };
}

function landed(sheet, total, enemyId) {
  const stored = insertRoll({
    campaignId: world.campaignId,
    characterId: sheet.id,
    requestedBy: "player",
    kind: "damage",
    attacker: { kind: "sheet", id: sheet.id, name: sheet.name },
    result: { expression: "1d8", total, terms: [] },
    detail: "Longsword",
  });
  markRollApplied(stored.id, enemyId);
  return stored;
}

await test("The heal tool writes who healed and what came back, and the healer's tally counts it", async () => {
  world.patch(fighter.id, { currentHp: 10 });
  const healed = await world.invoke("heal", { characterId: fighter.id, amount: 6, casterId: cleric.id, reason: "a healer's kit and a prayer" });
  assert.ok(healed.ok, JSON.stringify(healed));
  const row = getDatabase().prepare(`SELECT delta_json FROM sheet_audit WHERE campaign_id = ? AND kind = 'heal' ORDER BY seq DESC LIMIT 1`).get(world.campaignId);
  const delta = JSON.parse(row.delta_json);
  assert.equal(delta.by, cleric.id, "the healer is on the record");
  assert.equal(delta.restored, 6);
  const view = campaignTallies(world.campaignId);
  const aria = view.characters.find((character) => character.id === cleric.id);
  const bren = view.characters.find((character) => character.id === fighter.id);
  assert.equal(aria.campaign.healed, 6);
  assert.equal(bren.campaign.healed, 0);
});

await test("Damage and final blows land on the roller's tally, for the campaign and for the session they fell in", () => {
  const enemy = "enemy-row-1";
  landed(fighter, 9, enemy);
  const before = campaignTallies(world.campaignId);
  assert.equal(before.session.number, 1);
  assert.equal(before.session.ongoing, true);
  endSession(world.campaignId, { id: world.owner.id, username: "GM" });
  startSession(world.campaignId, { id: world.owner.id, username: "GM" });
  landed(fighter, 5, enemy);
  const view = campaignTallies(world.campaignId);
  const bren = view.characters.find((character) => character.id === fighter.id);
  assert.equal(bren.campaign.dealt, 14);
  assert.equal(bren.session.dealt, 5, "this session's alone");
  assert.equal(view.session.number, 2);
  assert.equal(view.leaders.dealt, fighter.id);
  assert.equal(view.leaders.healed, cleric.id);
  assert.equal(sessionTallies(world.campaignId, 1).find((row) => row.id === fighter.id).counts.dealt, 9, "the recap's seam reads one session");
  assert.deepEqual(sessionTallies(world.campaignId, 9), [], "a session the table never had");
  assert.equal(bren.campaign.sessions, 2, "rolled in both");
});

await test("Every member reads the party's tallies; someone outside the table is refused", async () => {
  const mine = await read(world.owner);
  assert.equal(mine.status, 200);
  assert.equal(mine.body.characters.length, 2);
  const stranger = world.addUser("stranger");
  const refused = await read(stranger);
  assert.ok(refused.status === 403 || refused.status === 404, String(refused.status));
});

finish();

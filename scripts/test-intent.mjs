// Enemy intent, the engine's half (docs/visual-overhaul-plan.md 5.6): the
// likely intent, the declare_intent tool, and above all the redaction in the
// per-viewer map projection. scripts/test-board-intent.mjs holds the client's
// half.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-intent-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { createSheet, listSheets, patchSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { normalizeGameSettings } = await import("../src/lib/schemas/game-settings.ts");
const { createEncounter, insertEnemy, getActiveEncounter, saveEncounter } = await import(
  "../src/lib/db/encounters.ts"
);
const { createBattleMap, insertToken, getTokenByRef, setTokenHidden } = await import(
  "../src/lib/db/battle-maps.ts"
);
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { attackVerbKind, declaredVerbKind, expectedDamage, likelyIntent, projectIntents, rankAims, standingLeader, witsOf, WITS_WORDS } = await import(
  "../src/lib/dm/intent.ts"
);
const { handleDeclareIntent } = await import("../src/lib/dm/intent-tools.ts");
const { visibleIntents } = await import("../src/lib/battlemap/intent.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// ---- the pure half ----

const wightStats = {
  speed: "30 ft.",
  attacks: [
    { name: "Longsword", toHit: 4, damage: "1d8+2", type: "slashing", mode: "melee" },
    { name: "Longbow", toHit: 4, damage: "1d8+2", type: "piercing", mode: "ranged" },
  ],
};

test("an attack's kind is read from its stat block, and a declared verb's from the kind the call names", () => {
  assert.equal(attackVerbKind({ name: "Longsword", toHit: 4, damage: "1d8+2", type: "slashing", mode: "melee" }), "melee");
  assert.equal(attackVerbKind({ name: "Balestra leggera", toHit: 4, damage: "1d8+2", type: "piercing", mode: "ranged" }), "ranged");
  assert.equal(attackVerbKind({ name: "Javelin", toHit: 4, damage: "1d6+2", type: "piercing", mode: "both" }), "ranged");
  assert.equal(attackVerbKind({ name: "Raggio di fuoco", toHit: 5, damage: "2d10", type: "fire", spellAttack: true }), "spell");
  // A block written by hand, with no mode: the engine's own reach reading.
  assert.equal(attackVerbKind({ name: "Light Crossbow", toHit: 4, damage: "1d8+2", type: "piercing" }), "ranged");
  assert.equal(attackVerbKind(null), "other");
  assert.equal(declaredVerbKind("longbow", wightStats.attacks, undefined), "ranged");
  // A verb not on the block is the kind the call names, in any language.
  for (const verb of ["Retreat to the stairs", "Ritirarsi sulle scale", "Reculer vers l'escalier", "Retirarse a la escalera", "Zur Treppe zurückweichen"]) {
    assert.equal(declaredVerbKind(verb, wightStats.attacks, "move"), "move", verb);
    assert.equal(declaredVerbKind(verb, wightStats.attacks, undefined), "other", verb);
  }
  assert.equal(declaredVerbKind("Gloat", wightStats.attacks, undefined), "other");
});

test("expected damage is the average, or nothing when it does not parse", () => {
  assert.equal(expectedDamage("1d8+2"), 7);
  assert.equal(expectedDamage("2d6+3"), 10);
  assert.equal(expectedDamage(""), null);
  assert.equal(expectedDamage("a lot"), null);
});

test("the likely intent picks the nearest living, unhidden player character", () => {
  const actor = { id: "t-wight", x: 5, y: 5 };
  const far = { id: "t-far", x: 9, y: 5 };
  const near = { id: "t-near", x: 6, y: 6 };
  const intent = likelyIntent({ stats: wightStats, conditions: [] }, actor, [far, near]);
  assert.equal(intent.targetTokenId, "t-near");
  assert.equal(intent.verb, "Longsword");
  assert.equal(intent.verbKind, "melee");
  assert.equal(intent.expected, 7);
  assert.equal(intent.source, "likely");
  // The nearest one is down, then hidden: the far one is the mark.
  assert.equal(likelyIntent({ stats: wightStats, conditions: [] }, actor, [far, { ...near, down: true }]).targetTokenId, "t-far");
  assert.equal(likelyIntent({ stats: wightStats, conditions: [] }, actor, [far, { ...near, hidden: true }]).targetTokenId, "t-far");
  // Nobody standing, or nothing to attack with: nothing to say.
  assert.equal(likelyIntent({ stats: wightStats, conditions: [] }, actor, [{ ...near, down: true }]), null);
  assert.equal(likelyIntent({ stats: { speed: "30 ft.", attacks: [] }, conditions: [] }, actor, [near]), null);
});

test("a mark no move could close brings out the bow", () => {
  const intent = likelyIntent({ stats: wightStats, conditions: [] }, { id: "t-wight", x: 0, y: 0 }, [{ id: "t-pc", x: 20, y: 0 }]);
  assert.equal(intent.verb, "Longbow");
  assert.equal(intent.verbKind, "ranged");
});

// Issue #621: the board's guess reads the walk's own count (enemyMoveBudget),
// so a hawk aloft or a goblin that Dashed closes in, and one that has walked
// its speed does not.
test("the walk's own count decides whether a mark is in reach: wings, a Dash, a walk already spent", () => {
  const actor = { id: "t-wight", x: 0, y: 0 };
  const far = [{ id: "t-pc", x: 10, y: 0 }];
  const slow = { ...wightStats, speed: "10 ft." };
  assert.equal(likelyIntent({ stats: slow, conditions: [] }, actor, far).verb, "Longbow");
  assert.equal(likelyIntent({ stats: slow, conditions: [], moveTiles: 12 }, actor, far).verb, "Longsword");
  assert.equal(likelyIntent({ stats: wightStats, conditions: [], moveTiles: 0 }, actor, [{ id: "t-pc", x: 3, y: 0 }]).verb, "Longbow");
});

test("the move a mark needs is the one the creature has: slowed or grappled, the bow comes out sooner", () => {
  // Seven squares off: a 30-foot walk closes it, half of one does not, and
  // a grappled creature walks nowhere.
  const mark = [{ id: "t-pc", x: 7, y: 0 }];
  const actor = { id: "t-wight", x: 0, y: 0 };
  assert.equal(likelyIntent({ stats: wightStats, conditions: [] }, actor, mark).verb, "Longsword");
  assert.equal(likelyIntent({ stats: wightStats, conditions: ["slowed"] }, actor, mark).verb, "Longbow");
  assert.equal(likelyIntent({ stats: wightStats, conditions: ["grappled"] }, { ...actor, x: 5 }, mark).verb, "Longbow");
});

// ---- wits (issue 1501, step 4) ----

const swordOnly = { speed: "30 ft.", attacks: [wightStats.attacks[0]] };
const ids = (ranked) => ranked.map((entry) => entry.id);
const at = (id, x, y, more = {}) => ({ id, at: { x, y }, ...more });

test("the Intelligence on the block sorts a creature into its band, and a standing leader lifts 8 and 9 only", () => {
  for (const [intelligence, led, band] of [
    [1, false, "animal"], [4, false, "animal"], [4, true, "animal"],
    [5, false, "dim"], [7, false, "dim"], [7, true, "dim"],
    [8, false, "dim"], [9, false, "dim"], [8, true, "ordinary"], [9, true, "ordinary"],
    [10, false, "ordinary"], [18, false, "ordinary"],
  ]) {
    assert.equal(witsOf(intelligence, led), band, `Intelligence ${intelligence}, ${led ? "led" : "no leader"}`);
  }
  // No Intelligence on the block: no band, and it goes for the nearest.
  for (const missing of [undefined, null, Number.NaN]) {
    assert.equal(witsOf(missing, true), null);
  }
});

test("a leader lifts its side while it stands, its nerve holds and it can act; a side of equals has none", () => {
  const goblin = (id) => ({ id, cr: 0.25, standing: true, broken: false });
  const boss = { id: "boss", cr: 1, standing: true, broken: false };
  assert.equal(standingLeader([goblin("a"), boss, goblin("b")]), "boss");
  assert.equal(standingLeader([goblin("a"), { ...boss, standing: false }, goblin("b")]), null, "down or fled");
  assert.equal(standingLeader([goblin("a"), { ...boss, broken: true }, goblin("b")]), null, "its nerve broke");
  assert.equal(standingLeader([goblin("a"), { ...boss, helpless: true }, goblin("b")]), null, "stunned or asleep");
  assert.equal(standingLeader([goblin("a"), goblin("b"), goblin("c")]), null, "equals look to nobody");
  assert.equal(standingLeader([boss]), null, "nobody to lead");
  // The next highest does not take over when the leader falls.
  assert.equal(standingLeader([{ ...boss, standing: false }, { id: "second", cr: 0.5, standing: true, broken: false }, goblin("a")]), null);
});

test("every band goes for the nearest: grid distance, then the straight line, then the square", () => {
  // The far one is hurt and in reach: only ordinary sense cares.
  const aims = [at("far", 4, 0, { hp: 3, maxHp: 20 }), at("near", 2, 0, { hp: 20, maxHp: 20 })];
  for (const wits of [undefined, null, "animal", "dim"]) {
    assert.deepEqual(ids(rankAims({ stats: swordOnly, conditions: [], wits }, { x: 0, y: 0 }, aims)), ["near", "far"], String(wits));
  }
  const dim = { stats: swordOnly, conditions: [], wits: "dim" };
  // Two squares off each way: the straight line is shorter along the row.
  assert.deepEqual(ids(rankAims(dim, { x: 0, y: 0 }, [at("diagonal", 2, 2), at("row", 2, 0)])), ["row", "diagonal"]);
  // Mirror images: the square settles it, left before right and up before
  // down, whatever their ids and whatever order they came in. An id is new
  // in every fight, so it would make the same board a coin flip.
  assert.deepEqual(ids(rankAims(dim, { x: 0, y: 0 }, [at("a", 2, 1), at("z", 2, -1)])), ["z", "a"], "up before down");
  assert.deepEqual(ids(rankAims(dim, { x: 0, y: 0 }, [at("z", 2, -1), at("a", 2, 1)])), ["z", "a"]);
  assert.deepEqual(ids(rankAims(dim, { x: 0, y: 0 }, [at("a", 1, 2), at("z", -1, 2)])), ["z", "a"], "left before right");
  // Two on one square, a rider and its mount: the id, so the answer is one.
  assert.deepEqual(ids(rankAims(dim, { x: 0, y: 0 }, [at("b", 2, 1), at("a", 2, 1)])), ["a", "b"]);
  assert.deepEqual(rankAims(dim, { x: 0, y: 0 }, [at("row", 2, 0)]), [{ id: "row", tiles: 2 }]);
  assert.deepEqual(rankAims(dim, { x: 0, y: 0 }, []), []);
});

test("the first of several says why it is first: the nearest, or already hurt; one alone needs no reason", () => {
  const sharp = { stats: swordOnly, conditions: [], wits: "ordinary" };
  const whys = (actor, from, aims) => rankAims(actor, from, aims).map((aim) => aim.why);
  const near = at("near", 3, 0, { hp: 20, maxHp: 20 });
  const cut = at("cut", 5, 0, { hp: 9, maxHp: 20 });
  assert.deepEqual(whys(sharp, { x: 0, y: 0 }, [near, cut]), ["hurt", undefined]);
  assert.deepEqual(whys({ ...sharp, wits: "animal" }, { x: 0, y: 0 }, [near, cut]), ["near", undefined]);
  assert.deepEqual(whys(sharp, { x: 0, y: 0 }, [cut]), [undefined]);
  assert.deepEqual(whys({ ...sharp, wits: "animal" }, null, [{ id: "a", at: null }, { id: "b", at: null }]), [undefined, undefined], "nothing says who is near with no board");
});

test("a creature of ordinary sense finishes the one already hurt that it can reach, the fewest hit points first", () => {
  const sharp = { stats: swordOnly, conditions: [], wits: "ordinary" };
  const near = at("near", 3, 0, { hp: 20, maxHp: 20 });
  const mid = at("mid", 5, 0, { hp: 9, maxHp: 20 });
  const far = at("far", 7, 0, { hp: 4, maxHp: 30 });
  // A walk of six squares and a step: all three are in reach.
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [near, mid, far])), ["far", "near", "mid"], "then the rest, nearest first");
  // Nobody hurt: the nearest, as every creature.
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [mid, near].map((aim) => ({ ...aim, hp: aim.maxHp })))), ["near", "mid"]);
  // As hurt as each other: the nearer.
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [{ ...far, hp: 9 }, mid, near])), ["mid", "near", "far"]);
  // One square past its walk and a step: out of reach of a sword.
  const beyond = at("beyond", 8, 0, { hp: 1, maxHp: 20 });
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [near, beyond])), ["near", "beyond"]);
  assert.deepEqual(ids(rankAims({ ...sharp, moveTiles: 7 }, { x: 0, y: 0 }, [near, beyond])), ["beyond", "near"], "a Dash's walk reaches");
  assert.deepEqual(ids(rankAims({ ...sharp, moveTiles: 0 }, { x: 0, y: 0 }, [near, mid])), ["near", "mid"], "a walk already spent does not");
  // A bow on its block reaches anywhere on the board.
  assert.deepEqual(ids(rankAims({ ...sharp, stats: wightStats }, { x: 0, y: 0 }, [near, beyond])), ["beyond", "near"]);
  // One at 0 hit points is not hurt but down, and nobody's to finish.
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [near, { ...mid, hp: 0 }])), ["near", "mid"]);
});

test("ordinary sense does not leave a creature beside it: with one beside it, it chooses among those beside it", () => {
  const sharp = { stats: wightStats, conditions: [], wits: "ordinary" };
  const beside = at("beside", 1, 1, { hp: 20, maxHp: 20 });
  const hurtFar = at("hurt-far", 4, 0, { hp: 2, maxHp: 20 });
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [hurtFar, beside])), ["beside", "hurt-far"]);
  const hurtBeside = at("hurt-beside", -1, 0, { hp: 11, maxHp: 20 });
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [hurtFar, beside, hurtBeside])), ["hurt-beside", "beside", "hurt-far"]);
});

test("an unseen creature is ranked only when nobody seen is left", () => {
  const dim = { stats: swordOnly, conditions: [], wits: "dim" };
  const nearUnseen = at("near-unseen", 1, 0, { unseen: true });
  assert.deepEqual(ids(rankAims(dim, { x: 0, y: 0 }, [nearUnseen, at("far-seen", 4, 0)])), ["far-seen"]);
  assert.deepEqual(ids(rankAims(dim, { x: 0, y: 0 }, [nearUnseen])), ["near-unseen"]);
  // Nor is an unseen one finished ahead of one that is seen.
  const sharp = { ...dim, wits: "ordinary" };
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [{ ...nearUnseen, hp: 1, maxHp: 20 }, at("far-seen", 4, 0, { hp: 20, maxHp: 20 })])), ["far-seen"]);
});

test("one who keeps out of the fighting is the last choice, however near, hurt or unseen the fighters are", () => {
  const friend = at("friend", 1, 0, { hp: 2, maxHp: 4, aside: true });
  const hero = at("hero", 5, 0, { hp: 20, maxHp: 20 });
  for (const wits of ["animal", "dim", "ordinary"]) {
    const actor = { stats: swordOnly, conditions: [], wits };
    assert.deepEqual(ids(rankAims(actor, { x: 0, y: 0 }, [friend, hero])), ["hero", "friend"], wits);
    assert.deepEqual(ids(rankAims(actor, { x: 0, y: 0 }, [friend])), ["friend"], `${wits}: nobody else is left`);
  }
});

test("with no board the lower armour class goes first, then the order given; ordinary sense still finishes the hurt", () => {
  const dim = { stats: swordOnly, conditions: [], wits: "dim" };
  const tank = { id: "tank", at: null, ac: 19, hp: 5, maxHp: 40 };
  const wizard = { id: "wizard", at: null, ac: 11, hp: 20, maxHp: 20 };
  assert.deepEqual(rankAims(dim, null, [tank, wizard]), [{ id: "wizard", tiles: null }, { id: "tank", tiles: null }]);
  // The same armour class: as they were given, never by the id.
  assert.deepEqual(ids(rankAims(dim, null, [{ ...wizard, id: "z" }, { ...wizard, id: "a" }])), ["z", "a"]);
  // No squares keep anyone out of reach.
  assert.deepEqual(ids(rankAims({ ...dim, wits: "ordinary" }, null, [tank, wizard])), ["tank", "wizard"]);
  // On a board, one with no token comes after everyone who has one, and is in nobody's reach.
  const sharp = { stats: wightStats, conditions: [], wits: "ordinary" };
  assert.deepEqual(ids(rankAims(sharp, { x: 0, y: 0 }, [tank, at("placed", 9, 9, { hp: 20, maxHp: 20 })])), ["placed", "tank"]);
});

test("the badge names the mark its wits pick, with the attack that reaches it", () => {
  const actor = { id: "t-wight", x: 0, y: 0 };
  const near = { id: "t-near", x: 3, y: 0, hp: 20, maxHp: 20 };
  const hurt = { id: "t-hurt", x: 5, y: 0, hp: 6, maxHp: 20 };
  const sharp = likelyIntent({ stats: wightStats, conditions: [], wits: "ordinary" }, actor, [near, hurt]);
  assert.equal(sharp.targetTokenId, "t-hurt");
  assert.equal(sharp.verb, "Longsword");
  for (const wits of [undefined, null, "animal", "dim"]) {
    assert.equal(likelyIntent({ stats: wightStats, conditions: [], wits }, actor, [near, hurt]).targetTokenId, "t-near", String(wits));
  }
  // Too far to close on: it finishes them with the bow.
  const shot = likelyIntent({ stats: wightStats, conditions: [], wits: "ordinary" }, actor, [near, { ...hurt, x: 16 }]);
  assert.equal(shot.targetTokenId, "t-hurt");
  assert.equal(shot.verb, "Longbow");
  // Past the bow as well (a block that prints no range shoots 60 feet).
  assert.equal(likelyIntent({ stats: wightStats, conditions: [], wits: "ordinary" }, actor, [near, { ...hurt, x: 20 }]).targetTokenId, "t-near");
  // A hero its side has not found is passed over, hurt or not.
  assert.equal(likelyIntent({ stats: wightStats, conditions: [], wits: "ordinary" }, actor, [near, { ...hurt, hidden: true }]).targetTokenId, "t-near");
});

test("a creature's marks are those on the other side, and nothing is guessed for an NPC at the party's side", () => {
  const actor = { id: "t-ogre", x: 0, y: 0 };
  const hero = { id: "t-hero", x: 1, y: 0 };
  const goblin = { id: "t-goblin", x: 5, y: 0, side: "foe" };
  // The ogre the party dominates goes for the goblin, not the hero beside it.
  assert.equal(likelyIntent({ stats: wightStats, conditions: [], side: "party" }, actor, [hero, goblin]).targetTokenId, "t-goblin");
  // Fighting for the foes, it goes for the hero and never for its own side.
  assert.equal(likelyIntent({ stats: wightStats, conditions: [] }, actor, [goblin, hero]).targetTokenId, "t-hero");
  assert.equal(likelyIntent({ stats: wightStats, conditions: [] }, actor, [goblin]), null);
  // A creature turned to the party's side is a mark for the foes.
  assert.equal(likelyIntent({ stats: wightStats, conditions: [] }, actor, [{ ...goblin, side: "party" }, { ...hero, x: 8 }]).targetTokenId, "t-goblin");
  assert.equal(likelyIntent({ stats: wightStats, conditions: [], side: "party", waits: true }, actor, [hero, goblin]), null);
});

test("each band has its sentence for the model that plays one monster", () => {
  assert.deepEqual(Object.keys(WITS_WORDS).sort(), ["animal", "dim", "ordinary"]);
  assert.match(WITS_WORDS.animal, /nearest/);
  assert.match(WITS_WORDS.dim, /nearest.*does not coordinate/);
  assert.match(WITS_WORDS.ordinary, /already hurt/);
});

test("the pure projection drops an unseen actor and unnames an unseen mark", () => {
  const base = {
    round: 2,
    declared: { round: 2, byActor: { e1: { verb: "Longsword", verbKind: "melee", targetRef: "pc-2", expected: 9 } } },
    enemies: [
      { id: "e1", stats: wightStats, conditions: [], token: { id: "t-e1", x: 1, y: 1 } },
      { id: "e2", stats: wightStats, conditions: [], token: { id: "t-e2", x: 8, y: 1 } },
    ],
    marks: [
      { id: "t-pc1", refId: "pc-1", x: 2, y: 1 },
      { id: "t-pc2", refId: "pc-2", x: 5, y: 1 },
    ],
    enemyNumbers: false,
  };
  const seen = projectIntents({ ...base, shownTokenIds: new Set(["t-e1", "t-pc1"]) });
  assert.equal(seen.length, 1, "the enemy outside the projection says nothing");
  assert.equal(seen[0].actorTokenId, "t-e1");
  assert.equal(seen[0].targetTokenId, null, "a mark outside the projection is not named");
  assert.ok(!("expected" in seen[0]));
  // Whatever comes out survives the client's own last check.
  assert.equal(visibleIntents(seen, ["t-e1", "t-pc1"], 2).length, 1);
});

// ---- the projection, against a real database ----

const dmUser = createUser("dana", "x");
const alice = createUser("alice", "x");
const campaign = createCampaign(dmUser.id, {
  title: "The Barrow",
  description: "",
  theme: "",
  maxPlayers: 4,
  startingLevel: 3,
  difficulty: "normal",
});

function sheetInput(name) {
  return createSheetSchema.parse({
    name,
    race: "human",
    class: "fighter",
    abilities: { str: 14, dex: 12, con: 13, int: 10, wis: 11, cha: 8 },
    maxHp: 20,
    ac: 16,
    hitDice: { die: "d10", total: 3, spent: 0 },
    proficiencies: { saves: ["str", "con"], skills: [], languages: [], tools: [], armor: [], weapons: [] },
    equipment: [],
    features: [],
  });
}
const vex = createSheet(campaign.id, alice.id, 3, sheetInput("Vex"));
const bram = createSheet(campaign.id, dmUser.id, 3, sheetInput("Bram"));
const sheets = () => listSheets(campaign.id);
const sheetsById = () => new Map(sheets().map((entry) => [entry.id, entry]));

const encounter = createEncounter(campaign.id, "Wights in the barrow", "fight");
const stats = {
  ac: 14,
  maxHp: 45,
  dexMod: 2,
  speed: "30 ft.",
  attacks: wightStats.attacks,
  traits: [],
  resist: "",
  immune: "",
  vulnerable: "",
  conditionImmune: "",
  cr: 3,
  xp: 700,
};
const wight = insertEnemy({
  encounterId: encounter.id,
  campaignId: campaign.id,
  slug: "wight",
  displayName: "Wight",
  initiative: 12,
  stats,
});
const lurker = insertEnemy({
  encounterId: encounter.id,
  campaignId: campaign.id,
  slug: "wight",
  displayName: "Lurking Wight",
  initiative: 8,
  stats,
});

const WIDTH = 10;
const HEIGHT = 5;
const terrain = ["##########", "#........#", "#........#", "#........#", "##########"].join("");
const map = createBattleMap({
  encounterId: encounter.id,
  campaignId: campaign.id,
  width: WIDTH,
  height: HEIGHT,
  terrain,
  ambient: "bright",
  theme: "field",
  lights: [],
  seed: 1,
});
insertToken({ mapId: map.id, campaignId: campaign.id, kind: "pc", refId: vex.id, name: "Vex", x: 1, y: 1 });
insertToken({ mapId: map.id, campaignId: campaign.id, kind: "pc", refId: bram.id, name: "Bram", x: 4, y: 2 });
insertToken({ mapId: map.id, campaignId: campaign.id, kind: "enemy", refId: wight.id, name: "Wight", x: 5, y: 2 });
insertToken({ mapId: map.id, campaignId: campaign.id, kind: "enemy", refId: lurker.id, name: "Lurking Wight", x: 8, y: 3 });
const tokenOf = (refId) => getTokenByRef(map.id, refId);
setTokenHidden(tokenOf(lurker.id).id, true);

const playerView = (options = {}) => buildPlayerMapView(campaign.id, alice.id, options);
const dmView = () => buildPlayerMapView(campaign.id, dmUser.id, { fullVision: true, enemyNumbers: true });

test("a player is shown the likely intent of an enemy they can see, without the number", () => {
  const view = playerView();
  assert.equal(view.intents.length, 1);
  const [intent] = view.intents;
  assert.equal(intent.actorTokenId, tokenOf(wight.id).id);
  assert.equal(intent.targetTokenId, tokenOf(bram.id).id, "Bram stands next to it");
  assert.equal(intent.source, "likely");
  assert.equal(intent.round, 1);
  assert.ok(!("expected" in intent), "no number without enemyNumbers");
});

test("a hidden enemy yields no intent in a player projection, and one in the DM's", () => {
  const hiddenTokenId = tokenOf(lurker.id).id;
  const view = playerView();
  assert.ok(!view.tokens.some((token) => token.id === hiddenTokenId));
  assert.ok(!view.intents.some((intent) => intent.actorTokenId === hiddenTokenId));
  const dm = dmView();
  assert.equal(dm.intents.length, 2);
  assert.ok(dm.intents.some((intent) => intent.actorTokenId === hiddenTokenId));
  assert.ok(dm.intents.every((intent) => intent.expected === 7), "the DM sees the numbers");
});

test("a seat that may see enemy numbers is given the expected damage", () => {
  const [intent] = playerView({ enemyNumbers: true }).intents;
  assert.equal(intent.expected, 7);
});

test("every intent a player receives points only at tokens in their own projection", () => {
  const view = playerView({ enemyNumbers: true });
  const ids = new Set(view.tokens.map((token) => token.id));
  for (const intent of view.intents) {
    assert.ok(ids.has(intent.actorTokenId));
    assert.ok(!intent.targetTokenId || ids.has(intent.targetTokenId));
  }
  assert.deepEqual(visibleIntents(view.intents, ids, view.round), view.intents);
});

test("a declared intent wins over the likely one", () => {
  const result = handleDeclareIntent(
    getCampaignById(campaign.id),
    JSON.stringify({ actor: "Wight", verb: "Longbow", target: "Vex" }),
    sheets(),
    sheetsById(),
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  const [intent] = playerView({ enemyNumbers: true }).intents;
  assert.equal(intent.source, "declared");
  assert.equal(intent.verb, "Longbow");
  assert.equal(intent.verbKind, "ranged");
  assert.equal(intent.targetTokenId, tokenOf(vex.id).id);
  assert.equal(intent.expected, 7, "the named attack's average when the DM gives none");
  assert.ok(!("expected" in playerView().intents[0]));
});

test("a declared mark the viewer's projection does not contain is dropped", () => {
  const bramToken = tokenOf(bram.id);
  setTokenHidden(bramToken.id, true);
  handleDeclareIntent(
    getCampaignById(campaign.id),
    JSON.stringify({ actor: wight.id, verb: "Longsword", target: bram.id, expected: 11 }),
    sheets(),
    sheetsById(),
  );
  const view = playerView();
  assert.ok(!view.tokens.some((token) => token.id === bramToken.id));
  const [intent] = view.intents;
  assert.equal(intent.verb, "Longsword");
  assert.equal(intent.targetTokenId, null);
  const dm = dmView().intents.find((entry) => entry.actorTokenId === tokenOf(wight.id).id);
  assert.equal(dm.targetTokenId, bramToken.id, "the DM still sees the mark");
  assert.equal(dm.expected, 11);
  setTokenHidden(bramToken.id, false);
});

test("declare_intent refuses what it cannot resolve", () => {
  const live = getCampaignById(campaign.id);
  assert.ok(handleDeclareIntent(live, JSON.stringify({ actor: "Nobody", verb: "Bite" }), sheets(), sheetsById()).error);
  assert.ok(handleDeclareIntent(live, JSON.stringify({ actor: "Wight" }), sheets(), sheetsById()).error);
  assert.ok(
    handleDeclareIntent(live, JSON.stringify({ actor: "Wight", verb: "Bite", target: "Nobody" }), sheets(), sheetsById())
      .error,
  );
});

test("a declared intent expires when the round turns", () => {
  const live = getActiveEncounter(campaign.id);
  assert.equal(live.intents.round, 1);
  live.round = 2;
  saveEncounter(live);
  const [intent] = playerView().intents;
  assert.equal(intent.source, "likely");
  assert.equal(intent.verb, "Longsword");
  assert.equal(intent.round, 2);
});

test("a downed character is not the likely mark", () => {
  patchSheet(bram.id, { currentHp: 0 });
  assert.equal(playerView().intents[0].targetTokenId, tokenOf(vex.id).id);
  patchSheet(bram.id, { currentHp: 20 });
});

test("the table setting off yields none, for the DM too", () => {
  assert.equal(normalizeGameSettings({}).enemyIntent, true, "on by default");
  updateGameSettings(campaign.id, { enemyIntent: false });
  assert.deepEqual(playerView().intents, []);
  assert.deepEqual(dmView().intents, []);
});

removeTempDir(dir);
console.log(`\n${passed} passed`);

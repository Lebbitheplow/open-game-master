// The foes a story's plan names have stat blocks (the full campaign run of
// 2026-12-26). The plan named "The Wardenless" and the saga's villain, "The
// Tidefather", and nothing made either a creature: a scouting contest
// against the Wardenless was refused ("No stat block"), the villain was sent
// at challenge 11 and then 9 and refused as too deadly both times, and it
// fought the saga's last fight as a renamed water elemental.
//
// OGM's own rules, pinned here (src/lib/dm/planned-foes-logic.ts):
//   - A name the plan gave a foe (an act's boss, the final boss, an open
//     fight step) is a creature: made by the bestiary's drafter as the kind
//     of thing the plan says it is, at a challenge fitted to the party.
//   - A challenge the GM sends for it is the most it fights at, never a
//     reason to refuse the fight.
//   - The same name makes the same creature, in a contest before the fight
//     and in the fight.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-planned-foes");
const world = await openWorld();
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { applyEncounterCall } = await import("../src/lib/dm/encounter-tools.ts");
const { applyExtraEncounterCall } = await import("../src/lib/dm/encounter-tools-extra.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { handleSetNpc } = await import("../src/lib/dm/social-tools.ts");
const { completeBeat, lengthProfile, parseOpeningActJson, parseSagaPlanJson, sagaWithOpeningAct, applyActDetail, parseActDetailJson } = await import("../src/lib/dm/arc-logic.ts");
const { plannedFoeNamed, plannedFoes, plannedFoeStats } = await import("../src/lib/dm/planned-foes-logic.ts");
const { standInCr } = await import("../src/lib/dm/cast-foes-logic.ts");
const { evaluateEncounter, thresholdsForParty, xpForCr } = await import("../src/lib/srd/encounter-math.ts");

// The run's party at the end of its saga: four heroes of 3rd level.
const heroes = ["Grusha", "Tobin", "Ilvane", "Pip"].map((name) =>
  world.addHero({ name, class: "fighter", level: 3, abilities: { str: 16, dex: 14 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1 }] }),
);
const LEVELS = [3, 3, 3, 3];

const step = (kind, text) => ({ kind, text });
const text = (value) => JSON.stringify(value);
const short = lengthProfile("short");
// The run's saga, in its second act: the Wardenless is this act's boss, the
// Tidefather the final boss, and a fight step stands open on the beat in play.
function saga() {
  let arc = sagaWithOpeningAct(
    parseSagaPlanJson(text({
      title: "The Drowned Bell of Harrowmere",
      premise: "A bell that should be silent has begun to ring beneath the black lake.",
      antagonist: "The Tidefather, a deathless being bound beneath the drowned chapel.",
      actPlan: [
        { title: "Water Walkers", place: "Harrowmere", milestone: "m1", boss: { name: "The Tide-Spawn", detail: "Three animated drowned corpses", kind: "undead" }, allies: [], hooks: [] },
        { title: "The Flooded Quarter", place: "The drowned quarter", milestone: "m2", boss: { name: "The Wardenless", detail: "A skeletal automaton left behind by Osseth's order that patrols the scriptorium" }, allies: [], hooks: [] },
        { title: "The Shattered Chapel", place: "The chapel", milestone: "m3", boss: { name: "The Tidefather", detail: "A vast shape of black water and cold light", kind: "elemental" }, allies: [], hooks: [] },
      ],
      finale: "The party must choose.",
      finaleBoss: { name: "The Tidefather", detail: "A vast shape of black water and cold light", kind: "elemental" },
      cast: [{ name: "Vesh", role: "apprentice", agenda: "finish the rite" }],
      subArcs: [{ name: "The Ferry Job", goal: "g", hook: "h", beats: [] }],
    }), short),
    parseOpeningActJson(text({ beats: [{ text: "one", waypoints: [step("place", "a")] }, { text: "two", waypoints: [step("place", "b")] }], events: [] })),
    short,
  );
  while (arc.beats.some((beat) => beat.status === "active")) {
    arc = completeBeat(arc, arc.beats.findIndex((beat) => beat.status === "active") + 1).arc;
  }
  return applyActDetail(arc, parseActDetailJson(text({
    beats: [
      { text: "The drowned quarter's gates are reached", waypoints: [step("place", "The gate arch"), step("fight", "A water-logged revenant drawn to the weakened ward")] },
      { text: "The flooded scriptorium is searched past the Wardenless", waypoints: [step("place", "The flooded scriptorium"), step("fight", "The Wardenless")] },
    ],
    title: "The Flooded Quarter", milestone: "m2", finale: "f", bossEvent: null, newEvents: [], newCast: [],
  })));
}
setStoryArc(world.campaignId, saga());

function ai(name, args) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  const byId = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const raw = JSON.stringify(args);
  return (
    applyExtraEncounterCall(world.campaign(), turn, name, raw, sheets, byId)?.result ??
    applyEncounterCall(world.campaign(), turn, name, raw, sheets, byId, { realDiceUserIds: new Set(), toolCallId: null }).result
  );
}
// The fight is won and its foes are dead, so the next one by the same name
// is a creature of its own and not a survivor come back (foe-return.ts).
const standing = () => world.enemies().filter((enemy) => enemy.status === "alive");
const endFight = () => {
  for (const enemy of standing()) {
    patchEnemyHp(enemy.id, 0, "dead");
  }
  const out = ai("end_encounter", { outcome: "victory", summary: "the foes fall" });
  assert.equal(out.ok, true, out.error);
};

await test("the plan's foes are known by the names a GM calls them", () => {
  const arc = world.campaign().storyArc;
  assert.deepEqual(plannedFoes(arc).map((foe) => [foe.name, foe.boss, foe.kind ?? null]), [
    ["The Wardenless", true, null],
    ["The Tidefather", true, "elemental"],
    ["A water-logged revenant drawn to the weakened ward", false, null],
  ], "the bosses of acts still to be won, the final boss, and the open fight steps of the act in play; an act already played owes no boss");
  const named = (ref) => plannedFoeNamed(arc, ref, "english")?.name ?? null;
  for (const ref of ["The Tidefather", "Tidefather", "the tidefather", "The Tidefather, Risen"]) {
    assert.equal(named(ref), "The Tidefather", ref);
  }
  assert.equal(named("The Wardenless"), "The Wardenless");
  assert.equal(named("water-logged revenant"), "A water-logged revenant drawn to the weakened ward", "a fight step answers to the name it would be ticked by");
  for (const ref of ["goblin", "The Tide-Spawn", "the", "Warden of the Gate", ""]) {
    assert.equal(named(ref), null, `"${ref}" is nobody the plan is still keeping`);
  }
});

await test("a planned foe is made as the kind of creature the plan says, with every number from its challenge", () => {
  const arc = world.campaign().storyArc;
  const tidefather = plannedFoeNamed(arc, "Tidefather", "english");
  const stats = plannedFoeStats(tidefather, 4, world.campaignId);
  assert.equal(stats.type, "elemental", "the planner's pick");
  assert.equal(stats.cr, 4);
  assert.equal(stats.xp, xpForCr(4), "and worth what a challenge 4 creature is worth");
  assert.ok(stats.attacks.length >= 1 && stats.attacks.every((attack) => attack.type && attack.type !== "untyped"), "its attack deals a real damage type, so a resistance can answer it");
  assert.match(stats.immune, /poison/, "an elemental's own defences");
  assert.ok(stats.traits.some((line) => /^Legendary Resistance/.test(line)), "a boss is made as a boss");
  assert.deepEqual(plannedFoeStats(tidefather, 4, world.campaignId), stats, "the same name makes the same creature");
  assert.notDeepEqual(plannedFoeStats(tidefather, 2, world.campaignId).maxHp, stats.maxHp, "at another challenge, other numbers");

  // No pick from the planner: the plan's own words say what it is.
  const wardenless = plannedFoeStats(plannedFoeNamed(arc, "The Wardenless", "english"), 3, world.campaignId);
  assert.equal(wardenless.type, "construct", "\"a skeletal automaton\": the kind its words name");
  // And words that say nothing make the kind that promises least.
  assert.equal(plannedFoeStats({ name: "The Quiet One", detail: "It waits at the end of the road", boss: true }, 3, world.campaignId).type, "monstrosity");
  // A fight step's foe is no boss.
  const revenant = plannedFoeStats(plannedFoeNamed(arc, "water-logged revenant", "english"), 2, world.campaignId);
  assert.equal(revenant.type, "undead");
  assert.equal(revenant.traits.some((line) => /^Legendary/.test(line)), false);
});

await test("F66: a contest against a planned foe before any fight finds its creature", async () => {
  world.dice(12, 9);
  const out = await world.invoke("request_roll", { characterId: heroes[3].id, kind: "skill_check", skill: "stealth", againstMonster: "The Wardenless", reason: "Pip scouts the patrolled hall" });
  assert.equal(out.error, undefined, `refused in the run: 'No stat block for "The Wardenless"' (${out.error})`);
  // A monster nobody knows and the plan does not name is still refused.
  const stranger = await world.invoke("request_roll", { characterId: heroes[3].id, kind: "skill_check", skill: "stealth", againstMonster: "The Gloomwright", reason: "x" });
  assert.match(stranger.error, /"The Gloomwright" is neither a creature the bestiary knows nor anyone tracked here/);
});

await test("F181, F182: the saga's villain is fielded by its name, whatever challenge the GM guessed for it", () => {
  const fits = standInCr(LEVELS, [], [], 1, "normal");
  // The run's first call: Tidefather at challenge 11, refused as too deadly.
  const guessed = ai("start_encounter", { enemies: [{ monster: "Tidefather", cr: 11 }], summary: "The Tidefather rises" });
  assert.equal(guessed.ok, true, `refused in the run as too deadly (${guessed.error})`);
  const row = standing()[0];
  assert.equal(row.displayName, "The Tidefather", "under the name the plan gave it");
  assert.equal(row.cr, fits, "at the highest challenge this party can fight");
  assert.equal(row.stats.type, "elemental", "as the creature the plan describes, not a renamed stand-in");
  assert.ok(evaluateEncounter(LEVELS, [row.cr], []).adjustedXp < thresholdsForParty(LEVELS).deadly);
  const told = guessed.enemies.find((enemy) => enemy.enemyId === row.id);
  assert.match(told.fitted, new RegExp(`^The story's own foe, made for this fight: challenge ${fits}, fitted to this party \\(challenge 11 would be too deadly for them\\)\\.`));
  endFight();

  // By name alone, with no challenge at all.
  const named = ai("start_encounter", { enemies: [{ monster: "The Tidefather" }], summary: "The Tidefather rises again" });
  assert.equal(named.ok, true, named.error);
  const again = standing()[0];
  assert.equal(again.cr, fits);
  assert.deepEqual(again.stats.attacks, row.stats.attacks, "the same creature as before");
  assert.doesNotMatch(named.enemies.find((enemy) => enemy.enemyId === again.id).fitted, /too deadly/);
  endFight();

  // A challenge below what the party could take is the GM's to choose.
  const weakened = ai("start_encounter", { enemies: [{ monster: "The Tidefather", cr: 1 }], summary: "The Tidefather, half bound" });
  assert.equal(weakened.ok, true, weakened.error);
  assert.equal(standing()[0].cr, 1);
  endFight();
});

await test("a planned foe beside others is rated with them, and a real monster is still itself", () => {
  // The villain with two servants: fitted to what the whole fight can bear.
  const withServants = ai("start_encounter", { enemies: [{ monster: "The Tidefather" }, { monster: "skeleton", count: 2 }], summary: "The Tidefather and its drowned" });
  assert.equal(withServants.ok, true, withServants.error);
  const boss = standing().find((enemy) => enemy.displayName === "The Tidefather");
  assert.ok(boss.cr < standInCr(LEVELS, [], [], 1, "normal"), "weaker than alone, since two skeletons stand beside it");
  assert.ok(evaluateEncounter(LEVELS, standing().map((enemy) => enemy.cr), []).adjustedXp < thresholdsForParty(LEVELS).deadly);
  endFight();

  // A GM who names a real creature for it gets that creature, as before.
  const reskin = ai("start_encounter", { enemies: [{ monster: "skeleton", name: "The Wardenless" }], summary: "The Wardenless wakes" });
  assert.equal(reskin.ok, true, reskin.error);
  const row = standing()[0];
  assert.equal(row.slug, "skeleton");
  assert.equal(reskin.enemies.find((enemy) => enemy.enemyId === row.id).fitted, undefined);
  endFight();

  // A fight step's foe by the GM's own word for it, three of them.
  const revenants = ai("start_encounter", { enemies: [{ monster: "water-logged revenant", count: 2 }], summary: "Revenants at the gate" });
  assert.equal(revenants.ok, true, revenants.error);
  const pair = standing();
  assert.equal(pair.length, 2);
  assert.ok(pair.every((enemy) => enemy.stats.type === "undead"));
  endFight();

  // And a name the plan does not know is still an unknown monster.
  const unknown = ai("start_encounter", { enemies: [{ monster: "The Gloomwright" }], summary: "x" });
  assert.match(unknown.error, /Unknown monster "The Gloomwright"/);
});

await test("a person of the Cast who is the plan's foe fights as the creature the plan describes", () => {
  const out = handleSetNpc(world.campaign(), JSON.stringify({ name: "The Wardenless", attitude: "hostile", gender: "Unknown", trait: "A skeletal automaton" }));
  assert.equal(out.ok, true, out.error);
  const started = ai("start_encounter", { enemies: [{ monster: "The Wardenless" }], summary: "The Wardenless bars the hall" });
  assert.equal(started.ok, true, started.error);
  const row = standing()[0];
  assert.ok(row.npcId, "still the person the Cast knows");
  assert.equal(row.stats.type, "construct", "and no longer a bare block with an untyped strike");
  assert.ok(row.stats.attacks.every((attack) => attack.type !== "untyped"));
  endFight();
});

world.close();
finish();

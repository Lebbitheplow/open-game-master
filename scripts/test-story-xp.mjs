// How much experience the story pays (src/lib/dm/story-xp-logic.ts,
// src/lib/dm/story-xp.ts). From a full short campaign played on 0.50.1 (arc
// run, F50, F51, F177, F179): the server paid a third of a level an act, and
// what levelled the party was the model, with 200 each for a fight the server
// had just paid and 700 each at level 3 one scene after another paid fight.
//
//   - a story award is sized by the heroes' level, and the chapter's story
//     awards have a ceiling too;
//   - a fight is paid once, however the award for it is worded or timed;
//   - an act's end brings every hero to the level the story's pace calls for.
//
// The numbers used here are the run's own, from its sheet log.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-story-xp");
const logic = await import("../src/lib/dm/story-xp-logic.ts");
const { XP_THRESHOLDS, levelForXp } = await import("../src/lib/srd/index.ts");
const { milestoneXp } = await import("../src/lib/srd/encounter-math.ts");

// ---- the rules, pure ----

await test("One deed pays a hero at most what a hard fight is worth at their level, and a chapter's story awards at most a deadly one.", () => {
  assert.deepEqual([1, 2, 3, 5, 10, 20].map(logic.deedCeiling), [75, 150, 225, 750, 1900, 8500]);
  assert.deepEqual([1, 2, 3, 5, 10, 20].map(logic.chapterAllowance), [100, 200, 400, 1100, 2800, 12700]);
});

await test("The run's awards, sized: 700 each at level 3 is 225, 200 each at level 1 is 75, and an award inside the ceiling is left alone.", () => {
  const party = (level, paid = 0) => ["Grusha", "Tobin", "Ilvane", "Pip"].map((name) => ({ name, level, paid }));
  const thrall = logic.sizeStoryAward(700, party(3));
  assert.equal(thrall.xp, 225);
  assert.equal(thrall.held.by, "deed");
  assert.match(logic.sizedAwardNote(700, thrall), /^Paid 225 XP each, not 700: one deed is worth at most what a hard fight is at the hero's level \(225 XP at level 3\)/);
  assert.equal(logic.sizeStoryAward(200, party(1)).xp, 75);
  const fine = logic.sizeStoryAward(60, party(3));
  assert.deepEqual(fine, { xp: 60, held: null });
  assert.equal(logic.sizedAwardNote(60, fine), "");
  // One call pays everyone the same: the hero with the least room sets it.
  const mixed = logic.sizeStoryAward(300, [{ name: "Old Hand", level: 4, paid: 0 }, { name: "New Blood", level: 2, paid: 0 }]);
  assert.equal(mixed.xp, 150);
  assert.equal(mixed.held.hero.name, "New Blood");
});

await test("A chapter's story awards add up to the chapter's allowance and no further.", () => {
  // Level 3: 225 a deed, 400 a chapter. A second deed gets what is left.
  const second = logic.sizeStoryAward(225, [{ name: "Pip", level: 3, paid: 225 }]);
  assert.equal(second.xp, 175);
  assert.equal(second.held.by, "chapter");
  assert.match(logic.sizedAwardNote(225, second), /the last of the story experience this chapter gives a level 3 hero \(400 XP in all\)/);
  const spent = logic.sizeStoryAward(100, [{ name: "Pip", level: 3, paid: 400 }]);
  assert.equal(spent.xp, 0);
  assert.match(logic.sizedAwardNote(100, spent), /^No experience was added: .* Narrate on without an award\.$/);
});

await test("An award's reason that names a foe of a paid fight is that fight's: the run's two awards, and the plain ones.", () => {
  const sailors = ["Drowned Sailor 1", "Drowned Sailor 2", "Drowned Sailor 3"];
  assert.equal(logic.foeNamedIn("The three drowned sailors in the undercroft, and whatever was steering them", sailors), "Drowned Sailor");
  const thrall = ["The thrall in Orsk's face"];
  assert.equal(logic.foeNamedIn("The thrall in Orsk's face is destroyed on the shingle and its anchor is broken.", thrall), "The thrall in Orsk's face");
  assert.equal(logic.foeNamedIn("for binding the Tidefather with Osseth's rite", ["The Tidefather"]), "The Tidefather");
  assert.equal(logic.foeNamedIn("Sieg über die Goblins", ["Goblin 1", "Goblin 2"]), "Goblin");
  assert.equal(logic.foeNamedIn("the Wardenless is no more", ["The Wardenless"]), "The Wardenless");
  assert.equal(logic.foeNamedIn("three orcs dead at the ford", ["Orc 1", "Orc 2", "Orc 3"]), "Orc");
});

await test("An award for a deed is nobody's fight: reasons from the run's own story that must not trip it.", () => {
  const foes = ["Drowned Sailor 1", "Drowned Sailor 2", "Drowned Sailor 3", "The Wardenless", "The Undertow", "The thrall in Orsk's face", "The Tidefather", "Bat 1"];
  for (const reason of [
    "Reading Maerin's journal and learning Osseth's rite",
    "Winning Vesh over at the barred door",
    "Getting Alderman Besskara to own up before the crowd",
    "Laying Orsk to rest",
    "For the sailors' widows: the names carried home",
    "Finding the way down from the bell chamber",
    "Surviving the battle of wits with the Alderman",
    "",
  ]) {
    assert.equal(logic.foeNamedIn(reason, foes), null, reason);
  }
  // No fight, no foe.
  assert.equal(logic.foeNamedIn("The three drowned sailors", []), null);
});

await test("The server's own awards are told from the story's by the reasons it writes.", () => {
  for (const reason of ["encounter victory", "encounter ended: truce", "chapter 3 milestone", "act 2 milestone"]) {
    assert.equal(logic.isStoryAward(reason), false, reason);
  }
  for (const reason of ["The thrall is destroyed", "a milestone in the party's trust", "encounter with the Alderman"]) {
    assert.equal(logic.isStoryAward(reason), true, reason);
  }
});

await test("An act's end brings a hero to the level the pace calls for, one level at a time, and only what is missing.", () => {
  const pay = (hero, startingLevel, actsEnded) => logic.actMilestoneXp(hero, { startingLevel, actsEnded }, XP_THRESHOLDS, levelForXp);
  // The run at the end of act 1, with the server's awards alone: 127 XP.
  assert.equal(pay({ level: 1, xp: 127 }, 1, 1), 173);
  // A party ahead of the pace gets nothing here.
  assert.equal(pay({ level: 2, xp: 327 }, 1, 1), 0);
  // Earned but not yet taken: the experience counts, not the level on the sheet.
  assert.equal(pay({ level: 1, xp: 300 }, 1, 1), 0);
  // An older table far behind the pace (five acts in, still level 2) gains one level, not four.
  assert.equal(pay({ level: 2, xp: 400 }, 1, 5), 500);
  // A table that began at level 5.
  assert.equal(pay({ level: 5, xp: 6500 }, 5, 1), 7500);
  // Nobody passes level 20.
  assert.equal(pay({ level: 20, xp: 355000 }, 1, 30), 0);
  assert.equal(logic.actMilestoneLine(["Grusha", "Tobin", "Ilvane", "Pip"].map((name) => ({ name, level: 3 }))), "The act's end brings Grusha, Tobin, Ilvane and Pip the experience for a new level: you can now take level 3 from your sheet.");
  assert.equal(
    logic.actMilestoneLine([{ name: "Grusha", level: 3 }, { name: "Pip", level: 4 }]),
    "The act's end brings Grusha the experience for a new level: you can now take level 3 from your sheet. The act's end brings Pip the experience for a new level: you can now take level 4 from your sheet.",
  );
  assert.equal(logic.actMilestoneLine([]), "");
});

// The run's eleven chapters and five fights as the server paid them, with the
// model's two stray awards left out, through the new pace.
await test("A short story from level 1 meets its second act at level 2 and its finale at level 3, on the server's awards alone.", () => {
  const acts = [
    [["chapter"], ["chapter"], ["fight", 37], ["chapter"]],
    [["fight", 175], ["chapter"], ["chapter"], ["chapter"], ["fight", 25], ["chapter"]],
    [["chapter"], ["fight", 112], ["chapter"], ["chapter"], ["fight", 450], ["chapter"]],
  ];
  let xp = 0;
  const levelAt = [];
  const old = [];
  let oldXp = 0;
  acts.forEach((act, index) => {
    for (const [kind, amount] of act) {
      xp += kind === "fight" ? amount : milestoneXp(levelForXp(xp), XP_THRESHOLDS);
      oldXp += kind === "fight" ? amount : milestoneXp(levelForXp(oldXp), XP_THRESHOLDS);
    }
    xp += logic.actMilestoneXp({ level: levelForXp(xp), xp }, { startingLevel: 1, actsEnded: index + 1 }, XP_THRESHOLDS, levelForXp);
    levelAt.push(levelForXp(xp));
    old.push(levelForXp(oldXp));
  });
  assert.deepEqual(levelAt, [2, 3, 4], "level 2 after act 1, level 3 for the finale act, level 4 with the saga's end");
  assert.deepEqual(old.slice(0, 2), [1, 2], "without it: level 1 after act 1 and level 2 going into the finale");
});

// ---- at the table ----

const world = await openWorld();
const kit = await combatKit(world);
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { ensureOpenChapter, closeChapterRow, setChapterAct, listChapters } = await import("../src/lib/db/chapters.ts");
const { latestSeq } = await import("../src/lib/db/campaigns.ts");
const { listAuditSince } = await import("../src/lib/db/sheet-audit.ts");
const { awardActMilestone } = await import("../src/lib/dm/story-xp.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");

const hero = world.addHero({ name: "Pip", class: "rogue", level: 3 });
const friend = world.addHero({ name: "Grusha", class: "barbarian", level: 3 });
const both = [hero.id, friend.id];
ensureOpenChapter(world.campaignId);
const xp = (id = hero.id) => world.sheet(id).xp;

function aiTurn() {
  const turn = createDmTurn(world.campaignId, []);
  return (name, args = {}) => invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args });
}
// The open chapter sealed and the next one opened, as a close does.
function nextChapter() {
  const open = ensureOpenChapter(world.campaignId);
  return closeChapterRow(open.id, { title: "", summary: "", highlights: [], seqEnd: Math.max(open.seqStart, latestSeq(world.campaignId)) });
}
// A fight won, its share paid by the server. Returns the share.
async function wonFight() {
  await kit.endFight();
  await kit.fight(2);
  getDatabase().prepare(`UPDATE encounter_enemies SET status = 'dead', current_hp = 0 WHERE id = ?`).run(world.enemies()[0].id);
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(ended.ok, true, ended.error);
  return Number(/(\d+) XP each/.exec(String(ended.result.xpAwarded ?? ""))?.[1] ?? 0);
}

await test("The AI's 700 XP each at level 3 is paid as 225, and its answer says so; nothing is refused and no round is lost.", async () => {
  const before = both.map((id) => xp(id));
  const out = await aiTurn()("party_award", { characterIds: both, xp: 700, reason: "The anchor is broken on the shingle" });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(both.map((id) => xp(id)), before.map((value) => value + 225));
  assert.match(out.result.note, /^Paid 225 XP each, not 700/);
  assert.equal(out.result.awarded, 225);
});

await test("The chapter's story awards stop at its allowance: the next award is the rest, the one after is refused as a limit, and a new chapter pays again.", async () => {
  const before = xp();
  const call = aiTurn();
  const rest = await call("party_award", { characterIds: both, xp: 200, reason: "The crowd turned back from the water" });
  assert.equal(rest.ok, true, rest.error);
  assert.equal(xp(), before + 175, "400 a chapter at level 3, 225 of it paid already");
  assert.match(rest.result.note, /the last of the story experience this chapter gives/);
  const spent = await call("party_award", { characterIds: both, xp: 50, reason: "The ledger read aloud" });
  assert.equal(spent.ok, false);
  assert.equal(spent.refused, "limit", JSON.stringify(spent));
  assert.match(spent.error, /^No experience was added/);
  assert.equal(xp(), before + 175);
  // Gold beside it is still handed out, and the answer says why no experience was.
  const gold = world.sheet(hero.id).gold;
  const purse = await call("party_award", { characterIds: [hero.id], xp: 50, gold: 12, reason: "The Alderman's purse" });
  assert.equal(purse.ok, true, purse.error);
  assert.equal(world.sheet(hero.id).gold, gold + 12);
  assert.equal(xp(), before + 175);
  assert.match(purse.result.note, /^No experience was added/);
  nextChapter();
  const fresh = await aiTurn()("party_award", { characterIds: both, xp: 100, reason: "The names carried home" });
  assert.equal(fresh.ok, true, fresh.error);
  assert.equal(fresh.result.note, undefined, "inside the ceiling nothing is said");
  assert.equal(xp(), before + 275);
});

await test("A fight the server paid is not paid again under its foes' names, in the same turn or a chapter later; a deed that names no foe stands.", async () => {
  nextChapter();
  const share = await wonFight();
  assert.ok(share > 0);
  const before = xp();
  // The run's wording: no fight word, not the share's amount, only the foes.
  const again = await aiTurn()("party_award", { characterIds: both, xp: share + 60, reason: "The two goblins at the ford, and whoever sent them" });
  assert.equal(again.ok, false);
  // Nothing else is in the call, so there is nothing to send again (arc run
  // 2026-12-28: told "retry", the run sent one fight's experience four times).
  assert.equal(again.refused, "rules", JSON.stringify(again));
  assert.equal(again.retry, undefined);
  const { lastFightBlock } = await import("../src/lib/dm/foe-return.ts");
  assert.match(lastFightBlock(world.campaign(), false), /^Fell in the last fight \(GM only; XP paid\): /);
  const withGold = await aiTurn()("party_award", { characterIds: both, xp: share, gold: 5, reason: "The goblins' purse" });
  assert.equal(withGold.retry, true, "its gold is still to give");
  assert.match(again.error, /^The fight with Goblin was already paid by the server as it ended \(\d+ XP each, "encounter victory"\)/);
  assert.match(again.error, /with a reason that names that and not the foe/);
  assert.equal(xp(), before);
  // Later than the old ten minutes, in the next chapter: still the fight's.
  getDatabase().prepare(`UPDATE sheet_audit SET created_at = ? WHERE campaign_id = ? AND reason = 'encounter victory'`).run(new Date(Date.now() - 45 * 60 * 1000).toISOString(), world.campaignId);
  getDatabase().prepare(`UPDATE encounters SET updated_at = ? WHERE campaign_id = ? AND status = 'ended'`).run(new Date(Date.now() - 45 * 60 * 1000).toISOString(), world.campaignId);
  getDatabase().prepare(`UPDATE chapters SET created_at = ? WHERE campaign_id = ? AND status = 'open'`).run(new Date(Date.now() - 50 * 60 * 1000).toISOString(), world.campaignId);
  nextChapter();
  const late = await aiTurn()("party_award", { characterIds: both, xp: 40, reason: "the goblins are dead" });
  assert.equal(late.refused, "rules", JSON.stringify(late));
  assert.equal(xp(), before);
  const deed = await aiTurn()("party_award", { characterIds: both, xp: 40, reason: "The ford is open to the carters again" });
  assert.equal(deed.ok, true, deed.error);
  assert.equal(xp(), before + 40);
  // Two chapters on, the fight is history and its foes' name is free again.
  nextChapter();
  const old = await aiTurn()("party_award", { characterIds: both, xp: 30, reason: "A goblin child returned to its warren" });
  assert.equal(old.ok, true, old.error);
});

await test("A paid fight's experience sent beside a roll is told it is paid, not to send it again once the roll is known.", async () => {
  const model = await fakeModel();
  const table = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(table);
  const tableKit = await combatKit(table);
  const pip = table.addHero({ name: "Pip", class: "rogue", level: 3 });
  ensureOpenChapter(table.campaignId);
  await tableKit.fight(2);
  assert.equal((await table.invoke("end_encounter", { outcome: "victory" })).ok, true);
  const before = table.sheet(pip.id).xp;
  const roll = call("request_roll", { characterIds: [pip.id], kind: "skill", skill: "investigation", dc: 12, reason: "Searching the goblins' packs" });
  const award = call("party_award", { characterIds: [pip.id], xp: 40, reason: "Two goblins beaten at the ford" });
  model.script([reply({ calls: [roll, award] }), reply({ text: "The packs hold string and a heel of bread." })]);
  await model.turn(table, "I search the goblins' packs for anything useful.", pip.id, pip.userId);
  const answers = model.requests.flatMap((request) => request.messages).filter((message) => message.role === "tool" && message.tool_call_id === award.id).map((message) => JSON.parse(message.content));
  assert.ok(answers.length, "the award was answered");
  assert.match(answers[0].error, /already (?:paid|awarded) by the server/);
  assert.equal(answers[0].refused, "rules");
  assert.equal(table.sheet(pip.id).xp, before);
  model.close();
});

await test("A person at the console awards what they mean to: no ceiling, no reading of the reason.", async () => {
  const before = xp();
  const out = await world.invoke("party_award", { characterIds: both, xp: 5000, reason: "the two goblins at the ford" });
  assert.equal(out.ok, true, out.error);
  assert.equal(xp(), before + 5000);
  assert.equal(out.result.note, undefined);
});

await test("An act's end pays each living hero up to the pace, says so at the table, and paid twice pays nothing.", async () => {
  const table = await openWorld();
  const pip = table.addHero({ name: "Pip", class: "rogue", level: 1 });
  const tobin = table.addHero({ name: "Tobin", class: "cleric", level: 1 });
  const ahead = table.addHero({ name: "Ilvane", class: "wizard", level: 1 });
  const fallen = table.addHero({ name: "Grusha", class: "barbarian", level: 1 });
  table.patch(pip.id, { xp: 127 });
  table.patch(tobin.id, { xp: 97 });
  table.patch(ahead.id, { xp: 327 });
  table.patch(fallen.id, { xp: 127, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  const line = awardActMilestone(table.campaignId, 1, 1);
  assert.equal(table.sheet(pip.id).xp, 300);
  assert.equal(table.sheet(tobin.id).xp, 300);
  assert.equal(table.sheet(ahead.id).xp, 327, "ahead of the pace: nothing more");
  assert.equal(table.sheet(fallen.id).xp, 127, "the dead earn nothing");
  assert.match(line, /^The act's end brings (Pip and Tobin|Tobin and Pip) the experience for a new level: you can now take level 2 from your sheet\.$/);
  const rows = listAuditSince(table.campaignId, new Date(Date.now() - 60_000).toISOString()).filter((entry) => entry.reason === "act 1 milestone");
  assert.deepEqual(rows.map((entry) => entry.delta.amount).sort((a, b) => a - b), [173, 203]);
  assert.equal(awardActMilestone(table.campaignId, 1, 1), null, "a second call finds nothing missing");
  assert.equal(table.sheet(pip.id).xp, 300);
  // The second act of a sequel saga counts the first saga's acts before it.
  const open = ensureOpenChapter(table.campaignId);
  setChapterAct(open.id, 1, 1);
  const { opened } = closeChapterRow(open.id, { title: "", summary: "", highlights: [], seqEnd: 1, act: 1, saga: 1 });
  setChapterAct(opened.id, 1, 2);
  assert.equal(listChapters(table.campaignId).length, 2);
  table.patch(pip.id, { xp: 900 });
  awardActMilestone(table.campaignId, 1, 2);
  assert.equal(table.sheet(pip.id).xp, 900, "two acts ended in all: level 3 is the pace, and Pip is there");
  awardActMilestone(table.campaignId, 2, 2);
  assert.equal(table.sheet(pip.id).xp, 2700, "three acts ended: level 4");
});

await test("At a table a person runs the act's end pays nothing: the Game Master awards experience themselves.", async () => {
  const table = await openWorld();
  const campaigns = await import("../src/lib/db/campaigns.ts");
  campaigns.setDmMode(table.campaignId, "human", table.owner.id);
  const player = table.addUser("player");
  const bram = table.addHero({ name: "Bram", level: 1, user: player });
  assert.equal(awardActMilestone(table.campaignId, 1, 1), null);
  assert.equal(table.sheet(bram.id).xp, 0);
});

await test("A paladin's steed takes no experience, no level and no share: a won fight, a deed, a purse and an act's end are the heroes' alone.", async () => {
  const { summonsOf } = await import("../src/lib/dm/summon-store.ts");
  const table = await openWorld();
  const riders = await combatKit(table);
  const ode = table.addHero({ name: "Ode", class: "paladin", level: 5, maxHp: 44, abilities: { cha: 16 }, spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Find Steed"], cantrips: [] } });
  const isk = table.addHero({ name: "Isk", class: "rogue", level: 5 });
  const cast = await table.invoke("cast_buff", { casterId: ode.id, characterId: ode.id, spell: "Find Steed", variant: "warhorse" });
  assert.equal(cast.ok, true, cast.error);
  const [vigil] = summonsOf(table.campaignId, ode.id, "Find Steed");
  const heroes = [ode.id, isk.id];
  const all = [...heroes, vigil.id];
  const before = () => all.map((id) => table.sheet(id).xp);
  // Two heroes share what the fight was worth, not three.
  await riders.fight(2);
  const worth = table.enemies().reduce((sum, enemy) => sum + enemy.xp, 0);
  const start = before();
  assert.equal((await table.invoke("end_encounter", { outcome: "victory" })).ok, true);
  assert.deepEqual(before(), [start[0] + Math.floor(worth / 2), start[1] + Math.floor(worth / 2), start[2]]);
  // A deed and a purse that name the steed go to the heroes, and say so.
  const purse = () => heroes.map((id) => table.sheet(id).gold);
  const [then, held] = [before(), purse()];
  const award = await table.invoke("party_award", { characterIds: all, xp: 9000, gold: 30, reason: "the ford is open again" });
  assert.equal(award.ok, true, award.error);
  assert.deepEqual(award.result.noShare, [table.sheet(vigil.id).name]);
  assert.deepEqual(before(), [then[0] + 9000, then[1] + 9000, then[2]]);
  assert.deepEqual(purse(), held.map((gold) => gold + 15));
  // Sent to the steed alone, it is refused and names whose it is.
  const alone = await table.invoke("party_award", { characterIds: [vigil.id], xp: 50, reason: "a brave charge" });
  assert.equal(alone.refused, "rules", JSON.stringify(alone));
  assert.match(alone.error, /takes no experience .*Ode brought it/);
  awardActMilestone(table.campaignId, 9, 1);
  const steed = table.sheet(vigil.id);
  assert.deepEqual([steed.xp, steed.level, steed.maxHp], [vigil.xp, vigil.level, vigil.maxHp]);
  // One an older version paid does not level on what it was given.
  const { autoLevelCompanion } = await import("../src/lib/dm/companion-level.ts");
  table.patch(vigil.id, { xp: 6500 });
  assert.equal(autoLevelCompanion(table.campaign(), vigil.id), null);
  assert.equal(table.sheet(vigil.id).level, vigil.level);
  table.close();
});

world.close();
finish();

// Several heroes sneaking together is a group check (SRD 5.1, Group Checks),
// whoever's name the GM's one Stealth roll carries (epic run 2027-01-01, B27:
// a rogue's 22 stood for a fighter in chain mail). The rule on words, then the
// call as the turn loop sends it.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-group-sneak");
const { sneaksTogether } = await import("../src/lib/dm/group-sneak-logic.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");

const HEROES = [{ id: "h", name: "Hedda Karrow" }, { id: "f", name: "Fen Oakapple" }, { id: "v", name: "Vesper Ilmarin" }, { id: "j", name: "Jory Quill" }];
const who = (roller, { reason = "", words = "", rolling = [], english = true } = {}) =>
  sneaksTogether({ roller: HEROES.find((hero) => hero.id === roller), heroes: HEROES, rolling: new Set(rolling), reason, words, english }).map((hero) => hero.id).join("");

await test("The run's own words: who sneaks with the one who rolls, and who does not.", () => {
  assert.equal(who("v", { reason: "Crossing the shadowed lane behind the custom-house without being seen by the squad on the quay", words: "I lead us round the back of the custom-house in the shadows, and I listen at the first door." }), "hfvj");
  assert.equal(who("h", { reason: "Hedda and Fen climb down after Vesper, slow so the mail doesn't ring" }), "hf", "Vesper is only followed");
  // One goes ahead and the rest wait, or are only spoken of.
  assert.equal(who("f", { reason: "Fen swims ahead of the boat to the mooring basin to check for anyone there before the party shows itself", words: "I take us in with Shape Water smoothing our wake, then slip over the side by the basin mouth." }), "f");
  assert.equal(who("f", { reason: "Fen climbs out of the harbour and tries to gain the custom-house roof unseen while the squad's attention is on Jory" }), "f");
  assert.equal(who("v", { reason: "Vesper creeps from the skiff's shadow up the dark alley to the shuttered window, unheard.", words: "I creep up alone. The rest of you stay quiet." }), "v");
  assert.equal(who("f", { reason: "Fen slips around to the lit back window while the front door is loud" }), "f");
});

await test("The party, those it leads and a list of names are a group, in any table language where names alone say it; a hero with a roll of their own is not rolled again.", () => {
  assert.equal(who("v", { reason: "The party creeps past the sleeping watch" }), "hfvj");
  assert.equal(who("v", { reason: "Vesper leads the others along the wall" }), "hfvj");
  assert.equal(who("v", { words: "We sneak along the sea wall." }), "hfvj");
  assert.equal(who("h", { reason: "Hedda, Fen und Vesper schleichen am Wächter vorbei", english: false }), "hfv");
  assert.equal(who("v", { reason: "The party creeps past", english: false }), "v", "words are read in English only");
  assert.equal(who("v", { reason: "The party creeps past the watch", rolling: ["j", "v"] }), "hfv");
  assert.equal(who("v", { words: "We go in by the front door. I keep to the shadows." }), "v", "the quiet is hers, not theirs");
});

const world = await openWorld();
const GUARD = world.hasPack ? 11 : 9;
const vesper = world.addHero({ name: "Vesper Ilmarin", class: "rogue", level: 3, abilities: { dex: 18 } });
const hedda = world.addHero({ name: "Hedda Karrow", class: "fighter", level: 3, abilities: { dex: 10 } });
const fen = world.addHero({ name: "Fen Oakapple", class: "ranger", level: 3, abilities: { dex: 10 } });
const rolls = () => listRecentRolls(world.campaignId, 50);

async function ai(args, { said = "I go.", conversation = [] } = {}) {
  world.say("dm", "The lane lies dark.");
  world.say("player", said, vesper);
  const turn = createDmTurn(world.campaignId, conversation);
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication("request_roll", JSON.stringify({ kind: "skill_check", skill: "stealth", characterId: vesper.id, ...args }), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set(), aiCall: true });
}

await test("The rogue's Stealth for everyone is rolled by everyone, against one roll of the guard's, and half of them is enough.", async () => {
  const before = rolls().length;
  // The guard 9 (+2 from the content pack, nothing without it), then Vesper, Hedda, Fen.
  world.dice(9, 15, 2, 12);
  const out = await ai({ againstMonster: "Guard", reason: "Crossing the lane unseen by the squad" }, { said: "I lead us round the back in the shadows." });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(out.results.map((entry) => entry.name), ["Vesper Ilmarin", "Hedda Karrow", "Fen Oakapple"]);
  assert.equal(out.passed, true, JSON.stringify(out));
  assert.equal(out.successes, 2);
  assert.equal(out.dc, GUARD, "the guard's own total: a tie leaves them hidden");
  assert.ok(out.contest.includes(`Guard rolled Perception ${GUARD}; a tie goes to the character`), out.contest);
  assert.match(out.groupNote, /sneak together/);
  assert.equal(rolls().length - before, 4, "one roll for the guard and one for each of them");
});

await test("A dead hero left behind is no failure of the three who sneak, nor of a group nobody was named for.", async () => {
  const before = world.sheet(fen.id);
  world.patch(fen.id, { currentHp: 0, conditions: ["unconscious", "prone"], deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  world.dice(9, 15, 2);
  const out = await ai({ againstMonster: "Guard", reason: "Vesper leads the party past the guard" }, { said: "I lead us past in the shadows." });
  world.clearDice();
  assert.deepEqual(out.results?.map((entry) => entry.name), ["Vesper Ilmarin", "Hedda Karrow"], JSON.stringify(out));
  assert.equal(out.passed, true, "one of two is half of them");
  const turn = createDmTurn(world.campaignId, []);
  const sheets = listSheets(world.campaignId);
  const all = await dispatchAdjudication("group_check", JSON.stringify({ skill: "athletics", difficulty: "easy", reason: "Hauling the boat up" }), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set(), aiCall: false });
  assert.equal(all.total, 2, JSON.stringify(all));
  world.patch(fen.id, { currentHp: before.currentHp, conditions: [], deathSaves: null });
});

await test("A hero who goes alone rolls alone, and the answer says whom it hides.", async () => {
  world.dice(15);
  const out = await ai({ difficulty: "moderate", reason: "Vesper creeps up the dark alley to the window" }, { said: "I creep up to the window. Wait here." });
  world.clearDice();
  assert.equal(out.success, true, out.error);
  assert.equal(out.results, undefined);
  assert.match(out.alone, /^This hides Vesper Ilmarin alone\./);
});

await test("With a difficulty and none sent, the group is judged at one bar; a repeated try keeps it.", async () => {
  world.dice(15, 2, 2);
  const first = await ai({ difficulty: "hard", reason: "Vesper, Hedda and Fen steal past the kennels" });
  assert.equal(first.passed, false);
  world.dice(15, 15, 2);
  const again = await ai({ reason: "Vesper, Hedda and Fen steal past the kennels again" });
  world.clearDice();
  assert.equal(again.dc, first.dc);
  assert.match(again.difficultyNote, /same task/);
});

world.close();
await finish();

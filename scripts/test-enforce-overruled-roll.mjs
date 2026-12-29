// An overruled ruling re-judges the same roll against the DC the table
// chose; if a new roll is made, what the first had comes back (arc run
// 2026-12-26, #34).
//
// The table voted down a DC of 25 on a rite that had been DC 20: "the ruling
// is overruled, continue from the moment before it". The GM rolled the check
// again as a bare d20: the advantage and the Guidance die of the overruled
// roll were gone, and the 24 that had won the vote was never used.
//   - the line that settles the dispute names each check of the disputed
//     turn and judges it at the table's DC;
//   - the same check asked again in the next turn is answered with that
//     roll, and no dice are thrown;
//   - where the ruling names no DC, a roll made again has the advantage and
//     the bonus dice of the first;
//   - once the GM has told the moment again, a later check is a new one.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-overruled-roll");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { insertDispute } = await import("../src/lib/db/disputes.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { settleRuling } = await import("../src/lib/dm/dispute-settle.ts");
const { getCheckMemory } = await import("../src/lib/db/check-memory.ts");

const ilvane = world.addHero({ name: "Ilvane Merrow", class: "wizard", level: 3, abilities: { int: 16 } });
const tobin = world.addHero({ name: "Tobin Brackenhelm", class: "cleric", level: 3, abilities: { wis: 16 } });

const model = await fakeModel();
model.pointAt(world);

const rolls = () => listRecentRolls(world.campaignId, 500).length;
const lastRoll = () => listRecentRolls(world.campaignId, 1)[0];
const d20s = (roll) => roll.breakdown.terms.find((term) => term.kind === "dice" && term.sides === 20)?.dice.length ?? 0;
const rollResult = (index = 1) => model.results(model.requests[index]).at(-1)?.result ?? {};
const lastSystem = () => listRecentMessages(world.campaignId, 6).filter((message) => message.authorType === "system").at(-1)?.content ?? "";
let told = 0;
// One request_roll and the narration after it; returns the GM's message.
async function rolled(line, sheet, args, faces) {
  model.script([reply({ calls: [call("request_roll", { kind: "skill_check", characterId: sheet.id, ...args })] }), reply({ text: `The altar-light gutters, moment ${(told += 1)}.` })]);
  model.claims([]);
  world.dice(faces);
  const dm = await model.turn(world, line, sheet.id, sheet.userId);
  world.clearDice();
  return dm;
}
function overrule(message, reason) {
  const dispute = insertDispute({ campaignId: world.campaignId, messageId: message.id, raisedByUserId: ilvane.userId, reason, seq: allocateSeq(world.campaignId) });
  return settleRuling(world.campaignId, dispute, "overruled", world.owner.id, true);
}

const RITE = "Ilvane speaks the binding rite's last line through the tide-relic at Osseth's altar mark";

await test("F195: a DC raised over the task's own and voted down: the roll is judged at the DC it stood at, and asked again it answers with the same total, no dice thrown.", async () => {
  await rolled("Ilvane reads the next line. (Arcana)", ilvane, { skill: "arcana", difficulty: "hard", reason: `${RITE}, first try` }, [2]);
  const disputed = await rolled("Ilvane speaks the last line. (Arcana)", ilvane, { skill: "arcana", difficulty: "very_hard", harder: "the Tidefather is at the altar", reason: RITE }, [19]);
  const total = lastRoll().total;
  assert.equal(lastRoll().dc, 25);
  assert.ok(total >= 20 && total < 25, `total ${total}`);
  assert.ok(overrule(disputed, "The rite has been hard all night, nothing changed."));
  assert.match(lastSystem(), new RegExp(`the ruling is overruled, and the dice rolled under it stand\\. Ilvane Merrow's Arcana check of ${total} is judged against DC 20: a success\\. Tell that moment again from them, and do not roll them again`));
  assert.deepEqual([getCheckMemory(world.campaignId).at(-1).dc, getCheckMemory(world.campaignId).at(-1).success], [20, true], "the memory still holds the overruled DC");
  const before = rolls();
  await rolled("Ilvane's last line stands, by the table's ruling.", ilvane, { skill: "arcana", difficulty: "hard", reason: RITE }, [1]);
  const answer = rollResult();
  assert.equal(rolls(), before, "the check was rolled again");
  assert.deepEqual([answer.total, answer.dc, answer.success], [total, 20, true]);
  assert.match(answer.stands, /^This is the roll the table's ruling kept/);
});

await test("Once the GM has told the moment again, the same task rolled later is a new roll.", async () => {
  const before = rolls();
  await rolled("Later, Ilvane tries the line once more. (Arcana)", ilvane, { skill: "arcana", difficulty: "hard", reason: RITE }, [5]);
  assert.equal(rolls(), before + 1);
  assert.equal(rollResult().stands, undefined);
});

await test("A DC the dispute's reason names is the table's DC for a turn that rolled one check.", async () => {
  world.dice([15]);
  // A person at the console set this one, so no task DC stands behind it.
  const disputed = await rolled("Tobin reads the altar's oath. (Religion)", tobin, { skill: "religion", dc: 22, reason: "Tobin reads the oath cut into the altar stone under the salt" }, [15]);
  const total = lastRoll().total;
  assert.ok(overrule(disputed, "Reading an oath is DC 15, not 22."));
  assert.match(lastSystem(), new RegExp(`Tobin Brackenhelm's Religion check of ${total} is judged against DC 15: a ${total >= 15 ? "success" : "failure"}\\.`));
});

await test("Where the ruling names no DC, the roll is kept as rolled, and a roll made again has the advantage and the bonus dice of the first.", async () => {
  await world.invoke("set_condition", { characterId: ilvane.id, condition: "guidance" });
  const disputed = await rolled("Ilvane studies the cracked bell with Tobin at her shoulder. (Arcana, Tobin helping)", ilvane, { skill: "arcana", difficulty: "moderate", reason: "Ilvane studies the cracked bell and its mouth for the maker's working" }, [4, 6, 2]);
  const first = lastRoll();
  assert.equal(d20s(first), 2, "the first roll was not helped");
  assert.ok(first.breakdown.terms.some((term) => term.kind === "dice" && term.sides === 4), `Guidance did not ride the first roll: ${first.expression}`);
  assert.ok(overrule(disputed, "The bell was never cracked, that makes no sense."));
  assert.match(lastSystem(), new RegExp(`Ilvane Merrow's Arcana check of ${first.total} \\(rolled against DC 15\\) is kept\\.`));
  const before = rolls();
  await rolled("Ilvane looks at the whole bell this time.", ilvane, { skill: "arcana", difficulty: "moderate", reason: "Ilvane studies the bell and its mouth for the maker's working" }, [9, 12, 3]);
  const again = lastRoll();
  assert.equal(rolls(), before + 1, "no new roll was made");
  assert.equal(d20s(again), 2, "the advantage of the overruled roll was lost");
  assert.ok(again.breakdown.terms.some((term) => term.kind === "dice" && term.sides === 4), `the Guidance die of the overruled roll was lost: ${again.expression}`);
  assert.ok(rollResult().conditionEffects?.includes("rolled as the overruled roll was: advantage, 1d4"), JSON.stringify(rollResult()));
});

await test("An upheld ruling changes nothing: its line names no dice, and the check stays as it was.", async () => {
  const disputed = await rolled("Tobin listens at the door. (Perception)", tobin, { skill: "perception", difficulty: "moderate", by: "hearing", reason: "Tobin listens at the chapel door for the tide" }, [3]);
  const dispute = insertDispute({ campaignId: world.campaignId, messageId: disputed.id, raisedByUserId: tobin.userId, reason: "DC 10 would be fair", seq: allocateSeq(world.campaignId) });
  assert.ok(settleRuling(world.campaignId, dispute, "upheld", world.owner.id, false));
  assert.match(lastSystem(), /The steerer ruled: the ruling stands as narrated\.$/);
  assert.equal(getCheckMemory(world.campaignId).at(-1).overruled, undefined);
});

model.close();
await finish();

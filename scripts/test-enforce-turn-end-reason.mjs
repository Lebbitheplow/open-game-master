// When a hero's turn ends, and what the table reads when it ends with no
// End turn pressed (src/lib/dm/turn-end-reason-logic.ts). In the arc run of
// 2026-12-26 a fighter's turn ended by itself in round 3, with 30 feet of
// movement left, where rounds 1 and 2 had waited for her: her card's own
// sentence, "Grusha finishes the turn of the axe through the last of them",
// was read as her ending the turn, and the line posted said only whose turn
// came next.
import assert from "node:assert/strict";
import { combatKit } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-turn-end-reason");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { englishEndsTurn, englishKeepsTurn } = await import("../src/lib/dm/claims-logic.ts");
const { turnEndLine, TURN_END_RULE } = await import("../src/lib/dm/turn-end-reason-logic.ts");
const { endOwnTurn, resolveTurnFromPlayerWords, advanceAfterTurn } = await import("../src/lib/dm/encounter-tools.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");

await test("A turn 'of' something, or one made toward something, is a swing or a pivot and ends nothing (the run's own card).", () => {
  const axe = "Grusha finishes the turn of the axe through the last of them.";
  assert.equal(englishEndsTurn(axe, ["Grusha Ashtusk", "Grusha"]), false);
  // The words answer for themselves: the reader is not asked to read the end
  // into them a second time.
  assert.equal(englishKeepsTurn(axe), true);
  for (const said of ["Pip finishes the turn toward the door and looses.", "I finish the turn of the wheel."]) {
    assert.equal(englishEndsTurn(said), false, said);
  }
});

await test("The plain ways of ending a turn still end it, the run's other rounds among them.", () => {
  for (const said of ["Grusha finishes her turn.", "I swing the axe, then I end my turn.", "Kara ends the turn with a roar.", "She ends her turn facing the stair, bow up.", "That's my turn.", "I finish the turn."]) {
    assert.equal(englishEndsTurn(said), true, said);
  }
  // Rounds 1 and 2 of the same fighter, which rightly waited.
  for (const said of ["Rage (bonus action), then the greataxe.", "Grusha brings the greataxe round on the burning one."]) {
    assert.equal(englishEndsTurn(said, ["Grusha"]), false, said);
  }
});

await test("Each way a turn ends without the button has its own words, and the rule is one sentence.", () => {
  assert.equal(turnEndLine("Grusha Ashtusk", "word"), "Grusha Ashtusk's turn ends at their player's word.");
  assert.equal(turnEndLine("Grusha Ashtusk", "spent"), "Grusha Ashtusk's turn ends: their action, bonus action and movement are all used.");
  assert.match(TURN_END_RULE, /press End turn or say so, or by itself once your action, bonus action and movement are all used/);
});

const karaUser = world.addUser("kara");
const kara = world.addHero({ user: karaUser, name: "Kara", class: "fighter", level: 3 });
const tovUser = world.addUser("tov");
const tov = world.addHero({ user: tovUser, name: "Tov", class: "fighter", level: 3 });
const lastNote = () => listRecentMessages(world.campaignId, 6).filter((message) => message.authorType === "system").at(-1)?.content ?? "";

await test("The walk that spends the last of a turn says the turn is used up, not that its player ended it.", async () => {
  await kit.fight(1, { heroFaces: { [kara.id]: 19, [tov.id]: 12 } });
  kit.giveTurn(kara.id);
  assert.equal(endOwnTurn(world.campaignId, karaUser.id, "spent"), true);
  assert.match(lastNote(), /^Kara's turn ends: their action, bonus action and movement are all used\. .*It is now /);
  assert.doesNotMatch(lastNote(), /Kara ends their turn/);
});

await test("The End turn button's own line is unchanged.", () => {
  kit.giveTurn(kara.id);
  assert.equal(endOwnTurn(world.campaignId, karaUser.id), true);
  assert.match(lastNote(), /^Kara ends their turn\./);
});

await test("A turn the GM's reply left open and the player's own words ended says so once the narration is in.", async () => {
  kit.giveTurn(kara.id);
  const ai = await aiEngine(world);
  const turn = ai.fresh();
  resolveTurnFromPlayerWords(turn, kara.id, "word");
  advanceAfterTurn(world.campaign(), turn);
  assert.match(lastNote(), /^Kara's turn ends at their player's word\. .*It is now /);
});

await finish();

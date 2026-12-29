// A short line said out of turn in a fight (src/lib/dm/fight-aside-logic.ts).
// In the arc run of 2026-12-26 a player's "Louder, lass! It hates that!",
// said while another hero acted, was refused: "It is Ilvane Merrow's turn in
// the initiative order. Use OOC for table talk." The ruling: speech only,
// taken out of turn, shown to the table, spending nothing and starting no GM
// turn of its own.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-fight-aside");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { ASIDE_MAX_CHARS, asideProblem, asideNote } = await import("../src/lib/dm/fight-aside-logic.ts");
const { describeIntent, intentNeedsTool, parseMessageIntent } = await import("../src/lib/dm/intent-logic.ts");
const { lineAwaitsGm } = await import("../src/lib/dm/ooc-question.ts");
const { queuedIntents } = await import("../src/lib/dm/intent-queue.ts");
const { ownLineWaiting } = await import("../src/lib/dm/own-line-waits-logic.ts");
const { composerGate } = await import("../src/app/campaigns/[campaignId]/composerGate.ts");
const { characterAwaitingPlayer, playerWord } = await import("../src/lib/dm/player-word.ts");
const { turnRequested } = await import("../src/lib/dm/turn-requested.ts");
const { getDmStatus } = await import("../src/lib/dm/status.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getFloor } = await import("../src/lib/db/campaigns.ts");
const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");
const actions = await world.route("campaigns/[campaignId]/actions");

const SHOUT = "Louder, lass! It hates that!";

await test("Who may say a line out of turn: a hero in the fight, on their feet, able to speak, and briefly.", () => {
  const ok = { inFight: true, currentHp: 12, conditions: [], length: SHOUT.length };
  assert.equal(asideProblem(ok), null);
  assert.equal(asideProblem({ ...ok, inFight: false }), "not_in_fight");
  assert.equal(asideProblem({ ...ok, currentHp: 0 }), "down");
  for (const condition of ["unconscious", "Paralyzed", "petrified"]) {
    assert.equal(asideProblem({ ...ok, conditions: [condition] }), "speechless", condition);
  }
  // A stunned creature "can speak only falteringly" (SRD 5.1): still speech.
  assert.equal(asideProblem({ ...ok, conditions: ["stunned", "prone"] }), null);
  assert.equal(asideProblem({ ...ok, length: ASIDE_MAX_CHARS }), null);
  assert.equal(asideProblem({ ...ok, length: ASIDE_MAX_CHARS + 1 }), "long");
});

await test("The GM reads it as a thing said, never as a card to resolve; nothing waits on it.", () => {
  const intent = parseMessageIntent({ card: "reaction", aside: true });
  assert.equal(intent?.aside, true);
  assert.equal(describeIntent(intent, "tobin-id"), asideNote("tobin-id"));
  assert.match(asideNote("tobin-id"), /^\[Said out of turn by characterId=tobin-id: speech only\. It is no action and spends nothing/);
  assert.equal(intentNeedsTool(intent), false);
  const said = { id: "m2", seq: 2, authorType: "player", userId: "u", characterId: "tobin-id", content: `"${SHOUT}"`, intent };
  const told = { id: "m1", seq: 1, authorType: "dm", userId: null, characterId: null, content: "The rite falters." };
  assert.equal(lineAwaitsGm([told, said]), false, "no turn is owed for it");
  assert.equal(lineAwaitsGm([told, { ...said, intent: null }]), true, "a line said on one's own turn still is");
  assert.deepEqual(queuedIntents([told, said], []), [], "a person running the table has nothing to adjudicate");
  assert.equal(ownLineWaiting([told, said], "tobin-id"), null, "it holds nobody's End turn");
});

const en = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));

await test("The composer keeps Say open off the turn where the host takes it, and says what it is.", () => {
  const floor = { mode: "initiative", userIds: ["ilvane-user"], currentName: "Ilvane Merrow", round: 2 };
  const base = { floor, sheets: [], meUserId: "tobin-user", myName: "Tobin", leadPrivate: false, openingNarrationPlaying: false };
  const say = composerGate(en, { ...base, kind: "say", aside: true });
  assert.equal(say.inputBlocked, false);
  assert.equal(say.asideOpen, true);
  assert.equal(say.placeholder, "Not your turn: Tobin can still say a short line. It spends nothing.");
  assert.equal(composerGate(en, { ...base, kind: "do", aside: true }).inputBlocked, true, "a move still waits for the turn");
  assert.equal(composerGate(en, { ...base, kind: "say", aside: false }).inputBlocked, true, "an older host: Say stays shut");
  // On their own turn nothing changes.
  const mine = composerGate(en, { ...base, meUserId: "ilvane-user", myName: "Ilvane", kind: "say", aside: true });
  assert.deepEqual([mine.inputBlocked, mine.asideOpen, mine.placeholder], [false, false, "What does Ilvane say?"]);
  // While the enemies take their turns too, and not under the lead's own hold.
  const enemies = composerGate(en, { ...base, floor: { mode: "hold", next: floor }, enemyTurns: true, kind: "say", aside: true });
  assert.equal(enemies.inputBlocked, false);
  assert.equal(composerGate(en, { ...base, floor: { mode: "hold", next: { mode: "open" } }, kind: "say", aside: true }).inputBlocked, true);
  assert.equal(SERVER_FEATURES.fightAside, true);
});

const ilvaneUser = world.addUser("ilvane");
const ilvane = world.addHero({ user: ilvaneUser, name: "Ilvane", class: "wizard", level: 3 });
const tobinUser = world.addUser("tobin");
const tobin = world.addHero({ user: tobinUser, name: "Tobin", class: "cleric", level: 3 });
const post = (user, body) => {
  world.signIn(user);
  return call(actions, "POST", body, { campaignId: world.campaignId });
};
const last = () => listRecentMessages(world.campaignId, 1)[0];

await test("The run's shout, said while another hero acts, is taken: shown to the table, the turn and the floor untouched, no GM turn woken.", async () => {
  await kit.fight(1, { heroFaces: { [ilvane.id]: 19, [tobin.id]: 12 } });
  kit.giveTurn(ilvane.id);
  world.say("dm", "It is Ilvane's turn. The rite waits on her.");
  const floorBefore = JSON.stringify(getFloor(world.campaignId));
  const posted = await post(tobinUser, { kind: "say", content: SHOUT });
  assert.equal(posted.status, 202, JSON.stringify(posted.json));
  assert.equal(posted.json.aside, true);
  const message = last();
  assert.deepEqual([message.authorType, message.characterId, message.content], ["player", tobin.id, `"${SHOUT}"`]);
  assert.equal(message.intent?.aside, true);
  assert.equal(message.intent?.declared, undefined, "never given back as a card the fight moved past");
  assert.equal(JSON.stringify(getFloor(world.campaignId)), floorBefore);
  assert.equal(kit.current()?.characterId, ilvane.id);
  assert.equal(turnRequested(world.campaignId), false);
  assert.equal(getDmStatus(world.campaignId), "idle");
});

await test("It is no word on the speaker's own turn: when that comes, their player has still declared nothing.", () => {
  kit.giveTurn(tobin.id);
  assert.equal(playerWord(world.campaignId, tobin.id).declares, false);
  assert.equal(characterAwaitingPlayer(world.campaignId)?.id, tobin.id);
  kit.giveTurn(ilvane.id);
});

await test("A move out of turn is refused as before, and so is a line too long to be a shout, with its limit.", async () => {
  const move = await post(tobinUser, { kind: "do", content: "Tobin charges the altar." });
  assert.equal(move.status, 409);
  assert.match(move.json.error, /It is Ilvane's turn in the initiative order\. Use OOC for table talk\./);
  const long = await post(tobinUser, { kind: "say", content: "word ".repeat(60) });
  assert.equal(long.status, 409);
  assert.equal(long.json.maxChars, 200);
  assert.match(long.json.error, /^A line said out of turn is a short one: up to 200 characters, and this one has \d+\./);
});

await test("A hero who is down says nothing out of turn.", async () => {
  world.patch(tobin.id, { currentHp: 0, conditions: ["unconscious", "prone"] });
  const posted = await post(tobinUser, { kind: "say", content: SHOUT });
  assert.equal(posted.status, 409);
  assert.match(posted.json.error, /Tobin is at 0 HP and cannot speak\. Use OOC for table talk\./);
  world.patch(tobin.id, { currentHp: 20, conditions: [] });
});

await finish();

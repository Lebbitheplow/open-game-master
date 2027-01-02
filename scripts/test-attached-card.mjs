// A card sent beside typed words outside a fight (discussion 1762): "I search
// the desk" with Guidance attached is one message and one GM turn. The
// message's content is what the player typed; the card keeps its own
// sentence in the intent's `attached` (src/lib/dm/typed-words-logic.ts).
//
// - At an AI table the engine resolves the card first (turn-cards.ts
//   directCards), the narrator is shown the words as the player's own action,
//   and the check those words ask for is rolled with the card's effect in
//   place. Before, a line with a card was read as the card's sentence alone:
//   the words were nobody's and no check was rolled.
// - The actions route refuses a card that may not ride with a message (sent
//   with Say, a reaction, in a fight, an attack or a card at an enemy, more
//   than the pool holds), and asks about concentration before posting.
// - A card that is no longer due goes back to its player; the words stand.
// - At a table a person runs, the card and the words wait for the GM
//   together, nothing is cast before, and "Resolve as played" resolves the
//   card and leaves the words waiting.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-attached-card");
const { setDmMode } = await import("../src/lib/db/campaigns.ts");
const { countMessages, getCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { createEncounter, endEncounter, getActiveEncounter, getActiveScene } = await import("../src/lib/db/encounters.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { queuedIntents } = await import("../src/lib/dm/intent-queue.ts");
const { isStoryText } = await import("../src/lib/story-language-logic.ts");

const world = await openWorld({ gameSettings: { multiCharacter: "all_active", ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);

// The owner's own hero (the world's first is the owner's), for the table a
// person runs; every hero after is a player's.
const brann = world.addHero({
  name: "Brann",
  class: "cleric",
  level: 3,
  maxHp: 24,
  abilities: { wis: 16 },
  spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds"], cantrips: ["Guidance"] },
});

const sefa = world.addHero({
  name: "Sefa",
  class: "cleric",
  level: 3,
  maxHp: 24,
  abilities: { wis: 16 },
  equipment: [{ name: "Mace", qty: 1, equipped: true }],
  spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds", "Bless"], cantrips: ["Guidance", "Sacred Flame"] },
});
const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, maxHp: 30, abilities: { str: 16 }, equipment: [{ name: "Longsword", qty: 1, equipped: true }] });
const dain = world.addHero({
  name: "Dain",
  class: "paladin",
  level: 5,
  maxHp: 44,
  abilities: { str: 16, cha: 14 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
  resources: { lay_on_hands: { max: 25, used: 15 } },
});
const actions = await world.route("campaigns/[campaignId]/actions");
async function act(hero, body) {
  world.signIn({ id: hero.userId });
  const response = await actions.POST(
    new Request("http://odm.test/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "do", characterId: hero.id, ...body }) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  return { status: response.status, body: await response.json() };
}
async function resolveCard(method, { body, query = "" } = {}) {
  const handler = await world.route("campaigns/[campaignId]/dm/resolve-card");
  world.signIn({ id: world.owner.id });
  const url = `http://odm.test/dm/resolve-card${query ? `?${query}` : ""}`;
  const request = method === "GET" ? new Request(url) : new Request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const response = await handler[method](request, { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, body: await response.json() };
}

const GUIDANCE = "I cast Guidance on myself.";
const guidance = (hero, extra = {}) => ({ card: "spell", spell: "Guidance", slotLevel: null, targetKind: "self", targetId: hero.id, targetName: hero.name, attached: GUIDANCE, ...extra });
const layOnHands = (amount, extra = {}) => ({
  card: "feature",
  feature: "Lay on Hands",
  targetKind: "ally",
  targetId: kara.id,
  targetName: "Kara",
  amount,
  attached: `I use Lay on Hands on Kara for ${amount} hit points.`,
  ...extra,
});

const toolCalls = (request) =>
  request.messages.flatMap((message) => (message.role === "assistant" && Array.isArray(message.tool_calls) ? message.tool_calls : [])).map((entry) => ({ id: entry.id, name: entry.function.name, args: JSON.parse(entry.function.arguments) }));
const said = (request) => request.messages.map((message) => (typeof message.content === "string" ? message.content : "")).join("\n");
const holds = (hero, name) => world.sheet(hero.id).conditions.some((entry) => entry.toLowerCase() === name);
const clear = (hero) => world.patch(hero.id, { conditions: [], conditionMeta: {}, concentratingOn: null });
const lastPlayerLine = () => listRecentMessages(world.campaignId, 40).filter((message) => message.authorType === "player").at(-1);
const search = (hero) => call("request_roll", { kind: "skill_check", skill: "investigation", characterId: hero.id, dc: 12, reason: "searching the desk" });
const rollsFor = (hero) => listRecentRolls(world.campaignId, 10).filter((roll) => roll.characterId === hero.id).reverse();

// ---- a table the AI runs ----

await test("Words with Guidance attached are one GM turn: the card is cast first, the words are read as the player's own, and the check they ask for carries the d4", async () => {
  clear(sefa);
  model.script([reply({ calls: [search(sefa)] }), reply({ text: "Sefa turns the drawers out one by one." })]);
  const sent = await act(sefa, { content: "I search the desk for the ledger.", intent: guidance(sefa) });
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  await settleQueue(world.campaignId);

  const line = lastPlayerLine();
  assert.equal(line.content, "I search the desk for the ledger.", "the line is what the player typed");
  assert.equal(line.intent.attached, GUIDANCE, "the card keeps its own sentence");
  assert.equal(line.cardReturned, undefined);

  const [first] = model.requests;
  const calls = toolCalls(first);
  assert.equal(calls.length, 1, JSON.stringify(calls));
  assert.equal(calls[0].name, "cast_buff");
  assert.match(calls[0].id, /^card_/, "the engine cast it before the model was asked");
  assert.deepEqual(calls[0].args.targetCharacterIds, [sefa.id]);
  assert.match(said(first), /I search the desk for the ledger\./);
  assert.match(said(first), /typed beside the card and are their own action/);

  // The check the words asked for was rolled or asked of the player with
  // Guidance on it.
  const check = model.requests
    .flatMap((request) => model.results(request))
    .find((entry) => /request_roll/.test(entry.id) || entry.result.rollId || entry.result.pending);
  assert.ok(check && !check.result.error, `the check was taken: ${JSON.stringify(check)}`);
  assert.equal(rollsFor(sefa)[0]?.expression, "1d20+1d4", JSON.stringify(rollsFor(sefa)[0]));
  assert.match((check.result.conditionEffects ?? []).join(" "), /guidance: \+1d4 to the check/, "the d4 is on the check");
});

await test("Guidance cast beside words that ask for no check is still on its caster for the check the next message asks for", async () => {
  clear(sefa);
  model.script([reply({ text: "Sefa murmurs the old words and steps into the study." })]);
  const sent = await act(sefa, { content: "I step into the study and look around.", intent: guidance(sefa) });
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  await settleQueue(world.campaignId);
  assert.ok(holds(sefa, "guidance"), "Guidance is on Sefa after the message that cast it");

  model.script([reply({ calls: [search(sefa)] }), reply({ text: "The bottom drawer has a false back." })]);
  const next = await act(sefa, { content: "I search the desk." });
  assert.equal(next.status, 202, JSON.stringify(next.body));
  await settleQueue(world.campaignId);
  const check = model.requests.flatMap((request) => model.results(request)).find((entry) => !/^card_/.test(entry.id));
  assert.ok(check && !check.result.error, JSON.stringify(check));
  assert.match((check.result.conditionEffects ?? []).join(" "), /guidance: \+1d4 to the check/, "the next message's check carries the d4");
});

// A scene board is a map with nobody to fight (an encounters row of kind
// "scene"). No fight is running on one, so the screen is sent no encounter
// and shows the folded hand, and the route takes its cards.
await test("On a scene board with no fight, a card still goes with the words: the board is no fight to the screen or to the route", async () => {
  clear(sefa);
  const scene = createEncounter(world.campaignId, "The quiet study, laid out on a board.", "scene");
  assert.ok(scene && getActiveScene(world.campaignId), "the scene board stands");
  assert.equal(getActiveEncounter(world.campaignId), null, "no fight is running");
  assert.equal(activePublicEncounter(world.campaignId), null, "the screen is sent no encounter, so the fight Hand stays away and the folded hand shows");
  try {
    model.script([reply({ text: "Sefa murmurs the prayer and steps to the shelves." })]);
    const sent = await act(sefa, { content: "I walk over to the shelves.", intent: guidance(sefa) });
    assert.equal(sent.status, 202, JSON.stringify(sent.body));
    await settleQueue(world.campaignId);
    assert.ok(holds(sefa, "guidance"), "the card was cast on the scene board");
    assert.equal(lastPlayerLine().content, "I walk over to the shelves.");
  } finally {
    endEncounter(scene.id, "the scene ended");
  }
});

await test("A card with a number spends that number: Lay on Hands for 6 beside the words", async () => {
  world.patch(kara.id, { currentHp: 10 });
  world.patch(dain.id, { resources: { lay_on_hands: { max: 25, used: 15 } } });
  model.script([reply({ text: "Dain's hand closes on Kara's shoulder and the bruise fades." })]);
  const sent = await act(dain, { content: "I tell Kara to hold still and look at the wound.", intent: layOnHands(6) });
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  await settleQueue(world.campaignId);
  const calls = toolCalls(model.requests[0]);
  assert.equal(calls[0]?.name, "use_resource", JSON.stringify(calls));
  assert.equal(calls[0].args.amount, 6);
  assert.equal(world.sheet(kara.id).currentHp, 16, "Kara got the six");
  assert.equal(world.sheet(dain.id).resources.lay_on_hands.used, 21, "the pool paid the six");
});

await test("A card that asks for more than its pool has left is refused with what is left, and nothing is posted", async () => {
  world.patch(dain.id, { resources: { lay_on_hands: { max: 25, used: 21 } } });
  const before = countMessages(world.campaignId);
  const sent = await act(dain, { content: "I see to Kara's wound.", intent: layOnHands(9) });
  assert.equal(sent.status, 409, JSON.stringify(sent.body));
  assert.match(sent.body.error, /Dain has 4 left to spend there, and 9 is more/);
  assert.equal(countMessages(world.campaignId), before);
  assert.equal(world.sheet(dain.id).resources.lay_on_hands.used, 21);
});

await test("A card may not ride with Say, and an attack, a card at an enemy or a reaction may not ride with a message: each is refused in words, and nothing is posted or spent", async () => {
  clear(sefa);
  const before = countMessages(world.campaignId);
  const withSay = await act(sefa, { kind: "say", content: "Hold the lantern up.", intent: guidance(sefa) });
  assert.equal(withSay.status, 409, JSON.stringify(withSay.body));
  assert.match(withSay.body.error, /A card goes with an action/);

  const attack = await act(kara, { content: "I look for the guard.", intent: { card: "attack", targetKind: "enemy", targetId: "someone", targetName: "the guard", attached: "I attack the guard with my Longsword." } });
  assert.equal(attack.status, 409, JSON.stringify(attack.body));
  assert.match(attack.body.error, /Only a card that helps you or a party member/);

  const atEnemy = await act(sefa, { content: "I step out.", intent: { card: "spell", spell: "Sacred Flame", slotLevel: null, targetKind: "enemy", targetId: "someone", targetName: "the guard", attached: "I cast Sacred Flame on the guard." } });
  assert.equal(atEnemy.status, 409, JSON.stringify(atEnemy.body));
  assert.match(atEnemy.body.error, /Only a card that helps you or a party member/);

  const reaction = await act(sefa, { content: "I duck.", intent: { card: "reaction", reaction: "Shield", attached: "I cast Shield as a reaction." } });
  assert.equal(reaction.status, 409, JSON.stringify(reaction.body));
  assert.match(reaction.body.error, /A reaction is played on its own/);

  assert.equal(countMessages(world.campaignId), before, "nothing was posted");
  assert.equal(holds(sefa, "guidance"), false, "nothing was cast");
});

await test("A card that would end the spell its caster holds is asked about before anything is posted, and a yes sends words and card together", async () => {
  clear(sefa);
  world.patch(sefa.id, { concentratingOn: "Bless" });
  const before = countMessages(world.campaignId);
  const asked = await act(sefa, { content: "I search the desk.", intent: guidance(sefa) });
  assert.equal(asked.status, 409, JSON.stringify(asked.body));
  assert.equal(asked.body.confirmConcentration?.current, "Bless", JSON.stringify(asked.body));
  assert.equal(asked.body.confirmConcentration?.next, "Guidance");
  assert.equal(countMessages(world.campaignId), before, "nothing was posted on the question");
  assert.equal(world.sheet(sefa.id).concentratingOn, "Bless");

  model.script([reply({ text: "Sefa lets the blessing go and bends over the desk." })]);
  const yes = await act(sefa, { content: "I search the desk.", intent: guidance(sefa), concentrationAck: asked.body.confirmConcentration });
  assert.equal(yes.status, 202, JSON.stringify(yes.body));
  await settleQueue(world.campaignId);
  assert.equal(world.sheet(sefa.id).concentratingOn, "Guidance");
});

await test("A card that is no longer due goes back to its player, and the words beside it are still answered", async () => {
  clear(sefa);
  model.script([reply({ text: "Sefa goes through the drawers." })]);
  await model.turn(world, "I search the desk.", sefa.id, sefa.userId, {
    intent: guidance(sefa, { declared: { encounterId: "a-fight-long-over", round: 2, actingId: sefa.id } }),
  });
  const line = lastPlayerLine();
  assert.ok(line.cardReturned, `the card went back: ${JSON.stringify(line)}`);
  assert.equal(toolCalls(model.requests[0]).length, 0, "nothing was cast");
  assert.equal(holds(sefa, "guidance"), false);
  assert.match(said(model.requests[0]), /I search the desk\./);
  assert.match(said(model.requests[0]), /words above still stand/);
});

await test("The typed words beside a card are story text to translate; a card's own sentence is not", () => {
  assert.equal(isStoryText({ authorType: "player", content: "I search the desk.", intent: guidance(sefa) }), true);
  assert.equal(isStoryText({ authorType: "player", content: GUIDANCE, intent: { ...guidance(sefa), attached: undefined } }), false);
});

// ---- a table a person runs ----

setDmMode(world.campaignId, "human", world.owner.id);
const waiting = () => queuedIntents(listRecentMessages(world.campaignId, 40), []).map((row) => row.messageId);

await test("At a table a person runs, the card and the words wait for the GM together and nothing is cast; Resolve as played casts the card and leaves the words waiting", async () => {
  clear(sefa);
  const sent = await act(sefa, { content: "I search the desk for the ledger.", intent: guidance(sefa) });
  assert.ok(sent.status < 300, JSON.stringify(sent.body));
  const line = lastPlayerLine();
  assert.equal(line.content, "I search the desk for the ledger.");
  assert.equal(line.intent.attached, GUIDANCE);
  assert.equal(holds(sefa, "guidance"), false, "nothing is cast before the GM says so");
  assert.ok(waiting().includes(line.id), "the line waits for the GM");

  const can = await resolveCard("GET", { query: `id=${line.id}` });
  assert.deepEqual(can.body.resolvable, [line.id], JSON.stringify(can.body));
  const done = await resolveCard("POST", { body: { messageId: line.id } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.ok(holds(sefa, "guidance"), "the card was resolved as played");
  assert.ok(getCampaignMessage(line.id).cardResolvedAt, "the line says its card is resolved");
  assert.ok(waiting().includes(line.id), "the words still wait for the GM");
  const again = await resolveCard("GET", { query: `id=${line.id}` });
  assert.deepEqual(again.body.resolvable, [], "a resolved card offers no second resolve");
});

await test("The GM's own card beside words resolves at once, and the words are posted as their line", async () => {
  clear(brann);
  const before = countMessages(world.campaignId);
  const sent = await act(brann, { content: "I go through the captain's chest.", intent: guidance(brann) });
  assert.ok(sent.status < 300, JSON.stringify(sent.body));
  assert.equal(sent.body.resolved, true, JSON.stringify(sent.body));
  assert.ok(holds(brann, "guidance"), "the card was cast");
  const line = lastPlayerLine();
  assert.equal(line.content, "I go through the captain's chest.", "the words were posted");
  assert.ok(countMessages(world.campaignId) > before);
  assert.ok(line.cardResolvedAt, "the line's card is marked resolved, so nobody resolves it twice");
});

model.close();
await finish();

// One table, several languages, end to end (src/lib/dm/story-translation.ts):
// the page load that says what a player reads, the post in another language,
// the GM's passage in each player's own, an edit and a reroll, what a failed
// or a paid model does, and that nothing a seat may not read is ever sent to
// a translator.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { failure, fakeModel } from "./lib/enforce-narrator.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-story-translation");

const world = await openWorld();
const model = await fakeModel();
await model.pointAt(world);
const host = world.owner;
// A translator's answer: enough Chinese to be read as Chinese, and the words
// it was sent, so a test sees what became of them.
const chinese = (text) => `${"译".repeat(20)} ${text}`;
model.translator(chinese);
const ayla = world.addHero({ name: "Ayla" });
const reader = world.addUser("reader");
const wei = world.addHero({ name: "Li Wei", user: reader });

const snapshot = await world.route("campaigns/[campaignId]");
const actions = await world.route("campaigns/[campaignId]/actions");
const translateRoute = await world.route("campaigns/[campaignId]/messages/[messageId]/translate");
const settingsRoute = await world.route("campaigns/[campaignId]/settings");
const older = await world.route("campaigns/[campaignId]/messages");
const { subscribe, publishWithSeq, forEachEventSince } = await import("../src/lib/events.ts");
const { allocateSeq, getCampaignById, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { getCampaignMessage, insertCampaignMessage, listRecentMessages, setMessageVariants, updateMessageContent } = await import("../src/lib/db/messages.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { storyReaders } = await import("../src/lib/db/message-translations.ts");
const { lineForTable, storyTranslationOf } = await import("../src/lib/dm/story-translation.ts");
const { pauseDmQueue } = await import("../src/lib/dm/queue.ts");
// The GM is not what is tested: its turns wait.
pauseDmQueue(world.campaignId, "test");

const params = (extra = {}) => ({ params: Promise.resolve({ campaignId: world.campaignId, ...extra }) });
const EN = { "accept-language": "en-US,en;q=0.9" };
const ZH = { cookie: "odm_locale=zh", "accept-language": "zh-CN,zh;q=0.9" };
const as = (user, headers, handler, { body, extra, method = "GET", query = "" } = {}) => {
  world.signIn(user);
  return handler(new Request(`http://localhost/x${query}`, { method, headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), params(extra));
};
const page = async (user, headers) => (await as(user, headers, snapshot.GET)).json();
const post = (user, headers, body) => as(user, headers, actions.POST, { method: "POST", body });

// What each open screen is sent.
const heard = { host: [], reader: [] };
const listen = (seat, user) =>
  subscribe(world.campaignId, (chunk) => {
    const type = /^event: (.+)$/m.exec(chunk)?.[1];
    heard[seat].push({ type, payload: JSON.parse(/^data: (.+)$/m.exec(chunk)[1]) });
  }, user.id);
const until = async (what, check) => {
  for (let tries = 0; tries < 400; tries += 1) {
    const found = check();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`never happened: ${what}`);
};
const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));
const translationOf = (id, seat = "reader") => heard[seat].filter((event) => event.type === "message_translated" && event.payload.messageId === id).at(-1)?.payload;
function narrate(content, speech = []) {
  const seq = allocateSeq(world.campaignId);
  const message = insertCampaignMessage({ campaignId: world.campaignId, seq, authorType: "dm", content, speech });
  publishWithSeq(world.campaignId, seq, "message_added", { message });
  return message;
}

listen("host", host);
await page(host, EN);

await test("a table that reads one language asks no translator", async () => {
  narrate("The road bends north.");
  await quiet();
  assert.equal(model.translationRequests.length, 0);
  assert.equal(heard.host.some((event) => event.type === "message_translating"), false);
});

await test("a player's page load says what they read, and their story so far comes in it", async () => {
  const first = await page(reader, ZH);
  assert.equal(storyReaders(world.campaignId).get(reader.id).locale, "zh");
  assert.equal(first.storyLanguage.reader.locale, "zh");
  assert.deepEqual(first.storyLanguage.languages, [], "who reads what is the host's to know");
  assert.equal(first.storyLanguage.underWay.length, 1);
  listen("reader", reader);
  await until("the story so far", () => translationOf(listRecentMessages(world.campaignId)[0].id, "host"));
  const again = await page(reader, ZH);
  assert.equal(again.messages[0].translation.content, chinese("The road bends north."));
  assert.equal(again.messages[0].content, "The road bends north.", "the message itself is the table's");
  assert.equal((await page(host, EN)).messages[0].translation, undefined);
  assert.deepEqual((await page(host, EN)).storyLanguage.languages, ["zh"]);
  assert.deepEqual(heard.host.find((event) => event.type === "story_languages")?.payload, { languages: ["zh"] });
  assert.equal(heard.reader.some((event) => event.type === "story_languages"), false);
});

await test("a request that says no language leaves what the player's screen said", async () => {
  const agent = await page(reader, { "accept-language": "*" });
  assert.equal(agent.storyLanguage.reader, null);
  assert.equal(agent.messages[0].translation, undefined);
  assert.equal(storyReaders(world.campaignId).get(reader.id).locale, "zh");
});

await test("a line in the player's language reaches the GM in the table's, with their own words beside it", async () => {
  model.translator((text) => (text === "我打开大门" ? "I open the gate" : `Put in English: ${text}`));
  const response = await post(reader, ZH, { content: "我打开大门", kind: "do" });
  assert.equal(response.status, 202, await response.clone().text());
  const message = getCampaignMessage((await response.json()).messageId);
  assert.equal(message.content, "I open the gate");
  assert.deepEqual(message.original, { content: "我打开大门", locale: "zh" });
  assert.match(model.translationRequests[0].messages[0].content, /into English\..*written in Simplified Chinese/);
  assert.match(model.translationRequests[0].messages[0].content, /Li Wei/, "the names it may hold, as the table writes them");
  await quiet();
  assert.equal(model.translationRequests.length, 1, "its only other reader of Chinese is its author");

  const said = getCampaignMessage((await (await post(reader, ZH, { content: "快跑", kind: "say" })).json()).messageId);
  assert.deepEqual([said.content, said.original.content], ['"Put in English: 快跑"', '"快跑"']);
  const talk = getCampaignMessage((await (await post(reader, ZH, { content: "等一下", kind: "ooc" })).json()).messageId);
  assert.deepEqual([talk.content, talk.original.content], ["(ooc) Put in English: 等一下", "(ooc) 等一下"]);
});

await test("a line in the table's language, a card's sentence and another reader's line are posted as typed", async () => {
  model.translator(chinese);
  const typed = getCampaignMessage((await (await post(reader, ZH, { content: "I look around the hall", kind: "do" })).json()).messageId);
  assert.deepEqual([typed.content, typed.original], ["I look around the hall", undefined]);
  await post(reader, ZH, { content: "我冲刺", kind: "do", characterId: wei.id, intent: { card: "basic", action: "dash" } });
  assert.equal(model.translationRequests.length, 0);
  // The host's line is put into Chinese for its reader; nothing else is.
  const response = await post(host, EN, { content: "I follow her in", kind: "do", characterId: ayla.id });
  const { messageId } = await response.json();
  assert.equal((await until("the host's line", () => translationOf(messageId))).content, chinese("I follow her in"));
  assert.equal(getCampaignMessage(messageId).original, undefined);
});

await test("a line that cannot be translated is posted as it was typed, and one refused is not paid for twice", async () => {
  model.translator(() => failure(500));
  const kept = getCampaignMessage((await (await post(reader, ZH, { content: "我躲起来", kind: "do" })).json()).messageId);
  assert.deepEqual([kept.content, kept.original], ["我躲起来", undefined]);
  model.translator(() => "I climb the wall");
  await lineForTable(world.campaign(), reader.id, "我爬上墙");
  assert.equal((await lineForTable(world.campaign(), reader.id, "我爬上墙")).content, "I climb the wall");
  assert.equal(model.translationRequests.length, 1);
});

await test("a passage is translated once for a language, dice and all, and told to the table", async () => {
  model.translator(chinese);
  const roll = "[roll:11111111-1111-4111-8111-111111111111]";
  const message = narrate(`Ayla swings. ${roll} The goblin reels.`);
  const told = await until("the passage", () => translationOf(message.id));
  assert.equal(told.content, chinese(`Ayla swings. ${roll} The goblin reels.`));
  assert.equal(told.locale, "zh");
  assert.equal(model.translationRequests.length, 1);
  assert.match(model.translationRequests[0].messages[0].content, /Write these names exactly as they are here, in their own letters: Ayla/);
  assert.doesNotMatch(model.translationRequests[0].messages[0].content, /Li Wei/, "only names the passage holds");
  const replayed = [];
  forEachEventSince(world.campaignId, message.seq, (event) => replayed.push(event), 500, reader.id);
  assert.ok(replayed.some((event) => event.type === "message_translated" && event.payload.messageId === message.id), "a screen that was away catches up");
});

await test("an edit and a reroll are translated anew, and an earlier take finds its own again", async () => {
  model.translator(chinese);
  const message = narrate("The first take.");
  await until("the first take", () => translationOf(message.id));
  const again = (row) => publishWithSeq(world.campaignId, allocateSeq(world.campaignId), "message_updated", { message: row });
  again(setMessageVariants(message.id, ["The first take.", "The second take."], 1, []));
  await until("the second take", () => translationOf(message.id).content.endsWith("The second take."));
  assert.equal(model.translationRequests.length, 2);
  again(setMessageVariants(message.id, ["The first take.", "The second take."], 0, []));
  await until("the first take again", () => translationOf(message.id).content.endsWith("The first take."));
  assert.equal(model.translationRequests.length, 2, "found, not made again");
  const sentSoFar = heard.reader.length;
  again(getCampaignMessage(message.id));
  await quiet();
  assert.equal(heard.reader.slice(sentSoFar).some((event) => event.type.startsWith("message_transl")), false, "a picture landing sends nothing");
  again(updateMessageContent(message.id, "The edited words.", []));
  await until("the edit", () => translationOf(message.id).content.endsWith("The edited words."));
  const shown = (await page(reader, ZH)).messages.find((row) => row.id === message.id);
  assert.match(shown.translation.content, /The edited words\.$/);
});

await test("going back to a take before the next one was translated brings its translation back", async () => {
  model.translator(chinese);
  const message = narrate("The gate is shut.");
  await until("the first take", () => translationOf(message.id));
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  model.translator(async (text) => {
    await gate;
    return chinese(text);
  });
  const again = (row) => publishWithSeq(world.campaignId, allocateSeq(world.campaignId), "message_updated", { message: row });
  const takes = ["The gate is shut.", "The gate stands open."];
  again(setMessageVariants(message.id, takes, 1, []));
  await until("the second take is asked for", () => model.translationRequests.length === 1);
  const sentSoFar = heard.reader.length;
  again(setMessageVariants(message.id, takes, 0, []));
  release();
  await until("the first take again", () => heard.reader.slice(sentSoFar).some((event) => event.type === "message_translated" && event.payload.messageId === message.id));
  assert.equal(translationOf(message.id).content, chinese("The gate is shut."));
});

await test("words that change while they are being translated are never sent in the old ones", async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  model.translator(async (text) => {
    if (text === "The old words.") await gate;
    return chinese(text);
  });
  const message = narrate("The old words.");
  await until("the model is asked", () => model.translationRequests.length === 1);
  publishWithSeq(world.campaignId, allocateSeq(world.campaignId), "message_updated", { message: updateMessageContent(message.id, "The new words.", []) });
  release();
  await until("the new words", () => translationOf(message.id));
  assert.equal(heard.reader.filter((event) => event.type === "message_translated" && event.payload.messageId === message.id).length, 1);
  assert.equal(translationOf(message.id).content, chinese("The new words."));
});

await test("a translation that fails says so, leaves the table's words, and can be asked for by hand", async () => {
  model.translator(() => failure(500));
  const message = narrate("A bell tolls.");
  await until("the failure", () => heard.reader.some((event) => event.type === "message_translating" && event.payload.messageId === message.id && event.payload.state === "failed"));
  assert.equal(translationOf(message.id), undefined);
  const ask = (user, headers, messageId = message.id) => as(user, headers, translateRoute.POST, { method: "POST", extra: { messageId } });
  assert.equal((await ask(reader, ZH)).status, 502);
  assert.equal((await ask(host, EN)).status, 400, "already in their language");
  assert.equal((await ask(reader, ZH, "nothing")).status, 404);
  assert.equal((await ask(world.addUser("stranger"), ZH)).status, 404, "nobody outside the table");
  model.translator(chinese);
  const answer = await ask(reader, ZH);
  assert.equal(answer.status, 200);
  assert.equal((await answer.json()).translation.content, chinese("A bell tolls."));
  assert.ok(translationOf(message.id), "and every screen that reads Chinese has it");
});

await test("an older page carries its translations too", async () => {
  const body = await (await as(reader, ZH, older.GET, { query: "?limit=100" })).json();
  assert.ok(body.messages.some((message) => message.translation?.locale === "zh"));
});

await test("a creature the GM keeps off the board is never named to the translator", async () => {
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  const [enemy] = world.enemies();
  const { getBattleMapForEncounter, getTokenByRef } = await import("../src/lib/db/battle-maps.ts");
  const map = getBattleMapForEncounter(world.encounter().id);
  getDatabase().prepare(`UPDATE battle_tokens SET hidden = 1 WHERE id = ?`).run(getTokenByRef(map.id, enemy.id).id);
  model.translator(chinese);
  const message = narrate(`${enemy.displayName} snarls in the dark.`);
  await until("the passage", () => translationOf(message.id));
  assert.equal(JSON.stringify(model.translationRequests).includes(enemy.displayName), false);
  assert.equal(JSON.stringify(translationOf(message.id)).includes(enemy.displayName), false);
});

await test("whispers and side chat are read by no translator", async () => {
  model.translator(chinese);
  const { insertWhisper } = await import("../src/lib/db/dm-whispers.ts");
  const { publishEphemeral } = await import("../src/lib/events.ts");
  insertWhisper(world.campaignId, null, [{ userId: reader.id, characterId: wei.id, characterName: "Li Wei" }], "The innkeeper is the thief.");
  publishEphemeral(world.campaignId, "side_activity", {});
  await quiet();
  assert.equal(model.translationRequests.length, 0);
  const rows = getDatabase().prepare(`SELECT content FROM message_translations`).all();
  assert.equal(JSON.stringify(rows).includes("innkeeper"), false);
});

await test("a paid model translates nothing until the host says yes", async () => {
  const before = getDatabase().prepare(`SELECT settings_json FROM campaigns WHERE id = ?`).get(world.campaignId).settings_json;
  const paid = { ...JSON.parse(before), customBaseUrl: "https://models.example.com/v1", customApiKey: "k", textProvider: "custom" };
  getDatabase().prepare(`UPDATE campaigns SET settings_json = ? WHERE id = ?`).run(JSON.stringify(paid), world.campaignId);
  assert.deepEqual(storyTranslationOf(getCampaignById(world.campaignId)), { cost: "paid", active: false });
  model.translator(chinese);
  const typed = await lineForTable(getCampaignById(world.campaignId), reader.id, "我睡觉");
  assert.deepEqual(typed, { content: "我睡觉", original: null });
  const shown = await page(reader, ZH);
  assert.equal(shown.storyLanguage.cost, "paid");
  assert.deepEqual(shown.storyLanguage.underWay, []);
  updateGameSettings(world.campaignId, { storyTranslation: true });
  assert.deepEqual(storyTranslationOf(getCampaignById(world.campaignId)), { cost: "paid", active: true });
  updateGameSettings(world.campaignId, { storyTranslation: false });

  // A free helper beside a paid storyteller: free, and never moved to the
  // paid one when the helper stops answering.
  const mixed = { ...paid, utilityProvider: "custom", utilityModel: "helper", utilityBaseUrl: "http://127.0.0.1:9/v1", utilityApiKey: "" };
  getDatabase().prepare(`UPDATE campaigns SET settings_json = ? WHERE id = ?`).run(JSON.stringify(mixed), world.campaignId);
  assert.deepEqual(storyTranslationOf(getCampaignById(world.campaignId)), { cost: "free", active: true });
  const dialled = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    dialled.push(String(url?.url ?? url));
    return realFetch(url, init);
  };
  try {
    assert.equal((await lineForTable(getCampaignById(world.campaignId), reader.id, "我醒来")).content, "我醒来");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(dialled.some((url) => url.includes("models.example.com")), false);
  getDatabase().prepare(`UPDATE campaigns SET settings_json = ? WHERE id = ?`).run(before, world.campaignId);
});

await test("the host's yes is theirs to give, and reaches the scene in play", async () => {
  model.translator(chinese);
  assert.equal((await as(reader, ZH, settingsRoute.PATCH, { method: "PATCH", body: { storyTranslation: true } })).status, 403);
  getDatabase().prepare(`DELETE FROM message_translations`).run();
  const response = await as(host, EN, settingsRoute.PATCH, { method: "PATCH", body: { storyTranslation: true } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).gameSettings.storyTranslation, true);
  await until("the scene in play", () => model.translationRequests.length > 0);
});

await test("a message taken out of the story takes its translations with it", async () => {
  model.translator(chinese);
  const message = narrate("A door slams.");
  await until("the passage", () => translationOf(message.id));
  getDatabase().prepare(`DELETE FROM campaign_messages WHERE id = ?`).run(message.id);
  assert.equal(getDatabase().prepare(`SELECT COUNT(*) AS n FROM message_translations WHERE message_id = ?`).get(message.id).n, 0);
});

// A page load is how a seat asks for the scene it is in, and a phone loads
// again each time it wakes: on a paid model each load used to pay twice more
// for every message that would not translate, and to reach ten further back.
await test("a reload asks again for nothing that just failed, and never reaches past the newest ten", async () => {
  const FR = { cookie: "odm_locale=fr", "accept-language": "fr-FR,fr;q=0.9" };
  model.translator((text) => `Le groupe avance prudemment dans la nuit, sans un mot. ${text}`);
  for (let n = 1; n <= 14; n += 1) narrate(`Milestone ${n} stands by the road.`);
  const idle = () => until("the lanes are empty", () => ![...(globalThis.__odmTranslationLanes?.values() ?? [])].some((lane) => lane.running || lane.waiting.length));
  await quiet();
  await idle();
  const frenchAsked = () => model.translationRequests.filter((body) => / into French\./.test(body.messages[0].content)).length;
  const third = world.addUser("third");
  world.addHero({ name: "Mireille", user: third });
  const asked = [];
  for (let load = 0; load < 3; load += 1) {
    const before = frenchAsked();
    await page(third, FR);
    await idle();
    asked.push(frenchAsked() - before);
  }
  assert.deepEqual(asked, [10, 0, 0], "ten the first time, and nothing further back after");

  getDatabase().prepare(`DELETE FROM message_translations WHERE locale = 'fr'`).run();
  model.translator(() => failure(500));
  await page(third, FR);
  await idle();
  assert.equal(frenchAsked(), 20, "two tries each");
  await page(third, FR);
  await idle();
  assert.equal(frenchAsked(), 20, "and no more by themselves");
  model.translator((text) => `Le groupe avance prudemment dans la nuit, sans un mot. ${text}`);
  const newest = listRecentMessages(world.campaignId).at(-1);
  const byHand = await as(third, FR, translateRoute.POST, { method: "POST", extra: { messageId: newest.id } });
  assert.equal(byHand.status, 200, "the reader's own press still asks");
});

model.close();
world.close();
finish();

// A session's recap in the campaign's Discord channel
// (src/lib/discord/recap-post.ts and recap-post-logic.ts): the post is the
// party's stored recap (where we left off, in short, a link back, a
// picture), never the GM's track; a table the AI runs posts on its own, a
// table a person runs waits for them; an edit updates the message already
// in the channel; Discord's "slow down" is waited out a few times and no
// more; a webhook Discord no longer knows stops the posts and tells whoever
// runs the story once. Discord itself is a stub on fetch: nothing leaves
// this machine.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { fakeModel } from "./lib/enforce-narrator.mjs";

const logic = await import("../src/lib/discord/recap-post-logic.ts");
const { DISCORD_LIMITS, DISCORD_FOOTER } = await import("../src/lib/discord/discord-logic.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// ---- the pure half ----

await test("the link back is offered only on an address the channel's readers can open", () => {
  assert.equal(logic.recapLink("https://table.example.org", "c1", 4), "https://table.example.org/campaigns/c1?recap=4");
  assert.equal(logic.recapLink("https://example.org/ogm/", "c 1", 2), "https://example.org/ogm/campaigns/c%201?recap=2", "a path prefix is kept");
  for (const home of [
    "",
    "not a url",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://192.168.1.20:3000",
    "http://10.0.0.5",
    "http://172.20.1.1",
    "http://gamebox.local",
    "http://gamebox",
    "http://[::1]:3000",
    "ftp://example.org",
    "https://user:pw@example.org",
  ]) {
    assert.equal(logic.recapLink(home, "c1", 1), "", home);
  }
});

const RECAP = {
  campaignTitle: "The Hollow Crown",
  number: 4,
  leftOff: "You stand before the sealed door of the Sunken Archive. Do you open it?",
  inShort: ["Kara bargained with Old Mara.", "The bridge fell under Brann."],
  link: "https://table.example.org/campaigns/c1?recap=4",
  pictureName: "scene.webp",
  endedAt: "2026-12-20T22:15:00.000Z",
};

await test("a recap post is one embed: the campaign, the session, where we left off, in short, the way back and the picture", () => {
  const payload = logic.sessionRecapPayload(RECAP);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.equal(payload.embeds.length, 1);
  const [embed] = payload.embeds;
  assert.deepEqual(embed.author, { name: "The Hollow Crown" });
  assert.equal(embed.title, "Session 4");
  assert.equal(embed.url, RECAP.link, "the title opens the recap");
  assert.equal(
    embed.description,
    "**Where we left off**\nYou stand before the sealed door of the Sunken Archive. Do you open it?\n\n**In short**\n• Kara bargained with Old Mara.\n• The bridge fell under Brann.\n\n[Read the whole recap](https://table.example.org/campaigns/c1?recap=4)",
  );
  assert.deepEqual(embed.image, { url: "attachment://scene.webp" });
  assert.deepEqual(payload.attachments, [{ id: 0, filename: "scene.webp" }]);
  assert.deepEqual(embed.footer, { text: DISCORD_FOOTER });
  assert.equal(embed.timestamp, RECAP.endedAt);
  assert.doesNotMatch(JSON.stringify(payload), /\u2014/, "no em dash in what is posted");
});

await test("with no public address and no picture the post has no link and no image, and an edit drops an old picture", () => {
  const payload = logic.sessionRecapPayload({ ...RECAP, link: "", pictureName: "" });
  const [embed] = payload.embeds;
  assert.equal(embed.url, undefined);
  assert.doesNotMatch(embed.description, /Read the whole recap/);
  assert.equal(embed.image, undefined);
  assert.deepEqual(payload.attachments, [], "listed empty, so an update removes the picture it no longer has");
});

await test("nothing in a recap pings, links somewhere else, or shouts as a heading", () => {
  const payload = logic.sessionRecapPayload({
    ...RECAP,
    campaignTitle: "@everyone's table",
    leftOff: "# The end <@12345> is near",
    inShort: ["> quoted [free gold](https://evil.example) @here", "-# small"],
  });
  const text = JSON.stringify(payload);
  assert.doesNotMatch(text, /@everyone|@here|<@1/);
  assert.doesNotMatch(payload.embeds[0].description, /\]\(https:\/\/evil/);
  assert.match(payload.embeds[0].description, /\\# The end/);
  assert.match(payload.embeds[0].description, /• \\> quoted/, "a quote mark shows as itself");
});

await test("a long recap keeps under every Discord limit, the bullets giving way first", () => {
  const payload = logic.sessionRecapPayload({
    ...RECAP,
    campaignTitle: "T".repeat(400),
    leftOff: "A sentence of where it stopped. ".repeat(200),
    inShort: Array.from({ length: 40 }, (_, at) => `Bullet ${at} ${"x".repeat(390)}.`),
  });
  const [embed] = payload.embeds;
  assert.ok(embed.author.name.length <= DISCORD_LIMITS.title);
  assert.ok(embed.description.length <= DISCORD_LIMITS.description, String(embed.description.length));
  assert.ok(logic.embedLength(embed) <= DISCORD_LIMITS.embedTotal, String(logic.embedLength(embed)));
  assert.match(embed.description, /\nand \d+ more\n/);
  assert.match(embed.description, /\[Read the whole recap\]\(https:\/\/table\.example\.org/, "the way back is never cut");
  assert.ok(logic.sessionRecapPayload({ ...RECAP, leftOff: "", inShort: [] }).embeds[0].description.startsWith("The session has ended."));
});

await test("the GM's one button: post, update after a change, post again, try again, or nothing", () => {
  const base = { connected: true, gone: false, hasRecap: true, state: null, changedSincePost: false };
  assert.equal(logic.recapPostAction(base), "post");
  assert.equal(logic.recapPostAction({ ...base, state: "review" }), "post");
  assert.equal(logic.recapPostAction({ ...base, state: "skipped" }), "post");
  assert.equal(logic.recapPostAction({ ...base, state: "posted" }), "again");
  assert.equal(logic.recapPostAction({ ...base, state: "posted", changedSincePost: true }), "update");
  assert.equal(logic.recapPostAction({ ...base, state: "failed" }), "retry");
  assert.equal(logic.recapPostAction({ ...base, state: "queued" }), null, "already on its way");
  assert.equal(logic.recapPostAction({ ...base, connected: false }), null);
  assert.equal(logic.recapPostAction({ ...base, gone: true }), null);
  assert.equal(logic.recapPostAction({ ...base, hasRecap: false }), null);
});

await test("a refused post is tried again on Discord's word, then after half a minute and two, and then not at all", () => {
  assert.equal(logic.nextRetryMs(1, 30_000), 30_000);
  assert.equal(logic.nextRetryMs(1, 5), 1_000, "at least a second");
  assert.equal(logic.nextRetryMs(1, 99_000_000), 3_600_000, "at most an hour");
  assert.equal(logic.nextRetryMs(1, null), 30_000);
  assert.equal(logic.nextRetryMs(2, null), 120_000);
  assert.equal(logic.nextRetryMs(logic.RECAP_POST_ATTEMPTS, 1_000), null);
});

// ---- through the routes ----

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const { getDatabase } = await import("../src/lib/db/core.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");
const { insertFact } = await import("../src/lib/db/facts.ts");
const { listNotifications } = await import("../src/lib/db/notifications.ts");
const { sessionRecapsSettled } = await import("../src/lib/dm/session-recap.ts");
const { getRecapPost } = await import("../src/lib/db/discord.ts");
const recapPost = await import("../src/lib/discord/recap-post.ts");
const discordRoute = await world.route("campaigns/[campaignId]/discord");
const sessionRoute = await world.route("campaigns/[campaignId]/session");
const recapRoute = await world.route("campaigns/[campaignId]/session-recaps/[number]");
const postRoute = await world.route("campaigns/[campaignId]/session-recaps/[number]/discord");
const shareRoute = await world.route("campaigns/[campaignId]/discord/share");

const ID = "123456789012345678";
const TOKEN = "AbCdEf_ghIJ-klmnOPqrstuVWXyz0123456789abcdefghijklmnopqrstuvwxyzAB";
const WEBHOOK = `https://discord.com/api/webhooks/${ID}/${TOKEN}`;
const realFetch = globalThis.fetch;
const sent = [];
const elsewhere = [];
// What Discord answers next, one per request; a 200 with a new message id
// when none is queued.
const answers = [];
let nextId = 900000000000000000n;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (/(^|\.)discord(app)?\.com$/.test(url.hostname)) {
    const method = init.method ?? "GET";
    if (method === "GET") {
      return new Response(JSON.stringify({ id: ID, name: "Session recaps", channel_id: "1" }), { status: 200 });
    }
    sent.push({ url: url.href, method, body: init.body });
    const answer = answers.shift();
    if (answer) {
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status, headers: answer.headers ?? {} });
    }
    nextId += 1n;
    return new Response(JSON.stringify({ id: String(nextId) }), { status: 200 });
  }
  if (url.hostname === "models.dev") {
    return new Response("", { status: 503 });
  }
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    elsewhere.push(url.href);
    return new Response("", { status: 503 });
  }
  return realFetch(input, init);
};
const payloadOf = (entry) => JSON.parse(entry.body.get("payload_json"));

world.addHero({ name: "Kara" });
const iris = world.addHero({ name: "Iris" });
const owner = world.owner;
const player = { id: iris.userId };
const params = { params: Promise.resolve({ campaignId: world.campaignId }) };
const numbered = (number) => ({ params: Promise.resolve({ campaignId: world.campaignId, number: String(number) }) });
const json = (method, body) =>
  new Request("http://x/", { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
async function call(handler, request, routeParams = params) {
  const response = await handler(request, routeParams);
  return { status: response.status, body: await response.json() };
}
async function settle() {
  await sessionRecapsSettled();
  await recapPost.discordRecapPostsSettled();
}
async function playAndEnd(lines, options = {}) {
  world.signIn(owner);
  assert.equal((await call(sessionRoute.POST, json("POST", { action: "start" }))).status, 200);
  for (const [who, text] of lines) world.say(who, text);
  const ended = await call(sessionRoute.POST, json("POST", { action: "end", ...options }));
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  assert.equal(ended.body.already, undefined, "a new session ended");
  await settle();
  return ended.body.sessionHold.number;
}

world.signIn(owner);
const saved = await call(discordRoute.PUT, json("PUT", { webhookUrl: WEBHOOK }));
assert.equal(saved.status, 200);

await test("the settings show the webhook masked with the name Discord gives it, never its address", async () => {
  assert.equal(saved.body.name, "Session recaps");
  assert.equal(saved.body.masked, "discord.com/api/webhooks/…5678/••••••••");
  const read = await call(discordRoute.GET, json("GET"));
  assert.equal(read.body.name, "Session recaps");
  assert.equal(read.body.reviewFirst, false, "the AI runs this table");
  assert.doesNotMatch(JSON.stringify(read.body), new RegExp(`${TOKEN}|${ID}`));
  world.signIn(player);
  assert.deepEqual((await call(discordRoute.GET, json("GET"))).body, { connected: true }, "a player learns only that there is one");
});

let first = 0;
await test("at a table the AI runs, the recap is posted once it is written, from the party's recap and never a secret", async () => {
  insertFact({ campaignId: world.campaignId, category: "npc", subject: "The abbot", fact: "The abbot is secretly a ghoul.", knownBy: "dm", source: "manual" });
  const generated = path.join(process.cwd(), "public", "generated");
  fs.mkdirSync(generated, { recursive: true });
  fs.writeFileSync(path.join(generated, "1700000000001-comfyui-door.png"), Buffer.from("full size"));
  fs.writeFileSync(path.join(generated, "1700000000001-comfyui-door.w1024.webp"), Buffer.from("smaller copy"));
  world.signIn(owner);
  world.say("player", "We climb the bell tower.");
  const scene = world.say("dm", "You ring the drowned bell, and a stair opens beneath it. Do you go down?");
  getDatabase().prepare(`UPDATE campaign_messages SET generated_image_json = ? WHERE id = ?`).run(
    JSON.stringify({ id: "p1", url: "/generated/1700000000001-comfyui-door.png", prompt: "", mode: "fast", aspect: "landscape", width: 1, height: 1 }),
    scene.id,
  );
  const before = sent.length;
  const ended = await call(sessionRoute.POST, json("POST", { action: "end" }));
  first = ended.body.sessionHold.number;
  await settle();
  const posts = sent.slice(before);
  assert.equal(posts.length, 1, "one post");
  assert.equal(posts[0].method, "POST");
  assert.equal(posts[0].url, `${WEBHOOK}?wait=true`, "asks for the message back, to edit it later");
  const payload = payloadOf(posts[0]);
  const [embed] = payload.embeds;
  assert.equal(embed.title, `Session ${first}`);
  assert.equal(embed.author.name, "Enforcement");
  assert.match(embed.description, /\*\*Where we left off\*\*/);
  assert.doesNotMatch(JSON.stringify(payload), /secretly a ghoul|For the GM/, "never the GM's track");
  assert.deepEqual(embed.image, { url: "attachment://scene.webp" }, "the session's last picture");
  assert.equal(await posts[0].body.get("files[0]").text(), "smaller copy");
  assert.equal(embed.url, undefined, "this server has no public address, so no link");
  const stored = getRecapPost(world.campaignId, first);
  assert.equal(stored.state, "posted");
  assert.match(stored.messageId, /^\d+$/);
  const view = await call(postRoute.GET, json("GET"), numbered(first));
  assert.equal(view.body.post.state, "posted");
  assert.equal(view.body.post.action, "again");
  assert.equal(view.body.post.channel, "Session recaps");
});

await test("only whoever runs the story sees or presses the post button", async () => {
  world.signIn(player);
  assert.equal((await call(postRoute.GET, json("GET"), numbered(first))).status, 403);
  assert.equal((await call(postRoute.POST, json("POST", { action: "post" }), numbered(first))).status, 403);
  world.signIn(owner);
  assert.equal((await call(postRoute.POST, json("POST", { action: "nonsense" }), numbered(first))).status, 400);
});

await test("an edit to the recap updates the message already in the channel; one deleted there is posted afresh", async () => {
  world.signIn(owner);
  const edited = await call(
    recapRoute.PATCH,
    json("PATCH", { party: { leftOff: "The stair waits below the bell. Who goes first?", inShort: ["The bell rang."], story: ["They rang the bell."] } }),
    numbered(first),
  );
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const view = await call(postRoute.GET, json("GET"), numbered(first));
  assert.equal(view.body.post.changedSincePost, true);
  assert.equal(view.body.post.action, "update");
  const messageId = getRecapPost(world.campaignId, first).messageId;
  const before = sent.length;
  const updated = await call(postRoute.POST, json("POST", { action: "post" }), numbered(first));
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.mode, "updated");
  const [patch] = sent.slice(before);
  assert.equal(patch.method, "PATCH");
  assert.equal(patch.url, `${WEBHOOK}/messages/${messageId}`);
  assert.match(payloadOf(patch).embeds[0].description, /The stair waits below the bell/);
  assert.equal(updated.body.post.action, "again", "up to date now");

  answers.push({ status: 404, body: { code: 10008, message: "Unknown Message" } });
  const again = await call(postRoute.POST, json("POST", { action: "post" }), numbered(first));
  assert.equal(again.status, 200);
  assert.equal(again.body.mode, "posted");
  const tail = sent.slice(-2).map((entry) => entry.method);
  assert.deepEqual(tail, ["PATCH", "POST"]);
  assert.notEqual(getRecapPost(world.campaignId, first).messageId, messageId);
});

await test("a recap written again, or an earlier session's backfill, posts nothing on its own", async () => {
  world.signIn(owner);
  const before = sent.length;
  assert.equal((await call(recapRoute.POST, json("POST", { action: "regenerate" }), numbered(first))).status, 200);
  await settle();
  assert.equal(sent.length, before);
  assert.equal((await call(postRoute.GET, json("GET"), numbered(first))).body.post.action, "update", "the GM can update the post");
});

await test("a session ended with \"do not post\" waits, and can still be posted by hand", async () => {
  const before = sent.length;
  const number = await playAndEnd([["dm", "A quiet night at the inn."]], { discordRecap: false });
  assert.equal(sent.length, before);
  assert.equal(getRecapPost(world.campaignId, number).state, "skipped");
  const posted = await call(postRoute.POST, json("POST", { action: "post" }), numbered(number));
  assert.equal(posted.status, 200);
  assert.equal(sent.length, before + 1);
});

await test("Discord's slow down is waited out at its word, a few times at most, and survives a restart", async () => {
  answers.push({ status: 429, body: { retry_after: 30, global: false }, headers: { "retry-after": "30" } });
  const number = await playAndEnd([["dm", "The caravan rolls on."]]);
  let stored = getRecapPost(world.campaignId, number);
  assert.equal(stored.state, "queued");
  const wait = Date.parse(stored.retryAt) - Date.now();
  assert.ok(wait > 25_000 && wait <= 30_000, String(wait));
  assert.match(stored.error, /slow down/);
  const view = (await call(postRoute.GET, json("GET"), numbered(number))).body.post;
  assert.equal(view.action, null, "already on its way");
  assert.ok(view.retryAt);

  // A restart: the timer went with the process; the row brings it back.
  getDatabase().prepare(`UPDATE session_discord_posts SET retry_at = ? WHERE campaign_id = ? AND number = ?`).run(new Date(Date.now() - 1000).toISOString(), world.campaignId, number);
  globalThis.__odmDiscordRecapPosts = undefined;
  const before = sent.length;
  recapPost.ensureDiscordRecapPosts();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await recapPost.discordRecapPostsSettled();
  assert.equal(sent.length, before + 1);
  assert.equal(getRecapPost(world.campaignId, number).state, "posted");

  // Three refusals in a row and it stops, saying so.
  answers.push({ status: 503 }, { status: 503 }, { status: 503 });
  const stubborn = await playAndEnd([["dm", "Rain on the road."]]);
  for (let tries = 0; tries < 2; tries += 1) {
    assert.equal(getRecapPost(world.campaignId, stubborn).state, "queued");
    await recapPost.send(world.campaignId, stubborn, { manual: false });
  }
  stored = getRecapPost(world.campaignId, stubborn);
  assert.equal(stored.state, "failed");
  assert.equal(stored.retryAt, null);
  assert.match(stored.error, /trouble/);
  assert.equal((await call(postRoute.GET, json("GET"), numbered(stubborn))).body.post.action, "retry");

  // An update that fails leaves the message where it was: the next try
  // edits it rather than posting the recap twice.
  const messageId = getRecapPost(world.campaignId, number).messageId;
  world.signIn(owner);
  assert.equal((await call(recapRoute.PATCH, json("PATCH", { party: { leftOff: "The caravan stops at the river.", inShort: ["The caravan rolled on."], story: ["It rolled on."] } }), numbered(number))).status, 200);
  answers.push({ status: 400, body: { code: 50035, message: "Invalid Form Body" } });
  assert.equal((await call(postRoute.POST, json("POST", { action: "post" }), numbered(number))).status, 502);
  assert.equal(getRecapPost(world.campaignId, number).state, "failed");
  const before2 = sent.length;
  const retried = await call(postRoute.POST, json("POST", { action: "post" }), numbered(number));
  assert.equal(retried.status, 200);
  assert.equal(retried.body.mode, "updated");
  assert.equal(sent[before2].method, "PATCH");
  assert.equal(sent[before2].url, `${WEBHOOK}/messages/${messageId}`);
});

await test("a deleted webhook stops the posts, tells whoever runs the story once, and a new one starts them again", async () => {
  const bellBefore = listNotifications(owner.id, 200).filter((row) => row.kind === "discord_webhook_gone").length;
  answers.push({ status: 404, body: { code: 10015, message: "Unknown Webhook" } });
  const number = await playAndEnd([["dm", "The tower falls silent."]]);
  assert.equal(getRecapPost(world.campaignId, number).state, "failed");
  const bells = listNotifications(owner.id, 200).filter((row) => row.kind === "discord_webhook_gone");
  assert.equal(bells.length, bellBefore + 1);
  assert.match(bells[0].body, /no longer exists/);
  assert.equal(bells[0].href, `/campaigns/${world.campaignId}?recap=${number}`);
  assert.equal(listNotifications(player.id, 200).filter((row) => row.kind === "discord_webhook_gone").length, 0, "a player is not told");
  world.signIn(owner);
  const settings = (await call(discordRoute.GET, json("GET"))).body;
  assert.equal(settings.gone, true);
  const view = (await call(postRoute.GET, json("GET"), numbered(number))).body.post;
  assert.equal(view.gone, true);
  assert.equal(view.action, null);
  assert.equal((await call(postRoute.POST, json("POST", { action: "post" }), numbered(number))).status, 409);

  const before = sent.length;
  await playAndEnd([["dm", "Silence again."]]);
  assert.equal(sent.length, before, "nothing tried against a gone webhook");
  assert.equal(listNotifications(owner.id, 200).filter((row) => row.kind === "discord_webhook_gone").length, bellBefore + 1, "told once");
  world.signIn(player);
  assert.deepEqual((await call(discordRoute.GET, json("GET"))).body, { connected: false }, "no Send to our Discord for players");
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: "image/png" }), "c.png");
  assert.equal((await call(shareRoute.POST, new Request("http://x/", { method: "POST", body: form }))).status, 409);

  world.signIn(owner);
  assert.equal((await call(discordRoute.PUT, json("PUT", { webhookUrl: WEBHOOK }))).status, 200);
  assert.equal((await call(discordRoute.GET, json("GET"))).body.gone, undefined);
  const retried = await call(postRoute.POST, json("POST", { action: "post" }), numbered(number));
  assert.equal(retried.status, 200);
});

await test("at a table a person runs, the recap waits for them to read it and post it", async () => {
  campaigns.setDmMode(world.campaignId, "human", owner.id);
  world.signIn(owner);
  assert.equal((await call(discordRoute.GET, json("GET"))).body.reviewFirst, true);
  const before = sent.length;
  const number = await playAndEnd([["dm", "The duke's envoy waits at the gate. Do you let her in?"]]);
  assert.equal(sent.length, before, "nothing posted on its own");
  const view = (await call(postRoute.GET, json("GET"), numbered(number))).body.post;
  assert.equal(view.state, "review");
  assert.equal(view.reviewFirst, true);
  assert.equal(view.action, "post");
  const posted = await call(postRoute.POST, json("POST", { action: "post" }), numbered(number));
  assert.equal(posted.status, 200);
  assert.equal(posted.body.mode, "posted");
  assert.equal(sent.length, before + 1);
  assert.equal(posted.body.post.state, "posted");
});

await test("nothing was sent anywhere but Discord, and no address reached a log-shaped answer", () => {
  assert.deepEqual(elsewhere, []);
  for (const entry of sent) {
    assert.equal(new URL(entry.url).hostname, "discord.com");
  }
  const rows = getDatabase().prepare(`SELECT * FROM session_discord_posts`).all();
  assert.doesNotMatch(JSON.stringify(rows), new RegExp(TOKEN));
});

model.close();
world.close();
globalThis.fetch = realFetch;
console.log(`\n${passed} Discord recap checks passed.`);

// A campaign's Discord channel through its routes (docs/sharing.md): only
// whoever may change the campaign's settings sets or tests the webhook, a
// member learns only whether there is one, the address never reaches the
// table, a member's share goes to Discord as a PNG or a PDF a few at a time,
// and ending a session posts its recap once, written from what the party saw,
// unless the GM said not to this time. Discord itself is a stub on fetch:
// nothing leaves this machine, and every request is checked to go to
// discord.com only.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const { getDatabase } = await import("../src/lib/db/core.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");
const { insertFact } = await import("../src/lib/db/facts.ts");
const { insertQuest } = await import("../src/lib/db/quests.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
const { listEventsSince } = await import("../src/lib/events.ts");
const { discordRecapsSettled } = await import("../src/lib/discord/session-recap.ts");
const discordRoute = await world.route("campaigns/[campaignId]/discord");
const shareRoute = await world.route("campaigns/[campaignId]/discord/share");
const sessionRoute = await world.route("campaigns/[campaignId]/session");
const campaignRoute = await world.route("campaigns/[campaignId]");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// ---- Discord, stubbed ----
const ID = "123456789012345678";
const TOKEN = "AbCdEf_ghIJ-klmnOPqrstuVWXyz0123456789abcdefghijklmnopqrstuvwxyzAB";
const WEBHOOK = `https://discord.com/api/webhooks/${ID}/${TOKEN}`;
const realFetch = globalThis.fetch;
const discord = [];
const elsewhere = [];
let webhookStatus = 200;
let postStatus = 204;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (/(^|\.)discord(app)?\.com$/.test(url.hostname)) {
    discord.push({ url: url.href, method: init.method ?? "GET", body: init.body, redirect: init.redirect });
    if ((init.method ?? "GET") === "GET") {
      return new Response(JSON.stringify({ id: ID, channel_id: "1" }), { status: webhookStatus });
    }
    return new Response(null, { status: postStatus });
  }
  // The model registry's catalog lookup is the server's own, not a post:
  // answered here so the suite never reaches the network.
  if (url.hostname === "models.dev") {
    return new Response("", { status: 503 });
  }
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    elsewhere.push(url.href);
    return new Response("", { status: 503 });
  }
  return realFetch(input, init);
};
const posts = () => discord.filter((entry) => entry.method === "POST");
function payloadOf(entry) {
  return JSON.parse(entry.body.get("payload_json"));
}

// ---- the table ----
world.addHero({ name: "Kara" });
const iris = world.addHero({ name: "Iris" });
const owner = world.owner;
const player = { id: iris.userId };
const params = { params: Promise.resolve({ campaignId: world.campaignId }) };
const json = (method, body) =>
  new Request("http://x/", { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
async function call(handler, request) {
  const response = await handler(request, params);
  return { status: response.status, body: await response.json() };
}

await test("a member learns only whether there is a channel; whoever runs the story may also manage it", async () => {
  world.signIn(player);
  assert.deepEqual((await call(discordRoute.GET, json("GET"))).body, { connected: false });
  world.signIn(owner);
  assert.deepEqual((await call(discordRoute.GET, json("GET"))).body, { connected: false, canManage: true });
});

await test("a player cannot set the channel; a bad or unknown webhook is refused in plain words and not saved", async () => {
  world.signIn(player);
  assert.equal((await call(discordRoute.PUT, json("PUT", { webhookUrl: WEBHOOK }))).status, 403);
  world.signIn(owner);
  const bad = await call(discordRoute.PUT, json("PUT", { webhookUrl: "https://evil.example/api/webhooks/1/2" }));
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /webhook/);
  assert.equal(discord.length, 0, "a refused address is never asked");
  webhookStatus = 404;
  const unknown = await call(discordRoute.PUT, json("PUT", { webhookUrl: WEBHOOK }));
  assert.equal(unknown.status, 400);
  assert.match(unknown.body.error, /does not know that webhook/);
  assert.doesNotMatch(unknown.body.error, new RegExp(TOKEN));
  webhookStatus = 200;
  assert.equal(getDatabase().prepare(`SELECT discord_json FROM campaigns WHERE id = ?`).get(world.campaignId).discord_json, "");
});

await test("a webhook Discord knows is saved after one check that follows no redirect", async () => {
  world.signIn(owner);
  const before = discord.length;
  const saved = await call(discordRoute.PUT, json("PUT", { webhookUrl: `https://discordapp.com/api/webhooks/${ID}/${TOKEN}` }));
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body, { connected: true, canManage: true });
  const check = discord.slice(before);
  assert.equal(check.length, 1);
  assert.equal(check[0].url, WEBHOOK, "rebuilt on discord.com");
  assert.equal(check[0].redirect, "error");
  world.signIn(player);
  assert.deepEqual((await call(discordRoute.GET, json("GET"))).body, { connected: true });
});

await test("the webhook never reaches the table: not the campaign, its page, its events or a clone", async () => {
  const campaign = campaigns.getCampaignById(world.campaignId);
  assert.doesNotMatch(JSON.stringify(campaign), new RegExp(TOKEN));
  assert.doesNotMatch(JSON.stringify(campaigns.publicCampaign(campaign)), new RegExp(TOKEN));
  for (const who of [owner, player]) {
    world.signIn(who);
    const page = await campaignRoute.GET(json("GET"), params);
    assert.equal(page.status, 200);
    assert.doesNotMatch(await page.text(), new RegExp(TOKEN), "the campaign's page");
    assert.doesNotMatch(JSON.stringify(await (await discordRoute.GET(json("GET"), params)).json()), new RegExp(`${TOKEN}|webhooks`));
  }
  assert.doesNotMatch(JSON.stringify(listEventsSince(world.campaignId, 0, 5000)), new RegExp(TOKEN));
  const copy = cloneCampaign(owner.id, world.campaignId);
  assert.ok(!("error" in copy), JSON.stringify(copy));
  assert.equal(getDatabase().prepare(`SELECT discord_json FROM campaigns WHERE id = ?`).get(copy.campaign.id).discord_json, "", "a copy has no channel");
});

await test("the test post says hello in the channel and is remembered for the settings row", async () => {
  world.signIn(player);
  assert.equal((await call(discordRoute.POST, json("POST", { action: "test" }))).status, 403);
  world.signIn(owner);
  const before = posts().length;
  const sent = await call(discordRoute.POST, json("POST", { action: "test" }));
  assert.equal(sent.status, 200);
  assert.equal(sent.body.lastPost.ok, true);
  assert.equal(sent.body.lastPost.kind, "test");
  const [post] = posts().slice(before);
  assert.equal(post.url, WEBHOOK);
  assert.equal(post.redirect, "error");
  const payload = payloadOf(post);
  assert.match(payload.content, /Open Game Master is connected to this channel\. Session recaps from Enforcement will appear here\./);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.equal((await call(discordRoute.GET, json("GET"))).body.lastPost.kind, "test");
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
function shareRequest(bytes, name, caption, type = "image/png") {
  const form = new FormData();
  form.set("file", new Blob([bytes], { type }), name);
  form.set("caption", caption);
  return new Request("http://x/", { method: "POST", body: form });
}

await test("a member's card goes to the channel with its caption, and nobody is pinged", async () => {
  world.signIn(player);
  const before = posts().length;
  const sent = await call(shareRoute.POST, shareRequest(PNG, "Iris card.png", "Iris rolled a 20! @everyone"));
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const [post] = posts().slice(before);
  const payload = payloadOf(post);
  assert.match(payload.content, /Iris rolled a 20!/);
  assert.doesNotMatch(payload.content, /@everyone/);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.deepEqual(payload.attachments, [{ id: 0, filename: "Iris-card.png" }]);
  const file = post.body.get("files[0]");
  assert.equal(file.type, "image/png");
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), PNG);
});

await test("anything but a PNG or a PDF is refused, and a member is held to one share every ten seconds", async () => {
  const other = world.addHero({ name: "Sefa" });
  world.signIn({ id: other.userId });
  const svg = await call(shareRoute.POST, shareRequest(new TextEncoder().encode("<svg/>"), "x.png", ""));
  assert.equal(svg.status, 400);
  assert.match(svg.body.error, /PNG.*PDF/);
  const pdf = await call(shareRoute.POST, shareRequest(new TextEncoder().encode("%PDF-1.7\n"), "sheet.pdf", "My sheet", "application/pdf"));
  assert.equal(pdf.status, 200);
  const again = await call(shareRoute.POST, shareRequest(PNG, "card.png", ""));
  assert.equal(again.status, 429);
  assert.match(again.body.error, /Try again in \d+ seconds/);
});

await test("ending a session posts its recap once, written from what the party saw", async () => {
  getDatabase().prepare(`UPDATE campaigns SET story_arc_json = ? WHERE id = ?`).run(
    JSON.stringify({ worldArcs: [{ name: "The Drowned King", rung: 0, rungs: ["The king wakes beneath the bell"], status: "active" }] }),
    world.campaignId,
  );
  insertFact({ campaignId: world.campaignId, category: "npc", subject: "The abbot", fact: "The abbot is secretly a ghoul.", knownBy: "dm", source: "manual" });
  insertFact({ campaignId: world.campaignId, category: "location", subject: "The bell", fact: "The bell tower stands over the marsh.", knownBy: "party", source: "manual" });
  insertQuest({ campaignId: world.campaignId, title: "Unmask the Abbot", visibility: "dm" });
  world.say("player", "We climb the bell tower.");
  const scene = world.say("dm", "You climb the bell tower and ring the drowned bell. The marsh falls silent.");
  // The session's picture, painted with its 1024-wide copy beside it: the
  // copy is the one attached.
  const generated = path.join(process.cwd(), "public", "generated");
  fs.mkdirSync(generated, { recursive: true });
  fs.writeFileSync(path.join(generated, "1700000000000-comfyui-bell.png"), Buffer.from("full size"));
  fs.writeFileSync(path.join(generated, "1700000000000-comfyui-bell.w1024.webp"), Buffer.from("smaller copy"));
  getDatabase().prepare(`UPDATE campaign_messages SET generated_image_json = ? WHERE id = ?`).run(
    JSON.stringify({ id: "p1", url: "/generated/1700000000000-comfyui-bell.png", prompt: "", mode: "fast", aspect: "landscape", width: 1, height: 1 }),
    scene.id,
  );
  model.script([reply({ text: "You climbed the bell tower and rang the drowned bell.\n\nThe marsh fell silent around you.\n\nNext time: the stair beneath the bell." })]);
  world.signIn(owner);
  const before = posts().length;
  const ended = await call(sessionRoute.POST, json("POST", { action: "end" }));
  assert.equal(ended.status, 200);
  assert.equal(ended.body.already, undefined);
  await discordRecapsSettled();
  const sent = posts().slice(before);
  assert.equal(sent.length, 1, "one recap");
  assert.equal(sent[0].url, WEBHOOK);
  const [embed] = payloadOf(sent[0]).embeds;
  assert.equal(embed.title, "Session 1 · Enforcement");
  assert.match(embed.description, /rang the drowned bell/);
  assert.match(embed.description, /Next time: the stair beneath the bell\./);
  assert.match(embed.footer.text, /Open Game Master/);
  assert.deepEqual(payloadOf(sent[0]).allowed_mentions, { parse: [] });
  assert.deepEqual(embed.image, { url: "attachment://scene-1.webp" });
  assert.deepEqual(payloadOf(sent[0]).attachments, [{ id: 0, filename: "scene-1.webp" }]);
  assert.equal(await sent[0].body.get("files[0]").text(), "smaller copy");

  const asked = JSON.stringify(model.requests.at(-1));
  assert.match(asked, /ring the drowned bell/, "the session's own lines");
  assert.match(asked, /The bell tower stands over the marsh/, "a fact the party knows");
  assert.match(asked, /Next time:/);
  assert.doesNotMatch(asked, /secretly a ghoul/, "never a GM secret");
  assert.doesNotMatch(asked, /Unmask the Abbot/, "never the GM's quest");
  assert.doesNotMatch(asked, /Drowned King|king wakes/, "never a world arc");
  assert.equal((await call(discordRoute.GET, json("GET"))).body.lastPost.kind, "recap");

  const repeat = await call(sessionRoute.POST, json("POST", { action: "end" }));
  assert.equal(repeat.body.already, true);
  await discordRecapsSettled();
  assert.equal(posts().length, before + 1, "a repeat press posts nothing");
});

await test("a session ended with the box unticked posts nothing, nor one with no channel", async () => {
  world.signIn(owner);
  assert.equal((await call(sessionRoute.POST, json("POST", { action: "start" }))).status, 200);
  const before = posts().length;
  assert.equal((await call(sessionRoute.POST, json("POST", { action: "end", discordRecap: false }))).status, 200);
  await discordRecapsSettled();
  assert.equal(posts().length, before);
  assert.equal((await call(sessionRoute.POST, json("POST", { action: "start" }))).status, 200);
  assert.deepEqual((await call(discordRoute.PUT, json("PUT", { webhookUrl: null }))).body, { connected: false, canManage: true });
  assert.equal((await call(sessionRoute.POST, json("POST", { action: "end" }))).status, 200);
  await discordRecapsSettled();
  assert.equal(posts().length, before);
  world.signIn(player);
  const share = await call(shareRoute.POST, shareRequest(PNG, "card.png", ""));
  assert.equal(share.status, 409);
  assert.match(share.body.error, /no Discord channel/);
});

await test("a recap Discord refuses is remembered in plain words, without the address", async () => {
  world.signIn(owner);
  assert.equal((await call(discordRoute.PUT, json("PUT", { webhookUrl: WEBHOOK }))).status, 200);
  assert.equal((await call(sessionRoute.POST, json("POST", { action: "start" }))).status, 200);
  postStatus = 404;
  model.script([reply({ text: "You rested.\n\nNext time: the road." })]);
  assert.equal((await call(sessionRoute.POST, json("POST", { action: "end" }))).status, 200);
  await discordRecapsSettled();
  postStatus = 204;
  const { lastPost } = (await call(discordRoute.GET, json("GET"))).body;
  assert.equal(lastPost.ok, false);
  assert.equal(lastPost.kind, "recap");
  assert.match(lastPost.error, /no longer exists/);
  assert.doesNotMatch(JSON.stringify(lastPost), new RegExp(TOKEN));
});

await test("nothing was sent anywhere but Discord and this machine", () => {
  assert.deepEqual(elsewhere, []);
  for (const entry of discord) {
    assert.equal(new URL(entry.url).hostname, "discord.com");
  }
});

model.close();
world.close();
globalThis.fetch = realFetch;
console.log(`\n${passed} Discord route checks passed.`);

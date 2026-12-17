// Posting to a campaign's Discord channel, the pure half
// (src/lib/discord/discord-logic.ts): the only addresses the server will
// post to, the shape and limits of what it posts, the session's highlights,
// and the limits on a member's share. Pure: no database, no network.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const logic = await import("../src/lib/discord/discord-logic.ts");
const {
  parseWebhookUrl,
  readDiscordLink,
  neutralizeMentions,
  cutAtSentence,
  safeFileName,
  shareFileName,
  recapPayload,
  sharePayload,
  helloPayload,
  sessionHighlights,
  recapInstruction,
  cleanRecap,
  fallbackRecap,
  sniffShareFile,
  shareAllowed,
  discordErrorWords,
  retryAfterMs,
  DISCORD_LIMITS,
  DISCORD_FOOTER,
} = logic;

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const ID = "123456789012345678";
const TOKEN = "AbCdEf_ghIJ-klmnOPqrstuVWXyz0123456789abcdefghijklmnopqrstuvwxyzAB";
const GOOD = `https://discord.com/api/webhooks/${ID}/${TOKEN}`;

test("a webhook copied from Discord is accepted and kept on discord.com", () => {
  assert.deepEqual(parseWebhookUrl(GOOD), { ok: true, url: GOOD, id: ID });
  for (const host of ["discordapp.com", "ptb.discord.com", "canary.discord.com", "ptb.discordapp.com", "canary.discordapp.com", "DISCORD.com"]) {
    const parsed = parseWebhookUrl(`https://${host}/api/webhooks/${ID}/${TOKEN}`);
    assert.equal(parsed.ok, true, host);
    assert.equal(parsed.url, GOOD, `${host} is rebuilt on discord.com`);
  }
  assert.equal(parseWebhookUrl(`  ${GOOD}/  `).url, GOOD, "spaces and a trailing slash go");
});

test("anything else is refused in plain words: the server posts to Discord only", () => {
  const refused = [
    `http://discord.com/api/webhooks/${ID}/${TOKEN}`,
    `https://evil.example/api/webhooks/${ID}/${TOKEN}`,
    `https://discord.com.evil.example/api/webhooks/${ID}/${TOKEN}`,
    `https://evildiscord.com/api/webhooks/${ID}/${TOKEN}`,
    `https://discord.com/api/webhooks/${ID}/${TOKEN}?wait=true`,
    `https://discord.com/api/webhooks/${ID}/${TOKEN}?thread_id=1`,
    `https://discord.com/api/webhooks/${ID}/${TOKEN}#x`,
    `https://user:pass@discord.com/api/webhooks/${ID}/${TOKEN}`,
    `https://discord.com:8443/api/webhooks/${ID}/${TOKEN}`,
    `https://discord.com/api/webhooks/notanumber/${TOKEN}`,
    `https://discord.com/api/webhooks/${ID}/${TOKEN}/github`,
    `https://discord.com/api/webhooks/${ID}/${TOKEN}/messages/1`,
    `https://discord.com/api/webhooks/${ID}`,
    `https://discord.com/api/v10/webhooks/${ID}/${TOKEN}`,
    `https://discord.com/api/webhooks/../../users/${ID}/${TOKEN}`,
    `https://discord.com/api/webhooks/${ID}/short`,
    "discord.com/api/webhooks/1/2",
    "not a url",
    "",
    null,
    42,
  ];
  for (const raw of refused) {
    const parsed = parseWebhookUrl(raw);
    assert.equal(parsed.ok, false, String(raw));
    assert.match(parsed.error, /webhook/i, "the refusal says what to paste");
    assert.doesNotMatch(parsed.error, new RegExp(TOKEN), "a refusal never repeats the token");
  }
  assert.match(parseWebhookUrl(`http://discord.com/api/webhooks/${ID}/${TOKEN}`).error, /https:\/\//);
});

test("a stored row reads back only while its address still passes the guard", () => {
  assert.equal(readDiscordLink(""), null);
  assert.equal(readDiscordLink("{"), null);
  assert.equal(readDiscordLink(JSON.stringify({ webhookUrl: "https://evil.example/api/webhooks/1/2" })), null);
  const lastPost = { at: "2026-12-16T00:00:00.000Z", ok: false, kind: "recap", error: "Discord did not take the post." };
  assert.deepEqual(readDiscordLink(JSON.stringify({ webhookUrl: GOOD, lastPost })), { webhookUrl: GOOD, lastPost });
  assert.deepEqual(readDiscordLink(JSON.stringify({ webhookUrl: GOOD, lastPost: { at: 1 } })), { webhookUrl: GOOD });
});

test("@everyone, @here and <@id> mentions are broken so nothing pings", () => {
  const text = neutralizeMentions("Hey @everyone and @HERE, <@123> and <@&456> and <@!789> and me@example.com");
  assert.doesNotMatch(text, /@everyone|@here/i);
  assert.doesNotMatch(text, /<@[!&]?\d/);
  assert.match(text, /me@example\.com/, "an ordinary @ is left alone");
});

test("text is cut at a sentence end, or a space, never past the limit", () => {
  assert.equal(cutAtSentence("Short.", 100), "Short.");
  const long = `${"The party walked on. ".repeat(40)}And then`;
  const cut = cutAtSentence(long, 200);
  assert.ok(cut.length <= 200);
  assert.match(cut, /on\.$/);
  const words = cutAtSentence("word ".repeat(100), 50);
  assert.ok(words.length <= 50);
  assert.match(words, /…$/);
  const solid = cutAtSentence("x".repeat(500), 40);
  assert.ok(solid.length <= 40);
});

test("file names are safe for attachment:// and keep their extension", () => {
  assert.equal(safeFileName("My Card (1).png", "share.png"), "My-Card-1-.png");
  assert.equal(safeFileName("../../etc/passwd", "share.png"), "share.png");
  assert.equal(safeFileName("", "share.pdf"), "share.pdf");
  assert.equal(shareFileName("Iris card.PNG", "png"), "Iris-card.png", "the extension is what the bytes are");
  assert.equal(shareFileName("sheet.png", "pdf"), "sheet.pdf");
  assert.equal(shareFileName("", "png"), "share.png");
});

test("a recap is one embed with the story, the highlights, a picture and the footer, and pings nobody", () => {
  const payload = recapPayload({
    sessionNumber: 4,
    campaignTitle: "The Hollow @everyone Crown",
    recap: "You reached the bell tower. @here it rang.\n\nNext time: the drowned stair.",
    highlights: [
      { name: "Fights", lines: ["Victory in 3 rounds, 4 foes down"] },
      { name: "Empty", lines: [] },
    ],
    pictureNames: ["scene-1.webp", "scene-2.png"],
  });
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.equal(payload.embeds.length, 1);
  const [embed] = payload.embeds;
  assert.match(embed.title, /^Session 4 · The Hollow/);
  assert.doesNotMatch(JSON.stringify(payload), /@everyone|@here/);
  assert.match(embed.description, /Next time: the drowned stair\./);
  assert.deepEqual(embed.fields, [{ name: "Fights", value: "• Victory in 3 rounds, 4 foes down" }]);
  assert.deepEqual(embed.image, { url: "attachment://scene-1.webp" });
  assert.deepEqual(embed.footer, { text: DISCORD_FOOTER });
  assert.deepEqual(payload.attachments, [{ id: 0, filename: "scene-1.webp" }, { id: 1, filename: "scene-2.png" }]);
  assert.doesNotMatch(JSON.stringify(payload), /\u2014/, "no em dash in what is posted");
});

test("a recap keeps under every Discord limit", () => {
  const lines = Array.from({ length: 80 }, (_, at) => `Line ${at} ${"x".repeat(60)}`);
  const payload = recapPayload({
    sessionNumber: 12,
    campaignTitle: "T".repeat(400),
    recap: "A sentence of the story. ".repeat(600),
    highlights: Array.from({ length: 12 }, (_, at) => ({ name: `Heading ${at} ${"h".repeat(300)}`, lines })),
    pictureNames: [],
  });
  const [embed] = payload.embeds;
  assert.ok(embed.title.length <= DISCORD_LIMITS.title);
  assert.ok(embed.description.length <= DISCORD_LIMITS.description);
  assert.ok(embed.fields.length <= 8, "at most eight highlight rows");
  for (const field of embed.fields) {
    assert.ok(field.name.length <= DISCORD_LIMITS.fieldName);
    assert.ok(field.value.length <= DISCORD_LIMITS.fieldValue, `${field.value.length}`);
    assert.match(field.value, /and \d+ more$/);
  }
  const total = embed.title.length + embed.description.length + embed.footer.text.length + embed.fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0);
  assert.ok(total <= DISCORD_LIMITS.embedTotal, `${total}`);
  assert.equal(embed.image, undefined, "no picture, no image");
  assert.equal(payload.attachments, undefined);
});

test("a session with nothing to say still posts that it ended", () => {
  const payload = recapPayload({ sessionNumber: 1, campaignTitle: "X", recap: "", highlights: [], pictureNames: [] });
  assert.equal(payload.embeds[0].description, "The session has ended.");
});

test("a share is its caption as the message text, one attachment, and pings nobody", () => {
  const payload = sharePayload(`Look @everyone! ${"word ".repeat(600)}`, "card.png");
  assert.ok(payload.content.length <= DISCORD_LIMITS.content);
  assert.doesNotMatch(payload.content, /@everyone/);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.deepEqual(payload.attachments, [{ id: 0, filename: "card.png" }]);
  assert.equal(sharePayload("", "card.png").content, undefined, "no caption, no text");
  assert.match(helloPayload("The Hollow Crown").content, /Session recaps from The Hollow Crown will appear here\./);
  assert.deepEqual(helloPayload("x").allowed_mentions, { parse: [] });
});

test("the highlights are the session's fights, deeds, party quests and closed chapters", () => {
  const highlights = sessionHighlights({
    fights: [
      { outcome: "victory", rounds: 3, kills: 4, fled: 0, spared: 1 },
      { outcome: "party_fled", rounds: 1, kills: 0 },
    ],
    deeds: [
      { kind: "level_up", summary: "Kara reached level 4." },
      { kind: "level_up", summary: "Kara reached level 4." },
      { kind: "death", summary: "Iris fell to the ghoul." },
      { kind: "item", summary: "Acquired Bell of Warding." },
      { kind: "achievement", summary: "Rang the drowned bell." },
      { kind: "relationship", summary: "Kara and the abbot argued." },
    ],
    quests: [
      { title: "The Drowned Bell", status: "done", visibility: "party", updatedAt: "2026-12-16T20:00:00.000Z" },
      { title: "The Abbot's Secret", status: "done", visibility: "dm", updatedAt: "2026-12-16T20:00:00.000Z" },
      { title: "Old Business", status: "done", visibility: "party", updatedAt: "2026-12-01T20:00:00.000Z" },
      { title: "Still Open", status: "active", visibility: "party", updatedAt: "2026-12-16T20:00:00.000Z" },
    ],
    chapters: [
      { index: 2, title: "Into the Marsh", status: "closed", seqEnd: 50 },
      { index: 3, title: "The Bell Tower", status: "closed", seqEnd: 120 },
      { index: 4, title: "", status: "open", seqEnd: null },
    ],
    span: { fromSeq: 100, toSeq: 200, startedAt: "2026-12-16T18:00:00.000Z" },
  });
  const by = Object.fromEntries(highlights.map((highlight) => [highlight.name, highlight.lines]));
  assert.deepEqual(by.Fights, ["Victory in 3 rounds, 4 foes down, 1 spared", "The party fled in 1 round"]);
  assert.deepEqual(by["Level ups"], ["Kara reached level 4."], "one deed once");
  assert.deepEqual(by.Fallen, ["Iris fell to the ghoul."]);
  assert.deepEqual(by["Found and earned"], ["Acquired Bell of Warding.", "Rang the drowned bell."]);
  assert.deepEqual(by["Quests completed"], ["The Drowned Bell"], "not the GM's secret quest, not one finished before the session");
  assert.deepEqual(by["Chapters closed"], ["Chapter 3: The Bell Tower"]);
  assert.equal(sessionHighlights({ fights: [], deeds: [], quests: [], chapters: [], span: { fromSeq: 1, toSeq: 2, startedAt: "" } }).length, 0);
});

test("the recap is asked for in the players' terms, and cleaned before it is posted", () => {
  const ask = recapInstruction(4);
  assert.match(ask, /session 4/);
  assert.match(ask, /Two short paragraphs/);
  assert.match(ask, /"Next time:"/);
  assert.match(ask, /no secrets/);
  assert.match(ask, /no dice rolls/);
  assert.doesNotMatch(ask, /\u2014/);
  assert.equal(cleanRecap("You won [roll: 1d20+5 = 17]. @everyone cheered.\n\n\n\nNext time: more."), "You won . @\u200beveryone cheered.\n\nNext time: more.");
  assert.equal(fallbackRecap([{ title: "The Bell Tower", summary: "You rang it." }, { title: "", summary: "  " }]), "The Bell Tower: You rang it.");
});

test("a share is a PNG or a PDF by its first bytes, nothing else", () => {
  assert.equal(sniffShareFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), "png");
  assert.equal(sniffShareFile(new TextEncoder().encode("%PDF-1.7\n")), "pdf");
  assert.equal(sniffShareFile(new TextEncoder().encode("<svg></svg>")), null);
  assert.equal(sniffShareFile(new Uint8Array([0xff, 0xd8, 0xff])), null, "not a JPEG either");
  assert.equal(sniffShareFile(new Uint8Array([])), null);
});

test("a member shares at most once every ten seconds and twenty times an hour", () => {
  const now = 10_000_000;
  assert.deepEqual(shareAllowed([], now), { ok: true });
  assert.deepEqual(shareAllowed([now - 4_000], now), { ok: false, retryAfterSec: 6 });
  assert.deepEqual(shareAllowed([now - 10_000], now), { ok: true });
  const busy = Array.from({ length: 20 }, (_, at) => now - 3_000_000 + at * 60_000);
  const verdict = shareAllowed(busy, now);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.retryAfterSec, 600);
  assert.deepEqual(shareAllowed(busy.map((at) => at - 3_600_000), now), { ok: true }, "an hour ago no longer counts");
});

test("Discord's refusals are said plainly, and a 429 is waited out a few seconds at most", () => {
  for (const status of [401, 403, 404]) {
    assert.equal(discordErrorWords(status), "Discord says this channel's webhook no longer exists. Paste a new one in the campaign's settings.");
  }
  assert.match(discordErrorWords(413), /large/);
  assert.match(discordErrorWords(500), /trouble/);
  assert.equal(retryAfterMs(1.5, null), 1500);
  assert.equal(retryAfterMs(undefined, "2"), 2000);
  assert.equal(retryAfterMs(60, null), 5000, "capped");
  assert.equal(retryAfterMs("x", null), 1000);
});

console.log(`\n${passed} Discord logic checks passed.`);

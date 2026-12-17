// Share to socials (docs/sharing.md): what a share card says, how it is laid
// out on each shape, the caption and tags that go with it, the credit the
// PNG carries in its own bytes, and the credit a shared PDF carries. The
// renderer in the browser only runs these steps; everything that decides
// what a card shows is here.
import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);

const { CARD_CREDIT, CARD_SIZES, CARD_SHAPES, cardHasAi, clampLines, fitBody, layoutCard, pictureKeys, wrapText } = await import("../src/lib/share/card-logic.ts");
const { CREDIT_LINE, OGM_SITE, buildCaption, captionWords, normalizeTag, parseTags, shareFileName, SUGGESTED_TAGS } = await import("../src/lib/share/caption-logic.ts");
const { AI_SOURCE_TYPE, crc32, isPng, readPngText, withShareText } = await import("../src/lib/share/png-text-logic.ts");
const specs = await import("../src/lib/share/specs-logic.ts");
const { mastodonHref, socialTargets } = await import("../src/lib/share/social-logic.ts");
const { addPdfCredit, PDF_CREDIT_TEXT } = await import("../src/lib/pdf/credit.ts");
const { PDFDocument, StandardFonts } = await import("pdf-lib");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

// Every character half its font size wide: enough to make lines wrap the
// way a real face would, without a canvas.
const measure = (text, font) => Array.from(text).length * font.size * 0.5;
const t = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));
const texts = (steps) => steps.filter((step) => step.op === "text").map((step) => step.text);

await test("words wrap at spaces and stay inside the width", () => {
  const font = { face: "serif", size: 20 };
  const lines = wrapText("The dragon wakes beneath the drowned chapel and the bells ring", 200, font, measure);
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(measure(line, font) <= 200, line);
  assert.equal(lines.join(" "), "The dragon wakes beneath the drowned chapel and the bells ring");
});

await test("a run with no spaces (Chinese) breaks between characters instead of overflowing", () => {
  const font = { face: "serif", size: 20 };
  const text = "巨龙在被淹没的礼拜堂下醒来钟声响起所有人都听见了";
  const lines = wrapText(text, 100, font, measure);
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(measure(line, font) <= 100, line);
  assert.equal(lines.join(""), text);
});

await test("paragraph breaks survive and a cut text ends in an ellipsis that fits", () => {
  const font = { face: "serif", size: 20 };
  const lines = wrapText("One.\n\nTwo.", 400, font, measure);
  assert.deepEqual(lines, ["One.", "", "Two."]);
  const long = wrapText("word ".repeat(80), 200, font, measure);
  const kept = clampLines(long, 3, 200, font, measure);
  assert.equal(kept.length, 3);
  assert.ok(kept[2].endsWith("…"));
  assert.ok(measure(kept[2], font) <= 200);
});

await test("the body shrinks to fit before it is cut", () => {
  const short = fitBody("A short line.", 600, 400, { face: "serif" }, [46, 30, 20], measure);
  assert.equal(short.font.size, 46);
  const long = fitBody("word ".repeat(120), 600, 400, { face: "serif" }, [46, 30, 20], measure);
  assert.ok(long.font.size < 46);
  assert.ok(long.lines.length * long.lineHeight <= 400);
});

await test("every shape draws the credit, inside the card, and only text the spec gave it", () => {
  const spec = specs.passageCard({ t, text: "Roll for initiative, the [roll:abc] **ogre** says.", speaker: "Grukk", campaignName: "The Drowned Road" });
  for (const shape of CARD_SHAPES) {
    const { width, height } = CARD_SIZES[shape];
    const steps = layoutCard(spec, shape, measure);
    assert.equal(steps[0].op, "background");
    const credit = steps.find((step) => step.op === "text" && step.text === CARD_CREDIT);
    assert.ok(credit, `${shape} has the credit`);
    for (const step of steps) {
      if (step.op !== "text") continue;
      assert.ok(step.y > 0 && step.y <= height, `${shape}: "${step.text}" at y ${step.y} inside ${height}`);
      assert.ok(step.x >= 0 && step.x <= width, `${shape}: "${step.text}" at x ${step.x}`);
    }
    const words = texts(steps).join(" ");
    // Roll markers and Markdown never reach a card.
    assert.ok(!words.includes("[roll:"), words);
    assert.ok(!words.includes("**"), words);
    assert.ok(words.includes("Grukk"));
    assert.ok(words.includes("The Drowned Road"));
  }
});

await test("the player's title is drawn largest, above the heading", () => {
  const spec = { ...specs.chapterCard({ t, index: 3, title: "The Bell Tower", summary: "We climbed." }), title: "Best night ever" };
  const steps = layoutCard(spec, "post", measure).filter((step) => step.op === "text");
  const title = steps.find((step) => step.text === "Best night ever");
  const heading = steps.find((step) => step.text === "The Bell Tower");
  assert.ok(title && heading);
  assert.ok(title.font.size > heading.font.size);
  assert.ok(title.y < heading.y);
});

await test("a long passage never runs into the credit line", () => {
  const spec = specs.passageCard({ t, text: "The rain would not stop. ".repeat(200), speaker: "The GM" });
  for (const shape of CARD_SHAPES) {
    const steps = layoutCard(spec, shape, measure).filter((step) => step.op === "text");
    const credit = steps.find((step) => step.text === CARD_CREDIT);
    const body = steps.filter((step) => step.font.face === "serif" && step.font.italic);
    assert.ok(body.length > 0);
    assert.ok(body.every((step) => step.y < credit.y), `${shape}: body stays above the credit`);
  }
});

await test("a short card centres its text, and a whole picture gets a box of its own shape", () => {
  const spec = specs.mapCard({ t, name: "The Drowned Road" });
  const tall = layoutCard(spec, "post", measure);
  const wide = layoutCard({ ...spec, picture: { ...spec.picture, aspect: 2 } }, "post", measure);
  const pictureOf = (steps) => steps.find((step) => step.op === "picture");
  assert.ok(pictureOf(wide).h < pictureOf(tall).h, "a 2:1 map is not given a tall box to letterbox in");
  assert.ok(Math.abs(pictureOf(wide).w / pictureOf(wide).h - 2) < 0.1);
  const heading = wide.find((step) => step.op === "text" && step.text === "The Drowned Road");
  const credit = wide.find((step) => step.op === "text" && step.text === CARD_CREDIT);
  const below = pictureOf(wide).y + pictureOf(wide).h;
  // The heading sits around the middle of the room under the picture.
  assert.ok(heading.y > below + (credit.y - below) * 0.25, `heading at ${heading.y}, room ${below} to ${credit.y}`);
});

await test("pictures are fetched by key, and a generated one marks the card as made with AI", () => {
  const scene = specs.pictureCard({ t, url: "/generated/1-comfy-scene.png" });
  assert.deepEqual(pictureKeys(scene), ["picture"]);
  assert.equal(cardHasAi(scene), true);
  const upload = specs.characterCard({ t, character: { name: "Ilsa", level: 3, portraitUrl: "/uploads/ilsa.webp" } });
  assert.deepEqual(pictureKeys(upload), ["portrait"]);
  assert.equal(cardHasAi(upload), false);
  assert.ok(layoutCard(scene, "post", measure).some((step) => step.op === "picture" && step.key === "picture"));
});

await test("tags are normalized for the post's text, without repeats", () => {
  assert.equal(normalizeTag("nat 20!"), "#nat20");
  assert.equal(normalizeTag("##Cleric"), "#Cleric");
  assert.equal(normalizeTag("приключение"), "#приключение");
  assert.equal(normalizeTag("   "), "");
  assert.deepEqual(parseTags("dice, #Dice cleric ttrpg"), ["#dice", "#cleric", "#ttrpg"]);
  assert.equal(parseTags(Array.from({ length: 40 }, (_, i) => `t${i}`)).length, 12);
  // No trademarked game name is ever suggested.
  for (const tag of SUGGESTED_TAGS) assert.ok(!/d\s*&?\s*d|dungeons/i.test(tag), tag);
});

await test("the caption is the title, the tags, then the credit link last", () => {
  const caption = buildCaption({ title: "  Our  first boss ", fallback: "Grukk", tags: ["ttrpg", "#nat20"] });
  assert.equal(caption, `Our first boss\n\n#ttrpg #nat20\n\n${CREDIT_LINE}`);
  assert.ok(caption.endsWith(OGM_SITE));
  assert.equal(buildCaption({ fallback: "Grukk" }), `Grukk\n\n${CREDIT_LINE}`);
});

await test("file names are ASCII, and a title in another script still names a file", () => {
  assert.equal(shareFileName("Grukk's Last Stand!", "png"), "grukk-s-last-stand.png");
  assert.equal(shareFileName("Épée de feu", "pdf"), "epee-de-feu.pdf");
  assert.equal(shareFileName("巨龙", "png"), "open-game-master.png");
});

// A real 1x1 PNG, as a canvas would hand it back.
const PIXEL = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"),
);

await test("the PNG says where it was made, and the AI marker only when a picture was generated", () => {
  assert.equal(isPng(PIXEL), true);
  const plain = withShareText(PIXEL, { ai: false, credit: "Open Game Master", url: OGM_SITE });
  const text = readPngText(plain);
  assert.equal(text.Software, "Open Game Master");
  assert.equal(text.Source, OGM_SITE);
  assert.ok(text["XML:com.adobe.xmp"].includes(OGM_SITE));
  assert.ok(!text["XML:com.adobe.xmp"].includes(AI_SOURCE_TYPE));
  const ai = readPngText(withShareText(PIXEL, { ai: true, credit: "Open Game Master", url: OGM_SITE }));
  assert.ok(ai["XML:com.adobe.xmp"].includes(AI_SOURCE_TYPE));
  // The picture itself is untouched: the same IDAT, IEND last.
  assert.ok(Buffer.from(plain).includes(Buffer.from(PIXEL.subarray(33))));
  assert.equal(Buffer.from(plain.subarray(plain.length - 8, plain.length - 4)).toString("latin1"), "IEND");
  // Bytes that are not a PNG are left alone.
  const pdf = new TextEncoder().encode("%PDF-1.7");
  assert.equal(withShareText(pdf, { ai: true, credit: "x", url: "y" }), pdf);
});

await test("every chunk written carries a correct CRC", () => {
  const bytes = withShareText(PIXEL, { ai: true, credit: "Open Game Master", url: OGM_SITE });
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  let at = 8;
  while (at < bytes.length) {
    const length = view.getUint32(at);
    const crc = view.getUint32(at + 8 + length);
    assert.equal(crc32(bytes.subarray(at + 4, at + 8 + length)), crc);
    at += 12 + length;
  }
});

await test("cards show what the table sees: GM secrets, private notes and roll markers never reach one", () => {
  const handout = specs.handoutCard({ t, title: "The Letter", body: "Meet me at dawn.\n:::secret\nIt is a trap.\n:::\nSigned, V." });
  assert.ok(!handout.body.includes("trap"));
  assert.ok(handout.body.includes("Signed"));
  const character = specs.characterCard({ t, character: { name: "Ilsa", level: 4, species: "Elf", className: "Wizard", hook: "Ilsa reads every book she is told not to. ".repeat(20), abilities: { str: 8, dex: 14, con: 12, int: 18, wis: 10, cha: 11 } } });
  assert.ok(character.body.length <= 221);
  assert.equal(character.stats.length, 6);
  const dead = specs.deathCard({ t, name: "Ilsa", level: 4, epitaph: "She read one book too many." });
  assert.equal(dead.eyebrow, "Fallen");
  assert.equal(dead.quote, false);
});

await test("the fight's hero is who carried it, healing counted", () => {
  assert.equal(specs.fightStar([{ name: "A", dealt: 10, healed: 0, nat20s: 0 }, { name: "B", dealt: 2, healed: 30, nat20s: 0 }]), "B");
  assert.equal(specs.fightStar([{ name: "A", dealt: 0, healed: 0, nat20s: 0 }]), null);
  const card = specs.fightCard({ t, fight: { outcome: "Victory", rounds: 4, kills: 3, fled: 0, fighters: [{ name: "A", dealt: 20, healed: 0, nat20s: 1 }], totals: { dealt: 20, taken: 5, healed: 0, nat20s: 1, nat1s: 0 } } });
  assert.equal(card.stats.length, 6);
  assert.equal(card.subheading, "Hero of the fight: A");
});

await test("a homebrew monster's card reads as a stat block, with modifiers", () => {
  const card = specs.monsterCard({ t, monster: { name: "Bog Wight", size: "Medium", type: "undead", ac: 13, maxHp: 45, speed: "30 ft.", cr: "3", abilities: { str: 16, dex: 12, con: 14, int: 6, wis: 10, cha: 8 }, traits: ["Mire Stride. It ignores difficult terrain made of mud."], attacks: ["Claw. +5 to hit, 2d6+3 slashing damage."] } });
  assert.equal(card.style, "parchment");
  assert.equal(card.stats.find((stat) => stat.label === "STR").value, "16 (+3)");
  assert.equal(card.stats.find((stat) => stat.label === "INT").value, "6 (-2)");
  assert.ok(card.lines.some((line) => line.label === "Mire Stride"));
  assert.ok(card.lines.some((line) => line.label === "Claw"));
});

await test("a shared PDF carries the credit as a real link on every page", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([612, 792]);
  doc.addPage([612, 792]);
  addPdfCredit(doc, font);
  const reread = await PDFDocument.load(await doc.save());
  assert.equal(reread.getCreator(), "Open Game Master");
  for (const page of reread.getPages()) {
    const annots = page.node.Annots();
    assert.ok(annots && annots.size() === 1, "one link per page");
    const link = reread.context.lookup(annots.get(0));
    assert.ok(link.toString().includes("opengamemaster.com"), link.toString());
  }
  assert.ok(PDF_CREDIT_TEXT.includes("opengamemaster.com"));
});

await test("the character sheet PDF carries the credit", async () => {
  const { buildCharacterSheetPdf, libraryToPdfCharacter } = await import("../src/lib/pdf/character-sheet-pdf.ts");
  const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
  const sheet = createSheetSchema.parse({
    name: "Ilsa",
    race: "elf",
    class: "wizard",
    abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 11 },
    maxHp: 7,
    ac: 12,
    hitDice: { die: "d6", total: 1, spent: 0 },
    proficiencies: { saves: ["int", "wis"], skills: ["arcana"], languages: ["common"], tools: [], armor: [], weapons: [] },
    equipment: [],
    features: [],
  });
  const bytes = await buildCharacterSheetPdf(libraryToPdfCharacter({ name: "Ilsa", race: "elf", class: "wizard", subclass: "", background: "sage", level: 1, sheet }));
  const reread = await PDFDocument.load(bytes);
  assert.equal(reread.getCreator(), "Open Game Master");
  assert.ok(reread.getPages().every((page) => page.node.Annots()?.size() >= 1));
});

await test("every story export ends with the credit as a real link", async () => {
  const { renderStoryHtml } = await import("../src/lib/export/html.ts");
  const { renderStoryOdt } = await import("../src/lib/export/odt.ts");
  const { renderStoryDocx } = await import("../src/lib/export/docx.ts");
  const JSZip = (await import("jszip")).default;
  const doc = {
    title: "The Drowned Road",
    premise: "",
    meta: { theme: "", difficulty: "normal", startingLevel: 1, status: "active", exportedAt: new Date().toISOString() },
    questLog: [],
    chapters: [{ index: 1, heading: "Chapter 1: Rain", status: "closed", summary: "It rained.", highlights: [], transcript: [] }],
  };
  assert.ok(renderStoryHtml(doc).includes(`<a href="${OGM_SITE}">Open Game Master</a>`));
  const odt = await JSZip.loadAsync(await renderStoryOdt(doc));
  const content = await odt.file("content.xml").async("string");
  assert.ok(content.includes(`xlink:href="${OGM_SITE}"`));
  assert.ok(content.includes('xmlns:xlink="http://www.w3.org/1999/xlink"'));
  const docx = await JSZip.loadAsync(await renderStoryDocx(doc));
  const rels = await docx.file("word/_rels/document.xml.rels").async("string");
  assert.ok(rels.includes(OGM_SITE));
});

await test("every platform tile opens its composer with the caption, and a file goes only where files go", () => {
  const caption = buildCaption({ title: "Our first night", tags: ["#ttrpg"] });
  const words = captionWords({ title: "Our first night", tags: ["#ttrpg"] });
  const tiles = socialTargets({ caption, words, title: "Our first night", kind: "card" });
  const ids = tiles.map((tile) => tile.id);
  for (const id of ["x", "facebook", "reddit", "bluesky", "threads", "instagram", "tiktok", "discord", "whatsapp", "telegram", "mastodon", "email"]) {
    assert.ok(ids.includes(id), `${id} is offered`);
  }
  const href = (id) => tiles.find((tile) => tile.id === id).href;
  assert.ok(decodeURIComponent(href("x")).includes("Our first night") && decodeURIComponent(href("x")).includes(OGM_SITE));
  assert.ok(decodeURIComponent(href("bluesky")).includes("#ttrpg"));
  assert.ok(href("reddit").includes(encodeURIComponent("Our first night")));
  // Telegram takes the link apart from the words: no second copy in the text.
  const telegram = new URL(href("telegram"));
  assert.equal(telegram.searchParams.get("url"), OGM_SITE);
  assert.ok(!telegram.searchParams.get("text").includes(OGM_SITE));
  // Instagram and TikTok have no web composer: they go through the share sheet.
  assert.equal(tiles.find((tile) => tile.id === "instagram").kind, "sheet");
  assert.equal(tiles.find((tile) => tile.id === "tiktok").kind, "sheet");
  for (const tile of tiles) if (tile.href) assert.ok(/^(https:\/\/|mailto:)/.test(tile.href), tile.href);
  // Every post carries the credit and its link: in the composer's text, or on
  // the clipboard beside the picture where the composer takes no text.
  for (const tile of tiles) {
    const text = tile.href ? decodeURIComponent(tile.href) : "";
    const inText = text.includes("Made with Open Game Master") && text.includes(OGM_SITE);
    // Mastodon's link is built for the player's server from the same caption.
    const mastodon = tile.kind === "mastodon" && decodeURIComponent(mastodonHref("mastodon.social", caption)).includes(CREDIT_LINE);
    assert.ok(inText || tile.withCaption || mastodon, `${tile.id} carries the credit (${text.slice(0, 80)})`);
  }
  assert.ok(decodeURIComponent(href("reddit")).includes("Made with Open Game Master"));
  assert.ok(decodeURIComponent(href("telegram")).includes("Made with Open Game Master"));
  const files = socialTargets({ caption, words, title: "Ilsa", kind: "file" }).map((tile) => tile.id);
  assert.deepEqual(files, ["discord", "whatsapp", "telegram", "email"]);
});

await test("a Mastodon post goes to the player's own server, and nothing else is taken for one", () => {
  assert.equal(mastodonHref(" https://fosstodon.org/ ", "Hi"), "https://fosstodon.org/share?text=Hi");
  assert.equal(mastodonHref("mastodon.social", "a b"), "https://mastodon.social/share?text=a%20b");
  assert.equal(mastodonHref("not a server", "x"), null);
  assert.equal(mastodonHref("", "x"), null);
  assert.equal(mastodonHref("javascript:alert(1)", "x"), null);
});

console.log(`share card: ${passed} passed`);

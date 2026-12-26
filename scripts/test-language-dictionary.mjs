// A language's dictionary (issue #1609), held to the table:
//
//   - a list is read a word to a line, however it was kept;
//   - a passage is put into the language by code: the dictionary's words by
//     what they mean, the rest from its own sounds, the same word every time,
//     and nothing of the passage left standing, names and numbers included;
//   - a player whose hero does not read it sees the page's own writing, one
//     who does sees the words and can turn to the writing;
//   - the dictionary itself reaches only the seats that may read it, and no
//     prompt, tool or picker at all.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

// The world below moves into a folder of its own.
const CHECKOUT = resolve(import.meta.dirname, "..");
const { test, finish } = suite("test-language-dictionary");
const { DICTIONARY_LIMITS, languageWriter, markWords, parseDictionary, wordFinder } = await import("../src/lib/language/dictionary-logic.ts");
const { stemWord, withoutLeadingStopWords } = await import("../src/lib/language/language.ts");
const { splitWords, textKey } = await import("../src/lib/language/text-logic.ts");
const { languageFence, originalFence, labelFences, readings } = await import("../src/lib/dm/lore-fences-logic.ts");
const { markFences, stripSecretBlocks, sealedFence } = await import("../src/lib/dm/world-lore-logic.ts");
const { homebrewLimitProblems } = await import("../src/lib/homebrew/limits.ts");
const { normalizeLanguageData, readDictionary, readLanguage } = await import("../src/lib/homebrew/language-data.ts");
const { shelfForBundle, writeShelfArrivals } = await import("../src/lib/db/workshop-bundle-shelf.ts");
const { homebrewSchema } = await import("../src/lib/workshop/bundle-schema.ts");
const { createHomebrew, listHomebrew, updateHomebrew } = await import("../src/lib/db/homebrew.ts");
const { getLoreEntry, insertLoreEntry } = await import("../src/lib/db/lore.ts");
const { languagesBlockFor } = await import("../src/lib/dm/table-languages.ts");
const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
const { loreHandout } = await import("../src/lib/book/card-logic.ts");
const { loreItems } = await import("../src/lib/export/export-sections-logic.ts");
const { loreReaderFor } = await import("../src/lib/dm/lore-reader.ts");

const LIST = [
  "sela = water, river (SEH-lah)",
  "oru: friend [OH-roo]",
  "vael - moon",
  "k'tar\tgate keeper\tkuh-TAR",
  "Miru /mi.ru/ = to speak",
  "tolan = open",
  "Voss = Voss",
].join("\n");
const english = { stem: (word) => stemWord(word, "english"), bare: (key) => withoutLeadingStopWords(key, "english") };
const write = languageWriter(LIST, english);
const keysOf = (text) => splitWords(text).filter((_, at) => at % 2).map(textKey);

await test("A list is read a word to a line, with any of the usual marks, and a line with no meaning is said.", () => {
  const { words, unread } = parseDictionary(`${LIST}\n\nnouns\n= nothing\nwater-way = canal\nsela (still) = lake`);
  assert.deepEqual(words.slice(0, 5), [
    { word: "sela", meaning: "water, river", said: "SEH-lah" },
    { word: "oru", meaning: "friend", said: "OH-roo" },
    { word: "vael", meaning: "moon", said: "" },
    { word: "k'tar", meaning: "gate keeper", said: "kuh-TAR" },
    { word: "Miru", meaning: "to speak", said: "mi.ru" },
  ]);
  assert.deepEqual(words.slice(-2), [{ word: "water-way", meaning: "canal", said: "" }, { word: "sela", meaning: "lake", said: "still" }]);
  assert.deepEqual(unread, ["nouns", "= nothing"]);
  assert.deepEqual(parseDictionary(""), { words: [], unread: [] });
});

await test("A passage takes the dictionary's words: either meaning, another form, a phrase, a verb without its 'to'.", () => {
  assert.equal(write("water"), "sela");
  assert.equal(write("Rivers"), "Sela");
  assert.equal(write("Speaking"), "Miru");
  assert.equal(write("gate keepers and gate keeper").split(" ").at(-1), "k'tar");
  assert.equal(write("Voss"), "Voss", "a name listed as itself is read");
  assert.equal(languageWriter("", english), null);
  assert.equal(languageWriter("only a heading", english), null);
});

await test("Every other word is made from the language's sounds, one word for one word, and none of the passage is left.", () => {
  const page = "The heir is Aldric Thorne, born in 1492. The heirs wait: Aldric knows!\n\n# A heading\n- 3 guards\n2. [[The Mill]] rolls [[1d6]]";
  const out = write(page);
  assert.equal(write(page), out, "the same page is written the same way");
  const own = new Set(parseDictionary(LIST).words.map((entry) => textKey(entry.word)));
  const before = new Set(keysOf(page));
  const after = keysOf(out.replace(/^2\. /m, ""));
  for (const word of after) assert.ok(own.has(word) || !before.has(word), `"${word}" was left standing in: ${out}`);
  assert.ok(!/\d/.test(out.replace(/^2\. /m, "")), "a number was left standing");
  assert.ok(!out.includes("[["), "a link's brackets were left");
  assert.match(out, /\n\n# \p{Lu}/u);
  assert.match(out, /\n- .+\n2\. /);
  const [heir, , , , , , , heirs] = keysOf(out).slice(1);
  assert.ok(heir && heirs);
  assert.equal(write("heir"), write("heirs"), "a word's forms are one word");
  assert.ok([...write("heir castle banner shadow")].every((letter) => " " === letter || LIST.toLowerCase().includes(letter)), "a letter the language does not have");
});

await test("A word added to the dictionary leaves nearly every made word as it was.", () => {
  const many = "castle banner shadow winter sword king queen road bridge tower forest stone fire night morning crown throne letter secret army horse river valley mountain".split(" ");
  const base = "sela oru vael kettar miru tolan voss dhemi arak luthien brao skelda nomir ithal quen fara gorim peth uldra zanni ashek morvi tael hesk ruvan colei drim yssa onderel fenk"
    .split(" ")
    .map((word, at) => `${word} = thing${at}`)
    .join("\n");
  const one = languageWriter(base, english);
  const two = languageWriter(`${base}\nghorix = basilisk`, english);
  const moved = many.filter((word) => one(word) !== two(word));
  assert.ok(moved.length <= many.length / 3, `${moved.length} of ${many.length} words changed`);
  const distinct = new Set(many.map(one));
  assert.ok(distinct.size >= many.length * 0.9, `${distinct.size} spellings for ${many.length} words`);
});

await test("A list in another script, or with no vowels, still writes.", () => {
  const cyrillic = languageWriter("вода = water\nлун = moon", english)("Water under the bridge");
  assert.match(cyrillic, /^Вода /);
  assert.ok(!/[a-z]/i.test(cyrillic), cyrillic);
  const bare = languageWriter("krt = water", english)("Water, stone.");
  assert.match(bare, /^Krt, \p{L}+\.$/u);
});

await test("A word met in a text is marked whole, a phrase before its parts, and the text is untouched.", () => {
  const finder = wordFinder(parseDictionary("sela = water\nsela oru = the ferry\nso = then\nsela = tears").words);
  const text = "She whispers “Sela oru, sela” and selas so.";
  const pieces = markWords(text, finder);
  assert.equal(pieces.map((piece) => (typeof piece === "string" ? piece : piece.text)).join(""), text);
  const found = pieces.filter((piece) => typeof piece !== "string");
  assert.deepEqual(found.map((piece) => piece.text), ["Sela oru", "sela"]);
  assert.deepEqual(found[1].entries.map((entry) => entry.meaning), ["water", "tears"]);
});

await test("A long page is written quickly.", () => {
  const big = Array.from({ length: 1500 }, (_, at) => `${"bdfgklmnprstvz"[at % 14]}${"aeiou"[at % 5]}${"bdgklmnrst"[at % 10]}${"aeiouy"[at % 6]}${at % 7 ? "n" : ""} = meaning${at}`).join("\n");
  const page = Array.from({ length: 3500 }, (_, at) => `word${at % 1200}`).join(" ");
  const start = performance.now();
  languageWriter(big, english)(page);
  const took = performance.now() - start;
  assert.ok(took < 1500, `${Math.round(took)} ms`);
});

await test("A line that is mostly blanks is read quickly.", () => {
  const start = performance.now();
  assert.deepEqual(parseDictionary(`sela${" ".repeat(39_000)}river`).unread, ["sela river"]);
  assert.deepEqual(parseDictionary(`sela${" ".repeat(9_000)}= water`).words, [{ word: "sela", meaning: "water", said: "" }]);
  assert.ok(performance.now() - start < 1000, `${Math.round(performance.now() - start)} ms`);
});

// ---- at the table ----

const world = await openWorld();
const lead = world.addHero({ name: "Lead", class: "fighter" });
const speaks = (languages) => ({ saves: [], skills: [], expertise: [], languages, tools: [], armor: [], weapons: [] });
const ferry = world.addHero({ name: "Ilse", class: "rogue", proficiencies: speaks(["Common", "Reedspeech"]) });
const stranger = world.addHero({ name: "Oke", class: "fighter", proficiencies: speaks(["Common"]) });
const GUIDE = "The verb comes last.";
const data = { desc: "The river's.", speakers: "Ferry folk", sound: "Soft", dictionary: LIST, guide: GUIDE };
const tongue = createHomebrew(world.owner.id, { kind: "language", name: "Reedspeech", data });
const WORDS = "Speak to the friend of Aldric.";
const PAGE = `A stone.\n\n${languageFence("Reedspeech", `${WORDS}\n:::secret\nIt is a trap.\n:::`)}\n\nMoss.`;
const stone = insertLoreEntry({ campaignId: world.campaignId, category: "geography", title: "Toll stone", body: PAGE, tags: [], visibility: "party" });
const loreRoute = await world.route("campaigns/[campaignId]/lore");
const booksRoute = await world.route("campaigns/[campaignId]/languages");
const contentRoute = await world.route("content/[kind]");

async function lore(userId, query = "") {
  world.signIn({ id: userId });
  const out = await call(loreRoute, "GET", undefined, { campaignId: world.campaignId }, `http://test/${query}`);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  return out.json.entries.find((entry) => entry.id === stone.id);
}
async function books(userId) {
  world.signIn({ id: userId });
  const out = await call(booksRoute, "GET", undefined, { campaignId: world.campaignId });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  return out.json.languages;
}

await test("Who does not read it is sent the page's own writing; who does, the words and the writing.", async () => {
  const written = write(WORDS);
  const shut = (await lore(stranger.userId)).body;
  assert.equal(shut, `A stone.\n\n${languageFence("Reedspeech", originalFence(written))}\n\nMoss.`);
  assert.ok(!/Aldric|friend|trap/i.test(shut));
  const open = (await lore(ferry.userId)).body;
  assert.deepEqual(readings(open.split("\n").slice(3, -3).join("\n")), { words: WORDS, original: written });
  assert.ok(!open.includes("trap"));
  const gm = await lore(lead.userId);
  assert.equal(gm.body, PAGE, "whoever steers the story edits what they wrote");
  assert.equal(gm.playerBody, shut);
  assert.equal(gm.writtenBody, PAGE.replace("It is a trap.\n:::", `It is a trap.\n:::\n${originalFence(written)}`), "and reads every word of it, with how it looks");
  assert.equal((await lore(lead.userId, "?as=player")).body, shut);
  world.patch(stranger.id, { conditions: ["comprehend languages"] });
  assert.ok((await lore(stranger.userId)).body.includes(WORDS));
  world.patch(stranger.id, { conditions: [] });
});

await test("A language with no dictionary stays sealed, and its author's own wording is kept as written.", () => {
  const original = (language) => (language === "Reedspeech" ? "x" : "");
  assert.equal(stripSecretBlocks(languageFence("Elvish", WORDS), { sealed: sealedFence, original }), sealedFence("Elvish"));
  const byHand = languageFence("Elvish", `${WORDS}\n${originalFence("Pedo mellon.\n:::secret\nx\n:::")}`);
  const shut = stripSecretBlocks(byHand, { sealed: sealedFence, original: () => "made up" });
  assert.equal(shut, languageFence("Elvish", originalFence("Pedo mellon.")));
  assert.equal(stripSecretBlocks(shut, { sealed: sealedFence }), shut, "a copy already sealed is left as it is");
  assert.equal(stripSecretBlocks(byHand), "", "a picture is not painted from words nobody reads");
  assert.ok(!markFences(byHand).includes("mellon"), "the GM is told the words alone");
});

await test("Paper shows the writing, never the words.", async () => {
  const gm = await lore(lead.userId);
  const printed = loreHandout({ ...gm, body: gm.playerBody }).card.body;
  assert.ok(printed.includes(write(WORDS)) && !printed.includes("Aldric"));
  const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
  assert.ok(labelFences(printed, t).includes(`[Written in Reedspeech] ${write(WORDS)}`));
  const copy = (userId) => loreItems(t, [getLoreEntry(stone.id)], false, loreReaderFor(world.campaignId, userId))[0].body;
  assert.ok(copy(stranger.userId).includes(write(WORDS)) && !copy(stranger.userId).includes("Aldric"));
  assert.ok(copy(ferry.userId).includes(WORDS) && !copy(ferry.userId).includes(write(WORDS)), "a reader's copy says it once");
});

await test("The dictionary opens to the seats that read the language, while they do.", async () => {
  const [book] = await books(ferry.userId);
  assert.equal(book.name, "Reedspeech");
  assert.equal(book.guide, GUIDE);
  assert.equal(book.words.length, 7);
  assert.deepEqual(await books(stranger.userId), []);
  world.patch(stranger.id, { conditions: ["comprehend languages"] });
  assert.equal((await books(stranger.userId)).length, 1);
  world.patch(stranger.id, { conditions: [] });
  assert.equal((await books(lead.userId)).length, 1);
});

await test("The list of languages every picker reads carries neither the dictionary nor the notes.", async () => {
  world.signIn({ id: stranger.userId });
  const out = await call(contentRoute, "GET", undefined, { kind: "languages" }, `http://test/?campaign=${world.campaignId}`);
  const row = out.json.results.find((entry) => entry.name === "Reedspeech");
  assert.equal(row.data.speakers, "Ferry folk");
  assert.ok(!JSON.stringify(out.json).includes("SEH-lah") && !JSON.stringify(out.json).includes(GUIDE));
  // Nor does one entry asked for by its id, under any kind.
  const entryRoute = await world.route("content/[kind]/[slug]");
  for (const kind of ["languages", "classes", "conditions", "items"]) {
    const one = await call(entryRoute, "GET", undefined, { kind, slug: `homebrew:${tongue.id}` }, `http://test/?campaign=${world.campaignId}`);
    assert.equal(one.status, 404, kind);
    assert.ok(!JSON.stringify(one.json).includes("SEH-lah"), kind);
  }
});

await test("Not one word of a dictionary reaches a prompt.", async () => {
  const heroes = world.sheets().filter((sheet) => !sheet.isCompanion);
  const asked = () => languagesBlockFor(world.campaign(), { heroes, text: "They answer in Reedspeech.", npcs: [], place: "", forTable: false });
  const withList = asked();
  assert.ok(withList.includes("Reedspeech"), withList);
  updateHomebrew(world.owner.id, tongue.id, { data: { desc: data.desc, speakers: data.speakers, sound: data.sound } });
  assert.equal(asked(), withList, "the GM's line on the language changed with its dictionary");
  updateHomebrew(world.owner.id, tongue.id, { data });
  assert.deepEqual(Object.keys(readLanguage(data)), ["speakers", "sound", "desc"]);
  const found = JSON.stringify(await handleSearchLore(world.campaignId, JSON.stringify({ query: "speak to the friend of Aldric" })));
  assert.ok(found.includes(WORDS) && !found.includes(write(WORDS)), found);
  // A connected agent program reads the page's words once, whoever it plays.
  for (const seat of [lead, ferry, stranger]) {
    const read = JSON.stringify(await lore(seat.userId, "?for=model"));
    assert.ok(!read.includes(write(WORDS)) && !read.includes("writtenBody") && !read.includes("playerBody"), read);
    assert.equal(read.includes(WORDS), seat !== stranger);
  }
  for (const file of ["authoring-tools.ts", "workbench.ts"]) {
    assert.ok(!/\/lore`/.test(readFileSync(resolve(CHECKOUT, "src/lib/agents", file), "utf8")), `${file} reads lore as a page`);
  }
  // Nothing that writes for a model reads one. lore-reader.ts writes a
  // player's page, and table-languages.ts takes only the shelf's names.
  const readers = ["src/lib/dm", "src/lib/agents", "src/lib/harness"].flatMap((folder) =>
    readdirSync(resolve(CHECKOUT, folder), { recursive: true })
      .filter((file) => file.endsWith(".ts") && /\b(?:readDictionary|languageBooks|writtenIn)\(/.test(readFileSync(resolve(CHECKOUT, folder, file), "utf8")))
      .map((file) => `${folder}/${file}`),
  );
  assert.deepEqual(readers, ["src/lib/dm/lore-reader.ts"]);
});

await test("An entry keeps both fields, and one too long is refused by name, not cut.", () => {
  assert.deepEqual(readDictionary(normalizeLanguageData(data, "Reedspeech").data), { dictionary: LIST, guide: GUIDE });
  assert.deepEqual(Object.keys(normalizeLanguageData({ desc: "" }, "Reedspeech").data), ["desc"]);
  assert.deepEqual(homebrewLimitProblems("language", data), []);
  const long = homebrewLimitProblems("language", { dictionary: "a".repeat(DICTIONARY_LIMITS.dictionary + 1), guide: "a".repeat(DICTIONARY_LIMITS.guide + 1) });
  assert.deepEqual(long.map((problem) => problem.field), ["dictionary", "guide"]);
});

await test("A workshop's file carries the dictionary, and it lands whole on another shelf.", () => {
  const shelf = shelfForBundle({ ownerUserId: world.owner.id, setting: world.campaign().gameSettings, scope: "used", statBlocks: [], rosters: [], sheets: [], texts: [PAGE] });
  const file = JSON.parse(JSON.stringify(shelf.homebrew.map(({ kind, name, data }) => homebrewSchema.parse({ kind, name, data }))));
  const importer = world.addUser("importer");
  const landing = writeShelfArrivals(importer.id, world.campaignId, { manifest: { name: "The Ferry" }, homebrew: file, monsters: [] });
  assert.deepEqual(landing.refused, []);
  const [landed] = listHomebrew(importer.id, "language");
  assert.equal(landed.name, "Reedspeech");
  assert.deepEqual(readDictionary(landed.data), { dictionary: LIST, guide: GUIDE });
});

world.close();
finish();

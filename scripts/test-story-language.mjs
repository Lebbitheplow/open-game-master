// The story in each player's language, the parts that decide without a
// model: whose words a player reads (src/lib/story-language-logic.ts), what
// language a line is written in, what the translator is told and which of
// its replies are shown (src/lib/story-translation-logic.ts).
import assert from "node:assert/strict";
import { register } from "node:module";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-routes.mjs", import.meta.url);

const { browserLanguages, isStoryText, menuLocaleOf, parseReader, readerFrom, shownWords, storyLocaleFor, translatedLines } = await import("../src/lib/story-language-logic.ts");
const { maskText, namesIn, readTranslation, replyTokensFor, translationMessages, wroteIn } = await import("../src/lib/story-translation-logic.ts");

const { test, finish } = suite("test-story-language");
const ROLL_A = "[roll:11111111-1111-4111-8111-111111111111]";
const ROLL_B = "[roll:22222222-2222-4222-8222-222222222222]";

await test("a page load says what its reader reads; an agent's request says nothing", () => {
  assert.deepEqual(browserLanguages("zh-CN,zh;q=0.9,en;q=0.8"), ["zh", "en"]);
  assert.deepEqual(browserLanguages("en;q=0.3, da"), ["da", "en"]);
  assert.deepEqual(browserLanguages("*"), []);
  assert.deepEqual(readerFrom({ chosen: "zh", resolved: "zh", acceptLanguage: "en-US" }), { locale: "zh", chosen: true, browser: ["en"] });
  assert.equal(readerFrom({ chosen: null, resolved: "en", acceptLanguage: "*" }), null);
  assert.equal(readerFrom({ chosen: null, resolved: "en", acceptLanguage: null }), null);
  assert.deepEqual(parseReader({ locale: "zh", chosen: true, browser: ["zh", 3] }), { locale: "zh", chosen: true, browser: ["zh"] });
  assert.equal(parseReader({ locale: "xx" }), null);
  assert.equal(parseReader(null), null);
});

await test("the menus' language is the story's, and a table's own readers are left alone", () => {
  const chose = (locale, ...browser) => ({ locale, chosen: true, browser });
  const left = (locale, ...browser) => ({ locale, chosen: false, browser });
  assert.equal(storyLocaleFor(chose("zh", "zh"), "english"), "zh");
  assert.equal(storyLocaleFor(chose("en", "en"), "english"), null);
  assert.equal(storyLocaleFor(chose("en", "fr"), "french"), "en", "English menus chosen at a French table");
  assert.equal(storyLocaleFor(left("zh", "zh", "en"), "english"), null, "their browser reads English too, and they chose nothing");
  assert.equal(storyLocaleFor(left("zh", "zh"), "english"), "zh");
  assert.equal(storyLocaleFor(left("fr", "en"), "english"), null, "the server's language, not theirs");
  assert.equal(storyLocaleFor(left("en", "pl"), "french"), null, "English only for want of Polish menus");
  // A table whose language the menus do not have.
  assert.equal(menuLocaleOf("danish"), null);
  assert.equal(storyLocaleFor(chose("en", "da", "en"), "danish"), null, "a Danish player can only pick English menus");
  assert.equal(storyLocaleFor(left("en", "en"), "danish"), null);
  assert.equal(storyLocaleFor(chose("en", "en"), "danish"), "en");
  assert.equal(storyLocaleFor(null, "english"), null);
});

await test("each seat is shown its own version, with the original a tap away", () => {
  const gm = { authorType: "dm", userId: null, content: "The gate opens." };
  const zh = { ...gm, translation: { locale: "zh", content: "大门开了。" } };
  assert.deepEqual(shownWords(gm, { locale: "zh", userId: "b" }), { text: gm.content, version: "table", other: null });
  assert.deepEqual(shownWords(zh, { locale: "zh", userId: "b" }), { text: "大门开了。", version: "translation", other: { text: gm.content, version: "table" } });
  assert.equal(shownWords(zh, { locale: null, userId: "a" }).text, gm.content);
  assert.equal(shownWords(zh, { locale: "fr", userId: "c" }).text, gm.content, "another language's translation is not theirs");

  const line = { authorType: "player", userId: "b", content: "I open the gate.", original: { content: "我打开大门。", locale: "zh" } };
  assert.equal(shownWords(line, { locale: "zh", userId: "b" }).text, "我打开大门。", "the author reads their own words");
  assert.equal(shownWords(line, { locale: null, userId: "b" }).text, "我打开大门。", "in any menu language");
  assert.deepEqual(shownWords(line, { locale: null, userId: "a" }), { text: "I open the gate.", version: "table", other: { text: "我打开大门。", version: "original" } });
  assert.equal(shownWords(line, { locale: "zh", userId: "d" }).version, "original", "another Chinese reader needs no translation of it");
  const fr = shownWords({ ...line, translation: { locale: "fr", content: "J’ouvre la porte." } }, { locale: "fr", userId: "c" });
  assert.deepEqual([fr.text, fr.other.text], ["J’ouvre la porte.", "我打开大门。"]);
  const own = { authorType: "player", userId: "b", content: "I wait.", translation: { locale: "zh", content: "我等着。" } };
  assert.deepEqual(shownWords(own, { locale: "zh", userId: "b" }), { text: "I wait.", version: "table", other: null });
});

await test("only what the GM and the players say is story", () => {
  assert.equal(isStoryText({ authorType: "dm", content: "The gate opens." }), true);
  assert.equal(isStoryText({ authorType: "system", content: "The party rests." }), false);
  assert.equal(isStoryText({ authorType: "dm", content: ` ${ROLL_A} ` }), false, "a dice card alone");
  assert.equal(isStoryText({ authorType: "player", content: "(ooc) 1!" }), false);
  assert.equal(isStoryText({ authorType: "player", content: "I cast Shield.", intent: { card: "spell", spell: "Shield" } }), false, "a card's own sentence");
  assert.equal(isStoryText({ authorType: "player", content: "I duck.", intent: { card: "reaction" } }), true, "a reaction in their own words");
});

await test("a line's language is read from its script, or its common words", () => {
  assert.equal(wroteIn("我攻击哥布林", "zh", "english"), "reader");
  assert.equal(wroteIn("我对 Goblin 施放 Fire Bolt", "zh", "english"), "reader");
  assert.equal(wroteIn("I attack the goblin", "zh", "english"), "table");
  assert.equal(wroteIn("I say 你好 to the innkeeper", "zh", "english"), "table", "a word of it is not a line in it");
  assert.equal(wroteIn("Я атакую гоблина", "ru", "english"), "reader");
  assert.equal(wroteIn("I attack", "en", "russian"), "reader");
  assert.equal(wroteIn("Je frappe le gobelin avec mon épée et je recule", "fr", "english"), "reader");
  assert.equal(wroteIn("I hit the goblin with my sword and then I step back", "fr", "english"), "table");
  assert.equal(wroteIn("Attaque !", "fr", "english"), "unsure");
  assert.equal(wroteIn("...", "zh", "english"), "table");
});

await test("the translator is told the names to keep and the marks to copy, and never sees a dice id", () => {
  const masked = maskText(`(ooc) Ayla swings. ${ROLL_A} It hits. ${ROLL_B}`);
  assert.equal(masked.text, "Ayla swings. [[1]] It hits. [[2]]");
  assert.equal(masked.prefix, "(ooc) ");
  const [system, user] = translationMessages(masked, { language: "Simplified Chinese", from: "English" }, { names: ["Ayla"], terms: [{ from: "Fire Bolt", to: "火焰箭" }] }, "narration");
  assert.match(system.content, /into Simplified Chinese\. It is written in English\./);
  assert.match(system.content, /Ayla/);
  assert.match(system.content, /Fire Bolt = 火焰箭/);
  assert.doesNotMatch(system.content + user.content, /11111111/);
  assert.deepEqual(namesIn("Marla Venn nods to Ayla.", ["Venn", "Marla Venn", "Ayla", "Al", "Brog"]), ["Marla Venn", "Venn", "Ayla"], "whole words, longest first");
  assert.ok(replyTokensFor("我".repeat(1000)) > replyTokensFor("a".repeat(1000)));
});

await test("a reply is shown only when it is the whole message", () => {
  const masked = maskText(`(ooc) Ayla swings. ${ROLL_A} It hits. ${ROLL_B}`);
  assert.equal(readTranslation("<text>艾拉挥剑。[[1]] 命中。[[2]]</text>", masked, "zh"), `(ooc) 艾拉挥剑。${ROLL_A} 命中。${ROLL_B}`);
  assert.equal(readTranslation("[[2]] 命中，艾拉挥剑。[[1]]", masked, "zh"), `(ooc) ${ROLL_B} 命中，艾拉挥剑。${ROLL_A}`, "a language may order them its own way");
  assert.equal(readTranslation("艾拉挥剑。[[1]] 命中。", masked, "zh"), null, "a dice card lost");
  assert.equal(readTranslation("艾拉。[[1]][[1]]", masked, "zh"), null, "a dice card doubled");
  assert.equal(readTranslation("  ", masked, "zh"), null);
  const long = maskText("The old gate groans open and a cold wind rolls out of the dark hall beyond it, smelling of ash and rain. ".repeat(4));
  assert.equal(readTranslation("门开了。", long, "zh"), null, "far too short to be all of it");
  assert.equal(readTranslation(long.text, long, "zh"), null, "left in English");
  assert.equal(readTranslation("I open the old wooden gate and call out to whoever is waiting inside.", maskText("我打开旧木门，向里面等着的人喊话。"), { table: "english" }), "I open the old wooden gate and call out to whoever is waiting inside.");
  assert.equal(readTranslation("玛拉说：「快走。」", maskText('Marla says, "Run."'), "zh"), "玛拉说：“快走。”", "speech in the marks the transcript reads");
});

await test("a spoken line keeps its speaker in the translation, or has none", () => {
  const speech = [{ line: "Run.", speaker: "marla" }, { line: "Where?", speaker: "pike" }];
  const text = '"Run." Marla points. "Where?" asks Pike. "Anywhere."';
  assert.deepEqual(translatedLines(text, "“快跑。”玛拉指着。“去哪里？”派克问。“哪里都行。”", speech), [
    { line: "快跑。", speaker: "marla" },
    { line: "去哪里？", speaker: "pike" },
  ]);
  assert.deepEqual(translatedLines(text, "“快跑。”玛拉指着。", speech), [], "not as many lines: nobody's face");
});

finish();

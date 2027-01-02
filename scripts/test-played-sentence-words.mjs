// Issue 1499: a card played from the Hand posts its sentence in English,
// which the engine and the narrator read, and the chat showed it in English at
// a table in another language. It is read in the reader's words where it is
// shown (src/lib/battlemap/played-sentence-words.ts). Checked here: every shape
// the Hand writes reads exactly as the aim bar previewed it, the stored line
// never moves, and a line a player typed is left alone.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { playedSentenceWords } = await import("../src/lib/battlemap/played-sentence-words.ts");
const { composeDisplaySentence, composeSentence, intentBody } = await import("../src/lib/battlemap/hand-play.ts");
const { summonDoorPost } = await import("../src/lib/battlemap/hand-summon.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { parseMessageIntent } = await import("../src/lib/dm/intent-logic.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { playerLineWords } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const catalogs = {};
for (const code of LOCALES) {
  catalogs[code] = JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8")).messages;
  await import(`../src/lib/i18n/${code}-catalog.ts`);
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const goblin = { id: "e1", name: "Goblin 1", kind: "enemy" };
const kara = { id: "c1", name: "Kara", kind: "ally" };
const self = { id: "c0", name: "Mira", kind: "self" };
const card = (id, name, intent, more = {}) => ({ id, name, cost: "action", target: "none", options: [], disabled: null, intent, ...more });
const spell = (name, more = {}, intent = {}) => card(`spell:${name.toLowerCase()}`, name, { card: "spell", spell: name, slotLevel: 1, ...intent }, more);
const basic = (action, name, intent = {}, more = {}) => card(`basic:${action}`, name, { card: "basic", action, ...intent }, more);
const gear = (id, action, item, more = {}) => card(id, "Gear", { card: "gear", action, item }, { choice: { arg: "item", options: [{ value: item, label: item }] }, ...more });
const smite = card("rider:divine smite", "Divine Smite", { card: "rider", rider: "Divine Smite", slotLevel: 2 });
const area = (pick, more = {}) => ({ pick, blast: { shape: "sphere" }, ...more });

// [card, aim, riders, choices]
const PLAYS = [
  [spell("Fire Bolt", {}, { slotLevel: null }), goblin],
  [spell("Cure Wounds"), kara],
  [spell("Healing Word", { cost: "bonus" }), self],
  [spell("Shield of Faith", { cost: "bonus" }), null],
  [spell("Fireball", { area: area("point") }, { slotLevel: 3 }), null, [], { area: { at: { x: 4, y: 7 } } }],
  [spell("Burning Hands", { area: area("direction") }), null, [], { area: { toward: { x: 2, y: 3 } } }],
  [spell("Thunderwave", { area: area("none") }), null],
  [spell("Wall of Fire", { area: area("wall") }, { slotLevel: 4 }), null, [], { area: { at: { x: 1, y: 1 }, toward: { x: 9, y: 1 } } }],
  [spell("Magic Missile", { shares: { count: 3, unit: "dart", stack: true } }), goblin, [], { shares: [{ id: "e2", name: "Goblin 2", count: 1 }] }],
  [spell("Bless", { shares: { count: 3, unit: "creature", stack: false } }), kara, [], { shares: [{ id: "c2", name: "Rook", count: 1 }, { id: "c3", name: "Sefa", count: 1 }] }],
  [spell("Hold Person", {}, { item: "Ring of Spell Storing" }), goblin],
  [card("reaction:shield", "Shield", { card: "reaction", spell: "Shield", slotLevel: 2 }, { cost: "reaction" }), null],
  [card("reaction:hellish rebuke", "Hellish Rebuke", { card: "reaction", spell: "Hellish Rebuke", slotLevel: 1 }, { cost: "reaction" }), goblin],
  [card("reaction:uncanny dodge", "Uncanny Dodge", { card: "reaction", feature: "Uncanny Dodge" }, { cost: "reaction" }), null],
  [card("feature:second_wind", "Second Wind", { card: "feature", resourceId: "second_wind" }, { cost: "bonus" }), self],
  [card("feature:bardic_inspiration", "Bardic Inspiration", { card: "feature", resourceId: "bardic_inspiration" }, { cost: "bonus" }), kara],
  [basic("escape", "Escape: Web"), null],
  [basic("ready", "Ready", {}, { asks: "trigger" }), null, [], { trigger: "the ogre steps through the door" }],
  [basic("grapple", "Grapple"), goblin],
  [basic("shove", "Shove"), null],
  [basic("grapple", "Fast Hands: Grapple", { bonus: true }), goblin],
  [gear("gear:hand", "hand", "Longsword"), kara],
  [gear("gear:use", "use", "Potion of Healing"), self],
  [gear("gear:use", "use", "Potion of Healing"), kara],
  [gear("gear:consume", "use", "Torch"), self],
  [gear("gear:consume", "use", "Torch"), goblin],
];

const squeeze = (line) => line.replace(/\s+/g, " ").trim();
const posted = ([played, aim, riders = [], choices = {}]) => ({
  content: composeSentence(played, aim, riders, choices),
  // As it comes back from the server: through the message's own schema.
  intent: parseMessageIntent(JSON.parse(JSON.stringify(intentBody(played, aim, riders, choices)))),
});

test("every shape the Hand posts reads as the aim bar previewed it, in six languages", () => {
  for (const play of PLAYS) {
    const [played, aim, riders = [], choices = {}] = play;
    const message = posted(play);
    assert.ok(message.intent, `the card survives its schema: ${message.content}`);
    for (const locale of LOCALES) {
      const t = tFor(locale);
      const shown = playedSentenceWords(t, locale, message.content, message.intent);
      assert.ok(shown, `${locale} reads "${message.content}"`);
      assert.equal(squeeze(shown), squeeze(composeDisplaySentence(played, aim, riders, choices, t, locale)), `${locale}: ${message.content}`);
      // Spanish, German and Chinese still carry two item lines in English.
      if (!/^I use my /.test(message.content)) assert.notEqual(shown, message.content, `${locale} left "${message.content}" in English`);
    }
  }
});

test("English shows the stored line, and no message moves without its card", () => {
  for (const play of PLAYS) {
    const message = posted(play);
    assert.equal(playedSentenceWords(tFor("en"), "en", message.content, message.intent), null);
    assert.equal(playerLineWords(tFor("en"), "en", message), message.content);
    for (const locale of LOCALES) assert.equal(playedSentenceWords(tFor(locale), locale, message.content, undefined), null);
  }
});

test("a line a player typed is shown as they wrote it", () => {
  const typed = ["I cast Fire Bolt at the rope holding the chandelier.", "I use my charm on the innkeeper.", "I use the rope to climb down.", "I ready myself for when the door opens."];
  const intents = [undefined, ...PLAYS.map((play) => posted(play).intent)];
  for (const content of typed) {
    for (const locale of LOCALES) assert.equal(playerLineWords(tFor(locale), locale, { content }), content);
  }
  // Even beside a card, words the card did not write keep the line whole.
  const bolt = posted(PLAYS[0]).intent;
  for (const content of ["I cast Fire Bolt at the rope.", "I cast Fire Bolt at Goblin 1, laughing.", "I cast Fire Bolt at Goblin 10.", "Watch this: I cast Fire Bolt at Goblin 1."]) {
    for (const locale of LOCALES) assert.equal(playedSentenceWords(tFor(locale), locale, content, bolt), null, content);
  }
  for (const intent of intents) assert.equal(playerLineWords(tFor("fr"), "fr", { content: "(ooc) I cast Fire Bolt at Goblin 1.", intent }), "(ooc) I cast Fire Bolt at Goblin 1.");
});

// Discussion 1762: outside a fight a pool spent by amount carries its number
// in the card (intent.amount), and its sentence closes with that number.
test("a number card from the folded hand reads in six languages, with its number", () => {
  const hands = card("feature:lay_on_hands", "Lay on Hands", { card: "feature", resourceId: "lay_on_hands" }, { target: "ally", compose: true, heals: true });
  for (const [aim, amount] of [[kara, 5], [self, 12]]) {
    const content = composeSentence(hands, aim).replace("  ", ` ${amount} `);
    const intent = parseMessageIntent(JSON.parse(JSON.stringify({ ...intentBody(hands, aim), amount })));
    assert.ok(intent?.amount === amount, "the number survives the schema");
    for (const locale of LOCALES) {
      const shown = playedSentenceWords(tFor(locale), locale, content, intent);
      assert.ok(shown, `${locale} reads "${content}"`);
      assert.notEqual(shown, content, `${locale} left "${content}" in English`);
      assert.ok(shown.includes(String(amount)), `${locale} keeps the number`);
      assert.ok(shown.includes(catalogs[locale]["hit points"]), `${locale} names the unit in its own words`);
      assert.ok(aim === self || shown.includes("Kara"), `${locale} keeps who it is for`);
      assert.ok(!/ for \d| on Kara/.test(shown), `${locale} leaves no English joint: ${shown}`);
    }
    // A number the card does not carry is the player's own: left as stored.
    for (const locale of LOCALES) assert.equal(playedSentenceWords(tFor(locale), locale, content.replace(String(amount), "3"), intent), null);
  }
});

test("a Ready's trigger stays in the player's own words", () => {
  const message = posted(PLAYS.find(([played]) => played.id === "basic:ready"));
  for (const locale of LOCALES) assert.match(playerLineWords(tFor(locale), locale, message), /the ogre steps through the door/);
});

test("the options an attack carries are read too", () => {
  const axe = card("attack:greataxe", "Greataxe", { card: "attack", weapon: "Greataxe" });
  const ids = ["reckless", "stunningStrike", "nonlethal", "useInspiration", "strokeOfLuck", "hurlThroughHell", "rapidStrike", "powerAttack", "luck", "stunShot", "openHand:prone", "openHand:push", "openHand:no reactions"];
  for (const id of ids) {
    const message = posted([axe, goblin, [smite], { options: [id] }]);
    const clause = message.content.split(". ")[1].replace(/\.?$/, ".");
    for (const locale of LOCALES) {
      const line = catalogs[locale][clause];
      assert.ok(line, `${locale} carries "${clause}"`);
      const shown = playerLineWords(tFor(locale), locale, message);
      assert.ok(shown.includes(line), `${locale}: ${shown}`);
      assert.doesNotMatch(shown, /\b(I|it|them|their)\b/, `${locale}: ${shown}`);
    }
  }
});

test("the summoning door's lines name the spell and its creatures", () => {
  const row = { spell: "Conjure Animals", level: 3, only: null, slotLevel: 3, ritual: false, disabled: null, blocked: null };
  const lines = [
    [summonDoorPost({ ...row, state: "begin", pick: null }, {}), "I begin casting {spell}{slot}."],
    [summonDoorPost({ ...row, state: "finish", pick: null, only: "Wolf" }, {}), "I finish casting {spell}{picked}."],
    [summonDoorPost({ ...row, state: "cast", pick: null, only: "Wolf" }, {}, true), "as a ritual"],
  ];
  for (const [{ content, intent }, key] of lines) {
    for (const locale of LOCALES) {
      const shown = playedSentenceWords(tFor(locale), locale, content, parseMessageIntent(intent));
      assert.ok(shown?.includes(contentName("spells", "Conjure Animals", locale)), `${locale}: ${content} / ${shown}`);
      assert.ok(catalogs[locale][key], `${locale} carries "${key}"`);
      assert.doesNotMatch(shown, /casting|as a ritual|slot/, `${locale}: ${shown}`);
    }
  }
});

// The GM's "Waiting on you" row is the same line the chat shows: it said the
// Hand's English under Chinese menus. "What should I press?" still sends the
// table's own words, which is what the assist reads.
{
  const { createElement } = await import("react");
  const { renderToReadableStream } = await import("react-dom/server");
  const { LocaleProvider } = await import("../src/lib/locale.tsx");
  const { QueuedAction } = await import("../src/app/campaigns/[campaignId]/DmQueuedAction.tsx");
  const message = { id: "m1", authorType: "player", userId: "u1", characterId: "c0", speech: [], ...posted([spell("Cure Wounds"), kara]) };
  for (const locale of LOCALES) {
    const row = createElement(QueuedAction, { campaignId: "c", name: "Mira", message, resolvable: false, onAsk: () => {} });
    const html = await new Response(await renderToReadableStream(createElement(LocaleProvider, { initialLocale: locale }, row))).text();
    assert.ok(!html.includes("I cast"), `${locale}: ${html}`);
    assert.ok(html.includes(playerLineWords(tFor(locale), locale, message)), `${locale}: ${html}`);
  }
  passed += 1;
}

console.log(`played-sentence-words: ${passed} passed`);

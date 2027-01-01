// Issue 1499: the facts and the news the world keeps ("Saltmere is now held by
// The Iron Hand.") read in English in the Facts tab, the news and the chat's
// "Word reaches you". They stay stored in English, the model reads them every
// turn; the screens translate the engine's own as they show them
// (src/lib/i18n/world-fact-lines.ts). Every expected line is read from the
// catalogs, never written here, and a sentence the engine rewords fails here
// instead of going back to English unseen.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

await import("../src/lib/i18n/line-readers-install.ts");
const { factWords } = await import("../src/lib/i18n/line-readers.ts");
const { WORLD_FACT_SENTENCES } = await import("../src/lib/i18n/world-fact-lines.ts");
const { storyLine } = await import("../src/lib/i18n/story-lines.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { avengeGoal, rumourFor } = await import("../src/lib/dm/departure-logic.ts");
const { DEED_WORDS } = await import("../src/lib/dm/faction-ranks-logic.ts");
const { sideChangeFact } = await import("../src/lib/dm/npc-allegiance-logic.ts");
const { regionalFactText } = await import("../src/lib/dm/regional-marks-logic.ts");
const { arrivalNewsLine, newsLineText, newsText, sharedNewsLine } = await import("../src/lib/world/news-logic.ts");
const { fallStakes, placeStakes } = await import("../src/lib/world/place-credit-logic.ts");
const { placeNewsText, PLACE_STATES } = await import("../src/lib/world/place-state-logic.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const catalogs = {};
for (const code of LOCALES) {
  catalogs[code] = JSON.parse(read(`src/lib/i18n/${code}.json`));
  installCatalog(code, catalogs[code]);
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });

const fill = (line, vars) => line.replace(/\{(\w+)\}/g, (_, slot) => {
  assert.ok(vars[slot] !== undefined, `a sample for {${slot}} in "${line}"`);
  return String(vars[slot]);
});
function expected(locale, key, vars = {}) {
  const line = catalogs[locale].messages[key];
  assert.ok(line, `${locale} carries "${key}"`);
  return fill(line, vars);
}
const word = (key) => (locale) => expected(locale, key);
const inLanguage = (locale, vars) => Object.fromEntries(Object.entries(vars).map(([slot, value]) => [slot, typeof value === "function" ? value(locale) : value]));
// A var given as a function is asked of the reader's language.
function shows(raw, key, vars = {}, tail = "") {
  for (const locale of LOCALES) assert.equal(factWords(tFor(locale), raw), expected(locale, key, inLanguage(locale, vars)) + tail, `${locale}: ${raw}`);
  assert.equal(factWords(tFor("en"), raw), raw, "the English screen keeps the engine's words");
}
function stays(raw) {
  for (const locale of LOCALES) assert.equal(factWords(tFor(locale), raw), raw, `${locale}: ${raw}`);
}

let passed = 0;
function test(name, run) {
  try {
    run();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}

const says = (line) => (typeof line === "string" ? line : line.says);
const shown = (line) => (typeof line === "string" ? line : line.shows);
const SAMPLE = { name: "Mira", other: "Bram", who: "Mira", foe: "Tovin", faction: "The Iron Hand", god: "Selvane", place: "Saltmere", prize: "the salt crown", arc: "The Drowned Bell", text: "the bell tolls. Twice.", note: "The gates were opened.", deed: "Cruelty" };

test("every sentence of the table reads as the catalog's in every language", () => {
  for (const line of WORLD_FACT_SENTENCES) {
    shows(fill(says(line), SAMPLE), shown(line), { ...SAMPLE, deed: word("Cruelty") }, says(line).endsWith(": {note}") ? ` ${SAMPLE.note}` : "");
  }
});

const F = { id: "f", name: "The Iron Hand" };
const G = { id: "g", name: "The Salt Court" };
const state = (kind, faction = null) => ({ kind, factionId: faction?.id ?? "", factionName: faction?.name ?? "", why: "", by: "gm", when: "", at: "", heard: true });

test("each faction's reason for thinking better or worse of the party is a sentence", () => {
  const seen = new Set();
  const settle = (stakes) => {
    for (const { delta, why } of stakes) {
      const moved = delta > 0 ? "rose" : "fell";
      seen.add(why);
      const key = `The party's standing with {faction} ${moved}: {who} ${why.replace("Saltmere", "{place}").replace("The Gilded Eel", "{foe}")}.`;
      for (const [who, read] of [["the party", word("the party")], ["Mira, Bram, and Tovin", (locale) => `Mira, Bram${expected(locale, " and ")}Tovin`]]) {
        shows(`The party's standing with The Iron Hand ${moved}: ${who} ${why}.`, key, { faction: "The Iron Hand", who: read, place: "Saltmere", foe: "The Gilded Eel" });
      }
    }
  };
  const befores = [null, state("held", F), state("besieged", G), state("ruined")];
  for (const before of befores) {
    for (const kind of [...PLACE_STATES, null]) {
      for (const by of [F, G, { id: "h", name: "The Third" }]) settle(placeStakes("Saltmere", before, [state("held", F)], { kind, factionId: by.id, factionName: by.name }));
      // A place taken back from whoever held it is its ruler's again.
      settle(placeStakes("Saltmere", before, [state("held", F)], { kind }, G));
    }
  }
  settle(fallStakes({ id: "x", name: "The Gilded Eel" }, [{ id: "f", stance: "enemy", secret: false }, { id: "g", stance: "ally", secret: false }]));
  assert.equal(seen.size, 18, [...seen].join("; "));
  const source = read("src/lib/world/place-credit.ts");
  assert.ok(source.includes("`The party's standing with ${faction.name} ${stake.delta > 0 ? \"rose\" : \"fell\"}: ${who} ${stake.why}.`"));
});

test("a deed moves a faction's regard and a god's favour", () => {
  assert.ok(read("src/lib/dm/faction-deeds.ts").includes('`${whose} with ${faction.name} ${delta > 0 ? "rose" : "fell"} for a deed by ${doer.name}: ${DEED_WORDS[beat]}.`'));
  assert.ok(read("src/lib/world/place-credit.ts").includes('\'s favour with ${god.name} ${delta > 0 ? "rose" : "fell"} for what was done at ${place}: ${DEED_WORDS[deed.beat]}.`'));
  for (const deed of Object.values(DEED_WORDS)) {
    shows(`The party's standing with The Iron Hand rose for a deed by Mira: ${deed}.`, "The party's standing with {faction} rose for a deed by {name}: {deed}.", { faction: "The Iron Hand", name: "Mira", deed: word(deed) });
  }
  // A reason the model gave is its own, whatever it says.
  assert.ok(read("src/lib/dm/faction-tools.ts").includes('`${whose} with ${faction.name} ${delta > 0 ? "rose" : "fell"}: ${reason}`'));
  shows("The party's standing with The Iron Hand fell: they burned Saltmere.", "The party's standing with {faction} fell: {text}", { faction: "The Iron Hand", text: "they burned Saltmere." });
  assert.ok(read("src/lib/dm/departure.ts").includes("${companion.name} reported what the party has done`"));
});

test("a place's news, its state and what ended it, the reason as written", () => {
  for (const kind of PLACE_STATES) {
    for (const faction of kind === "held" ? [F] : [null, F]) {
      const change = { kind, factionName: faction?.name ?? "" };
      const now = placeNewsText("Saltmere", change, null);
      const key = now.replace("Saltmere", "{place}").replace("The Iron Hand", "{faction}");
      shows(now, key, { place: "Saltmere", faction: "The Iron Hand" });
      shows(placeNewsText("Saltmere", { ...change, why: "the garrison slept. All of it" }, null), key, { place: "Saltmere", faction: "The Iron Hand" }, " The garrison slept. All of it.");
      const over = placeNewsText("Saltmere", { kind: null }, state(kind, faction));
      shows(over, over.replace("Saltmere", "{place}").replace("The Iron Hand", "{faction}"), { place: "Saltmere", faction: "The Iron Hand" });
    }
  }
});

test("the engine still writes the rest", () => {
  const holds = (path, ...pieces) => {
    const source = read(path);
    for (const piece of pieces) assert.ok(source.includes(piece), `${path} still writes "${piece}"`);
  };
  holds("src/lib/world/place-changes.ts", " is spoken of for the first time.");
  holds("src/lib/world/place-credit.ts", ' is broken${who ? `, brought down by ${who}` : ""}.');
  holds("src/lib/dm/world-tick.ts", '`Off-screen, "${reached.arc.name}" advanced: ${reached.rung}`', '} grew stronger as "${reached.arc.name}" advanced.`');
  holds("src/lib/dm/faction-logic.ts", " gained ground toward: ", " suffered a setback in: ");
  holds("src/lib/dm/npc-agency.ts", "`Off-screen, ${npc.name} achieved what they were working toward: ", '`Off-screen, ${winner.name} outmaneuvered ${loser.name} in their rivalry over "${collision.over}"; ${loser.name} lost ground and resents it.`');
  holds("src/lib/dm/relationship-subject.ts", " were betrothed`", " were married`", "fact: asSentence(summary)");
});

test("people who change sides, and one coming back for the party", () => {
  const change = { npcId: "n", npcName: "Mira", fromId: "f", fromName: F.name, toId: "g", toName: G.name, reason: "fallen", against: "Bram" };
  const vars = { name: "Mira", faction: F.name, other: G.name, foe: "Bram" };
  shows(sideChangeFact(change), "With {faction} broken, {name} went over to {other}.", vars);
  shows(sideChangeFact({ ...change, toName: "" }), "With {faction} broken, {name} walked away from it.", vars);
  shows(sideChangeFact({ ...change, reason: "grudge" }), "{name} broke with {faction} over a quarrel with {foe} and joined {other}.", vars);
  shows(sideChangeFact({ ...change, reason: "grudge", toName: "" }), "{name} broke with {faction} over a quarrel with {foe} and serves no faction now.", vars);
  shows(sideChangeFact({ ...change, reason: "fit" }), "{name} left {faction} and joined {other}, whose aims are closer to their own.", vars);
  shows(sideChangeFact({ ...change, reason: "fit", fromName: "" }), "{name} joined {other}, whose aims are close to their own.", vars);
  for (const [progress, done] of [[0, false], [1, false], [2, false], [3, true]]) {
    const rumour = rumourFor("Mira", progress, 3, done);
    shows(rumour, rumour.replace("Mira", "{name}"), { name: "Mira" });
  }
  shows(`Off-screen, Mira achieved what they were working toward: ${avengeGoal("Mira")}.`, "Off-screen, {name} has gathered enough help to bring down the party they left.", { name: "Mira" });
  shows(regionalFactText("Fog lies on the fen.", true), "{text} (fading now)", { text: "Fog lies on the fen." });
});

test("news drops the engine's mark, and reads in the chat piece by piece", () => {
  const arc = 'Off-screen, "The Drowned Bell" advanced: The bell tolls';
  shows(newsText(arc), "\"{arc}\" advanced: {text}", { arc: "The Drowned Bell", text: "The bell tolls" });
  const [bell, held, own] = [arc, "Saltmere is now held by The Iron Hand.", "A comet was seen over the fen."].map(newsLineText);
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const told = [expected(locale, "\"{arc}\" advanced: {text}", { arc: "The Drowned Bell", text: "The bell tolls." }), expected(locale, "{place} is now held by {faction}.", { place: "Saltmere", faction: "The Iron Hand" }), own];
    assert.equal(storyLine(t, sharedNewsLine(held)), expected(locale, "Word reaches you: {text}", { text: told[1] }));
    assert.equal(storyLine(t, arrivalNewsLine("Fenwick", [bell])), expected(locale, "Word reaches you in {place}: {text}", { place: "Fenwick", text: told[0] }));
    assert.equal(storyLine(t, arrivalNewsLine("Fenwick", [bell, held, own])), expected(locale, "Word reaches you in {place}, {count} pieces of news: {text}", { place: "Fenwick", count: 3, text: told.join(" ") }));
    // One piece of two sentences: nothing says where it ends, so all stays.
    const two = [newsLineText(`${arc}. Nobody rang it.`), held];
    assert.equal(storyLine(t, arrivalNewsLine("Fenwick", two)), expected(locale, "Word reaches you in {place}, {count} pieces of news: {text}", { place: "Fenwick", count: 2, text: two.join(" ") }));
  }
});

test("what the model or a person wrote stays as written", () => {
  for (const words of [
    "Vesh is Maerin's apprentice and has lived alone in the drowned quarter.",
    "The guard swore. Saltmere is now abandoned.",
    "The innkeeper said: Saltmere is now abandoned.",
    "The party's standing with the baker is good.",
    "",
  ]) stays(words);
});

console.log(`world fact lines: ${passed} checks passed.`);

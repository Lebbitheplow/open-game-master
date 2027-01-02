// Issue 1499: the story's notes in the chat (who left the party, a romance
// that moved, a settled dispute, the news, the weather, a pact come out)
// showed the engine's English at every table. The engine keeps its English,
// the model reads those lines; the chat reads them as it shows them
// (src/lib/i18n/story-lines.ts). A line comes from its producer where that is
// pure, and otherwise the producer's source must still hold the sentence.
// Every expected line is read from the catalog, never written here.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { storyLine, storyClauses, pactLine } = await import("../src/lib/i18n/story-lines.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { advanceResolutionNote } = await import("../src/lib/dm/advance-logic.ts");
const { rungLine } = await import("../src/lib/dm/romance-stage-logic.ts");
const { setAsideNote, resolvedNote } = await import("../src/lib/dm/coordination-logic.ts");
const { departureHow } = await import("../src/lib/dm/departure-logic.ts");
const { disputeTranscriptLine } = await import("../src/lib/dm/dispute-logic.ts");
const { rankNote } = await import("../src/lib/dm/faction-ranks-logic.ts");
const { planLine, openArgumentLine } = await import("../src/lib/dm/pact-logic.ts");
const { progressLine } = await import("../src/lib/dm/scene-tracker-logic.ts");
const { arrivalNewsLine, sharedNewsLine } = await import("../src/lib/world/news-logic.ts");
const { describeWeather } = await import("../src/lib/srd/weather.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const catalogs = {};
for (const code of LOCALES) {
  const catalog = JSON.parse(read(`src/lib/i18n/${code}.json`));
  catalogs[code] = catalog.messages;
  installCatalog(code, catalog);
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const enT = tFor("en");

const fill = (line, vars) => line.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole));
function expected(locale, key, vars = {}) {
  const line = catalogs[locale][key];
  assert.ok(line, `${locale} carries "${key}"`);
  return fill(line, vars);
}
// Several sentences, each [key, vars]; a var given as a function is asked of the reader's language.
const sentences = (locale, parts) =>
  parts
    .map(([key, vars = {}]) => expected(locale, key, Object.fromEntries(Object.entries(vars).map(([slot, value]) => [slot, typeof value === "function" ? value(locale) : value]))))
    .join(" ");
const word = (key) => (locale) => expected(locale, key);

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}
function shows(raw, parts, reader = storyLine) {
  for (const locale of LOCALES) assert.equal(reader(tFor(locale), raw), sentences(locale, parts), `${locale}: ${raw}`);
  assert.equal(reader(enT, raw), reader === storyLine ? null : raw, `English keeps its own words: ${raw}`);
}
// A sentence that is its own key, and the file whose source must hold these words of it.
const holds = (path, ...words) => {
  const source = read(path);
  for (const piece of words) assert.ok(source.includes(piece), `${path} still writes "${piece}"`);
};
const own = (key, vars = {}, spoken = {}) => shows(fill(key, vars), [[key, { ...vars, ...spoken }]]);

const A = { name: "Mira", other: "Bram" };

test("an advance answered, and a romance that moves", () => {
  shows(advanceResolutionNote("approved", "Bram", "Mira"), [["{name} said yes to {other}: they are now openly courting.", A]]);
  shows(advanceResolutionNote("declined", "Bram", "Mira"), [["{name} turned {other} down. {other} does not ask again for now.", A]]);
  shows(advanceResolutionNote("cancelled", "Mira", "Bram"), [["{name}'s advance toward {other} was withdrawn. Nothing changed between them.", A]]);
  shows(advanceResolutionNote("expired", "Bram", "Mira"), [["{name} gave {other} no answer, and the moment passed. Nothing changed between them.", A]]);
  shows(rungLine({ kind: "over", from: "married" }, "Mira", "Bram", String), [["The romance between {name} and {other} is over.", A]]);
  const cooled = { interested: "drawn to each other", courting: "courting", together: "partners", betrothed: "betrothed", married: "married" };
  for (const [from, words] of Object.entries(cooled)) {
    shows(rungLine({ kind: "down", from }, "Mira", "Bram", String), [[`Things have cooled between {name} and {other}: they are no longer ${words}.`, A]]);
  }
  for (const words of ["felt something unspoken pass between them", "began openly courting", "became partners", "were betrothed", "were married"]) {
    holds("src/lib/dm/relationship-subject.ts", `} ${words}\``);
    own(`{name} and {other} ${words}.`, A);
  }
});

test("poison, illness and madness", () => {
  holds("src/lib/srd/afflictions.ts", "Midnight Tears", "Pale Tincture", "Sight Rot", "Cackle Fever", "Sewer Plague");
  own("Midnight: {poison} takes {name} ({hp} poison damage).", { poison: "Midnight Tears", name: "Mira", hp: 31 }, { poison: word("Midnight Tears") });
  own("{name} is free of {poison}.", { poison: "Pale Tincture", name: "Mira" }, { poison: word("Pale Tincture") });
  own("{name} is free of {poison}.", { poison: "Grey Sap", name: "Mira" });
  for (const disease of ["Sight Rot", "Cackle Fever", "Sewer Plague"]) own("{name} shows the symptoms of {disease}.", { disease, name: "Mira" }, { disease: word(disease) });
  own("{name}'s long-term madness passes.", { name: "Mira" });
});

test("commanded creatures and allies who change sides", () => {
  const held = { holder: "Ilse", feature: "Command Undead" };
  own("{name} breaks free of {holder}'s {feature} as the hour ends.", { name: "Skeleton", ...held });
  const two = "{name} breaks free of {holder}'s {feature} as hour {n} ends.";
  shows(`${fill(two, { name: "Skeleton", n: 1, ...held })} ${fill(two, { name: "Ghoul", n: 2, ...held })}`, [
    [two, { name: "Skeleton", n: 1, ...held }],
    [two, { name: "Ghoul", n: 2, ...held }],
  ]);
  holds("src/lib/dm/authored-turns.ts", "regains ${given} hit points.");
  own("{feature}: {name} regains {hp} hit points.", { feature: "Oak's Vigor", name: "Mira", hp: 7 });
  holds("src/lib/dm/combat-sides.ts", "turns against the party.", "fights beside the party again.");
  own("{name} turns against the party.", { name: "Bram" });
  own("{name} fights beside the party again.", { name: "Bram" });
  own("{name} is dominated: the GM plays {name} until the charm ends.", { name: "Mira" });
  own("{name} was a temporary ally and leaves the party now that the fight is over.", { name: "Bram" });
  own("{who} were temporary allies and leave the party now that the fight is over.", { who: "Bram and Tovin" }, { who: (locale) => `Bram${expected(locale, " and ")}Tovin` });
  own("{name} no longer takes {other}'s orders in a fight: what the party has done stands between them. The GM plays their turns now.", { name: "Bram", other: "Mira" });
});

test("a companion who leaves, in every way they do", () => {
  const lower = (how) => how[0].toLowerCase() + how.slice(1);
  const seen = new Set();
  for (const response of ["walk_out", "slip_away", "report", "confront", "bide_strike"]) {
    for (const where of ["fight", "night", "split", "road", "camp"]) {
      const how = departureHow(response, where);
      if (how) seen.add(lower(how));
    }
  }
  assert.ok(seen.size >= 9, [...seen].join("; "));
  for (const how of seen) shows(`Bram ${how}.`, [[`{name} ${how}.`, { name: "Bram" }]]);
  own("{name} left to report the party to {faction}.", { name: "Bram", faction: "The Lantern Watch" });
  for (const how of ["was sent away by the party", "fell fighting the party", "fought the party and got away", "crawled away in the night, beaten"]) {
    own(`{name} ${how}.`, { name: "Bram" });
  }
});

test("a settled dispute keeps the player's reason as typed", () => {
  const about = { raisedBy: "Mira's player", reason: "" };
  const standing = "the ruling stands as narrated.";
  shows(disputeTranscriptLine({ ...about, status: "upheld", byVote: true }), [["{name}'s player disputed the last ruling.", A], [`The table voted: ${standing}`]]);
  shows(disputeTranscriptLine({ ...about, status: "upheld", byVote: false }), [["{name}'s player disputed the last ruling.", A], [`The steerer ruled: ${standing}`]]);
  const undone = "Treat it as never having happened and continue from the moment before it; the steerer may revert the turn.";
  // The reason quotes a ruling itself: the table's own is the last one.
  const reason = `He said "no". The table voted: the ruling stands as narrated. Bram walked out on the party.`;
  for (const [byVote, how] of [[true, "The table voted"], [false, "The steerer ruled"]]) {
    shows(disputeTranscriptLine({ raisedBy: "A player", reason, status: "overruled", byVote }), [['A player disputed the last ruling: "{reason}".', { reason }], [`${how}: the ruling is overruled.`], [undone]]);
  }
  const checks = [
    { who: "Mira", check: "Persuasion check", total: 17, rolledAt: 20, judgedAt: 15 },
    { who: "Bram", check: "Strength check", total: 9, rolledAt: null, judgedAt: 15 },
    { who: "Mira", check: "Stealth check", total: 12, rolledAt: 14, judgedAt: null },
    { who: "Bram", check: "Arcana check", total: 8, rolledAt: null, judgedAt: null },
  ];
  shows(disputeTranscriptLine({ ...about, reason: "we had cover", status: "overruled", byVote: false, checks }), [
    [`{name}'s player disputed the last ruling: "{reason}".`, { name: "Mira", reason: "we had cover" }],
    ["The steerer ruled: the ruling is overruled, and the dice rolled under it stand."],
    ["{name}'s {skill} check of {total} is judged against DC {dc}: a success.", { name: "Mira", skill: word("Persuasion"), total: 17, dc: 15 }],
    ["{name}'s {skill} check of {total} is judged against DC {dc}: a failure.", { name: "Bram", skill: word("Strength"), total: 9, dc: 15 }],
    ["{name}'s {skill} check of {total} (rolled against DC {dc}) is kept.", { name: "Mira", skill: word("Stealth"), total: 12, dc: 14 }],
    ["{name}'s {skill} check of {total} is kept.", { name: "Bram", skill: word("Arcana"), total: 8 }],
    ["Tell that moment again from them, and do not roll them again; the steerer may revert the turn."],
  ]);
  shows(disputeTranscriptLine({ ...about, status: "withdrawn", byVote: false }), [["{name}'s player withdrew their dispute of the last ruling.", A]]);
  own("A player withdrew their dispute of the last ruling.");
});

const entry = (name, text, more = {}) => ({ characterId: name, name, text, state: "ready", companion: false, ...more });

test("a coordinated plan set aside keeps what the players wrote", () => {
  const why = { fight: "A fight began before the party's coordinated plan was resolved", lapsed: "The party's coordinated plan sat untouched and lapsed", cancelled: "The lead set the party's coordinated plan aside" };
  for (const [reason, lead] of Object.entries(why)) {
    shows(setAsideNote({ entries: [] }, reason), [[`${lead}.`]]);
    shows(setAsideNote({ entries: [entry("Mira", "open the gate; step 2, quietly"), entry("Bram", "hold (the) line")] }, reason), [
      [`${lead}; none of it was carried out ({staged}).`, { staged: "Mira: open the gate; step 2, quietly; Bram: hold (the) line" }],
    ]);
  }
  shows("The lead set the party's coordinated plan aside; none of it was carried out (step 1, Mira: open the gate; step 2, Bram: wait).", [
    [`${why.cancelled}; none of it was carried out ({staged}).`, { staged: (locale) => `${expected(locale, "step {n}", { n: 1 })}, Mira: open the gate; ${expected(locale, "step {n}", { n: 2 })}, Bram: wait` }],
  ]);
});

test("a resolved plan: the order, one request, the passes", () => {
  const together = ["The party acts together; the GM resolves the plan as one moment."];
  shows(resolvedNote({ entries: [entry("Mira", "open the gate"), entry("Tovin", "hold")] }), [together]);
  holds("src/lib/dm/coordination-logic.ts", '?? "The party"} asked ${entry.name} to ${entry.text}.`', "`Passed: ${passed.join", "The party acts in order: ");
  shows(`${together[0]} Mira asked Bram to hold the door. Quietly. Passed: Tovin, Ilse.`, [
    together,
    ["{name} asked {other} to {text}.", { ...A, text: "hold the door. Quietly" }],
    ["Passed: {names}.", { names: "Tovin, Ilse" }],
  ]);
  shows(`${together[0]} The party asked Bram to hold the door.`, [together, ["{name} asked {other} to {text}.", { name: word("The party"), other: "Bram", text: "hold the door" }]]);
  shows("The party acts in order: 1. Mira and Bram together; 2. Tovin. The GM resolves the plan as one scene, step by step.", [
    ["The party acts in order: {order}.", { order: (locale) => `1. ${expected(locale, "{names} together", { names: `Mira${expected(locale, " and ")}Bram` })}; 2. Tovin` }],
    ["The GM resolves the plan as one scene, step by step."],
  ]);
  // Two requests cannot be told from one that holds the word: left as written.
  const two = " Mira asked Bram to hold. Tovin asked Ilse to wait.";
  for (const locale of LOCALES) assert.equal(storyLine(tFor(locale), together[0] + two), expected(locale, together[0]) + two);
});

test("news and the storyteller's own words are kept as written", () => {
  const news = "Bram walked out on the party.\nThe mill burned.";
  shows(sharedNewsLine(news), [["Word reaches you: {text}", { text: news }]]);
  shows(arrivalNewsLine("Saltmere", [news]), [["Word reaches you in {place}: {text}", { place: "Saltmere", text: news }]]);
  shows(arrivalNewsLine("Saltmere", ["One.", "Two."]), [["Word reaches you in {place}, {count} pieces of news: {text}", { place: "Saltmere", count: 2, text: "One. Two." }]]);
  own("The monsters act: {text}", { text: "The Goblin turns against the party.\nIt laughs." });
  own("Lair action (initiative 20, round {n}): {text}", { n: 3, text: "The Oak is open." });
});

test("a deed spoken of, and a standing with each faction", () => {
  holds("src/lib/world/place-credit.ts", "Word spreads of what ", "Word spreads that ", " brought down ", "The party is now ");
  own("Word spreads of what the party did at {place}.", { place: "Saltmere" });
  own("Word spreads that the party brought down {faction}.", { faction: "The Salt Court" });
  own("Word spreads of what {who} did at {place}.", { who: "Mira, Bram, and Tovin", place: "Saltmere" }, { who: (locale) => `Mira, Bram${expected(locale, " and ")}Tovin` });
  own("Word spreads that {who} brought down {faction}.", { who: "Mira", faction: "The Salt Court" });
  const lead = "Word spreads of what the party did at {place}.";
  for (const standing of ["hunted", "disliked", "suspected", "noticed", "trusted", "honoured"]) {
    shows(`${fill(lead, { place: "Saltmere" })} The party is now ${standing} by The Lantern Watch, unknown to Salt, Sand and Sons.`, [
      [lead, { place: "Saltmere" }],
      ["The party is now {standing} by {faction}.", { standing: word(standing), faction: "The Lantern Watch" }],
      ["The party is now unknown to {faction}.", { faction: "Salt, Sand and Sons" }],
    ]);
  }
});

test("a rank gained or lost", () => {
  const event = { who: "The party", faction: "The Lantern Watch", rank: { name: "Lamplighter" } };
  const faction = { rank: "Lamplighter", faction: "The Lantern Watch" };
  shows(rankNote({ ...event, gained: true }), [["The party is now {rank} of {faction}.", faction]]);
  shows(rankNote({ ...event, gained: false }), [["The party is no longer {rank} of {faction}.", faction]]);
  const god = { name: "Mira", rank: "Lamplighter", god: "The Lantern Watch" };
  shows(rankNote({ ...event, who: "Mira", deity: true, gained: true }), [["{name} now stands as {rank} in the favour of {god}.", god]]);
  shows(rankNote({ ...event, who: "Mira", deity: true, gained: false }), [["{name} no longer stands as {rank} in the favour of {god}.", god]]);
});

test("scenes counted in successes", () => {
  const tracker = { title: "Cross: the flooded crypt", successes: 2, successesNeeded: 4, failures: 0, failuresAllowed: 3, status: "running", onSuccess: "", onFailure: "" };
  const count = { title: tracker.title, won: 2, needed: 4, lost: 1, allowed: 3 };
  for (const failures of [0, 1]) {
    const base = failures ? "{title}: {won} of {needed}, {lost} of {allowed} failures." : "{title}: {won} of {needed}.";
    const at = { ...tracker, failures };
    shows(progressLine(at), [[base, count]]);
    shows(progressLine({ ...at, status: "won" }), [[`${base} Done.`, count]]);
    shows(progressLine({ ...at, status: "won", onSuccess: "It fails: no." }), [[`${base} Done: {text}.`, { ...count, text: "It fails: no" }]]);
    shows(progressLine({ ...at, status: "lost" }), [[`${base} It fails.`, count]]);
    shows(progressLine({ ...at, status: "lost", onFailure: "The bell tolls." }), [[`${base} It fails: {text}.`, { ...count, text: "The bell tolls" }]]);
  }
  const scene = { title: "The \"last\" bell", n: 2, won: 1, needed: 4, lost: 1, allowed: 3 };
  for (const kind of ["Exploration", "Negotiation", "Chase", "Ritual or task"]) own(`${kind} in progress, "{title}", round {n}: {won} of {needed} successes, {lost} of {allowed} failures.`, scene);
  own('A goal in this fight, "{title}": {won} of {needed}.', scene);
  own('A goal in this fight, "{title}": {won} of {needed}, {lost} of {allowed} failures.', scene);
  own('"{title}" is called off.', scene);
  own('"{title}" is called off: {text}.', { ...scene, text: "Bram is open" });
  holds("src/lib/dm/scene-tools.ts", "is called off");
});

test("acts, chapters and shared experience", () => {
  const act = { act: 1, title: "The Drowned Bell", saga: "The Salt Crown", part: 1, parts: 3, quest: "The Winter Throne" };
  own('Act {act}, "{title}", begins: the saga of "{saga}".', act);
  own('Act {act} begins: the saga of "{saga}".', act);
  // A long main quest opens and ends a part at a time (campaign length Epic).
  own('Act {act}, "{title}", begins: part {part} of {parts} of "{quest}", "{saga}".', act);
  own('Act {act} begins: part {part} of {parts} of "{quest}", "{saga}".', act);
  const recap = " Bram walked out on the party.";
  for (const key of ["the saga of", 'part {part} of {parts} of "{quest}":'].flatMap((ends) => ['Act {act}, "{title}",', "Act {act}"].map((head) => `${head} comes to a close, and with it ${ends} "{saga}".`))) {
    own(key, act);
    for (const locale of LOCALES) assert.equal(storyLine(tFor(locale), fill(key, act) + recap), expected(locale, key, act) + recap);
  }
  holds("src/lib/dm/arc.ts", "and with it the saga of", "the saga of ", "and with it part ", ": part ${began.part.part} of ");
  own("The story rewinds to the start of Chapter {n}.", { n: 4 });
  own("The party divides {xp} experience between {names}.", { xp: 300, names: "Mira, Bram, Tovin" });
  own("The Game Master could not answer that out of character. Ask again, or carry on.");
  own("The Game Master could not answer that out of character ({reason}). Ask again, or carry on.", { reason: "Some new cause (seen once)" });
});

test("companions with a grudge or a price, and a shop", () => {
  shows(openArgumentLine("Mira", "Bram"), [["{name} argues at the fire, loud enough for everyone, that the party has lost its way, and presses {other} to say so too.", A]]);
  for (const key of ["{name} refuses to fight unpaid.", "{name} refuses a spell for {other}.", "{name} refuses a potion for {other}.", "{name} refuses an order from their commander.", "{name} refuses an order from {other}.", "{name} takes their share and fights."]) own(key, A);
  own("{name} wants their share before they fight: {gold} gp.", { name: "Bram", gold: 25 });
  holds("src/lib/dm/shop-tools.ts", "${shop.name} is open.");
  own("{name} is open.", { name: "St. Ivo's Lantern" });
});

test("the weather in whole sentences, the GM's reason after it", () => {
  const air = { freezing: "bitterly cold", cold: "cold", mild: "mild", warm: "warm", hot: "hot" };
  const skies = ["a clear sky", "a low grey overcast", "light rain", "driving rain", "a storm", "falling snow", "heavy snow", "thick fog", "a hard wind under a clear sky"];
  for (const sky of skies) {
    for (const [index, warmth] of Object.values(air).entries()) {
      const wind = [["", null], [", a gale blowing", "A gale is blowing."], [", a breeze", "A breeze is blowing."]][index % 3];
      const sight = [["", null], ["; visibility is poor", "Visibility is poor."], ["; visibility is very poor", "Visibility is very poor."]][index % 3];
      shows(`Weather: ${warmth}, ${sky}${wind[0]}${sight[0]}.`, [[`Weather: ${sky}.`], [`The air is ${warmth}.`], ...[wind[1], sight[1]].filter(Boolean).map((key) => [key])]);
    }
  }
  // Every weather the engine can describe is known.
  const source = read("src/lib/srd/weather.ts");
  const words = (name) => [...source.slice(source.indexOf(name)).split("};")[0].matchAll(/(\w+): "([^"]+)"/g)].map((found) => found[1]);
  for (const sky of [...new Set([...words("SKY_WORDS"), "rain", "snow"])]) {
    for (const temperature of words("TEMPERATURE_WORDS")) {
      for (const wind of ["calm", "breeze", "gale"]) {
        for (const precipitation of [0, 1, 2, 3]) {
          const raw = describeWeather({ sky, temperature, wind, precipitation });
          assert.ok(storyLine(tFor("fr"), raw), raw);
        }
      }
    }
  }
  const raw = "Weather: cold, light rain. The Oak is open.";
  for (const locale of LOCALES) assert.equal(storyLine(tFor(locale), raw), `${sentences(locale, [["Weather: light rain."], ["The air is cold."]])} The Oak is open.`);
});

test("clauses inside a note other rules translate", () => {
  holds("src/lib/dm/rest-benefits.ts", " Each day ended in a night's long rest (long rests taken: ${each}).");
  for (const locale of LOCALES) {
    const said = storyClauses(tFor(locale), "7 days of downtime passes. DATE. Each day ended in a night's long rest (long rests taken: Mira one, Tovin 2).");
    const nights = expected(locale, "Each day ended in a night's long rest (long rests taken: {rests}).", { rests: "Mira 1, Tovin 2" });
    assert.ok(said.endsWith(` DATE. ${nights}`), said);
    const [before, after] = catalogs[locale]["{duration} of downtime passes."].split("{duration}");
    assert.ok(said.startsWith(before) && said.includes(after) && !said.includes("7 days"), said);
    assert.equal(storyClauses(tFor(locale), "Mira naps."), "Mira naps.");
  }
  const raw = "2 weeks of downtime passes.";
  assert.equal(storyClauses(enT, raw), raw);
});

test("the pact card, sentence by sentence", () => {
  const openers = ["The pact is out in the open", "The pact caught a spy and moved at once", "The pact made its move"];
  const plans = [
    [{ plan: "leave" }, "They meant to leave the party together."],
    [{ plan: "sabotage", tactic: null }, "They meant to weaken the party, then leave together."],
    [{ plan: "strike" }, "They meant to turn on the party together."],
    [{ plan: "sabotage", tactic: "theft" }, "They meant to steal the party's best thing in the night, then leave together."],
    [{ plan: "sabotage", tactic: "false_trail" }, "They meant to lead the party off the road and slip away, then leave together."],
    [{ plan: "sabotage", tactic: "denounce" }, "They meant to denounce the party to the power it answers to, then leave together."],
  ];
  const moments = {
    night_watch: "The moment they chose: the night watch of a long rest.",
    road: "The moment they chose: on the road.",
    fight: "The moment they chose: in a fight, on the leader's own turn (or as the party sleeps).",
  };
  const members = "Bram, Tovin";
  for (const [plan, told] of plans) {
    for (const [trigger, moment] of Object.entries(moments)) {
      const body = `: ${members}, meaning to ${planLine({ ...plan, trigger })}.`;
      shows(`Mira told the party of the pact${body}`, [["{by} told the party of the pact: {members}.", { by: "Mira", members }], [told], [moment]], pactLine);
      for (const opener of openers) shows(`${opener}${body}`, [[`${opener}: {members}.`, { members }], [told], [moment]], pactLine);
    }
  }
  const strike = [
    ["The pact strikes."],
    ["{name} turns against the party.", { name: "Bram" }],
    ["{name} turns on {other}.", { name: "Tovin", other: "Mira" }],
    ["{name} turns on the party.", { name: "Ilse" }],
    ["{name} had only been playing along with the pact.", { name: "Mira" }],
    ["{name} goes with the pact.", { name: "Odo" }],
    ["{name} caught {thief} with a hand in the party's packs.", { name: "Mira", thief: "Bram" }],
    ["{name} took {other}'s {item} in the night.", { name: "Bram", other: "Mira", item: "Bell of Salt" }],
    ["{name} went through the party's packs and found nothing worth taking.", { name: "Bram" }],
    ["{name} saw {thief} turning the party from the road in time.", { name: "Mira", thief: "Bram" }],
    ["{name} led the party off the road: it has lost a day and is somewhere it never meant to be.", { name: "Bram" }],
    ["{name} had taken {other}'s {item}.", { name: "Tovin", other: "Mira", item: "Bell of Salt" }],
    ["{name} caught {thief} reaching for {other}'s {item}.", { name: "Mira", thief: "Bram", other: "Tovin", item: "Bell of Salt" }],
    ["{name} caught {thief} in the act: {text}.", { name: "Mira", thief: "Bram", text: "poison the well" }],
  ];
  shows(strike.map(([key, vars = {}]) => fill(key, vars)).join(" "), strike, pactLine);
  for (const locale of LOCALES) {
    const said = pactLine(tFor(locale), "Bram took Mira's purse (12 gp 5 sp) in the night.");
    const [lead] = expected(locale, "{name} took {other}'s purse ({price}) in the night.", { name: "Bram", other: "Mira" }).split("{price}");
    assert.ok(said.startsWith(`${lead}12 `), said);
  }
});

test("a secret deed in a player's words is never read as the engine's", () => {
  const deed = "slip away. Bram turns against the party. The pact strikes";
  const secret = "{name} had, in secret: {text}.";
  shows(`Mira had, in secret: ${deed}. Its harm is resolved now, with the real tools. Bram had, in secret: take the ring.`, [
    [secret, { name: "Mira", text: deed }],
    ["Its harm is resolved now, with the real tools."],
    [secret, { name: "Bram", text: "take the ring" }],
  ], pactLine);
});

test("what is not one of the story's lines stays as written", () => {
  const unknown = ["Mira hums a tune.", "Bram turns against the party. Then something new happens.", "Someone says: Bram is open.", "The party is now lost.", "Weather: strange, a purple sky.", "", "Mira\nBram is open.", "Mira nods. The Oak is open."];
  for (const locale of LOCALES) {
    for (const raw of unknown) assert.equal(storyLine(tFor(locale), raw), null, `${locale}: ${raw}`);
    assert.equal(pactLine(tFor(locale), "A pact nobody wrote."), "A pact nobody wrote.");
    const half = "The pact strikes. A new thing. Bram turns against the party.";
    assert.equal(pactLine(tFor(locale), half), `${expected(locale, "The pact strikes.")} A new thing. Bram turns against the party.`);
  }
});

console.log(`story lines: ${passed} checks passed.`);

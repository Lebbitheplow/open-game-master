// A line said in a language of the world (issue #1609), from the GM's words to
// each seat's screen:
//
//   - the GM writes it in brackets where it is said; the stored passage holds
//     only how it sounds, and nothing the server keeps or sends to the whole
//     table holds its words;
//   - the player whose hero followed it is sent the words: live, in the draft
//     as it is written, on a replay, on a reload and in a page of history;
//   - who followed is settled when it is said;
//   - an edit, a reroll and a scene continued keep what they did not change;
//   - the GM reads its own passages as it told them;
//   - a translation, a voice and the lines' speakers go by what is shown.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call as callRoute } from "./lib/enforce-campaign.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-spoken-words");
const { withoutSentences } = await import("../src/lib/dm/claims-logic.ts");
const { withoutRepeatedSentences } = await import("../src/lib/dm/narration-tidy-logic.ts");
const { asTold, hear, mayHoldSpoken, openQuote, sealSpoken, sealedSpeakers, shownLine, spokenStream, withoutSpokenLabels, wordsOf } = await import("../src/lib/language/spoken-logic.ts");

// ---- the rules, on their own ----

const NAMES = ["Reedspeech", "Attic"];
const languageOf = (label) => NAMES.find((name) => label.toLowerCase().includes(name.toLowerCase())) ?? null;
const seal = (language, mark) => ({ language, mark, shown: shownLine(language, mark, ""), by: ["tamsin"] });
const sealed = (text, earlier) => sealSpoken(text, languageOf, seal, earlier);

await test("A line is taken out wherever it stands, and everything else is left as it was.", () => {
  const { text, spoken } = sealed('Issa leans in. [Reedspeech: "Wait for dusk."] She looks away. [roll:0f] [sighs] [Note: later]');
  assert.equal(text, 'Issa leans in. *(Reedspeech)* "..." She looks away. [roll:0f] [sighs] [Note: later]');
  assert.deepEqual(spoken.map((entry) => entry.mark), ['[Reedspeech: "Wait for dusk."]']);
  assert.equal(mayHoldSpoken("[roll:0f] and [sighs]"), false);
  // As the narrator has written it: no quotes, a word beside the name, two
  // people in one bracket, a bracket inside.
  for (const [mark, words] of [
    ["[Reedspeech: Wait for dusk.]", '"Wait for dusk."'],
    ["[In reedspeech, low: “Wait for dusk.”]", "“Wait for dusk.”"],
    ['[Reedspeech: Dovik, "Wait." Issa, "For dusk."]', 'Dovik, "Wait." Issa, "For dusk."'],
    ['[Reedspeech: "[softly] Wait for dusk."]', '"[softly] Wait for dusk."'],
  ]) {
    const out = sealed(`He nods. ${mark} Then he goes.`);
    assert.equal(wordsOf(mark), words);
    assert.doesNotMatch(out.text, /dusk|softly|Dovik/, mark);
    assert.match(out.text, /^He nods\. \*\(Reedspeech\)\* ("\.\.\." ?)+ Then he goes\.$/, mark);
  }
});

await test("A bracket never closed hides the rest of its paragraph, and not the one after it.", () => {
  assert.equal(sealed('He nods. [Reedspeech: "Wait for dusk." He turns.\n\nThe rope creaks.').text, 'He nods. *(Reedspeech)* "..."\n\nThe rope creaks.');
  assert.equal(sealed('[Reedspeech: "Wait. [Attic: "For dusk."] He turns.').text, '*(Reedspeech)* "..."*(Attic)* "..." He turns.');
  assert.doesNotMatch(sealed('[Reedspeech: "Wait.\n\nFor dusk."] He turns.').text, /dusk/);
});

await test("Whoever follows a line reads it in its place, and the GM reads it as it was told.", () => {
  const told = 'A. [Reedspeech: "One."] B. [Attic: "Two."] C. [Reedspeech: "Three."]';
  const { text, spoken } = sealed(told);
  assert.equal(asTold(text, spoken), told);
  const heard = spoken.filter((entry) => entry.language === "Reedspeech").map((entry) => ({ shown: entry.shown, words: `*(Reedspeech)* ${wordsOf(entry.mark)}` }));
  assert.equal(hear(text, heard), 'A. *(Reedspeech)* "One." B. *(Attic)* "..." C. *(Reedspeech)* "Three."');
  assert.equal(hear(text, undefined), text);
  // A person's edit comes back sealed; what they left alone is still held.
  const edited = sealed(text.replace("B.", "Better.").replace('*(Attic)* "..."', ""), spoken);
  assert.equal(asTold(edited.text, edited.spoken), 'A. [Reedspeech: "One."] Better.  C. [Reedspeech: "Three."]');
});

await test("A stream sends no part of a line before it is whole, however it is cut.", () => {
  const told = 'Issa [Reedspeech: "Wait [softly] for dusk."] looks [away] and [Attic: "Go." End';
  const whole = sealed(told).text;
  for (let size = 1; size <= 9; size += 1) {
    const stream = spokenStream(languageOf, seal);
    let out = "";
    const take = (pieces) => {
      for (const piece of pieces) out += typeof piece === "string" ? piece : piece.shown;
      assert.ok(whole.startsWith(out), `${size}: ${out}`);
    };
    for (let at = 0; at < told.length; at += size) take(stream.push(told.slice(at, at + size)));
    take(stream.flush());
    assert.equal(out, whole, `cut every ${size}`);
  }
  // Text with no line in it is never held.
  assert.deepEqual(spokenStream(languageOf, seal).push("The rope [creaks] on. "), ["The rope [creaks] on. "]);
});

await test("A line's speaker moves to what is shown of it, and no line is stored with its words.", () => {
  const speaker = (name) => ({ kind: "npc", id: name, name });
  const out = sealed('"Mind the rope." [Reedspeech: "Wait for dusk."]');
  const lines = [
    { line: "Mind the rope.", speaker: speaker("Issa") },
    { line: "Wait for dusk.", speaker: speaker("Issa") },
    { line: "for dusk", speaker: speaker("Issa") },
  ];
  assert.deepEqual(sealedSpeakers(lines, [out.text], out.spoken).map((entry) => entry.line), ["Mind the rope.", "..."]);
  // Two people whose lines now read the same: neither gets a face.
  const two = sealed('[Reedspeech: "Wait."] [Reedspeech: "Go now."]');
  assert.deepEqual(sealedSpeakers([{ line: "Wait.", speaker: speaker("Issa") }, { line: "Go now.", speaker: speaker("Dovik") }], [two.text], two.spoken), []);
  assert.equal(withoutSpokenLabels('Issa: *(Reedspeech)* "Sela." *(quietly)* done'), 'Issa: "Sela." *(quietly)* done');
});

await test("A line is known by the colon a Chinese table's narrator writes, and is never mistaken for a note.", () => {
  const out = sealed('Issa nods. [Reedspeech\uFF1A"Wait for dusk."] She goes. [Note\uFF1Alater]');
  assert.equal(out.text, 'Issa nods. *(Reedspeech)* "..." She goes. [Note\uFF1Alater]');
  assert.equal(wordsOf(out.spoken[0].mark), '"Wait for dusk."');
});

await test("A cut takes a line whole or leaves it whole, whatever sentence of it is named.", () => {
  // Its first sentence cut alone took the label and the bracket with it, and
  // the rest of the line stood on the page in plain words.
  for (const mark of ['[Reedspeech: "Wait here. Go at dusk."]', "[Reedspeech: Wait here. Go at dusk.]", '[In Reedspeech, low: "Wait here." Then, "Go at dusk."]', '[Reedspeech\uFF1A"Wait here. Go at dusk."]']) {
    const told = `Issa leans in over the rail. ${mark} She looks away down the river.`;
    for (const quote of ["Wait here.", "Go at dusk."]) {
      assert.doesNotMatch(sealed(withoutSentences(told, [quote])).text, /Wait here|at dusk/, `${mark} cut at ${quote}`);
    }
    const tidied = withoutRepeatedSentences(["Go at dusk. Wait here.", told]).join(" ").replace("Go at dusk. Wait here.", "");
    assert.doesNotMatch(sealed(tidied).text, /Wait here|at dusk/, mark);
  }
  assert.equal(withoutSentences("Issa leans in over the rail. [sighs] She looks away.", ["Issa leans in"]), "[sighs] She looks away.");
});

await test("A line cut from a passage leaves the others their own words, though they all read alike.", () => {
  const { text, spoken } = sealed('Issa turns. [Attic: "One of us."] Dovik nods. [Attic: "Two of them."] The rope creaks. [Attic: "Three days."]');
  const edit = (was) => {
    const out = sealSpoken(was, languageOf, seal, spoken, text);
    return asTold(out.text, out.spoken);
  };
  assert.equal(edit(text.replace('*(Attic)* "..." ', "")), 'Issa turns. Dovik nods. [Attic: "Two of them."] The rope creaks. [Attic: "Three days."]');
  assert.equal(edit(text.replace(' Dovik nods. *(Attic)* "..."', "")), 'Issa turns. [Attic: "One of us."] The rope creaks. [Attic: "Three days."]');
  assert.equal(edit(text.replace("Dovik nods.", "Dovik frowns.")), 'Issa turns. [Attic: "One of us."] Dovik frowns. [Attic: "Two of them."] The rope creaks. [Attic: "Three days."]');
});

await test("What a record quotes of a passage holds no line's words.", () => {
  const { spoken } = sealed('She gives him the coin. [Reedspeech: "I owe you my life, ferryman."]');
  for (const quote of ['[Reedspeech: "I owe you my life, ferryman."]', "I owe you my life, ferryman.", "owe you my life", 'She gives him the coin. [Reedspeech: "I owe you my']) {
    assert.doesNotMatch(openQuote(quote, spoken), /owe you/, quote);
  }
  assert.equal(openQuote("She gives him the coin.", spoken), "She gives him the coin.");
});

await test("Long text full of brackets is read at once.", () => {
  const started = performance.now();
  for (const text of ["[".repeat(20_000), "[Reedspeech: ".repeat(2_000), `[Reedspeech: "a${"\n ".repeat(6_000)}b`, `[Reedspeech: "a${" ".repeat(20_000)}b`, "*(Reedspeech)*   ".repeat(3_000)]) {
    sealed(text);
    withoutSpokenLabels(text);
    withoutSentences(text, ["nothing of it"]);
  }
  assert.ok(performance.now() - started < 5_000, `${Math.round(performance.now() - started)} ms`);
});

// ---- at a table ----

const world = await openWorld({ campaign: { maxPlayers: 8 }, gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const { getDatabase } = await import("../src/lib/db/core.ts");
const { allocateSeq, getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { getCampaignMessage, insertCampaignMessage, setMessageVariants, spokenWordsOf, toldMessages, updateMessageContent } = await import("../src/lib/db/messages.ts");
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const { patchSheet } = await import("../src/lib/db/sheets.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const { forEachEventSince, publishPersisted, subscribe } = await import("../src/lib/events.ts");
const { recentGmNarrations } = await import("../src/lib/dm/turn-context.ts");
const { runRenarrate, selectRenarrateVariant } = await import("../src/lib/dm/renarrate.ts");
const { runContinueScene } = await import("../src/lib/dm/continue-scene.ts");
const { maskText, readTranslation } = await import("../src/lib/story-translation-logic.ts");
const { planSpeech, speechText } = await import("../src/lib/tts-segments.ts");
const { historyForAgent } = await import("../src/lib/agents/agent-results.ts");
const pageRoute = await world.route("campaigns/[campaignId]/messages");
const snapshotRoute = await world.route("campaigns/[campaignId]");
const narrateRoute = await world.route("campaigns/[campaignId]/dm/narrate");

const languages = (...known) => ({ saves: [], skills: [], expertise: [], languages: ["Common", ...known], tools: [], armor: [], weapons: [] });
const tamsin = world.addHero({ name: "Tamsin", proficiencies: languages("Reedspeech") });
const oke = world.addHero({ name: "Oke", proficiencies: languages() });
createHomebrew(world.owner.id, { kind: "language", name: "Reedspeech", data: { desc: "", speakers: "River traders", sound: "soft", dictionary: "sela = river\noru = friend\nveth = wait", guide: "" } });
createHomebrew(world.owner.id, { kind: "language", name: "Attic", data: { desc: "", speakers: "", sound: "" } });

const SECRET = "The river takes the ferry at dusk, friend.";
const WORDS = new RegExp("takes the ferry|at dusk");
const TOLD = `Issa leans on the rail. [Reedspeech: "${SECRET}"] Then she looks away.`;

const narrate = (content, speech = []) => insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "dm", content, speech });
const snapshot = async (user) => {
  world.signIn(user);
  return (await callRoute(snapshotRoute, "GET", undefined, { campaignId: world.campaignId })).json;
};
const page = async (user) => {
  world.signIn(user);
  return (await callRoute(pageRoute, "GET", undefined, { campaignId: world.campaignId })).json;
};
const user = (hero) => ({ id: hero.userId });
const chunks = (heard, type) => heard.filter((chunk) => chunk.includes(`event: ${type}\n`)).map((chunk) => JSON.parse(chunk.split("data: ")[1]));
async function listening(run) {
  const seats = { tamsin: [], oke: [], owner: [] };
  const stops = [
    subscribe(world.campaignId, (chunk) => seats.tamsin.push(chunk), tamsin.userId),
    subscribe(world.campaignId, (chunk) => seats.oke.push(chunk), oke.userId),
    subscribe(world.campaignId, (chunk) => seats.owner.push(chunk), world.owner.id),
  ];
  try {
    await run();
  } finally {
    stops.forEach((stop) => stop());
  }
  return seats;
}
// Every cell of the database but the two that hold what the GM wrote for the
// GM alone: the words' own column and the turn's stored conversation.
function cellsWith(pattern) {
  const db = getDatabase();
  const out = [];
  for (const { name } of db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all()) {
    let rows = [];
    try {
      rows = db.prepare(`SELECT * FROM "${name}"`).all();
    } catch {
      continue;
    }
    for (const row of rows) {
      for (const [column, value] of Object.entries(row)) {
        if (typeof value === "string" && pattern.test(value)) out.push(`${name}.${column}`);
      }
    }
  }
  return [...new Set(out)].sort();
}

await test("What is stored and logged holds how a line sounds, and only its own column holds the words.", () => {
  const message = narrate(TOLD, [{ line: SECRET, speaker: { kind: "npc", id: "", name: "Issa" } }]);
  assert.match(message.content, /^Issa leans on the rail\. \*\(Reedspeech\)\* "\S+ sela .+, oru\." Then she looks away\.$/, message.content);
  assert.deepEqual(message.spokenIn, ["Reedspeech"]);
  assert.equal(message.speech.length, 1);
  assert.ok(message.content.includes(`"${message.speech[0].line}"`), "Issa's line lost her");
  publishPersisted(world.campaignId, "message_added", { message });
  assert.deepEqual(cellsWith(WORDS), ["campaign_messages.spoken_json"]);
  assert.deepEqual(spokenWordsOf([message]).get(message.id).map((entry) => entry.by), [[tamsin.id]]);
});

await test("Live, on a replay, on a reload and in the history, the words go to the player whose hero followed them.", async () => {
  let message;
  const heard = await listening(() => {
    message = narrate(TOLD);
    publishPersisted(world.campaignId, "message_added", { message });
  });
  const live = (seat) => chunks(heard[seat], "message_added")[0].message;
  assert.match(hear(live("tamsin").content, live("tamsin").heard), /\*\(Reedspeech\)\* "The river takes the ferry at dusk, friend\."/);
  assert.equal(live("oke").heard, undefined);
  assert.equal(live("oke").content, live("tamsin").content);
  assert.doesNotMatch(heard.oke.join(""), WORDS);

  const replay = (userId) => {
    const out = [];
    forEachEventSince(world.campaignId, 0, (event) => out.push(event), 500, userId);
    return JSON.stringify(out);
  };
  assert.match(replay(tamsin.userId), WORDS);
  assert.doesNotMatch(replay(oke.userId), WORDS);
  assert.doesNotMatch(replay(undefined), WORDS);

  for (const read of [snapshot, page]) {
    assert.match(JSON.stringify(await read(user(tamsin))), WORDS);
    assert.doesNotMatch(JSON.stringify(await read(user(oke))), WORDS);
  }
  // A player's agent reads what its hero followed, in its place.
  assert.match(historyForAgent(JSON.stringify(await page(user(tamsin)))), /takes the ferry at dusk/);
  assert.doesNotMatch(historyForAgent(JSON.stringify(await page(user(oke)))), WORDS);
});

await test("Who followed is settled when it is said: a language learned later opens nothing, and one forgotten closes nothing.", async () => {
  const message = narrate(TOLD);
  patchSheet(oke.id, { proficiencies: languages("Reedspeech") });
  patchSheet(tamsin.id, { proficiencies: languages() });
  assert.doesNotMatch(JSON.stringify(await page(user(oke))), WORDS);
  assert.match(JSON.stringify((await page(user(tamsin))).messages.find((entry) => entry.id === message.id)), WORDS);
  patchSheet(oke.id, { proficiencies: languages(), conditions: ["Tongues"] });
  const under = narrate(TOLD);
  assert.deepEqual(spokenWordsOf([under]).get(under.id)[0].by, [oke.id], "Tongues follows any speech");
  patchSheet(oke.id, { conditions: [] });
  patchSheet(tamsin.id, { proficiencies: languages("Reedspeech") });
});

await test("An edit and a take keep the words they left alone, and a take with none is told as it is.", () => {
  const message = narrate(TOLD);
  const edited = setMessageVariants(message.id, [message.content, message.content.replace("looks away", "smiles")], 1, message.speech, 1);
  assert.match(toldMessages([edited])[0].content, /\[Reedspeech: "The river takes the ferry at dusk, friend\."\] Then she smiles/);
  const plain = setMessageVariants(message.id, [...edited.variants, "Issa says nothing."], 2, []);
  assert.equal(plain.spokenIn, undefined);
  assert.equal(spokenWordsOf([plain]).size, 0);
  const back = setMessageVariants(message.id, plain.variants, 0, []);
  assert.equal(toldMessages([back])[0].content, TOLD);
  const rewritten = updateMessageContent(message.id, 'Issa turns. [Attic: "Go home."]', []);
  assert.equal(rewritten.content, 'Issa turns. *(Attic)* "..."');
  assert.doesNotMatch(JSON.stringify(getDatabase().prepare(`SELECT * FROM campaign_messages WHERE id = ?`).get(message.id)), WORDS, "words of a take that is gone are kept");
});

await test("A turn: the draft, the passage and the next prompt.", async () => {
  const TURN = 'Issa ties off the line. [Reedspeech: "Nobody crosses before moonrise."] A gull lifts from the post.';
  model.claims([]);
  model.script([reply({ text: TURN })]);
  let message;
  const heard = await listening(async () => {
    message = await model.turn(world, "I greet Issa in Reedspeech.", tamsin.id, tamsin.userId);
    await settleQueue(world.campaignId);
  });
  assert.doesNotMatch(message.content, /crosses before/);
  assert.doesNotMatch(heard.oke.join(""), /crosses before/, "the stream sent the words to a seat that does not follow them");
  assert.doesNotMatch(heard.oke.join(""), /\[Reedspeech/, "the stream sent a bracket");
  const draft = (seat) => chunks(heard[seat], "dm_delta").map((delta) => delta.text).join("");
  assert.match(draft("tamsin"), /\*\(Reedspeech\)\* "Nobody crosses before moonrise\."/);
  assert.equal(draft("oke"), message.content);
  assert.ok(!heard.oke.join("").includes("spoken\":["), "the draft's own list went out");
  assert.ok(recentGmNarrations(world.campaignId).includes(TURN), "a repeat is not known as one");

  model.script([reply({ text: "The rope creaks." })]);
  await model.turn(world, "I wait.", oke.id, oke.userId);
  await settleQueue(world.campaignId);
  assert.ok(JSON.stringify(model.requests.at(-1).messages).includes("Nobody crosses before moonrise"), "the GM does not know what it said");
});

await test("The draft's speakers never carry the words, and the seat that follows them has its card as the line streams.", async () => {
  npcs.upsertNpc({ campaignId: world.campaignId, name: "Marla", gender: "Female" });
  const TURN = 'Marla leans in. [Reedspeech: "Nobody crosses before moonrise."] She lets go of the rope.\n\n[Attic: "Go home."] says Marla. The bell rings twice over the water.';
  model.claims([]);
  model.script([reply({ text: TURN })]);
  let message;
  const heard = await listening(async () => {
    message = await model.turn(world, "I ask Marla about the crossing.", tamsin.id, tamsin.userId);
    await settleQueue(world.campaignId);
  });
  const lines = (seat) => chunks(heard[seat], "dm_delta").flatMap((delta) => delta.lines ?? []).map((entry) => `${entry.speaker.name}: ${entry.line}`);
  assert.doesNotMatch(heard.oke.join(""), /crosses before|Go home/, "a speaker's line carried the words");
  assert.ok(!/"(?:spoken|said)":\[/.test(heard.oke.join("") + heard.tamsin.join("")), "the draft's own lists went out");
  assert.ok(lines("tamsin").includes("Marla: Nobody crosses before moonrise."), lines("tamsin").join(" | "));
  const sounded = lines("oke").find((entry) => entry.startsWith("Marla: "));
  assert.ok(sounded && message.content.includes(`"${sounded.slice("Marla: ".length)}"`), lines("oke").join(" | "));
  // Any number of lines read "...": one speaker's face would go on them all.
  assert.ok(!lines("oke").some((entry) => entry.endsWith(": ...")), lines("oke").join(" | "));
  assert.ok(message.speech.some((entry) => `Marla: ${entry.line}` === sounded), "the passage lands with another speaker");
});

await test("A reroll and a scene continued: sealed takes, the words kept, and the model replayed its own.", async () => {
  const TURN = 'A bell sounds upriver. [Reedspeech: "That is my brother, late again."] Issa does not turn round.';
  model.script([reply({ text: TURN })]);
  const first = await model.turn(world, "I ask Issa again.", tamsin.id, tamsin.userId);
  await settleQueue(world.campaignId);
  model.script([reply({ text: 'Issa hums. [Reedspeech: "Go quietly past him."]' })]);
  const reroll = await runRenarrate({ campaignId: world.campaignId, messageId: first.id, guidance: "" });
  assert.ok(reroll.message, JSON.stringify(reroll));
  assert.ok(JSON.stringify(model.requests.at(-1).messages).includes("late again"));
  assert.doesNotMatch(JSON.stringify(reroll.message), /quietly past|late again/);
  assert.match(toldMessages([reroll.message])[0].content, /Go quietly past/);
  model.script([reply({ text: "The lamps go out along the quay." })]);
  const grown = await runContinueScene({ campaignId: world.campaignId, messageId: first.id });
  assert.ok(grown.message, JSON.stringify(grown));
  assert.match(toldMessages([grown.message])[0].content, /Go quietly past.*lamps go out/s);
  assert.doesNotMatch(JSON.stringify(grown.message), /quietly past/);
  const picked = selectRenarrateVariant({ campaignId: world.campaignId, messageId: first.id, index: 0 });
  assert.equal(toldMessages([picked.message])[0].content, TURN);
});

await test("A person who runs the table writes it the same way.", async () => {
  const { setHumanDm, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
  updateGameSettings(world.campaignId, { dmMode: "human" });
  setHumanDm(world.campaignId, world.owner.id);
  try {
    world.signIn(world.owner);
    const out = await callRoute(narrateRoute, "POST", { content: TOLD }, { campaignId: world.campaignId });
    assert.equal(out.status, 201, JSON.stringify(out.json));
    const message = getCampaignMessage(out.json.messageId);
    assert.doesNotMatch(message.content, WORDS);
    const own = (await snapshot(world.owner)).messages.find((entry) => entry.id === message.id);
    assert.match(hear(own.content, own.heard), WORDS, "the GM does not read their own words");
    assert.doesNotMatch(JSON.stringify((await snapshot(user(oke))).messages.find((entry) => entry.id === message.id)), WORDS);
  } finally {
    setHumanDm(world.campaignId, null);
    updateGameSettings(world.campaignId, { dmMode: "ai" });
  }
});

await test("A translation leaves a line where it was, and a voice says it without the language's name.", () => {
  const message = narrate(TOLD);
  const [{ shown, mark }] = spokenWordsOf([message]).get(message.id);
  const masked = maskText(message.content, [shown]);
  assert.equal(masked.text, "Issa leans on the rail. [[1]] Then she looks away.");
  const french = readTranslation("Issa s'appuie au bastingage. [[1]] Puis elle détourne les yeux.", masked, "fr");
  assert.equal(hear(french, [{ shown, words: `*(Reedspeech)* ${wordsOf(mark)}` }]), `Issa s'appuie au bastingage. *(Reedspeech)* "${SECRET}" Puis elle détourne les yeux.`);
  const plan = planSpeech(speechText(message.content), { narratorVoice: "n", cast: [], lines: [] });
  assert.doesNotMatch(plan.map((part) => part.text).join(" "), /Reedspeech|\*/);
});

await test("A whisper is words only to the hero who follows them.", async () => {
  const { handleSendWhisper } = await import("../src/lib/dm/whispers.ts");
  const { listWhispersForUser } = await import("../src/lib/db/dm-whispers.ts");
  const { listSheets } = await import("../src/lib/db/sheets.ts");
  const sheets = listSheets(world.campaignId);
  const sent = handleSendWhisper(getCampaignById(world.campaignId), "", JSON.stringify({ characterIds: [tamsin.id, oke.id], message: 'Through the door: [Reedspeech: "She must not leave tonight."]' }), sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  assert.equal(sent.ok, true, JSON.stringify(sent));
  const read = (hero) => listWhispersForUser(world.campaignId, hero.userId).at(-1).content;
  assert.equal(read(tamsin), 'Through the door: *(Reedspeech)* "She must not leave tonight."');
  assert.match(read(oke), /^Through the door: \*\(Reedspeech\)\* "/);
  assert.doesNotMatch(read(oke), /must not leave/);
});

await test("A deed the story shows is remembered without the words of a line.", async () => {
  const { withOpenQuotes } = await import("../src/lib/language/spoken-words.ts");
  const told = 'Tamsin cuts the rope. [Reedspeech: "You gave me back my daughter."] Marla weeps.';
  const [deed] = withOpenQuotes(world.campaignId, told, [{ kind: "deed", quote: "You gave me back my daughter." }]);
  assert.match(deed.quote, /^\*\(Reedspeech\)\* "/);
  assert.doesNotMatch(deed.quote, /back my daughter/);
});

await test("A bond's memory, which every seat reads, never quotes a line: a whole turn.", async () => {
  const TURN = 'Tamsin points Marla out to the watch. [Reedspeech: "You sold me and my daughter."] Marla is led off the quay.';
  const { listRelationships } = await import("../src/lib/db/relationships.ts");
  const { updateGameSettings } = await import("../src/lib/db/campaigns.ts");
  const { insertFaction } = await import("../src/lib/db/factions.ts");
  updateGameSettings(world.campaignId, { narrationGuard: true });
  // Deeds are only read at a table with a faction, about people it tracks.
  insertFaction(world.campaignId, { name: "The Harbour Watch" });
  assert.equal((await world.invoke("set_npc", { name: "Marla", location: "The quay" })).ok, true);
  model.claims([{ for: "sold me and my daughter", claims: [{ kind: "deed", actor: tamsin.id, deed: "betrayal", quote: "You sold me and my daughter." }] }]);
  model.script([reply({ text: TURN })]);
  await model.turn(world, "I betray Marla and hand her to the watch.", tamsin.id, tamsin.userId);
  await settleQueue(world.campaignId);
  model.claims([]);
  const bond = listRelationships(world.campaignId).find((entry) => entry.subjectName === "Marla" && entry.characterId === tamsin.id);
  assert.match(bond?.memories.at(-1)?.text ?? "", /^\*\(Reedspeech\)\* "/);
  assert.deepEqual(cellsWith(/sold me and/).filter((cell) => !cell.startsWith("dm_turns.")), ["campaign_messages.spoken_json"]);
});

await test("A language named in another script keeps its label, and a pasted paragraph with a line in it is known again.", async () => {
  const { recentGmMessages, tableSpelling } = await import("../src/lib/dm/turn-context.ts");
  const { withoutForeignScript } = await import("../src/lib/dm/narration-tidy-logic.ts");
  createHomebrew(world.owner.id, { kind: "language", name: "Речной", data: { desc: "", speakers: "", sound: "" } });
  const spelling = tableSpelling(getCampaignById(world.campaignId));
  const told = 'He nods. [Речной: "The lock is open."] He goes.';
  const message = narrate(withoutForeignScript(told, "english", spelling.names, spelling.written));
  assert.equal(message.content, 'He nods. *(Речной)* "..." He goes.');
  assert.ok(recentGmMessages(world.campaignId).includes(told));
});

await test("A rewrite that tells a line in plain prose is not taken.", async () => {
  const { lostBrackets } = await import("../src/lib/language/spoken-words.ts");
  const told = 'Issa nods. [Reedspeech: "The gate is watched. Go home."] She goes.';
  assert.equal(lostBrackets(world.campaignId, told, 'Issa nods. "The gate is watched," she says. She goes.'), true);
  assert.equal(lostBrackets(world.campaignId, told, 'Issa waves. [Reedspeech: "The gate is watched."] She goes.'), false);
  assert.equal(lostBrackets(world.campaignId, told, "Issa nods and goes."), false);
  // Told aloud by somebody already, it is nobody's secret.
  assert.equal(lostBrackets(world.campaignId, `${told} "Go home," Oke repeats.`, 'Issa nods. "Go home," Oke repeats.'), false);
  // Put into another language, the words are others: the lines are counted.
  assert.equal(lostBrackets(world.campaignId, told, 'Issa nickt. "Das Tor wird bewacht." Sie geht.', true), true);
  assert.equal(lostBrackets(world.campaignId, told, 'Issa nickt. [Reedspeech: "Das Tor wird bewacht."] Sie geht.', true), false);
});

await test("A language renamed or taken off the shelf keeps its lines sealed, under the old name and the new.", async () => {
  const { updateHomebrewCarried } = await import("../src/lib/db/homebrew-rename.ts");
  const { getHomebrew, deleteHomebrew } = await import("../src/lib/db/homebrew.ts");
  const { getSheetById } = await import("../src/lib/db/sheets.ts");
  const made = createHomebrew(world.owner.id, { kind: "language", name: "Lockspeech", data: { desc: "", speakers: "", sound: "" } });
  patchSheet(tamsin.id, { proficiencies: languages("Reedspeech", "Lockspeech") });
  const old = narrate('[Lockspeech: "The tide turns at nine."] He bows.');
  updateHomebrewCarried(world.owner.id, made.id, { name: "Sluicespeech" });
  assert.ok(getSheetById(tamsin.id).proficiencies.languages.includes("Sluicespeech"));
  assert.equal(toldMessages([getCampaignMessage(old.id)])[0].content, '[Sluicespeech: "The tide turns at nine."] He bows.');
  for (const name of ["Lockspeech", "Sluicespeech"]) {
    const line = narrate(`[${name}: "The tide turns at ten."] He bows.`);
    assert.equal(line.content, '*(Sluicespeech)* "..." He bows.', name);
    assert.deepEqual(spokenWordsOf([line]).get(line.id)[0].by, [tamsin.id], name);
  }
  deleteHomebrew(world.owner.id, made.id);
  assert.equal(getHomebrew(world.owner.id, made.id), null);
  for (const name of ["Lockspeech", "Sluicespeech"]) {
    assert.doesNotMatch(narrate(`[${name}: "The tide turns at eleven."] He bows.`).content, /tide turns/, name);
  }
  patchSheet(tamsin.id, { proficiencies: languages("Reedspeech") });
});

await test("At the end of it all, nothing the table can read holds the words.", () => {
  assert.deepEqual(cellsWith(/takes the ferry|crosses before|late again|quietly past|sold me and|tide turns/).filter((cell) => !cell.startsWith("dm_turns.")), ["campaign_messages.spoken_json"]);
  assert.ok(getCampaignById(world.campaignId));
});

await finish();

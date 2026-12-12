// A question sways no one, so it is never rolled to (src/lib/dm/player-word.ts
// swayUnasked). The 0.34.1 report: a player asked a companion something and
// the AI rolled Persuasion against a DC for an attempt they never made, with
// the dice already thrown before they could say what they meant. SRD 5.1,
// Ability Checks: the GM calls for a check when a character tries something
// whose outcome is in doubt. For the AI DM, a roll to sway someone
// (social_check, or request_roll for Persuasion, Deception or Intimidation)
// is refused while every line the character's player wrote since the DM last
// spoke only asks, and the refusal rolls and spends nothing. What stays as it
// was: once the player presses the roll resolves, a player who said nothing
// is not this (the scene may force a check), another player's question is
// not this character's, a check that reads the question (Insight) still
// rolls, the person at the console keeps a free hand, and a companion the AI
// plays is the AI's to roll for.
//
// Issue 1189: the same holds for a deed's check. A German table's Say line
// asked how the party could get up to a higher place, and the AI had them
// climb and rolled for the whole party. A check of a deed (Athletics,
// Acrobatics, Stealth, Sleight of Hand, Animal Handling, Performance, a bare
// Strength or Dexterity check), by request_roll or group_check, is refused
// while every line any player wrote since the DM last spoke only asks and a
// character it is for asked one; one player's "We climb", or the lead's
// direction, is the table's choice, and a check that answers the question
// (Perception, Investigation) still rolls. group_check is held to a question
// as request_roll is for a roll to sway, which it was not. And a line in a
// language's own quotation marks („…“, «…») is speech as '"…"' is: the
// narrator read it as an attempt to act.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-question-no-roll");
const world = await openWorld({ campaign: { maxPlayers: 20 }, gameSettings: { ttsEnabled: false } });
const ai = await aiEngine(world);
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const messages = await import("../src/lib/db/messages.ts");

const kara = world.addHero({ name: "Kara", abilities: { cha: 16, wis: 14 } });
const brom = world.addHero({ name: "Brom", abilities: { cha: 12 } });
const added = await world.invoke("add_companion", { name: "Corin", class: "fighter", gender: "Male", personality: "Quiet, watchful.", kind: "party" });
assert.equal(added.ok, true, added.error);
const corin = world.sheets().find((sheet) => sheet.name === "Corin");
await world.invoke("set_npc", { name: "Tamsin", gender: "Female" });

const REFUSAL = (name) =>
  `${name}'s player only asked a question or listened, and that sways no one, so nothing was rolled. Answer in character, as the one spoken to feels about the party, and do not narrate a check. If the player then presses, argues or bargains, that attempt is the roll.`;

const rolls = () => listRecentRolls(world.campaignId, 500).length;
// The engine's answer: a refusal's words, or the result it resolved to.
const refusal = (out) => (out.ok === false ? out.error : `resolved: ${JSON.stringify(out.result).slice(0, 200)}`);
const resolved = (out) => {
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result?.error, undefined, out.result?.error);
  return out.result;
};

// The DM has just spoken; then `lines` from `who`, in order.
function scene(lines = [], who = kara) {
  world.say("dm", "The road forks at a split oak. Corin waits beside you.");
  for (const line of lines) {
    world.say("player", line, who);
  }
  ai.fresh();
}

const persuade = (npc = "Corin", sheet = kara) => ai.invoke("social_check", { characterId: sheet.id, npc, approach: "persuade" });
const skill = (name, sheet = kara) => ai.invoke("request_roll", { characterId: sheet.id, kind: "skill_check", skill: name, difficulty: "moderate" });

// ---- the report ----

for (const line of [
  "Corin, do you know this road?",
  '"Do you know this road?" I ask Corin.',
  'I ask Corin, "Have you been this way before?"',
  "I ask Corin what he thinks of the left fork.",
]) {
  await test(`social_check and a Persuasion, Deception or Intimidation request_roll are refused after only a question, rolling nothing: ${line}`, async () => {
    scene([line]);
    const before = rolls();
    assert.equal(refusal(await persuade()), REFUSAL("Kara"));
    for (const name of ["persuasion", "Deception", "intimidation"]) {
      assert.equal(refusal(await skill(name)), REFUSAL("Kara"), name);
    }
    assert.equal(rolls(), before, "a refusal rolled dice");
  });
}

await test("Every line since the DM spoke must only ask: two questions are still refused, a question then a push resolves.", async () => {
  scene(["Do you know this road?", "Is it safe at night?"]);
  assert.equal(refusal(await persuade()), REFUSAL("Kara"));
  scene(["Do you know this road, Tamsin?", "Come on, you owe me one. Lead the way."]);
  world.dice(14);
  const out = await persuade("Tamsin");
  world.clearDice();
  resolved(out);
});

await test("Once the DM has answered, the player's push is the attempt, and it rolls.", async () => {
  scene(["Corin, do you know this road?"]);
  assert.equal(refusal(await persuade()), REFUSAL("Kara"));
  scene(["I tell Tamsin we need her help, and that the village will remember it."]);
  world.dice(14);
  const out = await persuade("Tamsin");
  world.clearDice();
  resolved(out);
  world.dice(14);
  const rolled = await skill("persuasion");
  world.clearDice();
  assert.equal(typeof resolved(rolled).total, "number");
});

await test("A question in another language is a question too.", async () => {
  scene(["¿Conoces este camino, Corin?"]);
  assert.equal(refusal(await persuade()), REFUSAL("Kara"));
});

await test('Hearing someone out sways no one (issue #896): \'I sit and say, "I\'m all ears."\' refuses social_check and Persuasion, rolling nothing.', async () => {
  scene(['I sit and say, "I\'m all ears."']);
  const before = rolls();
  assert.equal(refusal(await persuade("Tamsin")), REFUSAL("Kara"));
  assert.equal(refusal(await skill("persuasion")), REFUSAL("Kara"));
  assert.equal(rolls(), before, "a refusal rolled dice");
  scene(["I'm all ears. Now drop the price, or we walk."]);
  world.dice(14);
  const out = await persuade("Tamsin");
  world.clearDice();
  resolved(out);
});

// Audit 2026-12-06 (B9): hearing someone out was read in English only, so at
// a German, French or Spanish table the same words let the Persuasion roll
// through.
const { onlyAsks: asksOnly, onlyAsksOrListens } = await import("../src/lib/dm/player-word-logic.ts");
const { updateGameSettings: setGame } = await import("../src/lib/db/campaigns.ts");
const HEARD = {
  german: ["Ich setze mich und sage: „Ich bin ganz Ohr.“", "Ich höre ihr zu.", "Erzähl weiter.", "„Ich höre.“", "Ich höre aufmerksam zu.", "Ich bin ganz Ohr.", "Sprich weiter, Tamsin.", "Ich setze mich und höre ihr zu.", "Ich möchte nur zuhören."],
  french: ["Je m'assieds et je dis : « Je t'écoute. »", "Je l'écoute.", "Continue.", "Je vous écoute.", "« Je t'écoute. »", "Continuez, Tamsin.", "Je m'assieds et je l'écoute."],
  spanish: ["Me siento y digo: «Soy todo oídos.»", "La escucho.", "Sigue.", "Te escucho.", "Lo escucho.", "Continúa, Tamsin.", "Soy todo oídos."],
};
for (const [language, lines] of Object.entries(HEARD)) {
  await test(`Hearing someone out sways no one at a ${language} table either: social_check and Persuasion are refused, rolling nothing.`, async () => {
    setGame(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: language });
    try {
      for (const line of lines) {
        assert.equal(onlyAsksOrListens(line, false), true, line);
        assert.equal(asksOnly(line, false), false, `${line}: the fight reader still waits for a declared turn`);
        scene([line]);
        const before = rolls();
        assert.equal(refusal(await persuade("Tamsin")), REFUSAL("Kara"), line);
        assert.equal(refusal(await skill("persuasion")), REFUSAL("Kara"), line);
        assert.equal(rolls(), before, "a refusal rolled dice");
      }
    } finally {
      setGame(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: "english" });
    }
  });
}

await test("Words that do more than hear someone out still sway, and hearing a sound is no listening to someone, at a German, French or Spanish table.", async () => {
  for (const line of [
    "Ich höre ein Geräusch hinter der Tür.", "Ich höre an der Tür.", "Hör zu!", "Hör mir zu, Tamsin.", "Ich höre ihr zu. Dann drücke ich den Preis.", "Erzähl weiter, oder wir gehen.",
    "J'écoute à la porte.", "Continue tout droit.", "Écoute-moi bien.", "Je l'écoute, puis je marchande.",
    "Escucho en la puerta.", "Sigue al guardia.", "Escúchame.", "La escucho y luego regateo.",
  ]) {
    assert.equal(onlyAsksOrListens(line, false), false, line);
  }
  setGame(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: "german" });
  try {
    scene(["Ich höre ihr zu. Dann drücke ich den Preis, sonst gehen wir."]);
    world.dice(14);
    const out = await persuade("Tamsin");
    world.clearDice();
    resolved(out);
  } finally {
    setGame(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: "english" });
  }
});

// Issue 1320: a greeting and "we are not going in yet" around a question for
// leave read as acts, so Persuasion rolled for an attendant the premise says
// admits whoever asks. Each table language, with the push that still rolls.
const ASKED_POLITELY = {
  english: ['"Good afternoon. May we go in and look at the first painting? We are not going in just yet, we only want to know if we may."', ["Good afternoon. Let us in, we are expected."]],
  german: ["„Guten Tag. Dürfen wir hinein und uns das erste Bild ansehen? Wir gehen aber noch nicht hinein.“", ["Guten Tag. Lassen Sie uns sofort hinein."]],
  french: ["« Bonjour, madame. Pouvons-nous entrer voir le premier tableau ? Nous n'entrons pas encore. »", ["Bonjour, madame. Laissez-nous entrer, on nous attend."]],
  spanish: ["«¡Buenas tardes! ¿Podemos entrar a ver el primer cuadro? Todavía no entramos, solo queremos saber si podemos.»", ["Buenas tardes. Déjenos entrar, nos esperan."]],
};
for (const [language, [asked, [pressed]]] of Object.entries(ASKED_POLITELY)) {
  await test(`A greeting and a "not yet" around a question for leave sway no one at a ${language} table (issue 1320), and a push beside the greeting still rolls.`, async () => {
    setGame(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: language });
    try {
      scene([asked]);
      const before = rolls();
      assert.equal(refusal(await persuade("Tamsin")), REFUSAL("Kara"), asked);
      assert.equal(refusal(await skill("persuasion")), REFUSAL("Kara"), asked);
      assert.equal(rolls(), before, "a refusal rolled dice");
      scene([pressed]);
      world.dice(14);
      const out = await persuade("Tamsin");
      world.clearDice();
      resolved(out);
    } finally {
      setGame(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: "english" });
    }
  });
}

// Issue 1320 asked for leave granted "without moving the party": a player
// who asks and says they are not going yet stays where they stand, so the
// AI's move_party is refused. A plain question for leave, a deed, and the
// person at the console still move.
await test('Asking leave and saying "not yet" keeps the party where it stands: the AI\'s move_party is refused (issue 1320), and a plain ask, a deed or the console still move.', async () => {
  const HELD = /^Kara's player said they are not going yet, so the party did not move\. Answer where the party stands/;
  const move = (name, by = ai) => by.invoke("move_party", { name, visionClear: true, layoutDescription: "A long hall hung with paintings." });
  scene(['"Good afternoon. May we go in and look at the first painting? We are not going in just yet, we only want to know if we may."']);
  assert.match(refusal(await move("Gallery Hall")), HELD);
  scene(["We are not going in yet."]);
  assert.match(refusal(await move("Gallery Hall")), HELD);
  setGame(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: "german" });
  try {
    scene(["„Dürfen wir hinein und uns das erste Bild ansehen? Wir gehen aber noch nicht hinein.“"]);
    assert.match(refusal(await move("Gallery Hall")), HELD);
  } finally {
    setGame(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: "english" });
  }
  scene(["Can we head inside?"]);
  resolved(await move("Gallery Hall"));
  scene(["We go in, to the first painting."]);
  resolved(await move("First Painting Alcove"));
  scene(["We are not going in yet."]);
  resolved(await move("Gallery Steps", world));
});

// ---- what stays as it was ----

await test("A player who said nothing is not this: the scene may force a check.", async () => {
  scene([]);
  world.dice(12);
  const out = await persuade("Tamsin");
  world.clearDice();
  resolved(out);
});

await test("Another player's question is not this character's: Brom asked, Kara's Persuasion rolls.", async () => {
  scene(["Corin, do you know this road?"], brom);
  assert.equal(refusal(await persuade("Corin", brom)), REFUSAL("Brom"));
  world.dice(12);
  const out = await persuade("Tamsin", kara);
  world.clearDice();
  resolved(out);
});

await test("A check that reads the question still rolls: Insight after only a question.", async () => {
  scene(["Is Tamsin lying to us?"]);
  world.dice(12);
  const out = await skill("insight");
  world.clearDice();
  assert.equal(typeof resolved(out).total, "number");
});

await test("The person at the console keeps a free hand.", async () => {
  scene(["Corin, do you know this road?"]);
  world.dice(12);
  const out = await world.invoke("social_check", { characterId: kara.id, npc: "Tamsin", approach: "persuade" });
  world.clearDice();
  resolved(out);
});

await test("A companion the AI plays is the AI's to roll for.", async () => {
  scene(["Corin, do you know this road?"], corin);
  world.dice(12);
  const out = await skill("persuasion", corin);
  world.clearDice();
  assert.equal(typeof resolved(out).total, "number");
});

// ---- a deed's check (issue 1189) ----

const DEED = (names) =>
  `${names}'s ${names.includes(" and ") ? "players" : "player"} only asked a question or listened, and a check answers something a character tries, which a question is not, so nothing was rolled. Answer the question from what the characters see and know (what is there, the ways it could be done, how hard each looks), then stop and let the players choose what to try. Do not narrate an attempt, a move or a check for them. If a player then tries it, that attempt is the roll.`;
const group = (fields) => ai.invoke("group_check", { difficulty: "moderate", ...fields });
const { updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { buildDmMessages } = await import("../src/lib/dm/prompt.ts");
const { sentMeanwhile } = await import("../src/lib/dm/player-word.ts");
const { spokenLine } = await import("../src/lib/dm/speech.ts");

for (const line of ['"How do we get up there?"', "How could we get up to the ledge?", "„How do we get up there?“", "«How do we get up there?»"]) {
  await test(`A question chooses no deed: Athletics, Acrobatics, Stealth, a Strength check and the party's group Athletics are refused, rolling nothing: ${line}`, async () => {
    scene([line]);
    const before = rolls();
    for (const name of ["athletics", "Acrobatics", "stealth", "sleight_of_hand"]) {
      assert.equal(refusal(await skill(name)), DEED("Kara"), name);
    }
    assert.equal(refusal(await ai.invoke("request_roll", { characterId: kara.id, kind: "ability_check", ability: "str", difficulty: "moderate" })), DEED("Kara"));
    assert.equal(refusal(await group({ skill: "athletics" })), DEED("Kara"));
    assert.equal(refusal(await group({ skill: "athletics", characterIds: [kara.id, corin.id] })), DEED("Kara"));
    assert.equal(rolls(), before, "a refusal rolled dice");
  });
}

await test("The report's table: a German Say line asks, and the whole party's climb is refused.", async () => {
  updateGameSettings(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: "german" });
  try {
    for (const line of [spokenLine("Wie kommen wir da hoch?"), spokenLine("„Wie kommen wir da hoch?“")]) {
      scene([line]);
      const before = rolls();
      assert.equal(refusal(await group({ skill: "athletics" })), DEED("Kara"), line);
      assert.equal(refusal(await skill("athletics")), DEED("Kara"), line);
      assert.equal(rolls(), before, "a refusal rolled dice");
    }
  } finally {
    updateGameSettings(world.campaignId, { ...world.campaign().gameSettings, tableLanguage: "english" });
  }
});

await test("Two players who both only asked are named together.", async () => {
  scene(["How do we get up there?"]);
  world.say("player", "Is there a path around?", brom);
  assert.equal(refusal(await group({ skill: "athletics" })), DEED("Kara and Brom"));
});

await test("One player's choice is the table's: Kara asks, Brom says they climb, and Kara's Athletics and the group's roll.", async () => {
  scene(["How do we get up there?"]);
  world.say("player", "We climb. I go first and find the handholds.", brom);
  world.dice(14);
  const out = await group({ skill: "athletics" });
  world.clearDice();
  resolved(out);
  scene(["How do we get up there?"]);
  world.say("player", "Let's climb it.", brom);
  world.dice(14);
  const single = await skill("athletics");
  world.clearDice();
  assert.equal(typeof resolved(single).total, "number");
});

await test("The lead's direction is the table's choice too.", async () => {
  scene(["How do we get up there?"]);
  world.say("system", "[Party lead direction] The party climbs the cliff.");
  world.dice(14);
  const out = await group({ skill: "athletics" });
  world.clearDice();
  resolved(out);
});

await test("Once the DM has answered, the player's climb is the attempt, and it rolls.", async () => {
  scene(["How do we get up there?"]);
  assert.equal(refusal(await skill("athletics")), DEED("Kara"));
  scene(["I climb the cracked face, hand over hand."]);
  world.dice(14);
  const out = await skill("athletics");
  world.clearDice();
  assert.equal(typeof resolved(out).total, "number");
});

await test("A check that answers the question still rolls: Perception, Investigation and a group Perception after only a question.", async () => {
  scene(["How do we get up there?"]);
  for (const name of ["perception", "investigation"]) {
    world.dice(12);
    const out = await skill(name);
    world.clearDice();
    assert.equal(typeof resolved(out).total, "number", name);
  }
  world.dice(12);
  const out = await group({ skill: "perception" });
  world.clearDice();
  resolved(out);
});

await test("A player who said nothing is not this: Brom's Athletics rolls when only Kara asked, and the group rolls when no one spoke.", async () => {
  scene(["How do we get up there?"]);
  world.dice(12);
  const out = await skill("athletics", brom);
  world.clearDice();
  assert.equal(typeof resolved(out).total, "number");
  scene([]);
  world.dice(12);
  const quiet = await group({ skill: "athletics" });
  world.clearDice();
  resolved(quiet);
});

await test("A companion the AI plays climbs at the AI's word, and the console keeps a free hand.", async () => {
  scene(["How do we get up there?"]);
  world.dice(12);
  const climbs = await group({ skill: "athletics", characterIds: [corin.id] });
  world.clearDice();
  resolved(climbs);
  world.dice(12);
  const ruled = await world.invoke("group_check", { skill: "athletics", difficulty: "moderate" });
  world.clearDice();
  resolved(ruled);
});

await test("A group's roll to sway is held to a question as request_roll's is.", async () => {
  scene(["Corin, do you know this road?"]);
  assert.equal(refusal(await group({ skill: "persuasion", characterIds: [kara.id, brom.id] })), REFUSAL("Kara"));
});

// ---- a question that asks for the check is a request (issue 1219) ----
// A player asked for Stealth before going on; the question was held to be
// only a question, the roll was refused, and the AI told the sneaking with
// no dice. A question that names the check's own skill or asks to roll asks
// for the roll, in any of the server's languages.

const rollsFor = async (call, label) => {
  world.dice(13);
  const out = await call();
  world.clearDice();
  resolved(out);
  return label;
};

for (const [line, name] of [
  ["Can I make a Stealth check before we go on?", "stealth"],
  ["Could I roll to climb it?", "athletics"],
  ["Can I use Acrobatics to cross the beam?", "acrobatics"],
  ["Can I roll Persuasion on Tamsin?", "persuasion"],
  ["Kann ich auf Heimlichkeit würfeln?", "stealth"],
  ["Darf ich eine Athletikprobe machen?", "athletics"],
  ["Je peux faire un jet de Discrétion ?", "stealth"],
  ["¿Puedo hacer una tirada de Sigilo?", "stealth"],
  ["¿Puedo usar Persuasión con Tamsin?", "persuasion"],
]) {
  await test(`A question that asks for the check rolls it: ${line}`, async () => {
    scene([line]);
    await rollsFor(() => skill(name), name);
  });
}

await test("A question that asks for the check by name rolls it through group_check and social_check too.", async () => {
  scene(["Can we all make a Stealth check to slip past?"]);
  await rollsFor(() => group({ skill: "stealth" }));
  scene(["Can I make a Persuasion check on Tamsin?"]);
  await rollsFor(() => persuade("Tamsin"));
});

await test("A question that names another check asks for that one only: a Perception question still refuses Athletics, and \"How do we get up there?\" still refuses the climb.", async () => {
  scene(["Can I make a Perception check?"]);
  assert.equal(refusal(await skill("athletics")), DEED("Kara"));
  scene(["Is there any medicine in the cart?"]);
  assert.equal(refusal(await skill("athletics")), DEED("Kara"));
  scene(["How do we get up there?"]);
  assert.equal(refusal(await skill("athletics")), DEED("Kara"));
});

// Audit 2026-12-06 (B1): a question about the rules asks the GM what it
// takes, and an everyday word that holds a dice word asks for nothing. Each
// read as a request for the roll, and the climb nobody chose was rolled.
for (const line of [
  "Do I have to roll for that?",
  "What would I roll for climbing that?",
  "Would that be an Athletics check?",
  "How hard is the Athletics check?",
  "Muss ich dafür würfeln, wenn ich da hochklettern will?",
  "Was müsste ich würfeln um da hochzukommen?",
  "Wie schwer wäre eine Athletikprobe?",
  "¿Tengo que tirar los dados?",
  "Ist das ein Vorwurf?",
  "Macht ihr hier eine Kostprobe?",
  "C'est quoi ce test de courage ?",
  "Tu as un jet d'eau ici ?",
]) {
  await test(`A question about the rules, or an everyday word, asks for no check, and the climb is still refused: ${line}`, async () => {
    scene([line]);
    const before = rolls();
    assert.equal(refusal(await skill("athletics")), DEED("Kara"));
    assert.equal(rolls(), before, "a refusal rolled dice");
  });
}

// Audit 2026-12-06 (B4): a deed said with a tag ("..., ok?", "..., oder?")
// ends in a question mark and was held to be only a question, so the climb
// the player declared was refused. The tag asks the table to nod; the deed
// before it is the player's own.
const { onlyAsks } = await import("../src/lib/dm/player-word-logic.ts");
const TAGGED = [
  ["I climb the wall, ok?", "athletics"],
  ["I'll sneak past them, alright?", "stealth"],
  ["Let's climb it, shall we?", "athletics"],
  ["Then I climb up, right?", "athletics"],
  ["Ich klettere hoch, geht das?", "athletics"],
  ["Wir klettern einfach hoch, oder?", "athletics"],
  ["Dann schleiche ich mich vorbei, okay?", "stealth"],
  ["Ich versuche das Schloss zu knacken, ja?", "sleight_of_hand"],
  ["Je grimpe au mur, d'accord ?", "athletics"],
  ["Je me faufile derrière eux, ça marche ?", "stealth"],
  ["On grimpe, d'accord ?", "athletics"],
  ["Trepo el muro, ¿vale?", "athletics"],
  ["Me escabullo detrás de ellos, ¿no?", "stealth"],
  ["Trepamos, ¿vale?", "athletics"],
];
for (const [line, name] of TAGGED) {
  await test(`A deed said with a tag question is the player's deed, and its check rolls: ${line}`, async () => {
    assert.equal(onlyAsks(line, true), false, "read as only a question at an English table");
    assert.equal(onlyAsks(line, false), false, "read as only a question at another table");
    scene([line]);
    await rollsFor(() => skill(name), name);
  });
}

for (const line of [
  "Can I climb up?",
  "Can I climb up, ok?",
  "I can climb that, right?",
  "Shall we climb?",
  "If it's safe, I go in?",
  "The door is locked, right?",
  "You know this road, right?",
  "Two guards, right?",
  "On the left is the stair, right?",
  "Kann ich da hochklettern, oder?",
  "Klettern wir hoch, oder?",
  "Das ist der Hauptmann, oder?",
  "Dann kann ich da hoch, oder?",
  "C'est le capitaine, non ?",
  "Je peux grimper, non ?",
  "Es el capitán, ¿no?",
  "Eso es todo, ¿verdad?",
]) {
  await test(`A question that ends in a tag, with no deed of the player's own before it, is still a question: ${line}`, async () => {
    assert.equal(onlyAsks(line, true), true, "an English table");
    assert.equal(onlyAsks(line, false), true, "another table");
    scene([line]);
    assert.equal(refusal(await skill("athletics")), DEED("Kara"));
  });
}

// ---- a line in a language's own quotation marks is speech ----

await test("The narrator reads a line in „…“ or «…» as speech, never as an attempt.", async () => {
  scene(["„Wie kommen wir da hoch?“", "«On monte comment ?»", '"How do we get up?"', "I look for a way up."]);
  const state = { campaign: world.campaign(), members: [], sheets: world.sheets(), recentRolls: [], storySummary: "", contextLimitTokens: 32_000 };
  const text = buildDmMessages(state, messages.listRecentMessages(world.campaignId, 10))
    .map((message) => message.content)
    .join("\n");
  for (const line of ["„Wie kommen wir da hoch?“", "«On monte comment ?»", '"How do we get up?"']) {
    assert.ok(text.includes(`[Kara] ${line}`), `${line} reads as speech`);
    assert.ok(!text.includes(`[Kara | attempt] ${line}`), `${line} read as an attempt`);
  }
  assert.ok(text.includes("[Kara | attempt] I look for a way up."), "a deed still reads as an attempt");
});

await test("A line in „…“ said while a turn narrates is speech, and keeps no turn open (sentMeanwhile).", async () => {
  const { claimNarrationSeq, narrationShown } = await import("../src/lib/dm/narration-slot.ts");
  const { getDmTurn, saveDmTurn } = await import("../src/lib/db/dm-turns.ts");
  scene([]);
  const turnId = ai.turn().id;
  saveDmTurn({ ...getDmTurn(turnId), status: "running" });
  narrationShown(world.campaignId, turnId);
  claimNarrationSeq(world.campaignId);
  world.say("player", "„Halt!“", kara);
  assert.equal(sentMeanwhile(world.campaignId, kara.id, turnId), false);
  world.say("player", "Ich springe zur Seite.", kara);
  assert.equal(sentMeanwhile(world.campaignId, kara.id, turnId), true);
});

finish();

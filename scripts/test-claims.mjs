// The claims reader (src/lib/dm/claims-logic.ts, src/lib/dm/claims.ts): which
// claims a moment of a turn is asked for, and how a reply is held to the
// narration and the engine's refs before any claim acts. An invented claim
// never acts; a reader that fails or answers nonsense fails open, loudly
// (logged, without the text), and a moment with nothing to ask makes no call.
import assert from "node:assert/strict";
import http from "node:http";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";
import { fakeModel } from "./lib/enforce-narrator.mjs";
import { READER_PROMPT_START } from "./lib/claims-reader.mjs";

const { test, finish } = suite("test-claims");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });

const { enoughLeft } = await import("../src/lib/dm/quote-logic.ts");
const { checkClaims, claimKindsFor, cutKeepingEnough, englishEndsTurn, englishKeepsTurn, englishOwnTurn, namedSpeakers, onlySeen, parseReaderReply, quoteAsks, readerSystem, renderReaderInput, samePlace, withoutAsides, withoutSentences } = await import(
  "../src/lib/dm/claims-logic.ts"
);
const { askedThisTurn, leveledSpellNames, readClaims, ruledFor } = await import("../src/lib/dm/claims.ts");
const { createCompanionUser } = await import("../src/lib/db/users.ts");
const { createSheet, listSheets, markSheetAsCompanion, setCompanionCommander } = await import("../src/lib/db/sheets.ts");
const { withoutCombatBookkeeping } = await import("../src/lib/dm/narration-tidy-logic.ts");
const { guardOutcomes, normalizeSpellName } = await import("../src/lib/dm/engine-boundary.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");

const mira = world.addHero({ name: "Mira", class: "wizard", level: 5, abilities: { int: 16 }, proficiencies: TRAINED });

const GATE = {
  guard: true,
  attacks: false,
  creatures: false,
  numbers: false,
  party: false,
  rollAsk: false,
  fightStart: false,
  unrolled: false,
  speech: false,
};

// ---- the gate ----

await test("Only the kinds engine state can rule on are asked, and nothing is asked when nothing can be.", () => {
  assert.deepEqual(claimKindsFor(GATE), []);
  assert.deepEqual(claimKindsFor({ ...GATE, attacks: true }), ["hit", "miss"]);
  assert.deepEqual(claimKindsFor({ ...GATE, creatures: true, numbers: true }), ["dies", "downed", "amount"]);
  assert.deepEqual(claimKindsFor({ ...GATE, party: true, rollAsk: true, fightStart: true }), ["cast", "fight_start", "roll_ask"]);
  // With the guard off, only what the turn loop acts on itself is asked.
  assert.deepEqual(
    claimKindsFor({ ...GATE, guard: false, attacks: true, creatures: true, numbers: true, party: true }),
    [],
  );
  assert.deepEqual(claimKindsFor({ ...GATE, guard: false, unrolled: true, fightStart: true }), ["amount", "fight_start"]);
  // Who speaks a quoted line is asked whether or not the guard is on.
  assert.deepEqual(claimKindsFor({ ...GATE, guard: false, speech: true }), ["speaker"]);
  // So is a turn handed on: it moves the fight, it rules on nothing.
  assert.deepEqual(claimKindsFor({ ...GATE, guard: false, turnOver: true }), ["turn_over"]);
  // And a fight the prose ends while it runs (issue 1316), guard or no guard.
  assert.deepEqual(claimKindsFor({ ...GATE, guard: false, fightEnd: true }), ["fight_end"]);
  assert.deepEqual(claimKindsFor({ ...GATE, guard: false, fightEnd: true, foesFlee: true }), ["fight_end", "flees"]);
  assert.deepEqual(claimKindsFor({ ...GATE, fightStart: true, fightEnd: true, rollAsk: true, party: true }), ["cast", "fight_start", "fight_end", "roll_ask"]);
});

await test("A fight the prose ends is a claim of its own, and a question or an offer to stop is none (issue 1316).", () => {
  const text = 'Nell twists the key. "The exercise is stopped," she says. "Shall I start it again?"';
  const base = { text, attackRefs: new Set(), creatureRefs: new Set(), party: new Map(), leveledSpells: new Set(), normalizeSpell: (name) => name, skills: new Set(), spent: new Map(), speakers: new Map() };
  const ended = [{ kind: "fight_end", quote: "The exercise is stopped" }];
  assert.deepEqual(checkClaims(ended, { ...base, kinds: ["fight_end"] }), ended);
  assert.deepEqual(checkClaims(ended, { ...base, kinds: ["fight_start"] }), []);
  assert.deepEqual(checkClaims([{ kind: "fight_end", quote: "Shall I start it again?" }], { ...base, kinds: ["fight_end"] }), []);
  const system = readerSystem([], false);
  assert.match(system, /"kind":"fight_end".*it is called off or stopped \(a drill, a spar or a test ended, a foe switched off or called back\), both sides stand down/);
  assert.match(system, /"kind":"fight_end".*Never for: a question, an offer or a talk about stopping/);
  assert.match(system, /"kind":"fight_end".*the last foe killed or knocked out \(the server ends that fight itself\)/);
});

await test("A foe leaving the fight is a claim on a creature of the fight only, and never one that backs off, falls or is asked about.", () => {
  const text = "The goblin bolts into the trees. Will the wolf run too?";
  const base = { text, attackRefs: new Set(), creatureRefs: new Set(["goblin", "wolf"]), partyKeys: new Map([["mira", "mira"]]), party: new Map(), leveledSpells: new Set(), normalizeSpell: (name) => name, skills: new Set(), spent: new Map(), speakers: new Map(), kinds: ["flees"] };
  const bolts = { kind: "flees", target: "goblin", quote: "The goblin bolts into the trees." };
  assert.deepEqual(checkClaims([bolts], base), [bolts]);
  assert.deepEqual(checkClaims([{ ...bolts, target: "ogre" }], base), []);
  assert.deepEqual(checkClaims([{ ...bolts, target: "mira" }], { ...base, creatureRefs: new Set(["goblin", "mira"]) }), []);
  assert.deepEqual(checkClaims([{ kind: "flees", target: "wolf", quote: "Will the wolf run too?" }], base), []);
  assert.deepEqual(checkClaims([bolts], { ...base, kinds: ["fight_end"] }), []);
  const system = readerSystem([], false);
  assert.match(system, /"kind":"flees","target":REF.*leaves the fight now, alive/);
  assert.match(system, /"kind":"flees".*Never for: one that only backs off, falls back a few steps or takes cover and is still in the fight; one that falls, dies or is knocked out/);
});

await test("A turn handed on is a claim of its own, kept only when it was asked and quotes the narration.", () => {
  const text = "Avery steps back from the goblin. It is now Kara's turn.";
  const base = { text, attackRefs: new Set(), creatureRefs: new Set(), party: new Map(), leveledSpells: new Set(), normalizeSpell: (name) => name, skills: new Set(), spent: new Map(), speakers: new Map() };
  const raw = [{ kind: "turn_over", quote: "It is now Kara's turn." }];
  assert.deepEqual(checkClaims(raw, { ...base, kinds: ["turn_over"] }), raw);
  assert.deepEqual(checkClaims(raw, { ...base, kinds: ["aside"] }), []);
  assert.deepEqual(checkClaims([{ kind: "turn_over", quote: "Bram goes next." }], { ...base, kinds: ["turn_over"] }), []);
  assert.match(readerSystem([], false), /"kind":"turn_over"/);
  assert.match(readerSystem([], false), /headed "Player's words" is asked only for turn_over/);
});

await test("A blow a shield, armor or a parry stops is read as a miss, not a hit: a missed roll told as the axe ringing off the hero's shield is no contradiction to rewrite or cut.", () => {
  const system = readerSystem([], false);
  assert.match(system, /"kind":"hit".*Never for a blow that a shield, armor, a parry or a dodge stops before it wounds.*that is a miss/);
  assert.match(system, /"kind":"miss".*including a blow their shield, armor or parry stops before it wounds/);
  assert.match(system, /"the bandit's sword rings off Mira's shield" are misses on Mira/);
});

await test("A fight starting is an ambush or a blow begun on the party as well as a call for initiative, and never a threat or a fight between others.", () => {
  const system = readerSystem([], false);
  assert.match(system, /"kind":"fight_start".*a call to roll initiative/);
  assert.match(system, /"kind":"fight_start".*hostile creatures attacking a party character now: an ambush springing on them/);
  assert.match(system, /"kind":"fight_start".*Never for words, threats, demands, warnings or gestures, or weapons drawn or aimed with no attack made yet; a fight between others/);
});

await test("The plain English ways a player ends their turn are read beside the reader, and nothing else is.", () => {
  for (const said of ["I close in on the nearest goblin and attack it, then I end my turn.", "That's my turn.", "Kara ends her turn.", "I'm ending my turn here", "My turn is over."]) {
    assert.equal(englishEndsTurn(said), true, said);
  }
  // A phone keyboard's curly apostrophe, and the short ways a player closes a
  // turn, said as a sentence of their own (issue 761: "No more attacks, I'm
  // done." was asked again instead of ending).
  for (const said of ["That’s my turn.", "No more attacks, I'm done.", "I won't attack again. That’s all for me.", "I’m done for this turn!", "I am finished.", "That's all", "Nothing else, end turn."]) {
    assert.equal(englishEndsTurn(said), true, said);
  }
  for (const said of ["I'm done for!", "I'm done with this goblin, I attack it.", "That's all I've got left?", "Am I done?", "I'm done?", "When I'm done, I'll move.", "I'm not done."]) {
    assert.equal(englishEndsTurn(said), false, said);
  }
  for (const said of ["I attack the goblin.", "Whose turn is it?", "I wait for my turn.", "It's my turn now, right?"]) {
    assert.equal(englishEndsTurn(said), false, said);
  }
  // The words that keep a turn open, and a question, end nothing.
  for (const said of [
    "I cast Web over the goblins. Don't end my turn yet, I want to move after.",
    "Don’t end her turn yet.",
    "I throw a dagger at the nearest goblin. I'm not ending my turn yet.",
    "I'll tell you when I end my turn.",
    "Before I end my turn, I cast Web.",
    "Before Tamsin ends her turn, she casts Web.",
    "Should I end my turn?",
    "If I move there, can I end my turn after?",
    "I won't end my turn until I've moved.",
  ]) {
    assert.equal(englishEndsTurn(said), false, said);
  }
  // A keeping word in another clause, or on an earlier line, leaves the end said.
  for (const said of ["I wasn't sure, but I end my turn.", "Before moving I checked the door. That's my turn.", "Don't end it yet.\n\nOkay, I end my turn."]) {
    assert.equal(englishEndsTurn(said), true, said);
  }
});

await test("English words that name the end only to keep the turn or ask about it answer without the reader; words that never name it are the reader's (issue 761).", () => {
  for (const said of ["I cast Web over the goblins. Don't end my turn yet, I want to move after.", "Should I end my turn?", "Before I end my turn, I cast Web."]) {
    assert.equal(englishKeepsTurn(said), true, said);
  }
  for (const said of ["I Dash.", "I attack the goblin.", "Then I end my turn.", "Don't end it yet.\n\nOkay, I end my turn."]) {
    assert.equal(englishKeepsTurn(said), false, said);
  }
});

// Audit 2026-12-06, C11: the name stood between two \b, which is no edge
// beside a letter outside ASCII, so "It's Émile's turn" handed Émile's turn
// on; and "goes first" was not "go first".
await test("Words that tell the acting character the turn is theirs hand nothing on whatever letters the name opens or ends on, and \"goes first\" is read as \"go first\" is (issues 1099 and 1101).", () => {
  for (const name of ["Jason", "Zoë", "Émile", "Åsa", "Örjan", "Íñigo", "Björn", "Ibáñez", "O'Brien", "Ægir"]) {
    for (const quote of [`It's ${name}'s turn now.`, `${name} is up.`, `${name}, you're up.`, `${name} goes first.`, `${name} acts first.`, `${name}’s turn. What do you do?`]) {
      assert.equal(englishOwnTurn(quote, name), true, quote);
    }
    for (const quote of [`That ends ${name}'s turn.`, `${name}'s turn is done.`, "It is now Bram's turn.", "The goblins act next.", `${name}son goes first.`, `Mc${name} is up.`]) {
      assert.equal(englishOwnTurn(quote, name), false, quote);
    }
  }
  assert.equal(englishOwnTurn("You go first.", "Émile"), true);
  assert.equal(englishOwnTurn("It’s O’Brien’s turn now.", "O'Brien"), true, "the name set with the other apostrophe");
  assert.equal(englishOwnTurn("It is your turn.", ""), true, "with no name to read");
});

await test("A turn handed on in a question ends nothing, at a table in any language; a statement beside a question still hands it on (issue 761).", () => {
  const base = { attackRefs: new Set(), creatureRefs: new Set(), party: new Map(), leveledSpells: new Set(), normalizeSpell: (name) => name, skills: new Set(), spent: new Map(), speakers: new Map(), kinds: ["turn_over"] };
  const asked = [
    ["Whurrard manca il colpo. Whurrard, ti resta giusto un passo: lo usi o chiudi qui il turno?", "chiudi qui il turno"],
    ["Whurrard manca il colpo. Whurrard, ti resta giusto un passo: lo usi o chiudi qui il turno?", "lo usi o chiudi qui il turno?"],
    ["Avery misses. ¿Terminas tu turno o te mueves?", "Terminas tu turno"],
    ["Avery misses. Do you end your turn here, or keep moving?", "end your turn here"],
    ["Avery misses. « Tu finis ton tour ? »", "Tu finis ton tour"],
    // A player's own words, read the same way.
    ["Should I end my turn?", "end my turn"],
  ];
  for (const [text, quote] of asked) {
    assert.equal(quoteAsks(text, quote), true, quote);
    assert.deepEqual(checkClaims([{ kind: "turn_over", quote }], { ...base, text }), [], quote);
  }
  const told = [
    ["Avery misses. Your turn ends. What does Kara do?", "Your turn ends."],
    ["Avery misses. Your turn ends. What does Kara do?", "Your turn ends. What does Kara do?"],
    ["Whurrard manca il colpo. Il tuo turno finisce qui.", "Il tuo turno finisce qui"],
    ["I swing, then I end my turn.", "then I end my turn"],
  ];
  for (const [text, quote] of told) {
    assert.equal(quoteAsks(text, quote), false, quote);
    assert.equal(checkClaims([{ kind: "turn_over", quote }], { ...base, text }).length, 1, quote);
  }
  const system = readerSystem([], false);
  assert.match(system, /"kind":"turn_over".*Never for: a question, whether about what they do next or about ending the turn/);
  assert.match(system, /"kind":"turn_over".*a turn that ends only later or not yet/);
  assert.match(system, /"kind":"turn_over".*an action or a bonus action taken on its own, such as an attack, a spell, Second Wind, a Dash or a Dodge/);
});

await test("The request lists the kinds, the refs and the narration; the instructions name every skill id.", () => {
  const input = renderReaderInput(
    ["hit", "roll_ask"],
    { creatures: [{ ref: "goblin", display: "Goblin 1" }], party: [{ ref: "c1", name: "Kara" }], speakers: [{ ref: "n1", name: "Marla" }], spent: [] },
    "Kara colpisce il goblin.",
  );
  assert.doesNotMatch(input, /Speaker refs/, "speakers are listed only when asked");
  assert.doesNotMatch(input, /Spent refs/, "spends are listed only when a cast is asked");
  const spent = [{ ref: "s1", name: "Hexblade's Curse", by: "Vesper" }, { ref: "s2", name: "dash", by: "Kara" }];
  assert.doesNotMatch(renderReaderInput(["hit"], { creatures: [], party: [], speakers: [], spent }, "x"), /Spent refs/);
  assert.doesNotMatch(renderReaderInput(["cast"], { creatures: [], party: [], speakers: [], spent: [] }, "x"), /Spent refs/, "nothing spent, nothing listed");
  assert.match(
    renderReaderInput(["cast"], { creatures: [], party: [], speakers: [], spent }, "x"),
    /^Spent refs: "s1" for Hexblade's Curse \(Vesper\), "s2" for dash \(Kara\)$/m,
  );
  assert.match(readerSystem([], false), /Add "spent":SPENT_REF only when/, "a cast can say which spend it describes");
  assert.doesNotMatch(readerSystem([], false), /"spell":"English spell name","spent"/, "spent is no field of the cast template");
  assert.match(readerSystem([], false), /Never for a spell the narration names or says is cast/);

  assert.match(
    renderReaderInput(["speaker"], { creatures: [], party: [], speakers: [{ ref: "n1", name: "Marla Venn", aliases: ["il Capitano"] }, { ref: "c1", name: "Kara" }], spent: [] }, "«Basta», dice il Capitano."),
    /^Speaker refs: "n1" for Marla Venn \(also: il Capitano\), "c1" for Kara$/m,
    "each speaker's other names are listed, so a line tagged by one finds them",
  );
  assert.match(input, /^Ask: hit, roll_ask$/m);
  assert.match(input, /"goblin" for Goblin 1/);
  assert.match(input, /"c1" for Kara/);
  assert.match(input, /<<<\nKara colpisce il goblin\.\n>>>/);
  assert.match(readerSystem(["perception", "sleight_of_hand"], false), /SKILL is one of: perception, sleight_of_hand\./);
  // Who speaks is in the instructions only when it is asked, so every other
  // read sends what it did before.
  assert.doesNotMatch(readerSystem([], false), /speaker|SPEAKER_REF/);
  assert.match(readerSystem([], true), /"kind":"speaker"/);
  assert.match(readerSystem([], true), /target, caster, character and ref are a ref/);
  // Asked beside the other kinds, the reader is told to answer for every
  // line; asked alone, it is not.
  assert.match(readerSystem([], true, true), /a speaker claim for every quoted line/);
  assert.equal(readerSystem([], true, false), readerSystem([], true));
  assert.doesNotMatch(readerSystem([], false, true), /speaker/);
  // The fake models answer the reader by how its instructions open.
  assert.ok(readerSystem([], false).startsWith(READER_PROMPT_START));
  assert.ok(readerSystem([], true).startsWith(READER_PROMPT_START));
});

// ---- the checks ----

const context = (text, kinds) => ({
  kinds,
  text,
  attackRefs: new Set(["goblin"]),
  creatureRefs: new Set(["goblin", "ogre"]),
  party: new Map([[mira.id, "Mira"]]),
  leveledSpells: leveledSpellNames(),
  normalizeSpell: normalizeSpellName,
  skills: new Set(["perception", "stealth"]),
  spent: new Map(),
  speakers: namedSpeakers(
    text,
    new Map([
      ["n1", { kind: "npc", id: "n1", name: "Marla Venn" }],
      ["n2", { kind: "npc", id: "n2", name: "Old Pike" }],
      [mira.id, { kind: "pc", id: mira.id, name: "Mira" }],
    ]),
  ),
});
const ALL = ["hit", "miss", "dies", "downed", "amount", "cast", "fight_start", "roll_ask", "aside", "speaker"];

await test("A claim quoting words the narration does not hold never acts; a quote with other quote marks or spacing does.", () => {
  const text = "La lama di Mira colpisce il goblin. «Morirai», sibila.";
  assert.deepEqual(checkClaims([{ kind: "hit", target: "goblin", quote: "Mira kills the goblin" }], context(text, ALL)), []);
  assert.equal(checkClaims([{ kind: "hit", target: "goblin", quote: "colpisce   il GOBLIN" }], context(text, ALL)).length, 1);
  assert.equal(checkClaims([{ kind: "fight_start", quote: '"Morirai", sibila' }], context(text, ALL)).length, 1);
});

// Issue 931: the guard's blow on the hero was no claim at all, the hero being
// only a party ref, and "you" a party character only on a read for bonds.
await test("In a fight a hit on one of the party is kept under their creature key, whether the reader copied their sheet id or that key; out of one it is dropped.", () => {
  const text = "The guard's blade bites into you, and Mira staggers.";
  const fight = { ...context(text, ALL), partyKeys: new Map([[mira.id, "mira"], ["mira", "mira"]]) };
  assert.deepEqual(checkClaims([{ kind: "hit", target: mira.id, quote: "The guard's blade bites into you" }], fight), [{ kind: "hit", target: "mira", quote: "The guard's blade bites into you" }]);
  assert.deepEqual(checkClaims([{ kind: "miss", target: "mira", quote: "The guard's blade bites into you" }], fight), [{ kind: "miss", target: "mira", quote: "The guard's blade bites into you" }]);
  // A drop or a death told of one of the party is kept the same way (audit of
  // 2026-12-06, A12; this line held it to be a creature's alone, and the claim
  // on a hero was thrown away unruled).
  for (const kind of ["downed", "dies"]) {
    assert.deepEqual(checkClaims([{ kind, target: mira.id, quote: "Mira staggers" }], fight), [{ kind, target: "mira", quote: "Mira staggers" }]);
    assert.deepEqual(checkClaims([{ kind, target: "mira", quote: "Mira staggers" }], fight), [{ kind, target: "mira", quote: "Mira staggers" }]);
    assert.deepEqual(checkClaims([{ kind, target: mira.id, quote: "Mira staggers" }], context(text, ALL)), [], "no fight, no party targets");
  }
  assert.deepEqual(checkClaims([{ kind: "hit", target: mira.id, quote: "The guard's blade bites into you" }], context(text, ALL)), [], "no fight, no party targets");
});

await test("A party character told as down or dead in a fight is ruled against the sheet's hit points: up at 30 of 30 is a contradiction, at 0 or unconscious is not.", async () => {
  const { ruleClaims } = await import("../src/lib/dm/engine-boundary.ts");
  const quote = "she crumples to the moss, unconscious";
  const ruled = (member, kind = "downed") =>
    ruleClaims([{ kind, target: "mira", quote }], guardOutcomes([], { enemies: [{ id: "g1", name: "Goblin", hp: 7, maxHp: 7, status: "active" }], party: [{ id: mira.id, name: "Mira", ...member }] }, "english"));
  assert.deepEqual(ruled({ hp: 30 }), [{ kind: "death", detail: "Mira is still up at 30 HP, but the narration drops them", clause: quote }]);
  assert.deepEqual(ruled({ hp: 30 }, "dies"), [{ kind: "death", detail: "Mira is alive at 30 HP, but the narration kills them", clause: quote }]);
  assert.deepEqual(ruled({ hp: 0 }), [], "down means 0 hit points");
  assert.deepEqual(ruled({ hp: 12, out: true }), [], "put to sleep, she is out with hit points left");
  assert.deepEqual(ruled({}), [], "no hit points known, nothing to rule against");
  // The live state carries them: the sheet as it stands, in a running fight.
  const { liveStateFor } = await import("../src/lib/dm/claims.ts");
  const table = await openWorld({ gameSettings: { ttsEnabled: false } });
  const hero = table.addHero({ name: "Mira", class: "wizard", level: 5, maxHp: 30 });
  await table.beginFight([{ monster: "goblin", count: 1 }]);
  assert.deepEqual(liveStateFor(table.campaignId).party, [{ id: hero.id, name: "Mira", hp: 30, out: false }]);
  table.patch(hero.id, { currentHp: 0 });
  assert.equal(liveStateFor(table.campaignId).party[0].hp, 0);
  table.close();
});

await test("Every narration read is told who \"you\" is, with bonds asked or not.", () => {
  for (const system of [readerSystem([], false), readerSystem([], false, true, "kindness"), readerSystem([], true, true, "romance")]) {
    assert.match(system, /In the narration, "you" is a party character: the one whose player wrote, or the only one when the party has one/);
  }
});

await test("An aside is asked only when the gate says so; its sentences leave the prose and the rest stays, and a passage that was all aside leaves nothing.", () => {
  assert.deepEqual(claimKindsFor({ ...GATE, guard: false, aside: true }), ["aside"]);
  assert.match(readerSystem([], false), /"kind":"aside"/);
  assert.match(readerSystem([], false), /an out-of-character answer to a player/);
  const text = "La nebbia avvolge il molo. «Non stanotte», dice il traghettatore. Prima imposterò l'approdo e l'ora.";
  const claims = checkClaims(
    [
      { kind: "aside", quote: "Prima imposterò l'approdo e l'ora." },
      { kind: "aside", quote: "I'll check the encounter first." },
    ],
    context(text, ["aside"]),
  );
  assert.deepEqual(claims, [{ kind: "aside", quote: "Prima imposterò l'approdo e l'ora." }], "an aside quoting words the prose lacks never acts");
  assert.equal(withoutAsides(text, claims, "italian"), "La nebbia avvolge il molo. «Non stanotte», dice il traghettatore.");
  assert.equal(withoutAsides(text, [], "italian"), text);
  const plan = "**The quay is not on the map yet. I will set the landing first.**";
  assert.equal(withoutAsides(plan, [{ kind: "aside", quote: "The quay is not on the map yet. I will set the landing first." }], "english"), "", "a quote over two sentences cuts both");
  // Qwen3.6-35B's reader, asked for asides alone after a rewrite, marked
  // every sentence of a scene as one (play-test 2026-12-19). In the first
  // scene it took the speech too, and the table read „Du...““ ”; in the
  // second it left only the speech. A reading that takes the story itself
  // is not followed.
  const freed = [
    "Vexs Finger fliegen über die komplexen Schlösser der Ketten. Sie spürt, wie das dunkle Eisen unter ihrem Griff reagiert, fast lebendig. Ein letzter Ruck, ein leises, metallisches Klicken, und die Fesseln lösen sich.",
    "Die Gestalt bricht nach vorne, fast zu Boden fallend, aber Vex fängt sie auf. Die Augen des Mannes – Vicar Osseth – sind weit aufgerissen, voller Panik und eines tiefen, erschütternden Erstaunens. Seine Wunden sind tief, die Haut blass und livide.",
    "Mit schnellen, routinierten Bewegungen versorgt Vex die Wunden. Das Heilerset ist alt, aber noch brauchbar. Osseth stöhnt leise auf, dann atmet er tief durch. „Du...“, seine Stimme ist heiser, gebrochen. „Du hast mich befreit.“",
    "Er blickt auf die leeren Ketten, dann wieder zu Vex. „Das war keine Gefangenschaft. Das war ein Siegel. Und jetzt...“ Seine Stimme versackt.",
  ].join("\n\n");
  const everyLine = [
    "Vexs Finger fliegen über die komplexen Schlösser der Ketten.",
    "Sie spürt, wie das dunkle Eisen unter ihrem Griff reagiert, fast lebendig.",
    "Ein letzter Ruck, ein leises, metallisches Klicken, und die Fesseln lösen sich.",
    "Die Gestalt bricht nach vorne, fast zu Boden fallend, aber Vex fängt sie.",
    "Die Augen des Mannes – Vicar Osseth – sind weit aufgerissen, voller Panik und eines tiefen, erschütternden Erstaunens.",
    "Seine Wunden sind tief, die Haut blass und livide.",
    "Mit schnellen, routinierten Bewegungen versorgt Vex die Wunden.",
    "Das Heilerset ist alt, aber noch brauchbar.",
    "Osseth stöhnt leise auf, dann atmet er tief durch.",
    "„Du...“, seine Stimme ist heiser, gebrochen. „Du hast mich befreit.“",
    "Er blickt auf die leeren Ketten, dann wieder zu Vex.",
    "„Das war keine Gefangenschaft. Das war ein Siegel. Und jetzt...“ Seine Stimme versackt.",
  ].map((quote) => ({ kind: "aside", quote }));
  assert.equal(withoutAsides(freed, everyLine, "german"), freed, "asides that take the whole scene, speech and all, keep it");
  const found = [
    "Vex tastet die Kammer ab, ihre Finger gleiten über die rauen Steine und die zerbrochenen Möbelstücke. Unter einem losen Stein im Sockel des Eisenpfeilers findet sie eine kleine, verrostete Dose. Darin stecken einige Münzen – alte, abgenutzte Stück, aber immerhin Gold. Daneben liegt ein kleiner, silberner Ring mit einem dunklen Stein, der wie ein getrockneter Tropfen Blut aussieht. Sie steckt alles ein.",
    "Während sie sich umsieht, bemerkt sie, dass die Ketten, die Osseth gehalten haben, nicht einfach nur Eisen sind. Sie sind mit seltsamen, fast organischen Mustern überzogen, als wären sie aus dem Stein selbst gewachsen. Der Vicar stöhnt leise, als er die Last der Freiheit spürt, und blickt dich mit einem Ausdruck an, der mehr Furcht als Dankbarkeit ist.",
    "„Du hast sie gelöst“, flüstert er. „Aber das Siegel ist gebrochen. Du weißt nicht, was du getan hast.“",
  ].join("\n\n");
  const allButSpeech = [
    "Vex tastet die Kammer ab, ihre Finger gleiten über die rauen Steine und die zerbrochenen Möbelstücke.",
    "Unter einem losen Stein im Sockel des Eisenpfeilers findet sie eine kleine, verrostete Dose.",
    "Darin stecken einige Münzen – alte, abgenutzte Stück, aber immerhin Gold.",
    "Daneben liegt ein kleiner, silberner Ring mit einem dunklen Stein, der wie ein getrockneter Tropfen Blut aussieht.",
    "Sie steckt alles ein.",
    "Während sie sich umsieht, bemerkt sie, dass die Ketten, die Osseth gehalten haben, nicht einfach nur Eisen sind.",
    "Sie sind mit seltsamen, fast organischen Mustern überzogen, als wären sie aus dem Stein selbst gewachsen.",
    "Der Vicar stöhnt leise, als er die Last der Freiheit spürt, und blickt dich mit einem Ausdruck an, der mehr Furcht als Dankbarkeit ist.",
  ].map((quote) => ({ kind: "aside", quote }));
  assert.equal(withoutAsides(found, allButSpeech, "german"), found, "asides that leave only the speech keep the scene");
  assert.equal(withoutAsides(found, [allButSpeech[4]], "german"), found.replace(" Sie steckt alles ein.", ""), "one aside in a scene is still cut");
  // The same reader quoted a sparring captain's words as an aside, and the
  // cut left „„Nicht schlecht“, brummt er.“ with an orphaned mark.
  const spar = "Der Hauptmann senkt das Schwert. „Nicht schlecht“, brummt er. „Aber das war mein Zug im letzten Round. Du bist dran.“";
  assert.equal(withoutAsides(spar, [{ kind: "aside", quote: "Aber das war mein Zug im letzten Round. Du bist dran." }], "german"), spar, "an aside inside a quoted line is a character's words");
  const plannedSpeech = "Ich lege zuerst die Brücke auf die Karte. „Halt!“, ruft die Wache.";
  assert.equal(withoutAsides(plannedSpeech, [{ kind: "aside", quote: "Ich lege zuerst die Brücke auf die Karte." }], "german"), "„Halt!“, ruft die Wache.", "a single planning sentence beside speech is still cut");
});

// Gemma4 e4b, whose reader (the same small model) quoted none of these, sent
// its reply to a correction and its echo of a player's line to the table.
await test("What a small model writes about the turn is cut without the reader; speech and fiction about tools are not.", () => {
  const meta =
    "It appears I made an unwarranted assumption about the combat sequence. Since you declared an action that resulted in damage without a tool call, I will correct this by calling the necessary tool to resolve the attack properly, and then narrate the results based on the tool's output.";
  assert.equal(withoutAsides(meta, [], "english"), "");
  // A small model's English talk about its tools is cut at an English table
  // only; at every other table the reader's asides cut it.
  for (const language of ["italian", "french", "spanish", "german"]) {
    assert.equal(withoutAsides(meta, [], language), meta, language);
  }
  assert.equal(withoutAsides("Bram | attempt to ask the merchant about the coffer's contents.", [], "english"), "", "the player's line echoed in its input format");
  assert.equal(withoutAsides("[Avery | attempt] I search the reeds.\nThe reeds hide nothing but a heron.", [], "english"), "The reeds hide nothing but a heron.");
  assert.equal(withoutAsides("Rain lashes the ford.\n[Table note] Bandit 2 attacks Avery.", [], "english").trim(), "Rain lashes the ford.");
  const speech = 'The innkeeper scowls. "I\'ll call the guards if you touch that tool chest." What do you do?';
  assert.equal(withoutAsides(speech, [], "english"), speech, "a quoted line is speech");
  const tools = "Avery pulls out her thieves' tools and calls softly to Bram. The lock clicks.";
  assert.equal(withoutAsides(tools, [], "english"), tools);
});

// Qwen3.5 9B on the short rules copied the game state into the story: the
// turn order as a list and the board squares it reads. The squares go with
// the asides; the order goes by the fight's own names when the table reads
// the turn (narration-tidy-logic.ts), at every table alike.
await test("The board's squares quoted are cut without the reader, and the turn order recited goes by the fight's names, at a table in any language; the scene around them stays.", () => {
  const fight = ["Shadow Aberration 1", "Shadow 1", "Avery", "Bram"];
  const read = (text, language) => withoutCombatBookkeeping(withoutAsides(text, [], language), fight, language).trim();
  for (const language of ["english", "italian", "french", "spanish", "german"]) {
    const order =
      "The shadows circle, claws drawn.\n\n**Initiative order:**\n1. Shadow Aberration 1 (moves to (7,13))\n2. **Avery (your turn)**\n3. Bram\n\nThe purple mist swirls around the wagons. What do you do?";
    assert.equal(read(order, language), "The shadows circle, claws drawn.\n\nThe purple mist swirls around the wagons. What do you do?", language);
    const inline = "**Current Initiative:** 1. Shadow 1 (at 7,13) 2. Avery (your turn)\nThe river roars.";
    assert.equal(read(inline, language), "The river roars.", language);
    const squares = "Avery, you're up. You're currently at (15,1) with the nearest enemy at (7,11). The mist thickens.";
    assert.equal(withoutAsides(squares, [], language).trim(), "Avery, you're up. The mist thickens.", language);
  }
  const fiction = "The old map marks two wells, a mill and the ford. The order of the watch changes at dusk.\nInitiative wins fights, the old sergeant says.";
  assert.equal(withoutAsides(fiction, [], "english"), fiction, "words like order and numbers in prose stay");
});

// Issue 744: a sentence ends at its full stop, so cutting "*(I'll check.)*"
// left its ")*" behind, on a line of its own or beside the story.
await test("A cut aside takes the closers it opened with it, and closers it did not open stay.", () => {
  const aside = [{ kind: "aside", quote: "I'll set the hour first." }];
  const story = "The hammer hangs from the strap.";
  for (const [open, close] of [["*(", ")*"], ["*[", "]*"], ["_(", ")_"], ["*_(", ")_*"], ["**(", ")**"], ["(", ")"]]) {
    const wrapped = `${open}I'll set the hour first.${close}`;
    assert.equal(withoutAsides(`${wrapped}\n\n${story}`, aside, "english"), story, wrapped);
    assert.equal(withoutAsides(`${story} ${wrapped}`, aside, "english"), story, wrapped);
  }
  assert.equal(withoutAsides("*(I'll set the hour first.)*", aside, "english"), "", "nothing of the story is left");
  assert.equal(withoutAsides("*(The bell tolls. I'll set the hour first.)*", aside, "english"), "*(The bell tolls.)*", "the aside opened in a sentence that stays");
  assert.equal(withoutAsides("A door (the old one) I'll set the hour first.)* creaks.", [{ kind: "aside", quote: "A door (the old one) I'll set the hour first." }], "english"), ")* creaks.", "the cut sentence closed its own bracket");
});

await test("A claim of a kind not asked, about a creature the engine does not know, or by someone outside the party never acts.", () => {
  const text = "The ogre falls. The dragon dies. Mira casts Fireball. Vex casts Fireball.";
  const ctx = context(text, ["dies", "cast"]);
  assert.deepEqual(checkClaims([{ kind: "hit", target: "goblin", quote: "The ogre falls." }], ctx), [], "hit was not asked");
  assert.deepEqual(checkClaims([{ kind: "dies", target: "dragon", quote: "The dragon dies." }], ctx), [], "no dragon in this turn");
  assert.deepEqual(checkClaims([{ kind: "dies", target: "ogre", quote: "The ogre falls." }], ctx).length, 1);
  assert.deepEqual(checkClaims([{ kind: "cast", caster: "vex", spell: "Fireball", quote: "Vex casts Fireball." }], ctx), [], "an enemy caster");
  const [fireball] = checkClaims([{ kind: "cast", caster: mira.id, spell: "Fireball (3rd level)", quote: "Mira casts Fireball." }], ctx);
  assert.deepEqual(fireball, { kind: "cast", caster: "Mira", casterId: mira.id, spell: "Fireball (3rd level)", quote: "Mira casts Fireball." });
});

await test("A cast tied to something its own caster spent this turn is that spend, not a spell; tied to anything else it is still a cast.", () => {
  const text = "Un'ombra fredda scivola sul chierico: un marchio nero gli brucia sulla tunica. Mira lo paralizza con un gesto.";
  const ctx = { ...context(text, ["cast"]), spent: new Map([["s1", mira.id], ["s2", "kara-id"]]) };
  const bane = { kind: "cast", caster: mira.id, spell: "Bane", quote: "un marchio nero gli brucia sulla tunica" };
  const hold = { kind: "cast", caster: mira.id, spell: "Hold Person", quote: "Mira lo paralizza con un gesto" };
  assert.deepEqual(checkClaims([{ ...bane, spent: "s1" }], ctx), [], "her own spend");
  assert.equal(checkClaims([{ ...hold, spent: "s2" }], ctx).length, 1, "somebody else's spend");
  assert.equal(checkClaims([{ ...hold, spent: "s9" }], ctx).length, 1, "a spend the turn never made");
  // A reader that fills the field it leaves empty with null.
  assert.equal(checkClaims([{ ...hold, spent: null }], ctx).length, 1, "no spend, written as null");
  assert.deepEqual(checkClaims([{ ...bane, spent: "s1" }, hold], ctx), [{ kind: "cast", caster: "Mira", casterId: mira.id, spell: "Hold Person", quote: hold.quote }]);
});

await test("A cantrip cast, an unknown skill or a save with no ability is dropped; a malformed claim drops alone.", () => {
  const text = "Mira casts Fire Bolt. Everyone, roll Perception. Make a save!";
  const ctx = context(text, ALL);
  assert.deepEqual(checkClaims([{ kind: "cast", caster: mira.id, spell: "Fire Bolt", quote: "Mira casts Fire Bolt." }], ctx), []);
  assert.deepEqual(checkClaims([{ kind: "roll_ask", character: "all", check: "skill", skill: "percezione", quote: "roll Perception" }], ctx), []);
  assert.deepEqual(checkClaims([{ kind: "roll_ask", character: "all", check: "save", quote: "Make a save!" }], ctx), []);
  assert.deepEqual(checkClaims([{ kind: "roll_ask", character: "all", check: "save", ability: "wisdom", quote: "Make a save!" }], ctx), []);
  const kept = checkClaims(
    [
      { kind: "amount", value: "eight", of: "damage", quote: "Make a save!" },
      { kind: "teleport", quote: "Make a save!" },
      { kind: "roll_ask", character: "all", check: "skill", skill: "perception", quote: "roll Perception" },
    ],
    ctx,
  );
  assert.deepEqual(kept, [{ kind: "roll_ask", character: "all", check: "skill", skill: "perception", quote: "roll Perception" }]);
});

// Play test 2026-12-20 (G#20): at a German table Qwen3.6-35B as the reader
// filed "Die Gruppe erhält je 25 Erfahrungspunkte" as 25 healing; no roll had
// healed 25, the rewrite came back empty, and the sentence was cut.
await test("a cut that would take the answer leaves it, or only the hand-off's last sentence", () => {
  const answer = "Der Händler nennt dir den Weg zur Mühle, nicht weit hinter dem Fluss. Er warnt dich vor den Wölfen im Wald. Dann ist Bram an der Reihe.";
  const all = answer.match(/[^.]+\./g).map((x) => x.trim()).join(" ");
  // The claim quotes all three sentences: only the last one goes.
  const last = cutKeepingEnough([answer], [all]);
  assert.equal(last.how, "last");
  assert.deepEqual(last.parts, ["Der Händler nennt dir den Weg zur Mühle, nicht weit hinter dem Fluss. Er warnt dich vor den Wölfen im Wald."]);
  // A claim on one sentence cuts it as before.
  assert.deepEqual(cutKeepingEnough([answer], ["Dann ist Bram an der Reihe."]).parts, ["Der Händler nennt dir den Weg zur Mühle, nicht weit hinter dem Fluss. Er warnt dich vor den Wölfen im Wald."]);
  // Several sentences, all of them the claim, the last also too much: whole.
  const two = "Der Händler nickt. Dann ist Bram an der Reihe.";
  assert.equal(cutKeepingEnough([two], [two]).how, "last");
  const lang = "Ja. Der Händler erklärt dir lange und breit den ganzen Weg, Schritt für Schritt.";
  assert.deepEqual(cutKeepingEnough([lang], [lang]), { parts: [lang], how: "whole" });
  // A reply that is the hand-off alone is cut, as it always was.
  assert.deepEqual(cutKeepingEnough(["Bram ist dran."], ["Bram ist dran."]).parts, []);
  assert.equal(cutKeepingEnough([answer], ["Gibt es nicht."]), null);
  assert.ok(enoughLeft("x".repeat(300), "y".repeat(100)) && !enoughLeft("x".repeat(300), "y".repeat(99)));
});

await test("A figure the narration gives as experience points is no damage or healing, in any language.", () => {
  const lines = [
    ["Die Gruppe erhält je 25 Erfahrungspunkte.", "25"],
    ["Ihr bekommt 50 EP für den Sieg.", "50"],
    ["Each of you earns 120 experience points.", "120"],
    ["You gain 40 XP.", "40"],
    ["Chacun gagne 30 points d'expérience.", "30"],
    ["Cada uno recibe 75 puntos de experiencia.", "75"],
  ];
  for (const [text, figure] of lines) {
    const quote = text.replace(/\.$/, "");
    for (const of of ["healing", "damage"]) {
      assert.deepEqual(checkClaims([{ kind: "amount", value: Number(figure), of, quote }], context(text, ALL)), [], text);
    }
  }
  // A figure of harm or healing beside one of experience is still read.
  const both = "Mira heals 25 hit points and earns 25 XP.";
  assert.equal(checkClaims([{ kind: "amount", value: 25, of: "healing", quote: "Mira heals 25 hit points" }], context(both, ALL)).length, 1);
  assert.equal(checkClaims([{ kind: "amount", value: 8, of: "damage", quote: "The goblin takes 8 damage" }], context("The goblin takes 8 damage.", ALL)).length, 1);
});

// Play tests r18 D#7, r19 F#5, r22 J#4: a coin count was read as a damage or
// healing figure and the party left while the narrator was sent back.
await test("A figure the narration gives as coins is no damage or healing, in any language.", () => {
  const lines = [
    ["Es sind zehn Goldstücke.", 10],
    ["Sera zählt 12 Münzen.", 12],
    ["There are 15 gp in the purse.", 15],
    ["She counts 8 silver coins.", 8],
    ["Il y a 20 pièces d'or.", 20],
    ["Hay 30 monedas de oro.", 30],
    ["Ci sono 25 monete d'oro.", 25],
    ["Er liggen 14 goudstukken.", 14],
    ["Там 40 золотых монет.", 40],
    ["Der ligger 18 guldmønter.", 18],
    ["The merchant asks fifty gold.", 50],
  ];
  for (const [text, figure] of lines) {
    const quote = text.replace(/\.$/, "");
    for (const of of ["healing", "damage"]) {
      assert.deepEqual(checkClaims([{ kind: "amount", value: figure, of, quote }], context(text, ALL)), [], text);
    }
  }
  // A blow beside coin, and words that only begin like a coin code, still read.
  assert.equal(checkClaims([{ kind: "amount", value: 6, of: "damage", quote: "The spider bites for 6" }], context("The spider bites for 6.", ALL)).length, 1);
  // Coin or gold elsewhere in the sentence takes no real wound out of it.
  for (const [text, figure] of [
    ["Die goldene Klinge beißt für zehn zu.", 10],
    ["The golden blade opens her side for 7.", 7],
    ["Coins scatter as the ogre slams him for 11.", 11],
    ["La lame brise la pièce et mord pour 8.", 8],
    ["Der Pfeil trifft den Münzbeutel für zehn.", 10],
  ]) {
    assert.equal(checkClaims([{ kind: "amount", value: figure, of: "damage", quote: text.replace(/\.$/, "") }], context(text, ALL)).length, 1, text);
  }
  assert.equal(checkClaims([{ kind: "amount", value: 9, of: "damage", quote: "The gold-hilted blade hits for 9 damage" }], context("The gold-hilted blade hits for 9 damage.", ALL)).length, 1);
});

await test("A roll ask whose empty fields the reader wrote as null is kept as if they were left out.", () => {
  const text = "Mira, roll Perception. Mira, make a Wisdom saving throw, DC 13.";
  const ctx = context(text, ALL);
  const skill = { kind: "roll_ask", character: mira.id, check: "skill", skill: "perception", quote: "Mira, roll Perception." };
  const save = { kind: "roll_ask", character: mira.id, check: "save", ability: "wis", dc: 13, quote: "make a Wisdom saving throw, DC 13" };
  assert.deepEqual(checkClaims([{ ...skill, ability: null, dc: null }], ctx), [skill]);
  assert.deepEqual(checkClaims([{ ...save, skill: null }], ctx), [save]);
  // Null is no skill: a skill check still needs one.
  assert.deepEqual(checkClaims([{ ...skill, skill: null }], ctx), []);
});

await test("A speaker claim acts only on a quoted line, a known ref, and a person the prose itself names.", () => {
  const text = "Marla alza lo sguardo. «Sei tornato», dice. Una figura incappucciata sussurra: «Non fidarti di lei.»";
  const ctx = context(text, ALL);
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "n1", quote: "Sei tornato" }], ctx), [
    { kind: "speaker", line: "Sei tornato", speaker: { kind: "npc", id: "n1", name: "Marla Venn" } },
  ], "a single word of the name, written as a name, names her; the line is stored whole");
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "n1", quote: "«Sei tornato»" }], ctx), [
    { kind: "speaker", line: "Sei tornato", speaker: { kind: "npc", id: "n1", name: "Marla Venn" } },
  ], "a quote copied with the line's own marks is that line");
  assert.deepEqual(
    checkClaims([{ kind: "speaker", ref: "n1", quote: "«Sei tornato», dice. Una figura incappucciata sussurra: «Non fidarti di lei.»" }], ctx),
    [],
    "a quote spanning two lines is neither",
  );
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "n1", quote: "Marla alza lo sguardo" }], ctx), [], "not a quoted line");
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "n9", quote: "Sei tornato" }], ctx), [], "an unknown ref");
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "n2", quote: "Non fidarti di lei." }], ctx), [], "the hooded figure is not named Pike anywhere");
  assert.deepEqual(
    checkClaims([{ kind: "speaker", ref: "n2", quote: "Fermi!" }], context("Pike grida «Fermi!» e la pike cade.", ALL)).length,
    1,
  );
  assert.deepEqual(
    checkClaims([{ kind: "speaker", ref: "n2", quote: "Fermi!" }], context("La pike cade. «Fermi!»", ALL)),
    [],
    "a word of a name only names someone written as a name",
  );
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "n1", quote: "Sei tornato" }], context(text, ["hit"])), [], "not asked");
  const how = (value) => checkClaims([{ kind: "speaker", ref: "n1", quote: "Sei tornato", how: value }], ctx).map((claim) => claim.how);
  assert.deepEqual(how("whisper"), ["whisper"], "how the line is said is kept beside who says it");
  for (const odd of ["plain", "sarcastic", "", null, 3, "[whisper]"]) {
    assert.deepEqual(how(odd), [undefined], "a plain line, or a manner no voice knows, keeps its speaker and no manner");
  }
});

await test("A reply is read once at the boundary: fences and stray prose are tolerated, anything else is unreadable.", () => {
  assert.deepEqual(parseReaderReply('```json\n{"claims":[{"kind":"fight_start","quote":"x"}]}\n```'), [{ kind: "fight_start", quote: "x" }]);
  assert.deepEqual(parseReaderReply('Here you go: {"claims":[]} hope it helps'), []);
  assert.equal(parseReaderReply("no claims at all"), null);
  assert.equal(parseReaderReply('{"claim":[]}'), null);
  assert.equal(parseReaderReply("{not json}"), null);
});

// ---- the rim ----

const outcomes = guardOutcomes([], null, "english");
const read = (kinds, text = "Mira strides in.") =>
  readClaims(world.campaign(), { label: "turn test", text, kinds, outcomes, sheets: world.sheets() });

// Every console.error line while `fn` runs.
async function errorsDuring(fn) {
  const lines = [];
  const original = console.error;
  console.error = (...parts) => lines.push(parts.join(" "));
  try {
    return { result: await fn(), lines };
  } finally {
    console.error = original;
  }
}

await test("Nothing to ask, or no text, makes no call.", async () => {
  const model = await fakeModel();
  model.pointAt(world);
  assert.deepEqual(await read([]), []);
  assert.deepEqual(await read(["fight_start"], "   "), []);
  assert.equal(model.readerRequests.length, 0);
  model.claims([[{ kind: "fight_start", quote: "Roll initiative!" }]]);
  assert.deepEqual(await read(["fight_start"], "Roll initiative!"), [{ kind: "fight_start", quote: "Roll initiative!" }]);
  assert.equal(model.readerRequests.length, 1);
  model.close();
});

await test("A reader that fails or answers nonsense counts as claiming nothing, and says so in the log without the text.", async () => {
  // An answer that is no JSON at all.
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "I would rather not." } }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const pointAt = (baseUrl) =>
    campaigns.updateStorySettings(world.campaignId, { textProvider: "custom", customBaseUrl: baseUrl, customModel: "fake" });
  pointAt(`http://127.0.0.1:${server.address().port}/v1`);
  const secret = "Mira whispers the secret name of the Lich Queen.";
  const unreadable = await errorsDuring(() => read(["fight_start"], secret));
  assert.deepEqual(unreadable.result, []);
  assert.ok(unreadable.lines.some((line) => line.includes("[claims] turn test") && line.includes("unreadable")), unreadable.lines.join("\n"));
  assert.ok(!unreadable.lines.some((line) => line.includes("Lich Queen")), "the narration reached the log");
  server.close();

  // A backend nobody answers on.
  pointAt("http://127.0.0.1:9/v1");
  const failed = await errorsDuring(() => read(["fight_start"], secret));
  assert.deepEqual(failed.result, []);
  assert.ok(failed.lines.some((line) => line.includes("[claims] turn test") && line.includes("failed")), failed.lines.join("\n"));
  assert.ok(!failed.lines.some((line) => line.includes("Lich Queen")), "the narration reached the log");
});

await test("Who speaks is read from the public cast, the party and an NPC the reply itself registers.", async () => {
  const model = await fakeModel();
  model.pointAt(world);
  const npcs = await import("../src/lib/db/npcs.ts");
  const marla = npcs.upsertNpc({ campaignId: world.campaignId, name: "Marla Venn" });
  model.claims([
    [
      { kind: "speaker", ref: marla.id, quote: "Sei tornato" },
      { kind: "speaker", ref: "new:Bruno", quote: "Benvenuti" },
    ],
  ]);
  const claims = await readClaims(world.campaign(), {
    label: "turn test",
    text: "Marla alza lo sguardo: «Sei tornato.» Bruno apre la porta: «Benvenuti.»",
    kinds: ["speaker"],
    outcomes,
    sheets: world.sheets(),
    registering: ["Bruno"],
  });
  assert.deepEqual(claims.map((claim) => [claim.line, claim.speaker.name, claim.speaker.id]), [
    ["Sei tornato.", "Marla Venn", marla.id],
    ["Benvenuti.", "Bruno", ""],
  ]);
  assert.match(model.readerRequests[0].messages[1].content, /^Speaker refs: "v1" for Marla Venn, "v2" for Bruno$/m, "only the people the passage names are listed");
  // A passage that quotes someone and names nobody listed is still read, for
  // a newcomer the narrator named and never registered (issue 1027); the
  // name stays only proposed until the prose confirms it (speech-lines.ts).
  model.claims([[{ kind: "speaker", name: "Una voce", quote: "Chi va là?" }]]);
  const unlisted = await readClaims(world.campaign(), { label: "turn test", text: "Una voce nel buio: «Chi va là?»", kinds: ["speaker"], outcomes, sheets: world.sheets() });
  assert.deepEqual(unlisted.map((claim) => [claim.line, claim.speaker.name, claim.speaker.id, claim.speaker.proposed]), [["Chi va là?", "Una voce", "", true]]);
  assert.match(model.readerRequests.at(-1).messages[1].content, /^Speaker refs: \(none\)$/m, "nobody listed is offered");
  const asked = model.readerRequests.length;
  assert.deepEqual(await readClaims(world.campaign(), { label: "turn test", text: "Nobody speaks.", kinds: ["speaker"], outcomes, sheets: world.sheets() }), []);
  assert.equal(model.readerRequests.length, asked, "a passage quoting nobody is not read for its speakers");
  // A name the passage gives a listed person is that person.
  model.claims([[{ kind: "speaker", name: "Marla Venn", quote: "Sei tornato" }]]);
  const byName = await readClaims(world.campaign(), { label: "turn test", text: "Marla Venn alza lo sguardo: «Sei tornato.»", kinds: ["speaker"], outcomes, sheets: world.sheets() });
  assert.deepEqual(byName.map((claim) => [claim.speaker.id, claim.speaker.proposed]), [[marla.id, undefined]]);
  model.close();
});

await test("The reader gives a player's character a line only where the words say so too; an AI companion needs no such check.", async () => {
  const { modelTextLines } = await import("../src/lib/dm/speech-lines.ts");
  const npcs = await import("../src/lib/db/npcs.ts");
  const { markSheetAsCompanion } = await import("../src/lib/db/sheets.ts");
  const hero = { kind: "pc", id: mira.id, name: "Mira" };
  const stored = (text, read) => modelTextLines(world.campaign(), text, read).map((entry) => [entry.line, entry.speaker.name]);
  // A newcomer with no row yet, and the player's character the only name to
  // hand: the reader's answer is dropped and the line stays the narrator's.
  assert.deepEqual(stored('Fella looks at Mira. "Who\'s asking?"', [{ line: "Who's asking?", speaker: hero }]), []);
  assert.deepEqual(stored('Fella looks at Mira. "Who\'s asking?"', [{ line: "Who's asking?", speaker: { kind: "npc", id: "", name: "Mira" } }]), [], "the same, found by name");
  assert.deepEqual(stored('Mira raises her sword. "Let us go."', [{ line: "Let us go.", speaker: hero }]), [["Let us go.", "Mira"]], "the words tie this one to her");
  assert.deepEqual(stored('"Who\'s asking?" Fella says to Mira.', [{ line: "Who's asking?", speaker: hero }]), [], "a tag naming someone else");
  // What the words around a dropped line say still counts.
  const gerda = npcs.upsertNpc({ campaignId: world.campaignId, name: "Gerda" });
  assert.deepEqual(stored('"Who\'s asking?" says Gerda, eyeing Mira.', [{ line: "Who's asking?", speaker: hero }]), [["Who's asking?", "Gerda"]]);
  assert.deepEqual(stored('"Hello," says Gerda.', [{ line: "Hello,", speaker: { kind: "npc", id: gerda.id, name: "Gerda" } }]), [["Hello,", "Gerda"]]);
  const ally = world.addHero({ name: "Tobin", class: "fighter", level: 5 });
  markSheetAsCompanion(ally.id, "party", "steady");
  const tobin = { kind: "pc", id: ally.id, name: "Tobin" };
  assert.deepEqual(stored('Fella nods to Tobin. "Agreed."', [{ line: "Agreed.", speaker: tobin }]), [["Agreed.", "Tobin"]], "a companion takes the reader's word");
  assert.deepEqual(stored('Fella nods to Tobin. "Agreed."', [{ line: "Agreed.", speaker: { kind: "npc", id: "", name: "Tobin" } }]), [["Agreed.", "Tobin"]], "a companion the reply itself added");
  // Issue 965: a stranger's line given to the companion who spoke before it.
  const scene = 'Tobin stands beside you. "They\'re coming," he whispers.\n\nThe lead cultist raises a hand, his voice a low, guttural growl. "The heir. Give us the fragment, and you may live."';
  const heir = "The heir. Give us the fragment, and you may live.";
  assert.deepEqual(
    stored(scene, [{ line: "They're coming,", speaker: tobin }, { line: heir, speaker: tobin }]),
    [["They're coming,", "Tobin"]],
    "the cultist's line stays the narrator's",
  );
  assert.deepEqual(stored(scene, [{ line: heir, speaker: { kind: "npc", id: gerda.id, name: "Gerda" } }]), [], "nor does an NPC nobody named there take it");
});

await test("A call that names the character as its actor, a healer or a caster among them, is a ruling for them.", () => {
  const exchange = (name, args) => [
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] },
    { role: "tool", tool_call_id: "c1", content: JSON.stringify({ ok: true }) },
  ];
  for (const [name, args] of [
    ["stabilize", { characterId: "someone-else", healerId: mira.id }],
    ["aoe_damage", { casterCharacterId: mira.id, spell: "Fireball", level: 3 }],
    ["heal", { characterId: "someone-else", casterId: mira.id, spell: "Cure Wounds", level: 1 }],
  ]) {
    assert.ok(ruledFor(exchange(name, args), mira), `${name} names Mira and rules for her`);
  }
  assert.ok(!ruledFor(exchange("stabilize", { characterId: "someone-else" }), mira), "a call that does not name her is no ruling for her");
});

await test("A turn asked for its player's answer is one the GM waits on: the character's own, or for a commanded companion its commander's character (issue 761).", () => {
  const bot = createCompanionUser("Tamsin");
  const tamsin = createSheet(world.campaignId, bot.id, 3, { ...world.sheet(mira.id), name: "Tamsin" });
  markSheetAsCompanion(tamsin.id, "party", "steady");
  const ask = (ids) => [
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "request_player_input", arguments: JSON.stringify({ characterIds: ids, prompt: "Move or stop?" }) } }] },
    { role: "tool", tool_call_id: "c1", content: JSON.stringify({ ok: true }) },
  ];
  const campaign = () => world.campaign();
  const sheets = () => listSheets(world.campaignId);
  assert.equal(askedThisTurn(campaign(), ask([mira.id]), sheets(), mira.id), true, "the player's own character was asked");
  assert.equal(askedThisTurn(campaign(), ask(["someone-else"]), sheets(), mira.id), false);
  assert.equal(askedThisTurn(campaign(), [], sheets(), mira.id), false);
  // A ruling is no question.
  const ruling = [
    { role: "assistant", content: "", tool_calls: [{ id: "c2", type: "function", function: { name: "end_turn", arguments: JSON.stringify({ characterId: mira.id }) } }] },
    { role: "tool", tool_call_id: "c2", content: JSON.stringify({ ok: true }) },
  ];
  assert.equal(askedThisTurn(campaign(), ruling, sheets(), mira.id), false);
  // Tamsin nobody commands: no human answers for her.
  assert.equal(askedThisTurn(campaign(), ask([mira.id]), sheets(), tamsin.id), false);
  setCompanionCommander(tamsin.id, world.owner.id);
  assert.equal(askedThisTurn(campaign(), ask([mira.id]), sheets(), tamsin.id), true, "her commander's character was asked");
  assert.equal(askedThisTurn(campaign(), ask([tamsin.id]), sheets(), tamsin.id), true, "she was asked by her own id");
  setCompanionCommander(tamsin.id, null);
});

// Fork PR 1019 (2026-11-17): a sentence of speech cut by the guard left its
// closing mark alone on the page ("Kaku nods.” Mairon is silent.", and
// "Kaku hoche la tête. »" at a French table, its no-break spaces too).
await test("A cut sentence of speech takes its closing mark, and one left of a longer speech keeps the rest quoted.", () => {
  const nb = "\u00a0";
  assert.equal(withoutSentences("Kaku annuisce. «Tienila tu.» Mairon tace.", ["Tienila tu."]), "Kaku annuisce. Mairon tace.");
  assert.equal(withoutSentences(`Kaku hoche la tête. «${nb}Garde-la.${nb}» Mairon se tait.`, ["Garde-la."]), "Kaku hoche la tête. Mairon se tait.");
  assert.equal(withoutSentences("Kaku nods. “Keep it.” Mairon is silent.", ["Keep it."]), "Kaku nods. Mairon is silent.");
  assert.equal(withoutSentences('Kaku nods. "Keep it." Mairon is silent.', ["Keep it."]), "Kaku nods. Mairon is silent.");
  assert.equal(withoutSentences("«Ho sete. Dammi da bere.»\n\nGruoch beve.", ["Ho sete.", "Dammi da bere."]), "Gruoch beve.");
  assert.equal(withoutSentences("Ioshua parla. «Il sacco è tuo.» Brakk tace.", ["Ioshua parla."]), "«Il sacco è tuo.» Brakk tace.", "the whole speech stays");
  // The sentence after a speech no longer takes the speech's closing mark.
  assert.equal(withoutSentences("“Keep it.” Mairon is silent. Rain falls.", ["Mairon is silent."]), "“Keep it.” Rain falls.");
  assert.equal(withoutSentences('"Keep it." Mairon is silent. Rain falls.', ["Mairon is silent."]), '"Keep it." Rain falls.');
  // Part of a speech cut: what stays of it is still speech.
  assert.equal(withoutSentences("“I'm thirsty. Give me a drink.” She waits.", ["I'm thirsty."]), "“Give me a drink.” She waits.");
  assert.equal(withoutSentences("“I'm thirsty. Give me a drink.” She waits.", ["Give me a drink."]), "“I'm thirsty.” She waits.");
  assert.equal(withoutSentences('"I\'m thirsty. Give me a drink." She waits.', ["I'm thirsty."]), '"Give me a drink." She waits.');
  assert.equal(withoutSentences(`«${nb}J'ai soif. Donne-moi à boire.${nb}» Elle attend.`, ["J'ai soif."]), `«${nb}Donne-moi à boire.${nb}» Elle attend.`);
  assert.equal(withoutSentences("“A. B. C.” Done.", ["A.", "B."]), "“C.” Done.");
  assert.equal(withoutSentences("“A. B. C.” Done.", ["A.", "B.", "C."]), "Done.");
  // A German line opens on „ and closes on “: cut, it left that “ behind,
  // read as an English opener (play-test 2026-12-19).
  assert.equal(withoutSentences("Sera nickt. „Wir nehmen den Auftrag an.“ Der Händler lächelt.", ["Wir nehmen den Auftrag an."]), "Sera nickt. Der Händler lächelt.");
  assert.equal(withoutSentences("„Ich bleibe hier“, sagt Kara. Der Hauptmann nickt.", ["Ich bleibe hier"]), "Der Hauptmann nickt.");
  assert.equal(withoutSentences("„Wir gehen. Sofort.“ Kara dreht sich um.", ["Wir gehen."]), "„Sofort.“ Kara dreht sich um.");
  assert.equal(withoutSentences("„Wir gehen. Sofort.“ Kara dreht sich um.", ["Sofort."]), "„Wir gehen.“ Kara dreht sich um.");
  assert.equal(withoutSentences("He nods. “Fine. Go.” She leaves.", ["Fine."]), "He nods. “Go.” She leaves.", "an English “ still opens");
  // German and Danish books also set a line the other way round, »…«. Read
  // as French marks, its » went to the sentence before and its « to the one
  // after, and a line cut whole left "»«" on the page.
  assert.equal(withoutSentences("Sera nickt. »Wir nehmen den Auftrag an.« Der Händler lächelt.", ["Wir nehmen den Auftrag an."]), "Sera nickt. Der Händler lächelt.");
  assert.equal(withoutSentences("»Ich bleibe hier«, sagt Kara. Der Hauptmann nickt.", ["Ich bleibe hier"]), "Der Hauptmann nickt.");
  assert.equal(withoutSentences("Kara dreht sich um. »Wir gehen. Sofort.« Der Hauptmann nickt.", ["Wir gehen."]), "Kara dreht sich um. »Sofort.« Der Hauptmann nickt.");
  assert.equal(withoutSentences("Kara dreht sich um. »Wir gehen. Sofort.« Der Hauptmann nickt.", ["Sofort."]), "Kara dreht sich um. »Wir gehen.« Der Hauptmann nickt.");
  assert.equal(withoutSentences("Kara dreht sich um. »Wir gehen.« Der Hauptmann nickt.", ["Kara dreht sich um."]), "»Wir gehen.« Der Hauptmann nickt.", "the whole speech stays");
  // And a French line written with plain spaces keeps them inside its marks.
  assert.equal(withoutSentences("Kaku hoche la tête. « J'ai soif. Donne-moi à boire. » Elle attend.", ["J'ai soif."]), "Kaku hoche la tête. « Donne-moi à boire. » Elle attend.");
  assert.equal(withoutSentences("Kaku hoche la tête. « J'ai soif. Donne-moi à boire. » Elle attend.", ["Donne-moi à boire."]), "Kaku hoche la tête. « J'ai soif. » Elle attend.");
});

// Issue 1226: a deed the narration settles with no check, read so the turn
// can send the narrator back to the dice (turn.ts, engine-boundary.ts
// uncheckedAttempt).
await test("A settled deed is asked only with the outcome check on, out of a fight with room to roll, and of a party; the reader is told of it only when it is asked.", () => {
  assert.deepEqual(claimKindsFor({ ...GATE, party: true, attempts: true }), ["cast", "settled"]);
  assert.ok(!claimKindsFor({ ...GATE, party: true, attempts: false }).includes("settled"));
  assert.ok(!claimKindsFor({ ...GATE, guard: false, party: true, attempts: true }).includes("settled"), "nothing read with the check off");
  assert.ok(!claimKindsFor({ ...GATE, party: false, attempts: true }).includes("settled"));
  assert.match(readerSystem(["stealth"], false, true, null, true), /"kind":"settled"/);
  assert.match(readerSystem(["stealth"], false, true, null, true), /except a settled claim/);
  assert.doesNotMatch(readerSystem(["stealth"], false, true, null, false), /settled/);
});

await test("A settled deed is kept for a party character only, \"you\" being the hero of a party of one, and never on words that only ask.", () => {
  const text = "The fog swallows your footsteps, and none of them turn to see you move. Do you slip past the last guard?";
  const kinds = [...ALL, "settled"];
  const quote = "none of them turn to see you move";
  const kept = { kind: "settled", character: mira.id, name: "Mira", skill: "stealth", quote };
  assert.deepEqual(checkClaims([{ kind: "settled", actor: mira.id, skill: "stealth", quote }], context(text, kinds)), [kept]);
  assert.deepEqual(checkClaims([{ kind: "settled", actor: "you", skill: "stealth", quote }], context(text, kinds)), [kept], "\"you\" is the only hero");
  assert.deepEqual(checkClaims([{ kind: "settled", actor: "du", skill: "stealth", quote }], context(text, kinds)), [kept]);
  const two = { ...context(text, kinds), party: new Map([[mira.id, "Mira"], ["b2", "Brom"]]) };
  assert.deepEqual(checkClaims([{ kind: "settled", actor: "you", skill: "stealth", quote }], two), [], "with two heroes \"you\" is no one in particular");
  assert.deepEqual(checkClaims([{ kind: "settled", actor: "the guard", skill: "stealth", quote }], context(text, kinds)), []);
  assert.deepEqual(checkClaims([{ kind: "settled", actor: mira.id, skill: "stealth", quote: "Do you slip past the last guard?" }], context(text, kinds)), [], "a question settles nothing");
  assert.deepEqual(checkClaims([{ kind: "settled", actor: mira.id, skill: "attack", quote }], context(text, kinds)), [{ ...kept, skill: "attack" }], "and a blow struck out of a fight (issue 1687)");
  assert.deepEqual(checkClaims([{ kind: "settled", actor: mira.id, skill: "persuasion", quote }], context(text, kinds)), [], "only the body's own checks");
  assert.deepEqual(checkClaims([{ kind: "settled", actor: mira.id, skill: "stealth", quote }], context(text, ALL)), [], "not asked, not kept");
});

await test("Only a deed that no check able to decide it was rolled for is sent back.", async () => {
  const { uncheckedAttempts, uncheckedAttemptPrompt } = await import("../src/lib/dm/engine-boundary.ts");
  const deed = { kind: "settled", character: mira.id, name: "Mira", skill: "stealth", quote: "none of them see you" };
  const rolled = (skill, kind = "skill_check", characterId = mira.id) => ({ characterId, kind, skill });
  assert.deepEqual(uncheckedAttempts([deed], []), [deed]);
  assert.deepEqual(uncheckedAttempts([deed], [rolled("stealth")]), []);
  assert.deepEqual(uncheckedAttempts([deed], [rolled("acrobatics")]), [], "the GM's own pick of the body's checks");
  assert.deepEqual(uncheckedAttempts([deed], [rolled(null, "ability_check")]), []);
  assert.deepEqual(uncheckedAttempts([deed], [rolled("stealth", "skill_check", "b2")]), [deed], "someone else's roll decides nothing for her");
  assert.deepEqual(uncheckedAttempts([deed], [rolled(null, "initiative")]), [deed]);
  // Epic run 2027-01-01, #6: what she noticed or knew does not hide her.
  assert.deepEqual(uncheckedAttempts([deed], [rolled("perception")]), [deed]);
  assert.deepEqual(uncheckedAttempts([deed], [rolled("history")]), [deed]);
  const lie = { ...deed, skill: "deception", quote: "the mate takes her for the captain" };
  assert.deepEqual(uncheckedAttempts([lie], [rolled("stealth")]), [lie], "a sneak decides no lie");
  for (const skill of ["deception", "persuasion", "performance", "intimidation", null]) {
    assert.deepEqual(uncheckedAttempts([lie], [rolled(skill)]), [], String(skill));
  }
  // Rolled once: the disguise that passed last turn is not rolled again. A
  // sneak is: it is a new one.
  assert.deepEqual(uncheckedAttempts([lie], [], false, [rolled("deception")]), []);
  assert.deepEqual(uncheckedAttempts([deed], [], false, [rolled("stealth")]), [deed]);
  // A party that slips past together is sent back once, two deeds both.
  assert.deepEqual(uncheckedAttempts([deed, { ...deed, character: "b2", name: "Brom" }], []), [deed]);
  assert.equal(uncheckedAttempts([deed, { ...lie, character: "b2", name: "Brom" }], []).length, 2);
  assert.match(uncheckedAttemptPrompt(lie), /approach "deceive".*forgery or disguise kit.*rolled once.*nobody had a reason to doubt it/s);
});

// Issue 1315: the party told arriving somewhere with nothing moving them,
// read so the turn can send the narrator back to move_party (turn.ts,
// engine-boundary.ts unmovedArrival).
await test("An arrival is asked only when the turn can still move the party; the reader is told of it, and of the map's location, only then.", () => {
  assert.deepEqual(claimKindsFor({ ...GATE, arrival: true }), ["arrived"]);
  assert.ok(claimKindsFor({ ...GATE, guard: false, arrival: true }).includes("arrived"), "a fact the map needs, read with the outcome check off too");
  assert.ok(!claimKindsFor({ ...GATE, arrival: false }).includes("arrived"));
  assert.match(readerSystem(["stealth"], false, true, null, false, true), /"kind":"arrived"/);
  assert.doesNotMatch(readerSystem(["stealth"], false, true, null, false, false), /arrived/);
  const refs = { creatures: [], party: [], speakers: [], spent: [], location: "Der Wegweiser" };
  assert.match(renderReaderInput(["arrived"], refs, "Ihr erreicht die andere Seite."), /Map location: "Der Wegweiser"/);
  assert.doesNotMatch(renderReaderInput(["aside"], refs, "Ihr erreicht die andere Seite."), /Map location/);
});

await test("An arrival is kept unless it names the place the map already has or only asks; a place the narration leaves unnamed still counts.", () => {
  const text = "Ihr überquert die Holzbrücke und erreicht die andere Seite. Geht ihr weiter zur Weide?";
  const at = { ...context(text, [...ALL, "arrived"]), location: "Der Wegweiser" };
  const quote = "erreicht die andere Seite";
  assert.deepEqual(checkClaims([{ kind: "arrived", place: null, quote }], at), [{ kind: "arrived", place: "", quote }]);
  assert.deepEqual(checkClaims([{ kind: "arrived", place: "Weide", quote }], at), [{ kind: "arrived", place: "Weide", quote }]);
  assert.deepEqual(checkClaims([{ kind: "arrived", place: "der wegweiser", quote }], at), [], "the place the map has is no arrival");
  assert.deepEqual(checkClaims([{ kind: "arrived", place: "Weide", quote: "Geht ihr weiter zur Weide?" }], at), [], "a question moves nobody");
  assert.deepEqual(checkClaims([{ kind: "arrived", place: "Weide", quote: "ihr steht auf der Weide" }], at), [], "a quote the narration does not hold");
  assert.deepEqual(checkClaims([{ kind: "arrived", place: "Weide", quote }], { ...at, kinds: ALL }), [], "not asked, not kept");
});

// The arrival reads of a four-hero campaign played start to end (2026-12-26):
// four false alarms, each of which cost the table a correction round, and the
// three true arrivals of the same run, which must still be kept.
await test("An arrival at the map's own place, or at a place only seen or headed for, is no arrival; the run's true arrivals are kept.", () => {
  const arrival = (text, location, place, quote) => checkClaims([{ kind: "arrived", place, quote }], { ...context(text, [...ALL, "arrived"]), location });
  // The opening scene: the article made the place another place.
  const wharf = "The ferry touches the Harrowmere wharf just as the lake gives a single deep chime that no one aboard can explain.";
  assert.deepEqual(arrival(wharf, "Harrowmere wharf", "the Harrowmere wharf", wharf), []);
  assert.ok(samePlace("the wharf", "Harrowmere wharf") && samePlace("the Harrowmere wharf's far end", "Harrowmere wharf"));
  assert.ok(!samePlace("the far side", "The Undercroft") && !samePlace("the bell chamber", "Chapel Antechamber") && !samePlace("the antechamber", "Flooded Scriptorium"));
  // A room seen ahead, a room seen through a door, a boat turned toward open water.
  const ahead = "The passage opens ahead into a wider, lower chamber, and the pulse is louder there.";
  assert.deepEqual(arrival(`Tobin's palm goes flat against the black brick. ${ahead}`, "The Cut Passage", "a wider, lower chamber", ahead), []);
  const beyond = "beyond it is the bell chamber — a vault of black water standing perfectly still";
  assert.deepEqual(arrival(`The blackened bronze swings inward, and ${beyond}, and above it the drowned bell itself.`, "Chapel Antechamber", "the bell chamber", beyond), []);
  const toward = "turning the boat toward the lake's centre — toward the drowned ground where the sound rises";
  assert.deepEqual(arrival(`Corl leans on the oar, ${toward}.`, "Harrowmere wharf", "the lake's centre", toward), []);
  assert.ok(onlySeen(ahead, ahead) && !onlySeen("she reaches the far side", "she reaches the far side"));
  const led = "Grusha leads them toward the door and through it into the nave.";
  assert.ok(onlySeen(led, led) && !onlySeen(led, led, ["Grusha Ashtusk"]), "a sentence that names a hero may be their arrival: left to the reader");
  // True: a swim to the far side, a stair taken together, a crossing.
  const swim = "she reaches the far side, hauling herself onto the cut brickwork at the waterline";
  assert.equal(arrival(`Grusha kicks out hard through the black water and the rope pulls taut as ${swim}.`, "The Undercroft", "the far side", swim).length, 1);
  const stair = "the antechamber opens ahead of them: a low stone hall with dark votive niches";
  assert.equal(arrival(`The reading hall is dry, and the second stair runs from here; they take it together, and ${stair}, their candles long drowned.`, "Flooded Scriptorium", "the antechamber", stair).length, 1, "the party moves in the sentence: an arrival");
  const crossing = "the whole shape of a chapel standing drowned and upright in the middle of the lake";
  assert.equal(arrival(`The crossing is long and utterly silent, and then the boat grounds against ${crossing}.`, "Harrowmere waterfront", "the middle of the lake", crossing).length, 1);
});

await test("Only an arrival is sent back, and its correction names the place when the reader gave one.", async () => {
  const { unmovedArrival, unmovedArrivalPrompt, movedParty } = await import("../src/lib/dm/engine-boundary.ts");
  const arrival = { kind: "arrived", place: "Weide", quote: "erreicht die andere Seite" };
  assert.deepEqual(unmovedArrival([{ kind: "aside", quote: "x" }, arrival]), arrival);
  assert.equal(unmovedArrival([{ kind: "aside", quote: "x" }]), null);
  assert.match(unmovedArrivalPrompt(arrival, "Der Wegweiser"), /map still has them at Der Wegweiser/);
  assert.match(unmovedArrivalPrompt(arrival, "Der Wegweiser"), /move_party with the place's name \(Weide\)/);
  assert.doesNotMatch(unmovedArrivalPrompt({ ...arrival, place: "" }, "Der Wegweiser"), /\(\)/);
  const ran = (result) => [
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "move_party", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "c1", content: JSON.stringify(result) },
  ];
  assert.ok(movedParty(ran({ ok: true })));
  assert.ok(!movedParty(ran({ error: "move_party needs a location name.", retry: true })), "a refused move moved nobody");
  assert.ok(movedParty([], [{ name: "move_party" }]), "a move the reply sends is the map's");
  assert.ok(!movedParty([], [{ name: "record_event" }]));
});

// The same gap for the clock: a rest or hours told with nothing passing the
// time, read so the turn can send the narrator back to take_rest or
// pass_time (turn.ts, engine-boundary.ts untoldTime).
await test("A rest and hours are asked only when the turn can still pass the time, and the reader is told of them only then.", () => {
  assert.deepEqual(claimKindsFor({ ...GATE, clock: true }), ["rested", "elapsed"]);
  assert.ok(claimKindsFor({ ...GATE, guard: false, clock: true }).includes("rested"), "a fact the sheets need, read with the outcome check off too");
  assert.ok(!claimKindsFor({ ...GATE, clock: false }).includes("rested"));
  const told = readerSystem(["stealth"], false, true, null, false, false, true);
  assert.match(told, /"kind":"rested"/);
  assert.match(told, /"kind":"elapsed"/);
  assert.doesNotMatch(readerSystem(["stealth"], false, true, null, false, false, false), /rested|elapsed/);
});

await test("A rest is kept unless it only asks; hours are kept from one hour up, rounded.", () => {
  const text = "You sleep until dawn. Three hours later the ledger turns up. Half an hour passes. Do you rest here for the night?";
  const at = context(text, [...ALL, "rested", "elapsed"]);
  assert.deepEqual(checkClaims([{ kind: "rested", rest: "long", quote: "You sleep until dawn" }], at), [{ kind: "rested", rest: "long", quote: "You sleep until dawn" }]);
  assert.deepEqual(checkClaims([{ kind: "rested", rest: "long", quote: "Do you rest here for the night?" }], at), [], "a question rests nobody");
  assert.deepEqual(checkClaims([{ kind: "rested", rest: "nap", quote: "You sleep until dawn" }], at), [], "not a rest the engine knows");
  assert.deepEqual(checkClaims([{ kind: "elapsed", hours: "3", quote: "Three hours later" }], at), [{ kind: "elapsed", hours: 3, quote: "Three hours later" }]);
  assert.deepEqual(checkClaims([{ kind: "elapsed", hours: 0.5, quote: "Half an hour passes" }], at), [], "less than an hour is no correction");
  assert.deepEqual(checkClaims([{ kind: "elapsed", hours: 2.6, quote: "Three hours later" }], at), [{ kind: "elapsed", hours: 3, quote: "Three hours later" }]);
  assert.deepEqual(checkClaims([{ kind: "rested", rest: "long", quote: "You sleep until dawn" }], { ...at, kinds: ALL }), [], "not asked, not kept");
});

await test("The first rest or hours told is sent back, each names its tool, and a take that tells them loses only those sentences.", async () => {
  const { untoldTime, untoldTimePrompt, passedTime } = await import("../src/lib/dm/engine-boundary.ts");
  const { withoutUntoldTime } = await import("../src/lib/dm/claims-logic.ts");
  const rest = { kind: "rested", rest: "short", quote: "You rest an hour" };
  const hours = { kind: "elapsed", hours: 1, quote: "An hour later" };
  assert.deepEqual(untoldTime([{ kind: "aside", quote: "x" }, rest, hours]), rest);
  assert.deepEqual(untoldTime([hours]), hours);
  assert.equal(untoldTime([{ kind: "aside", quote: "x" }]), null);
  assert.match(untoldTimePrompt(rest), /call take_rest with kind short/);
  assert.match(untoldTimePrompt(hours), /lets an hour pass/);
  assert.match(untoldTimePrompt({ ...hours, hours: 6 }), /about 6 hours.*pass_time \(amount 6, unit hours\)/);
  const ran = (name, result) => [
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name, arguments: "{}" } }] },
    { role: "tool", tool_call_id: "c1", content: JSON.stringify(result) },
  ];
  assert.ok(passedTime(ran("take_rest", { ok: true })));
  assert.ok(passedTime(ran("travel", { ok: true })));
  assert.ok(!passedTime(ran("pass_time", { error: "Time only moves forward.", retry: true })), "a refused call passed no time");
  assert.ok(passedTime([], [{ name: "pass_time" }]), "time the reply passes is the clock's");
  assert.ok(!passedTime([], [{ name: "move_party" }]));
  assert.equal(withoutUntoldTime("The fire burns low. The night passes quietly. A heron calls.", [{ kind: "elapsed", hours: 8, quote: "The night passes quietly" }]), "The fire burns low. A heron calls.");
  assert.equal(withoutUntoldTime("The night passes quietly.", [{ kind: "elapsed", hours: 8, quote: "The night passes quietly" }]), "");
  assert.equal(withoutUntoldTime("Unchanged.", [{ kind: "aside", quote: "Unchanged." }]), "Unchanged.");
});

// ---- who speaks: the passages and the reader's own answers from the arc run (2026-12-26) ----

const WARD =
  "Ilvane follows with the sigil page in her hand, and her voice carries up the stair: \"It is not the bell that rings,\" she says. \"It is a ward, a binding sigil, drawn once and drawn again. The bell is not the source.\" She stops. \"It is a ward. Osseth bound something with it, and someone has been redrawing it.\"\n\nIlvane's light catches the sigil rings set into the ceiling beams. \"It is a ward,\" she says, and her voice is very steady in the dark. \"Not a haunting. Osseth bound something beneath the chapel with this ring.\"";
const SHOP =
  "Ilvane's page costs two coppers and goes into her pack.\n\nThey cross to The Last Physic and find Marla Ashcombe watching the tide-relic under Pip's coat. \"Two vials of healing draught,\" she says again, \"and tinctures for the water in your bones. The smith across the row has iron for a healer's kit.\" Her eyes go to the rear door. \"Whatever you are planning, plan it in the day.\"";
const SHORE =
  "Ilvane cuts straight to Corl, the old ferryman standing at the shore with his oars unshipped. \"It's awake,\" she says. Corl looks at her and then back at the lake. \"Three. Since the bell stopped. Two before it rang again.\" He pauses. \"All three heard it. Every one.\"";
const TABLE = new Map([
  ["corl", { kind: "npc", id: "corl", name: "Corl", gender: "Male" }],
  ["marla", { kind: "npc", id: "marla", name: "Marla Ashcombe", gender: "Female" }],
  ["ilvane", { kind: "pc", id: "ilvane", name: "Ilvane Merrow", gender: "Female" }],
  ["pip", { kind: "pc", id: "pip", name: "Pip Tansy" }],
  ["plan:np2", { kind: "npc", id: "", name: "Ferryman Corl" }],
  ["plan:np5", { kind: "npc", id: "", name: "Ilvane's mentor Maerin (deceased)" }],
]);
const speakerBase = (text) => ({ text, kinds: ["speaker"], attackRefs: new Set(), creatureRefs: new Set(), party: new Map(), leveledSpells: new Set(), normalizeSpell: (name) => name, skills: new Set(), spent: new Map(), speakers: namedSpeakers(text, TABLE) });

await test("The reader is offered only who the passage names: a hero's possessive is not the mentor named after her, and a planned name the tracked one is part of is not a second person.", () => {
  assert.deepEqual([...namedSpeakers(WARD, TABLE).keys()], ["ilvane"], "\"Ilvane's light\" names Ilvane, not \"Ilvane's mentor Maerin\"");
  assert.deepEqual([...namedSpeakers(SHOP, TABLE).keys()], ["marla", "ilvane", "pip"]);
  assert.deepEqual([...namedSpeakers(SHORE, TABLE).keys()], ["corl", "ilvane"], "\"Corl\" is the tracked Corl; \"Ferryman Corl\" is never written");
  // Written out, each is still found, and a one-word name nobody shares still stands for its owner.
  assert.ok(namedSpeakers("Ferryman Corl ships his oars.", TABLE).has("plan:np2"));
  assert.ok(namedSpeakers("Maerin wrote it down before she died.", TABLE).has("plan:np5"));
  assert.ok(namedSpeakers("Marla looks up.", TABLE).has("marla"));
});

await test("A quote several lines hold is the line that is those words, and a quote that joins the halves of a split line is both halves.", () => {
  // cap 0252: the reader's own answer, right, and dropped before.
  assert.deepEqual(
    checkClaims([{ kind: "speaker", ref: "ilvane", quote: "It is a ward", how: "plain" }], speakerBase(WARD)).map((claim) => [claim.line, claim.speaker.name]),
    [["It is a ward,", "Ilvane Merrow"]],
  );
  // cap 0207: Marla named for the two halves copied as the one sentence they are.
  const joined = "Two vials of healing draught, and tinctures for the water in your bones. The smith across the row has iron for a healer's kit.";
  assert.deepEqual(
    checkClaims([{ kind: "speaker", ref: "marla", quote: joined }], speakerBase(SHOP)).map((claim) => [claim.line, claim.speaker.name]),
    [
      ["Two vials of healing draught,", "Marla Ashcombe"],
      ["and tinctures for the water in your bones. The smith across the row has iron for a healer's kit.", "Marla Ashcombe"],
    ],
  );
  // Still nobody's: words two different lines hold with neither being them, and a join across a full stop.
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "ilvane", quote: "It is" }], speakerBase(WARD)), []);
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "corl", quote: "Three. Since the bell stopped. Two before it rang again. All three heard it. Every one." }], speakerBase(SHORE)), []);
  assert.deepEqual(checkClaims([{ kind: "speaker", ref: "plan:np2", quote: "All three heard it. Every one." }], speakerBase(SHORE)), [], "a ref the passage was not offered");
});

world.close();
finish();

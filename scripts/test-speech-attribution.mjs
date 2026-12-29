// Who is talking (docs/vtt-parity-implementation-plan.md 8.1): a quote
// the prose ties to a known person is theirs, any other stays the
// narrator's. The reading is structural in every table language; English
// alone also follows its pronouns back.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const speech = await import("../src/lib/dm/speech.ts");
const speechCards = await import("../src/lib/dm/speech-cards.ts");
const { introducedNames } = await import("../src/lib/dm/speech-prose.ts");
const { normalizeSpeaker, speakersIn, spokenLine } = speech;
// An English table: the pronouns are read (src/lib/dm/speech-prose.ts).
const attributeSpeech = (text, speakers, options = {}) => speech.attributeSpeech(text, speakers, { englishPronouns: true, ...options });

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const cast = [
  { kind: "npc", id: "n1", name: "Marla" },
  { kind: "npc", id: "n2", name: "Old Pike" },
];

test("a line its tag splits is one thing said, and a line loses the comma of its tag", () => {
  // The run's own passages (arc run 2026-12-26, F211).
  const marla = { kind: "npc", id: "n1", name: "Marla Ashcombe" };
  const corl = { kind: "npc", id: "n2", name: "Corl" };
  const shop =
    '"Two vials of healing draught," she says again, "and tinctures for the water in your bones. The smith across the row has iron for a healer\'s kit." Her eyes go to the rear door. "Whatever you are planning, plan it in the day."';
  const stored = [
    { line: "Two vials of healing draught,", speaker: marla },
    { line: "and tinctures for the water in your bones. The smith across the row has iron for a healer's kit.", speaker: marla },
    { line: "Whatever you are planning, plan it in the day.", speaker: marla },
  ];
  assert.deepEqual(speech.utterancesOf(shop, stored).map((entry) => entry.line), [
    "Two vials of healing draught, and tinctures for the water in your bones. The smith across the row has iron for a healer's kit.",
    "Whatever you are planning, plan it in the day.",
  ]);
  const boat = 'Corl ships his oars. "I\'m holding," he says. Ilvane nods. "It\'s done, then," Corl says, and spits. "So. Who speaks for the dead, then?"';
  const lines = [
    { line: "I'm holding,", speaker: corl },
    { line: "It's done, then,", speaker: corl },
    { line: "So. Who speaks for the dead, then?", speaker: corl },
  ];
  assert.deepEqual(speech.utterancesOf(boat, lines).map((entry) => entry.line), ["I'm holding", "It's done, then. So. Who speaks for the dead, then?"], "somebody else's nod parts two lines; a tag alone does not");
  // The fragments the file quoted people by (arc run 2026-12-28, #78).
  const reed = { kind: "npc", id: "n3", name: "Brother Reed" };
  const joined = (text, quotes) => speech.utterancesOf(text, quotes.map((line) => ({ line, speaker: reed }))).map((entry) => entry.line);
  assert.deepEqual(joined('"Nothing," he says. "Not since the lamp went."', ["Nothing,", "Not since the lamp went."]), ["Nothing. Not since the lamp went."]);
  assert.deepEqual(joined('"Well?" he says. "What does it cost?"', ["Well?", "What does it cost?"]), ["Well? What does it cost?"]);
  assert.deepEqual(joined('"It was mine," Reed says, very quietly. "All of it."', ["It was mine,", "All of it."]), ["It was mine. All of it."]);
  assert.deepEqual(joined('"No." Reed sets the cup down. "I will not."', ["No.", "I will not."]), ["No.", "I will not."], "an action is no tag");
  assert.deepEqual(joined('"No," he says.\n\n"I will not."', ["No,", "I will not."]), ["No", "I will not."]);
  // Two people either side of a tag, a line nobody speaks between two halves,
  // and a line of another take are each left as they are.
  const two = '"We ride at dawn," says Marla, "or not at all," Corl answers.';
  assert.deepEqual(
    speech.utterancesOf(two, [{ line: "We ride at dawn,", speaker: marla }, { line: "or not at all,", speaker: corl }]).map((entry) => `${entry.speaker.name}: ${entry.line}`),
    ["Marla Ashcombe: We ride at dawn", "Corl: or not at all"],
  );
  assert.deepEqual(speech.utterancesOf('"Sit," she says.', [{ line: "Sit,", speaker: marla }, { line: "A line of an earlier take.", speaker: marla }]).map((entry) => entry.line), ["Sit"]);
});

test("a hero's possessive is not a name of the mentor named after her, and names nobody but the hero", () => {
  // The run's roster and passages (arc run 2026-12-26, F206): the planned
  // cast member "Ilvane's mentor Maerin (deceased)" took "Ilvane's" for a
  // name of hers, and every line after "Ilvane's light..." was the dead
  // woman's.
  const table = [
    { kind: "npc", id: "n1", name: "Marla Ashcombe", gender: "Female" },
    { kind: "npc", id: "n2", name: "Hesta Ashcombe" },
    { kind: "npc", id: "", name: "Ilvane's mentor Maerin (deceased)" },
    { kind: "pc", id: "c1", name: "Ilvane Merrow", gender: "Female" },
    { kind: "pc", id: "c2", name: "Pip Tansy" },
  ];
  const who = (text) => attributeSpeech(text, table).flatMap((segment) => (segment.kind === "speech" ? [`${segment.speaker.name}: ${segment.text}`] : []));
  const ward =
    'Ilvane\'s light catches the sigil rings set into the ceiling beams. "It is a ward," she says, and her voice is very steady in the dark. "Not a haunting. Osseth bound something beneath the chapel with this ring."';
  assert.deepEqual(who(ward), ["Ilvane Merrow: It is a ward,", "Ilvane Merrow: Not a haunting. Osseth bound something beneath the chapel with this ring."]);
  const shop =
    'Ilvane\'s page costs two coppers and goes into her pack.\n\nThey cross to The Last Physic and find Marla Ashcombe watching the tide-relic under Pip\'s coat. "Two vials of healing draught," she says again, "and tinctures for the water in your bones."';
  assert.ok(who(shop).every((line) => !line.startsWith("Ilvane's mentor")), who(shop).join(" | "));
  // Named outright she still speaks: a letter read aloud, a memory.
  assert.deepEqual(who('Maerin looks up from the page. "Do not finish it," she says.'), ["Ilvane's mentor Maerin (deceased): Do not finish it,"]);
  // A particle on another's name is the same borrowing in any language.
  const french = [{ kind: "npc", id: "", name: "Le mentor d'Ilvane" }, { kind: "pc", id: "c1", name: "Ilvane Merrow" }];
  assert.deepEqual(speech.attributeSpeech("D'Ilvane, rien. « Non », dit Ilvane.", french, { englishPronouns: false }).flatMap((segment) => (segment.kind === "speech" ? [segment.speaker.name] : [])), ["Ilvane Merrow"]);
});

test("a stored line is told from one its passage could never have given: the speaker is named nowhere in it", () => {
  const maerin = { kind: "npc", id: "m", name: "Ilvane's mentor Maerin (deceased)" };
  const hesta = { kind: "npc", id: "h", name: "Hesta Ashcombe" };
  const second = { kind: "npc", id: "f", name: "Ferryman Corl" };
  const hero = { kind: "pc", id: "c1", name: "Ilvane Merrow" };
  const none = () => [];
  const shop =
    'Pip\'s silver stays with Hesta\'s counter.\n\nThey find Marla Ashcombe watching the tide-relic. "Two vials of healing draught," she says again, "and tinctures for the water in your bones." Her eyes go to the rear door. "Whatever you are planning, plan it in the day."';
  const stored = [
    { line: "Whatever you are planning, plan it in the day.", speaker: hesta },
    { line: "Two vials of healing draught,", speaker: maerin },
    { line: "and tinctures for the water in your bones.", speaker: maerin },
  ];
  assert.deepEqual(speech.unnamedSpeakerLines(shop, stored, none).map((entry) => entry.line), ["Two vials of healing draught,", "and tinctures for the water in your bones."]);
  // Named by one word of their name, by a name they go by today, or a hero: left alone.
  const shore = 'Corl looks at her. "Three. Since the bell stopped."';
  assert.deepEqual(speech.unnamedSpeakerLines(shore, [{ line: "Three. Since the bell stopped.", speaker: second }], none), []);
  assert.deepEqual(speech.unnamedSpeakerLines('The old ferryman looks up. "Three."', [{ line: "Three.", speaker: second }], none).length, 1);
  assert.deepEqual(speech.unnamedSpeakerLines('The Tallyman looks up. "Three."', [{ line: "Three.", speaker: second }], () => ["the Tallyman"]), [], "a name they answer to now");
  assert.deepEqual(speech.unnamedSpeakerLines('"It is a ward," she says.', [{ line: "It is a ward,", speaker: hero }], none), [], "only the people of the world are judged");
});

test("a name before or after a quote attributes it, within eight words", () => {
  const segments = attributeSpeech('Marla looks up. "You came back," she says. The fire pops. "Sit," says Old Pike.', cast);
  assert.deepEqual(
    segments.map((segment) => (segment.kind === "speech" ? `${segment.speaker.name}: ${segment.text}` : `prose: ${segment.text.trim()}`)),
    ["prose: Marla looks up.", "Marla: You came back,", "prose: she says. The fire pops.", "Old Pike: Sit,", "prose: says Old Pike."],
  );
});

test("a quote with no name near it stays the narrator's", () => {
  const far = `Someone in the crowd, eleven words further along the way than any name, mutters "Not again." Nine plain words then quietly follow before the name Marla appears.`;
  const segments = attributeSpeech(far, cast);
  assert.ok(segments.every((segment) => segment.kind === "prose"), "the name is more than eight words off");
  assert.deepEqual(attributeSpeech("No quotes at all.", cast), [{ kind: "prose", text: "No quotes at all." }]);
  assert.deepEqual(attributeSpeech('"Hello," says Marla.', []), [{ kind: "prose", text: '"Hello," says Marla.' }]);
});

test("one line's name never borrows into the next, and curly quotes count", () => {
  const segments = attributeSpeech('“We ride at dawn,” said Marla.\n\n“Fine.”', cast);
  const speech = segments.filter((segment) => segment.kind === "speech");
  assert.equal(speech.length, 1, "Marla's name was spent on the first line; the reply on a new paragraph stays the narrator's");
  assert.equal(speech[0].speaker.name, "Marla");
  const apart = attributeSpeech('“We ride at dawn,” said Marla. Twelve long words then pass between the speakers before anyone else says anything more. “Fine.”', cast);
  assert.equal(apart.filter((segment) => segment.kind === "speech").length, 1);
});

test("speakers are listed once, in order, and a speaker normalises", () => {
  const segments = attributeSpeech('"One," says Marla. "Two," says Old Pike. "Three," says Marla.', cast);
  assert.deepEqual(speakersIn(segments).map((speaker) => speaker.name), ["Marla", "Old Pike"]);
  assert.deepEqual(normalizeSpeaker({ kind: "npc", id: "n1", name: " Marla " }), { kind: "npc", id: "n1", name: "Marla" });
  assert.equal(normalizeSpeaker({ kind: "npc" }), null);
  assert.equal(normalizeSpeaker("x"), null);
});

// Issue 97: the prose rarely spells a name out in full.
test("a first name, a last name or an alias finds the person", () => {
  const table = [
    { kind: "npc", id: "n1", name: "Captain Marla Venn", aliases: ["the Captain"] },
    { kind: "npc", id: "n2", name: "Old Pike" },
    { kind: "pc", id: "s1", name: "Kara Brightwood" },
  ];
  const said = (text) => attributeSpeech(text, table).filter((segment) => segment.kind === "speech").map((segment) => segment.speaker.id);
  assert.deepEqual(said('"Hold the gate," says Marla.'), ["n1"]);
  assert.deepEqual(said('Venn frowns. "Not tonight."'), ["n1"]);
  assert.deepEqual(said('"Stand down," orders the Captain.'), ["n1"]);
  assert.deepEqual(said('"Aye," mutters Pike.'), ["n2"]);
  assert.deepEqual(said('"I will go first," Kara says.'), ["s1"]);
  assert.deepEqual(said('"Too old for this," someone says.'), [], "a title or an adjective is nobody's name");
  const hill = [{ kind: "npc", id: "h", name: "Tom Hill" }];
  assert.equal(attributeSpeech('"Up the hill," someone calls.', hill).filter((segment) => segment.kind === "speech").length, 0, "a word of a name only counts written as a name");
  assert.equal(attributeSpeech('"Up we go," Hill calls.', hill).filter((segment) => segment.kind === "speech").length, 1);
});

test("a short name two people share belongs to neither", () => {
  const twins = [
    { kind: "npc", id: "a", name: "Aldric Venn" },
    { kind: "npc", id: "b", name: "Marla Venn" },
  ];
  const segments = attributeSpeech('"We are agreed," says Venn. "Good," says Marla.', twins);
  assert.deepEqual(segments.filter((segment) => segment.kind === "speech").map((segment) => segment.speaker.id), ["b"]);
});

test("a line the tag splits in two stays one speaker's, a reply does not", () => {
  const split = attributeSpeech('"We ride at dawn," said Marla, "and not a moment later."', cast);
  assert.deepEqual(split.filter((segment) => segment.kind === "speech").map((segment) => segment.text), ["We ride at dawn,", "and not a moment later."]);
  const crowded = attributeSpeech('"Hold the gate," says Marla, "or we all die here." Old Pike does not look up.', cast);
  assert.deepEqual(
    crowded.filter((segment) => segment.kind === "speech").map((segment) => segment.speaker.name),
    ["Marla", "Marla"],
    "the next name along does not take the second half of her sentence",
  );
  const reply = attributeSpeech('"We ride at dawn," said Marla.\n\n"Fine."', cast);
  assert.equal(reply.filter((segment) => segment.kind === "speech").length, 1, "a line on a new paragraph may be anyone's reply");
});

// Issue 943: a new speaker takes a new paragraph, so a line that carries on
// in the same paragraph after the tag is still the speaker's, whether the tag
// opens on the name, on "he" or on the verb.
test("a line after its speaker's tag in the same paragraph stays theirs", () => {
  const table = [
    { kind: "npc", id: "t", name: "Tobin", gender: "Male" },
    { kind: "npc", id: "m", name: "Marla", gender: "Female" },
  ];
  const lines = (text) =>
    attributeSpeech(text, table)
      .filter((segment) => segment.kind === "speech")
      .map((segment) => `${segment.speaker.name}: ${segment.text.slice(0, 14)}`);
  const reported = [
    "Tobin stumbles back, his face draining of color. He doesn't scream, doesn't cry out, just stares.",
    "",
    '"You... you killed him," he whispers, his voice trembling. "He was just following orders. He didn\'t even fight back."',
  ].join("\n");
  assert.deepEqual(lines(reported), ["Tobin: You... you kil", "Tobin: He was just fo"], "the reported passage");
  assert.deepEqual(lines('"We ride at dawn," said Marla. "Fine."'), ["Marla: We ride at daw", "Marla: Fine."]);
  assert.deepEqual(lines('"We ride at dawn," Marla says. "Fine."'), ["Marla: We ride at daw", "Marla: Fine."], "as it already was");
  // The cards fold the two halves into one, the tag kept inside (issue #917).
  const cards = speechCards.cardsOf(attributeSpeech(reported, table));
  assert.deepEqual(
    cards.filter((card) => card.kind === "speech").map((card) => card.parts.map((part) => part.kind)),
    [["words", "tag", "words"]],
  );
  // What still stops it: the next line's own tag naming someone else, a
  // pronoun the speaker does not answer to, and a sentence about somebody
  // else in between.
  assert.deepEqual(lines('"We ride at dawn," said Marla. "Fine," Tobin grunts.'), ["Marla: We ride at daw", "Tobin: Fine,"]);
  assert.deepEqual(lines('"We ride at dawn," said Marla. "Fine," he grunts.'), ["Marla: We ride at daw"]);
  assert.deepEqual(lines('"We ride at dawn," said Marla. The fire pops. "Fine."'), ["Marla: We ride at daw"]);
  assert.deepEqual(lines('"We ride at dawn," said Marla. "Fine." Tobin shrugs.'), ["Marla: We ride at daw"], "an action after the line may be the speaker's");
  assert.deepEqual(
    lines('"Hold the gate," says Marla. "Aye," says Tobin. "Who?"'),
    ["Marla: Hold the gate,", "Tobin: Aye,"],
    "a paragraph that already holds two voices proves nothing about the third line",
  );
  assert.deepEqual(lines('"Hold the gate." "Aye," says Tobin. "Now?"'), ["Tobin: Aye,"], "nor does one with somebody's unattributed line in it");
});

// A name beside a line is not its speaker: the sentence before a line is
// about whoever it opens with, and a person the table does not know is
// still somebody.
const said = (text, table, options) =>
  attributeSpeech(text, table, options)
    .filter((segment) => segment.kind === "speech")
    .map((segment) => `${segment.speaker.name}: ${segment.text.slice(0, 12)}`);

const SHRINE = [
  "Sella inclines her head to Liriel, a small acknowledgment rather than a smile.",
  "",
  "“Duskleaf’s waystone. I took it because someone was altering the ward through this fragment. Leaving it there would have meant letting them finish.”",
  "",
  "She keeps her hand beside the etched stone. “I didn’t steal its light. I was trying to keep someone from turning that light against the people it protects. But taking the fragment hasn’t cleansed it—please don’t simply put it back.”",
  "",
  "Her gaze moves between you. “The shrine’s basin may show what’s been done to it. Will you help me find out?”",
].join("\n");

test("a line after 'Sella turns to Liriel' is Sella's, or nobody's when Sella is not in the cast", () => {
  const liriel = { kind: "pc", id: "s1", name: "Liriel Syn'thae" };
  assert.deepEqual(said(SHRINE, [liriel]), [], "the party member the NPC bowed to never takes her lines");
  const sella = { kind: "npc", id: "n9", name: "Sella" };
  assert.deepEqual(said(SHRINE, [liriel, sella]), ["Sella: Duskleaf’s w", "Sella: I didn’t ste", "Sella: The shrine’s"], "she and her carry on about Sella");
});

test("the subject of the sentence before a line speaks it, not the person it turns to", () => {
  assert.deepEqual(said('Marla turns to Old Pike. "We leave at dawn."', cast), ["Marla: We leave at "]);
  assert.deepEqual(said('The innkeeper turns to Marla. "We leave at dawn."', cast), [], "an unknown speaker is still not Marla");
  assert.deepEqual(said('Kaelen inclines his head. "Prudent."\n\nBrisca slips half the coin into her belt.', [{ kind: "npc", id: "k", name: "Father Kaelen" }, { kind: "pc", id: "b", name: "Brisca Hale" }]), ["Father Kaelen: Prudent."]);
});

test("a tag's pronoun is the person before it, never a name the tag mentions", () => {
  assert.deepEqual(said('Marla kneels by the fire. "Hold still," she says, glancing at Old Pike.', cast), ["Marla: Hold still,"]);
  assert.deepEqual(said('Marla looks up. "Who goes there?" a guard calls.', cast), [], "a stranger's tag is a stranger's line");
  assert.deepEqual(said('Sella turns to Marla. "Who goes there?" Marla calls out.', cast), [], "after a line that ends its sentence, no word list tells a tag from an action");
  assert.deepEqual(said('Marla looks up. "Fine," you say.', cast), [], "the players' own words are nobody's at the table");
});

test("an action after a line counts only in the line's own paragraph, and only as its subject", () => {
  assert.deepEqual(said('"Not tonight." Marla frowns.', cast), ["Marla: Not tonight."]);
  assert.deepEqual(said('"There is more trouble at the market."\n\nMarla turns to you.', cast), [], "the next paragraph's first name is not this line's speaker");
  const table = [...cast, { kind: "pc", id: "s1", name: "Lebbi" }];
  assert.deepEqual(said('A merchant approaches you, his face pale. "Please! Take this!" He thrusts a heavy pouch into Lebbi\'s hands.', table), [], "a merchant's line is not the hands he fills");
});

test("a line with someone else's name straight after it is nobody's, whoever the prose before it is about", () => {
  const common = new Set(["the", "a", "silence"]);
  assert.deepEqual(said('Marla scowls at the stranger. "Who\'s asking?" Fella says.', cast, { common }), [], "a name with no row yet, in a tag");
  assert.deepEqual(said('Marla scowls. "No." Old Pike calls out.', cast, { common }), [], "a name the table knows, the same");
  assert.deepEqual(said('Marla scowls. "No." Marla turns away.', cast, { common }), ["Marla: No."], "the same person carries on");
  assert.deepEqual(said('Marla scowls. "No." She turns away.', cast, { common }), ["Marla: No."]);
  assert.deepEqual(said('Marla scowls. "No." The door creaks.', cast, { common }), ["Marla: No."], "a word the story writes in lower case is no name");
  assert.deepEqual(said('Marla scowls. "No." Silence falls.', cast, { common }), ["Marla: No."]);
  assert.deepEqual(said('Marla scowls. "No."\n\nFella flinches.', cast, { common }), ["Marla: No."], "the next paragraph says nothing about this line");
  assert.deepEqual(said('Marla scowls at Old Pike. "Not you." "Why not?" Old Pike asks.', cast, { common })[0], "Marla: Not you.", "the words after a line run only to the next line");
  // The sentence after a line opens on its own, so a word of a longer name
  // there is that person only if the story never writes it in lower case.
  const old = new Set([...common, "old"]);
  assert.deepEqual(said('Marla scowls. "No." Old habits die hard.', cast, { common: old }), ["Marla: No."], "an adjective is not Old Pike");
  assert.deepEqual(said('Marla scowls. "No." Old Pike laughs.', cast, { common: old }), [], "his whole name still is");
  assert.deepEqual(said('"No." Old habits die hard.', cast, { common: old }), [], "a line opening its paragraph is not Old Pike's either");
  assert.deepEqual(said('"No." Old Pike laughs.', cast, { common: old }), ["Old Pike: No."], "while his own beat after it is");
});

test("a tag's pronoun is never the person the tag names as spoken to", () => {
  const bram = { kind: "npc", id: "b", name: "Bram" };
  assert.deepEqual(said('Fella glances over. "You keep poor company," he tells Bram.', [...cast, bram]), []);
  assert.deepEqual(said('Marla looks over. "You keep poor company," she tells Bram.', [...cast, bram]), ["Marla: You keep poo"]);
  assert.deepEqual(said('He tells Bram. "Run."', [...cast, bram]), [], "a sentence before a line, the same");
});

test("a pronoun only follows back past a second name when the passage says it means the first", () => {
  assert.deepEqual(said('Marla nods to Old Pike. He grins. "Fine."', cast), [], "he could be Pike");
  assert.deepEqual(said('Marla nods to Old Pike, then tucks her hair back. She waits. "Fine."', cast), [], "her hair comes after Pike is named, so it could be anyone's");
  assert.deepEqual(said('Marla sets down her cup and nods to Old Pike. She waits. "Fine."', cast), ["Marla: Fine."], "her cup is Marla's, so she is Marla");
  assert.deepEqual(said('Marla looks up. She sighs, and he shrugs. "Fine."', cast), [], "she and he both: two people");
  assert.deepEqual(said('"One," says Marla. She pauses. "Two."', cast), ["Marla: One,", "Marla: Two."], "a pronoun after the tag follows the last speaker");
});

test("a line names nobody by the words inside other lines, and runs no further than its own line", () => {
  assert.deepEqual(said('A stranger bursts in. "Marla sent me to find you." The room goes still. "Sit down."', cast), []);
  const unclosed = said('Marla says, "We go now.\n\n"Wait," says Old Pike.', cast);
  assert.deepEqual(unclosed, ["Old Pike: Wait,"], "an unclosed quote does not swallow the next paragraph");
});

test("a sentence that hands the floor to a line, an opening phrase, a possessive, a name with an accent", () => {
  assert.deepEqual(said('Old Pike watches as Marla says, "Enough."', cast), ["Marla: Enough."]);
  assert.deepEqual(said('Without looking up, Marla sets down her cup. "Enough."', cast), ["Marla: Enough."]);
  assert.deepEqual(said('"Lebbi," Marla\'s voice comes from the dark.', cast), ["Marla: Lebbi,"]);
  assert.deepEqual(said('Élodie smiles. "Welcome."', [{ kind: "npc", id: "e", name: "Élodie" }]), ["Élodie: Welcome."]);
  assert.deepEqual(said('Captain Venn frowns. "Not tonight."', [{ kind: "npc", id: "n1", name: "Captain Marla Venn" }]), ["Captain Marla Venn: Not tonight."]);
});

test("Say quotes a player's words once, and never turns their action into speech", () => {
  assert.equal(spokenLine("  Then tell us.  "), '"Then tell us."');
  assert.equal(spokenLine('"Then tell us."'), '"Then tell us."', "already quoted");
  const mixed = 'Liriel leaves the fragment untouched. "Then tell us. Which waystone did this come from?"';
  assert.equal(spokenLine(mixed), mixed, "the action stays action and the line stays a line");
  assert.equal(spokenLine("“Then tell us,” Liriel says."), "“Then tell us,” Liriel says.");
  assert.equal(spokenLine("«Allora diccelo.»"), "«Allora diccelo.»", "every language's quote marks count as already quoted");
});

// Every table language reads the same structure: the quote pairs its prose
// uses, a tag after a comma, a colon lead-in, the subject before a line and
// the action after it. Pronouns are English's alone.
const other = (text, table) =>
  speech
    .attributeSpeech(text, table, { englishPronouns: false })
    .filter((segment) => segment.kind === "speech")
    .map((segment) => `${segment.speaker.name}: ${segment.text.slice(0, 12)}`);

test("each language's quote pairs and comma tags find the speaker", () => {
  assert.deepEqual(other("«Tenete il cancello», dice Marla. «Subito», risponde il Vecchio Pike.", [cast[0], { kind: "npc", id: "n2", name: "Vecchio Pike" }]), ["Marla: Tenete il ca", "Vecchio Pike: Subito"]);
  assert.deepEqual(other("« Tenez la porte », dit Marla.", cast), ["Marla: Tenez la por"]);
  assert.deepEqual(other("„Haltet das Tor“, sagt Marla.", cast), ["Marla: Haltet das T"]);
  assert.deepEqual(other("»Hold porten«, siger Marla.", cast), ["Marla: Hold porten"]);
  assert.deepEqual(other("“Sujetad la puerta”, dice Marla.", cast), ["Marla: Sujetad la p"]);
  assert.deepEqual(other("L'oste ride. «Non stanotte.»", cast), [], "an apostrophe opens no quote, and a stranger is nobody");
  assert.deepEqual(other("Pike segna « sulla mappa. «Basta!» dice Marla.", cast), ["Marla: Basta!"], "a lone guillemet opens nothing");
});

// Audit 2026-12-06, C5: a German line opened on „ and closed with the
// keyboard's straight quote was no speech anywhere: the two straight quotes
// paired around the prose between them.
test("a German line opened on „ and closed with a straight quote is a line, and a straight quote inside a properly closed one stays inside", () => {
  const table = [cast[0], { kind: "npc", id: "n3", name: "Björn" }];
  // Read as the same passage closed on “ is, line for line.
  for (const text of [
    'Marla nickt. „Gut", sagt sie. Björn lacht laut. „Dann los."',
    '„Wer seid ihr?", fragt Marla. Björn tritt vor. „Freunde."',
    'Marla flüstert: „Leise." Björn nickt.',
    '„Wir reiten im Morgengrauen", sagt Marla.\n\n„Und die Pferde?", fragt Björn.',
  ]) {
    const typeset = text.replaceAll('"', "“");
    assert.deepEqual(speech.attributeSpeech(text, table, { englishPronouns: false }).map((segment) => segment.text.replaceAll('"', "“")), speech.attributeSpeech(typeset, table, { englishPronouns: false }).map((segment) => segment.text), text);
    assert.deepEqual(other(text, table), other(typeset, table), text);
  }
  assert.deepEqual(other('„Wer seid ihr?", fragt Marla. Björn tritt vor. „Freunde."', table), ["Marla: Wer seid ihr", "Björn: Freunde."]);
  assert.deepEqual(other('„Wir reiten im Morgengrauen", sagt Marla.\n\n„Und die Pferde?", fragt Björn.', table), ["Marla: Wir reiten i", "Björn: Und die Pfer"]);
  assert.deepEqual(other('„Gut", sagt Marla. "Na dann", sagt Björn.', table), ["Marla: Gut", "Björn: Na dann"], "beside a line in straight quotes");
  assert.deepEqual(other('„Er sagte "niemals" und ging“, sagt Marla.', table), ['Marla: Er sagte "ni'], "a quotation inside a line closed on “ is the line's own");
  assert.equal(speech.hasQuotedLine('Der Wirt nickt. „Gut."'), true);
  assert.equal(speech.hasQuotedLine("Der Wirt nickt. „Gut."), false, "a line nobody closed");
});

// Audit 2026-12-06, C8.
test("a speaker whose name the prose writes with another apostrophe or hyphen gets their line", () => {
  for (const [stored, written] of [["O'Brien", "O’Brien"], ["O’Brien", "O'Brien"], ["Vel'koz the Seer", "Vel’koz"], ["Jean-Luc", "Jean‑Luc"]]) {
    assert.deepEqual(other(`“Hold the gate,” says ${written}.`, [{ kind: "npc", id: "n9", name: stored }]), [`${stored}: Hold the gat`], `${stored} written ${written}`);
  }
});

test("the subject before a line, the action after it and a colon lead-in, in any language", () => {
  assert.deepEqual(other("Marla alza lo sguardo. «Sei tornato.»", cast), ["Marla: Sei tornato."]);
  assert.deepEqual(other("«Non stanotte.» Marla aggrotta la fronte.", cast), ["Marla: Non stanotte"]);
  assert.deepEqual(other("Pike guarda mentre Marla dice: «Basta.»", cast), ["Marla: Basta."]);
  assert.deepEqual(other("Sella si volta verso Marla. «Chi va là?»", cast), [], "the person turned to is not the speaker");
  assert.deepEqual(other("Senza alzare gli occhi, Marla posa la tazza. «Basta.»", cast), ["Marla: Basta."]);
});

test("someone else's name after a line, and a tag that opens on its verb, in any language", () => {
  assert.deepEqual(other("Marla aggrotta la fronte. «Chi va là?» Fella dice.", cast), []);
  assert.deepEqual(other("Marla aggrotta la fronte. «Chi va là?» Marla si volta.", cast), ["Marla: Chi va là?"], "the same person carries on");
  assert.deepEqual(other("Fella si volta. «Basta», dice Marla.", cast), ["Marla: Basta"]);
});

test("pronouns are followed back only at an English table", () => {
  assert.deepEqual(other("Marla alza lo sguardo. Sorride. «Siediti.»", cast), [], "Italian drops the pronoun: nothing to follow");
  assert.deepEqual(other('Marla looks up. She smiles. "Sit."', cast), [], "English prose at another table is read structurally");
  assert.deepEqual(said('Marla looks up. She smiles. "Sit."', cast), ["Marla: Sit."]);
});

test("who 'she' can mean comes from the gender field", () => {
  const table = [
    { kind: "npc", id: "n1", name: "Marla", gender: "Female" },
    { kind: "npc", id: "n2", name: "Old Pike", gender: "Male" },
  ];
  assert.deepEqual(said('"Hold still," he says. Marla kneels by the fire.', table), []);
  assert.deepEqual(said('Marla nods to Old Pike. She waits. "Fine."', table), ["Marla: Fine."], "only Marla is a she");
  assert.deepEqual(said('Marla nods to Old Pike. He grins. "Fine."', table), [], "he is not Marla");
});

test("a word of a name the story writes in lower case names nobody where it opens a sentence", () => {
  const pike = [{ kind: "npc", id: "n2", name: "Old Pike" }];
  assert.deepEqual(said('Old habits die hard. "Never again."', pike, { common: new Set(["old"]) }), []);
  assert.deepEqual(said('Old habits die hard. "Never again."', pike), ["Old Pike: Never again."], "nothing says old is a common word");
  assert.deepEqual(said('"Never again," mutters Old Pike.', pike, { common: new Set(["old"]) }), ["Old Pike: Never again,"]);
  const venn = [{ kind: "npc", id: "n1", name: "Marla Venn" }];
  assert.deepEqual(said('The captain waits. Captain Venn frowns. "Not tonight."', venn), ["Marla Venn: Not tonight."], "a title the story writes in lower case is passed over");
});

test("stored lines draw the same segments, survive a rewrite of other lines, and read back only when shaped", () => {
  const text = '"Hold the gate," says Marla. "Aye," says Old Pike. "Who?"';
  const lines = speech.linesOf(attributeSpeech(text, cast));
  assert.deepEqual(lines.map((entry) => [entry.line, entry.speaker.name]), [["Hold the gate,", "Marla"], ["Aye,", "Old Pike"]]);
  assert.deepEqual(speech.segmentsOf(text, lines), attributeSpeech(text, cast).map((segment) => (segment.kind === "speech" ? { ...segment, written: `"${segment.text}"`, speaker: speech.storedSpeaker(segment.speaker) } : segment)));
  const edited = '"Hold the gate," says Marla. "Never," says Old Pike.';
  const kept = speech.mergeLines(lines, speech.linesOf(attributeSpeech(edited, cast)));
  assert.deepEqual(speech.segmentsOf(edited, kept).filter((segment) => segment.kind === "speech").map((segment) => segment.text), ["Hold the gate,", "Never,"]);
  assert.deepEqual(speech.normalizeSpokenLines([{ line: "Hi", speaker: { kind: "pc", id: "s1", name: "Kara" } }, { line: "x", speaker: { kind: "narrator", name: "N" } }, "junk"]), [{ line: "Hi", speaker: { kind: "pc", id: "s1", name: "Kara" } }]);
  assert.equal(speech.storedSpeaker({ kind: "npc", id: "n1", name: "Marla", aliases: ["M"], gender: "Female" }).gender, undefined, "a stored line keeps who, not how they were found");
});

test("a line split by a short tag is one card with the tag inside it (issue #917)", () => {
  // As the transcript draws a message: the stored lines, then the cards.
  const people = [{ ...cast[0], gender: "Female" }, cast[1]];
  const cardsFor = (text) =>
    speechCards.cardsOf(speech.segmentsOf(text, speech.linesOf(attributeSpeech(text, people)))).map((card) =>
      card.kind === "speech" ? `${card.speaker.name}: ${card.parts.map((part) => (part.kind === "tag" ? `[${part.text}]` : part.text)).join(" ")}` : `prose: ${card.text.trim()}`,
    );
  // Model-written text: the claims reader stores both halves as Marla's
  // (src/lib/dm/claims.ts), where attributeSpeech leaves a line after a
  // full stop open.
  const stored = '"Marla," she says. "Which one."';
  const both = [{ line: "Marla,", speaker: cast[0] }, { line: "Which one.", speaker: cast[0] }];
  assert.deepEqual(speechCards.cardsOf(speech.segmentsOf(stored, both)), [
    { kind: "speech", speaker: cast[0], parts: [{ kind: "words", text: '"Marla,"' }, { kind: "tag", text: "she says." }, { kind: "words", text: '"Which one."' }] },
  ]);
  assert.deepEqual(cardsFor('"We ride at dawn," said Marla, "and not a moment later."'), ['Marla: "We ride at dawn," [said Marla,] "and not a moment later."']);
  // Another speaker between is two cards, as before.
  assert.deepEqual(cardsFor('"Hold the gate," says Marla. "Aye," says Old Pike.'), ['Marla: "Hold the gate," [says Marla.]', 'Old Pike: "Aye," [says Old Pike.]']);
  // So is a new paragraph, or a quote nobody is tied to.
  const marla = { kind: "npc", id: "n1", name: "Marla" };
  const split = (between, first = "Go,") => speechCards.cardsOf([{ kind: "speech", text: first, speaker: marla }, { kind: "prose", text: between }, { kind: "speech", text: "now.", speaker: marla }]).length;
  assert.equal(split(" she says.\n\n"), 2, "a new paragraph is a new card");
  assert.equal(split(' she says. "Why?" '), 3, "somebody else's words between");
  assert.equal(split(" she says. "), 1);
  assert.equal(split(" She folds the map, slides it across the table and waits for the rain to stop. ", "Go."), 3, "narration of its own, past a few words, stays between the cards");
});

// Issue 965: the claims reader put a stranger's line on the companion who
// spoke before it. The words around a line that tie it to someone the table
// does not list say so, with who the paragraph does name.
test("a line the prose gives to someone unlisted is a stranger's, with who its paragraph names", () => {
  const people = [{ kind: "npc", id: "t1", name: "Tobin", gender: "male" }, ...cast];
  const strangers = (text) => [...speech.unlistedSpeakerLines(text, people, { englishPronouns: true })].map(([line, named]) => [line, [...named].sort()]);
  const scene = 'Tobin stands beside you. "They\'re coming," he whispers.\n\nThe lead cultist raises a hand, his voice a low, guttural growl. "The heir. Give us the fragment, and you may live."';
  assert.deepEqual(strangers(scene), [["The heir. Give us the fragment, and you may live.", []]], "the cultist's line names nobody listed; Tobin's own line is no stranger's");
  assert.deepEqual(strangers('"Give it here," the cultist growls.'), [["Give it here,", []]], "a tag that opens on someone unlisted");
  assert.deepEqual(strangers('"Halt!" The guard bars the way.'), [["Halt!", []]], "the beat after a line that opens its paragraph");
  assert.deepEqual(strangers('Fella nods to Tobin. "Agreed."'), [["Agreed.", ["t1", "tobin"]]], "a stranger's line in a paragraph that names Tobin keeps him to hand");
  assert.deepEqual(strangers('Marla looks up. "You came back," she says.'), [], "a known subject");
  assert.deepEqual(strangers('The cultist points. "Run," Tobin hisses.'), [], "the line's own tag names a listed person");
  assert.deepEqual(strangers('"Who\'s there?"'), [], "nothing around the line says anything");
  assert.deepEqual([...speech.unlistedSpeakerLines('Le chef lève la main. « Donnez-le. »', people, { englishPronouns: false })], [], "only English prose is read for it");
});

// Issue 1027: the name set off after a few words saying who they are.
test("a name set off after a description is who the sentence is about", () => {
  const mira = [{ kind: "npc", id: "m1", name: "Captain Mira" }];
  const lines = (text) => attributeSpeech(text, mira).filter((segment) => segment.kind === "speech").map((segment) => segment.speaker.name);
  assert.deepEqual(
    lines("Across from you, a stout clerk—Captain Mira, the town’s protector—leans back. Her eyes narrow. She slides a parchment over. “Word is out.”"),
    ["Captain Mira"],
  );
  assert.deepEqual(lines("A tall woman—Captain Mira—raises her glass. “To the dead.”"), ["Captain Mira"]);
  assert.deepEqual(lines("The bartender, Captain Mira, nods. “What’ll it be?”"), ["Captain Mira"]);
  assert.deepEqual(lines("At the bar, the guard—Captain Mira’s brother—steps up. He scowls. “Move along.”"), [], "somebody's brother is not them");
  assert.deepEqual(lines("A figure—not Captain Mira—steps out of the dark. “Hello.”"), [], "the name straight after the mark, or nobody");
  assert.deepEqual(lines("A messenger, damp from the storm, approaches. “Captain Mira has heard of you,” he says."), [], "named inside the line is not speaking it");
});

// Issue 1679: a newcomer introduced inside the sentence that brings them on.
test("a name the sentence introduces is who it is about, and an object it names is not", () => {
  const people = [{ kind: "pc", id: "j", name: "Corwin" }, { kind: "npc", id: "b", name: "Osric" }];
  const lines = (text) => attributeSpeech(text, people).filter((segment) => segment.kind === "speech").map((segment) => segment.speaker.name);
  const inn =
    'Corwin\'s voice cuts through the low murmur. The innkeeper — a broad, grey-haired man named Osric who has run this place for twenty years — wipes a mug with a rag and looks at Corwin: a long moment, weighing the two swords.\n\n"Take it off my hands, you mean." He sets the mug down. "That\'s not mine to give, stranger." He nods toward the fire. "Talk to him yourself."';
  assert.deepEqual(lines(inn), ["Osric", "Osric", "Osric"]);
  assert.deepEqual(lines('A stout man named Osric wipes a mug. "Sit."'), ["Osric"]);
  assert.deepEqual(lines('The innkeeper, a woman called Osric, frowns. "Sit."'), ["Osric"]);
  assert.deepEqual(lines('The innkeeper nods to a man named Osric. "Sit."'), [], "the one nodded to is not the one speaking");
  assert.deepEqual(lines('The guard, a man named Osric\'s brother, frowns. "Sit."'), [], "somebody's brother is not them");
  assert.deepEqual(introducedNames(inn), ["Osric"]);
  assert.deepEqual(introducedNames("A sword called Dawnbringer hangs over the gate of a village named Millbrook."), [], "a thing or a place is nobody");
  assert.deepEqual(introducedNames('"I knew a man named Corl," she says.'), [], "someone a line speaks of is not on stage");
});

// French puts the comma after the closing guillemet (« Tenez la porte »,
// dit Marla): the card took the comma off the front of the prose and onto
// the end of the words, so neither the bubble ends bare nor the prose opens
// on ", dit". A comma outside English quotes moves the same way; a comma
// inside them, the usual English, leaves the cards as they were.
test("a comma after the closing quote ends the words, not the prose", () => {
  const table = [{ kind: "npc", id: "m", name: "Marla", gender: "Female" }];
  const cards = (text) => speechCards.cardsOf(speech.segmentsOf(text, speech.linesOf(attributeSpeech(text, table)))).map((card) => card.kind === "prose" ? `prose: ${card.text}` : card.parts.map((part) => `${part.kind}: ${part.text}`).join(" | "));
  assert.deepEqual(cards("« Tenez la porte », dit Marla. Le vent se lève."), ["words: « Tenez la porte » | tag: , dit Marla.", "prose:  Le vent se lève."]);
  assert.deepEqual(cards("« Tenez la porte », dit Marla, « et vite. »"), ["words: « Tenez la porte » | tag: , dit Marla, | words: « et vite. »"]);
  assert.deepEqual(cards('"Hold the gate", says Marla. The wind rises.'), ['words: "Hold the gate" | tag: , says Marla.', "prose:  The wind rises."]);
  assert.deepEqual(cards('"Hold the gate," says Marla. The wind rises.'), ['words: "Hold the gate," | tag: says Marla.', "prose:  The wind rises."]);
});

// Issue 1612: the sentence a line sits in came apart around its card, however
// it ran on: a card, a loose "says Quarion, and she draws...", and a second
// card for the same speaker.
test("a card holds whole sentences, with the quotation marks that tell the words from the narration", () => {
  const people = [{ kind: "npc", id: "m", name: "Marla", gender: "Female" }, { kind: "npc", id: "p", name: "Old Pike" }, { kind: "pc", id: "q", name: "Quarion", gender: "Female" }];
  const cards = (text) =>
    speechCards.cardsOf(speech.segmentsOf(text, speech.linesOf(attributeSpeech(text, people, { common: new Set(["the"]), englishPronouns: true })))).map((card) =>
      card.kind === "prose" ? card.text.trim() : [card.speaker.name, ...card.parts.map((part) => part.text)],
    );
  assert.deepEqual(
    cards('"Then neither door need go unwatched," says Quarion, and she draws two neat arrows that close on Iarno\'s rooms from either end. "Your party goes in by the cistern."'),
    [["Quarion", '"Then neither door need go unwatched,"', "says Quarion, and she draws two neat arrows that close on Iarno's rooms from either end.", '"Your party goes in by the cistern."']],
    "the reporter's passage is one card",
  );
  assert.deepEqual(cards('The rain falls. Old Pike mutters, "Fools." The fire pops.'), ["The rain falls.", ["Old Pike", "Old Pike mutters,", '"Fools."'], "The fire pops."], "the words that lead into a line are its sentence too");
  assert.deepEqual(cards('Marla frowns. "Not tonight." The door shuts.'), ["Marla frowns.", ["Marla", "Not tonight."], "The door shuts."], "a line that is its own sentence is a card of words alone");
  // No word is lost or said twice, whatever the shape.
  const letters = (text) => text.replace(/[^\p{L}\p{N}]/gu, "");
  for (const text of [
    '"Aye," says Old Pike, as Marla mutters, "Fools."',
    '"Go," says Marla, and the voice behind her adds "never" before the door shuts.',
    '"We ride," Marla says.\n\n"Next."\n\nMarla smiles. "Fine."',
    '"Hold!" Marla looks up. "Now."',
  ]) {
    assert.equal(letters(cards(text).map((card) => (Array.isArray(card) ? card.slice(1).join(" ") : card)).join(" ")), letters(text), text);
  }
});

// Issue 1095: Captain Mira's first line of a scene was hers and her second
// was nobody's, with a sentence about the ledger she hands over between her
// action and her words. The reporter's passage.
test("a sentence about a thing between a person's action and their line is read past, at an English table", () => {
  const table = [
    { kind: "npc", id: "mira", name: "Captain Mira" },
    { kind: "npc", id: "pike", name: "Old Pike" },
    { kind: "pc", id: "jason", name: "Jason" },
  ];
  const who = (text, options) =>
    attributeSpeech(text, table, options)
      .filter((segment) => segment.kind === "speech")
      .map((segment) => segment.speaker.id);
  const scene =
    'Mira pulls a heavy blanket tighter around her shoulders, her eyes hardening as she looks out at the ruins. "Alive. That\'s all that matters anymore."\n\n' +
    'She steps forward and presses a soot-stained ledger into your hands. It\'s charred at the edges but legible. "It lists who they sold to. Names, dates, prices."';
  assert.deepEqual(who(scene), ["mira", "mira"]);
  assert.deepEqual(who('Mira lifts the lantern. It is nearly out of oil. "Stay close."'), ["mira"]);
  assert.deepEqual(who('Mira sets the box down. It was sealed with wax. "Open it."'), ["mira"]);
  // Somebody the table has no name for is still somebody: the sentence about
  // their box brings nobody else's face to their line.
  assert.deepEqual(who('The stranger sets a box down. It\'s locked. "Not for sale."'), []);
  // "It" that does something may be a creature, and so may "it" doing something now.
  assert.deepEqual(who('Mira watches the imp. It grins. "Mine."'), []);
  assert.deepEqual(who('Mira watches the imp. It\'s grinning. "Mine."'), []);
  assert.deepEqual(who('Mira watches the imp. It is circling her. "Mine."'), []);
  // The pronouns are English's own: another table reads the sentence as it did.
  assert.deepEqual(who(scene, { englishPronouns: false }), ["mira"]);
});

console.log(`test-speech-attribution: ${passed} passed`);

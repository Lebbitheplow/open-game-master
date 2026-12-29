// What a player's words let the AI do with their character's turn
// (src/lib/dm/player-word-logic.ts): a hold keeps them where they stand,
// words from before the fight declare a turn only when they name something
// done in it, a line that only asks declares nothing, and a Hand card always
// declares. The 0.34.0 report: "hold still", said before the AI opened a
// fight, walked Kara 30 feet through two opportunity attacks.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { englishHold, englishActs, englishDeclines, heldOff, heldOffRefusal, onlyAsks, onlyAsksOrListens, onlyAsked, onlySpoke, spokenDeedRefusal, askedSwayRefusal, readPlayerWord, unaskedRefusal, heldRefusal } = await import("../src/lib/dm/player-word-logic.ts");
const { parseWordReading } = await import("../src/lib/dm/player-word-read.ts");

const FIGHT = "2026-11-08T12:00:00.000Z";
const line = (content, at = "2026-11-08T12:00:01.000Z", card = null) => ({ content, createdAt: at, card });
const before = (content) => line(content, "2026-11-08T11:59:59.000Z");
const word = (lines, options = {}) => readPlayerWord(lines, { fightStartedAt: FIGHT, english: true, names: ["Goblin", "Fire Bolt"], read: null, ...options });

// ---- holds ----

for (const text of [
  "hold still",
  "Hold still.",
  "I hold my ground.",
  "Kara stays put and watches the hatch.",
  "I stand perfectly still",
  "I don't move.",
  "We wait.",
  "I keep still and listen",
  "I stay where I am",
  "I hold position",
  "I freeze",
]) {
  assert.ok(englishHold(text), `a hold: ${text}`);
}
for (const text of [
  "I cast Hold Person on the goblin",
  "I hold the door shut",
  "I don't hold still, I charge",
  "Wait, can I see it?",
  "I move up and attack",
  "I stand up from prone",
]) {
  assert.equal(englishHold(text), null, `not a hold: ${text}`);
}

// ---- acts and questions ----

assert.equal(englishActs("I swing at it", []), true);
assert.equal(englishActs("Fire Bolt at the goblin", ["Fire Bolt"]), true);
assert.equal(englishActs("hold still", ["Goblin"]), false);
assert.equal(englishActs("I listen at the hatch", []), false);
assert.equal(onlyAsks("What do I see?"), true);
assert.equal(onlyAsks("Is it still there? How far?"), true);
assert.equal(onlyAsks("¿Sigue ahí el goblin？"), true);
assert.equal(onlyAsks("I attack. Does it hit?"), false);
assert.equal(onlyAsks("I attack"), false);
// A quoted question with the words that say who asks it, and a question
// asked indirectly, only ask (0.34.1 report: a companion asked about the
// road got a Persuasion check).
for (const text of [
  '"Do you know this place?" I ask Corin.',
  'I ask Corin, "Do you know this place?"',
  '"Corin," I ask, "do you trust him?"',
  '"Is it far?" I ask, looking at the map.',
  "I ask Corin what he thinks of the plan.",
  "I ask the guard about the missing caravan.",
  "Kara quietly asks Mira whether she slept.",
]) {
  assert.equal(onlyAsks(text), true, text);
}
// Asking for something done, a second act, a bare tag, or no question at
// all is more than a question.
for (const text of [
  "I ask him to open the gate.",
  "I ask for help.",
  "I ask.",
  "I ask Corin what he thinks and then I grab the map.",
  '"Will you come with us?" I ask, and I press the coin into her hand.',
  "I try to convince her to lower the price.",
  '"Lower the price, or we walk."',
]) {
  assert.equal(onlyAsks(text), false, text);
}
// Every line must only ask, and a Hand card is an act; no line is not a
// question.
assert.equal(onlyAsked([{ content: "Do you know the road?", card: null }, { content: "Is it safe?", card: null }], true), true);
assert.equal(onlyAsked([{ content: "Do you know the road?", card: null }, { content: "Come with us, Corin.", card: null }], true), false);
assert.equal(onlyAsked([{ content: "Is it safe?", card: "help" }], true), false);
assert.equal(onlyAsked([], true), false);
// At a table in another language only the question mark is read.
assert.equal(onlyAsked([{ content: "¿Conoces este camino?", card: null }], false), true);
assert.equal(onlyAsks('"Is it far?" I ask Corin.', false), false);
// Hearing someone out sways no one either (issue #896: 'I sit and say, "I'm
// all ears."' got a Persuasion check toward the one talking). Only the sway
// guard reads it: in a fight a listener has still not named their turn.
for (const text of [
  'I sit and say, "I\'m all ears."',
  "I sit and say, \u201cI\u2019m all ears.\u201d",
  "I sit and say, 'I'm all ears.'",
  "I'm all ears.",
  "Go on.",
  '"Go on, Borin," I say.',
  "Go on, then.",
  "Please, go on.",
  "I lean back and listen.",
  'I nod. "Tell me more."',
  "Kara settles in and listens closely.",
  "I'm listening. What happened to the travelers?",
  // The ways a table writes it beyond "I listen to him".
  "I listen to her story.",
  "I sit quietly and listen to what she has to say.",
  "Kara listens to Borin.",
  "I sit down and listen to the old man.",
  "I listen carefully to the captain.",
  "I just listen.",
  "I hear him out.",
  "I'll hear you out.",
  "I let him talk.",
  "I let her finish.",
  "I keep quiet and listen.",
  "I stay quiet and let him speak.",
  "I say nothing and listen.",
  "I wait for him to finish.",
  "I nod along.",
  "I lean in to listen.",
  "I motion for him to go on.",
  "I gesture for her to continue.",
  "Alright, go on.",
  "Sure, go ahead.",
  "Okay, I'm listening.",
  "Okay. Go on.",
]) {
  assert.equal(onlyAsksOrListens(text), true, text);
  assert.equal(onlyAsked([{ content: text, card: null }], true), true, text);
}
assert.equal(onlyAsks("I'm all ears."), false, "the fight-turn reader keeps questions only");
for (const text of [
  "I sit down.",
  "I nod.",
  "Go on, give me the key.",
  "Go on, confess.",
  "I'm all ears, but you pay us first.",
  "Tell me more, or I break your arm.",
  "I sit and tell him he will pay us double.",
  "I lean in and say, \"Fifty is an insult. Make it a hundred.\"",
  "I'm all ears. Now lower the price.",
  "Go on, and lower the price.",
  // Listening and then pressing, or listening as an order, is an attempt.
  "I listen to her story and then tell her she's lying.",
  "I listen, then offer him ten gold.",
  "I tell him to listen to me.",
  "Listen, we can pay you double.",
  "Listen to me, Borin. You owe us.",
  "You listen to me.",
  "You sit down and listen.",
  "I hear him out, then threaten him.",
  "I let him talk, then call him a liar.",
  "I'm listening, but make it quick or we walk.",
  "Listen here, you little rat.",
  "I listen to her, and convince her to come with us.",
  "I listen to the guard and then bribe him.",
  "Keep talking and I'll cut your tongue out.",
  "Okay. Fifty, and not a copper more.",
  "Sure.",
]) {
  assert.equal(onlyAsksOrListens(text), false, text);
}
// Another language reads the question mark and a short list of words that
// hear someone out (audit 2026-12-06, B9: "Continúa." read as no listening,
// and the Persuasion roll went through).
assert.equal(onlyAsksOrListens("Continúa.", false), true, "another language hears someone out by its own short list");
assert.equal(onlyAsksOrListens("Sigo adelante.", false), false, "another language reads nothing else as listening");
assert.equal(onlyAsksOrListens("I listen to her story.", false), false, "the English words are read at an English table only");
assert.match(askedSwayRefusal("Kara"), /^Kara's player only asked a question or listened, .*nothing was rolled\. Answer in character/);

// A greeting, a thank-you, and words that say the asker is not doing it yet
// or only wants to know leave a question only asking (issue 1320: they read
// as acts, and Persuasion rolled for an attendant who admits whoever asks).
for (const text of [
  '"Good afternoon. May we go in and look at the first painting? We are not going in just yet, we only want to know if we may."',
  "Hello! Can we come in?",
  "Thank you, Ilse. Is the hall open today?",
  "Excuse me, sir. Where is the first painting?",
  "Hello there. Do you know the road?",
  "May we enter? Not yet, we're just asking.",
  "Could we go inside? We won't go in yet.",
  "Is the gallery open? I'd just like to know.",
  "Good morning, Ilse! Good morning. Is it far?",
]) {
  assert.equal(onlyAsksOrListens(text), true, text);
  assert.equal(onlyAsked([{ content: text, card: null }], true), true, text);
}
for (const text of [
  "Good afternoon.",
  "Good afternoon. Let us in now.",
  "Hello. We go in.",
  "May we go in? We are not going in yet, but we will force the door if you refuse.",
  "Thanks, now open the door.",
  "Please, open the door.",
  "Not yet. I draw my sword.",
  "Can we come in? We only want to know if you'll open it, or we break it down.",
  "Thank you, Ilse. Give me the key.",
]) {
  assert.equal(onlyAsksOrListens(text), false, text);
}
for (const text of [
  "„Guten Tag. Dürfen wir hinein und uns das erste Bild ansehen? Wir gehen aber noch nicht hinein.“",
  "Danke, Frau Varn. Ist die Galerie heute offen?",
  "Wir wollen nur wissen, ob wir dürfen. Dürfen wir rein?",
  "Bonjour, madame. Pouvons-nous entrer ? Nous n'entrons pas encore.",
  "Merci. Où est le premier tableau ? Je demande juste.",
  "¡Hola! ¿Podemos entrar? Todavía no entramos, solo queremos saber si podemos.",
  "Gracias, señora. ¿Dónde está el cuadro? No entramos todavía.",
]) {
  assert.equal(onlyAsksOrListens(text, false), true, text);
}
for (const text of [
  "Guten Tag. Wir gehen hinein.",
  "Danke. Und jetzt gib mir den Schlüssel.",
  "Noch nicht. Ich ziehe mein Schwert.",
  "Bonjour. Nous entrons.",
  "Merci, maintenant ouvrez la porte.",
  "Hola. Entramos.",
  "Todavía no, pero te vamos a obligar.",
]) {
  assert.equal(onlyAsksOrListens(text, false), false, text);
}
assert.equal(onlyAsksOrListens("Good afternoon. Is it far?", false), false, "the English courtesies are read at an English table only");
assert.equal(onlyAsks("Good afternoon. Is it far?"), false, "the fight-turn reader keeps questions only");
// Lines that only ask or greet, one of which says they are not going yet,
// hold the party where it stands (heldOff, issue 1320).
const said = (...texts) => texts.map((content) => ({ content, card: null }));
assert.equal(heldOff(said('"Good afternoon. May we go in? We are not going in just yet, we only want to know if we may."'), true), true);
assert.equal(heldOff(said("May we go in?", "Not yet."), true), true, "one line asks, another holds off");
assert.equal(heldOff(said("We are not going in yet."), true), true);
assert.equal(heldOff(said("„Dürfen wir hinein? Wir gehen aber noch nicht hinein.“"), false), true);
assert.equal(heldOff(said("¿Podemos entrar? Todavía no entramos."), false), true);
assert.equal(heldOff(said("May we go in?"), true), false, "a plain question for leave says nothing of waiting");
assert.equal(heldOff(said("Good afternoon. May we go in?"), true), false);
assert.equal(heldOff(said("Not yet.", "We go in."), true), false, "a line that goes is a choice made");
assert.equal(heldOff(said("We are not going in yet, but Bram picks the lock."), true), false);
assert.equal(heldOff([{ content: "Not yet.", card: "help" }], true), false, "a Hand card is a choice made");
assert.equal(heldOff([], true), false);
assert.equal(heldOffRefusal(["Kara", "Brom"]), "Kara and Brom's players said they are not going yet, so the party did not move. Answer where the party stands, and do not narrate them arriving: they go when a player says so.");

// ---- the reading ----

// The report: "hold still" before the fight began is no fight turn.
const report = word([before("hold still")]);
assert.deepEqual([report.declares, report.holds, report.why], [false, true, "before_fight"]);
assert.match(unaskedRefusal("Kara", report), /spoke before this fight began and named nothing Kara does in it/);

// Words from before the fight that name an attack do declare it.
const charge = word([before("I charge the goblin!")]);
assert.deepEqual([charge.declares, charge.holds], [true, false]);
// A foe of the fight or a spell on the sheet, named, is an action too.
assert.equal(word([before("Fire Bolt, now.")]).declares, true);
// A remark about the scene is not.
assert.deepEqual([word([before("I peer at the hatch.")]).declares, word([before("I peer at the hatch.")]).why], [false, "before_fight"]);

// In the fight, any line still declares, as before: the turn's own words.
assert.equal(word([line("I take the Dodge action.")]).declares, true);
assert.equal(word([line("Second Wind!")]).declares, true);
// A question only asks.
const asked = word([line("Is the goblin still on the stairs?")]);
assert.deepEqual([asked.declares, asked.why], [false, "asked"]);
assert.match(unaskedRefusal("Kara", asked), /only asked a question/);
// Unless it names the action it wants.
assert.equal(word([line("Can I attack the goblin?")]).declares, true);
for (const text of ["Can I attack it?", "Could I shove him off the ledge?", "May I use my bonus action for Second Wind?", "Can I move to the door and attack the goblin?", "So can I attack it?", "Let me attack it, yes?", "I'd like to attack the goblin, can I?", "I want to shove him, is that allowed?"]) {
  assert.equal(word([line(text)]).declares, true, text);
}
// A question that weighs, or asks how the rules work, declares nothing though
// it names an action (audit 2026-12-06, B10: "Should I attack the goblin or
// go for the wolf?" walked the token, "Does Second Wind use my bonus action?"
// spent it, and "Do I still have my move this turn?" let end_turn end the
// turn).
for (const text of [
  "Should I attack the goblin or go for the wolf?",
  "What happens if I attack the goblin, does the wolf get a free hit on me?",
  "Does Second Wind use my bonus action?",
  "How much would Second Wind heal?",
  "Do I still have my move this turn?",
  "Would I hit him more easily if I shove him first?",
  "Would Fire Bolt reach him?",
  "Should I use Fire Bolt or save it?",
  "What would it cost to cast that?",
  "Is anyone hurt? Should I heal?",
  "Can I attack the goblin or the wolf?",
  "What happens if I attack, can I still move?",
  "How far can I move this turn?",
]) {
  const read = word([line(text)]);
  assert.deepEqual([read.declares, read.why], [false, "asked"], text);
}
// A pure hold in the fight declares nothing, and ends nothing either: the
// player still owns the turn (PR 1292), so the AI asks rather than ends it.
const still = word([line("I hold still.")]);
assert.deepEqual([still.declares, still.holds, still.why], [false, true, "held"]);
assert.match(unaskedRefusal("Kara", still), /Ask what Kara does next or whether they want to end their turn\. Keep it open until the player ends it\./);
// A hold with an action declares the action and still holds.
const ground = word([line("I hold my ground and swing at anything that comes close.")]);
assert.deepEqual([ground.declares, ground.holds], [true, true]);
assert.match(heldRefusal("Kara", ground.holdQuote), /^Kara's player said Kara stays where they are \("hold my ground"\), so the server will not walk them\. Nothing was spent\./);

// ---- an action turned down (issue 761) ----

// The words of the 0.34.1 play-test that ended a turn through the model's
// end_turn, and the borderline ones: they only say what is not done.
for (const text of [
  "I won't attack again.",
  "Don't attack again this turn. I keep my shield up.",
  "I keep my hands ready but don't attack again this turn.",
  "Bryn won't attack again this turn.",
  "Bryn doesn't attack again this turn.",
  "No more attacks from me.",
  "Don't attack again.",
  "I won't cast anything else this turn.",
  "Not casting anything else.",
  "I won't make another attack on the goblin.",
  "Don't attack again. Don't end my turn yet.",
]) {
  assert.equal(englishActs(text, ["Goblin", "Fire Bolt"]), false, `acts: ${text}`);
  assert.equal(englishDeclines(text), true, `declines: ${text}`);
  const read = word([line(text)]);
  assert.deepEqual([read.spoke, read.declares, read.why], [true, false, "declined"], text);
}
assert.equal(
  unaskedRefusal("Kara", { why: "declined" }),
  "Kara's player only said what Kara will not do; they did not end the turn. Nothing was spent and the turn stays open. Ask them whether Kara moves, uses a bonus action, or ends the turn, and wait for their answer.",
);
// Something else asked for beside it is still the player's word.
for (const text of [
  "I won't attack again, I step back 10 feet.",
  "Don't attack again, cast Fire Bolt instead.",
  "No more attacks but I Dash to the door.",
  "I'm ready to attack the moment it moves.",
  "I ready my crossbow.",
  "I attack the goblin again.",
]) {
  assert.equal(englishActs(text, ["Goblin", "Fire Bolt"]), true, `acts: ${text}`);
  assert.equal(word([line(text)]).declares, true, text);
}
// An end in their own words ends the turn as before.
for (const text of ["I won't attack again, I end my turn.", "No more attacks. That's my turn."]) {
  assert.equal(word([line(text)]).declares, true, text);
}
// A hold that also turns an attack down is a hold: the turn may pass on it.
const noMore = word([line("I hold my ground, no more attacks.")]);
assert.deepEqual([noMore.declares, noMore.holds, noMore.why], [false, true, "held"]);
// Words before the fight that turn an attack down name nothing done in it.
assert.deepEqual([word([before("We won't attack the goblin.")]).declares, word([before("We won't attack the goblin.")]).why], [false, "before_fight"]);
// The negation reaches only its own verb: a new subject or a "when", "if" or
// "let" between them starts another thought, and what follows is an act.
for (const text of ["I never miss when I attack.", "Not him I attack the archer.", "I don't think I can hit it from here, so I shove it.", "I can't let them hit Corin!"]) {
  assert.equal(englishDeclines(text), false, `declines: ${text}`);
  assert.equal(word([line(text)]).declares, true, text);
}
// A question with a negation in it only asks: it says nothing of what is not
// done, and a question about someone else's attack asks nothing of the turn.
for (const text of ["Don't you attack?", "Won't he attack us first?", '"Why don\'t they attack?" I ask Corin.']) {
  const read = word([line(text)]);
  assert.deepEqual([read.declares, read.why], [false, "asked"], text);
}
// Asking someone else not to attack, or turning the attack down to talk, is
// no act of the character's: the turn stays open.
for (const text of ["I ask Corin not to attack.", "I won't attack, I ask him what he wants."]) {
  assert.deepEqual([word([line(text)]).declares, word([line(text)]).why], [false, "declined"], text);
}
// A thing of the character's or of the scene named beside the turned-down
// attack is not a spell cast or a foe attacked, even when the sheet has a
// spell of that name or the fight a foe: "keep my shield up" with Shield
// prepared ended the turn as an act.
for (const text of ["Don't attack again this turn. I keep my shield up.", "I won't attack again, the goblin has had enough."]) {
  const read = word([line(text)], { names: ["Goblin", "Shield", "Fire Bolt"] });
  assert.deepEqual([read.declares, read.why], [false, "declined"], text);
}
// A spell named as the thing to do still is one.
assert.equal(word([line("No more attacks. Fire Bolt on the archer.")]).declares, true);
// The short ways a turn is closed close it beside a turned-down attack.
for (const text of ["No more attacks, I'm done.", "I don’t attack again. That’s all.", "I won't attack again, that’s my turn."]) {
  assert.equal(word([line(text)]).declares, true, text);
}

// A Hand card always declares.
assert.equal(word([line("I attack the goblin.", undefined, "attack")]).declares, true);
// Nothing said is silence.
assert.deepEqual([word([]).spoke, word([]).why], [false, "silent"]);
// The silent refusal keeps its words.
assert.equal(
  unaskedRefusal("Kara", { why: "silent" }),
  "Kara has not acted: their player hasn't declared an action this turn. Nothing was spent. Don't narrate an attempt; wait for them to say what Kara does, or narrate the moment and stop.",
);

// ---- another language ----

const spanish = (lines, read) => word(lines, { english: false, read });
// The reading decides.
assert.deepEqual([spanish([before("me quedo quieta")], { acts: false, holds: true }).declares, spanish([before("me quedo quieta")], { acts: false, holds: true }).holds], [false, true]);
assert.equal(spanish([before("ataco al goblin")], { acts: true, holds: false }).declares, true);
assert.equal(spanish([line("me quedo y corto con la espada")], { acts: true, holds: true }).holds, true);
// Without a reading, a line in the fight counts as it always did, and words
// from before it wait for the player.
assert.equal(spanish([line("ataco al goblin")], null).declares, true);
assert.deepEqual([spanish([before("ataco al goblin")], null).declares, spanish([before("ataco al goblin")], null).why], [false, "before_fight"]);
assert.equal(spanish([line("¿Qué veo?")], null).declares, false);
// An action turned down reads the same in every language: "no vuelvo a
// atacar" ended the turn at a Spanish table as an act until the reader said
// so (issue 761).
const noMas = spanish([line("No vuelvo a atacar.")], { acts: false, holds: false, declines: true });
assert.deepEqual([noMas.declares, noMas.why], [false, "declined"]);
assert.equal(spanish([line("No vuelvo a atacar, retrocedo.")], { acts: true, holds: false, declines: true }).declares, true);
assert.deepEqual([spanish([before("No ataco al goblin.")], { acts: false, holds: false, declines: true }).why], ["before_fight"]);
assert.equal(spanish([line("Me quedo quieta, no ataco más.")], { acts: false, holds: true, declines: true }).why, "held");
// An end in their own words still ends it, whether or not the reader also
// called it an act.
assert.equal(spanish([line("No vuelvo a atacar, termino mi turno.")], { acts: false, holds: false, declines: true, ends: true }).declares, true);

// PR 1264: the lines the word reader is asked about before a deed's check.
// A line that is all speech, in any language's marks, is one; a deed typed
// beside the words, a Hand card, or English's own first person is not, and
// neither is a question that asks for the check by name.
const spoke = (content, english = false, card = null) => onlySpoke([{ content, card }], english, "athletics");
assert.equal(spoke('"habt ihr ne idee wie wir da hoch kommen ich hab nen seil aber ..."'), true);
assert.equal(spoke("„Wie kommen wir da hoch?“"), true);
assert.equal(spoke("«On monte comment ?»"), true);
assert.equal(spoke("Ich klettere am Seil hinauf."), false, "a typed deed");
assert.equal(spoke('Liriel verlässt den Stein. "Dann sag es uns."'), false, "a deed beside the line");
assert.equal(spoke('"Wir klettern."', false, "action"), false, "a Hand card");
assert.equal(spoke('"I climb up the rope."', true), false, "English's first person is the deed");
assert.equal(spoke('"anyone got an idea how we get up there"', true), true);
assert.equal(spoke('"Can I roll Athletics to climb it?"', true), false, "a check asked for by name");
assert.equal(onlySpoke([], false), false);
assert.equal(onlySpoke([{ content: '"Und jetzt?"', card: null }, { content: "Ich klettere hinauf.", card: null }], false), false, "one player's deed is the table's choice");
assert.match(spokenDeedRefusal(["Arin"]), /^Arin's player only spoke in character/);
assert.match(spokenDeedRefusal(["Arin", "Borin"]), /^Arin and Borin's players only spoke in character/);

assert.deepEqual(parseWordReading('{"acts":false,"holds":true}'), { acts: false, holds: true, declines: false, ends: false, looks: false });
assert.deepEqual(parseWordReading('Sure: {"acts": true, "holds": false} done'), { acts: true, holds: false, declines: false, ends: false, looks: false });
assert.deepEqual(parseWordReading('{"acts":false,"holds":false,"declines":true,"ends":true}'), { acts: false, holds: false, declines: true, ends: true, looks: false });
assert.equal(parseWordReading('{"acts":"yes"}'), null);
assert.equal(parseWordReading("no json"), null);

// A player's own words that end the turn, the only thing besides End turn
// that ends a turn a player plays (PR 1292): German, French and Spanish
// read by their plain phrasings, a question, a negation in the phrase's own
// clause, or a condition before it keeping the turn open. Words with no word
// of a turn's end at all only declare what the character does, and end
// nothing (false): Qwen as the reader read "Kara greift Kaelen mit dem
// Holzschwert an." as the end of Kara's turn and the foes went (play-test
// 2026-12-18), as English's issue 966. Anything else is left to the reader
// (null).
const { turnEndInWords } = await import("../src/lib/dm/turn-end-words-logic.ts");
const { englishEndsTurn } = await import("../src/lib/dm/claims-logic.ts");
for (const [language, text, ends] of [
  ["german", "Ich beende meinen Zug.", true],
  ["german", "Mein Zug ist vorbei.", true],
  ["german", "Ich schlage mit dem Langschwert zu. Dann beende ich meinen Zug.", true],
  ["german", "Ich greife nicht mehr an, ich beende meinen Zug.", true],
  ["german", "Ich möchte meinen Zug beenden.", true],
  ["german", "Das war's.", true],
  ["german", "Ich beende meinen Zug noch nicht.", false],
  ["german", "Beende ich meinen Zug?", false],
  ["german", "Wenn ich treffe, beende ich meinen Zug.", false],
  ["german", "Bevor ich meinen Zug beende, trinke ich einen Trank.", false],
  ["german", "Ich greife den Goblin an.", false],
  ["german", "Kara greift Kaelen mit dem Holzschwert an.", false],
  ["german", "Ich wirke Heilende Hände auf Bram und gehe zur Tür.", false],
  ["german", "Weiter zum Goblin.", null],
  ["german", "Ich bin durch mit meinem Zug.", null],
  // Other plain ways to be done are left to the reader, never kept open.
  ["german", "Das ist alles.", null],
  ["german", "Das wär's.", null],
  ["french", "Je termine mon tour.", true],
  ["french", "J'attaque le gobelin, puis je termine mon tour.", true],
  ["french", "Je n'attaque plus, je termine mon tour.", true],
  ["french", "J'ai fini.", true],
  ["french", "C'est tout pour moi.", true],
  ["french", "Je ne termine pas encore mon tour.", false],
  ["french", "Si je touche, je termine mon tour.", false],
  ["french", "Je termine mon tour ?", false],
  ["french", "J'attaque le gobelin.", false],
  ["french", "Au suivant.", null],
  ["french", "C'est bon pour moi.", null],
  ["spanish", "Termino mi turno.", true],
  ["spanish", "Ataco al goblin y termino mi turno.", true],
  ["spanish", "No ataco más, termino mi turno.", true],
  ["spanish", "Eso es todo.", true],
  ["spanish", "No termino mi turno todavía.", false],
  ["spanish", "¿Termino mi turno?", false],
  ["spanish", "Si acierto, termino mi turno.", false],
  ["spanish", "Ataco al goblin.", false],
  ["spanish", "Listo, siguiente.", null],
  ["spanish", "Ya está.", null],
  ["spanish", "Hecho.", null],
  ["english", "I end my turn.", null],
]) {
  assert.equal(turnEndInWords(text, language), ends, `${language}: ${text}`);
}
// In English, a player who speaks of their character by name ends it too,
// and "that is all" as "that's all" does.
for (const [text, ends] of [
  ["Vyrrath is done.", true],
  ["Tamsin stabs the goblin, and that is all.", true],
  ["Vyrrath is done for.", false],
  ["Vyrrath isn't done.", false],
]) {
  assert.equal(englishEndsTurn(text, ["Vyrrath Stormclaw", "Vyrrath", "Tamsin"]), ends, text);
}

console.log("test-player-word-logic: ok");

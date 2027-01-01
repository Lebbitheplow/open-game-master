// What proves that a thing in the plan has happened. A full four-hero
// campaign (2026-12-28) had a tower ticked off that nobody had reached, a
// building's inside credited from its yard, and a saga closed on the line
// that put its last choice to the players, with their four answers in the
// posts after it. The judges only named numbers. They now give the words
// that show it, and the server looks them up. The run's own steps, lines and
// places are the fixtures: the claims that were wrong must fall, and the
// ones that were right must stand.
import assert from "node:assert/strict";
import { choicesInARow, exchangesIn, findQuote, objectiveUnproven, openChoice, parseClaims, parseShown, stepUnproven } from "../src/lib/dm/story-evidence-logic.ts";
import { shouldCloseChapter } from "../src/lib/dm/chapter-logic.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const gm = (seq, content) => ({ seq, who: "GM", content });
const player = (seq, content) => ({ seq, who: "Player", content });
const record = (parts = {}) => ({ play: [], places: [], people: [], held: [], beaten: [], fights: [], since: "2026-12-28T10", language: "english", ...parts });
const place = (name, ...within) => ({ names: [name], within });

// ---- the run's lines ---------------------------------------------------------------------
const ROAD = "The road runs on under a sky that does not move, and ahead, two days off yet, the Tower of the Second Lamp stands up out of the flats with no light in it.";
const YARD = "Three days of glass, three days of Ibbeth's survey notes, and on the morning of the fourth day the tower rises out of the haze, dark and silent, the Third Lamp, and the garrison yard around it is full of light, of smoke, of soldiers' fire, of life the party did not expect.";
const PATRON = "Her patron speaks for the first time in hours, in a voice like a ledger closing: one word. *Page.* Then nothing, ever again while the pillar burns.";
const LATTICE = "The lit seam runs along the road here and dips *into* the building's floor, and the glass walls around that dip have grown over it, not melted but grown, pale organic lattice fanning from the floor seam up the walls.";
const TRACKS = "Ode sends Ledger up through a crack in the ridge's crown and sees through the imp's eyes the fused-glass terraces under a sky the colour of old brass, the night-walker tracks that pointed east converging here, no fleeing in them, no panic, only standing.";
const OFFER =
  "The silence that follows is the loudest thing in the Convergence.\n\nAbove, at the threshold, the night-walkers have turned their heads, all facing the same way.\n\nThe Curator lies unconscious and stable. The choice is still on the table: the binding as it was, the binding broken, or the fourth way the seed has been showing all along. It is the party's word now.";
const FOURTH_WAY = '"Not the jar and not the hammer. The fourth way. Let it out through the seed, a season at a time, and let the Waste grow back into whatever it wants to be. That\'s my choice, and it\'s my family\'s garden."';
const SUNG = "Ode signs and tears her counterpart. One by one the seven arches go from white to green, the seed's light running down every lamp-line at once, and the fourth of them goes green last.";
const CHOICE = { kind: "narrative", text: "The choice is made: keep the binding, break it, or find the fourth way the seed has been showing all along", beat: "The party must choose the Waste's future at the Convergence." };

test("a reply is read as claims with their words, in any shape a model gives them", () => {
  assert.deepEqual(parseClaims('[{"step": 2, "quote": "the words"}]', 3), [{ at: 1, quote: "the words" }]);
  assert.deepEqual(parseClaims('```json\n[{"step":"1","evidence":"a"},{"number":3,"quote":" b "}]\n```', 3), [{ at: 0, quote: "a" }, { at: 2, quote: "b" }]);
  assert.deepEqual(parseClaims('{"steps": [{"step": 1, "quote": "a"}]}', 3), [{ at: 0, quote: "a" }]);
  assert.deepEqual(parseClaims('{"done": [2]}', 3), [{ at: 1, quote: "" }]);
  assert.deepEqual(parseClaims('{"2": "the words"}', 3), [{ at: 1, quote: "the words" }]);
  assert.deepEqual(parseClaims('{"step": 2, "quote": "one alone"}', 3), [{ at: 1, quote: "one alone" }]);
  assert.deepEqual(parseClaims("[1, 3]", 3), [{ at: 0, quote: "" }, { at: 2, quote: "" }], "bare numbers are claims with no words");
  assert.deepEqual(parseClaims("2, 3", 3), [{ at: 1, quote: "" }, { at: 2, quote: "" }]);
  // The run's judge thought aloud and then answered.
  assert.deepEqual(parseClaims('Step 1 is [maybe] done.\n[{"step": 1, "quote": "x"}] on reflection:\n[{"step": 2, "quote": "says \\"[yes]\\" here"}]', 3), [{ at: 1, quote: 'says "[yes]" here' }]);
  assert.deepEqual(parseClaims('[{"step":1,"quote":""},{"step":1,"quote":"with words"}]', 3), [{ at: 0, quote: "with words" }]);
  for (const nothing of ["[]", "none", "", "Steps 2 and 3 happened.", "I count 2 of the 3 soldiers standing.", "[7, 0]", '{"steps": "all"}']) {
    assert.deepEqual(parseClaims(nothing, 3), [], nothing);
  }
  assert.equal(parseShown('YES: "Her patron speaks"'), '"Her patron speaks"');
  assert.equal(parseShown("**YES** the walls have grown"), "the walls have grown");
  assert.equal(parseShown("YES"), null, "a yes with nothing to show for it is a no");
  assert.equal(parseShown("NO"), null);
  assert.equal(parseShown("Yesterday the party left"), null);
});

test("speech copied into a claim with its quotation marks unescaped does not lose the answer", () => {
  assert.deepEqual(parseClaims('[{"step": 1, "quote": "The bell falls."}, {"step": 2, "quote": "Mira says "Then go" and hands it over"}]', 3), [{ at: 0, quote: "The bell falls." }, { at: 1, quote: 'Mira says "Then go" and hands it over' }]);
  assert.deepEqual(parseClaims('[{"step": 2, "quote": ""Then go," she says, "and take the lamp.""}]', 3), [{ at: 1, quote: '"Then go," she says, "and take the lamp."' }]);
});

test("a step that is a verb and a one-word place, or a person to speak with, is done where the record shows it", () => {
  const quoted = (language, text, name, line) => stepUnproven({ kind: "place", text }, line, record({ language, places: [place(name)], play: [gm(1, line), player(2, "I look around.")] }));
  assert.equal(quoted("english", "Reach Oakhollow", "Oakhollow", "The party walks into Oakhollow at dusk and the gate shuts behind them."), null);
  assert.equal(quoted("english", "Enter the Undercroft", "The Undercroft", "Stone steps go down and the undercroft smells of wax and old rain."), null);
  assert.equal(quoted("french", "Atteindre Valmont", "Valmont", "Les héros entrent dans Valmont à la nuit tombée."), null);
  assert.equal(quoted("german", "Brisk erreichen", "Brisk", "Die Gruppe betritt Brisk bei Einbruch der Nacht."), null);
  assert.notEqual(quoted("english", "Cellar of Oakhollow", "Oakhollow", "The party walks into Oakhollow at dusk and the gate shuts behind them."), null, "a part of the place is not the place");
  assert.notEqual(quoted("english", "Reach Oakhollow", "The Mill", "Ahead, Oakhollow shows its lights across the valley, a day off yet."), null, "nor is a place seen from afar");

  const line = 'Garrick sets the mug down and leans in. "They rang it the night the ferry went under," he tells them.';
  for (const people of [[], [{ names: ["Garrick"], met: "", heard: "1" }], [{ names: ["Garrick"], met: "1", heard: "1" }]]) {
    const step = { kind: "npc", text: "Speak with Garrick", beat: "The party learns why the chapel fell silent." };
    assert.equal(stepUnproven(step, line, record({ people, play: [gm(1, line), player(2, "I nod.")] })), null, JSON.stringify(people));
  }
});

test("a quote is found however its marks were copied, and never when it is made up", () => {
  const play = [gm(10, PATRON), player(11, "Ode writes the word down."), gm(12, YARD)];
  assert.equal(findQuote("Her patron speaks for the first time in hours", play).line.seq, 10);
  assert.equal(findQuote("“in a voice like a ledger closing: one word. Page.”", play).line.seq, 10, "emphasis and quotation marks aside");
  assert.equal(findQuote("Her patron speaks for the first time ... while the pillar burns", play).line.seq, 10, "with the middle left out");
  assert.equal(findQuote("the tower rises out of the haze, dark and quiet, the Third Lamp, and the garrison yard around it is full of light", play).line.seq, 12, "with one word miscopied");
  assert.equal(findQuote("Her patron tells her to go faster", play), null);
  assert.equal(findQuote("the tower", play), null, "too little to say anything");
  assert.equal(findQuote("", play), null);
});

test("a place counts when the party's record has it there, not when it is seen from the road", () => {
  const seen = record({ play: [gm(20, ROAD), player(21, "I ride on."), gm(22, "The wind combs the glass flat.")], places: [place("The Glass Waste"), place("The Dusk-Road Yard", "Veydra")] });
  const tower = { kind: "place", text: "Tower of the Second Lamp" };
  assert.equal(stepUnproven(tower, "the Tower of the Second Lamp stands up out of the flats with no light in it", seen), "not there");
  // The party at the tower's foot is at the tower.
  assert.equal(stepUnproven(tower, "", record({ places: [place("The Foot of the Second Lamp", "The Tower of the Second Lamp")] })), null);
  assert.equal(stepUnproven({ kind: "place", text: "The Tower of the Fourth Lamp rises from the glass flats, lamp still burning" }, "", record({ places: [place("The Tower of the Fourth Lamp")] })), null);
  assert.equal(stepUnproven({ kind: "place", text: "The Third Lamp garrison yard, dark tower looming, signs of organized resistance" }, "", record({ places: [place("The Third Lamp's Garrison Yard", "The Third Lamp")] })), null);
  // From the yard, the inside is still to come, whatever line is given for it.
  const inside = { kind: "place", text: "The Third Lamp interior, jars opened, lamp-niche gutted, dismantling tools everywhere", beat: "Inside the darkened tower, the party finds Ibbeth's dismantling in progress." };
  const yard = record({ play: [gm(30, YARD), player(31, "I dismount.")], places: [place("The Third Lamp's Garrison Yard", "The Third Lamp")] });
  assert.equal(stepUnproven(inside, "the tower rises out of the haze, dark and silent, the Third Lamp", yard), "not there");
  const entered = gm(32, "The door gives, and the interior opens up in front of them: jars standing open on every step, the lamp-niche gutted.");
  assert.equal(stepUnproven(inside, "the interior opens up in front of them: jars standing open on every step", { ...yard, play: [...yard.play, entered] }), null, "told of the inside, from a place that is part of it, it counts");
});

test("where a person runs the table out loud, with no map and no posts, their telling is the record", () => {
  const steps = [
    [{ kind: "place", text: "Reach Oakhollow" }, "You come down into Oakhollow as the lamps are lit"],
    [{ kind: "narrative", text: "The mayor hands over the ledger" }, "the mayor gives you the ledger with both hands"],
  ];
  const play = [gm(40, "You come down into Oakhollow as the lamps are lit."), gm(41, "At last the mayor gives you the ledger with both hands."), gm(42, "Outside, the rain has stopped.")];
  for (const [step, quote] of steps) {
    assert.equal(stepUnproven(step, quote, record({ play, spoken: true })), null, step.text);
    assert.notEqual(stepUnproven(step, quote, record({ play })), null, "the server's GM moves the party and is answered");
  }
  assert.equal(stepUnproven(steps[0][0], "", record({ play, spoken: true })), "not there", "never without a line");
  assert.equal(stepUnproven(steps[1][0], steps[1][1], record({ play: play.slice(0, 2), spoken: true })), "not answered", "nor on the line just told");
});

test("a person, a thing and a foe are proved by the engine's own record, or by the line that tells it", () => {
  const talk = { kind: "npc", text: "Captain Ibbeth, dismantling the tower" };
  const people = [{ names: ["Ibbeth", "Captain Ibbeth"], met: "2026-12-28T11", heard: "2026-12-28T09" }];
  assert.equal(stepUnproven(talk, "", record({ people })), null, "met in this act");
  assert.equal(stepUnproven(talk, "", record({ people, since: "2026-12-28T12" })), "no quote", "met in an earlier act, she has to be met again");
  assert.equal(stepUnproven(talk, "the captain will be there", record({ people: [{ names: ["Ibbeth"], met: "", heard: "" }] })), "not met");
  const offered = record({ play: [gm(40, "Ibbeth stops where the lines cross, a captain with her tower behind her, and looks at Sarnivax.")], people, since: "2026-12-28T12" });
  assert.equal(stepUnproven(talk, "Ibbeth stops where the lines cross, a captain with her tower behind her", offered), null);

  assert.equal(stepUnproven({ kind: "item", text: "Maerin's journal recovered from the scriptorium" }, "", record({ held: ["Maerin's journal", "Rope"] })), null);
  assert.equal(stepUnproven({ kind: "item", text: "Maerin's journal recovered from the scriptorium" }, "", record({ held: ["Rope"] })), "no quote");
  assert.equal(stepUnproven({ kind: "fight", text: "Converted garrison soldiers, those who chose Ibbeth's cause" }, "", record({ beaten: ["Converted Garrison Soldier 3"] })), null, "a foe's own number is no part of its name");
  assert.equal(stepUnproven({ kind: "fight", text: "The Curator's Warden rises from the channel floor" }, "", record({ beaten: ["Waste Shadow 2"] })), "no quote");
  assert.equal(stepUnproven({ kind: "fight", text: "The Curator's Warden rises from the channel floor" }, "", record({ beaten: ["The Curator's Warden"] })), null);
});

test("what happened early is still credited, from anywhere in the act", () => {
  const play = [gm(10, PATRON), player(11, "Ode closes the book."), gm(20, LATTICE), player(21, "I follow the light."), gm(30, TRACKS), player(31, "We go down."), gm(32, "The passage runs east.")];
  const told = [
    ["Ode's patron finally speaks for the first time in hours, a single word that confirms the connection.", "Her patron speaks for the first time in hours, in a voice like a ledger closing: one word."],
    ["Wren's seed has grown through the waystation floor, fusing glass walls into organic lattice that pulses with the channel", "the glass walls around that dip have grown over it, not melted but grown, pale organic lattice"],
    ["Night-walker tracks converge eastward with no fleeing, only standing and facing the same direction", "the night-walker tracks that pointed east converging here, no fleeing in them, no panic, only standing"],
  ];
  for (const [text, quote] of told) {
    assert.equal(stepUnproven({ kind: "narrative", text }, quote, record({ play })), null, text);
  }
  assert.equal(stepUnproven({ kind: "narrative", text: told[0][0] }, told[2][1], record({ play })), "about something else", "a real line about another thing proves nothing");
});

test("a choice put to the players is not made until they have made it", () => {
  const quote = "The choice is still on the table: the binding as it was, the binding broken, or the fourth way the seed has been showing all along.";
  const put = [player(4500, "I strike."), gm(4523, OFFER)];
  assert.equal(stepUnproven(CHOICE, quote, record({ play: put })), "not answered", "the line that offers it, with no question mark in it");
  const answered = [...put, player(4601, FOURTH_WAY)];
  assert.equal(stepUnproven(CHOICE, "The fourth way. Let it out through the seed, a season at a time", record({ play: answered })), "only wanted", "said, and not yet told");
  assert.equal(stepUnproven(CHOICE, "The fourth way. Let it out through the seed, a season at a time", record({ play: answered, answering: true })), null, "the GM reporting it now is the answer");
  assert.equal(stepUnproven(CHOICE, "The fourth way. Let it out through the seed, a season at a time", record({ play: [...answered, gm(4624, SUNG)] })), null);
  // Act 3's choice, made in the players' own words.
  const made = { kind: "narrative", text: "The party's choice made: stop her, follow her, or carve their own path through the binding", beat: "The party must decide whether to stop Ibbeth's dismantling, help her finish it, or find a third way." };
  const spoken = [gm(10, "Ibbeth holds out her bandaged hand, empty."), player(11, '"You are right about the Compact and wrong about the cost, Ibbeth. I will not serve your cause. I am going to the Convergence to hear what the binding says for itself, and you are coming with me."')];
  assert.equal(stepUnproven(made, "I am going to the Convergence to hear what the binding says for itself", record({ play: spoken, answering: true })), null);
  // Asked, not told.
  const asks = [gm(10, "Would Hessa Thorn tell them about the binding if they asked her by the pillar?"), player(11, "I ask her.")];
  assert.equal(stepUnproven({ kind: "narrative", text: "The party hears Hessa's account of the binding" }, "Would Hessa Thorn tell them about the binding if they asked her", record({ play: asks })), "only asked");
  // A player saying they will is not the thing done.
  assert.equal(stepUnproven({ kind: "fight", text: "The Curator's Warden" }, "I attack the Curator's Warden with my quarterstaff", record({ play: [player(1, "I attack the Curator's Warden with my quarterstaff"), gm(2, "The Warden turns.")] })), "only wanted");
});

test("a quest's objective is held to the same words, and to the place it names", () => {
  const objective = "Investigate the darkened Tower of the Third Lamp, the one Sarnivax served beside";
  const play = [gm(10, "The Third Lamp went dark six days ago, Aldric says, and the tower has sent no rider since."), player(11, "Then we go."), gm(12, "Good.")];
  assert.equal(objectiveUnproven(objective, "The Third Lamp went dark six days ago", record({ play }), ["Tower of the Third Lamp"]), "not there");
  assert.equal(objectiveUnproven(objective, "The Third Lamp went dark six days ago", record({ play }), []), null);
  // The run's three false ticks: nothing in the play says so.
  const jars = "Get thirty living caravan members out of glass jars before the bindings holding them fail";
  assert.equal(objectiveUnproven(jars, "", record({ play }), []), "no quote");
  assert.equal(objectiveUnproven(jars, "All thirty caravan members step out of their jars", record({ play }), []), "not in the play");
  const plea = [gm(20, "Thirty people in glass jars, and the bindings are going. How do you mean to get a caravan's worth of living members out?")];
  assert.equal(objectiveUnproven(jars, "How do you mean to get a caravan's worth of living members out?", record({ play: plea }), []), "only asked");
});

test("a question that names a choice is open; the one that ends every reply is not", () => {
  const heroes = ["Isk", "Ode Marrash", "Sarnivax", "Wren Halloway"];
  const named = "The light is going. Do they push the last hour to the tower now, or camp again on the flats?";
  assert.equal(openChoice(named, heroes, "english"), "Do they push the last hour to the tower now, or camp again on the flats?");
  for (const stock of ["The fire burns low. What do you do?", "What does he do?", "The door is open. Isk, Ode, Sarnivax?", "It is the party's word now.", ""]) {
    assert.equal(openChoice(stock, heroes, "english"), null, stock);
  }
  assert.equal(choicesInARow([named, named, "The door shuts."], heroes, "english"), 2);
  assert.equal(choicesInARow(["The door shuts.", named], heroes, "english"), 0);
  assert.equal(choicesInARow([named, named, named], heroes, "english"), 3, "a GM who asks every time does not hold the story open for good: the caller stops at two");
  assert.ok(openChoice("La lumière baisse. Poussent-ils jusqu'à la tour cette nuit, ou campent-ils sur les plaines de verre ?", heroes, "french"), "in the table's language");
});

test("a chapter is as long as its rounds, whatever the size of the party", () => {
  const rounds = (players, count) => Array.from({ length: count }, () => [...Array(players).fill("player"), "dm"]).flat();
  assert.equal(exchangesIn(rounds(4, 3)), 3);
  assert.equal(exchangesIn(rounds(1, 8)), 8);
  assert.equal(exchangesIn(["dm", "dm", "player", "player"]), 0, "an opening, and posts nobody has answered");
  const limits = { min: 16, max: 120, beatsRequired: 2 };
  assert.equal(shouldCloseChapter(20, 2, false, { ...limits, length: 8 }), false, "twenty lines from four heroes are four rounds: no chapter yet");
  assert.equal(shouldCloseChapter(40, 2, false, { ...limits, length: 16 }), true);
  assert.equal(shouldCloseChapter(120, 0, false, { ...limits, length: 6 }), true, "the cap counts lines");
  assert.equal(shouldCloseChapter(16, 2, false, limits), true);
});

console.log(`test-story-evidence: ${passed} tests passed`);

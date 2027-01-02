// A hero who strikes first (src/lib/dm/first-strike-logic.ts): which lines of
// a player declare a blow at somebody standing there, and, the larger half,
// which do not. What this finds may send the narrator back to start_encounter,
// and a fight nobody asked for is worse than one that waits a line. Then the
// turn itself: the note before the story, the one correction after it, and
// everything that leaves the reply alone. No model is called.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { declaredStrike, foesIn, gearNotCarried, mayStrike, ruledOut, strikeNote, unopenedStrikePrompt } = await import("../src/lib/dm/first-strike-logic.ts");
const { HEROES, OPENING_CASES, PLACEMENT_CASES } = await import("./lib/placement-cases.mjs");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const YARD = "Two guards stand by the gate with their spears grounded. The captain comes on guard two paces from you.";
const DUEL = "The ring of lanterns closes behind you. The captain comes on guard two paces from you.";
const read = (line, passage = YARD, more = {}) => declaredStrike(line, { passage, name: "Bram", friends: ["Bram", "Cora Vane", "Ash"], ...more });
const strikes = (line, passage, more) => assert.ok(read(line, passage, more), `not read as a strike: ${line}`);
const leaves = (line, passage, more) => assert.equal(read(line, passage, more), null, `read as a strike: ${line}`);

test("The fight stories the scorer plays are read as strikes, and their targets by the passage's own word.", () => {
  const found = [...OPENING_CASES, ...PLACEMENT_CASES].map((entry) => {
    const [who, line] = entry.story.at(-1);
    return [entry.id, declaredStrike(line, { passage: entry.story.filter(([by]) => by === "GM").at(-1)?.[1] ?? "", name: who, friends: HEROES })];
  });
  const of = new Map(found);
  for (const [id, target] of [["duel", "captain"], ["crypt-ghouls", "ghouls"], ["noticed-ambush", "goblins"], ["f-forest-from-town", "bugbears"], ["knife-behind", "bodyguard"], ["trapdoor", "bandits"], ["f-assassin", "assassin"], ["sleeping-camp", "chief"]]) {
    assert.equal(of.get(id)?.target, target, id);
  }
  // Drawing on somebody is a threat until the blow is said.
  assert.equal(of.get("hide-old"), null);
  // Most of the English ones, so a change that empties the reader shows here.
  assert.ok(found.filter(([, strike]) => strike).length >= 60, `${found.filter(([, strike]) => strike).length} read`);
});

test("A blow said in the present at somebody there is a strike.", () => {
  for (const line of [
    "I attack the captain.",
    "I lunge.",
    "I raise my shield and attack.",
    "Bram swings his axe and hits the nearest guard.",
    "I step forward, draw my sword and strike the captain.",
    "\"Enough talk.\" I punch him.",
    "I'll attack the one on the left!",
    "I shoot an arrow at the captain.",
    "I throw my dagger at the second guard.",
    "I drive my knife into the captain's throat.",
    "We charge them.",
    "I want to attack the captain.",
  ]) {
    strikes(line);
  }
});

test("A sneak attack is a strike, however the player puts it.", () => {
  const CAMP = "Two bandits crouch by a small fire, their backs to the treeline. One of them is counting coins.";
  for (const line of [
    "I sneak attack the bandit.",
    "I try to sneak attack one of the bandits.",
    "I use sneak attack on the bandit.",
    "I'm using sneak attack on the one counting coins.",
    "I make a sneak attack on the nearest bandit.",
    "I want to start with a sneak attack.",
    "I creep up on them and sneak attack.",
    "I attempt a sneak attack with my dagger.",
    "I do a sneak attack against the bandit with my shortbow.",
    "I surprise attack the bandits.",
    "Bram uses sneak attack on the bandit.",
    "I make an attack with my axe.",
    "Sneak attack!",
    "Sneak attack on the bandit with my dagger!",
  ]) {
    strikes(line, CAMP);
  }
  for (const line of [
    "Can I sneak attack the bandit?",
    "I think about a sneak attack on the bandit.",
    "If he turns, I sneak attack him.",
    "Sneak attack when he turns.",
    "Sneak attack damage is 2d6.",
    "I prepare a sneak attack on the bandits.",
    "I don't sneak attack the bandit.",
    "We keep watch for a sneak attack.",
    "I warn Cora of a sneak attack.",
    "I sneak past the bandits.",
    "I use the attack as a distraction.",
    "I make a deal with the bandit.",
  ]) {
    leaves(line, CAMP);
  }
  // Somebody has to be there for it.
  leaves("Sneak attack!", "The road bends through the pines. Smoke rises somewhere ahead.");
  // The correction sends them in unseen, and nobody who said nothing of it.
  assert.match(unopenedStrikePrompt("Bram", { quote: "I sneak attack the bandit.", target: "bandits" }), /unseen \["Bram"\]/);
  assert.doesNotMatch(unopenedStrikePrompt("Bram", { quote: "I attack the bandit.", target: "bandits" }), /unseen/);
  for (const [line, language] of [["Ich mache einen Schleichangriff auf den Räuber.", "german"], ["Hago un ataque furtivo al bandido.", "spanish"], ["Faço um ataque furtivo.", "portuguese"], ["Ik doe een sluipaanval.", "dutch"], ["Jag gör en smygattack.", "swedish"]]) {
    assert.ok(mayStrike(line, language), line);
  }
});

test("Threats, drawn weapons and aim taken without loosing open nothing.", () => {
  for (const line of [
    "I draw my sword.",
    "I draw my sword and point it at the captain.",
    "I draw on the guards.",
    "I level my crossbow at the captain. \"Not another step.\"",
    "I aim my bow at the captain but hold the shot.",
    "I nock an arrow and aim at the guard.",
    "I threaten to stab the captain.",
    "\"I'll kill you if you touch her.\"",
    "\"I attack first and ask later,\" I tell the captain.",
    "I raise my fists and glare at the captain.",
    "I put my hand on my axe.",
    "I tell the captain I will strike him down.",
    "I pretend to swing at the captain.",
  ]) {
    leaves(line);
  }
});

test("Questions, conditions, plans and second thoughts open nothing.", () => {
  for (const line of [
    "Can I attack the captain?",
    "Could I hit both guards with one swing?",
    "What happens if I attack the captain?",
    "Should we charge them?",
    "If he moves, I stab him.",
    "If it reaches for anyone, I hit it.",
    "I attack the captain if he reaches for his sword.",
    "I wait until the captain turns, then stab him.",
    "When the door opens I shoot the first one through.",
    "I am ready to strike the first thing that comes through.",
    "I do not attack the captain.",
    "I don't shoot him.",
    "I stop Ash before she can hit the captain.",
    "Later tonight, when they sleep, I kill the captain.",
    "I think about whether to attack the captain.",
    "I plan to attack the guards tomorrow.",
    "I would attack him, but the guards are too many.",
    "I tell Cora to shoot the captain.",
    "I watch the guards and keep my axe low.",
  ]) {
    leaves(line);
  }
});

test("Play, practice and the hunt open nothing.", () => {
  for (const line of [
    "I spar with the captain and swing at his shield.",
    "I hit the practice dummy.",
    "I playfully punch the guard on the arm.",
    "I arm wrestle the captain.",
    "I throw a snowball at the guard.",
  ]) {
    leaves(line);
  }
  leaves("I swing at him.", "The captain hands you a wooden sword. \"We spar until one of us is touched,\" the captain says, and salutes.");
  leaves("I shoot the deer.", "A deer lifts its head among the birches.");
  leaves("I shoot a rabbit for supper.", "Rain drips from the birches. Two hunters share your fire.");
  leaves("I hunt the wolves for their pelts.", "Wolves howl, far off.");
});

test("Doors, ropes, furniture and the anchor are no foe.", () => {
  for (const line of [
    "I attack the door with my axe.",
    "I kick the door in.",
    "I hit the lock with my hammer.",
    "I strike a match and light the lantern.",
    "I cut the rope.",
    "I strike the gong.",
    "I fire the beacon.",
    "I charge down the stairs.",
    "I swing my legs over the wall and drop down.",
    "I shoot the lock off the gate.",
    "I cut the captain's purse.",
    "I hit the anchor again and again until it is in pieces.",
    "I throw the rope to the captain.",
    "I throw my cloak over the captain.",
    "I cast Light on my shield.",
    "I strike up a conversation with the captain.",
    "I strike a bargain with the guards.",
  ]) {
    leaves(line);
  }
});

test("Words of a blow that are none open nothing.", () => {
  for (const line of [
    "I throw a glance at the captain.",
    "I cast an eye at the guards.",
    "I fling an insult at the captain.",
    "I throw a coin at the captain's feet.",
    "I cast Charm Person at the captain.",
    "I charge the captain for the repairs.",
    "I charge the guards two silver each.",
    "I hit on the captain.",
    "I hit the captain with a question.",
    "I hit the captain up for a drink.",
    "I rush the wounded guard to the healer.",
    "I cut the hanged man down.",
    "I cut the captain off before he can finish.",
    "I kill the captain with kindness.",
    "I fight back tears.",
    "I fight my way to the bar.",
    "I fight with the captain about the bill.",
    "I shoot back, \"You wish.\"",
    "I shoot the captain a look.",
    "I strike a pose.",
    "I swing by the captain's tent.",
    "I kick back and watch the guards.",
  ]) {
    leaves(line);
  }
  for (const line of ["I shoot back.", "I cast Fire Bolt at the captain.", "I throw a punch at the captain.", "I cut the captain down with my axe."]) {
    strikes(line);
  }
});

test("The past, quoted speech and lines out of character open nothing.", () => {
  for (const line of [
    "I attacked the captain last night.",
    "I hit a guard yesterday and they threw me out.",
    "I remember the time I struck the captain.",
    "\"I stab the captain and we run,\" Cora whispers. I shake my head.",
    "“I shoot the captain,” I joke.",
    "(ooc) I attack the captain, right?",
    "(I attack the captain next turn)",
    "[ooc] I hit the guard",
    "// I attack",
  ]) {
    leaves(line);
  }
});

test("A friend, somebody gone and an empty room are nobody to fight.", () => {
  leaves("I attack Cora.");
  leaves("I hit Ash on the shoulder.");
  leaves("I attack.", "The hall is empty. Dust lies on the long table.");
  leaves("I shoot the rider.", "A rider waits at the ford. Then the rider is gone.");
  leaves("I attack the goblin.", "The goblin lies dead at your feet.");
  // Words of a creature that stand for something else.
  assert.deepEqual([...foesIn("The hound is the size of a wolf. The shadow of the yew bears down on you like a giant.", { friends: [] }).values()], ["hound"]);
  assert.deepEqual([...foesIn("The captain counts to three and comes on guard.", { friends: [] }).values()], ["captain"]);
  assert.deepEqual([...foesIn("\"The king sends a dragon,\" says the herald.", { friends: [] }).values()], ["herald"]);
});

test("Real lines of two played campaigns that opened nothing at the table open nothing here.", () => {
  const passage = "The drowned thing waits under the black water. A soldier stands at the yard gate. Something heavy drags closer.";
  for (const line of [
    "I run back past Tally to the third wagon, ki humming in my wrists, and put myself between the nearest shadow and the pack-beasts. If it reaches for anyone, I hit it.",
    "Isk watches the drover-shape, not the jar, and is ready to put himself between it and Ode if it moves (Ready: strike if it attacks).",
    "\"And if you were planning to shoot the captain, do it after she has answered my questions. Please.\"",
    "I throw my grey coat over Hessa and Captain Ibbeth and lie down under the edge of it.",
    "I lift the loose flagstone and drop into the drain to see where it goes.",
    "Grusha lets Pip get ten paces ahead, then follows with the axe low. If something comes at him she charges.",
    "Pip snuffs the lamp, climbs up behind the shelves by the door with his shortbow and hides, ready to shoot whatever comes through. (Stealth to hide)",
    "\"Something heavy, dragging, coming this way. Behind the desk, Vesh.\" I step to the side of the doorway with my greataxe raised, to hit it as it crosses the threshold.",
    "Pip grabs the lamp oil and gets ready to throw it at whatever comes through, torch in the other hand.",
    "Grusha puts the crowbar down, picks up her own greataxe, and hits the anchor again, and again, and again, as many times as it takes, until it is in pieces.",
    "Tobin throws his whole dwarf weight beside Grusha's shoulder. \"Heave, lass!\"",
  ]) {
    for (const name of ["Isk", "Grusha", "Pip", "Tobin"]) {
      leaves(line, passage, { name });
    }
  }
});

test("With two kinds of foe there nobody is guessed at, and the strike still counts.", () => {
  assert.equal(read("I attack.", "An ogre and a wolf block the road.").target, null);
  assert.equal(read("I attack the ogre.", "An ogre and a wolf block the road.").target, "ogre");
  assert.equal(read("I stab Vane.", "Vane sets down the cup.", { friends: ["Bram"], people: ["Vane"] }).target, "Vane");
});

test("Only the gear of the blow that nobody carries is missing.", () => {
  assert.deepEqual(gearNotCarried("I raise my shield and attack.", ["Longsword", "Torch"]), ["shield"]);
  assert.deepEqual(gearNotCarried("I raise my shield and attack.", ["Shield", "Longsword"]), []);
  // The spell of that name is a raised shield to the one who casts it.
  assert.deepEqual(gearNotCarried("I raise my shield and attack.", ["Shield", "Quarterstaff"]), []);
  assert.deepEqual(gearNotCarried("I throw my axe.", ["Shortsword"]), ["axe"]);
  assert.deepEqual(gearNotCarried("I throw my axe.", ["Handaxes"]), []);
  assert.deepEqual(gearNotCarried("I shoot my bow.", ["Light crossbow"]), []);
  assert.deepEqual(gearNotCarried("\"Give me my shield,\" I say, and lunge.", ["Rapier"]), []);
});

test("The note is one line, and there is none for a strike that needs no help.", () => {
  const strike = read("I lunge.", DUEL);
  const plain = { name: "Bram", strike: read("I attack the captain."), missing: [], carries: ["rapier"] };
  assert.equal(strikeNote([plain]), "");
  assert.equal(strikeNote([]), "");
  const note = strikeNote([{ name: "Bram", strike, missing: [], carries: ["rapier"] }]);
  assert.match(note, /^\[System\] An attack a player declared goes ahead\./);
  assert.match(note, /Bram named nobody, and it can only be the captain of your last passage/);
  const shield = strikeNote([{ name: "Ash", strike: read("I raise my shield and attack the guards.", YARD, { name: "Ash" }), missing: ["shield"], carries: ["longsword", "dagger"] }]);
  assert.match(shield, /Ash has no shield: say so in half a sentence, and they strike with what they do carry \(longsword, dagger\)/);
  assert.doesNotMatch(shield, /named nobody/);
  assert.ok(shield.length < 330, `${shield.length} characters`);
});

test("The correction quotes the player, names the foe and leaves the way out open.", () => {
  const prompt = unopenedStrikePrompt("Bram", read("I lunge.", DUEL));
  assert.match(prompt, /^\[System\] Your narration leaves Bram's attack \("I lunge\."\) with no start_encounter and no roll/);
  assert.match(prompt, /\(the captain\)/);
  assert.match(prompt, /call no tool and give the same narration again/);
});

test("A fair ruling against the strike is read in the reply.", () => {
  for (const reply of ["The rider is already gone over the ridge.", "The sentry stands too far off for your axe.", "The roof is out of reach.", "The captain is your friend, and you stay your hand."]) {
    assert.ok(ruledOut(reply), reply);
  }
  for (const reply of ["You lunge, but at whom?", "There is no foe in front of you, only dark.", "You swing at nothing."]) {
    assert.ok(!ruledOut(reply), reply);
  }
});

test("At another table a word of attacking sends the line to the word reader, and a line without one is never read.", () => {
  for (const [language, hit, miss] of [
    ["german", "Ich schieße auf den Wachposten.", "Ich gehe zum Tor und rede mit dem Hauptmann."],
    ["french", "J'attaque le premier loup.", "Je parle au capitaine."],
    ["spanish", "Disparo al primero.", "Hablo con el capitán."],
    ["italian", "Tiro la mia ascia al più vicino.", "Parlo con il capitano."],
    ["russian", "Я атакую капитана.", "Я говорю с капитаном."],
    ["portuguese", "Ataco o capitão.", "Falo com o capitão."],
    ["turkish", "Kaptana saldırıyorum.", "Kaptanla konuşuyorum."],
    ["swedish", "Jag anfaller kaptenen.", "Jag pratar med kaptenen."],
    ["dutch", "Ik schiet op de wachter.", "Ik praat met de kapitein."],
  ]) {
    assert.ok(mayStrike(hit, language), `${language}: ${hit}`);
    assert.ok(!mayStrike(miss, language), `${language}: ${miss}`);
  }
  assert.ok(!mayStrike("I attack the captain.", "english"));
});

console.log(`All ${passed} first strike tests passed.`);

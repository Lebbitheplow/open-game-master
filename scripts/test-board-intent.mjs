// Enemy intent on the board (docs/visual-overhaul-plan.md 5.6): the client's
// half. The server owns the secret; this checks the board's last line of
// defence, that it never draws an intent pointing at a token the viewer's
// own projection does not contain, and the geometry of the arc.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { ARC_STAGGER_MS, ARC_STEPS, INTENT_TOAST_MARGIN, INTENT_VERB_KINDS, intentArc, intentSentence, intentToastTop, visibleIntents } = await import(
  "../src/lib/battlemap/intent.ts"
);
const { formatMessage } = await import("../src/lib/messages-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const warlord = { actorTokenId: "t-warlord", verb: "Longsword", targetTokenId: "t-ysolde", expected: 9, source: "declared", round: 3 };
const wolf = { actorTokenId: "t-wolf", verb: "Pounce", targetTokenId: "t-kael", source: "likely", round: 3 };

test("no projection, no intents", () => {
  assert.deepEqual(visibleIntents(undefined, ["t-kael"]), []);
  assert.deepEqual(visibleIntents(null, ["t-kael"]), []);
  assert.deepEqual(visibleIntents([], ["t-kael"]), []);
});

test("an intent whose actor is not on the viewer's board is dropped", () => {
  assert.deepEqual(visibleIntents([warlord], ["t-ysolde", "t-kael"]), []);
});

test("an intent whose target is not on the viewer's board is dropped", () => {
  assert.deepEqual(visibleIntents([warlord], ["t-warlord", "t-kael"]), []);
});

test("an intent with both ends in view is kept, one per actor", () => {
  const ids = ["t-warlord", "t-ysolde", "t-wolf", "t-kael"];
  assert.deepEqual(visibleIntents([warlord, wolf, { ...warlord, verb: "Shove" }], ids), [warlord, wolf]);
});

test("an intent from an earlier round is stale", () => {
  const ids = ["t-warlord", "t-ysolde"];
  assert.deepEqual(visibleIntents([warlord], ids, 4), []);
  assert.deepEqual(visibleIntents([warlord], ids, 3), [warlord]);
});

test("an intent with no single mark is kept", () => {
  const breath = { actorTokenId: "t-wolf", verb: "Howl", source: "declared" };
  assert.deepEqual(visibleIntents([breath], ["t-wolf"]), [breath]);
});

// The planned thing is a name, and one frame for every act set it where a
// verb belongs: "Goblin will likely Scimitar Kara". Each kind of act has its
// own frame, in the words the GM's hand uses (monster-hand.ts).
test("a guess is worded as a guess, and an attack's name is not used as a verb", () => {
  assert.equal(intentSentence(warlord, "Hobgoblin Warlord", "Ysolde"), "Hobgoblin Warlord plans to attack Ysolde with its Longsword");
  assert.equal(intentSentence(wolf, "Dire Wolf", "Kael"), "Dire Wolf will likely attack Kael with its Pounce");
  assert.equal(intentSentence({ ...wolf, targetTokenId: null }, "Dire Wolf"), "Dire Wolf will likely attack with its Pounce");
  const goblin = { actorTokenId: "t-goblin", verb: "Scimitar", verbKind: "melee", targetTokenId: "t-kara", source: "likely" };
  assert.equal(intentSentence(goblin, "Goblin", "Kara"), "Goblin will likely attack Kara with its Scimitar");
  assert.equal(intentSentence({ ...goblin, verb: "Shortbow", verbKind: "ranged" }, "Goblin", "Kara"), "Goblin will likely attack Kara with its Shortbow");
  assert.equal(intentSentence({ ...goblin, source: "declared" }, "Goblin"), "Goblin plans to attack with its Scimitar");
});

test("a guessed spell attack is an attack: a specter casts no Life Drain", () => {
  const specter = { actorTokenId: "t-specter", verb: "Life Drain", verbKind: "spell", targetTokenId: "t-kara", source: "likely" };
  assert.equal(intentSentence(specter, "Specter", "Kara"), "Specter will likely attack Kara with its Life Drain");
  assert.equal(intentSentence(specter, "Specter"), "Specter will likely attack with its Life Drain");
});

test("a declared spell is cast, an ability used, and a move said as written", () => {
  const mage = { actorTokenId: "t-mage", verb: "Hold Person", verbKind: "spell", targetTokenId: "t-kara", source: "declared" };
  assert.equal(intentSentence(mage, "Mage", "Kara"), "Mage plans to cast Hold Person on Kara");
  assert.equal(intentSentence({ ...mage, verb: "Fireball" }, "Mage"), "Mage plans to cast Fireball");
  const dragon = { actorTokenId: "t-dragon", verb: "Fire Breath", verbKind: "other", targetTokenId: "t-kara", source: "declared" };
  assert.equal(intentSentence(dragon, "Young Red Dragon", "Kara"), "Young Red Dragon plans to use Fire Breath on Kara");
  assert.equal(intentSentence(dragon, "Young Red Dragon"), "Young Red Dragon plans to use Fire Breath");
  const runner = { actorTokenId: "t-goblin", verb: "Retreat", verbKind: "move", source: "declared" };
  assert.equal(intentSentence(runner, "Goblin"), "Goblin plans to Retreat");
  assert.equal(intentSentence({ ...runner, verb: "Charge" }, "Goblin", "Kara"), "Goblin plans to Charge, targeting Kara");
});

test("a creature the engine guesses will run flees in the reader's own language", () => {
  // The one likely move there is (src/lib/dm/intent.ts FLEE_VERB): the
  // engine's word, so it is translated where a stat block's name is not.
  const broken = { actorTokenId: "t-goblin", verb: "Flee", verbKind: "move", targetTokenId: null, source: "likely" };
  assert.equal(intentSentence(broken, "Goblin"), "Goblin will likely Flee");
  const shout = (key, vars) => (vars ? key.replace(/\{(\w+)\}/g, (_, name) => vars[name]) : key.toUpperCase());
  assert.equal(intentSentence(broken, "Goblin", null, shout), "Goblin will likely FLEE");
});

// Every frame the sentence can pick, read off the function itself.
// "Flee" is translated beside its frame and is none itself.
const frames = new Set();
for (const source of ["likely", "declared"]) {
  for (const verbKind of [undefined, ...INTENT_VERB_KINDS]) {
    for (const who of ["Kara", null]) {
      intentSentence({ actorTokenId: "t", verb: "x", verbKind, source }, "Goblin", who, (key) => (key.includes("{") && frames.add(key), key));
    }
  }
}
const slots = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

test("no frame sets the planned thing straight after 'likely' or 'plans to', except a move", () => {
  assert.equal(frames.size, 12);
  for (const frame of frames) {
    const bare = /(?:will likely|plans to) \{(\w+)\}/.exec(frame);
    assert.ok(!bare || bare[1] === "move", frame);
  }
});

test("every dictionary says every frame, with the frame's own names in it", () => {
  for (const locale of ["de", "es", "fr", "ru", "tr", "zh"]) {
    const { messages } = JSON.parse(readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8"));
    for (const frame of frames) {
      const said = messages[frame];
      assert.equal(typeof said, "string", `${locale}.json lacks "${frame}"`);
      assert.notEqual(said, frame, `${locale}.json leaves "${frame}" in English`);
      assert.deepEqual(slots(said), slots(frame), `${locale}.json "${frame}" carries other names: ${said}`);
    }
    // The frames this replaced, which only the old sentence asked for.
    for (const old of ["{name} will likely {attack} {who}", "{name} plans to {attack} {who}", "{name} will likely {attack}", "{name} plans to {attack}"]) {
      assert.equal(messages[old], undefined, `${locale}.json still carries "${old}"`);
    }
  }
});

test("a translated attack keeps the attack's name out of the verb's place", () => {
  const goblin = { actorTokenId: "t-goblin", verb: "Scimitar", verbKind: "melee", targetTokenId: "t-kara", source: "likely" };
  const said = (locale) => {
    const { messages } = JSON.parse(readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8"));
    return intentSentence(goblin, "Goblin", "Kara", (key, vars) => formatMessage(messages[key] ?? key, vars));
  };
  // Russian, Turkish and Chinese said "Goblin, probably, Scimitar Kara".
  assert.equal(said("ru"), "Goblin, вероятно, атакует Kara, используя Scimitar");
  assert.equal(said("tr"), "Goblin büyük ihtimalle Scimitar ile Kara kişisine saldıracak");
  assert.equal(said("zh"), "Goblin 很可能会用 Scimitar 攻击 Kara");
  assert.equal(said("fr"), "Goblin attaquera sans doute Kara avec Scimitar");
  assert.equal(said("de"), "Goblin wird wahrscheinlich Kara mit Scimitar angreifen");
  assert.equal(said("es"), "Goblin probablemente atacará a Kara con Scimitar");
});

// A phone's panel board, 284 by 250, on the viewer's own turn. The turn's
// heading, pips and plate hang down the right, End turn and the camera's
// buttons fill the corner under them, and the sentence is as wide as the
// frame allows.
const heading = { left: 170, top: 8, right: 276, bottom: 22 };
const pips = { left: 140, top: 68, right: 276, bottom: 112 };
const plate = { left: 150, top: 116, right: 276, bottom: 138 };
const endTurn = { left: 150, top: 170, right: 240, bottom: 206 };
const camera = { left: 244, top: 100, right: 276, bottom: 242 };
const chrome = [pips, plate, endTurn, camera];
const clear = (top, height, boxes) => boxes.every((box) => top >= box.bottom || top + height <= box.top);

test("the sentence stands at the top of a frame with nothing in its way", () => {
  assert.equal(intentToastTop({ left: 8, right: 276, height: 30 }, [], 250), INTENT_TOAST_MARGIN);
  // Chrome beside it, not over it: a short sentence left of everything.
  assert.equal(intentToastTop({ left: 8, right: 130, height: 30 }, chrome, 250, [heading]), INTENT_TOAST_MARGIN);
});

test("one line takes the band between the turn's heading and its pips", () => {
  const top = intentToastTop({ left: 8, right: 276, height: 30 }, chrome, 250, [heading]);
  assert.ok(clear(top, 30, [heading, ...chrome]), `${top} touches nothing`);
  assert.ok(top > heading.bottom && top + 30 < pips.top, `${top} is between the heading and the pips`);
});

test("on a tall frame a wrapped sentence steps below the pips and the plate", () => {
  // The enlarged board: End turn and the camera stand far below.
  const low = [pips, plate, { ...endTurn, top: 350, bottom: 386 }, { ...camera, top: 260, bottom: 392 }];
  const top = intentToastTop({ left: 8, right: 276, height: 46 }, low, 400, [heading]);
  assert.ok(top >= plate.bottom, `${top} is below the plate's foot at ${plate.bottom}`);
  assert.ok(clear(top, 46, [heading, ...low]), `${top} touches nothing`);
});

test("where no band is free the heading gives way, and nothing else is covered", () => {
  // Two lines, 46 px: the band under the heading is 40, and the corner's
  // buttons leave nothing below the plate.
  const top = intentToastTop({ left: 8, right: 276, height: 46 }, chrome, 250, [heading]);
  assert.equal(top, INTENT_TOAST_MARGIN);
  assert.ok(clear(top, 46, chrome), "clear of the pips, the plate and the corner");
  assert.ok(!clear(top, 46, [heading]), "over the heading, which the order repeats");
});

test("a frame with no room at all keeps the sentence at the top, off the corner's buttons", () => {
  const top = intentToastTop({ left: 8, right: 276, height: 64 }, chrome, 250, [heading]);
  assert.equal(top, INTENT_TOAST_MARGIN);
  assert.ok(clear(top, 64, [endTurn]), "End turn stays in reach");
});

test("a band the frame's foot would cut is not taken", () => {
  assert.equal(intentToastTop({ left: 8, right: 276, height: 200 }, [pips], 250), INTENT_TOAST_MARGIN);
});

test("the arc is thirty scales, 12 ms apart, from the actor to the mark", () => {
  const arc = intentArc({ x: 10, y: 100 }, { x: 210, y: 100 });
  assert.equal(ARC_STEPS, 30);
  assert.equal(ARC_STAGGER_MS, 12);
  assert.equal(arc.scales.length, 30);
  assert.deepEqual([arc.scales[0].x, arc.scales[0].y], [10, 100]);
  assert.deepEqual([Math.round(arc.scales[29].x), Math.round(arc.scales[29].y)], [210, 100]);
  assert.equal(arc.scales[5].delay, 60);
  assert.equal(arc.headDelay, 360);
  // Raised in the middle, fattest there, tapered at both ends.
  assert.ok(arc.scales[15].y < 100);
  assert.ok(arc.scales[15].size > arc.scales[0].size);
  assert.ok(arc.scales[15].size > arc.scales[29].size);
});

console.log(`test-board-intent: ${passed} passed`);

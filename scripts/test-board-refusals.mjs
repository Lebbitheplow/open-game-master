// A walk, a jump or a mark the board refuses says why in the reader's language
// (issue #1499). The engine words most of these refusals in English, for the
// model reads them too; the board's routes read them through engineLine
// (src/lib/i18n/engine-lines.ts) on their way to the player. Raw lines come
// from the engine's own functions where those are pure; a sentence composed
// beside the database is a sample, held to its file so a rewording fails here.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import ts from "typescript";

register("./lib/register-jsx.mjs", import.meta.url);

const { engineLine } = await import("../src/lib/i18n/engine-lines.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { canAct } = await import("../src/lib/dm/can-act.ts");
const { heldTurnLine } = await import("../src/lib/dm/held-turn.ts");
const { riskyOrderRefusal } = await import("../src/lib/dm/party-conduct-logic.ts");
const { READIABLE, READIED_WORDS } = await import("../src/lib/dm/readied-kinds.ts");
const { readiedReleaseFor } = await import("../src/lib/dm/readied-release.ts");
const { heldMoveLine } = await import("../src/lib/dm/turn-hold.ts");
const { planLongJump } = await import("../src/lib/srd/jump.ts");
const { TERRAIN } = await import("../src/lib/battlemap/types.ts");
const { installCatalog, translate } = await import("../src/lib/i18n/translate.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const catalogs = {};
for (const locale of LOCALES) {
  // The name tables come with each language's catalog, as a route loads them.
  await import(`../src/lib/i18n/${locale}-catalog.ts`);
  const catalog = JSON.parse(read(`src/lib/i18n/${locale}.json`));
  installCatalog(locale, catalog);
  catalogs[locale] = catalog.messages;
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });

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

// `raw` reads as these keys, in every language; the English screen keeps the
// engine's words. `vars` gives the values, those with a word of their own in
// the language as a function of it.
function reads(raw, keys, vars = {}) {
  assert.equal(typeof raw, "string");
  assert.equal(engineLine(raw, tFor("en")), raw);
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const values = Object.fromEntries(Object.entries(vars).map(([slot, value]) => [slot, typeof value === "function" ? value(t) : value]));
    const wanted = [keys].flat().map((key) => {
      assert.ok(catalogs[locale][key], `${locale} lacks "${key}"`);
      return t(key, values);
    });
    assert.equal(engineLine(raw, t), wanted.join(" "), `${locale}: ${raw}`);
  }
}
const word = (english) => (t) => t(english);
const condition = (name) => (t) => conditionWord(name, t, t.locale);
const both = (first, second) => (t) => t("{first} and {second}", { first, second });

// Every sentence a file writes, each value it puts in as {}.
function sentences(file) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = new Set();
  const visit = (node) => {
    if (ts.isStringLiteralLike(node)) found.add(node.text);
    if (ts.isTemplateExpression(node)) found.add(node.head.text + node.templateSpans.map((span) => `{}${span.literal.text}`).join(""));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
function wroteIn(file, ...lines) {
  const found = sentences(file);
  for (const line of lines) assert.ok(found.has(line), `${file} no longer writes: ${line}`);
}

const kara = (over = {}) => ({ id: "pc-1", name: "Kara", currentHp: 20, conditions: [], conditionMeta: {}, deathSaves: null, ...over });
const fight = (over = {}) => ({
  id: "enc-1", kind: "fight", status: "active", round: 2, turnIndex: 0, orderReady: true, surprisedIds: [], reactionsUsed: [], legendary: {},
  order: [{ kind: "enemy", enemyId: "en-1", name: "Goblin 1" }, { kind: "pc", characterId: "pc-1", name: "Kara" }],
  ...over,
});
const refused = (sheet, encounter, kind = "move") => canAct({ sheet, encounter, kind }).error;

test("who may not move is told so", () => {
  const name = "Kara";
  const what = word("move");
  reads(refused(kara({ deathSaves: { dead: true } }), null), "{name} is dead and cannot {what}. Only magic that raises the dead brings them back.", { name, what });
  reads(refused(kara({ currentHp: 0 }), null), "{name} is at 0 HP and cannot {what}. They act again once they are healed above 0.", { name, what });
  reads(refused(kara({ conditions: ["paralyzed"] }), null), "{name} is {condition} and cannot {what} until the condition ends.", { name, what, condition: condition("paralyzed") });
  const surprised = fight({ round: 1, surprisedIds: ["pc-1"] });
  reads(refused(kara(), surprised), "{name} is surprised and cannot {what} in the first round. They act from round 2.", { name, what });
  reads(refused(kara(), surprised, "reaction"), "{name} is surprised and has no reaction until their first turn has passed.", { name });
  reads(refused(kara(), fight({ orderReady: false })), "Initiative is still being rolled, so {name} cannot {what} yet. Roll initiative for every character first.", { name, what });
  const turn = "It is {who}'s turn, not {name}'s. Off their own turn a character can only use their reaction. What they declared waits for their turn.";
  reads(refused(kara(), fight()), turn, { who: "Goblin 1", name });
  reads(refused(kara(), fight({ order: [] })), turn, { who: word("someone else"), name });
});

test("a spell's hold on the turn is named in the language", () => {
  wroteIn("src/lib/dm/can-act.ts", "{} is {} and cannot {} while it lasts.");
  reads("Kara is confused and cannot move while it lasts.", "{name} is {held} and cannot {what} while it lasts.", { name: "Kara", held: condition("confused"), what: word("move") });
});

test("the barbarian's first turn shows no tool name", () => {
  const raw = refused(kara({ conditions: ["Feral Instinct (rage first)"] }), fight({ turnIndex: 1 }));
  assert.match(raw, /use_resource rage/);
  const key = "{name} is surprised: Feral Instinct lets them act this turn only if they enter their rage before anything else. They cannot {what} first.";
  reads(raw, key, { name: "Kara", what: word("move") });
});

test("a turn that has not begun, or is ending, says what it waits for", () => {
  for (const does of ["moves", "acts"]) {
    reads(heldTurnLine("Kara", ["Goblin 1"], does), `{who} takes its turn before {name}'s: {name} ${does} once their turn begins.`, { who: "Goblin 1", name: "Kara" });
    reads(heldTurnLine("Kara", ["Goblin 1", "Goblin 2"], does), `{who} take their turns before {name}'s: {name} ${does} once their turn begins.`, { who: both("Goblin 1", "Goblin 2"), name: "Kara" });
    reads(heldTurnLine("Kara", ["Goblin 1", "Goblin 2", "Orc"], does), `{who} take their turns before {name}'s: {name} ${does} once their turn begins.`, { who: both("Goblin 1, Goblin 2", "Orc"), name: "Kara" });
    reads(heldTurnLine("Kara", [], does), `The enemies before {name} are taking their turns; {name} ${does} once the GM hands the turn on.`, { name: "Kara" });
  }
  const ending = (watcher) => heldMoveLine(fight({ legendary: { heldMove: { pendingId: "p", characterId: "pc-1", watcher } } }), "pc-1");
  const key = "The turn is ending: it passes once {watcher} has answered the roll it brings, in a moment.";
  reads(ending("Mira"), key, { watcher: "Mira" });
  reads(ending(""), key, { watcher: word("the watcher") });
});

test("a readied action released as a walk is refused in a player's words", () => {
  const holding = (holds, trigger, conditions = []) => kara({ conditions: ["readied", ...conditions], conditionMeta: { readied: { holds, source: trigger } } });
  const release = (sheet, over) => readiedReleaseFor(sheet, fight(over), "move")?.error;
  // The trigger is what the player typed, brackets and all: it stays.
  const trigger = "the lever (the old one) moves, not {name}";
  for (const holds of READIABLE.filter((entry) => entry !== "move")) {
    const raw = release(holding(holds, trigger));
    reads(raw, "It is not {name}'s turn, and they readied no move. What they readied: {readied} ({trigger}). It is lost if it is not used before their turn starts. Nothing was spent.", { name: "Kara", readied: word(READIED_WORDS[holds]), trigger });
    for (const locale of LOCALES) {
      assert.ok(catalogs[locale][READIED_WORDS[holds]], `${locale} lacks "${READIED_WORDS[holds]}"`);
      assert.doesNotMatch(engineLine(raw, tFor(locale)), /take_action|use_item|use_resource|pc_attack|SRD/);
    }
  }
  reads(release(holding("move", trigger), { reactionsUsed: ["pc-1"] }), "{name} has already used their reaction, so their readied move cannot be made; it is lost when their turn starts. Nothing was spent.", { name: "Kara" });
  wroteIn("src/lib/dm/readied-release.ts", "{} is {} and cannot take reactions, so the readied {} cannot be released. Nothing was spent.");
  reads(`Kara is slowed and cannot take reactions, so the readied ${READIED_WORDS.move} cannot be released. Nothing was spent.`, "{name} is {condition} and cannot take reactions, so their readied move cannot be made. Nothing was spent.", { name: "Kara", condition: condition("slowed") });
});

test("a companion's refusal says how it stands with its commander, and names foes and areas", () => {
  const order = (approval, provokers, areas) => riskyOrderRefusal({ companion: "Sable", commander: "Kara", approval, provokers, areas });
  const stands = { "-20": "{companion} is wary of {commander}.", "-50": "{companion} dislikes {commander}.", "-90": "{companion} is hostile to {commander}." };
  const seen = new Set();
  for (const approval of Object.keys(stands).map(Number)) {
    const raw = order(approval, ["Goblin 1", "Goblin 2", "Orc"]);
    const standing = /is wary of|dislikes|is hostile to/.exec(raw)[0];
    seen.add(standing);
    const shown = Object.values(stands).find((key) => key.includes(standing));
    const names = { companion: "Sable", commander: "Kara" };
    reads(raw, ["{companion} will not walk out of {foes}'s reach on {commander}'s word.", shown, "Take a path that leaves no foe's reach, or Disengage first. Nothing moved."], { ...names, foes: (t) => both(both("Goblin 1", "Goblin 2")(t), "Orc")(t) });
    const area = (name) => (t) => contentName("spells", name, t.locale);
    reads(order(approval, [], ["Spike Growth", "Web"]), ["{companion} will not walk into the {areas} on {commander}'s word.", shown, "Take a path around it. Nothing moved."], { ...names, areas: (t) => both(area("Spike Growth")(t), area("Web")(t))(t) });
  }
  assert.equal(seen.size, 3, "each standing worse than neutral was read");
  assert.doesNotMatch(engineLine(order(-20, [], ["Spike Growth"]), tFor("fr")), /Spike Growth/);
});

test("a jump that cannot be made says why, in the reader's unit", () => {
  const width = 8;
  const plan = (to, { ground = {}, occupied = [], ...over } = {}) => {
    const tiles = Array.from({ length: width * 3 }, () => TERRAIN.floor);
    for (const [index, tile] of Object.entries(ground)) tiles[index] = tile;
    const terrain = typeof TERRAIN.floor === "string" ? tiles.join("") : tiles;
    return planLongJump({ terrain, width, height: 3, occupied: new Set(occupied), from: { x: 0, y: 0 }, to, strength: 15, runningStart: true, budgetTiles: 6, name: "Kara", ...over }).error;
  };
  reads(plan({ x: 0, y: 0 }), "A jump has to go somewhere.");
  reads(plan({ x: 4, y: 0 }), "{name} can long jump {feet} feet with a running start, not {wanted} feet. The GM may call for a Strength (Athletics) check to jump farther.", { name: "Kara", feet: 15, wanted: 20 });
  reads(plan({ x: 2, y: 0 }, { runningStart: false }), "{name} can long jump {feet} feet from a standing start (a 10-foot run first doubles it), not {wanted} feet. The GM may call for a Strength (Athletics) check to jump farther.", { name: "Kara", feet: 7, wanted: 10 });
  reads(plan({ x: 3, y: 0 }, { budgetTiles: 1 }), "Each foot of a jump costs a foot of movement: {feet} feet is more than {name} has left this turn.", { name: "Kara", feet: 15 });
  reads(plan({ x: 3, y: 0 }, { ground: { 1: TERRAIN.wall } }), "A wall stands in the way at ({x},{y}); nobody jumps through it.", { x: 1, y: 0 });
  reads(plan({ x: 2, y: 0 }, { ground: { 1: TERRAIN.lowwall } }), "Clearing the low wall at ({x},{y}) takes a jump of at least {feet} feet.", { x: 1, y: 0, feet: 12 });
  reads(plan({ x: 3, y: 0 }, { occupied: [1] }), "Someone stands at ({x},{y}), in the way of the jump.", { x: 1, y: 0 });
  reads(plan({ x: 3, y: 0 }, { occupied: [3] }), "Nobody can land at ({x},{y}).", { x: 3, y: 0 });
  // The second distance carries no unit in the engine's English.
  assert.match(engineLine(plan({ x: 4, y: 0 }), tFor("fr")), /4,5 m.* 6 m/);
});

const ROUTE = "src/app/api/campaigns/[campaignId]/battle-map/move/route.ts";
// Sentences composed beside the database: the file, what it writes there, a
// line of it, and what it reads as.
const SAMPLES = [
  ["src/lib/dm/companion-command.ts", ["{} is dominated: the GM plays {} until the charm ends. Use OOC for table talk."],
    "Kara is dominated: the GM plays Kara until the charm ends. Use OOC for table talk.",
    ["{name} is dominated: the GM plays {name} until the charm ends.", "Use OOC for table talk."], { name: "Kara" }],
  ["src/lib/dm/token-rules.ts", ["{} rides {}, an independent mount: it moves on its own turn, as the GM plays it, and carries {} with it. On their own turn {} acts, or gets down (dismount), and does not move the pair."],
    "Kara rides Griffon, an independent mount: it moves on its own turn, as the GM plays it, and carries Kara with it. On their own turn Kara acts, or gets down (dismount), and does not move the pair.",
    "{name} rides {mount}, an independent mount: it moves on its own turn, as the GM plays it, and carries {name} with it. On their own turn {name} acts, or gets down, and does not move the pair.", { name: "Kara", mount: "Griffon" }],
  ["src/lib/dm/mt-species-board.ts", ["Aggressive carries {} only toward a hostile creature they can see: past their own {} feet of movement, every step must close on one. Move toward a foe, or stop within your own movement."],
    "Aggressive carries Grum only toward a hostile creature they can see: past their own 30 feet of movement, every step must close on one. Move toward a foe, or stop within your own movement.",
    "Aggressive carries {name} only toward a hostile creature they can see: past their own {feet} feet of movement, every step must close on one. Move toward a foe, or stop within your own movement.", { name: "Grum", feet: 30 }],
  ["src/lib/dm/mt-species-board.ts", ["Aggressive carries {} only toward a hostile creature they can see, and they see none: only their own {} feet of movement is left to walk."],
    "Aggressive carries Grum only toward a hostile creature they can see, and they see none: only their own 5 feet of movement is left to walk.",
    "Aggressive carries {name} only toward a hostile creature they can see, and they see none: only their own {feet} feet of movement is left to walk.", { name: "Grum", feet: 5 }],
  ["src/lib/dm/compelled-duel.ts", ["{} is held in a duel by {}{} and cannot move more than {} feet from {} this turn; ({},{}) is farther. Move within {} feet, or stay. Nothing was moved.", " (WIS save {} vs DC {})"],
    "Wren is held in a duel by Perrin (WIS save 5 vs DC 14) and cannot move more than 30 feet from Perrin this turn; (5,13) is farther. Move within 30 feet, or stay. Nothing was moved.",
    "{name} is held in a duel by {caster} (Wisdom save {total}, DC {dc}) and cannot move more than {feet} feet from {caster} this turn. Move within {feet} feet, or stay.", { name: "Wren", caster: "Perrin", total: 5, dc: 14, feet: 30 }],
  ["src/lib/dm/compelled-duel.ts", [],
    "Wren is held in a duel by Perrin and cannot move more than 30 feet from Perrin this turn; (5,13) is farther. Move within 30 feet, or stay. Nothing was moved.",
    "{name} is held in a duel by {caster} and cannot move more than {feet} feet from {caster} this turn. Move within {feet} feet, or stay.", { name: "Wren", caster: "Perrin", feet: 30 }],
  ["src/lib/dm/jump-move.ts", ["{} is prone and cannot jump from the ground; they stand up first (half their speed)."],
    "Kara is prone and cannot jump from the ground; they stand up first (half their speed).",
    "{name} is prone and cannot jump from the ground; they stand up first (half their speed).", { name: "Kara" }],
  ["src/lib/dm/jump-move.ts", ["Mirthful Leaps rolled {}: {}'s jump covers {} feet, not a whole square. They stay where they are."],
    "Mirthful Leaps rolled 1: Kara's jump covers 4 feet, not a whole square. They stay where they are.",
    "Mirthful Leaps rolled {rolled}: {name}'s jump covers {feet} feet, not a whole square. They stay where they are.", { name: "Kara", rolled: 1, feet: 4 }],
  ["src/lib/dm/jump-move.ts", ["{} leaps into something unseen at ({},{})", "{} and cannot jump that way."],
    "Kara leaps into something unseen at (4,7) and cannot jump that way.",
    "{name} leaps into something unseen at ({x},{y}) and cannot jump that way.", { name: "Kara", x: 4, y: 7 }],
  ["src/lib/dm/swallow.ts", ["{} is swallowed inside {}, restrained there: no walking. {}.", "once it dies, {} feet of movement climbs out of its corpse"],
    "Kara is swallowed inside Behir, restrained there: no walking. Once it dies, 15 feet of movement climbs out of its corpse.",
    ["{name} is swallowed inside {swallower}, restrained there: no walking.", "Once it dies, {feet} feet of movement climbs out of its corpse."], { name: "Kara", swallower: "Behir", feet: 15 }],
  ["src/lib/dm/swallow.ts", ["{} damage dealt it from inside in one turn makes it save or regurgitate them, and {}"],
    "Kara is swallowed inside Behir, restrained there: no walking. 30 damage dealt it from inside in one turn makes it save or regurgitate them, and once it dies, 15 feet of movement climbs out of its corpse.",
    ["{name} is swallowed inside {swallower}, restrained there: no walking.", "{damage} damage dealt it from inside in one turn makes it save or regurgitate them.", "Once it dies, {feet} feet of movement climbs out of its corpse."], { name: "Kara", swallower: "Behir", damage: 30, feet: 15 }],
  ["src/lib/dm/swallow.ts", ["{} needs {} feet of movement to climb out of {}'s corpse and has {} left this turn."],
    "Kara needs 15 feet of movement to climb out of Behir's corpse and has 10 left this turn.",
    "{name} needs {feet} feet of movement to climb out of {swallower}'s corpse and has {left} feet left this turn.", { name: "Kara", swallower: "Behir", feet: 15, left: 10 }],
  ["src/lib/dm/pet-walk.ts", ["({},{}) is occupied by another combatant."], "(4,7) is occupied by another combatant.", "({x},{y}) is occupied by another combatant.", { x: 4, y: 7 }],
  ["src/lib/dm/pet-walk.ts", ["No path to ({},{}); walls block the way."], "No path to (4,7); walls block the way.", "No path to ({x},{y}); walls block the way.", { x: 4, y: 7 }],
  ["src/lib/dm/pet-walk.ts", ["{} moves on {}'s turn. Pass forced:true only when something pushes, drags or carries it. Nothing was moved."],
    "Hazel moves on Kara's turn. Pass forced:true only when something pushes, drags or carries it. Nothing was moved.", "{pet} moves on {name}'s turn. Nothing was moved.", { pet: "Hazel", name: "Kara" }],
  ["src/lib/dm/pet-walk.ts", ["{} cannot move: {}.", "it is down"], "Hazel cannot move: it is down.", "{pet} cannot move: it is down.", { pet: "Hazel" }],
  ["src/lib/dm/pet-walk.ts", ["it is {}"], "Hazel cannot move: it is grappled, prone.", "{pet} cannot move: it is {conditions}.",
    { pet: "Hazel", conditions: (t) => [condition("grappled")(t), condition("prone")(t)].join(", ") }],
  ["src/lib/dm/pet-walk.ts", ["{} has {} feet of movement left this turn, and cannot get nearer to ({},{}).{}"],
    "Hazel has 5 feet of movement left this turn, and cannot get nearer to (4,7). Still at (1,1): Kara 5 ft, Goblin 1 30 ft.",
    "{pet} has {feet} feet of movement left this turn, and cannot get nearer to ({x},{y}).", { pet: "Hazel", feet: 5, x: 4, y: 7 }],
  [ROUTE, ["You cannot move while {} holds you (speed 0)."], "You cannot move while grappled, prone holds you (speed 0).", "You cannot move while {conditions} holds you (speed 0).",
    { conditions: (t) => [condition("grappled")(t), condition("prone")(t)].join(", ") }],
  [ROUTE, ["exhaustion level {}"], "You cannot move while exhaustion level 5 holds you (speed 0).", "You cannot move while exhaustion level {level} holds you (speed 0).", { level: 5 }],
  [ROUTE, ["a condition"], "You cannot move while a condition holds you (speed 0).", "You cannot move while a condition holds you (speed 0)."],
  [ROUTE, ["Moving carefully at half speed doubles every square: that move costs {} feet and {} are left this turn."],
    "Moving carefully at half speed doubles every square: that move costs 40 feet and 30 are left this turn.",
    "Moving carefully at half speed doubles every square: that move costs {feet} feet and {left} feet are left this turn.", { feet: 40, left: 30 }],
  [ROUTE, ["Dragging a grappled creature halves {}'s speed: that move costs {} feet and {} are left this turn."],
    "Dragging a grappled creature halves Kara's speed: that move costs 40 feet and 30 are left this turn.",
    "Dragging a grappled creature halves {name}'s speed: that move costs {feet} feet and {left} feet are left this turn.", { name: "Kara", feet: 40, left: 30 }],
];

test("the refusals composed beside the database read in the language, from the words their files still write", () => {
  for (const [file, wrote, raw, keys, vars] of SAMPLES) {
    wroteIn(file, ...wrote);
    reads(raw, keys, vars);
  }
  // Both distances of one sentence, in metres.
  const drag = engineLine("Dragging a grappled creature halves Kara's speed: that move costs 40 feet and 30 are left this turn.", tFor("fr"));
  assert.match(drag, /12 m.* 9 m/);
});

// Each `error` one of the board's routes answers with goes through the
// language: t for a sentence of its own, engineLine for the engine's.
test("no answer of the board's routes leaves in the engine's English", () => {
  const routes = ["move", "undo", "draw", "ping"].map((name) => `src/app/api/campaigns/[campaignId]/battle-map/${name}/route.ts`);
  for (const file of routes) {
    const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    let seen = 0;
    const spoken = (node) =>
      ts.isConditionalExpression(node)
        ? spoken(node.whenTrue) && spoken(node.whenFalse)
        : ts.isCallExpression(node) && ["t", "engineLine"].includes(node.expression.getText(source));
    const visit = (node) => {
      if (ts.isPropertyAssignment(node) && node.name.getText(source) === "error") {
        seen += 1;
        assert.ok(spoken(node.initializer), `${file} answers ${node.initializer.getText(source)} as it is`);
      }
      // A break's refusal takes the request to know its reader.
      if (ts.isCallExpression(node) && node.expression.getText(source) === "refuseDuringBreak") assert.equal(node.arguments.length, 3, file);
      if (ts.isCallExpression(node) && node.expression.getText(source) === "t") {
        const key = node.arguments[0].text;
        for (const locale of LOCALES) assert.ok(catalogs[locale][key], `${locale} lacks "${key}" (${file})`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    assert.ok(seen > 1, `${file} refuses nothing: is it the right file?`);
  }
});

test("a sentence the table does not know, or one of a player's, stays as written", () => {
  for (const line of ["The moon is not on this board.", "I said: Kara is prone and cannot jump from the ground; they stand up first (half their speed). Right?", "Each foot of a jump costs a foot of movement: many feet is more than Kara has left this turn."]) {
    for (const locale of LOCALES) assert.equal(engineLine(line, tFor(locale)), line);
  }
});

console.log(`board-refusals: ${passed} passed`);

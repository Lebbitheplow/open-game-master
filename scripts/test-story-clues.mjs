// Secrets and clues, the pure half (src/lib/story/clues-logic.ts), and how
// the Storyboard's compile preview and suggestions read them
// (src/lib/workshop/board-compile.ts, board.ts): the Three Clue check, the
// orphan check, and what a clue accepts.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { THREE_CLUE_RULE, checkClue, clueWarnings, findClue, normalizeClueTarget, openClues, revelationsOf } = await import(
  "../src/lib/story/clues-logic.ts"
);
const { compileBoard, summarizeCompile } = await import("../src/lib/workshop/board-compile.ts");
const { brokenLinks, checkBeat, emptyInventory, linksWithin, suggestTopics } = await import("../src/lib/workshop/board.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

function card(id, kind, title, edges = []) {
  return { id, kind, title, body: "", links: {}, edges, x: 0, y: 0 };
}
function clue(id, revelationId, text = `clue ${id}`, extra = {}) {
  return { id, revelationId, text, target: null, deliveredAt: null, deliveredHow: "", createdAt: "", ...extra };
}

// A secret the story waits on (an arrow out of it to an event), and one it
// does not.
const board = [
  card("hook", "hook", "The miller's daughter is missing", ["secret"]),
  card("secret", "secret", "The reeve sold her to the river cult", ["confront"]),
  card("confront", "event", "Confront the reeve"),
  card("colour", "secret", "The mill was built on a barrow"),
];

test("a clue needs words; its revelation may come later; a target needs a known kind and an id", () => {
  assert.match(checkClue({}).error, /few words/);
  const ok = checkClue({ text: "  A torn ledger page  ", revelationId: "secret" });
  assert.equal(ok.clue.text, "A torn ledger page");
  assert.equal(ok.clue.revelationId, "secret");
  assert.equal(checkClue({ text: "x" }).clue.revelationId, "");
  assert.equal(normalizeClueTarget({ kind: "dragon", id: "a" }), null);
  assert.equal(normalizeClueTarget({ kind: "npc", id: "" }), null);
  assert.deepEqual(normalizeClueTarget({ kind: "npc", id: "n1", name: "Reeve Aldous" }), { kind: "npc", id: "n1", name: "Reeve Aldous" });
});

test("revelations are the hidden cards, with what waits on them and the arrows into them counted as ways in", () => {
  const checks = revelationsOf(board, [clue("c1", "secret")]);
  assert.deepEqual(
    checks.map((check) => [check.cardId, check.clues, check.scenes, check.neededBy]),
    [
      ["secret", 1, 1, ["Confront the reeve"]],
      ["colour", 0, 0, []],
    ],
  );
});

test("the Three Clue check warns only for a secret the story waits on, and counts scenes as ways in", () => {
  const thin = clueWarnings(board, [clue("c1", "secret")]);
  assert.equal(thin.length, 1);
  assert.equal(thin[0].kind, "thin");
  assert.equal(thin[0].aboutId, "secret");
  assert.match(thin[0].message, /"Confront the reeve" waits on the party learning "The reeve sold her to the river cult", and only 2 clues lead to it/);
  assert.match(thin[0].message, /at least three/);
  // The hook's arrow into the secret is one way in; two clues make three.
  assert.deepEqual(clueWarnings(board, [clue("c1", "secret"), clue("c2", "secret")]), []);
  // A secret nothing waits on is never nagged about.
  assert.ok(!clueWarnings(board, []).some((warning) => warning.aboutId === "colour"));
  assert.equal(THREE_CLUE_RULE, 3);
});

test("with nothing teaching it, the warning says so", () => {
  const lonely = [card("s", "secret", "The heir lives", ["e"]), card("e", "event", "The coronation")];
  assert.match(clueWarnings(lonely, [])[0].message, /nothing teaches it yet/);
});

test("a clue pointing at nothing, or at a card no longer hidden or gone, is an orphan", () => {
  const warnings = clueWarnings(board, [clue("a", ""), clue("b", "gone"), clue("c", "confront")]);
  const orphans = warnings.filter((warning) => warning.kind === "orphan").map((warning) => warning.aboutId);
  assert.deepEqual(orphans, ["a", "b", "c"]);
  assert.match(warnings.find((warning) => warning.aboutId === "a").message, /does not point at anything hidden yet/);
  assert.match(warnings.find((warning) => warning.aboutId === "b").message, /no longer on the board/);
});

test("open clues leave out the given ones and every clue of a learned secret", () => {
  const clues = [clue("a", "secret"), clue("b", "secret", "x", { deliveredAt: "now" }), clue("c", "colour"), clue("d", "")];
  assert.deepEqual(openClues(clues, new Set()).map((entry) => entry.id), ["a", "c"]);
  assert.deepEqual(openClues(clues, new Set(["secret"])).map((entry) => entry.id), ["c"]);
});

test("findClue takes an id or a clue's whole words, and offers the near ones back by id", () => {
  const clues = [clue("a", "s", "A torn ledger page"), clue("b", "s", "A ledger of tithes")];
  assert.equal(findClue(clues, "b").id, "b");
  assert.equal(findClue(clues, "a TORN ledger page").id, "a");
  // Some of a clue's words are offered back, never taken.
  const partial = findClue(clues, "ledger");
  assert.equal(partial.retry, true);
  assert.match(partial.error, /Did you mean a \("A torn ledger page"\), b \("A ledger of tithes"\)/);
  assert.match(findClue(clues, "nothing like it").error, /read_card "clues"/);
});

test("the compile preview counts the clues and carries the warnings in plain words", () => {
  const compiled = compileBoard(board, [clue("c1", "secret"), clue("c2", "")]);
  assert.equal(compiled.clueCount, 2);
  const summary = summarizeCompile(compiled, false);
  assert.ok(summary.lines.includes("2 clues the storyteller can give from anywhere"), summary.lines.join(" | "));
  assert.equal(summary.warnings.length, 2);
  assert.ok(summary.warnings.some((line) => line.includes("only 2 clues lead to it")));
  // A board with no clues compiles as it always did.
  const plain = summarizeCompile(compileBoard(board), false);
  assert.deepEqual(plain.warnings, [clueWarnings(board, [])[0].message]);
  assert.ok(!plain.lines.some((line) => line.includes("clue")));
});

test("a hidden card with clues is not suggested as one the table never learns", () => {
  const lonely = [card("s", "secret", "The heir lives")];
  const without = suggestTopics(lonely, emptyInventory());
  assert.ok(without.some((suggestion) => suggestion.id === "reveal:s"));
  const withClue = suggestTopics(lonely, emptyInventory(), new Set(["s"]));
  assert.ok(!withClue.some((suggestion) => suggestion.id === "reveal:s"));
});

test("a card that uses a world secret is that secret: clues on it count, and it is warned about once", () => {
  const linked = board.map((entry) => (entry.id === "secret" ? { ...entry, links: { secretId: "sec_reeve" } } : entry));
  const [check] = revelationsOf(linked, [clue("c1", "sec_reeve")]);
  assert.deepEqual([check.cardId, check.revelationId, check.clues, check.scenes], ["secret", "sec_reeve", 1, 1]);
  assert.deepEqual(clueWarnings(linked, [clue("c1", "sec_reeve"), clue("c2", "sec_reeve")]), [], "two clues and the arrow into it are three ways in, and none is an orphan");
  assert.equal(clueWarnings(linked, [clue("c1", "sec_reeve")]).length, 1);
  const lonely = [{ ...card("s", "secret", "The heir lives"), links: { secretId: "sec_heir" } }];
  assert.ok(!suggestTopics(lonely, emptyInventory(), new Set(["sec_heir"])).some((suggestion) => suggestion.id === "reveal:s"));
  assert.equal(compileBoard(linked).notes.find((note) => note.cardId === "secret").secretId, "sec_reeve");
  const lines = summarizeCompile(compileBoard(linked), false).lines;
  assert.ok(lines.includes("1 GM-only note") && lines.includes("1 hidden card the GM reads in WorldForge's secrets"), lines.join(" | "));
});

test("only a hidden card holds a secret, and only one the world has", () => {
  const sent = { kind: "secret", title: "The heir lives", links: { secretId: "sec_heir" } };
  assert.equal(checkBeat(sent).beat.links.secretId, "sec_heir");
  // Any other kind becomes something the players read.
  for (const kind of ["setting", "backstory", "event", "encounter", "hook", "npc_moment"]) {
    assert.equal(checkBeat({ ...sent, kind }).beat.links.secretId, undefined, kind);
  }
  const world = { ...emptyInventory(), secrets: [{ id: "sec_heir", name: "The heir lives", body: "" }] };
  assert.deepEqual(linksWithin({ secretId: "sec_heir" }, world), { secretId: "sec_heir" });
  assert.deepEqual(linksWithin({ secretId: "sec_other" }, world), {});
  assert.deepEqual(brokenLinks({ links: { secretId: "sec_heir" } }, emptyInventory()), ["secretId"]);
});

console.log(`story clues: ${passed} passed`);

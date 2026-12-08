// The server's own markup a model reads and can copy back into a reply
// (src/lib/dm/tool-text.ts): every "[System]" line it can send is one the
// cut knows, the ids GAME STATE prints go in every form it prints them, and
// the X-card's stand-in passage never comes back as a reply.
//
// The first is a walk over src/, not a list kept by hand: a "[System]" line
// added to the server and not to SYSTEM_OPENINGS reached the table whole
// when a model copied it (audit 2026-12-06, C14: the order to roll a check a
// player asked for, the one such line of 24 the cut did not know).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import ts from "typescript";

register("./lib/register-alias.mjs", import.meta.url);

const { stripToolText, withoutIdArguments, withoutServerLines, WITHDRAWN_TEXT } = await import("../src/lib/dm/tool-text.ts");
const { askedCheckPrompt } = await import("../src/lib/dm/asked-check-logic.ts");
const { tableNarrationParts } = await import("../src/lib/dm/narration-tidy-logic.ts");
const { createStreamingArtifactFilter } = await import("../src/lib/story-prompt.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const STORY = "The door creaks open and cold air rolls in.";
const HERO = "3f2b9c1e-7a4d-4e1b-9c2a-5d6e7f8a9b0c";
const FOE = "2105aa7e-1111-4222-8333-444455556666";

// The draft as the table holds it: every piece the filter lets through, as
// the reply arrives `size` characters at a time.
function streamed(text, size) {
  const filter = createStreamingArtifactFilter();
  let out = "";
  for (let at = 0; at < text.length; at += size) {
    out += filter.push(text.slice(at, at + size));
  }
  return out + filter.flush();
}

// Every string and template in src/ that opens on "[System] ", as the server
// would send it: a template's hole filled with the constant it names, where
// it names one of its file's own words, and with a name otherwise.
function systemLines() {
  const root = path.join(import.meta.dirname, "..", "src");
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.tsx?$/.test(entry.name)) {
        const source = ts.createSourceFile(full, fs.readFileSync(full, "utf8"), ts.ScriptTarget.Latest, true);
        const words = new Map();
        for (const statement of source.statements) {
          for (const declared of ts.isVariableStatement(statement) ? statement.declarationList.declarations : []) {
            if (ts.isIdentifier(declared.name) && declared.initializer && ts.isStringLiteralLike(declared.initializer)) {
              words.set(declared.name.text, declared.initializer.text);
            }
          }
        }
        const hole = (expression) => (ts.isIdentifier(expression) ? (words.get(expression.text) ?? "Mira") : "Mira");
        const visit = (node) => {
          let text = null;
          if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
            text = node.text;
          } else if (ts.isTemplateExpression(node)) {
            text = node.head.text + node.templateSpans.map((span) => `${hole(span.expression)}${span.literal.text}`).join("");
          }
          if (text?.startsWith("[System] ")) {
            found.push({ file: path.relative(root, full), line: text.split("\n")[0] });
            return;
          }
          ts.forEachChild(node, visit);
        };
        visit(source);
      }
    }
  };
  walk(root);
  return found;
}

test("every \"[System]\" line the server can send is cut from a reply that copies it, and the story beside it stays", () => {
  const lines = systemLines();
  assert.ok(lines.length >= 20, `the walk found ${lines.length} lines: it no longer reads the server's own`);
  for (const { file, line } of lines) {
    const hint = `${file}: "${line.slice(0, 70)}" opens on words SYSTEM_OPENINGS (src/lib/dm/tool-text.ts) does not hold; add its opening there`;
    assert.equal(withoutServerLines(`${line}\n\n${STORY}`).trim(), STORY, hint);
    assert.equal(stripToolText(`${STORY}\n${line}`).trim(), STORY, hint);
  }
  // A story's own line under the same tag stays, as it did.
  assert.equal(withoutServerLines("[System] You have gained a level."), "[System] You have gained a level.");
});

test("the order to roll a check a player asked for is cut, with the id it carries, and never reaches the draft", () => {
  const line = askedCheckPrompt([{ characterId: HERO, name: "Mira", quote: "can I roll Perception?" }]);
  assert.match(line, /^\[System\] Mira \("can I roll Perception\?", characterId=/);
  assert.equal(stripToolText(`${line}\n\n${STORY}`).trim(), STORY);
  assert.equal(streamed(`${line}\n\n${STORY}`, 5).trim(), STORY);
});

test("an id copied from GAME STATE goes in every form it is printed in, and the story's own brackets stay", () => {
  for (const [text, shown] of [
    [`Goblin 2 [enemyId=${FOE}] lunges at Mira.`, "Goblin 2 lunges at Mira."],
    [`Mira [characterId=${HERO}, yours to react for] ducks.`, "Mira ducks."],
    [`Mira (characterId=${HERO}) ducks.`, "Mira ducks."],
    ["The hit (hitId=9a8b7c6d) lands on Björn.", "The hit lands on Björn."],
    ["The blow hitId=9a8b7c6d lands on Björn.", "The blow lands on Björn."],
    [`The thrall (casterEnemyId=${FOE}) raises its staff.`, "The thrall raises its staff."],
    [`Mira [${HERO}] ducks.`, "Mira ducks."],
  ]) {
    assert.equal(withoutIdArguments(text), shown, text);
    assert.equal(stripToolText(text), shown, text);
    // The draft shows no id and no key, and no square bracket left empty.
    for (const size of [3, 7, text.length]) {
      assert.doesNotMatch(streamed(text, size), /Id=|[0-9a-f]{8}|\[\]/, `the draft, ${size} at a time: ${text}`);
    }
  }
  for (const kept of [`[roll:${HERO}]\n\nThe lock gives.`, '[Softly] "Come closer," the witch says.', "The ledger reads [3 gold, paid].", "The crate is stamped [A-17]."]) {
    assert.equal(stripToolText(kept), kept);
  }
});

test("the X-card's stand-in passage written by the model is no part of a turn, and the stored one is still what the table reads", () => {
  assert.deepEqual(tableNarrationParts([`${WITHDRAWN_TEXT}\n\n${STORY}`], [], "english"), [STORY]);
  assert.deepEqual(tableNarrationParts([WITHDRAWN_TEXT, STORY], [], "english"), [STORY]);
  assert.equal(streamed(`${WITHDRAWN_TEXT}\n\n${STORY}`, 6).trim(), STORY);
  // The message a rewind leaves is shown as it is stored (MessageContent.tsx
  // reads it through stripToolText): the table sees that it stepped back.
  assert.equal(stripToolText(WITHDRAWN_TEXT), WITHDRAWN_TEXT);
});

console.log(`server line openings: ${passed} tests passed`);

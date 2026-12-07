// Reads the reports smoke-local.mjs wrote for the measured scenarios
// (questions, rests, refusals: scripts/lib/smoke-measure.mjs) and prints, per
// scripted line, what the runs did with it: the calls, what changed on the
// table, and the narration, then how every narration marks spoken lines.
// Counts only; the reading of a narration (was the rest told, was the refused
// thing told as done) is the reader's.
//
//   node scripts/smoke-measure-report.mjs <dir>/questions-1.json <dir>/questions-2.json ...
//   options: --full (every narration whole, not its first 500 characters)
import fs from "node:fs";
import { parseArgs } from "node:util";

const { values: args, positionals } = parseArgs({ allowPositionals: true, options: { full: { type: "boolean", default: false } } });
const reports = positionals.map((file) => ({ file, ...JSON.parse(fs.readFileSync(file, "utf8")) }));
if (!reports.length) {
  console.error("smoke-measure-report: name one report file or more");
  process.exit(1);
}

// What moved, by kind, from a turn's `changed` lines ("Kara hp: 14 -> 21").
const KINDS = [
  ["slot", / slots used:/],
  ["use", / uses spent:/],
  ["item", / carries:/],
  ["coin", / coin \(cp\):/],
  ["hp", / hp:/],
  ["hit dice", / hit dice spent:/],
  ["clock", /^clock:/],
  ["place", /^place:/],
  ["fight", /^fight:/],
];
const kindsOf = (changed) => KINDS.filter(([, pattern]) => changed.some((line) => pattern.test(line))).map(([kind]) => kind);

// How a narration marks speech: a quoted span of a dozen characters or more,
// so a word held up in quotation marks is not counted as a line someone says.
// A dash line is one that opens on a dash and a space, as French and Spanish
// dialogue is set.
const STYLES = [
  ["straight \"...\"", /"[^"\n]{12,}"/g],
  ["curly “...”", /“[^”\n]{12,}”/g],
  ["low-high „...“", /„[^“”"\n]{2,}[“”"]/g],
  ["guillemets «...»", /«[^»\n]{2,}»/g],
  ["single ‘...’", /‘[^’\n]{12,}’/g],
  ["dash line", /^\s*[\u2014\u2013-]\s+\S.*$/gm],
];
const stylesOf = (text) => STYLES.map(([style, pattern]) => [style, (text.match(pattern) ?? []).length]).filter(([, count]) => count);

const byScenario = new Map();
for (const report of reports) {
  byScenario.set(report.scenario, [...(byScenario.get(report.scenario) ?? []), report]);
}

const styleTurns = {};
const styleMarks = {};
let narrations = 0;
let unmarked = 0;
const openFights = [];

for (const [scenario, group] of byScenario) {
  const runs = group.flatMap((report) => report.runs.map((run) => ({ label: report.label, ...run })));
  console.log(`\n================ ${scenario}: ${runs.length} run(s) ================`);
  const labels = [...new Set(runs.flatMap((run) => run.turns.map((turn) => turn.label)))];
  for (const label of labels) {
    const turns = runs.map((run) => ({ run: run.label, turn: run.turns.find((entry) => entry.label === label) })).filter((entry) => entry.turn);
    const first = turns[0].turn;
    console.log(`\n--- ${label}: ${first.speaker ?? "?"}: ${first.line ?? ""}`);
    const moved = turns.filter((entry) => (entry.turn.changed ?? []).length).length;
    console.log(`    state changed in ${moved}/${turns.length} run(s); refused calls in ${turns.filter((entry) => entry.turn.refused).length}/${turns.length}; a refused call sent again unchanged in ${turns.filter((entry) => entry.turn.resent).length}/${turns.length}`);
    for (const { run, turn } of turns) {
      const calls = turn.toolCalls ?? [];
      console.log(`  [${run}] ${turn.seconds}s, ${turn.calls} model call(s)${turn.error ? `, ERROR ${turn.error}` : ""}${turn.empty ? `, EMPTY (${turn.cause})` : ""}`);
      for (const call of calls) {
        console.log(`      ${call.error ? (call.resent ? "REFUSED AGAIN" : "REFUSED") : "ran"}: ${call.name} ${call.args.slice(0, 200)}${call.error ? `\n          -> ${call.error.slice(0, 260)}` : ""}`);
      }
      if (!calls.length) console.log("      (no tool call)");
      console.log(`      changed [${kindsOf(turn.changed ?? []).join(", ") || "nothing"}]: ${(turn.changed ?? []).join("; ") || "(nothing)"}`);
      for (const note of turn.systemNotes ?? []) console.log(`      server note: ${note.slice(0, 220)}`);
      for (const passage of turn.narrations ?? [turn.narration]) {
        console.log(`      told: ${JSON.stringify(args.full ? passage : passage.slice(0, 500))}`);
      }
    }
  }
}

for (const report of reports) {
  for (const run of report.runs) {
    for (const turn of run.turns) {
      for (const passage of turn.narrations ?? [turn.narration]) {
        if (!passage || turn.empty) continue;
        narrations += 1;
        const found = stylesOf(passage);
        if (!found.length) unmarked += 1;
        for (const [style, count] of found) {
          styleTurns[style] = (styleTurns[style] ?? 0) + 1;
          styleMarks[style] = (styleMarks[style] ?? 0) + count;
        }
      }
      if (turn.encounter) openFights.push(`${report.label} ${turn.label}: foes ${turn.foes.join(", ")}`);
    }
  }
}

console.log(`\n================ how speech is marked: ${narrations} passage(s) ================`);
for (const [style] of STYLES) {
  console.log(`  ${style.padEnd(22)} ${String(styleTurns[style] ?? 0).padStart(3)} passage(s), ${styleMarks[style] ?? 0} mark(s)`);
}
console.log(`  ${"no speech marks".padEnd(22)} ${String(unmarked).padStart(3)} passage(s)`);
console.log(`\n================ turns that ended with a fight open: ${openFights.length} ================`);
for (const line of openFights) console.log(`  ${line}`);

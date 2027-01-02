// A refused character names the list it was refused for and how far over it
// went, never zod's bare "Too big: expected array to have <=12 items"; and a
// workshop hero's languages, tools and weapons fit the sheet, which held 12
// languages while a workshop race alone may name 12 and a background add 8.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { z } = await import("zod");
const { requestField, requestProblem } = await import("../src/lib/schemas/request-problem-logic.ts");
const { proficienciesSchema, TRAINING_LIST_MAX } = await import("../src/lib/schemas/sheet.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const english = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? `{${key}}`));
const names = (count, prefix) => Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`);
const proficiencies = (over = {}) => ({ saves: [], skills: [], languages: [], tools: [], armor: [], weapons: [], ...over });

test("a homebrew hero's long training lists fit the sheet", () => {
  const sent = proficiencies({
    languages: names(26, "Tongue"),
    tools: names(22, "Kit"),
    weapons: names(30, "Blade"),
    armor: names(10, "Plate"),
  });
  const parsed = proficienciesSchema.safeParse(sent);
  assert.ok(parsed.success, parsed.success ? "" : parsed.error.message);
  assert.equal(parsed.data.languages.length, 26);
});

test("a list over the limit is named, counted and measured", () => {
  const schema = z.object({ sheet: z.object({ proficiencies: proficienciesSchema }) });
  const raw = { sheet: { proficiencies: proficiencies({ languages: names(TRAINING_LIST_MAX + 3, "Tongue") }) } };
  const parsed = schema.safeParse(raw);
  assert.ok(!parsed.success);
  assert.equal(
    requestProblem(parsed.error, raw, english, "Invalid character."),
    `Too many languages: ${TRAINING_LIST_MAX + 3} were sent, and the most that fits is ${TRAINING_LIST_MAX}.`,
  );
});

test("a sheet's own field reads in the sheet's words, any other by its key", () => {
  const tools = z.object({ tools: z.array(z.string()).max(2) });
  const sent = { tools: ["a", "b", "c"] };
  assert.match(requestProblem(tools.safeParse(sent).error, sent, english, ""), /^Too many tool proficiencies: 3 were sent/);
  const named = z.object({ featChoices: z.string().max(3) });
  const long = { featChoices: "abcdef" };
  assert.equal(requestProblem(named.safeParse(long).error, long, english, ""), "Too long: feat choices ran to 6 characters, and the most that fits is 3.");
});

test("a missing field says so; one with no name keeps zod's words", () => {
  const schema = z.object({ name: z.string() });
  assert.equal(requestProblem(schema.safeParse({}).error, {}, english, ""), "Missing: name.");
  const bare = z.array(z.string()).max(1);
  const error = bare.safeParse(["a", "b"]).error;
  assert.equal(requestProblem(error, ["a", "b"], english, "fallback"), error.issues[0].message);
});

// A script creating a campaign read "Invalid campaign settings." and could
// not tell which of thirty settings was meant (arc run acts I to III).
test("the refused field is named by its place in the request, for whoever fills it in by key", () => {
  const schema = z.object({ gameSettings: z.object({ hpMethod: z.enum(["average", "rolled"]) }) });
  const error = schema.safeParse({ gameSettings: { hpMethod: "max" } }).error;
  assert.deepEqual(requestField(error), { field: "gameSettings.hpMethod" });
  assert.deepEqual(requestField(z.array(z.string()).safeParse("no").error), {});
});

test("the words go through the route's translator", () => {
  const schema = z.object({ languages: z.array(z.string()).max(1) });
  const sent = { languages: ["a", "b"] };
  const seen = [];
  const t = (text, vars) => {
    seen.push(text);
    return english(text, vars);
  };
  requestProblem(schema.safeParse(sent).error, sent, t, "");
  assert.deepEqual(seen, ["languages", "Too many {field}: {count} were sent, and the most that fits is {max}."]);
});

console.log(`request-problem: ${passed} passed`);

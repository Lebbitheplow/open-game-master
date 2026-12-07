// Audit F8: presses whose refusal was dropped. Each sent its request and
// went on as if the server had said yes: a raised X-card that never reached
// the table left no trace, an RSVP or a called-off session that failed
// looked done, Make lead and Mute did nothing without a word, Log out went
// to the signed-out screen with the session still open, and the guided
// setup left with "finished" unsaved. Each now reads its answer to the end
// (readWrite, src/lib/load-state.ts, whose own suite is test-load-state) and
// says the refusal where the screen already says its errors.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { readWrite } = await import("../src/lib/load-state.ts");
const read = (file) => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
// One function's source, from its declaration to the next one at its depth.
function body(source, start) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `no "${start}"`);
  const next = source.slice(from + start.length).search(/\n {2}(?:async function |function |const \w+ = useCallback\()/);
  return next === -1 ? source.slice(from) : source.slice(from, from + start.length + next);
}

// What every one of them now reads: the refusal in the server's words, the
// failure when it gave none, and "unanswered" when nothing came back.
const t = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));
assert.deepEqual(await readWrite(t, Promise.resolve(Response.json({ error: "Only the party lead can do that." }, { status: 403 })), "The X-card was not raised."), {
  payload: null,
  error: "Only the party lead can do that.",
  unanswered: false,
});
assert.equal((await readWrite(t, Promise.resolve(new Response("oops", { status: 500 })), "The X-card was not raised.")).error, "The X-card was not raised. The server answered 500.");
assert.equal((await readWrite(t, Promise.reject(new TypeError("Failed to fetch")), "The X-card was not raised.")).error, "The X-card was not raised. The server could not be reached.");

const session = read("app/campaigns/[campaignId]/SessionView.tsx");
const xCard = body(session, "const raiseXCard = useCallback(");
assert.match(xCard, /readWrite\(t, fetch\(`\/api\/campaigns\/\$\{campaignId\}\/safety\/x-card`, \{ method: "POST" \}\), t\("The X-card was not raised\."\)\)/, "the X-card's answer is read");
assert.match(xCard, /setError\(outcome\.error\)/, "a failed X-card says so in the table's error line");
assert.doesNotMatch(session, /void fetch\(`\/api\/campaigns\/\$\{campaignId\}\/safety\/x-card`/, "the X-card is fired and forgotten");

const schedule = read("components/ScheduleSection.tsx");
for (const [name, failure] of [["async function rsvp(", "Your answer was not saved."], ["async function cancel(", "The session was not called off."]]) {
  const source = body(schedule, name);
  assert.ok(source.includes("readWrite(") && source.includes(`t("${failure}")`), `${name} reads its answer`);
  assert.match(source, /setListError\(outcome\.error/, `${name} says a refusal`);
  assert.doesNotMatch(source, /\.catch\(\(\) => undefined\)/, `${name} drops a failed request`);
}
assert.match(schedule, /\{listError \? <p role="alert"/, "the schedule draws the refusal by the sessions it is about");

const lobby = read("app/campaigns/[campaignId]/Lobby.tsx");
for (const [name, failure] of [["async function makeLead(", "The party lead was not changed."], ["async function muteMember(", "That player's mute was not changed."]]) {
  const source = body(lobby, name);
  assert.ok(source.includes("readWrite(") && source.includes(`t("${failure}")`), `${name} reads its answer`);
  assert.match(source, /setError\(outcome\.error/, `${name} says a refusal in the lobby's error line`);
}

const menu = read("components/AccountMenu.tsx");
const logout = body(menu, "async function logout(");
assert.ok(logout.includes("readWrite(") && logout.includes('t("You were not logged out.")'), "Log out reads its answer");
assert.match(logout, /if \(outcome\.error !== null\) \{\s*await appNotice\(outcome\.error\);\s*return;/, "a failed Log out stays signed in and says so");
assert.ok(logout.indexOf("return;") < logout.indexOf("forgetBrowserTableFeats()"), "nothing of the session is forgotten before the server said yes");

const wizard = read("app/setup/SetupWizard.tsx");
const finish = body(wizard, "async function finish(");
assert.ok(finish.includes("readWrite(") && finish.includes('t("The setup was not marked as finished.")'), "the setup's last save is read");
assert.match(finish, /if \(outcome\.error !== null\) \{\s*setSaveError\(outcome\.error\);\s*return;/, "a failed last save keeps the wizard open and says so");

console.log("dropped-refusals: ok");

// The Quests panel's row (QuestsPanel.tsx): whoever steers the story ticks a
// quest's steps, and a done quest's steps are marks. A done quest reads with
// every step done (src/lib/db/quests.ts mapQuest), so a tick switched off
// there read on again at once; marked Active again the quest shows the steps
// it had reached, to tick as before.
import assert from "node:assert/strict";
import { register } from "node:module";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";

register("./lib/register-alias.mjs", import.meta.url);
register("./lib/register-jsx.mjs", import.meta.url);

const { LocaleProvider } = await import("../src/lib/locale.tsx");
const { QuestRow } = await import("../src/app/campaigns/[campaignId]/QuestsPanel.tsx");

const quest = (status, done) => ({
  id: "q1",
  campaignId: "c",
  title: "Escort the cart",
  status,
  objectives: [
    { id: "o1", text: "Meet at the gate", done: done[0] },
    { id: "o2", text: "Reach Holt", done: done[1] },
  ],
  source: "dm",
  sourceRef: "",
  visibility: "party",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const render = async (row, steersStory) => {
  const element = createElement(QuestRow, { quest: row, steersStory, onPatch: () => {}, onRemove: () => {} });
  const stream = await renderToReadableStream(createElement(LocaleProvider, { initialLocale: "en" }, element));
  return new Response(stream).text();
};
const switches = (html) => (html.match(/role="checkbox"/g) ?? []).length;
const marks = (html) => (html.match(/data-static=""/g) ?? []).length;

const open = await render(quest("active", [true, false]), true);
assert.equal(switches(open), 2, "an open quest's steps are ticked by whoever steers the story");
const done = await render(quest("done", [true, true]), true);
assert.equal(switches(done), 0, "a done quest's steps are not switches");
assert.equal(marks(done), 2, "they are marks");
assert.match(done, /2(?:<!-- -->)?\/(?:<!-- -->)?2/, "and the count reads whole");
assert.equal(switches(await render(quest("failed", [true, false]), true)), 2, "a failed quest keeps the steps it reached, and they can be put right");
assert.equal(switches(await render(quest("active", [true, false]), false)), 0, "a player only reads the list");

console.log("test-quests-panel: a done quest's steps are marks; an open or failed quest's are ticked by whoever steers the story");

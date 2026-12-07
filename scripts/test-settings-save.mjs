// Two quick changes in one table-settings group (audit F2). The panel draws
// the server's copy and each control builds its WHOLE group from that copy,
// so a second press made before the first answer came back was built from
// the old copy and undid the first: a toggle flipped back, a tone chip
// vanished, a typed safety line was wiped by the next chip. The saves now
// go one at a time, each sends only the members its press changed, and a
// list is rebuilt on the answer of the save before.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { createSaveQueue, settingsEdit } = await import("../src/app/campaigns/[campaignId]/settings-save-logic.ts");
const { layOver } = await import("../src/lib/schemas/parse-keeping-valid.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// The settings route, as far as these saves go: the body laid over the
// stored value (arrays replace whole), answered a moment later.
function server(initial) {
  const state = { stored: structuredClone(initial), bodies: [] };
  const send = async (edit) => {
    state.bodies.push(structuredClone(edit));
    await new Promise((resolve) => setTimeout(resolve, 5));
    state.stored = layOver(state.stored, edit);
    return { ok: true, settings: structuredClone(state.stored) };
  };
  return { state, send };
}

const onScreen = {
  dmMode: "assisted",
  ttsVoice: "af_heart",
  dmAssist: { narration: true, rules: true, monsters: true },
  gm: { strictness: "standard", tone: [] },
  safety: { xCard: true, lines: [], veils: [], boundaries: "standard" },
  voice: { enabled: false, transcribe: false, rules: { pushToTalk: false, cap: 4 } },
};

await test("a press sends only the members it changed", () => {
  assert.deepEqual(settingsEdit(onScreen, { dmAssist: { ...onScreen.dmAssist, narration: false } }), { dmAssist: { narration: false } });
  assert.deepEqual(
    settingsEdit(onScreen, { voice: { ...onScreen.voice, rules: { ...onScreen.voice.rules, cap: 6 } } }),
    { voice: { rules: { cap: 6 } } },
    "at every depth the route's merge reaches",
  );
  // A setting of its own is sent as it was given, changed or not: the route
  // reads which settings a body names (a new table language brings its
  // voice unless the body names one).
  assert.deepEqual(settingsEdit(onScreen, { dmMode: "assisted", ttsVoice: "af_heart" }), { dmMode: "assisted", ttsVoice: "af_heart" });
  // A group nothing changed in still names its setting, and changes nothing.
  assert.deepEqual(settingsEdit(onScreen, { safety: { ...onScreen.safety } }), { safety: {} });
  assert.deepEqual(layOver(onScreen, { safety: {} }), onScreen);
});

await test("a list is rebuilt on the copy the save before answered with", () => {
  const stale = { gm: { strictness: "standard", tone: [] } };
  const latest = { gm: { strictness: "standard", tone: ["grim"] } };
  assert.deepEqual(settingsEdit(stale, { gm: { ...stale.gm, tone: ["eerie"] } }, latest), { gm: { tone: ["grim", "eerie"] } }, "an entry added to a stale list is added to the latest one");
  const held = { gm: { strictness: "standard", tone: ["grim", "epic"] } };
  assert.deepEqual(settingsEdit(held, { gm: { ...held.gm, tone: ["epic"] } }, { gm: { strictness: "standard", tone: ["grim", "epic", "eerie"] } }), { gm: { tone: ["epic", "eerie"] } }, "an entry taken off is taken off the latest one");
  // With nothing saved in between, the list goes as it was typed, order and all.
  const lines = { safety: { ...onScreen.safety, lines: ["spiders", "gore"] } };
  assert.deepEqual(settingsEdit(lines, { safety: { ...lines.safety, lines: ["gore", "spiders", "drowning"] } }), { safety: { lines: ["gore", "spiders", "drowning"] } });
});

await test("two toggles in one group, pressed before the first answer: both hold", async () => {
  const { state, send } = server(onScreen);
  const queue = createSaveQueue();
  // Both presses are built from the copy on screen, as the panel builds them.
  const first = queue.push(onScreen, { dmAssist: { ...onScreen.dmAssist, narration: false } }, send);
  const second = queue.push(onScreen, { dmAssist: { ...onScreen.dmAssist, rules: false } }, send);
  assert.deepEqual(await first, { drained: false, failed: false }, "the first is not the last");
  assert.deepEqual(await second, { drained: true, failed: false });
  assert.deepEqual(state.stored.dmAssist, { narration: false, rules: false, monsters: true });
  assert.deepEqual(state.bodies, [{ dmAssist: { narration: false } }, { dmAssist: { rules: false } }]);
});

await test("two tone chips pressed before the first answer: both are kept", async () => {
  const { state, send } = server(onScreen);
  const queue = createSaveQueue();
  void queue.push(onScreen, { gm: { ...onScreen.gm, tone: [...onScreen.gm.tone, "grim"] } }, send);
  await queue.push(onScreen, { gm: { ...onScreen.gm, tone: [...onScreen.gm.tone, "eerie"] } }, send);
  assert.deepEqual(state.stored.gm, { strictness: "standard", tone: ["grim", "eerie"] });
});

await test("a typed safety line, then a chip: the line is kept", async () => {
  const { state, send } = server(onScreen);
  const queue = createSaveQueue();
  void queue.push(onScreen, { safety: { ...onScreen.safety, lines: ["spiders"] } }, send);
  await queue.push(onScreen, { safety: { ...onScreen.safety, boundaries: "mature" } }, send);
  assert.deepEqual(state.stored.safety, { xCard: true, lines: ["spiders"], veils: [], boundaries: "mature" });
});

await test("the saves go one at a time, and a refused one does not stop the next", async () => {
  const { state, send } = server(onScreen);
  let inFlight = 0;
  let most = 0;
  const counted = async (edit) => {
    inFlight += 1;
    most = Math.max(most, inFlight);
    const answer = "ttsVoice" in edit ? { ok: false, settings: null } : await send(edit);
    await Promise.resolve();
    inFlight -= 1;
    return answer;
  };
  const queue = createSaveQueue();
  void queue.push(onScreen, { gm: { ...onScreen.gm, tone: ["grim"] } }, counted);
  void queue.push(onScreen, { ttsVoice: "nobody" }, counted);
  const last = await queue.push(onScreen, { gm: { ...onScreen.gm, tone: ["eerie"] } }, counted);
  assert.equal(most, 1);
  assert.deepEqual(last, { drained: true, failed: true }, "the run says one of its saves was refused");
  assert.deepEqual(state.stored.gm.tone, ["grim", "eerie"], "the save after a refusal still builds on the last answer");
  // A save that throws is a failed save, never a stuck queue.
  const thrown = await queue.push(onScreen, { ttsVoice: "x" }, async () => {
    throw new Error("offline");
  });
  assert.deepEqual(thrown, { drained: true, failed: true });
  assert.deepEqual(await queue.push(onScreen, { dmAssist: { ...onScreen.dmAssist, monsters: false } }, send), { drained: true, failed: false });
});

await test("once the screen has the server's copy again, a press is built on the screen", async () => {
  const { state, send } = server(onScreen);
  const queue = createSaveQueue();
  await queue.push(onScreen, { gm: { ...onScreen.gm, tone: ["grim"] } }, send);
  // Somebody else (a co-GM, an agent) clears the tones, and the stream
  // brings that copy to the screen.
  state.stored = layOver(state.stored, { gm: { tone: [] } });
  const fresh = structuredClone(state.stored);
  queue.screenChanged();
  await queue.push(fresh, { gm: { ...fresh.gm, tone: ["epic"] } }, send);
  assert.deepEqual(state.stored.gm.tone, ["epic"], "the queue's old answer does not bring grim back");
});

await test("the panel saves through the queue, from the copy on screen", () => {
  const panel = fs.readFileSync(new URL("../src/app/campaigns/[campaignId]/GameSettingsPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /createSaveQueue<GameSettings>\(\)/);
  assert.match(panel, /saves\.push\(settings, update, send\)/);
  assert.match(panel, /saves\.screenChanged\(\)/);
  assert.doesNotMatch(panel, /body: JSON\.stringify\(update\)/, "the panel posts a press's whole group again");
});

console.log(`test-settings-save: ${passed} passed`);

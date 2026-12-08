// Issue 1186: the table's voice call held through the character builder.
// The builder was a route of its own, so opening it from the lobby (Build,
// Edit, Switch, Add another) unmounted the campaign page and the call with
// it: everyone else stopped hearing the player, and the builder had no voice
// controls. Starting the adventure hung everyone up the same way, because the
// lobby's call and the table's were two calls in two components. The call
// now belongs to the campaign page and the builder opens inside it.
//
// The Voice Builder Table (seed.mjs, one per viewport) is a lobby with voice
// on, the player seated with a ready hero and the lead with none. The server
// runs mesh voice for the run; the microphone is an oscillator. Whether the
// lead is on the call is asked of the server, through the player's session,
// which is what everyone else at the table hears.
import { check, eventually, signIn, sleep } from "../lib.mjs";

function rigMicrophone() {
  if (window.__voiceBuilderRig) return;
  window.__voiceBuilderRig = true;
  const source = new window.AudioContext();
  navigator.mediaDevices.getUserMedia = async () => {
    const node = source.createMediaStreamDestination();
    const tone = source.createOscillator();
    tone.connect(node);
    tone.start();
    return node.stream;
  };
}

export default {
  name: "voice-builder",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, api, base, ids, root, viewport } = t;
    const tableId = ids.voiceBuilderTables[viewport];
    const voice = (route) => `${base}/api/campaigns/${tableId}/voice${route}`;
    const before = await (await api.get(`${base}/api/admin/settings`)).json();
    const previous = { voiceChat: { enabled: before.voiceChat?.enabled ?? "", mode: before.voiceChat?.mode ?? "" } };
    const player = await page.context().browser().newContext();
    const leaves = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/voice\/(mesh\/)?leave$/.test(request.url())) leaves.push(request.url());
    });
    try {
      const switched = await api.patch(`${base}/api/admin/settings`, { data: { voiceChat: { enabled: "on", mode: "mesh" } } });
      check(switched.ok(), `switching the server to mesh voice answered ${switched.status()}`);
      await signIn(player, base, ids.player, ids.password);
      if (t.app) await sleep(31_000);

      // The roster as the rest of the table has it.
      const leadOnCall = async () => {
        const { peers } = await (await player.request.get(voice(""))).json();
        return Boolean(peers?.some((peer) => peer.username === ids.lead));
      };
      // Held for a moment: a hang-up is a cleanup and a request after it.
      const stillOnCall = async (where) => {
        await sleep(2_000);
        check(leaves.length === 0, `nothing hung the call up ${where} (${leaves.join(", ")})`);
        check(await leadOnCall(), `the table still hears the lead ${where}`);
      };
      const visible = (selector) => page.locator(`${root}${selector}`).locator("visible=true").first();
      const named = (pattern) => page.locator(`${root}a, ${root}button`).filter({ hasText: pattern }).locator("visible=true").first();
      const push = async (route) => {
        if (t.app) await page.evaluate((to) => window.odmShell.navigation.push(to), route);
        else await page.evaluate((to) => window.history.pushState(null, "", to), route);
      };

      await t.open(`/campaigns/${tableId}`);
      await page.evaluate(rigMicrophone);
      const panel = page.locator(`${root}[data-voice-panel]`).first();
      await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the lobby's voice panel" });
      await t.tap(panel.getByRole("button", { name: "Join", exact: true }));
      await eventually(() => panel.getByRole("button", { name: "Leave voice", exact: true }).count(), { label: "the lead on the call" });
      await eventually(leadOnCall, { label: "the table hearing the lead" });

      // ---- Build your own, from the lobby ----
      await t.tap(visible('[data-hero-route="build"]'));
      await eventually(() => visible("[data-builder-root]").count(), { timeoutMs: 30_000, label: "the builder" });
      await stillOnCall("in the builder");
      // The builder carries the call's controls, the table header's button.
      const dock = visible('[data-tour="header-voice"]');
      check(await dock.count(), "the builder shows the voice button");
      await t.shot("builder");
      check(/on the call/i.test((await dock.getAttribute("aria-label")) ?? "") || (await dock.evaluate((node) => node.classList.contains("session-hbtn-call"))), "the voice button says the lead is on the call");
      await t.tap(dock);
      const menu = visible('[role="dialog"] [data-voice-panel]');
      await eventually(() => menu.count(), { label: "the voice menu over the builder" });
      check(await menu.getByRole("button", { name: "Leave voice", exact: true }).count(), "the menu over the builder is the live call");
      await t.shot("builder-voice");
      await page.keyboard.press("Escape");
      await eventually(async () => !(await menu.count()), { label: "the voice menu closed" });

      await t.tap(named(/Back to the lobby/));
      // The lobby's own panel, not the builder dock's on its way out.
      const lobbyPanel = visible("section [data-voice-panel]");
      await eventually(() => lobbyPanel.count(), { timeoutMs: 30_000, label: "the lobby again" });
      await eventually(() => lobbyPanel.getByRole("button", { name: "Leave voice", exact: true }).count(), { timeoutMs: 5_000, label: "the lobby's panel still on the call" });
      await stillOnCall("back in the lobby");

      // ---- a hero from the library, seated from the builder's chooser ----
      await t.tap(visible('[data-hero-route="library"]'));
      const chooser = visible("[data-hero-chooser]");
      await eventually(() => chooser.count(), { timeoutMs: 30_000, label: "the hero chooser" });
      await t.tap(chooser.locator(`[data-hero-pick="${ids.library}"]`));
      const sheet = visible("[data-join-confirm]");
      await eventually(async () => (await sheet.count()) && (await sheet.getAttribute("aria-busy")) === "false", { timeoutMs: 20_000, label: "the confirm sheet's check" });
      // The snapshot the seat asks for afterwards meets a network blip: the
      // lobby stays (the stream carries the seat) instead of an error page
      // taking its place, and the call with it.
      const snapshot = new RegExp(`/api/campaigns/${tableId}(\\?.*)?$`);
      let blips = 0;
      await page.route(
        (url) => snapshot.test(url.href),
        (route) => {
          if (route.request().method() === "GET" && blips === 0) {
            blips += 1;
            return route.abort("failed");
          }
          return route.fallback();
        },
      );
      await t.tap(sheet.locator("[data-join-take]"));
      const ready = visible("button[aria-pressed]");
      await eventually(async () => (await ready.count()) && /Ready up/i.test(await ready.textContent()), { timeoutMs: 30_000, label: "the lobby with the lead seated" });
      check(blips === 1, `the refresh after the seat met the blip (${blips})`);
      check(!(await page.getByText("Could not reach the server.").count()), "a blip after the seat keeps the lobby");
      await page.unrouteAll({ behavior: "ignoreErrors" });
      check(!/\/character/.test((await t.url()).pathname) && !(await t.url()).searchParams.get("view"), "the seat lands back on the lobby");
      await stillOnCall("after taking a seat");

      // ---- the adventure starts ----
      await t.tap(ready);
      await eventually(async () => (await ready.getAttribute("aria-pressed")) === "true", { label: "the lead ready" });
      const started = await api.patch(`${base}/api/campaigns/${tableId}`, { data: { status: "active" } });
      check(started.ok(), `starting the adventure answered ${started.status()}`);
      const header = visible('[data-tour="header-voice"]');
      await eventually(async () => (await header.count()) && (await header.evaluate((node) => node.classList.contains("session-hbtn-call"))), {
        timeoutMs: 30_000,
        label: "the table header showing the lead on the call",
      });
      await stillOnCall("once the adventure starts");

      // ---- the builder over a table in play (the join gate's doors) ----
      // Audit F7: the line being typed is still in the box afterwards. The
      // builder draws in the table's place, and the table took it with it.
      const box = visible(".session-well textarea");
      await eventually(async () => (await box.count()) && (await box.isEnabled()), { timeoutMs: 30_000, label: "the table's composer, open" });
      const typed = "I check the door for tr";
      // The GM's opening turn starts with the adventure and holds the box
      // while it writes, redrawing it: a line typed just before that went
      // with it, before the builder was ever opened. Type it again until
      // the box keeps it.
      await eventually(async () => {
        if ((await box.inputValue()) !== typed) await box.fill(typed);
        await page.waitForTimeout(400);
        return (await box.inputValue()) === typed;
      }, { timeoutMs: 30_000, label: "the composer keeping the typed line" });
      await push(`/campaigns/${tableId}?view=character`);
      await eventually(() => chooser.count(), { timeoutMs: 30_000, label: "the hero chooser over the table" });
      check(await visible('[data-tour="header-voice"]').count(), "the builder over the table shows the voice button");
      await stillOnCall("in the builder over the table");
      await t.tap(named(/Back to the table/));
      await eventually(async () => (await header.count()) && !(await chooser.count()), { timeoutMs: 30_000, label: "the table again" });
      await stillOnCall("back at the table");
      await eventually(() => box.count(), { timeoutMs: 30_000, label: "the composer again" });
      check((await box.inputValue()) === typed, `the unsent line is still in the box after the builder ("${await box.inputValue()}")`);
      await box.fill("");
      await t.shot("table");
    } finally {
      await player.request.post(voice("/mesh/leave"), { data: {} }).catch(() => {});
      await api.post(voice("/mesh/leave"), { data: {} }).catch(() => {});
      await api.patch(`${base}/api/admin/settings`, { data: previous }).catch(() => {});
      await player.close().catch(() => {});
    }
  },
};

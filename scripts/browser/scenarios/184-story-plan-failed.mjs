// A story plan that could not be written is told to the lead (the arc-run
// fixes). A full campaign began with no story arc at all: the storyteller's
// plan was unreadable twice, and only the server's log said so. The Story
// tab's arc card showed "No story arc yet", as it does before the first
// scene of any campaign.
//
// Now the card says what failed and why, and offers the way to ask again
// that fits: "Plot the arc again" where there is no plan, "Plan the next act
// now" where an act is played out and the next could not be planned (the
// arc as written is kept). The lead also gets a line in their notifications.
// While the storyteller is plotting the card says so and looks again by
// itself. Once a plan is written the notice goes.
//
// Legible night and day, finger-sized on a phone, reachable by keyboard,
// clean under axe, and the notice moves in.
import http from "node:http";
import { axeViolations, check, eventually, freePort, openPanelTab, untilStill } from "../lib.mjs";

const step = (kind, text) => ({ kind, text });
const boss = (name) => ({ name, detail: "A skeletal automaton", kind: "construct" });
const PLAN = {
  title: "The Drowned Bell",
  premise: "A bell that should be silent has begun to ring beneath the black lake.",
  stakes: "When the ward breaks, the lake takes the shore.",
  antagonist: "The Tidefather, bound beneath the drowned chapel.",
  actPlan: [
    { title: "Water Walkers", place: "Harrowmere", milestone: "The undercroft is found", boss: boss("The Tide-Spawn"), allies: [], hooks: [] },
    { title: "The Flooded Quarter", place: "The drowned quarter", milestone: "The rite is learned", boss: boss("The Wardenless"), allies: [], hooks: [] },
    { title: "The Shattered Chapel", place: "The chapel", milestone: "The choice is made", boss: boss("The Tidefather"), allies: [], hooks: [] },
  ],
  finale: "In the shattered chapel the party must choose.",
  finaleBoss: boss("The Tidefather"),
  cast: [{ name: "Ferryman Corl", role: "old ferryman", agenda: "row one last passenger across" }],
  subArcs: [{ name: "The Ferry Job", goal: "Find out what is pulling people into the water", hook: "The bell is a signal", beats: ["Talk to the families"] }],
};
const OPENING = {
  beats: [
    { text: "The party arrives on the evening ferry.", waypoints: [step("place", "Harrowmere ferry house")] },
    { text: "The residue on the lake points above the old chapel.", waypoints: [step("place", "The open lake")] },
    { text: "Three drowned corpses drag swimmers under.", waypoints: [step("fight", "The Tide-Spawn")] },
  ],
  events: [],
};
const NEXT_ACT = {
  beats: [
    { text: "The drowned quarter's gates are reached on foot.", waypoints: [step("place", "The gate arch")] },
    { text: "A dry side-chamber holds a scholar who knows the way.", waypoints: [step("place", "The dry side-chamber")] },
    { text: "The Wardenless bars the flooded gallery.", waypoints: [step("fight", "The Wardenless")] },
  ],
  title: "The Flooded Quarter",
  milestone: "The rite is learned",
  finale: "The way to the chapel is open.",
  bossEvent: null,
  newEvents: [],
  newCast: [],
};

// The stand-in storyteller: no plan at all while `broken`, a plan after.
function storyteller(port, state) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const system = String(body.messages?.[0]?.content ?? "");
      const reply = state.broken
        ? "I would open with a storm over the lake."
        : /writing the opening act/.test(system)
          ? OPENING
          : /has finished the current act/.test(system)
            ? NEXT_ACT
            : /You plot the secret story saga/.test(system)
              ? PLAN
              : {};
      const content = typeof reply === "string" ? reply : JSON.stringify(reply);
      if (body.stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
        res.end("data: [DONE]\n\n");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

export default {
  name: "story-plan-failed",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport, touch } = t;
    const tables = ids.arcPlanTables[viewport];
    const port = await freePort();
    const state = { broken: true };
    const model = await storyteller(port, state);
    // The host's own storyteller, as it was: the card offers plotting only on
    // a host that has one, so the run's host is pointed at the stand-in too
    // and put back after.
    const before = await (await api.get(`${base}/api/admin/settings`)).json().catch(() => ({}));
    const found = { provider: before?.text?.provider ?? "", customBaseUrl: before?.text?.customBaseUrl ?? "", customModel: before?.text?.customModel ?? "" };
    try {
      const hosted = await api.patch(`${base}/api/admin/settings`, { data: { text: { provider: "custom", customBaseUrl: `http://127.0.0.1:${port}/v1`, customModel: "plan-test-model" } } });
      check(hosted.ok(), `pointing the host's storyteller at the stand-in answered ${hosted.status()}`);
      for (const id of [tables.bare, tables.waiting]) {
        const pointed = await api.patch(`${base}/api/campaigns/${id}/story-settings`, { data: { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${port}/v1`, customModel: "plan-test-model" } });
        check(pointed.ok(), `pointing the table at the stand-in answered ${pointed.status()}`);
      }
      const read = async (id) => (await api.get(`${base}/api/campaigns/${id}/arc`)).json();

      // Opens the table's Story tab on its arc card, expanded.
      const openCard = async (id) => {
        await t.open(`/campaigns/${id}`);
        await openPanelTab(t, "story");
        const toggle = page.getByRole("button", { name: /GM story arc/ }).locator("visible=true").first();
        await eventually(() => toggle.count(), { timeoutMs: 30_000, label: "the arc card" });
        if ((await toggle.getAttribute("aria-expanded")) !== "true") {
          await t.tap(toggle);
        }
        return toggle;
      };
      const notice = (what) => page.locator(`${root}[data-arc-plan-failed="${what}"]`).locator("visible=true").first();

      // ---- no plan at all: the storyteller answers with no plan, twice ----
      check((await read(tables.bare)).planning === null, "nothing has failed before anyone asked");
      await openCard(tables.bare);
      const plot = page.getByRole("button", { name: "Regenerate arc" }).locator("visible=true").first();
      // The app keeps what the host said about its storyteller for half a
      // minute, and that answer was given before the stand-in was named:
      // leaving and coming back asks again once it has aged out.
      const offered = () => eventually(() => plot.count(), { timeoutMs: 8_000 }).then(() => true, () => false);
      await eventually(
        async () => {
          if (await offered()) return true;
          await t.open("/");
          await openCard(tables.bare);
          return false;
        },
        { timeoutMs: 90_000, label: "the button that plots an arc" },
      );
      check((await notice("saga").count()) === 0, "no notice where nothing failed");
      await t.tap(plot);
      await eventually(() => notice("saga").count(), { timeoutMs: 60_000, label: "the notice that the plan could not be written" });
      // It moves in, as the panel's other banners do.
      const moving = await notice("saga").evaluate((element) => getComputedStyle(element).animationName);
      check(moving && moving !== "none", `the notice animates in (${moving})`);
      const told = ((await notice("saga").textContent()) ?? "").replace(/\s+/g, " ");
      check(/The story's plan could not be written\./.test(told), `it says what failed (${told})`);
      check(/The storyteller's answer was not a plan that could be read, twice over\./.test(told), "and why");
      check(/Play goes on without a plan until one is written\./.test(told), "and what happens meanwhile");
      check((await notice("saga").getAttribute("role")) === "status", "a screen reader is told");
      const again = page.getByRole("button", { name: "Plot the arc again" }).locator("visible=true").first();
      await eventually(() => again.count(), { label: "the button, named for asking again" });
      check((await page.getByRole("button", { name: "Plan the next act now" }).count()) === 0, "with no plan there is no next act to ask for");
      if (touch) {
        // The height it lays out at: the notice is still settling in, and its
        // rectangle on the screen is read under it (39.4px on a slow runner).
        const height = await again.evaluate((element) => element.offsetHeight);
        check(height >= 40, `the button is a finger's height (${height})`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(overflow <= 1, `the table scrolls sideways on a phone by ${overflow}px`);
      } else {
        await again.focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Shift+Tab");
        const ring = await again.evaluate((element) => {
          const style = getComputedStyle(element);
          return { active: document.activeElement === element, visible: element.matches(":focus-visible"), outline: style.outlineStyle, shadow: style.boxShadow };
        });
        check(ring.active && ring.visible && (ring.outline !== "none" || ring.shadow !== "none"), `the button shows a focus ring by keyboard (${JSON.stringify(ring)})`);
      }
      const found = await axeViolations(page, `${root}[data-arc-plan-failed]`);
      check(!found.length, `axe on the notice: ${found.map((entry) => entry.id).join(", ")}`);
      await untilStill(page);
      await t.shot("no-plan");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot("no-plan-day");
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));

      // The lead is told where they will see it wherever they are.
      const bell = await (await api.get(`${base}/api/notifications`)).json();
      const lines = (bell.notifications ?? bell.items ?? []).map((entry) => entry.body);
      check(lines.some((line) => /No Plan Table .*: the story's plan could not be written, because the storyteller's answer was not a plan that could be read/.test(line)), `the lead has a notification (${lines.slice(0, 3).join(" | ")})`);
      const failure = (await read(tables.bare)).planning;
      check(failure?.what === "saga" && failure?.reason === "unreadable", `the route says what failed (${JSON.stringify(failure)})`);

      // Asked again with a storyteller that answers: the plan, and no notice.
      state.broken = false;
      await t.tap(again);
      await eventually(async () => (await read(tables.bare)).arc !== null, { timeoutMs: 60_000, label: "the plan written" });
      await eventually(() => page.getByText("A bell that should be silent has begun to ring beneath the black lake.").locator("visible=true").count(), { timeoutMs: 30_000, label: "the plan on the card" });
      check((await page.locator(`${root}[data-arc-plan-failed]`).count()) === 0, "the notice is gone once a plan is written");
      check((await read(tables.bare)).planning === null, "and the route says nothing failed");
      await untilStill(page);
      await t.shot("planned");

      // ---- an act played out, and the next could not be planned -------------
      state.broken = true;
      const asked = await api.post(`${base}/api/campaigns/${tables.waiting}/arc`, { data: { action: "plan_next" } });
      check(asked.status() === 202, `asking for the next act answered ${asked.status()}`);
      await eventually(async () => (await read(tables.waiting)).planning?.what === "act", { timeoutMs: 60_000, label: "the act's failure on record" });
      const before = (await read(tables.waiting)).arc;
      check(before.beats.length === 2 && before.acts === 1, "the arc as written is kept");
      await openCard(tables.waiting);
      await eventually(() => notice("act").count(), { timeoutMs: 30_000, label: "the notice that the next act could not be planned" });
      const actTold = ((await notice("act").textContent()) ?? "").replace(/\s+/g, " ");
      check(/The story's next act could not be planned\./.test(actTold) && /it is tried again when the chapter closes\./.test(actTold), `it says what failed and that it is tried again (${actTold})`);
      const next = notice("act").getByRole("button", { name: "Plan the next act now" });
      check((await next.count()) === 1, "the way to ask now is in the notice");
      if (touch) {
        const height = await next.evaluate((element) => element.offsetHeight);
        check(height >= 40, `Plan the next act now is a finger's height (${height})`);
      }
      const foundAct = await axeViolations(page, `${root}[data-arc-plan-failed]`);
      check(!foundAct.length, `axe on the act's notice: ${foundAct.map((entry) => entry.id).join(", ")}`);
      // The notice sits under the whole plan: bring it up for the picture.
      await next.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("no-next-act");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot("no-next-act-day");
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));

      state.broken = false;
      await t.tap(next);
      await eventually(async () => (await read(tables.waiting)).arc.acts === 2, { timeoutMs: 60_000, label: "the next act planned" });
      const after = (await read(tables.waiting)).arc;
      check(after.beats[0].text === before.beats[0].text && after.beats[1].status === "done", "the played act is as it was");
      check(after.beats.at(-1).waypoints.some((waypoint) => waypoint.kind === "fight" && /Wardenless/.test(waypoint.text)), "and the new act ends on its boss");
      await eventually(() => page.getByText("The Wardenless bars the flooded gallery.").locator("visible=true").count(), { timeoutMs: 30_000, label: "the new act on the card" });
      check((await page.locator(`${root}[data-arc-plan-failed]`).count()) === 0, "the notice is gone once the act is planned");
      await untilStill(page);
      await t.shot("next-act-planned");
    } finally {
      await api.patch(`${base}/api/admin/settings`, { data: { text: found } }).catch(() => undefined);
      await new Promise((resolve) => model.close(resolve));
    }
  },
};

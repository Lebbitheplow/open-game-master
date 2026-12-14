// Issue 1227: the Plan scope of Ask the GM. At a table an AI narrates, the
// lead who steers it is offered a "Plan" chip beside Story, Rules and My
// sheet. With it picked the box talks the plan over with the GM, the "Seen
// by" choice goes (a planning ask is always private) and the answer may
// carry proposals, each with Approve and Decline. Approve sends what the
// hand control sends: a beat is reworded in the arc, a fact only the GM
// knows is written, a direction is armed for the next turn. A proposal the
// server refuses (a played beat) shows the refusal's words and stays open.
// Nothing changes before the click. A beat is skipped and a beat is added
// from their cards too. The chip is not there at a table a person runs, alone
// or with the AI's help (an assisted table), and the server refuses the scope
// for a player. Legible night and day, finger-sized on a phone, reachable by
// keyboard, clean under axe.
import http from "node:http";
import { request } from "playwright-core";
import { axeViolations, check, eventually, freePort, untilStill } from "../lib.mjs";

const REWORDED = "The party finds the foreman's ledger hidden at the old mill.";
const FACT = "Baron Oswin is the patron who hired the party.";
const DIRECTION = "Open with the baron's rider waiting at the bridge.";
const ADDED = "The miners' families riot in the square.";

// The stand-in GM: a planning answer with proposals, by what was asked.
export function planningModel(port) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const sent = String(body.messages?.at(-1)?.content ?? "");
      const question = sent.slice(sent.lastIndexOf("QUESTION:"));
      const reply = /arrival/.test(question)
        ? { answer: "The arrival already happened at the table, but here is the change you asked for.", citations: [], propose: [{ kind: "reword_beat", beat: 1, text: "The party never reached Brackwater." }] }
        : /riot/.test(question)
          ? { answer: "The baron's men can stay home. I have proposed skipping that beat and adding the riot.", citations: [], propose: [{ kind: "skip_beat", beat: 4 }, { kind: "add_beat", act: 2, text: ADDED }] }
          : {
            answer: "The mill works: the foreman can hide the ledger there, so the clue still reaches them. I have proposed the beat, the secret and an opening.",
            citations: [{ kind: "plan", ref: "beat:3", quote: "The party finds the foreman's ledger in the mine." }],
            propose: [
              { kind: "reword_beat", beat: 3, text: REWORDED },
              { kind: "fact", subject: "Baron Oswin", text: FACT },
              { kind: "direction", text: DIRECTION },
              { kind: "move_beat", beat: 3, direction: "up" },
            ],
            };
      const content = JSON.stringify(reply);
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
  name: "ask-plan",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport, touch } = t;
    const tableId = ids.planTables[viewport];
    const campaign = `${base}/api/campaigns/${tableId}`;
    const port = await freePort();
    const model = await planningModel(port);
    const playerApi = await request.newContext();
    try {
      const pointed = await api.patch(`${campaign}/story-settings`, { data: { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${port}/v1`, customModel: "planning-test-model" } });
      check(pointed.ok(), `pointing the table at the stand-in answered ${pointed.status()}`);
      const arc = async () => (await (await api.get(`${campaign}/arc`)).json()).arc;
      const before = await arc();
      check(before.beats[2].text === "The party finds the foreman's ledger in the mine.", `the seeded arc: ${before.beats[2].text}`);

      await t.open(`/campaigns/${tableId}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table" });
      const tableTab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: /^table$/i }).locator("visible=true").first();
      if (await tableTab.count()) {
        await t.tap(tableTab);
      }
      const dock = page.locator(`${root}[data-ask-dock]`).locator("visible=true").first();
      await eventually(() => dock.count(), { timeoutMs: 20_000, label: "the Ask strip" });
      const toggle = dock.locator('[data-tour="ask-dm"]');
      if ((await toggle.getAttribute("aria-expanded")) !== "true") {
        await t.tap(toggle);
      }
      const about = dock.getByRole("group", { name: "About" });
      const seenBy = dock.getByRole("group", { name: "Seen by" });
      const plan = about.getByRole("button", { name: "Plan", exact: true });
      await eventually(() => plan.count(), { label: "the Plan chip" });
      const chips = (await about.getByRole("button").allTextContents()).map((text) => text.trim());
      check(chips.join("|") === "Auto|Story|Rules|My sheet|Plan", `the chips in order (${chips.join("|")})`);
      check(await seenBy.isVisible(), "Seen by is offered before Plan is picked");

      await t.tap(plan);
      check((await plan.getAttribute("aria-pressed")) === "true", "the Plan chip says it is picked");
      check(!(await seenBy.isVisible()), "Seen by is not offered for a planning ask, which is always private");
      check(await dock.getByText("Planning is seen only by you.").isVisible(), "the strip says a planning ask is private");
      check(/reads the secret plan/.test((await dock.textContent()) ?? ""), "the strip says what planning reads");
      const box = dock.getByRole("textbox", { name: /Talk the plan over with the GM/ });
      check((await box.count()) === 1, "the box is named for planning");
      if (touch) {
        const size = await plan.boundingBox();
        check(size && size.height >= 40, `the Plan chip is a finger's height (${size?.height})`);
      }

      // The answer and what it proposes. Nothing has changed yet.
      await box.fill("The party skipped the mine. Could beat 3 happen at the mill instead?");
      await t.tap(dock.getByRole("button", { name: "Ask", exact: true }));
      const cards = dock.locator("li[data-proposal]");
      await eventually(async () => (await cards.count()) === 3, { timeoutMs: 30_000, label: "the three proposals that hold up (the fourth, a move, is dropped)" });
      const reword = cards.nth(0);
      const fact = cards.nth(1);
      const direction = cards.nth(2);
      const rewordText = (await reword.textContent()) ?? "";
      check(/Reword beat 3/.test(rewordText) && rewordText.includes("The party finds the foreman's ledger in the mine.") && rewordText.includes(REWORDED), `the proposal shows the beat as it is and as proposed: ${rewordText}`);
      check(/A fact only the GM knows/.test((await fact.textContent()) ?? "") && ((await fact.textContent()) ?? "").includes(FACT), "the fact proposal reads as one");
      check(/A direction for the next turn/.test((await direction.textContent()) ?? ""), "the direction proposal reads as one");
      check((await arc()).beats[2].text === before.beats[2].text, "the arc is unchanged before any approval");
      const entry = dock.locator("li.panel").filter({ hasText: "Could beat 3 happen at the mill" }).first();
      check(/Only you/.test((await entry.textContent()) ?? ""), "the planning ask is marked as only the asker's");
      const approve = reword.getByRole("button", { name: "Approve: Reword beat 3" });
      const decline = reword.getByRole("button", { name: "Decline: Reword beat 3" });
      check((await approve.count()) === 1 && (await decline.count()) === 1, "Approve and Decline are named for what they act on");
      check(((await approve.textContent()) ?? "").trim() === "Approve", "the visible label is the plain word");
      if (touch) {
        for (const button of [approve, decline]) {
          const size = await button.boundingBox();
          check(size && size.height >= 40, `a proposal's button is a finger's height (${size?.height})`);
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(overflow <= 1, `the table scrolls sideways on a phone by ${overflow}px`);
      } else {
        // Reached by Tab from the control before it, with a ring to show it.
        await approve.focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Shift+Tab");
        const ring = await approve.evaluate((element) => {
          const style = getComputedStyle(element);
          return { active: document.activeElement === element, visible: element.matches(":focus-visible"), outline: style.outlineStyle, shadow: style.boxShadow };
        });
        check(ring.active && ring.visible && (ring.outline !== "none" || ring.shadow !== "none"), `Approve shows a focus ring by keyboard (${JSON.stringify(ring)})`);
      }
      await approve.scrollIntoViewIfNeeded();
      await untilStill(page);
      const night = await axeViolations(page, `${root}[data-ask-dock]`);
      check(!night.length, `axe on the Ask strip: ${night.map((found) => found.id).join(", ")}`);
      await t.shot("proposals-night");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      const day = await axeViolations(page, `${root}[data-ask-dock]`);
      check(!day.length, `axe on the Ask strip by day: ${day.map((found) => found.id).join(", ")}`);
      await t.shot("proposals-day");

      // Approve the beat: the arc's own route makes the change.
      await t.tap(approve);
      await eventually(async () => (await reword.getAttribute("data-state")) === "approved", { timeoutMs: 20_000, label: "the proposal marked approved" });
      check((await arc()).beats[2].text === REWORDED, "the beat is reworded in the arc");
      check(/Approved\. It is in Story, Chapters\./.test((await reword.textContent()) ?? ""), "the card says where the change went");
      check((await reword.getByRole("button").count()) === 0, "an approved proposal offers nothing more");
      await untilStill(page);
      await t.shot("approved-day");
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await untilStill(page);
      await t.shot("approved-night");

      // The fact: written as one only the GM knows.
      await t.tap(fact.getByRole("button", { name: /^Approve:/ }));
      await eventually(async () => (await fact.getAttribute("data-state")) === "approved", { timeoutMs: 20_000, label: "the fact marked approved" });
      const secrets = (await (await api.get(`${campaign}/facts?secrets=1`)).json()).facts;
      const written = secrets.find((entry) => entry.fact === FACT);
      check(written?.knownBy === "dm", `the fact is the GM's alone (${JSON.stringify(written?.knownBy)})`);
      const signed = await playerApi.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the player's sign-in answered ${signed.status()}`);
      const seen = (await (await playerApi.get(`${campaign}/facts?secrets=1`)).json()).facts;
      check(!seen.some((entry) => entry.fact === FACT), "a player is not sent the approved fact");

      // The direction: armed for the next turn, as the composer's private one is.
      await t.tap(direction.getByRole("button", { name: /^Approve:/ }));
      await eventually(async () => (await direction.getAttribute("data-state")) === "approved", { timeoutMs: 20_000, label: "the direction marked approved" });
      const armed = await (await api.get(`${campaign}/director`)).json();
      check(armed.armed === true && armed.absoluteCommand === DIRECTION, `the direction is armed (${JSON.stringify(armed)})`);

      // A beat skipped and a beat added, from their cards: the same route.
      await box.fill("Drop the baron's men and have the families riot instead.");
      await t.tap(dock.getByRole("button", { name: "Ask", exact: true }));
      const skipCard = dock.locator("li[data-proposal]").filter({ hasText: "Skip beat 4" }).first();
      const addCard = dock.locator("li[data-proposal]").filter({ hasText: "Add a beat to act 2" }).first();
      await eventually(async () => (await skipCard.count()) === 1 && (await addCard.count()) === 1, { timeoutMs: 30_000, label: "the skip and the add proposals" });
      check(((await skipCard.textContent()) ?? "").includes("The baron's men come for the ledger."), "the skip shows the beat it would skip");
      check(((await addCard.textContent()) ?? "").includes(ADDED), "the add shows the new beat");
      await skipCard.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("skip-and-add");
      await t.tap(skipCard.getByRole("button", { name: "Approve: Skip beat 4" }));
      await eventually(async () => (await skipCard.getAttribute("data-state")) === "approved", { timeoutMs: 20_000, label: "the skip marked approved" });
      check((await arc()).beats[3].status === "skipped", "the beat is skipped in the arc");
      await t.tap(addCard.getByRole("button", { name: "Approve: Add a beat to act 2" }));
      await eventually(async () => (await addCard.getAttribute("data-state")) === "approved", { timeoutMs: 20_000, label: "the add marked approved" });
      const added = (await arc()).beats.filter((beat) => beat.text === ADDED);
      check(added.length === 1 && added[0].act === 2 && added[0].status === "pending", `the beat is added once, to act 2 (${JSON.stringify(added)})`);
      check((await arc()).acts === 2, "no act was added");

      // A proposal the hand edit would refuse says so in the server's words.
      await box.fill("Undo the arrival for me.");
      await t.tap(dock.getByRole("button", { name: "Ask", exact: true }));
      const refusedCard = dock.locator('li[data-proposal][data-state="open"]').filter({ hasText: "Reword beat 1" }).first();
      await eventually(() => refusedCard.count(), { timeoutMs: 30_000, label: "the proposal on a played beat" });
      await t.tap(refusedCard.getByRole("button", { name: /^Approve:/ }));
      const alert = refusedCard.getByRole("alert");
      await eventually(() => alert.count(), { timeoutMs: 20_000, label: "the refusal" });
      check(((await alert.textContent()) ?? "").includes("That beat already played. Its text is part of the record now."), `the refusal's own words: ${await alert.textContent()}`);
      // The words are in view: they land under the buttons of the last card,
      // which sat at the foot of the thread's list, one line out of sight.
      const inView = () =>
        alert.evaluate((element) => {
          const list = element.closest(".overflow-y-auto");
          const words = element.getBoundingClientRect();
          const frame = list.getBoundingClientRect();
          return words.height > 0 && words.top >= frame.top - 1 && words.bottom <= frame.bottom + 1;
        });
      await eventually(inView, { timeoutMs: 5_000, label: "the refusal scrolled into view" });
      check((await arc()).beats[0].text === "The party arrives in Brackwater.", "the played beat is as it was");
      await untilStill(page);
      await t.shot("refused");
      await t.tap(refusedCard.getByRole("button", { name: /^Decline:/ }));
      const declined = dock.locator('li[data-proposal][data-state="declined"]').filter({ hasText: "Reword beat 1" }).first();
      await eventually(() => declined.count(), { timeoutMs: 20_000, label: "the proposal marked declined" });
      check(/Declined\. Nothing was changed\./.test((await declined.textContent()) ?? ""), "a declined proposal says nothing changed");

      // A reload shows the same thread with each proposal as it was left.
      await t.open(`/campaigns/${tableId}`);
      const again = page.locator(`${root}[data-ask-dock]`).locator("visible=true").first();
      if (await tableTab.count()) {
        await t.tap(tableTab);
      }
      await eventually(() => again.count(), { timeoutMs: 30_000, label: "the Ask strip after a reload" });
      if ((await again.locator('[data-tour="ask-dm"]').getAttribute("aria-expanded")) !== "true") {
        await t.tap(again.locator('[data-tour="ask-dm"]'));
      }
      await eventually(async () => (await again.locator("li[data-proposal]").count()) === 6, { timeoutMs: 20_000, label: "the proposals after a reload" });
      const states = await again.locator("li[data-proposal]").evaluateAll((items) => items.map((item) => item.dataset.state));
      check(states.join("|") === "approved|approved|approved|approved|approved|declined", `each proposal as it was left (${states.join("|")})`);
      // A card left open in another tab cannot make its change again: the
      // request names the proposal it settles, and a settled one is refused.
      const asks = (await (await api.get(`${campaign}/ask`)).json()).asks;
      const riot = asks.find((ask) => ask.proposals.some((proposal) => proposal.kind === "add_beat"));
      const twice = await api.patch(`${campaign}/arc`, { data: { op: "add", act: 2, text: ADDED, approves: { askId: riot.id, proposal: 1 } } });
      check(twice.status() === 409, `approving the added beat a second time answered ${twice.status()}`);
      check((await arc()).beats.filter((beat) => beat.text === ADDED).length === 1, "the beat was not added twice");

      // No other seat: the server refuses a player, and lists them nothing.
      const refused = await playerApi.post(`${campaign}/ask`, { data: { question: "Where is the arc going?", scope: "plan" } });
      check(refused.status() === 403, `a player's planning ask answered ${refused.status()}`);
      check(/keeps the story's secrets/.test((await refused.json()).error ?? ""), "the refusal says why");
      const listed = (await (await playerApi.get(`${campaign}/ask`)).json()).asks;
      check(listed.length === 0, `a player is listed ${listed.length} of the lead's planning asks`);

      // Not at a table a person runs: its GM is offered no Plan chip.
      await t.open(`/campaigns/${ids.nameTables[`${viewport}Gm`]}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table a person runs" });
      const humanTab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: /^table$/i }).locator("visible=true").first();
      if (await humanTab.count()) {
        await t.tap(humanTab);
      }
      const humanDock = page.locator(`${root}[data-ask-dock]`).locator("visible=true").first();
      await eventually(() => humanDock.count(), { timeoutMs: 20_000, label: "the Ask strip at a table a person runs" });
      if ((await humanDock.locator('[data-tour="ask-dm"]').getAttribute("aria-expanded")) !== "true") {
        await t.tap(humanDock.locator('[data-tour="ask-dm"]'));
      }
      const humanChips = (await humanDock.getByRole("group", { name: "About" }).getByRole("button").allTextContents()).map((text) => text.trim());
      check(humanChips.join("|") === "Auto|Story|Rules|My sheet", `no Plan chip at a table a person runs (${humanChips.join("|")})`);

      // Nor at an assisted table, which a person runs with the AI's help: the
      // lead takes the GM seat of the planning table, keeps the secrets, and
      // is offered no Plan chip and none of the planning talk held before.
      const assisted = await api.patch(`${campaign}/settings`, { data: { dmMode: "assisted" } });
      check(assisted.ok(), `making the table an assisted one answered ${assisted.status()}`);
      const refusedThere = await api.post(`${campaign}/ask`, { data: { question: "Where is the arc going?", scope: "plan" } });
      check(refusedThere.status() === 403 && /A person runs this one/.test((await refusedThere.json()).error ?? ""), `a planning ask at an assisted table answered ${refusedThere.status()}`);
      await t.open(`/campaigns/${tableId}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the assisted table" });
      const assistedTab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: /^table$/i }).locator("visible=true").first();
      if (await assistedTab.count()) {
        await t.tap(assistedTab);
      }
      const assistedDock = page.locator(`${root}[data-ask-dock]`).locator("visible=true").first();
      await eventually(() => assistedDock.count(), { timeoutMs: 20_000, label: "the Ask strip at an assisted table" });
      if ((await assistedDock.locator('[data-tour="ask-dm"]').getAttribute("aria-expanded")) !== "true") {
        await t.tap(assistedDock.locator('[data-tour="ask-dm"]'));
      }
      await eventually(async () => (await assistedDock.getByRole("group", { name: "About" }).getByRole("button").count()) >= 4, { label: "the scope chips at an assisted table" });
      const assistedChips = (await assistedDock.getByRole("group", { name: "About" }).getByRole("button").allTextContents()).map((text) => text.trim());
      check(assistedChips.join("|") === "Auto|Story|Rules|My sheet", `no Plan chip at an assisted table (${assistedChips.join("|")})`);
      check((await assistedDock.locator("li[data-proposal]").count()) === 0, "the planning talk is not shown at an assisted table");
    } finally {
      await playerApi.dispose();
      await new Promise((resolve) => model.close(resolve));
    }
  },
};

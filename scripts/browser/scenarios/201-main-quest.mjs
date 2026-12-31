// The long main quest and the villain behind it. The longest story length was
// one saga that ended around level 8, and a story could be planned with nobody
// named behind it. The creator now says how long each length is in levels and
// sessions, and the lead's arc card shows the quest's parts, the one in play,
// and the villain with their plan.
//
// At the seed's Long Road tables: the card names the quest and its part, holds
// all of it inside its edges on a phone, reads clean under axe, and marks the
// part in play for a screen reader. In the creator the three lengths are
// chosen from the keyboard and read whole.
import http from "node:http";
import { axeViolations, check, eventually, freePort, openPanelTab, untilStill } from "../lib.mjs";

const EPIC = "Epic (one long quest to level 20, dozens of sessions)";

export default {
  name: "main-quest",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, api, base } = t;
    await t.open(`/campaigns/${ids.mainQuestTables[viewport].id}`);
    await openPanelTab(t, "story");
    const toggle = page.getByRole("button", { name: /GM story arc/ }).locator("visible=true").first();
    await eventually(() => toggle.count(), { timeoutMs: 30_000, label: "the arc card" });
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await t.tap(toggle);
    }
    const quest = page.locator(`${root}[data-main-quest]`).locator("visible=true").first();
    await eventually(() => quest.count(), { timeoutMs: 30_000, label: "the main quest on the arc card" });
    await quest.scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    const words = async (locator) => ((await locator.textContent()) ?? "").replace(/\s+/g, " ").trim();
    check(/Main quest: The Unburied Crown · part 2 of 4/.test(await words(quest)), `the card names the quest and the part in play (${await words(quest)})`);

    const villain = page.locator(`${root}[data-villain]`).locator("visible=true").first();
    const behind = await words(villain);
    check(/The villain behind it all: Queen Maelis: to crown herself/.test(behind), `the villain behind the part's own enemy is named (${behind})`);
    check(/The river towns are sealed/.test(behind) && /Chancellor Orrin carries the plan on/.test(behind), "with their plan and who takes it up");
    const now = page.locator(`${root}[aria-current="step"]`).filter({ hasText: "The Sealed River" }).locator("visible=true");
    check((await now.count()) === 1, "one part is marked as the one in play");
    await t.shot("arc-card");
    await now.first().scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    await t.shot("arc-card-parts");

    const spill = await villain.evaluate((element) => {
      const card = element.parentElement;
      const edge = card.getBoundingClientRect().right;
      return [...card.querySelectorAll("p, li, h4, span")].filter((part) => part.getBoundingClientRect().width && part.getBoundingClientRect().right > edge + 1).map((part) => part.textContent?.slice(0, 60));
    });
    check(spill.length === 0, `everything on the card stays inside it (${JSON.stringify(spill)})`);
    for (const mode of ["light", "dark"]) {
      await page.evaluate((choice) => {
        window.localStorage.setItem("odm.theme", choice);
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
      await untilStill(page).catch(() => undefined);
      if (mode === "light") {
        await t.shot("arc-card-day");
      }
      const faults = await axeViolations(page, "[data-villain]");
      check(faults.length === 0, `the villain's plan is clean under axe (${mode}: ${JSON.stringify(faults)})`);
    }

    // ---- the choice, in the creator ----
    // Only an AI Game Master plans a story, so the length is asked only where
    // a storyteller is set up: one that lists a model and is asked for no turn.
    const port = await freePort();
    const storyteller = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "storyteller" }] }));
    });
    await new Promise((resolve) => storyteller.listen(port, "127.0.0.1", resolve));
    const before = (await (await api.get(`${base}/api/admin/settings`)).json().catch(() => ({})))?.text ?? {};
    const point = (text) => api.patch(`${base}/api/admin/settings`, { data: { text } });
    try {
      check((await point({ provider: "custom", customBaseUrl: `http://127.0.0.1:${port}/v1`, customModel: "storyteller" })).ok(), "a storyteller is set up");
      await eventually(async () => (await (await api.get(`${base}/api/capabilities`)).json().catch(() => ({}))).story?.reachable === true, { timeoutMs: 40_000, label: "the storyteller answers" });
      await t.open("/");
      const tile = page.locator(`${root}[data-tour="tile-new-campaign"], [data-tour="tile-new-campaign"]`).locator("visible=true").first();
      await eventually(() => tile.count(), { timeoutMs: 30_000, label: "the New campaign tile" });
      await t.tap(tile);
      const dialog = page.getByRole("dialog").filter({ has: page.locator(".cc-shell, .wizard-continue") }).first();
      await eventually(() => dialog.locator("button.wizard-continue").count(), { timeoutMs: 30_000, label: "the creator" });
      const length = dialog.locator('button.kit-select[aria-label="Campaign length"]').first();
      const ai = dialog.getByRole("button", { name: /^AI Game Master/ }).first();
      await eventually(() => ai.count(), { timeoutMs: 30_000, label: "the AI Game Master choice" });
      await t.tap(ai);
      // The field sits in a group that starts closed.
      const group = dialog.locator('[data-group="world"] .cc-group-toggle');
      await eventually(() => group.count(), { timeoutMs: 30_000, label: "the World and story group" });
      if ((await group.getAttribute("aria-expanded")) !== "true") {
        await group.scrollIntoViewIfNeeded();
        await t.tap(group);
      }
      await eventually(() => length.isVisible(), { timeoutMs: 30_000, label: "the campaign length" });
      await length.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      await length.focus();
      await page.keyboard.press("Enter");
      const options = page.getByRole("menuitemradio").locator("visible=true");
      await eventually(async () => (await options.count()) === 3, { label: "the three lengths" });
      await untilStill(page).catch(() => undefined);
      const labels = (await options.allTextContents()).map((label) => label.trim());
      check(labels.some((label) => label.includes(EPIC)) && labels.every((label) => /session/.test(label)), `each length says what it comes to (${labels.join(" | ")})`);
      await t.shot("lengths");
      await page.keyboard.press("End");
      await eventually(async () => (await options.last().getAttribute("data-highlighted")) !== null, { label: "Epic lit in the list" });
      await page.keyboard.press("Enter");
      await eventually(async () => (await words(length)).includes("to level 20"), { label: "Epic chosen from the keyboard" });
      await untilStill(page).catch(() => undefined);
      await t.shot("epic-chosen");
    } finally {
      await point({ provider: before.provider ?? "", customBaseUrl: before.customBaseUrl ?? "", customModel: before.customModel ?? "" });
      storyteller.close();
    }
  },
};

// Issue 1317: the GM console's Buy or sell asks what bought goods no list has
// are ("What it is") and a scroll's spell ("Spell on the scroll"), so a
// stall's wares or a scroll change hands in one action instead of Give item
// beside Adjust gold, two offers a player could answer apart. Both show only
// while the form buys, labelled, empty by default, a finger's height on a
// phone, clean under axe and legible in the night and day themes. Answered as
// a host from before them (no `features`), they are left out, since that
// host's purchase drops them unread; that pass runs on the website only (the
// app keeps one page and its capabilities for 30 seconds). Nothing is run:
// the seed's Clock Table, one per viewport, stays as it was.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const FIELDS = ["What it is", "Spell on the scroll"];

const scenario = {
  name: "console-buy-goods",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.clockTables[viewport];
    const formScope = `${root}[data-tour="dm-console-tabs"] + .motion-tab`;
    const field = (label) => page.getByRole("textbox", { name: label, exact: true }).locator("visible=true");
    const shown = async () => (await Promise.all(FIELDS.map((label) => field(label).count()))).reduce((sum, count) => sum + count, 0);

    const openForm = async () => {
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
      await openPanelTab(t, "dm");
      const tab = page.locator(`${root}[data-tour="dm-console-tabs"] button`).filter({ hasText: /^party$/i }).locator("visible=true").first();
      await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the console's Party tab" });
      await t.tap(tab);
      const plate = page.getByRole("button", { name: /^Buy or sell\b/ }).locator("visible=true").first();
      await eventually(() => plate.count(), { label: "the console's Buy or sell" });
      await t.tap(plate);
      await untilStill(page);
      await eventually(() => field("Item").count(), { label: "Buy or sell's Item" });
    };
    const pick = async (choice) => {
      await t.tap(page.getByRole("button", { name: "Do", exact: true }).locator("visible=true").first());
      const option = page.getByRole("menu").locator("visible=true").last().getByRole("menuitemradio", { name: choice, exact: true });
      await eventually(() => option.count(), { label: `${choice} under Do` });
      await t.tap(option.first());
      await untilStill(page);
    };
    const bothThemes = async (name) => {
      await untilStill(page);
      const night = await axeViolations(page, formScope);
      check(!night.length, `axe on ${name}: ${night.map((entry) => `${entry.id}: ${entry.help} (${entry.nodes.join(", ")})`).join("; ").slice(0, 600)}`);
      await t.shot(`${name}-night`);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      const day = await axeViolations(page, formScope);
      check(!day.length, `axe on ${name} by day: ${day.map((entry) => `${entry.id}: ${entry.help} (${entry.nodes.join(", ")})`).join("; ").slice(0, 600)}`);
      await t.shot(`${name}-day`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
      await untilStill(page);
    };

    await openForm();
    check((await shown()) === 0, "the goods' fields show before the form says it buys");
    await pick("Sell");
    check((await shown()) === 0, "the goods' fields show on a sale, which sells the carried line");
    await pick("Buy");
    for (const label of FIELDS) {
      await eventually(() => field(label).count(), { label: `${label}, labelled, while buying` });
      const node = field(label).first();
      check((await node.inputValue()) === "", `${label} starts empty`);
      if (viewport === "phone") {
        const box = await node.boundingBox();
        check(Boolean(box && box.height >= 39.5), `${label} is a target a finger can reach (${box?.height}px)`);
      }
    }
    await field(FIELDS[0]).first().evaluate((node) => node.scrollIntoView({ block: "center" }));
    await bothThemes("buy-goods");

    if (t.app) return;

    // ---- a host from before these fields ----
    try {
      await page.route("**/api/capabilities**", async (route) => {
        const response = await route.fetch();
        const json = await response.json().catch(() => ({}));
        delete json.features;
        await route.fulfill({ response, json });
      });
      await openForm();
      await pick("Buy");
      await eventually(() => page.getByRole("spinbutton", { name: "Gold each", exact: true }).locator("visible=true").count(), { label: "Buy or sell's Gold each" });
      check((await shown()) === 0, "an older host's Buy or sell asks what the goods are");
    } finally {
      await page.unroute("**/api/capabilities**").catch(() => {});
    }
  },
};

export default scenario;

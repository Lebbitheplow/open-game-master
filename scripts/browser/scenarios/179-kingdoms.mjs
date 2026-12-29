// Issue 1590: kingdoms on the region map (seed.mjs, Kingdoms Table). The lead
// opens Kingdoms, names one, drags over its land, undoes and redoes the
// stroke, and names a second. The key under the map lists both, the party's
// first, and a tapped town says whose land it stands on. The tools and the
// key pass axe by night and by day, and every button is finger sized on a
// phone. The lead says who rules the first (factions step 2): the key says
// so to everyone. A seated player reads the borders and has no tools. Taking one off
// asks first. Last, a full Azgaar JSON export brings its own states by name.
import { axeViolations, check, eventually, hydrated, newContext, openPanelTab, settle, signIn, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true").first();

// Ten by ten cells: Kingdom of Marn on the left, Tessaly beside it, then sea.
function azgaarExport() {
  const cells = Array.from({ length: 100 }, (_, i) => {
    const column = i % 10;
    return { i, p: [column * 10 + 5, Math.floor(i / 10) * 10 + 5], h: column < 8 ? 40 : 5, biome: 4, state: column < 5 ? 1 : column < 8 ? 2 : 0 };
  });
  return JSON.stringify({
    info: { width: 100, height: 100 },
    mapCoordinates: { latN: 40, latS: 20, latT: 20, lonW: -30, lonE: 0, lonT: 30 },
    pack: {
      cells,
      states: [{ i: 0, name: "Neutrals" }, { i: 1, name: "Marn", fullName: "Kingdom of Marn", color: "#66c2a5" }, { i: 2, name: "Tessaly", color: "#fc8d62" }],
      burgs: [0, { i: 1, name: "Ostwick", x: 25, y: 35, capital: 1, population: 9, state: 1 }],
      rivers: [],
      routes: [],
    },
  });
}

const scenario = {
  name: "kingdoms",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, api, base, touch } = t;
    const campaignId = ids.kingdomTables[viewport];
    const stored = async () => (await (await api.get(`${base}/api/campaigns/${campaignId}/overworld`)).json()).map;
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    const axe = async (selector, label) => {
      const faults = await axeViolations(page, `${root}${selector}`);
      check(!faults.length, `${label} passes axe: ${JSON.stringify(faults).slice(0, 500)}`);
    };
    await t.open(`/campaigns/${campaignId}`);
    await openPanelTab(t, "map");
    const canvas = visible(page.locator(`${root}[data-tour="region-canvas"] canvas`));
    await eventually(async () => Number(await canvas.getAttribute("data-places")) === 2, { timeoutMs: 30_000, label: "the region map drawn" });
    check(!(await page.locator(`${root}[data-testid="region-kingdoms"]`).count()), "no key on a map without kingdoms");

    // Where a tile is on the page right now.
    const spot = async (at) => {
      const box = await canvas.boundingBox();
      const [x, y, zoom] = String(await canvas.getAttribute("data-view")).split(",").map(Number);
      return { x: box.x + x + (at.x * 16 + 8) * zoom, y: box.y + y + (at.y * 16 + 8) * zoom };
    };
    // A press held and dragged over the map; the map takes the same pointer
    // events from a finger.
    const drag = async (from, to) => {
      await canvas.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      const [a, b] = [await spot(from), await spot(to)];
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
      await page.mouse.move(b.x, b.y, { steps: 4 });
      await page.mouse.up();
    };
    const tools = visible(page.locator(`${root}[data-testid="kingdom-tools"]`));
    const name = async (value, press) => {
      await t.tap(tools.getByRole("button", { name: "New kingdom" }));
      const dialog = visible(page.getByRole("dialog", { name: "Name the kingdom" }));
      await eventually(() => dialog.count(), { label: "the name asked for" });
      await dialog.getByRole("textbox").fill(value);
      if (press) await press();
      await t.tap(dialog.getByRole("button", { name: "Add it" }));
      await eventually(async () => (await stored()).kingdoms.list.some((kingdom) => kingdom.name === value), { label: `${value} named` });
      const chip = tools.getByRole("button", { name: value, exact: true });
      await eventually(async () => (await chip.getAttribute("aria-pressed").catch(() => null)) === "true", { label: `${value} ready to paint` });
    };

    await t.tap(visible(page.locator(`${root}[data-tour="region-modes"]`).getByRole("button", { name: "Kingdoms" })));
    await eventually(() => tools.count(), { label: "the kingdom tools" });
    await untilStill(page).catch(() => undefined);
    await t.shot("no-kingdom-yet");
    await name("Kingdom of Vell", async () => {
      await untilStill(page).catch(() => undefined);
      await t.shot("naming");
      const faults = await axeViolations(page, '[role="dialog"]');
      check(!faults.length, `the name dialog passes axe: ${JSON.stringify(faults).slice(0, 400)}`);
    });
    await drag({ x: 38, y: 33 }, { x: 43, y: 35 });
    await eventually(async () => (await stored()).kingdoms.grid.includes("A"), { label: "the stroke claims land" });
    const claimed = (await stored()).kingdoms.grid;
    const { width } = await stored();
    check(claimed[34 * width + 40] === "A", "the party's town is in the new kingdom");

    // Undo and redo put the land back whole.
    await t.tap(tools.getByRole("button", { name: "Undo", exact: true }));
    await eventually(async () => !(await stored()).kingdoms.grid, { label: "undo gives the land up" });
    await t.tap(tools.getByRole("button", { name: "Redo", exact: true }));
    await eventually(async () => (await stored()).kingdoms.grid === claimed, { label: "redo claims it again" });

    await name("Dorn");
    await drag({ x: 54, y: 33 }, { x: 58, y: 35 });
    await eventually(async () => (await stored()).kingdoms.grid.includes("B"), { label: "the second kingdom's land" });

    // The key: both, the party's kingdom first.
    const key = visible(page.locator(`${root}[data-testid="region-kingdoms"]`));
    await eventually(async () => /Kingdom of Vell\s*the party is here[\s\S]*Dorn/.test((await key.textContent().catch(() => "")) ?? ""), { label: "the key names both, the party's first" });

    // Who rules it: chosen from the table's factions, kept on the kingdom,
    // and said in the key.
    await t.tap(tools.getByRole("button", { name: "Kingdom of Vell", exact: true }));
    const ruler = tools.getByRole("button", { name: "Who rules Kingdom of Vell" });
    await eventually(() => ruler.count(), { label: "the ruler asked for" });
    check(/Nobody named/.test((await ruler.textContent()) ?? ""), "no ruler until one is named");
    await t.tap(ruler);
    await t.tap(visible(page.getByRole("menuitemradio", { name: "the Crown of Vell", exact: true })));
    await eventually(async () => Boolean((await stored()).kingdoms.list.find((kingdom) => kingdom.name === "Kingdom of Vell")?.ruler), { label: "the ruler kept" });
    await eventually(async () => /Kingdom of Vell\s*ruled by the Crown of Vell\s*the party is here/.test((await key.textContent().catch(() => "")) ?? ""), { label: "the key names the ruler" });

    if (touch) {
      const small = await tools.locator("button").evaluateAll((nodes) => nodes.map((node) => ({ name: node.textContent, height: node.getBoundingClientRect().height })).filter((node) => node.height < 40));
      check(!small.length, `finger sized: ${JSON.stringify(small)}`);
    }
    for (const mode of ["dark", "light"]) {
      await setTheme(mode);
      await page.waitForTimeout(400);
      await axe('[data-testid="kingdom-tools"]', `the tools (${mode})`);
      await axe('[data-testid="region-kingdoms"]', `the key (${mode})`);
      await canvas.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      await t.shot(`map-${mode}`);
      await tools.scrollIntoViewIfNeeded();
      await t.shot(`tools-${mode}`);
    }
    await setTheme("dark");

    // The tool put down, a tapped town says whose land it stands on.
    await t.tap(visible(page.locator(`${root}[data-tour="region-modes"] button[aria-pressed="true"]`)));
    await canvas.scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    const town = await spot({ x: 56, y: 34 });
    await (touch ? page.touchscreen.tap(town.x, town.y) : page.mouse.click(town.x, town.y));
    const caption = page.locator(`${root}[data-testid="region-place-caption"]`);
    await eventually(async () => /Redfort[\s\S]*Dorn/.test((await caption.textContent().catch(() => "")) ?? ""), { label: "the town's caption names its kingdom" });

    // The player's seat: the same borders, no tools.
    const context = await newContext(page.context().browser(), viewport, { app: false });
    try {
      await signIn(context, base, ids.player, ids.password);
      const seat = await context.newPage();
      await seat.goto(`${base}/campaigns/${campaignId}`, { waitUntil: "networkidle", timeout: 120_000 });
      await hydrated(seat);
      await settle(seat);
      await openPanelTab({ ...t, page: seat, root: "", app: false, tap: (locator) => locator.click() }, "map");
      const shown = visible(seat.locator('[data-testid="region-kingdoms"]'));
      await eventually(async () => /Kingdom of Vell\s*ruled by the Crown of Vell[\s\S]*Dorn/.test((await shown.textContent().catch(() => "")) ?? ""), { timeoutMs: 30_000, label: "the player's key, with who rules" });
      check(!(await seat.getByRole("button", { name: "Kingdoms" }).locator("visible=true").count()), "a player has no Kingdoms tool");
      await visible(seat.locator('[data-tour="region-canvas"] canvas')).scrollIntoViewIfNeeded();
      await untilStill(seat).catch(() => undefined);
      await seat.screenshot({ path: t.shotPath("player") });
    } finally {
      await context.close();
    }

    // Taken off after a word, with its land.
    await t.tap(visible(page.locator(`${root}[data-tour="region-modes"]`).getByRole("button", { name: "Kingdoms" })));
    await t.tap(tools.getByRole("button", { name: "Dorn", exact: true }));
    await t.tap(tools.getByRole("button", { name: "Take Dorn off the map" }));
    const sure = visible(page.getByRole("alertdialog").or(page.getByRole("dialog")));
    await eventually(() => sure.count(), { label: "asked before a kingdom goes" });
    await t.tap(sure.getByRole("button", { name: "Take it off" }));
    await eventually(async () => {
      const { list, grid } = (await stored()).kingdoms;
      return list.length === 1 && !grid.includes("B");
    }, { label: "Dorn and its land gone" });

    // An Azgaar map brings its states by name.
    const files = page.locator(`${root}input[type="file"][accept*="geojson"]`).first();
    await files.setInputFiles({ name: "marn.json", mimeType: "application/json", buffer: Buffer.from(azgaarExport()) });
    await eventually(async () => (await stored()).kingdoms.list.map((kingdom) => kingdom.name).join() === "Kingdom of Marn,Tessaly", { label: "the export's two kingdoms" });
    await eventually(async () => /2 kingdoms came with it\./.test((await visible(page.locator(`${root}p[role="status"]`, { hasText: "Read 100 cells" })).textContent().catch(() => "")) ?? ""), { label: "the import says so" });
    await canvas.scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    await t.shot("azgaar");
  },
};

export default scenario;

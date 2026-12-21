// The workshop's small authoring gaps and the plugin browser, on desktop
// and phone (the research report's "Close the small authoring gaps" and
// "Discovery for shared bundles"):
//
//   - a roll table's rows from a spreadsheet: pasted cells read into a
//     preview, written into the rows box only on Use these rows, undone;
//   - dice in a row ([[1d6]]) drawn as rolls a tap tries during prep;
//   - a row that rolls another table a number of times, and a save that
//     would loop refused in the editor with the tables named;
//   - Save as a starter beside the ready-made ones, then the starter listed
//     under Yours, renamed and deleted there;
//   - the plugin browser over a registry answer (routed in the page, since
//     no registry is built in): tag chips, the kind filter, original or fan
//     work, licence and size on each card, and the detail view before
//     install.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const REGISTRY = {
  configured: true,
  url: "https://registry.invalid/index.json",
  installed: [],
  packs: [
    { id: "salt_coast", name: "The Salt Coast", blurb: "A drowned shore of lighthouses.", version: "1.2.0", author: "A. Writer", homepage: "", inspiredBy: "An original world.", rightsHolder: "", franchise: "Salt Coast", edition: "", editionOrder: 0, baseGenre: "dark_fantasy", downloadUrl: "https://registry.invalid/salt_coast.json", tags: ["coastal", "horror"], licence: "CC-BY-4.0", size: 48213, description: "A drowned coast where the lighthouses keep more than ships away.\n\nSix towns, four factions.", updated: "2026-12-01" },
    { id: "old_kingdom", name: "The Old Kingdom", blurb: "Courts, knives and a missing heir.", version: "2.0.0", author: "B. Writer", homepage: "", inspiredBy: "An original world.", rightsHolder: "", franchise: "Old Kingdom", edition: "", editionOrder: 0, baseGenre: "high_fantasy", downloadUrl: "https://registry.invalid/old_kingdom.json", tags: ["political"], licence: "own", size: 2_400_000, description: "", updated: "" },
  ],
  bundles: [
    { id: "harbour_town", name: "Harbour Town", blurb: "A port town ready to run.", version: "1.0.0", author: "C. Writer", inspiredBy: "", rightsHolder: "", downloadUrl: "https://registry.invalid/harbour_town.json", tags: ["coastal"], licence: "CC0", size: 900_000, description: "Cast, places and three prepared fights.", updated: "" },
  ],
};

export default {
  name: "tables-starters-discovery",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, ids, root } = t;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Tables ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const tablesUrl = `${base}/api/campaigns/${id}/dm/roll-tables`;
    const tables = async () => (await (await api.get(tablesUrl)).json()).tables ?? [];
    const visible = (locator) => locator.locator("visible=true").first();
    const button = (name) => visible(page.getByRole("button", { name }));
    const cleanup = [];
    // The same view in the day theme, checked by axe there too, then back
    // to the night theme the rest of the run reads.
    const dayToo = async (name, selector) => {
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      if (selector) {
        const found = await axeViolations(page, selector);
        check(found.length === 0, `axe on ${name} in the day theme: ${found.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
      }
      await t.shot(`${name}-day`);
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await untilStill(page);
    };
    try {
      check((await api.post(tablesUrl, { data: { name: "Cargo", text: "1. Rope\n2. Salt" } })).ok(), "a table to roll on");

      // ---- the spreadsheet reader ----
      await t.open(`/workshop/${id}?system=tables`);
      await eventually(() => button(/New table/).isVisible(), { timeoutMs: 30_000, label: "New table" });
      await t.tap(button(/New table/));
      const sheet = page.getByRole("dialog").last();
      await eventually(() => sheet.getByLabel("Table name").isVisible(), { timeoutMs: 10_000, label: "the table editor" });
      await sheet.getByLabel("Table name").fill("Wreck");
      await t.tap(visible(sheet.locator('[data-testid="spreadsheet-open"]')));
      const reader = visible(sheet.locator('[data-testid="spreadsheet-import"]'));
      await eventually(() => reader.isVisible(), { label: "the spreadsheet reader" });
      const moving = await reader.evaluate((node) => node.getAnimations().length);
      check(moving > 0, `the reader animates in (${moving} animations)`);
      await reader.getByLabel("Spreadsheet cells").fill("d6\tResult\n1-2\tDriftwood\n3\t[[1d6]] gulls\nseven\tA bad row\n4-6\tA broken oar");
      const preview = visible(reader.locator('[data-testid="spreadsheet-preview"]'));
      await eventually(() => preview.isVisible(), { label: "the preview" });
      check(/3 rows, rolled on a d6/.test(await preview.innerText()), "the preview counts the rows");
      const problems = visible(reader.locator('[data-testid="spreadsheet-problems"]'));
      check(/Row 4: "seven" is not a roll/.test(await problems.innerText()), "the bad row is named by its row in the sheet");
      const rowsBox = sheet.getByLabel("Table rows");
      check((await rowsBox.inputValue()) === "", "nothing is written before Use these rows");
      await untilStill(page);
      await t.shot("spreadsheet-preview");
      await dayToo("spreadsheet-preview", '[data-testid="spreadsheet-import"]');
      const violations = await axeViolations(page, '[data-testid="spreadsheet-import"]');
      check(violations.length === 0, `axe on the reader: ${violations.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
      await t.tap(reader.getByRole("button", { name: "Use these rows" }));
      await eventually(async () => /1-2\. Driftwood/.test(await rowsBox.inputValue()), { label: "the rows in the box" });
      await eventually(() => visible(sheet.getByRole("status").filter({ hasText: "Rows filled in from the spreadsheet." })).isVisible(), { label: "an undo offered" });

      // ---- dice in a row, tried with a tap ----
      const die = visible(sheet.locator('[data-testid="table-inline-dice"] [data-testid="inline-die"]'));
      await eventually(() => die.isVisible(), { label: "the row's die" });
      await t.tap(die);
      await eventually(async () => /came to \d/.test((await die.getAttribute("aria-label")) ?? ""), { label: "the die rolled in the page" });

      // ---- a row that rolls another table, and a count picked ----
      await eventually(() => visible(sheet.getByRole("button", { name: "How many times the row rolls that table" })).isVisible(), { label: "the count picker beside the table picker" });
      await rowsBox.fill(`${await rowsBox.inputValue()}\n7. @table: Cargo (1d4 times, no repeats)`);
      await t.tap(sheet.getByRole("button", { name: "Save table" }));
      await eventually(async () => (await tables()).some((table) => table.name === "Wreck" && table.entries.some((entry) => entry.ref?.times === "1d4" && entry.ref.unique)), { label: "Wreck saved with its count" });

      // ---- a loop refused at save ----
      await eventually(() => button(/^Cargo/).isVisible(), { timeoutMs: 10_000, label: "Cargo in the list" });
      await t.tap(button(/^Cargo/));
      const editor = page.getByRole("dialog").last();
      await eventually(async () => (await editor.getByLabel("Table name").inputValue().catch(() => "")) === "Cargo", { label: "Cargo in the editor" });
      await editor.getByLabel("Table rows").fill("1. Rope\n2. @table: Wreck");
      await t.tap(editor.getByRole("button", { name: "Save table" }));
      const refusal = visible(editor.getByRole("alert").filter({ hasText: /cannot roll back onto itself/ }));
      await eventually(() => refusal.isVisible(), { label: "the loop refused in the editor" });
      check(/Cargo, which rolls on Wreck/.test(await refusal.innerText()), "the refusal names the tables");
      await untilStill(page);
      await t.shot("loop-refused");
      await dayToo("loop-refused");

      // ---- Save as a starter, from a table already made ----
      await editor.getByLabel("Table rows").fill("1. Rope\n2. Salt\n3. Tar");
      await t.tap(visible(editor.locator('[data-testid="save-as-starter"]')));
      const nameBox = visible(editor.locator('[data-testid="starter-name"]'));
      await eventually(() => nameBox.evaluate((node) => node === document.activeElement), { label: "the name box takes the keyboard" });
      await nameBox.fill("Ship's stores");
      await t.tap(visible(editor.locator('[data-testid="starter-save"]')));
      await eventually(() => visible(editor.getByRole("status").filter({ hasText: "Saved under Yours as Ship's stores." })).isVisible(), { label: "saved under Yours" });
      const saved = await (await api.get(`${base}/api/starters?kind=table`)).json();
      check(saved.starters.some((starter) => starter.name === "Ship's stores" && starter.starter.rows.length === 3), "the starter is kept on the account");
      cleanup.push(...saved.starters.map((starter) => `${base}/api/starters/${starter.id}`));
      await page.keyboard.press("Escape");

      // ---- picked from Yours, renamed, deleted ----
      await t.tap(button(/New table/));
      const fresh = page.getByRole("dialog").last();
      await t.tap(visible(fresh.getByRole("button", { name: "Start from a ready-made one" })));
      const yours = visible(fresh.locator('[data-testid="starters-yours"]'));
      await eventually(() => yours.isVisible(), { label: "Yours above the ready-made ones" });
      const row = visible(yours.locator('[data-testid="starter-yours-row"]').filter({ hasText: "Ship's stores" }));
      await untilStill(page);
      await t.shot("starters-yours");
      await dayToo("starters-yours", '[data-testid="starters-yours"]');
      const yoursViolations = await axeViolations(page, '[data-testid="starters-yours"]');
      check(yoursViolations.length === 0, `axe on Yours: ${yoursViolations.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
      await t.tap(row.getByRole("button", { name: "Rename Ship's stores" }));
      // In rename mode the name is the box's value, not the row's text, so
      // the box is found in Yours by its label.
      const rename = visible(yours.getByLabel("New name for Ship's stores"));
      await eventually(() => rename.evaluate((node) => node === document.activeElement), { label: "the rename box takes the keyboard" });
      await rename.fill("Hold stores");
      await t.tap(visible(yours.getByRole("button", { name: "Keep the new name" })));
      const renamed = visible(yours.locator('[data-testid="starter-yours-row"]').filter({ hasText: "Hold stores" }));
      await eventually(() => renamed.isVisible(), { label: "the starter renamed" });
      await t.tap(renamed.getByRole("button", { name: "Hold stores", exact: false }).first());
      await eventually(async () => /3\. Tar/.test(await fresh.getByLabel("Table rows").inputValue()), { label: "the form filled from your starter" });
      await t.tap(visible(fresh.getByRole("button", { name: "Start from a ready-made one" })));
      await t.tap(visible(yours.locator('[data-testid="starter-yours-row"]').filter({ hasText: "Hold stores" })).getByRole("button", { name: "Delete Hold stores" }));
      await t.tap(visible(yours.getByRole("button", { name: "Delete it" })));
      await eventually(async () => ((await (await api.get(`${base}/api/starters?kind=table`)).json()).starters ?? []).length === 0, { label: "the starter deleted" });
      await page.keyboard.press("Escape");

      // ---- the region map's Add a place starts from a ready-made place ----
      await t.open(`/campaigns/${ids.regionTables[t.viewport]}`);
      await openPanelTab(t, "map");
      await t.tap(visible(page.locator(`${root}[data-tour="region-shape"] button`, { hasText: "Shape the region" })));
      const shape = visible(page.locator(`${root}[data-tour="region-shape"]`));
      const placeStarters = visible(shape.locator('[data-testid="starters"]'));
      await eventually(() => placeStarters.isVisible(), { timeoutMs: 30_000, label: "the place starters under Add a place" });
      await t.tap(placeStarters.getByRole("button", { name: "Start from a ready-made one" }));
      const placeList = placeStarters.locator("ul").locator("visible=true").first();
      await eventually(async () => (await placeList.locator("button").count()) >= 8, { label: "eight ready-made places" });
      const firstPlace = placeList.locator("button").first();
      const placeName = ((await firstPlace.innerText()).split("\n")[0] ?? "").trim();
      await untilStill(page);
      await t.shot("place-starters");
      const placeViolations = await axeViolations(page, `${root}[data-tour="region-shape"] [data-testid="starters"]`);
      check(placeViolations.length === 0, `axe on the place starters: ${placeViolations.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
      await dayToo("place-starters", `${root}[data-tour="region-shape"] [data-testid="starters"]`);
      await t.tap(firstPlace);
      await eventually(async () => {
        const values = await shape.locator("input").evaluateAll((inputs) => inputs.map((input) => input.value));
        return values.some((value) => value && placeName.startsWith(value.slice(0, 12)));
      }, { label: `the place's name filled in from ${placeName}` });
      await eventually(() => visible(placeStarters.getByRole("status").filter({ hasText: "Filled in from" })).isVisible(), { label: "the fill said, with Undo" });
      await untilStill(page);
      await t.shot("place-starter-picked");
      await t.tap(visible(placeStarters.getByRole("button", { name: "Undo" })));

      // ---- the plugin browser over a registry's answer ----
      await page.route(/\/api\/worlds\/registry$/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(REGISTRY) }));
      await t.open("/admin");
      const tab = visible(page.locator('[role="radiogroup"][aria-label="Admin section"]').getByRole("radio", { name: "Campaign plugins" }));
      await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the Campaign plugins section" });
      await t.tap(tab);
      const salt = visible(page.locator("li.plate-row").filter({ hasText: "The Salt Coast" }));
      await eventually(() => salt.isVisible(), { timeoutMs: 20_000, label: "the registry's packs" });
      const facts = await salt.innerText();
      check(/Original/.test(facts) && /Licence: CC-BY-4.0/.test(facts) && /47 KB/.test(facts), `the card says origin, licence and size (${facts.replace(/\s+/g, " ").slice(0, 200)})`);
      const tags = visible(page.locator('[data-testid="plugin-tags"]'));
      await t.tap(tags.getByRole("button", { name: "political" }));
      await eventually(async () => !(await salt.isVisible()), { label: "the tag narrows the list" });
      check(await visible(page.locator("li.plate-row").filter({ hasText: "The Old Kingdom" })).isVisible(), "the tagged pack stays");
      check((await tags.getByRole("button", { name: "political" }).getAttribute("aria-pressed")) === "true", "the chip says it is on");
      await t.tap(tags.getByRole("button", { name: "political" }));
      await t.tap(visible(page.getByRole("radio", { name: "Prepared worlds" })));
      await eventually(async () => !(await salt.isVisible()), { label: "the kind filter hides the packs" });
      check(await visible(page.locator('[data-testid="prepared-worlds"]')).isVisible(), "the prepared worlds stay");
      await t.tap(visible(page.getByRole("radio", { name: "Everything" })));
      await eventually(() => salt.isVisible(), { label: "the packs back" });
      await t.tap(salt.getByRole("button", { name: "Details of The Salt Coast" }));
      const detail = visible(page.getByRole("dialog").filter({ has: page.locator('[data-testid="plugin-detail"]') }));
      await eventually(() => detail.isVisible(), { label: "the detail view" });
      const opening = await detail.evaluate((node) => node.getAnimations({ subtree: true }).length);
      check(opening > 0, `the detail view animates open (${opening})`);
      const said = await detail.innerText();
      check(/Six towns, four factions/.test(said) && /1\.2\.0/.test(said) && /A\. Writer/.test(said) && /2026-12-01/.test(said), "the whole entry is shown");
      check(await detail.getByRole("button", { name: "Install" }).isVisible(), "install stays the admin's press");
      await untilStill(page);
      await t.shot("plugin-detail");
      await dayToo("plugin-detail", '[data-testid="plugin-detail"]');
      const detailViolations = await axeViolations(page, '[data-testid="plugin-detail"]');
      check(detailViolations.length === 0, `axe on the detail view: ${detailViolations.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
      await page.keyboard.press("Escape");
      await page.unroute(/\/api\/worlds\/registry$/);
    } finally {
      for (const url of cleanup) await api.delete(url).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

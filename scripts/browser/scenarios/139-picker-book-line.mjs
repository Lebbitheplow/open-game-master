// A picker's row says which book it is from. A GM reported that the
// dropdowns for things already in the books "have duplicates": several books
// print the same thing (the SRD's Giant Bat is Black Flag's "Bat, Giant", two
// Tomes of Beasts each have a Dust Goblin), and with no book on the row they
// read as one entry listed twice. On desktop and phone, on the website and in
// the app's own screens, by day and by night:
//
//   - in the Workshop, a species' spell picker (ContentPick) names the book
//     under every row, which the bundled SRD answers with no content pack;
//   - in the character builder, the gear search (ContentPicker) does too,
//     where the content pack is installed (it has no rows without one);
//   - a row stays a finger's size on a phone, and the book never pushes the
//     row wider than its list.
import { check, currentStep, eventually, untilStill } from "../lib.mjs";

const visible = (page, root, text) => page.locator(`${root}button`).filter({ hasText: text }).locator("visible=true");

const SPECIES = (name) => ({
  kind: "race",
  name,
  data: {
    desc: "Folk who carry a little light with them.",
    size: "Medium",
    speed: { walk: 30 },
    asi: [{ attributes: ["Strength"], value: 2 }],
    languages: ["Common", "Draconic"],
    traits: "**_Lantern Eyes._** You see in dim light as if it were bright.",
    variants: { label: "Lineage", options: [{ name: "Dawn", spells: { ability: "cha", spells: [{ spell: "Mage Hand", level: 1 }] } }, { name: "Dusk" }] },
  },
});

// Every row of an open list: its book, its height, and whether it fits.
async function rowsOf(list) {
  return list.evaluate((node) =>
    [...node.querySelectorAll("li")].map((row) => ({
      name: row.querySelector("button")?.textContent?.trim().slice(0, 60) ?? "",
      book: row.querySelector("[data-book-line]")?.textContent?.trim() ?? "",
      height: row.getBoundingClientRect().height,
      // The book and the name stay inside the list, however long the title.
      overflows: [row.querySelector("[data-book-line]"), row.querySelector("button")].some((part) => part && part.getBoundingClientRect().right > node.getBoundingClientRect().right + 1),
    })),
  );
}

export default {
  name: "picker-book-line",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const tag = `${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-3)}`;
    const species = `Lanternfolk ${tag}`;
    const catalog = await api.get(`${base}/api/content/items?limit=1`);
    const packInstalled = catalog.ok() && (await catalog.json()).packInstalled === true;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Books ${tag}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    let entryId = null;
    const day = async (on) => {
      await page.evaluate((light) => {
        document.documentElement.dataset.theme = light ? "light" : "dark";
      }, on);
      await untilStill(page);
    };
    const checkRows = async (list, where) => {
      const rows = await rowsOf(list);
      check(rows.length > 0, `${where}: the search found rows`);
      const bare = rows.filter((row) => !row.book);
      check(!bare.length, `${where}: every row names its book (${bare.map((row) => row.name).join("; ")})`);
      const wide = rows.filter((row) => row.overflows);
      check(!wide.length, `${where}: no row is wider than its list (${wide.map((row) => row.name).join("; ")})`);
      if (t.touch) {
        const small = rows.filter((row) => row.height < 39.5);
        check(!small.length, `${where}: every row is a finger's size (${small.map((row) => `${row.name} ${Math.round(row.height)}`).join("; ")})`);
      }
      return rows;
    };
    try {
      const brewed = await api.post(`${base}/api/homebrew`, { data: SPECIES(species) });
      check(brewed.ok(), `the species was kept (${brewed.status()}${brewed.ok() ? "" : ` ${(await brewed.text()).slice(0, 300)}`})`);
      entryId = (await brewed.json()).entry.id;

      // ---- the Workshop: a species' spell picker ----
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: /^Species/ }));
      const row = page.locator(`${root}ul button`, { hasText: species }).locator("visible=true").first();
      await eventually(() => row.isVisible(), { timeoutMs: 15_000, label: "the species in the list" });
      await t.tap(row);
      const editor = page.getByRole("dialog").last();
      const dawn = editor.locator('[data-species-option="dawn"]');
      await eventually(() => dawn.count(), { timeoutMs: 20_000, label: "the Dawn option" });
      await t.tap(dawn.getByRole("button", { name: /^Dawn/ }).first());
      const spells = dawn.locator("[data-species-spells]");
      await eventually(() => spells.isVisible(), { timeoutMs: 10_000, label: "Dawn's spells" });
      await spells.locator('input[placeholder="Add a spell..."]').fill("light");
      const found = spells.locator("ul.panel").last();
      await eventually(() => found.locator("[data-book-line]").count(), { timeoutMs: 20_000, label: "the spells found, each with its book" });
      await checkRows(found, "the species' spell picker");
      await found.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await untilStill(page);
      await t.shot("workshop-night");
      await day(true);
      await t.shot("workshop-day");
      await day(false);
      for (let attempt = 0; attempt < 3 && (await page.getByRole("dialog").count()); attempt += 1) {
        await page.keyboard.press("Escape");
        await untilStill(page);
      }

      // ---- the builder: the gear search ----
      if (!packInstalled) {
        console.log(`      (${t.viewport}: no content pack on this server, so the builder's gear search has no rows to label)`);
        return;
      }
      await t.open("/characters/new");
      const startFresh = visible(page, root, /^Start fresh$/);
      if (await startFresh.count()) await t.tap(startFresh.first());
      const fighter = page.locator(`${root}section[data-active] .creator-card`).filter({ hasText: /^\s*Fighter/ }).locator("visible=true").first();
      await eventually(() => fighter.count(), { timeoutMs: 30_000, label: "the fighter card" });
      await t.tap(fighter);
      const fill = page.locator(`${root}section[data-active] [data-quick-fill]`).locator("visible=true");
      await eventually(() => fill.count(), { timeoutMs: 10_000, label: "Fill what's left" });
      await t.tap(fill.first());
      await eventually(() => page.locator(`${root}[data-quick-readback]`).count(), { timeoutMs: 20_000, label: "the read-back" });
      await t.tap(visible(page, root, /^Keep them$/).first());
      const gear = page.locator(`${root}button[aria-label^="Go to step 4:"]`).locator("visible=true");
      await eventually(async () => (await gear.count()) && gear.first().isEnabled(), { timeoutMs: 15_000, label: "the gear diamond" });
      await t.tap(gear.first());
      await eventually(async () => /^Step 4:/.test(await currentStep(page, root)), { timeoutMs: 10_000, label: "the gear step" });
      const step = page.locator(`${root}section[data-active]`);
      const search = step.locator('input[placeholder^="Search items"]').locator("visible=true").first();
      await eventually(() => search.count(), { timeoutMs: 15_000, label: "the gear search" });
      await search.fill("shield");
      const items = step.locator("ul.panel").filter({ has: page.locator("[data-book-line]") }).first();
      await eventually(() => items.count(), { timeoutMs: 20_000, label: "the items found, each with its book" });
      await checkRows(items, "the builder's gear search");
      await items.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await untilStill(page);
      await t.shot("builder-night");
      await day(true);
      await t.shot("builder-day");
      await day(false);
    } finally {
      if (entryId) await api.delete(`${base}/api/homebrew/${entryId}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

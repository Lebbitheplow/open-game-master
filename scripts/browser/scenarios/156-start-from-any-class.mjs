// "Start from the books" on a workshop subclass finds a subclass of any
// class. The picker searched the subclasses of the one class chosen beside
// it, so a GM who typed "life domain" over a fighter's list was told
// "Nothing in the books matched". On desktop and phone, on the website and
// in the app's own screens, by day and by night:
//
//   - words typed find a subclass of another class, and its row says whose
//     it is (the bundled tables answer where there is no content pack);
//   - the row's class never pushes it wider than its list, and a row stays a
//     finger's size on a phone;
//   - picking it copies it under its own class: the draft's class, the list
//     to browse and the features all follow.
import { check, eventually, untilStill } from "../lib.mjs";

async function rowsOf(list) {
  return list.evaluate((node) =>
    [...node.querySelectorAll("li")].map((row) => ({
      name: row.querySelector("button .truncate")?.textContent?.trim() ?? "",
      of: row.querySelector("[data-row-class]")?.textContent?.trim() ?? "",
      height: row.getBoundingClientRect().height,
      overflows: [row.querySelector("[data-row-class]"), row.querySelector("button")].some((part) => part && part.getBoundingClientRect().right > node.getBoundingClientRect().right + 1),
    })),
  );
}

export default {
  name: "start-from-any-class",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const tag = `${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-3)}`;
    const subclass = `Bog Knight ${tag}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Start ${tag}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    let entryId = null;
    const day = async (on) => {
      await page.evaluate((light) => {
        document.documentElement.dataset.theme = light ? "light" : "dark";
      }, on);
      await untilStill(page);
    };
    try {
      const kept = await api.post(`${base}/api/homebrew`, {
        data: { kind: "archetype", name: subclass, data: { desc: "", classSlug: "fighter", levels: { 3: [{ n: "Bog Ward", d: "Marsh terrain costs you no extra movement." }] } } },
      });
      check(kept.ok(), `the subclass was kept (${kept.status()}${kept.ok() ? "" : ` ${(await kept.text()).slice(0, 300)}`})`);
      entryId = (await kept.json()).entry.id;

      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: /^Subclasses/ }));
      const row = page.locator(`${root}ul button`, { hasText: subclass }).locator("visible=true").first();
      await eventually(() => row.isVisible(), { timeoutMs: 15_000, label: "the subclass in the list" });
      await t.tap(row);
      const editor = page.getByRole("dialog").last();
      const classOf = async (label) => ((await editor.getByRole("button", { name: label, exact: true }).first().textContent()) ?? "").trim();
      await eventually(async () => /fighter/i.test(await classOf("Class")), { timeoutMs: 20_000, label: "the fighter's subclass, open" });

      // ---- a subclass of another class, by its name ----
      const start = editor.getByLabel("Search the content pack to start from");
      await start.fill("life domain");
      const list = editor.locator("ul.panel").filter({ has: page.locator("[data-row-class]") }).first();
      const rows = await eventually(
        async () => {
          const found = (await list.count()) ? await rowsOf(list) : [];
          return found.some((entry) => entry.name === "Life Domain") ? found : null;
        },
        { timeoutMs: 20_000, label: "Life Domain found from a fighter's list" },
      );
      const life = rows.find((entry) => entry.name === "Life Domain");
      check(life.of === "Cleric", `its row says whose it is: ${life.of}`);
      const wide = rows.filter((entry) => entry.overflows);
      check(!wide.length, `no row is wider than its list (${wide.map((entry) => entry.name).join("; ")})`);
      if (t.touch) {
        const small = rows.filter((entry) => entry.height < 39.5);
        check(!small.length, `every row is a finger's size (${small.map((entry) => `${entry.name} ${Math.round(entry.height)}`).join("; ")})`);
      }
      await list.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await untilStill(page);
      await t.shot("found-night");
      await day(true);
      await t.shot("found-day");
      await day(false);

      // ---- picked: the copy lands under its own class ----
      await t.tap(list.locator("li", { hasText: "Life Domain" }).getByRole("button").first());
      await eventually(async () => /cleric/i.test(await classOf("Class")), { timeoutMs: 10_000, label: "the draft's class is the cleric" });
      check(/cleric/i.test(await classOf("Class to browse")), `the list to browse follows: ${await classOf("Class to browse")}`);
      const features = await editor.getByLabel("Feature name").evaluateAll((inputs) => inputs.map((input) => input.value));
      check(features.includes("Disciple of Life"), `the copy has the Life Domain's features (${features.join(", ")})`);
      await untilStill(page);
      await t.shot("copied-night");
    } finally {
      if (entryId) await api.delete(`${base}/api/homebrew/${entryId}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

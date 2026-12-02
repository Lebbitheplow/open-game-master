// The Workshop's "Borrow a feature" box holds every class and subclass
// feature there is. A GM reported that the subclass form's box "seems to
// have a hardcoded list" and that only some features appeared: it held the
// subclass features of the SRD's twelve classes and nothing else, and showed
// the first twenty-four of what it found. On desktop and phone, on the
// website and in the app's own screens, by day and by night, in a subclass's
// form:
//
//   - a class's own feature is found (Sneak Attack);
//   - every find is listed, not the first twenty-four ("oath");
//   - a setting class's features come from the server and say where they
//     are from (a Netrunner's, which ship with the app, so a server with no
//     content pack answers);
//   - the table's own workshop subclass's feature is found, says it is the
//     author's own, and is added to the draft when its chip is pressed;
//   - no row is wider than its list.
import { check, eventually, untilStill } from "../lib.mjs";

const SUBCLASS = (name, feature) => ({
  kind: "archetype",
  name,
  data: { desc: "", classSlug: "paladin", levels: { 3: [{ n: feature, d: "A feature of its author's own." }] } },
});

async function rowsOf(list) {
  return list.evaluate((node) =>
    [...node.querySelectorAll("li")].map((row) => ({
      text: (row.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 140),
      book: row.querySelector("[data-borrow-book]")?.textContent?.trim() ?? "",
      overflows: row.getBoundingClientRect().right > node.getBoundingClientRect().right + 1,
    })),
  );
}

export default {
  name: "borrow-any-feature",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const tag = `${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-3)}`;
    const mine = `Oath of Ash ${tag}`;
    const other = `Order of Embers ${tag}`;
    const feature = `Ember Step ${tag}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Borrow ${tag}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const entryIds = [];
    const day = async (on) => {
      await page.evaluate((light) => {
        document.documentElement.dataset.theme = light ? "light" : "dark";
      }, on);
      await untilStill(page);
    };
    try {
      for (const body of [SUBCLASS(mine, "Cinder Vow"), SUBCLASS(other, feature)]) {
        const kept = await api.post(`${base}/api/homebrew`, { data: body });
        check(kept.ok(), `${body.name} was kept (${kept.status()}${kept.ok() ? "" : ` ${(await kept.text()).slice(0, 300)}`})`);
        entryIds.push((await kept.json()).entry.id);
      }

      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: /^Subclasses/ }));
      const row = page.locator(`${root}ul button`, { hasText: mine }).locator("visible=true").first();
      await eventually(() => row.isVisible(), { timeoutMs: 15_000, label: "the subclass in the list" });
      await t.tap(row);
      const editor = page.getByRole("dialog").last();
      // The box loads when a subclass is opened.
      const box = editor.getByLabel("Find a published class or subclass feature to borrow");
      await eventually(() => box.isVisible(), { timeoutMs: 30_000, label: "the borrow box" });
      const list = editor.locator("[data-borrow-list]");
      const found = async (typed, test, label) => {
        await box.fill(typed);
        return eventually(
          async () => {
            const rows = (await list.count()) ? await rowsOf(list) : [];
            return test(rows) ? rows : null;
          },
          { timeoutMs: 20_000, label },
        );
      };

      // ---- a class's own feature, in the subclass form ----
      const sneak = await found("sneak attack", (rows) => rows.some((entry) => /Sneak Attack \(Rogue\)/.test(entry.text)), "Sneak Attack, a rogue's own");
      check(/Sneak Attack \(Rogue\)/.test(sneak[0].text), `the feature typed leads: ${sneak[0].text}`);

      // ---- every find, not the first twenty-four ----
      const oaths = await found("oath", (rows) => rows.length > 24, "more than twenty-four finds for oath");
      check(oaths.some((entry) => /Oathbreaker/.test(entry.text)), "the last oath's features are among them");

      // ---- a setting class's, from the server, with where it is from ----
      const runner = await found("netrunner", (rows) => rows.some((entry) => /\(Netrunner/.test(entry.text)), "a Netrunner's features");
      check(runner.every((entry) => /Open Game Master/.test(entry.book)), `each says where it is from: ${runner[0].text}`);

      // ---- the table's own, added by its chip ----
      const own = await found("ember step", (rows) => rows.some((entry) => entry.text.includes(feature)), "the other subclass's feature");
      const ownRow = own.find((entry) => entry.text.includes(feature));
      check(/your homebrew/.test(ownRow.book), `it says it is the author's own: ${ownRow.text}`);
      for (const [typed, rows] of [["sneak attack", sneak], ["oath", oaths], ["netrunner", runner], ["ember step", own]]) {
        const wide = rows.filter((entry) => entry.overflows);
        check(!wide.length, `"${typed}": no row is wider than its list (${wide.map((entry) => entry.text).join("; ")})`);
      }
      await list.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await untilStill(page);
      await t.shot("own-night");
      await day(true);
      await t.shot("own-day");
      await day(false);

      await box.fill("netrunner");
      await eventually(async () => (await list.count()) && (await rowsOf(list)).some((entry) => /\(Netrunner/.test(entry.text)), { timeoutMs: 20_000, label: "the Netrunner rows again" });
      await list.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await untilStill(page);
      await t.shot("setting-night");
      await day(true);
      await t.shot("setting-day");
      await day(false);

      await box.fill("ember step");
      const chip = list.locator("li", { hasText: feature }).getByRole("button").first();
      await eventually(() => chip.isVisible(), { timeoutMs: 20_000, label: "the feature's chip" });
      await t.tap(chip);
      await eventually(
        async () => (await editor.getByLabel("Feature name").evaluateAll((inputs) => inputs.map((input) => input.value))).includes(feature),
        { timeoutMs: 10_000, label: "the borrowed feature in the draft" },
      );
    } finally {
      for (const id of entryIds) await api.delete(`${base}/api/homebrew/${id}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

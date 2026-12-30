// Every PDF is looked at before it is saved (src/components/pdf), and a
// workshop is one press from being a book:
//
//   - "Quick PDF export" on the workshop asks for nothing: it opens on the
//     whole workshop as finished pages in the workshop's theme, and never
//     claims an inspiration its author did not write.
//   - The pages turn by button, arrow key, small page and swipe, and enlarge.
//   - Another theme sets the pages again without asking the host again, and
//     the file saved is the one in view.
//   - An empty workshop is told so, and an older host shows no button.
//   - A character's sheet opens the same way.
import fs from "node:fs";
import { readPdfInNode } from "../../lib/pdf-read-node.mjs";
import { axeViolations, check, eventually, laidOutBox, untilStill } from "../lib.mjs";

const card = (kind, title, body, edges = []) => ({ kind, title, body, edges, routes: [], links: {}, x: 0, y: 0 });

export default {
  name: "pdf-preview",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root } = t;
    const stamp = `${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const text = JSON.stringify({
      kind: "odm.workshop",
      version: 1,
      manifest: { name: `Quick ${stamp}`, blurb: "A bell under the sea.", version: "1.0.0", author: "", homepage: "", inspiredBy: "Original work", rightsHolder: "" },
      genre: "high_fantasy",
      premise: "The bell rings under the water.",
      targetParty: { size: 4, level: 2 },
      storyboard: [card("hook", "A bell at night", "Everyone heard it, and nobody rang it.", [1]), card("event", "The tide goes out", "It does not come back in.")],
      npcs: [{ name: "Sister Brine", role: "a bell ringer", location: "", attitude: "friendly" }],
    });
    const made = await api.post(`${base}/api/workshops/import`, { data: { text } });
    check(made.ok(), `a workshop (${made.status()} ${(await made.text()).slice(0, 200)})`);
    const workshopId = (await made.json()).workshopId;
    const bare = (await (await api.post(`${base}/api/workshops`, { data: { title: `Bare ${stamp}`, description: "" } })).json()).workshop.id;
    let heroId = "";
    const dialog = page.locator('[data-testid="pdf-preview"]').locator("visible=true").first();
    const label = dialog.locator('[data-testid="pdf-page"]');
    const at = async (number) => eventually(async () => new RegExp(`Page ${number} of`).test((await label.textContent()) ?? "") && (await dialog.locator(`canvas[data-page="${number}"]`).first().isVisible()), { timeoutMs: 20_000, label: `page ${number}` });
    const save = async () => {
      const button = dialog.locator('[data-testid="pdf-download"]');
      await eventually(() => button.isEnabled(), { timeoutMs: 60_000, label: "the finished file" });
      if (t.app) {
        // The apps hand the file to the shell, so it is read where it is made.
        await page.evaluate(() => {
          window.__odmPdf = null;
          const make = URL.createObjectURL.bind(URL);
          URL.createObjectURL = (blob) => {
            if (blob instanceof Blob && blob.type === "application/pdf") window.__odmPdf = blob;
            return make(blob);
          };
        });
        await t.tap(button);
        await eventually(() => page.evaluate(() => Boolean(window.__odmPdf)), { label: "the file handed over" });
        return Buffer.from(await page.evaluate(async () => Array.from(new Uint8Array(await window.__odmPdf.arrayBuffer()))));
      }
      const download = page.waitForEvent("download", { timeout: 30_000 });
      await t.tap(button);
      return fs.readFileSync(await (await download).path());
    };
    try {
      await t.open(`/workshop/${workshopId}`);
      const quick = page.locator(`${root}[data-testid="quick-book"]`).locator("visible=true").first();
      await eventually(() => quick.isVisible(), { timeoutMs: 30_000, label: "Quick PDF export on the workshop" });
      const box = await laidOutBox(quick);
      check(t.viewport !== "phone" || (box && box.height >= 40), `a finger-sized button (${box?.height})`);
      let asks = 0;
      page.on("request", (request) => {
        if (request.method() === "POST" && request.url().endsWith("/dm/bundle/book")) asks += 1;
      });
      await t.shot("workshop");
      await t.tap(quick);
      await eventually(() => dialog.isVisible(), { timeoutMs: 20_000, label: "the preview" });
      check(await dialog.locator('[data-testid="pdf-download"]').isDisabled(), "nothing to save before the pages are set");
      await eventually(async () => (await label.count()) > 0, { timeoutMs: 60_000, label: "the pages" });
      await at(1);
      const painted = () => dialog.locator("canvas[data-page]").first().evaluate((canvas) => {
        const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
        const seen = new Set();
        for (let pixel = 0; pixel < data.length; pixel += 4 * 997) seen.add(`${data[pixel] >> 4},${data[pixel + 1] >> 4},${data[pixel + 2] >> 4}`);
        return seen.size;
      });
      check((await painted()) > 20, `the cover is drawn, art and all (${await painted()} colours)`);
      for (const mode of ["dark", "light"]) {
        const theme = await page.evaluate((value) => {
          const before = document.documentElement.dataset.theme ?? "";
          document.documentElement.dataset.theme = value;
          return before;
        }, mode);
        await untilStill(page).catch(() => undefined);
        const found = await axeViolations(page, '[data-testid="pdf-preview"]');
        check(found.length === 0, `the preview fails axe in the ${mode} theme: ${found.map((entry) => `${entry.id} ${entry.help}`).join("; ")}`);
        await t.shot(`quick-${mode}`);
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
      }

      // ---- leafing through ----
      const next = dialog.getByRole("button", { name: "Next page" });
      const nextBox = await laidOutBox(next);
      check(nextBox && nextBox.height >= 40 && nextBox.width >= 40, `a finger-sized page button (${nextBox?.width} by ${nextBox?.height})`);
      check(await dialog.getByRole("button", { name: "Previous page" }).isDisabled(), "nothing before the cover");
      await t.tap(next);
      await at(2);
      if (t.viewport === "desktop") {
        await page.keyboard.press("ArrowRight");
        await at(3);
        await page.keyboard.press("ArrowLeft");
        await at(2);
      } else {
        const sheet = dialog.getByRole("img", { name: /^Page 2 of/ });
        await sheet.evaluate((node) => {
          const point = (x) => new Touch({ identifier: 1, target: node, clientX: x, clientY: 300 });
          node.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [point(300)], changedTouches: [point(300)] }));
          node.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [point(120)] }));
        });
        await at(3);
      }
      await untilStill(page).catch(() => undefined);
      await t.shot("quick-page");
      if (t.viewport === "phone") {
        const foot = await dialog.locator('[data-testid="pdf-download"]').boundingBox();
        const height = await page.evaluate(() => window.innerHeight);
        check(foot && foot.y + foot.height <= height, `the download stays in reach without scrolling (${foot?.y} of ${height})`);
      }
      const zoom = dialog.locator('[data-testid="pdf-zoom"]');
      const small = await dialog.locator("canvas[data-page]").first().boundingBox();
      await t.tap(zoom);
      await eventually(async () => ((await dialog.locator("canvas[data-page]").first().boundingBox())?.width ?? 0) > small.width * 1.4, { label: "the page enlarged" });
      await untilStill(page).catch(() => undefined);
      await t.shot("quick-zoom");
      await t.tap(zoom);
      await t.tap(dialog.getByRole("button", { name: "Page 1", exact: true }));
      await at(1);

      // ---- another theme ----
      const picker = dialog.locator('[data-testid="book-look"]').getByRole("button", { name: "Theme", exact: true });
      const before = await dialog.locator("canvas[data-page]").first().evaluate((canvas) => canvas.toDataURL("image/jpeg", 0.3));
      await t.tap(picker);
      await t.tap(page.getByRole("menuitemradio", { name: /^Deep Forge/ }));
      await eventually(async () => (await dialog.locator('[data-testid="pdf-busy"]').count()) === 0 && (await dialog.locator("canvas[data-page]").first().evaluate((canvas) => canvas.toDataURL("image/jpeg", 0.3)).catch(() => before)) !== before, { timeoutMs: 60_000, label: "the cover in the other theme" });
      check(asks === 1, `the workshop is read once, not for every theme (${asks})`);
      await untilStill(page).catch(() => undefined);
      await t.shot("quick-forge");

      const file = await save();
      check(file.subarray(0, 5).toString() === "%PDF-", "a PDF is saved");
      await eventually(() => dialog.getByText(/^Saved .*\.pdf\.$/).isVisible(), { label: "it says what it saved" });
      const words = (await readPdfInNode(new Uint8Array(file))).pages.map((sheet) => sheet.runs.map((run) => run.s).join(" ")).join("\n");
      for (const line of [`Quick ${stamp}`, "The bell rings under the water", "A bell at night", "The tide goes out", "Sister Brine", "has not said yet what it is"]) check(words.includes(line), `the book says "${line}"`);
      check(!/Original work|Inspired by/.test(words), "it claims no inspiration its author did not write for it");
      await page.keyboard.press("Escape");
      await eventually(async () => (await dialog.count()) === 0, { label: "the preview closes" });
      await eventually(() => quick.evaluate((node) => node === document.activeElement), { timeoutMs: 3_000, label: "focus goes back to the button" });

      // ---- nothing to print ----
      await t.open(`/workshop/${bare}`);
      await eventually(() => quick.isVisible(), { timeoutMs: 30_000, label: "the button on an empty workshop" });
      await t.tap(quick);
      await eventually(() => dialog.getByText("There is nothing in this workshop to put in a book yet.").isVisible(), { timeoutMs: 20_000, label: "an empty workshop is told so" });
      check(await dialog.locator('[data-testid="pdf-download"]').isDisabled(), "with nothing to save");
      await t.shot("empty");
      await page.keyboard.press("Escape");

      // ---- a character's sheet ----
      const heroes = await (await api.get(`${base}/api/characters`)).json();
      heroId = heroes.characters?.[0]?.id ?? "";
      check(heroId, "a character on the shelf");
      await t.open(`/characters/${heroId}`);
      const more = page.locator(`${root}button[aria-label^="More actions for"]`).locator("visible=true").first();
      await eventually(() => more.isVisible(), { timeoutMs: 30_000, label: "the character's menu" });
      await t.tap(more);
      await t.tap(page.getByRole("menuitem", { name: /Download PDF/ }).first());
      await eventually(async () => (await label.count()) > 0, { timeoutMs: 60_000, label: "the sheet's pages" });
      await at(1);
      check((await painted()) > 3, "the sheet is drawn");
      await untilStill(page).catch(() => undefined);
      await t.shot("sheet");
      check((await save()).subarray(0, 5).toString() === "%PDF-", "and saved");
      await page.keyboard.press("Escape");

      // ---- an older host ----
      if (t.app) return;
      await page.route("**/api/capabilities**", async (route) => {
        const response = await route.fetch();
        const body = await response.json().catch(() => ({}));
        if (body.features) delete body.features.quickBook;
        await route.fulfill({ response, json: body });
      });
      await t.open(`/workshop/${workshopId}`);
      await eventually(() => page.getByRole("button", { name: "Import a bundle" }).locator("visible=true").count(), { timeoutMs: 30_000, label: "the workshop on an older host" });
      check(!(await quick.count()), "no quick export on an older host");
    } finally {
      await page.unroute("**/api/capabilities**").catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
      await api.delete(`${base}/api/workshops/${bare}`).catch(() => {});
    }
  },
};

// The workshop as a PDF book (src/lib/book): the Share panel's "Download a
// PDF book" sets the workshop as a laid-out adventure in the browser and
// hands it over as a file anybody can read or print. The button waits for
// the same name, line and inspiration the bundle does; an older host,
// without the book route, does not show it.
import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "adventure-book",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const shop = await api.post(`${base}/api/workshops`, { data: { title: `Book ${stamp}`, description: "A night market that sells teeth." } });
    check(shop.ok(), "a workshop");
    const workshopId = (await shop.json()).workshop.id;
    // A workshop left behind is one more on the lead's shelf, which a later
    // scenario in the same shard reads as empty.
    try {
      const fight = await api.post(`${base}/api/campaigns/${workshopId}/dm/encounter-templates`, {
        data: { name: `Teeth for sale ${stamp}`, enemies: "goblin x3", battlefield: "stalls and awnings", notes: "" },
      });
      check(fight.ok(), `a prepared fight (${fight.status()})`);

      await t.open(`/workshop/${workshopId}?system=share`);
      const button = page.locator(`${root}button`, { hasText: "Download a PDF book" }).locator("visible=true").first();
      await eventually(() => button.count(), { timeoutMs: 30_000, label: "the PDF book button" });
      check(await button.isDisabled(), "the book waits for a name, a line and what it is inspired by");
      const field = (label) => page.getByLabel(label, { exact: true }).locator("visible=true").first();
      await field("Name").fill(`Goblin Market ${stamp}`);
      await field("One line about it").fill("Something is selling teeth.");
      await field("Inspired by").fill("Original work");
      await eventually(async () => !(await button.isDisabled()), { label: "the button opens once the credits are in" });
      const box = await button.boundingBox();
      check(box && box.height >= 40, `a finger-sized button (${box?.height})`);

      const download = t.app ? null : page.waitForEvent("download", { timeout: 90_000 });
      // The apps hand a page's file to the shell (the Android download
      // bridge, the desktop's save dialog), so there the PDF is read where
      // the page makes it.
      if (t.app) {
        await page.evaluate(() => {
          const make = URL.createObjectURL.bind(URL);
          URL.createObjectURL = (blob) => {
            if (blob instanceof Blob && blob.type === "application/pdf") window.__odmBook = blob;
            return make(blob);
          };
        });
      }
      await t.tap(button);
      const status = page.locator(`${root}[role="status"]`, { hasText: "Your book is downloading" }).locator("visible=true").first();
      await eventually(() => status.count(), { timeoutMs: 90_000, label: "the book is handed over" });
      if (download) {
        const file = await download;
        check(/^goblin_market.*\.pdf$/.test(file.suggestedFilename()), `the file is named for the book (${file.suggestedFilename()})`);
        const bytes = fs.readFileSync(await file.path());
        check(bytes.subarray(0, 5).toString() === "%PDF-", "the file is a PDF");
        const doc = await PDFDocument.load(bytes);
        check(doc.getTitle() === `Goblin Market ${stamp}`, `the PDF carries the book's title (${doc.getTitle()})`);
        check(doc.getPageCount() >= 5, `a cover, contents, introduction, the fight and the creatures at least (${doc.getPageCount()} pages)`);
      } else {
        const made = await page.evaluate(async () => {
          const blob = window.__odmBook;
          return blob ? { head: await blob.slice(0, 5).text(), size: blob.size } : null;
        });
        check(made?.head === "%PDF-" && made.size > 20_000, `the app's screen made the PDF (${JSON.stringify(made)})`);
        // The download bridge reads the page's file in the page: a blob:
        // address sent to the host failed with "Failed to parse URL".
        await page.waitForTimeout(1500);
        const body = (await page.locator("body").textContent()) ?? "";
        check(!/Failed to (execute|parse)|could not be saved/i.test(body), `the file reached the app's download bridge (${body.match(/Failed[^.]*\./)?.[0] ?? ""})`);
      }
      await t.shot("share-book");

      const section = `${root}section:has([data-tour="share-export"])`;
      const night = await axeViolations(page, section);
      check(night.length === 0, `the Share panel passes axe: ${JSON.stringify(night).slice(0, 400)}`);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      const day = await axeViolations(page, section);
      check(day.length === 0, `the Share panel passes axe in the day theme: ${JSON.stringify(day).slice(0, 400)}`);
      await t.shot("share-book-day");
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

      // An older host has no book route, so no button.
      if (t.app) return;
      await page.route("**/api/capabilities**", async (route) => {
        const response = await route.fetch();
        const body = await response.json().catch(() => ({}));
        if (body.features) delete body.features.adventureBook;
        await route.fulfill({ response, json: body });
      });
      await t.open(`/workshop/${workshopId}?system=share`);
      await eventually(() => page.locator(`${root}button`, { hasText: "Download bundle" }).locator("visible=true").count(), { timeoutMs: 30_000, label: "the Share panel on an older host" });
      check(!(await page.locator(`${root}button`, { hasText: "Download a PDF book" }).count()), "no PDF book on an older host");
      await page.unroute("**/api/capabilities**");
    } finally {
      await page.unroute("**/api/capabilities**").catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

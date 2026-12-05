// "Import an adventure PDF" on a page whose policy refuses the reader's
// worker, as the desktop app's page did: the pick sat on "Opening the
// book..." for good (src/lib/pdf-import/worker-start-logic.ts has the
// whole of it). The same rule is laid over the page before the pick, and
// the book must still be read, on the page's own thread.
import { onePagePdf } from "../../lib/pdf-fixture.mjs";
import { check } from "../lib.mjs";

const FILE_NAME = "one-page-book.pdf";

const scenario = {
  name: "pdf-import-worker-refused",
  viewports: ["desktop"],
  async run(t) {
    const { page, base, api } = t;
    await t.open("/workshop");
    const importer = page.locator('[data-testid="pdf-import"]').first();
    await importer.waitFor({ state: "visible", timeout: 30_000 });

    // The desktop page's rule for workers: its own files only, so a blob is
    // refused. What the engine refuses is noted.
    await page.evaluate(() => {
      window.__refusedWorkers = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        if (event.effectiveDirective === "worker-src") window.__refusedWorkers.push(event.blockedURI);
      });
      const meta = document.createElement("meta");
      meta.httpEquiv = "Content-Security-Policy";
      meta.content = "worker-src 'self'";
      document.head.append(meta);
    });

    try {
      await importer.locator('input[type="file"]').setInputFiles({ name: FILE_NAME, mimeType: "application/pdf", buffer: await onePagePdf() });
      const review = page.locator('[data-testid="pdf-review"]').first();
      const alert = importer.locator('[role="alert"]');
      await review.or(alert).first().waitFor({ state: "visible", timeout: 60_000 });
      check(await review.isVisible(), `the import reaches its review (${(await alert.allInnerTexts()).join(" ")})`);
      const refused = await page.evaluate(() => window.__refusedWorkers);
      check(refused.length > 0 && refused.every((uri) => uri === "blob"), `the page's policy refused the reader's blob worker, as the desktop app's did (${JSON.stringify(refused)})`);
      const title = await review.locator("input").first().inputValue();
      check(title === "One Page Book", `the book was read: the workshop is named from its title (got "${title}")`);
    } finally {
      // The lead's imports are shared with the scenarios after this one.
      const listed = await api.get(`${base}/api/pdf-imports`);
      const body = await listed.json().catch(() => ({}));
      for (const item of body.imports ?? []) {
        if (item.fileName === FILE_NAME) await api.delete(`${base}/api/pdf-imports/${item.id}`);
      }
    }
  },
};

export default scenario;

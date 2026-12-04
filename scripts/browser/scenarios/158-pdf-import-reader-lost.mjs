// "Import an adventure PDF" when the PDF reader cannot be loaded: the
// connection drops as the GM picks the book, so none of the scripts the
// reader arrives in gets through. The pick must end and say what to do in
// plain words; it used to end with the browser's own sentence naming the
// script that failed (src/app/workshop/pdf-import/send-book.ts).
import { check } from "../lib.mjs";

const scenario = {
  name: "pdf-import-reader-lost",
  viewports: ["desktop"],
  async run(t) {
    const { page } = t;
    await t.open("/workshop");
    const importer = page.locator('[data-testid="pdf-import"]').first();
    await importer.waitFor({ state: "visible", timeout: 30_000 });

    const lose = (route) => (route.request().resourceType() === "script" || /\/pdfjs\//.test(route.request().url()) ? route.abort("connectionfailed") : route.continue());
    await page.route("**/*", lose);
    try {
      // The book is never opened, so its bytes need only be a file.
      await importer.locator('input[type="file"]').setInputFiles({ name: "reader-lost.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n") });
      const alert = importer.locator('[role="alert"]').first();
      await alert.waitFor({ state: "visible", timeout: 45_000 });
      const said = await alert.innerText();
      check(/PDF reader could not be loaded/i.test(said) && /reload/i.test(said), `the GM is told the reader did not load and what to do (got "${said}")`);
      check(!/chunk|module|import|fetch|\.js\b/i.test(said), `not which script failed (got "${said}")`);
      check(await importer.locator("button").first().isEnabled(), "the import button can be pressed again");
    } finally {
      await page.unroute("**/*", lose);
    }
  },
};

export default scenario;

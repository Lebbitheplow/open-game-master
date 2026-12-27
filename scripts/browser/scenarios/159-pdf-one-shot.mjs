// A one-shot imported from a PDF opens on its story: a player's came in with
// no backstory to be found, because the review's storyboard held only the
// book's places. The review shows the book's background first among the
// storyboard cards, then its scenes; a scan with no words in it says so
// (src/lib/pdf-import/story-logic.ts).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { oneShotPdf, ownFaces, PRINTED_MAPS, printedGridPdf, withoutLetters } from "../../lib/pdf-fixture.mjs";
import { check, eventually, untilStill } from "../lib.mjs";

async function fileOf(name, bytes) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "odm-pdf-one-shot-")), name);
  fs.writeFileSync(file, bytes);
  return file;
}

async function scan() {
  const doc = await PDFDocument.create();
  for (let page = 0; page < 3; page += 1) doc.addPage([612, 792]);
  return doc.save();
}

export default {
  name: "pdf-one-shot",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api } = t;
    // An account holds three imports at once, and later scenarios want room.
    const discard = async () => {
      const { imports = [] } = await (await api.get(`${base}/api/pdf-imports`)).json();
      for (const item of imports) await api.delete(`${base}/api/pdf-imports/${item.id}`);
    };
    const read = async (file) => {
      await t.open("/workshop");
      const importer = page.locator('[data-testid="pdf-import"]').first();
      await importer.waitFor({ state: "visible", timeout: 30_000 });
      await importer.locator('input[type="file"]').setInputFiles(file);
      const review = page.locator('[data-testid="pdf-review"]').first();
      await review.waitFor({ state: "visible", timeout: 120_000 });
      await untilStill(page);
      return review;
    };

    const review = await read(await fileOf("salt-lantern.pdf", await oneShotPdf()));
    await review.locator("section button", { hasText: "Storyboard cards" }).first().click();
    const cards = review.locator('[data-record^="beat:"]');
    await cards.first().waitFor({ state: "visible", timeout: 10_000 });
    const names = (await cards.allInnerTexts()).map((text) => text.replace(/\s+/g, " "));
    check(/Background/.test(names[0]), `the book's background is the first card (got "${names[0]}")`);
    check(names.length === 5 && /A Light Under the Water/.test(names[1]), `its scenes follow in order (got ${names.length} cards)`);
    check(!(await review.innerText()).includes("pictures with no words"), "a book with its words says nothing of a scan");
    await untilStill(page);
    await t.shot("pdf-one-shot-review");
    await discard();

    // A copy whose fonts do not say which letters they hold ("print friendly"
    // PDFs made on a Mac): another player's review was all signs.
    const coded = await read(await fileOf("print-friendly.pdf", await withoutLetters(await oneShotPdf({ faces: ownFaces() }))));
    await coded.locator("section button", { hasText: "Storyboard cards" }).first().click();
    const spelled = coded.locator('[data-record^="beat:"]');
    await spelled.first().waitFor({ state: "visible", timeout: 10_000 });
    check(/Background/i.test(await spelled.first().innerText()) && /Orsolya Venn put out the lamp/.test(await coded.innerText()), "a book of unnamed letters is read by their shapes");
    check((await coded.locator("p", { hasText: "6 of its 6 pages were read by how the letters look" }).count()) === 1, "and the review says to check it");
    await untilStill(page);
    await t.shot("pdf-one-shot-lettering");
    await discard();

    // Maps whose squares the page prints over them, or only letters along
    // their edges or a caption: a player's five came in as illustrations.
    const gridded = await read(await fileOf("bell-under-the-ice.pdf", await printedGridPdf()));
    await gridded.locator("section button", { hasText: "Maps" }).first().click();
    const maps = gridded.locator('[data-record^="map:"]');
    await maps.first().waitFor({ state: "visible", timeout: 10_000 });
    const listed = (await maps.allInnerTexts()).join(" ");
    check((await maps.count()) === PRINTED_MAPS.length && PRINTED_MAPS.every((map) => listed.includes(`Map: ${map.title}`)), `every battle map is one, under its place's name (${await maps.count()})`);
    await untilStill(page);
    await t.shot("pdf-one-shot-maps");
    const stamp = `Bell ${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    await gridded.locator("input").first().fill(stamp);
    await gridded.locator("button", { hasText: "Make the workshop" }).click();
    const made = await eventually(async () => ((await (await api.get(`${base}/api/workshops`)).json()).workshops ?? []).find((workshop) => workshop.title === stamp) ?? null, { label: "the imported workshop exists", timeoutMs: 30_000 });
    try {
      // The app goes to the new workshop by itself; a jump before it has
      // arrived is cancelled by its own.
      await page.locator("h1", { hasText: stamp }).first().waitFor({ state: "visible", timeout: 30_000 });
      await page.waitForLoadState("load");
      await t.open(`/workshop/${made.id}?system=maps`);
      const tile = page.getByText(`Map: ${PRINTED_MAPS[0].title}`).locator("visible=true").first();
      await tile.waitFor({ state: "visible", timeout: 20_000 });
      await tile.click();
      await page.getByRole("button", { name: "More for this map" }).locator("visible=true").first().waitFor({ state: "visible", timeout: 20_000 });
      await untilStill(page);
      check(/12\s*[x\u00d7]\s*12/.test(await page.locator("body").innerText()), "the map's board is the size the page prints, 12 by 12");
      await t.shot("pdf-one-shot-map-editor");
    } finally {
      await api.delete(`${base}/api/workshops/${made.id}`);
    }
    await discard();

    const empty = await read(await fileOf("scan.pdf", await scan()));
    const note = empty.locator("p", { hasText: "3 of this book's 3 pages are pictures with no words" });
    check((await note.count()) === 1, "a scan with no words says so");
    await t.shot("pdf-one-shot-scan");
    await discard();
  },
};

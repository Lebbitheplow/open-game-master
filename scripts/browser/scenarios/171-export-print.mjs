// The shelf's "Export", the printed card and the handout
// (src/app/workshop/export, src/app/workshop/print), on desktop and phone:
//
//   - In the Bestiary, "Export" lists the shelf with its
//     creature ticked; 5etools JSON downloads as one file crediting the
//     collection, Foundry as a zip once a spell is ticked too, and an entry
//     brought in with no known licence says why it stays. As a PDF the same
//     ticks are one book, a kind no other tool's file holds among them.
//   - A creature's printed block rolls its to-hit and damage in place, with
//     motion, and prints a one-page card (PDF) and saves it as a picture
//     (PNG); the half page picked once is kept for the next card.
//   - A spell's printed card in Homebrew prints the same way.
//   - A lore entry's Handout shows only what the players may read and prints.
//   - At a table, a WorldForge entry's Handout offers Show this now: the
//     players' screens show its words, never its hidden truth, notes,
//     secret passage or a field kept for the author.
import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import { readPdfInNode } from "../../lib/pdf-read-node.mjs";
import { axeViolations, check, eventually, laidOutBox, newContext, openPanelTab, signIn, untilStill } from "../lib.mjs";

export default {
  name: "export-print",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api, ids } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Export ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const created = [];
    const worldRefs = [];
    try {
      const monster = await api.post(`${base}/api/campaigns/${workshopId}/dm/bestiary`, { data: { from: "cr", name: `Ash Hound ${stamp}`, cr: 2 } });
      check(monster.ok(), `a creature (${monster.status()})`);
      created.push((await monster.json()).monster.id);
      const spell = await api.post(`${base}/api/homebrew`, {
        data: { kind: "spell", name: `Cinder Burst ${stamp}`, data: { desc: "Each creature in the area takes 3d6 fire damage.", level: 2, school: "evocation", casting_time: "1 action", range: "60 feet", components: "V, S", duration: "Instantaneous" } },
      });
      check(spell.ok(), `a spell (${spell.status()})`);
      created.push((await spell.json()).entry.id);
      const pasted = await api.post(`${base}/api/homebrew`, {
        data: { kind: "spell", name: `Borrowed Spark ${stamp}`, data: { desc: "A spark.", level: 1, school: "evocation", provenance: { origin: "imported", format: "pasted text", licence: "unknown" } } },
      });
      check(pasted.ok(), `a pasted spell (${pasted.status()})`);
      created.push((await pasted.json()).entry.id);
      const background = await api.post(`${base}/api/homebrew`, {
        data: { kind: "background", name: `Moth Keeper ${stamp}`, data: { desc: "You kept the lights of a night market.", skill_proficiencies: "Insight, Animal Handling" } },
      });
      check(background.ok(), `a background (${background.status()})`);
      created.push((await background.json()).entry.id);
      const lore = await api.post(`${base}/api/campaigns/${workshopId}/lore`, {
        data: { category: "history", title: `The Old Well ${stamp}`, body: "The well is older than the village.\n\n:::secret\nThe miller drowned his brother here.\n:::\n\nIts water tastes of iron.", visibility: "party", style: "parchment" },
      });
      check(lore.ok(), `a lore entry (${lore.status()})`);

      // Files reach the page's download, or in the apps the shell's bridge,
      // which reads the page's blob: there the blob is caught where it is made.
      const blobs = async () => {
        if (!t.app) return;
        await page.evaluate(() => {
          if (window.__odmFiles) return;
          window.__odmFiles = [];
          const make = URL.createObjectURL.bind(URL);
          URL.createObjectURL = (blob) => {
            if (blob instanceof Blob) window.__odmFiles.push(blob);
            return make(blob);
          };
        });
      };
      // `type`: in the apps, the blob of that type, since the page makes
      // others on the way (the PDF reader's worker on its first load).
      const saved = async (action, label, type) => {
        await blobs();
        const before = t.app ? await page.evaluate(() => window.__odmFiles.length) : 0;
        const download = t.app ? null : page.waitForEvent("download", { timeout: 60_000 });
        await action();
        if (download) {
          const file = await download;
          return { name: file.suggestedFilename(), bytes: fs.readFileSync(await file.path()) };
        }
        const find = () => page.evaluate(([from, kind]) => window.__odmFiles.slice(from).findLastIndex((blob) => blob.type === kind), [before, type]);
        await eventually(async () => (await find()) >= 0, { timeoutMs: 60_000, label });
        const at = before + (await find());
        const bytes = await page.evaluate(async (index) => Array.from(new Uint8Array(await window.__odmFiles[index].arrayBuffer())), at);
        return { name: "", bytes: Buffer.from(bytes) };
      };
      const themed = async (step, selector) => {
        const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
        for (const mode of ["dark", "light"]) {
          await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
          await untilStill(page).catch(() => undefined);
          const found = await axeViolations(page, selector);
          check(found.length === 0, `${step} fails axe in the ${mode} theme: ${found.map((entry) => `${entry.id} ${entry.help}`).join("; ")}`);
          await t.shot(`${step}-${mode}`);
        }
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
      };

      // ---- the Bestiary: export ----
      await t.open(`/workshop/${workshopId}?system=bestiary`);
      const exportButton = page.locator(`${root}[data-testid="bestiary-export"]`).locator("visible=true").first();
      await eventually(() => exportButton.isVisible(), { timeoutMs: 30_000, label: "the Bestiary's Export" });
      const box = await laidOutBox(exportButton);
      check(box && box.height >= 40, `a finger-sized button (${box?.height})`);
      await t.tap(exportButton);
      const dialog = page.locator('[data-testid="export-dialog"]').locator("visible=true").first();
      await eventually(() => dialog.isVisible(), { timeoutMs: 10_000, label: "the export dialog" });
      const rows = dialog.locator('[data-testid="export-entry"]');
      await eventually(async () => (await rows.count()) >= 3, { timeoutMs: 15_000, label: "the shelf listed" });
      const ticked = async (name) => dialog.locator("label", { hasText: name }).locator('[data-testid="export-entry"]').isChecked();
      check(await ticked(`Ash Hound ${stamp}`), "the creature starts ticked");
      check(!(await ticked(`Cinder Burst ${stamp}`)), "a spell starts unticked from the Bestiary");
      // Other scenarios in the same run leave their own creatures on this
      // shelf (the fight simulator's, a paste's), all ticked from the
      // Bestiary too, so the export starts from None and this one creature.
      const unticked = dialog.getByRole("button", { name: "None", exact: true });
      if (await unticked.count()) {
        await t.tap(unticked);
        await t.tap(dialog.locator("label", { hasText: `Ash Hound ${stamp}` }).locator('[data-testid="export-entry"]'));
      }
      const summary = dialog.locator('[data-testid="export-summary"]');
      await eventually(async () => /1 entry, as one 5etools homebrew JSON file/.test((await summary.textContent()) ?? ""), { label: "the summary for one creature" });
      check((await summary.evaluate((node) => node.getAnimations({ subtree: true }).length + (node.classList.contains("reveal") ? 1 : 0))) > 0, "the summary appeared without motion");
      await dialog.getByLabel("Collection name").fill(`Ash Wastes ${stamp}`);
      const five = await saved(() => t.tap(dialog.locator('[data-testid="export-download"]')), "the 5etools file", "application/json");
      const json = JSON.parse(five.bytes.toString("utf8"));
      check(json._meta?.edition === "classic", "the file names its edition");
      check(json._meta.sources.some((source) => source.full === `Ash Wastes ${stamp}`), `the sources credit the collection (${JSON.stringify(json._meta.sources)})`);
      check(json.monster?.[0]?.name === `Ash Hound ${stamp}`, "the creature is in the file");
      if (five.name) check(five.name.endsWith(".json"), `a JSON file (${five.name})`);
      await eventually(() => dialog.locator('[data-testid="export-said"]').isVisible(), { label: "the dialog says it saved" });
      await themed("export-dialog", '[data-testid="export-dialog"]');

      // Foundry with a spell ticked too: one document each, as a zip.
      await t.tap(dialog.locator('[data-testid="export-format-foundry"]'));
      await t.tap(dialog.locator("label", { hasText: `Cinder Burst ${stamp}` }).locator('[data-testid="export-entry"]'));
      await eventually(async () => /2 entries, as a zip of 2 files/.test((await summary.textContent()) ?? ""), { label: "the summary for a zip" });
      const zip = await saved(() => t.tap(dialog.locator('[data-testid="export-download"]')), "the Foundry zip", "application/zip");
      check(zip.bytes.subarray(0, 2).toString() === "PK", "the Foundry export is a zip");
      check(zip.bytes.includes(Buffer.from("fvtt-Actor-")), "the zip holds the creature's Actor");
      // An entry with no known licence says why it stays.
      await t.tap(dialog.locator("label", { hasText: `Borrowed Spark ${stamp}` }).locator('[data-testid="export-entry"]'));
      const refused = dialog.locator('[data-testid="export-refused"]');
      await eventually(() => refused.isVisible(), { label: "the refusal" });
      check(/no known licence/.test((await refused.textContent()) ?? ""), "the refusal does not say why");

      // As a PDF: every kind on the shelf goes, a background too, under the
      // collection's name.
      await t.tap(dialog.locator('[data-testid="export-format-pdf"]'));
      await t.tap(dialog.locator("label", { hasText: `Moth Keeper ${stamp}` }).locator('[data-testid="export-entry"]'));
      await eventually(async () => /3 entries, as one PDF file/.test((await summary.textContent()) ?? ""), { label: "the summary for a PDF" });
      const theme = dialog.locator('[data-testid="book-look"]').getByRole("button", { name: "Theme", exact: true });
      await eventually(() => theme.isVisible(), { label: "the theme the PDF wears" });
      check(((await theme.textContent()) ?? "").trim().length > 0, "it opens on a theme");
      await themed("export-pdf", '[data-testid="export-dialog"]');
      await t.tap(dialog.locator('[data-testid="export-preview"]'));
      const pages = page.locator('[data-testid="pdf-preview"]').locator("visible=true").first();
      await eventually(() => pages.locator('canvas[data-page="1"]').first().isVisible(), { timeoutMs: 60_000, label: "the collection's pages before it is saved" });
      await untilStill(page).catch(() => undefined);
      await t.shot("export-preview");
      await page.keyboard.press("Escape");
      await eventually(async () => (await pages.count()) === 0 && (await dialog.isVisible()), { label: "back in the export" });
      const bookFile = await saved(() => t.tap(dialog.locator('[data-testid="export-download"]')), "the collection as a PDF", "application/pdf");
      fs.writeFileSync(t.shotPath("collection").replace(/png$/, "pdf"), bookFile.bytes);
      const collection = await PDFDocument.load(bookFile.bytes);
      check(collection.getTitle() === `Ash Wastes ${stamp}`, `the PDF is titled for the collection (${collection.getTitle()})`);
      const printed = (await readPdfInNode(new Uint8Array(bookFile.bytes))).pages.map((sheet) => sheet.runs.map((run) => run.s).join(" ")).join("\n");
      for (const words of [`Ash Hound ${stamp}`, `Cinder Burst ${stamp}`, `Moth Keeper ${stamp}`, "System Reference Document 5.1"]) check(printed.includes(words), `the PDF holds "${words}"`);
      check(!printed.includes("Borrowed Spark"), "the entry with no known licence stays out of the PDF too");
      await page.keyboard.press("Escape");

      // ---- the printed block: rolls in place, the card ----
      await t.tap(page.locator(`${root}button`, { hasText: `Ash Hound ${stamp}` }).locator("visible=true").first());
      const block = page.locator('[data-testid="printed-block"]').locator("visible=true").first();
      await eventually(() => block.isVisible(), { timeoutMs: 20_000, label: "the printed block" });
      await t.tap(block.locator("button[aria-expanded]").first());
      const roll = block.locator("[data-roll]").first();
      await eventually(() => roll.isVisible(), { timeoutMs: 10_000, label: "a rollable line" });
      await t.tap(roll);
      const result = block.locator('[data-testid="roll-result"]').first();
      await eventually(() => result.isVisible(), { label: "the roll's result" });
      check((await result.evaluate((node) => node.getAnimations().length)) > 0, "the result appeared without motion");
      check(/\d/.test((await result.textContent()) ?? ""), "the result shows no number");
      await untilStill(page).catch(() => undefined);
      await t.shot("printed-block-roll");
      const card = block.locator('[data-testid="print-card"]');
      await t.tap(card.locator('[data-testid="print-card-preview"]'));
      const sheet = page.locator('[data-testid="pdf-preview"]').locator("visible=true").first();
      await eventually(() => sheet.locator('canvas[data-page="1"]').first().isVisible(), { timeoutMs: 60_000, label: "the card before it is printed" });
      await untilStill(page).catch(() => undefined);
      await t.shot("card-preview");
      await page.keyboard.press("Escape");
      await eventually(async () => (await sheet.count()) === 0, { label: "the card's preview closes" });
      const pdf = await saved(() => t.tap(card.locator('[data-testid="print-card-pdf"]')), "the card PDF", "application/pdf");
      const doc = await PDFDocument.load(pdf.bytes);
      check(doc.getPageCount() === 1, `one page (${doc.getPageCount()})`);
      check(doc.getTitle() === `Ash Hound ${stamp}`, `the card is titled for the creature (${doc.getTitle()})`);
      await t.tap(card.getByRole("radio", { name: "Half page" }));
      const png = await saved(() => t.tap(card.locator('[data-testid="print-card-png"]')), "the card picture", "image/png");
      check(png.bytes.subarray(1, 4).toString() === "PNG", "the picture is a PNG");
      check((await page.evaluate(() => localStorage.getItem("odm:card-size"))) === "half", "the half page is kept for the next card");
      await themed("printed-block", '[data-testid="printed-block"]');
      await page.keyboard.press("Escape");
      const leave = page.getByRole("button", { name: /^(Discard|Throw it away|Leave)/ });
      if (await leave.count()) await t.tap(leave.first());

      // ---- Homebrew: a spell's printed card ----
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const spells = page.getByRole("radio", { name: /^Spells/ }).locator("visible=true").first();
      await eventually(() => spells.isVisible(), { timeoutMs: 30_000, label: "the Spells shelf" });
      await t.tap(spells);
      const spellRow = page.locator(`${root}button`, { hasText: `Cinder Burst ${stamp}` }).locator("visible=true").first();
      await eventually(() => spellRow.isVisible(), { timeoutMs: 30_000, label: "the spell on the shelf" });
      await t.tap(spellRow);
      const entry = page.locator('[data-testid="printed-entry"]').locator("visible=true").first();
      await eventually(() => entry.isVisible(), { timeoutMs: 15_000, label: "the spell's printed card" });
      await t.tap(entry.locator("button[aria-expanded]").first());
      await eventually(() => entry.locator("[data-roll]").first().isVisible(), { label: "the spell's damage to roll" });
      const spellPdf = await saved(() => t.tap(entry.locator('[data-testid="print-card-pdf"]')), "the spell card", "application/pdf");
      check((await PDFDocument.load(spellPdf.bytes)).getPageCount() === 1, "the spell card is one page");
      await t.shot("spell-printed-card");
      await page.keyboard.press("Escape");
      if (await leave.count()) await t.tap(leave.first());

      // ---- Lore: the handout ----
      await t.open(`/workshop/${workshopId}?system=lore`);
      const loreRow = page.locator(`${root}button`, { hasText: `The Old Well ${stamp}` }).locator("visible=true").first();
      await eventually(() => loreRow.isVisible(), { timeoutMs: 30_000, label: "the lore entry" });
      await t.tap(loreRow);
      const handoutButton = page.locator('[data-testid="lore-handout"]').locator("visible=true").first();
      await eventually(() => handoutButton.isVisible(), { timeoutMs: 15_000, label: "the Handout button" });
      await t.tap(handoutButton);
      const preview = page.locator('[data-testid="handout-preview"]').locator("visible=true").first();
      await eventually(() => preview.isVisible(), { timeoutMs: 10_000, label: "the handout preview" });
      const words = (await preview.textContent()) ?? "";
      check(/tastes of iron/.test(words), "the handout lost the players' words");
      check(!/drowned/.test(words), "the handout printed a secret passage");
      check(!(await page.locator('[data-testid="handout-show"]').count()), "a workshop has no table to show it to");
      const handoutPdf = await saved(() => t.tap(page.locator('[data-testid="handout-print-pdf"]').locator("visible=true").first()), "the handout PDF", "application/pdf");
      check((await PDFDocument.load(handoutPdf.bytes)).getPageCount() === 1, "the handout is one page");
      await themed("handout", '[data-testid="handout-dialog"]');
      await page.keyboard.press("Escape");

      // ---- At a table: a WorldForge entry shown to the players ----
      // A table the lead runs as its GM, the player seated: whoever runs an
      // AI table's story is offered no handouts to show.
      const gmTable = ids.romanceTables[t.viewport].id;
      const table = `${base}/api/campaigns/${gmTable}`;
      const types = (await (await api.get(`${table}/world`)).json()).doc.types;
      const npcName = `Old Mother Brine ${stamp}`;
      const npc = await api.post(`${table}/world/entities`, {
        data: {
          typeId: types.find((type) => type.shelf === "npc").id,
          name: npcName,
          article: "She sells charms on the quay.\n\n:::secret\nShe drowned the lighthouse keeper.\n:::",
          hiddenTruth: "She is the sea hag of the reef.",
          notes: "Reveal at the second visit.",
        },
      });
      check(npc.ok(), `a WorldForge entry at the table (${npc.status()})`);
      const npcRef = (await npc.json()).entity.ref;
      worldRefs.push(npcRef);
      await t.open(`/campaigns/${gmTable}`);
      await openPanelTab(t, "world");
      const npcRow = page.locator(`${root}button`, { hasText: npcName }).locator("visible=true").first();
      await eventually(() => npcRow.isVisible(), { timeoutMs: 30_000, label: "the entry in the table's World" });
      await t.tap(npcRow);
      const worldHandoutButton = page.locator('[data-testid="world-handout"]').locator("visible=true").first();
      await eventually(() => worldHandoutButton.isVisible(), { timeoutMs: 15_000, label: "the entry's Handout" });
      await t.tap(worldHandoutButton);
      const worldPreview = page.locator('[data-testid="handout-preview"]').locator("visible=true").first();
      await eventually(() => worldPreview.isVisible(), { timeoutMs: 10_000, label: "the entry's handout preview" });
      const previewWords = (await worldPreview.textContent()) ?? "";
      check(/sells charms/.test(previewWords) && !/lighthouse|sea hag|second visit/.test(previewWords), `the preview holds only the players' words (${previewWords.slice(0, 160)})`);
      const show = page.locator('[data-testid="handout-show"]').locator("visible=true").first();
      await eventually(() => show.isVisible(), { label: "Show this now at a table" });
      // Measured once the dialog has finished opening: it grows in from a
      // little smaller, and a box read mid-way is that much short.
      await untilStill(page);
      const showBox = await laidOutBox(show);
      check(showBox && showBox.height >= 40, `Show this now is a finger's size (${JSON.stringify(showBox)})`);
      for (const id of ["handout-print-pdf", "handout-print-png"]) {
        const box = await laidOutBox(page.locator(`[data-testid="${id}"]`).locator("visible=true").first());
        check(box && box.height >= 40, `${id} is a finger's size (${JSON.stringify(box)})`);
      }
      await themed("world-handout", '[data-testid="handout-dialog"]');
      const playerContext = await newContext(page.context().browser(), t.viewport, { app: false });
      try {
        await signIn(playerContext, base, ids.player, ids.password);
        const playerPage = await playerContext.newPage();
        await playerPage.goto(`${base}/campaigns/${gmTable}`, { waitUntil: "networkidle", timeout: 120_000 });
        await t.tap(show);
        const said = page.locator('[data-testid="world-handout-shown"]').locator("visible=true").first();
        await eventually(async () => /on every player's screen/.test((await said.textContent()) ?? ""), { timeoutMs: 15_000, label: "the GM told it is shown" });
        await eventually(async () => /sells charms on the quay/.test(await playerPage.locator("body").innerText()), { timeoutMs: 30_000, label: "the handout on the player's screen" });
        const seen = await playerPage.locator("body").innerText();
        check(seen.includes(npcName), "the player's handout names the entry");
        for (const kept of ["lighthouse keeper", "sea hag", "second visit", ":::secret"]) {
          check(!seen.includes(kept), `the player's screen shows "${kept}"`);
        }
        await untilStill(playerPage).catch(() => undefined);
        await playerPage.screenshot({ path: t.shotPath("world-handout-player") }).catch(() => {});
        await playerPage.evaluate(() => (document.documentElement.dataset.theme = "light"));
        await untilStill(playerPage).catch(() => undefined);
        await playerPage.screenshot({ path: t.shotPath("world-handout-player-light") }).catch(() => {});
      } finally {
        await playerContext.close().catch(() => {});
        await api.post(`${table}/dm/invoke`, { data: { name: "dismiss_handout", args: {} } }).catch(() => {});
      }
    } finally {
      for (const ref of worldRefs) await api.delete(`${base}/api/campaigns/${ids.romanceTables[t.viewport].id}/world/entities/${encodeURIComponent(ref)}`).catch(() => {});
      // Forgotten, then gone for good: the lead's shelf is every scenario's.
      for (const id of created) {
        await api.delete(`${base}/api/homebrew/${id}`).catch(() => {});
        await api.delete(`${base}/api/homebrew/${id}?purge=1`).catch(() => {});
      }
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

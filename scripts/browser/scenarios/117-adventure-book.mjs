// The workshop as a PDF book (src/lib/book): the Share panel's "Download a
// PDF book" asks what goes in it, sets that as a laid-out adventure in the
// browser and hands it over as a file anybody can read or print:
//
//   - The button waits for the same name, line and inspiration the bundle
//     does.
//   - In a workshop that holds two campaigns, one press makes the book of one
//     of them: its people, places, fight, maps and clock, and nothing of the
//     other's. What belongs to neither is named, with a way to put it in.
//   - A thing ticked away that something still uses is named too.
//   - A map made in the app, with no picture of its own, is painted into the
//     book, and so is the region map.
//   - The book wears a visual theme: the one its author made in the workshop
//     to begin with, their picture and colours on its pages, or any other.
//   - An older host that cannot choose makes the whole book at once, and one
//     without the book route shows no button.
import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import { readPdfInNode } from "../../lib/pdf-read-node.mjs";
import { axeViolations, check, eventually, laidOutBox, untilStill } from "../lib.mjs";

const card = (kind, title, body, edges = [], links = {}) => ({ kind, title, body, edges, routes: [], links, x: 0, y: 0 });
const place = (name, layoutDescription, more = {}) => ({ name, layoutDescription, connections: [], ...more });

// A cellar: walls all round, a wall across it with a gap, a pool.
function cellar(width, height) {
  let out = "";
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const wall = x === 0 || y === 0 || x === width - 1 || y === height - 1 || (x === 7 && y !== 5);
      out += wall ? "#" : x > 9 && x < 13 && y > 6 && y < 9 ? "~" : ".";
    }
  }
  return out;
}

const drawing = (name, labels) => ({ name, notes: "", tags: [], width: 18, height: 12, terrain: cellar(18, 12), ambient: "dim", theme: "dungeon", lights: [], seed: 11, backdrop: "", labels });

// Two campaigns in one workshop, as an author who keeps everything in one
// place has them.
function twoCampaigns(stamp) {
  const land = Array.from({ length: 48 * 32 }, (_, at) => (at % 48 < 9 ? "w" : (at * 7) % 11 === 0 ? "f" : at % 48 > 40 ? "h" : "p")).join("");
  return {
    kind: "odm.workshop",
    version: 1,
    manifest: { name: `Two campaigns ${stamp}`, blurb: "Everything in one place.", version: "1.0.0", author: "", homepage: "", inspiredBy: "Original work", rightsHolder: "" },
    genre: "high_fantasy",
    premise: "The house world.",
    targetParty: { size: 4, level: 2 },
    storyboard: [
      card("hook", "Teeth for sale", "Mother Grell sells teeth that still bite.", [1], { npc: 0 }),
      card("encounter", "The cold cellar", "Her stock wakes up.", [], { encounter: 0, location: 0 }),
      card("hook", "The brass caravan", "A caravan of brass camels walks in from the dunes.", [3], { npc: 1 }),
      card("encounter", "The salt gate", "The gate counts everyone who passes.", [], { encounter: 1, location: 2 }),
      card("event", "Rain of ash", "Somewhere, a mountain coughs."),
    ],
    npcs: [
      { name: "Mother Grell", role: "a tooth merchant", location: "Goblin Market", attitude: "indifferent" },
      { name: "Captain Oru", role: "a caravan master", location: "The Salt Gate", attitude: "friendly" },
    ],
    locations: [
      place("Grell's Cellar", "Shelves of jars, all of them humming.", { map: 0, partOf: "Goblin Market" }),
      place("Goblin Market", "Stalls lit by caged moths.", { connections: ["The Salt Gate"] }),
      place("The Salt Gate", "An arch of white salt.", { map: 1 }),
    ],
    maps: [drawing("The cellar", [{ x: 3, y: 3, text: "Jars", dmOnly: false }, { x: 14, y: 3, text: "Hidden stair", dmOnly: true }]), drawing("The gate", [])],
    encounters: [
      { name: "The stock wakes", enemies: ["goblin x3"], battlefield: "Shelves topple.", map: { map: 0 } },
      { name: "The counting", enemies: ["skeleton x2"], battlefield: "Open sand.", map: { map: 1 } },
    ],
    clocks: [{ name: "The moths go out", segments: 4, attach: { kind: "quest", index: 0 }, fills: "The market closes for a century." }],
    overworld: { seed: 5, width: 48, height: 32, terrain: land, anchors: [{ location: 1, x: 15, y: 12 }, { location: 2, x: 33, y: 21 }] },
  };
}

export default {
  name: "adventure-book",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const made = await api.post(`${base}/api/workshops/import`, { data: { text: JSON.stringify(twoCampaigns(stamp)) } });
    check(made.ok(), `a workshop with two campaigns (${made.status()} ${(await made.text()).slice(0, 300)})`);
    const workshopId = (await made.json()).workshopId;
    // A workshop left behind is one more on the lead's shelf, which a later
    // scenario in the same shard reads as empty.
    try {
      // A theme the author made here: gothic with their own corner and colours.
      const uploaded = await api.post(`${base}/api/upload`, { data: { name: "corner.webp", type: "image/webp", dataUrl: `data:image/webp;base64,${fs.readFileSync(new URL("../../../public/assets/themes/fey/luna-moth-corner-v2.webp", import.meta.url)).toString("base64")}` } });
      check(uploaded.ok(), `the author's corner (${uploaded.status()} ${(await uploaded.text()).slice(0, 200)})`);
      const corner = (await uploaded.json()).url;
      const look = await api.post(`${base}/api/workshops/${workshopId}/themes`, { data: { name: `Moth Market ${stamp}`, definition: { base: "gothic", colors: { surface: "#2a2440", accent: "#c0409a" }, art: { corner }, artDay: {} } } });
      check(look.status() === 201, `a theme of the author's own (${look.status()} ${(await look.text()).slice(0, 200)})`);

      await t.open(`/workshop/${workshopId}?system=share`);
      const button = page.locator(`${root}button`, { hasText: "Download a PDF book" }).locator("visible=true").first();
      await eventually(() => button.count(), { timeoutMs: 30_000, label: "the PDF book button" });
      check(await button.isDisabled(), "the book waits for a name, a line and what it is inspired by");
      const field = (label) => page.getByLabel(label, { exact: true }).locator("visible=true").first();
      const credits = async () => {
        await field("Name").fill(`Goblin Market ${stamp}`);
        await field("One line about it").fill("Something is selling teeth.");
        await field("Inspired by").fill("Original work");
        await eventually(async () => !(await button.isDisabled()), { label: "the button opens once the credits are in" });
      };
      await credits();
      const box = await button.boundingBox();
      check(box && box.height >= 40, `a finger-sized button (${box?.height})`);

      // The apps hand a page's file to the shell (the Android download
      // bridge, the desktop's save dialog), so there the PDF is read where
      // the page makes it.
      if (t.app) {
        await page.evaluate(() => {
          window.__odmBooks = [];
          const make = URL.createObjectURL.bind(URL);
          URL.createObjectURL = (blob) => {
            if (blob instanceof Blob && blob.type === "application/pdf") window.__odmBooks.push(blob);
            return make(blob);
          };
        });
      }
      const bookFrom = async (press) => {
        const before = t.app ? await page.evaluate(() => window.__odmBooks.length) : 0;
        const download = t.app ? null : page.waitForEvent("download", { timeout: 90_000 });
        await press();
        const status = page.locator('[role="status"]', { hasText: "Your book is downloading" }).locator("visible=true").first();
        await eventually(() => status.count(), { timeoutMs: 90_000, label: "the book is handed over" });
        check(!/could not be drawn|stayed out/.test((await status.textContent()) ?? ""), `every map was painted (${await status.textContent()})`);
        if (download) {
          const file = await download;
          return { name: file.suggestedFilename(), bytes: fs.readFileSync(await file.path()) };
        }
        await eventually(() => page.evaluate((count) => window.__odmBooks.length > count, before), { label: "the app's screen made the PDF" });
        const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__odmBooks.at(-1).arrayBuffer())));
        return { name: "", bytes: Buffer.from(bytes) };
      };
      const read = async (file, name) => {
        check(file.bytes.subarray(0, 5).toString() === "%PDF-", "the file is a PDF");
        fs.writeFileSync(t.shotPath(name).replace(/png$/, "pdf"), file.bytes);
        const { pages } = await readPdfInNode(new Uint8Array(file.bytes));
        return { pages, text: pages.map((sheet) => sheet.runs.map((run) => run.s).join(" ")).join("\n") };
      };

      // ---- what goes in ----
      await t.tap(button);
      const dialog = page.locator('[data-testid="book-dialog"]').locator("visible=true").first();
      await eventually(() => dialog.isVisible(), { timeoutMs: 15_000, label: "the dialog that asks what goes in" });
      const everything = dialog.locator('[data-testid="book-everything"]');
      await eventually(() => everything.isVisible(), { timeoutMs: 15_000, label: "the workshop's contents" });
      check((await everything.getAttribute("aria-pressed")) === "true", "it opens on everything");
      const stories = dialog.locator('[data-testid="book-story"]');
      check((await stories.count()) === 2, `both stories are offered (${await stories.count()})`);
      check((await stories.first().evaluate((node) => node.closest("ul").classList.contains("stagger"))) === true, "the choices arrive with motion");
      for (const control of [everything, stories.first(), dialog.locator('[data-testid="book-group-card"] [aria-expanded]'), dialog.locator('[data-testid="book-download"]')]) {
        const size = await laidOutBox(control);
        check(size && size.height >= 40, `a finger-sized control (${size?.height})`);
      }
      const themed = async (step) => {
        const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
        for (const mode of ["dark", "light"]) {
          await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
          await untilStill(page).catch(() => undefined);
          const found = await axeViolations(page, '[data-testid="book-dialog"]');
          check(found.length === 0, `${step} fails axe in the ${mode} theme: ${found.map((entry) => `${entry.id} ${entry.help}`).join("; ")}`);
          await t.shot(`${step}-${mode}`);
        }
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
      };
      // ---- the theme it wears ----
      const wears = dialog.locator('[data-testid="book-look"]');
      const picker = wears.getByRole("button", { name: "Theme", exact: true });
      await eventually(async () => (await picker.textContent())?.includes(`Moth Market ${stamp}`), { label: "the book opens on the theme made in this workshop" });
      const themeBox = await laidOutBox(picker);
      check(themeBox && themeBox.height >= 40, `a finger-sized picker (${themeBox?.height})`);
      const served = [];
      page.on("request", (request) => served.push(new URL(request.url()).pathname));
      await themed("book-everything");

      // ---- one story ----
      await t.tap(stories.filter({ hasText: "Teeth for sale" }));
      await eventually(async () => (await stories.filter({ hasText: "Teeth for sale" }).getAttribute("aria-pressed")) === "true", { label: "the story is chosen" });
      const untied = dialog.locator('[data-testid="book-untied"]');
      await eventually(() => untied.isVisible(), { label: "what belongs to no story is said" });
      check(/2 things here belong to no story and stay out: Premise, Rain of ash\./.test((await untied.textContent()) ?? ""), `it is named (${await untied.textContent()})`);
      const cast = dialog.locator('[data-testid="book-group-npc"]');
      check(/1 of 2/.test((await cast.textContent()) ?? ""), `half the cast (${await cast.textContent()})`);
      check((await cast.getByRole("checkbox").first().getAttribute("aria-checked")) === "mixed", "a kind half in is a half-ticked box");
      await themed("book-story");

      // Looked at first, from the choice as it stands.
      await t.tap(dialog.locator('[data-testid="book-preview"]'));
      const preview = page.locator('[data-testid="pdf-preview"]').locator("visible=true").first();
      await eventually(() => preview.locator('canvas[data-page="1"]').first().isVisible(), { timeoutMs: 90_000, label: "the book's pages before it is saved" });
      check((await preview.locator('[data-testid="book-look"]').textContent())?.includes(`Moth Market ${stamp}`), "in the theme chosen for it");
      await untilStill(page).catch(() => undefined);
      await t.shot("book-preview");
      await page.keyboard.press("Escape");
      await eventually(async () => (await preview.count()) === 0 && (await dialog.isVisible()), { label: "back in the choice" });

      const one = await read(await bookFrom(() => t.tap(dialog.locator('[data-testid="book-download"]'))), "one-story");
      for (const words of ["Teeth for sale", "The cold cellar", "Mother Grell", "Shelves of jars", "The stock wakes", "Goblin", "The moths go out", "Goblin Market"]) check(one.text.includes(words), `the story's book says "${words}"`);
      check(!/brass|Oru|Salt Gate|salt gate|counting|Skeleton|Rain of ash|house world/i.test(one.text), `nothing of the other campaign (${one.text.match(/.{30}(brass|Oru|Salt Gate|counting|Skeleton|Rain of ash|house world).{20}/i)?.[0] ?? ""})`);
      check(one.pages.filter((sheet) => sheet.pictures.length).length >= 2, "the cellar and the region map are painted into it");
      check(served.includes(corner), "the author's own corner is on its pages");

      // Another theme, from the keyboard where there is one.
      if (t.viewport === "desktop") {
        await picker.focus();
        await page.keyboard.press("Enter");
      } else {
        await t.tap(picker);
      }
      const list = page.getByRole("menu");
      await eventually(() => list.isVisible(), { label: "the themes" });
      check(/^\s*your own themes/i.test(await list.innerText()), `the author's own come first (${(await list.innerText()).slice(0, 80)})`);
      await untilStill(page).catch(() => undefined);
      await t.shot("book-themes");
      const forge = list.getByRole("menuitemradio", { name: /^Deep Forge/ });
      if (t.viewport === "desktop") {
        await page.keyboard.type("Deep", { delay: 40 });
        await eventually(() => forge.evaluate((node) => node === document.activeElement), { label: "a theme found by typing its name" });
        await page.keyboard.press("Enter");
      } else {
        await t.tap(forge);
      }
      await eventually(async () => (await picker.textContent())?.includes("Deep Forge"), { label: "the theme is changed" });
      if (t.viewport === "desktop") await eventually(() => picker.evaluate((node) => node === document.activeElement), { label: "focus is back on the picker" });

      // ---- by hand ----
      const maps = dialog.locator('[data-testid="book-group-map"]');
      await t.tap(maps.locator("[aria-expanded]"));
      const cellarBox = maps.locator("label", { hasText: "The cellar" }).locator('[data-testid="book-item"]');
      await eventually(() => cellarBox.isVisible(), { label: "the maps open" });
      await t.tap(maps.locator("label", { hasText: "The cellar" }));
      const missing = dialog.locator('[data-testid="book-missing"]');
      await eventually(() => missing.isVisible(), { label: "a map its fight uses is missed" });
      check(/The cellar/.test((await missing.textContent()) ?? ""), "it is named");
      await t.shot("book-missing");
      await t.tap(missing.getByRole("button"));
      await eventually(async () => (await missing.count()) === 0 && (await cellarBox.isChecked()), { label: "and put back" });
      await t.tap(untied.getByRole("button"));
      await eventually(async () => (await untied.count()) === 0, { label: "the loose things are put in" });
      await untilStill(page).catch(() => undefined);
      await t.shot("book-by-hand");

      // ---- everything ----
      await t.tap(everything);
      const file = await bookFrom(() => t.tap(dialog.locator('[data-testid="book-download"]')));
      if (file.name) check(/^goblin_market.*\.pdf$/.test(file.name), `the file is named for the book (${file.name})`);
      const doc = await PDFDocument.load(file.bytes);
      check(doc.getTitle() === `Goblin Market ${stamp}`, `the PDF carries the book's title (${doc.getTitle()})`);
      const all = await read(file, "everything");
      check(["Mother Grell", "Captain Oru", "Rain of ash", "The house world"].every((words) => all.text.includes(words)), "the whole workshop is in the whole book");
      check(served.some((path) => path.includes("/themes/forge/")), "it wears the theme picked for it");
      if (t.app) {
        // The download bridge reads the page's file in the page: a blob:
        // address sent to the host failed with "Failed to parse URL", and
        // one the page's policy refused with "Failed to fetch".
        await page.waitForTimeout(1500);
        const body = (await page.locator("body").textContent()) ?? "";
        check(!/Failed to (execute|parse|fetch)|could not be saved/i.test(body), `the file reached the app's download bridge (${body.match(/Failed to .{0,60}/)?.[0] ?? ""})`);
      }

      // ---- by keyboard ----
      if (t.viewport === "desktop") {
        await stories.last().focus();
        await page.keyboard.press("Enter");
        await eventually(async () => (await stories.last().getAttribute("aria-pressed")) === "true", { label: "a story chosen from the keyboard" });
      }
      await page.keyboard.press("Escape");
      await eventually(async () => (await dialog.count()) === 0, { label: "the dialog closes" });
      await eventually(() => button.evaluate((node) => node === document.activeElement), { timeoutMs: 3_000, label: "focus goes back to the button that opened it" });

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

      // ---- older hosts ----
      if (t.app) return;
      let missingFlags = ["bookContents"];
      await page.route("**/api/capabilities**", async (route) => {
        const response = await route.fetch();
        const body = await response.json().catch(() => ({}));
        if (body.features) for (const flag of missingFlags) delete body.features[flag];
        await route.fulfill({ response, json: body });
      });
      await t.open(`/workshop/${workshopId}?system=share`);
      await eventually(() => button.count(), { timeoutMs: 30_000, label: "the button on a host that cannot choose" });
      await credits();
      const whole = await read(await bookFrom(() => t.tap(button)), "older-host");
      check(whole.text.includes("Captain Oru") && whole.text.includes("Mother Grell"), "there the button makes the whole book");
      missingFlags = ["bookContents", "adventureBook"];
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

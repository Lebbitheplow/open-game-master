// A player's own theme (docs/custom-themes.md), from the workshop to a whole
// table, on desktop and phone, on the website and in the app's own screens:
//
//   - Themes in a workshop starts a copy of a built-in theme, named and open
//     in the editor with a sample that follows every change;
//   - a frame painted on flat green comes back cut out, the original's
//     corners go with the original's frame, and each part goes back to the
//     original by itself; a picture that cannot be used says why;
//   - leaving with changes not saved asks first;
//   - Save keeps it, by day and night every text in the editor can be read
//     and every control is named and a finger's size on a phone;
//   - the theme panel offers it for this screen, and for the whole table,
//     whose copy then shows on a page that did not ask for it, pictures and
//     all, and outlives the theme in the workshop.
import { axeViolations, check, eventually, sleep } from "../lib.mjs";

const MIN = 39.5;
// An uploaded picture as a style names it. The apps fetch it with the
// player's sign-in and put an object URL in its place.
const UPLOADED = /\/uploads\/|blob:/;

// The pictures a player would upload, drawn here: a frame on flat green, a
// checkerboard pretending to be see-through, and a plain surface.
const draw = (page, kind) =>
  page.evaluate(async (what) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const pen = canvas.getContext("2d");
    if (what === "frame") {
      pen.fillStyle = "#00ff00";
      pen.fillRect(0, 0, 512, 512);
      pen.strokeStyle = "#8a4b2a";
      pen.lineWidth = 44;
      pen.strokeRect(34, 34, 444, 444);
      pen.fillStyle = "#e0b060";
      for (const [x, y] of [[40, 40], [472, 40], [40, 472], [472, 472]]) {
        pen.beginPath();
        pen.arc(x, y, 34, 0, Math.PI * 2);
        pen.fill();
      }
    } else if (what === "top" || what === "bottom") {
      pen.fillStyle = what === "top" ? "#e0b060" : "#46b5cc";
      pen.fillRect(0, 0, 48, 512);
      pen.fillRect(0, what === "top" ? 0 : 464, 512, 48);
      pen.beginPath();
      pen.arc(76, what === "top" ? 76 : 436, 70, 0, Math.PI * 2);
      pen.fill();
    } else if (what === "checker") {
      for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) {
        pen.fillStyle = (x + y) % 2 ? "#c8c8c8" : "#ffffff";
        pen.fillRect(x * 32, y * 32, 32, 32);
      }
    } else {
      pen.fillStyle = "#243a4a";
      pen.fillRect(0, 0, 512, 512);
      pen.fillStyle = "#2c4658";
      for (let y = 0; y < 512; y += 24) pen.fillRect(0, y, 512, 8);
    }
    return canvas.toDataURL("image/png").split(",")[1];
  }, kind).then((data) => ({ name: `${kind}.png`, mimeType: "image/png", buffer: Buffer.from(data, "base64") }));

const variable = (page, name) => page.evaluate((key) => document.documentElement.style.getPropertyValue(key), name);
const customOn = (page) => page.evaluate(() => document.documentElement.dataset.themeCustom ?? "");
const loads = (page, value) => page.evaluate(async (style) => {
  const address = /url\("?([^")]+)"?\)/.exec(style)?.[1];
  if (!address) return false;
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0);
    image.onerror = () => resolve(false);
    image.setAttribute("src", address);
  });
}, value);

export default {
  name: "custom-themes",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api, ids } = t;
    const tag = `${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-3)}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Looks ${tag}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const before = (await (await api.get(`${base}/api/campaigns/${ids.lobbyId}`)).json()).campaign.gameSettings.appearanceTheme;
    // The page keeps the choice in memory as well, and drops both when another
    // tab clears the storage. The apps never reload the page itself.
    const forget = () => page.evaluate(() => {
      for (const key of ["odm.appearance", "odm.appearance-look", "odm.theme"]) window.localStorage.removeItem(key);
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    }).catch(() => undefined);
    // A colour where the page is drawn, which in the apps is a root of its own
    // inside <html>.
    const drawn = (name) => page.locator(`${root}button`).locator("visible=true").first().evaluate((node, key) => getComputedStyle(node).getPropertyValue(key).trim().toLowerCase(), name);
    const saved = async () => (await (await api.get(`${base}/api/workshops/${workshopId}/themes`)).json()).themes;
    const button = (name, scope = root) => page.locator(`${scope}button`).filter({ hasText: name }).locator("visible=true").first();

    try {
      await forget();
      await t.open(`/workshop/${workshopId}?system=themes`);
      const start = button("New theme");
      await eventually(() => start.count(), { timeoutMs: 30_000, label: "New theme in the workshop" });
      await t.shot("empty");
      await t.tap(start);
      const choice = page.getByRole("dialog").locator(".appearance-option", { hasText: "Arcane" }).first();
      await eventually(() => choice.count(), { timeoutMs: 15_000, label: "the themes to start from" });
      await t.shot("choose");
      await t.tap(choice);

      const editor = page.locator(`${root}section[aria-label^="Edit "]`);
      await eventually(() => editor.count(), { timeoutMs: 20_000, label: "the editor" });
      await eventually(async () => (await page.getByRole("dialog").count()) === 0, { label: "the chooser closing" });
      await eventually(() => page.locator(`${root}span`, { hasText: /^1 theme$/ }).count(), { label: "the count beside the tool's name" });
      const sample = editor.locator(".theme-sample");
      const sampleVariable = (name) => sample.evaluate((node, key) => node.style.getPropertyValue(key), name);
      check((await sampleVariable("--color-stone-900")) === "", "an untouched copy was recoloured");

      const name = `Harbour ${tag}`;
      await editor.locator('[data-tour="themes-name"]').fill(name);
      const swatches = editor.locator('input[type="color"]');
      check((await swatches.nth(0).inputValue()) !== "#1c1a2e" || (await swatches.nth(1).inputValue()) !== "#d4ab3a", "the pickers did not start from the original's own colours");
      await swatches.nth(0).fill("#203a4c");
      await swatches.nth(1).fill("#4aa7c4");
      await eventually(() => sampleVariable("--color-stone-900"), { label: "the sample in the new colours" });

      const slot = (label) => editor.getByRole("group", { name: label, exact: true });
      const frame = slot("Frame");
      await frame.locator('input[type="file"]').setInputFiles(await draw(page, "checker"));
      await eventually(() => frame.getByRole("alert").count(), { label: "why a checkerboard cannot be used" });
      check(/background/i.test(await frame.getByRole("alert").innerText()), "the refusal does not name the background");
      await frame.locator('input[type="file"]').setInputFiles(await draw(page, "frame"));
      await eventually(async () => (await sampleVariable("--theme-art-frame")).match(UPLOADED), { timeoutMs: 30_000, label: "the uploaded frame on the sample" });
      check((await frame.getByRole("alert").count()) === 0, "the old refusal stayed after a good picture");
      check((await sampleVariable("--theme-art-corner")) === "none", "the original's corners stayed on another frame");
      check(await loads(page, await sampleVariable("--theme-art-frame")), "the uploaded frame does not load on the sample");
      const surface = slot("Surface");
      // With the keyboard alone: the file input is hidden, so its button has to open it.
      const picture = await draw(page, "surface");
      const asked = page.waitForEvent("filechooser", { timeout: 15_000 });
      await surface.getByRole("button", { name: /Upload a picture/ }).focus();
      await page.keyboard.press("Enter");
      await (await asked).setFiles(picture);
      await eventually(async () => (await sampleVariable("--theme-art-texture")).match(UPLOADED), { timeoutMs: 30_000, label: "the uploaded surface on the sample" });
      await t.tap(surface.getByRole("button", { name: /Back to the original/ }));
      await eventually(async () => (await sampleVariable("--theme-art-texture")).includes("/assets/themes/arcane/"), { label: "the original's surface back" });
      check((await sampleVariable("--theme-art-frame")).match(UPLOADED), "putting one part back undid another");

      await t.tap(editor.locator("summary"));
      const top = slot("Corner piece");
      const bottom = slot("Bottom corner piece");
      await top.locator('input[type="file"]').setInputFiles(await draw(page, "top"));
      await eventually(async () => UPLOADED.test(await sampleVariable("--theme-art-corner")), { label: "the top fitting" });
      check(await sampleVariable("--theme-corner-lower-flip") === "-1", "a lone fitting mirrors to the bottom");
      for (const brightness of ["dark", "light"]) {
        await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, brightness);
        await bottom.evaluate((node) => node.scrollIntoView({ block: "center" }));
        await sleep(350);
        await t.shot("corners-" + brightness);
      }
      await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
      const picking = page.waitForEvent("filechooser", { timeout: 15_000 });
      await bottom.getByRole("button", { name: /Upload a picture/ }).focus();
      await page.keyboard.press("Enter");
      await (await picking).setFiles(await draw(page, "bottom"));
      await eventually(async () => UPLOADED.test(await sampleVariable("--theme-art-corner-lower")), { label: "the bottom fitting" });
      const transforms = await sample.locator(".theme-ornaments > span").evaluateAll((nodes) =>
        nodes.slice(2).map((node) => {
          const style = getComputedStyle(node);
          const matrix = new DOMMatrix(style.transform);
          return [matrix.a, matrix.d, style.backgroundImage];
        }));
      check(transforms[0][0] === -1 && transforms[1][0] === 1 && transforms.every(([, y, image]) => y === 1 && UPLOADED.test(image)), "both bottom fittings stand upright and face each other");

      for (const [brightness, label] of [["dark", "Night"], ["light", "Day"]]) {
        await t.tap(editor.getByRole("radio", { name: label, exact: true }));
        await eventually(async () => (await sample.getAttribute("data-theme")) === brightness, { label: `the sample by ${label}` });
        await sample.scrollIntoViewIfNeeded();
        await sleep(400);
        await t.shot(`sample-${brightness}`);
      }
      await t.tap(editor.getByRole("radio", { name: "Phone", exact: true }));
      check((await sample.boundingBox()).width <= 260, "the phone sample is not a phone's width");
      await t.shot("sample-phone");
      // The page's own theme never sizes the sample's border: Manor's rail is wider.
      const railOn = (theme) => sample.evaluate((node, worn) => {
        const page = document.documentElement.dataset;
        const was = page.appearance;
        page.appearance = worn;
        const width = getComputedStyle(node.querySelector(".theme-ornaments"), "::before").borderImageWidth;
        page.appearance = was;
        return width;
      }, theme);
      check((await railOn("manor")) === (await railOn("arcane")), "the sample took its border's width from the page's theme");
      await editor.evaluate((node) => node.scrollIntoView({ block: "start" }));
      await t.shot("editor");

      for (const brightness of ["dark", "light"]) {
        await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, brightness);
        await sleep(300);
        const problems = await axeViolations(page, `${root}section[aria-label^="Edit "]`);
        check(problems.length === 0, `axe by ${brightness}: ${JSON.stringify(problems).slice(0, 900)}`);
      }
      await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
      if (t.touch) {
        const small = await editor.evaluate((node, min) => [...node.querySelectorAll("a, button, input:not([type=file]), summary")]
          .filter((control) => control.offsetHeight && control.offsetHeight < min)
          .map((control) => `${control.getAttribute("aria-label") ?? control.textContent?.trim().slice(0, 30)} ${control.offsetHeight}px`), MIN);
        check(small.length === 0, `controls under 40px: ${small.join("; ")}`);
      }
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "the editor is wider than the screen");

      // Nothing is saved yet, so leaving asks first, from here and from another tool.
      const question = page.getByRole("dialog", { name: "Leave without saving?" });
      const ways = [editor.getByRole("button", { name: "All themes" })];
      if (!t.touch) ways.push(button(/^Lore/));
      for (const way of ways) {
        await t.tap(way);
        await eventually(() => question.count(), { timeoutMs: 10_000, label: "the question before leaving unsaved changes" });
        await page.keyboard.press("Escape");
        await eventually(async () => (await question.count()) === 0, { label: "the question closing" });
        check((await editor.locator('[data-tour="themes-name"]').inputValue()) === name, "staying lost the changes");
      }

      await editor.locator('[data-tour="themes-save"]').focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await saved())[0]?.name === name, { label: "the theme, saved" });
      const [theme] = await saved();
      check(UPLOADED.test(theme.definition.art.corner) && UPLOADED.test(theme.definition.art.cornerLower) && !theme.definition.art.texture, "what was saved is not what was shown");

      // This screen.
      await t.tap(editor.getByRole("button", { name: "Theme panel" }));
      const panel = page.locator(".theme-panel").locator("visible=true");
      await eventually(() => panel.count(), { timeoutMs: 20_000, label: "the theme panel" });
      const card = panel.locator(".appearance-option", { hasText: name });
      await eventually(() => card.count(), { timeoutMs: 15_000, label: "the theme in the panel" });
      await t.tap(card);
      await eventually(async () => (await customOn(page)).startsWith(theme.id), { timeoutMs: 15_000, label: "the page wearing the theme" });
      await eventually(async () => (await variable(page, "--theme-art-frame")).match(UPLOADED), { label: "its frame on the page" });
      await sleep(1500);
      check((await drawn("--color-stone-900")) === (await variable(page, "--color-stone-900")).toLowerCase(), "the theme's colours stop short of the page itself");
      await t.shot("worn");
      await t.reload();
      await eventually(async () => (await customOn(page)).startsWith(theme.id), { timeoutMs: 20_000, label: "the theme after a reload" });
      // Edited on another device: the next page load wears it as it is now, and
      // so does the app when it is started again, where the theme is laid
      // before any server is entered.
      const stale = await customOn(page);
      const edited = { ...theme.definition, colors: { surface: "#3a2431", accent: "#d08a4a" } };
      check((await api.patch(`${base}/api/workshops/${workshopId}/themes/${theme.id}`, { data: { definition: edited } })).ok(), "the edit from another device");
      if (t.app) {
        await page.reload({ waitUntil: "networkidle" });
        const enter = page.getByRole("button", { name: /^enter(?: the world)?$/i }).locator("visible=true").first();
        await eventually(() => enter.count(), { timeoutMs: 30_000, label: "the app's home after a restart" });
        await t.tap(enter);
        await page.waitForSelector(".game-root", { timeout: 60_000 });
      } else {
        await t.reload();
      }
      await eventually(async () => { const now = await customOn(page); return now.startsWith(theme.id) && now !== stale; }, { timeoutMs: 30_000, label: "the theme as edited on another device" });
      await eventually(async () => loads(page, await variable(page, "--theme-art-frame")), { timeoutMs: 20_000, label: "the theme's frame after a fresh start" });

      // The whole table.
      await t.open(`/campaigns/${ids.lobbyId}`);
      await t.reload();
      const opener = page.locator(`${root}[data-theme-button]`).locator("visible=true").first();
      await eventually(() => opener.count(), { timeoutMs: 30_000, label: "the lobby's Theme button" });
      await t.tap(opener);
      await eventually(() => panel.count(), { timeoutMs: 20_000, label: "the theme panel in the lobby" });
      // Their own screen back to the table's theme, so it shows what is picked for everyone.
      await eventually(async () => (await customOn(page)).startsWith(theme.id), { label: "the personal theme in the lobby" });
      await t.tap(panel.getByRole("button", { name: "Same as the table" }));
      await eventually(async () => (await customOn(page)) === "", { timeoutMs: 15_000, label: "the personal theme taken off" });
      check((await variable(page, "--color-stone-900")) === "", "the personal theme's colours stayed on the page");
      await t.tap(panel.getByRole("button", { name: "Whole table" }));
      await eventually(() => card.count(), { timeoutMs: 15_000, label: "the theme for the whole table" });
      await t.tap(card);
      await eventually(async () => (await variable(page, "--theme-art-frame")).match(UPLOADED), { timeoutMs: 20_000, label: "the lobby wearing the table's theme" });
      await eventually(async () => (await card.getAttribute("aria-pressed")) === "true", { label: "the card saying it is the table's" });
      check(await loads(page, await variable(page, "--theme-art-frame")), "the table's frame does not load");
      check(await loads(page, await variable(page, "--theme-corner-lower-image")), "the bottom fitting does not load in the lobby");
      check(await variable(page, "--theme-corner-lower-flip") === "1", "the lobby inverted the bottom fitting");
      const worn = await customOn(page);
      check((await drawn("--color-amber-400")) === (await variable(page, "--color-amber-400")).toLowerCase(), "the table's colours stop short of the page itself");
      check(!worn.startsWith(theme.id), "the table wears the workshop's own row, not a copy");
      await page.keyboard.press("Escape");
      await sleep(1500);
      await t.shot("table");

      // The workshop lets it go; the table keeps it.
      check((await api.delete(`${base}/api/workshops/${workshopId}/themes/${theme.id}`)).ok(), "the theme could not be deleted");
      await t.reload();
      await eventually(async () => (await customOn(page)) === worn, { timeoutMs: 20_000, label: "the table's copy after the workshop's is gone" });
      check(await loads(page, await variable(page, "--theme-art-frame")), "deleting the workshop's theme took the table's picture");

      // A built-in theme clears every trace.
      check((await api.patch(`${base}/api/campaigns/${ids.lobbyId}/settings`, { data: { appearanceTheme: "woodland" } })).ok(), "the table could not go back to a built-in theme");
      await eventually(async () => (await customOn(page)) === "" && (await variable(page, "--color-stone-900")) === "", { timeoutMs: 20_000, label: "the custom colours gone from the page" });
      const foreign = await api.patch(`${base}/api/campaigns/${ids.lobbyId}/settings`, { data: { appearanceTheme: `custom:${theme.id}` } });
      check(foreign.status() === 400, `a theme that is not the table's was accepted (${foreign.status()})`);
    } finally {
      await forget();
      await api.patch(`${base}/api/campaigns/${ids.lobbyId}/settings`, { data: { appearanceTheme: before === "genre" || !String(before).startsWith("custom:") ? before : "genre" } });
      await api.delete(`${base}/api/workshops/${workshopId}`);
    }
  },
};

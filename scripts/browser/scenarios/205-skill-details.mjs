// A skill row on a character sheet says what the skill is for and how its
// number is made (PR #1826). The mouse-only title it had told a phone
// nothing. Hovering or tabbing to a row previews it; a click, Enter or a tap
// keeps it open. Held here: the working adds up to the row's number, the
// diamond is said in words, a finger scrolling the list opens nothing, the
// details stay whole while the dialog closes (they once emptied first, and
// the panel shrank as it left), and closing hands the row its focus back
// without the preview over it, with the sheet behind still open.
import { axeViolations, check, eventually, openPanelTab, sleep, untilStill } from "../lib.mjs";

const PREVIEW = "[data-radix-popper-content-wrapper]";

export default {
  name: "skill-details",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;

    const details = async (sheet, where) => {
      const rows = sheet.locator("button.sheet-skill");
      check((await rows.count()) === 18, `${where} lists the 18 skills (${await rows.count()})`);
      const row = rows.filter({ hasText: "Acrobatics" });
      await row.scrollIntoViewIfNeeded();
      await untilStill(page);
      const number = /[+-]\d+\s*$/.exec((await row.textContent()) ?? "")?.[0];
      check(/Acrobatics\W*(Not proficient|Proficient)\W+\d+$/.test((await row.getAttribute("aria-label")) ?? (await row.innerText()).replace(/\s+/g, " ")), `${where}: the row says its skill, its training and its number apart`);
      await t.shot(`${where}-rows`);
      if (t.touch) {
        const height = (await row.boundingBox()).height;
        check(height >= 40, `${where}: a row is a finger tall (${height})`);
        // A finger dragged over the rows scrolls them and opens nothing.
        const box = await row.boundingBox();
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.synthesizeScrollGesture", { x: box.x + 60, y: box.y + 20, yDistance: -160, gestureSourceType: "touch" });
        check((await page.locator(PREVIEW).count()) === 0 && (await page.getByRole("dialog", { name: "Acrobatics" }).count()) === 0, `${where}: a scrolling finger opens nothing`);
        await row.scrollIntoViewIfNeeded();
      } else {
        await row.hover();
        const preview = page.locator(PREVIEW).filter({ hasText: "narrow ledge" }).first();
        await eventually(() => preview.isVisible(), { label: `${where}: the preview under the mouse` });
        await untilStill(page);
        await t.shot(`${where}-preview`);
        const seen = await preview.boundingBox();
        const size = page.viewportSize();
        check(seen.x >= 0 && seen.y >= 0 && seen.x + seen.width <= size.width && seen.y + seen.height <= size.height, `${where}: the preview stays on the screen`);
      }
      if (t.touch) await row.tap();
      else await t.tap(row);
      const dialog = page.getByRole("dialog", { name: "Acrobatics" });
      await eventually(() => dialog.isVisible(), { label: `${where}: the details, kept open` });
      await untilStill(page);
      check((await page.locator(PREVIEW).count()) === 0, `${where}: no preview lies over the details`);
      const text = (await dialog.innerText()).replace(/\s+/g, " ");
      check(/narrow ledge/.test(text) && /Dexterity/.test(text), `${where}: what the skill is for, and its ability (${text})`);
      const working = text.slice(text.indexOf("Dexterity"));
      const numbers = (working.match(/[+-]\d+/g) ?? []).map(Number);
      check(numbers.length > 1 && numbers[0] === Number(number) && numbers.slice(1).reduce((a, b) => a + b, 0) === numbers[0], `${where}: the working adds up to the row's ${number} (${working})`);
      await t.shot(`${where}-details`);
      await dialog.evaluate((node) => node.setAttribute("data-skill-details", ""));
      const violations = await axeViolations(page, "[data-skill-details]");
      check(!violations.length, `${where}: the details pass axe (${JSON.stringify(violations).slice(0, 400)})`);
      // Watch the panel as it leaves.
      await dialog.evaluate((node) => {
        window.skillDetailsLeaving = [];
        const look = () => {
          if (!node.isConnected) return;
          window.skillDetailsLeaving.push({ whole: node.textContent.includes("narrow ledge"), moving: node.dataset.state === "closed" && node.getAnimations().length > 0 });
          requestAnimationFrame(look);
        };
        look();
      });
      await page.keyboard.press("Escape");
      await eventually(async () => (await page.locator("[data-skill-details]").count()) === 0, { label: `${where}: the details closed` });
      const leaving = await page.evaluate(() => window.skillDetailsLeaving);
      check(leaving.every((frame) => frame.whole), `${where}: the details stay whole as they leave (${leaving.filter((frame) => !frame.whole).length} of ${leaving.length} frames empty)`);
      check(leaving.some((frame) => frame.moving), `${where}: the details ease out (${leaving.length} frames)`);
      check(await row.evaluate((node) => node === document.activeElement), `${where}: the row has its focus back`);
      await sleep(500);
      if (!t.touch) check((await page.getByRole("tooltip").count()) === 0 || (await row.evaluate((node) => node.matches(":hover"))), `${where}: closing opens no preview`);
      check(await sheet.isVisible(), `${where}: the sheet behind is still open`);
    };

    await t.open(`/characters/${ids.library}`);
    const library = page.locator(`${root}section`).filter({ has: page.locator("button.sheet-skill") }).locator("visible=true").first();
    await eventually(() => library.count(), { timeoutMs: 30_000, label: "the library sheet's skills" });
    await details(library, "library");

    if (!t.touch) {
      // By keyboard alone: focus previews, Enter keeps.
      await page.mouse.move(4, 4);
      await page.keyboard.press("Tab");
      await eventually(() => page.getByRole("tooltip").filter({ hasText: "frightened animal" }).count(), { label: "the next row's preview by Tab" });
      await page.keyboard.press("Enter");
      const kept = page.getByRole("dialog", { name: "Animal Handling" });
      await eventually(() => kept.isVisible(), { label: "Enter keeps it open" });
      await page.keyboard.press("Escape");
      await eventually(async () => (await kept.count()) === 0, { label: "Escape closes it" });
    }

    const table = ids.dragonTables[viewport];
    await t.open(`/campaigns/${table.id}`);
    if (t.touch) await openPanelTab(t, "party").catch(() => {});
    const card = page.locator(`${root}button[title="View full character sheet"]`).filter({ hasText: "Ysolde Ember" }).locator("visible=true").first();
    await eventually(
      async () => {
        if (await card.count()) return true;
        const door = page.locator(`${root}.cine-party button`).locator("visible=true").first();
        if (await door.count()) await t.tap(door);
        return false;
      },
      { timeoutMs: 30_000, every: 800, label: "Ysolde's party card" },
    );
    await t.tap(card);
    const sheet = page.locator('[role="dialog"]').filter({ has: page.locator("button.sheet-skill") }).first();
    await eventually(() => sheet.isVisible(), { timeoutMs: 20_000, label: "Ysolde's sheet" });
    await details(sheet, "table");
  },
};

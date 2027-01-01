// A card of the Hand raised by the pointer or the keyboard is seen whole: a
// painted appearance held the Hand in a box that scrolled, and with a group of
// cards open (Spells) the raised card lost its top at every ordinary laptop
// and desktop size. On a desktop-wide window the cards stay the overlapping fan on
// the board however low it is (600px and up); a narrower low window has the rail.
import { check, eventually, settle, sleep } from "../lib.mjs";

const SIZES = [[1366, 768], [1920, 1080], [1280, 720], [1366, 680], [1280, 620], [900, 680]];

// How much of the raised card's top an ancestor that clips cuts off, and what
// lies over its top edge.
const raised = (cardSelector) => {
  const card = [...document.querySelectorAll(cardSelector)].find((entry) => entry.matches(":focus-visible, :hover"));
  if (!card) return null;
  const box = card.getBoundingClientRect();
  let top = 0;
  let bottom = innerHeight;
  let by = "window";
  for (let node = card.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.overflowY === "visible" || style.display === "contents") continue;
    const rect = node.getBoundingClientRect();
    if (rect.top > top) [top, by] = [rect.top, `${node.className || node.tagName}`.slice(0, 60)];
    bottom = Math.min(bottom, rect.bottom);
  }
  return { cut: Math.round(Math.max(0, top - box.top)), feet: Math.round(Math.max(0, box.bottom - bottom)), by, height: Math.round(box.height) };
};

export default {
  name: "raised-card-whole",
  viewports: ["desktop"],
  async run(t) {
    const { page, root, ids } = t;
    const faults = [];
    for (const theme of ["", "depths"]) {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await t.open(`/campaigns/${ids.spellbook.desktop.id}`);
      await page.evaluate((id) => (id ? localStorage.setItem("odm.appearance", id) : localStorage.removeItem("odm.appearance")), theme);
      // Opened again, not reloaded: the app comes back from a reload on its home.
      await t.open(`/campaigns/${ids.spellbook.desktop.id}`);
      if (theme) await eventually(() => page.evaluate((id) => document.documentElement.dataset.appearance === id, theme), { label: `the ${theme} appearance` });
      await settle(page);
      const selector = `${root}.hand-fan .hand-card`;
      const cards = page.locator(selector).locator("visible=true");
      for (const group of [false, true]) {
        await page.setViewportSize({ width: 1920, height: 1080 });
        await eventually(() => cards.count(), { timeoutMs: 30_000, label: "the Hand's cards" });
        if (group) {
          const spells = page.locator(`${root}button.hand-group-card[data-group-id="group:spells"]`).first();
          await spells.focus();
          await page.keyboard.press("Enter");
          await eventually(() => page.locator(`${root}.hand-group [role="tab"]`).count(), { label: "the open group" });
        }
        for (const [width, height] of SIZES) {
          await page.setViewportSize({ width, height });
          await sleep(400);
          const card = cards.nth(Math.floor((await cards.count()) / 2));
          if (width >= 1024) {
            const apart = await cards.evaluateAll((all) => !all[0]?.closest(".cine-fight-hand") || all.slice(1).some((entry, at) => entry.parentElement.offsetLeft >= all[at].parentElement.offsetLeft + all[at].offsetWidth));
            if (apart) faults.push(`${theme || "default"} ${group ? "open group" : "fan"} ${width}x${height}: the cards are set apart, not overlapped on the board`);
          }
          // At rest the cards of an open group lie low, the map over them.
          if (group && width >= 1024 && height >= 768) {
            const shown = await cards.first().evaluate((entry) => entry.closest(".hand").offsetHeight - parseFloat(getComputedStyle(entry).getPropertyValue("--hand-tuck") || "0"));
            if (shown > height * 0.28 + 2) faults.push(`${theme || "default"} ${width}x${height}: an open group at rest stands ${Math.round(shown)}px tall`);
          }
          for (const how of ["focus", "hover"]) {
            // By its head: a resting card's middle is under the frame's edge.
            await (how === "focus" ? card.focus() : card.hover({ force: true, position: { x: 30, y: 14 } }));
            await sleep(280);
            const got = await page.evaluate(raised, selector);
            const where = `${theme || "default"} ${group ? "open group" : "fan"} ${width}x${height} ${how}`;
            if (!got) faults.push(`${where}: no card was raised`);
            else if (got.cut > 1) faults.push(`${where}: ${got.cut} of ${got.height}px cut from its top by ${got.by}`);
            await t.shot(`${theme || "default"}-${group ? "group" : "fan"}-${width}x${height}-${how}`);
            await page.evaluate(() => document.activeElement?.blur());
            await page.mouse.move(2, 2);
            // The card slides back to where it rests before it is pointed at.
            await sleep(450);
          }
        }
      }
    }
    check(!faults.length, `a raised card is seen whole:\n${faults.join("\n")}`);
  },
};

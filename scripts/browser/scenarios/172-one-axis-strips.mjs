// A strip or a rail scrolls one way. On an iPad the table's tab rail (Lead,
// Party, Battle, Map, Story and the rest, down the side) scrolled up and down
// and also slid sideways: it said only overflow-y, so the other axis was auto
// too, and the one-pixel mark beside its chosen tab stuck out far enough to
// give it somewhere to go. A touch screen then drags and bounces it both
// ways at once. Every scroller that hides its scrollbar now names the other
// axis hidden (scripts/test-one-axis-strips.mjs holds the sources to it);
// here the rail, and the phone's tab bar, are pushed both ways in a real
// page.
import { check, eventually } from "../lib.mjs";

export default {
  name: "one-axis-strips",
  viewports: ["laptop", "phone"],
  async run(t) {
    const { page, root, ids, touch } = t;
    // A tablet on its side, short enough that the rail has more tabs than room.
    if (!touch) await page.setViewportSize({ width: 1180, height: 700 });
    await t.open(`/campaigns/${ids.campaignId}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    const strip = `${root}${touch ? "nav.cine-bottombar" : ".cine-rail"}`;
    await eventually(() => page.locator(strip).first().isVisible(), { timeoutMs: 30_000, label: "the table's tabs" });

    // Pushed the way a hand pushes it: a wheel turned both ways at once over
    // the strip (a script can still set the scroll of a hidden axis, a
    // reader cannot).
    const box = await page.locator(strip).first().boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(60, 60);
    await page.waitForTimeout(400);
    const pushed = await page.evaluate((selector) => {
      const el = document.querySelector(selector);
      const style = getComputedStyle(el);
      return { x: style.overflowX, y: style.overflowY, moved: { x: el.scrollLeft, y: el.scrollTop }, roomY: el.scrollHeight - el.clientHeight };
    }, strip);

    if (touch) {
      check(pushed.y === "hidden", `the phone's tab bar scrolls sideways only (overflow-y ${pushed.y})`);
      check(pushed.moved.y === 0, `pushed both ways, the tab bar moved ${pushed.moved.y}px up and down`);
    } else {
      check(pushed.roomY > 0, "at this height the rail has more tabs than room, so it scrolls");
      check(pushed.moved.y > 0, "the rail scrolls up and down");
      check(pushed.x === "hidden", `and only up and down (overflow-x ${pushed.x})`);
      check(pushed.moved.x === 0, `pushed both ways, the rail moved ${pushed.moved.x}px sideways`);
    }
  },
};

// A fight opened for a long shot is drawn on a board of its own length: 120
// feet on some thirty squares, 200 on nearly fifty. The view rests with both
// sides on screen, and a square can still be brought up to a size a finger
// can hit, which a fixed zoom ceiling did not allow on a phone.
import { check, eventually, untilStill } from "../lib.mjs";

const FINGER = 40;

export default {
  name: "wide-board",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    for (const reach of ["near", "far"]) {
      await t.open(`/campaigns/${ids.wideFight[reach][viewport]}`);
      const board = page.locator(`${root}[aria-label^="Board view"]`).locator("visible=true").first();
      if (!(await board.count())) {
        // On a phone the board sits under the Battle tab of the bottom bar.
        await t.tap(page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /battle/i }).first());
      }
      await eventually(() => board.count(), { timeoutMs: 30_000, label: "the board" });
      const tokens = board.locator("[data-token-id]");
      await eventually(async () => (await tokens.count()) === 3, { timeoutMs: 30_000, label: "three tokens on the board" });
      await eventually(() => page.locator(".announce").count().then((n) => n === 0), { timeoutMs: 30_000, label: "the title card leaving" });
      await untilStill(page);
      await t.shot(`${reach}-rest`);

      const seen = () =>
        board.evaluate((frame) => {
          const drawing = frame.querySelector('svg[aria-label="Battle map"]');
          const across = drawing.viewBox.baseVal.width / 32;
          const around = frame.getBoundingClientRect();
          const inside = [...frame.querySelectorAll("[data-token-id]")].filter((token) => {
            const box = token.getBoundingClientRect();
            const x = box.left + box.width / 2;
            const y = box.top + box.height / 2;
            return x > around.left && x < around.right && y > around.top && y < around.bottom;
          }).length;
          return { across, square: drawing.getBoundingClientRect().width / across, inside };
        });
      const rest = await seen();
      check(rest.across >= (reach === "near" ? 28 : 44), `the board is as long as the shot (${rest.across} squares)`);
      check(rest.inside === 3, `both sides are on screen as the fight opens (${rest.inside} of 3)`);

      const zoomIn = page.locator(`${root}[aria-label="Zoom in"]`).locator("visible=true").first();
      for (let press = 0; press < 14; press += 1) {
        await t.tap(zoomIn);
      }
      await untilStill(page);
      const close = await seen();
      check(close.square >= FINGER, `a square can be brought up to a finger's size (${rest.square.toFixed(1)}px at rest, ${close.square.toFixed(1)}px)`);
      check(close.inside >= 1, "and zooming in goes to a figure, not to the empty ground between the sides");
      await t.shot(`${reach}-close`);
    }
  },
};

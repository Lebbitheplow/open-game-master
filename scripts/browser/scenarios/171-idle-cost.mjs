// What a page costs while nobody touches it. The app was laggy in Safari,
// and the cause was not any one screen: every page drew a dust layer that
// the stylesheet filtered and blended on every frame, and the drifting
// contours behind it asked the browser for sixty frames a second to draw
// twenty; behind a table, where neither can be seen, both went on. Held here
// in a real page, since none of it shows in a unit suite:
//
// - a page at rest asks for a frame only when the contours are redrawn;
// - the dust layer is a plain tile moved by transform: no filter, no blend;
// - a table covers the backdrop, says so on <html>, and the dust rests;
//   leaving the table brings it back.
import { check, eventually, untilStill } from "../lib.mjs";

// Frames asked for over two seconds with the pointer still. The contours ask
// for ten a second; the loop this replaces asked for every display frame.
const FRAMES_IN_TWO_SECONDS = 40;

export default {
  name: "idle-cost",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids } = t;
    await t.open("/characters");
    await eventually(() => page.locator(".ambient-dust").count(), { label: "the dust layer" });
    await page.waitForTimeout(700);
    await untilStill(page);

    const asked = await page.evaluate(async () => {
      const real = window.requestAnimationFrame;
      let count = 0;
      window.requestAnimationFrame = (callback) => {
        count += 1;
        return real.call(window, callback);
      };
      await new Promise((resolve) => setTimeout(resolve, 2000));
      window.requestAnimationFrame = real;
      return count;
    });
    check(asked <= FRAMES_IN_TWO_SECONDS, `a page at rest asked for ${asked} frames in two seconds; the drifting contours need 20`);
    // The apps' own shell rests its contours under a host's pages (client
    // src/renderer/chrome.ts), so only the website has them drifting here.
    if (!t.app) check(asked >= 5, `the contours still drift (${asked} frames asked for in two seconds)`);

    const dust = await page.evaluate(() => {
      const layer = document.querySelector(".ambient-dust");
      const sheet = getComputedStyle(layer);
      const motes = getComputedStyle(layer, "::before");
      return {
        display: sheet.display,
        blend: sheet.mixBlendMode,
        layerFilter: sheet.filter,
        filter: motes.filter,
        drift: motes.animationName,
        moves: layer.getAnimations({ subtree: true }).some((animation) => animation.playState === "running"),
      };
    });
    check(dust.display !== "none", "the dust shows on a page that lets the backdrop through");
    check(dust.blend === "normal", `the dust layer is not blended with the page (mix-blend-mode ${dust.blend})`);
    check(dust.filter === "none" && dust.layerFilter === "none", `the dust is not filtered on the page (${dust.filter})`);
    check(dust.drift === "dust-drift" && dust.moves, "and it still drifts");

    // A table covers the whole window: the backdrop rests behind it.
    await t.open(`/campaigns/${ids.quietId}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    await eventually(() => page.evaluate(() => document.documentElement.dataset.backdrop === "covered"), { label: "the table saying it covers the backdrop" });
    check(
      await page.evaluate(() => getComputedStyle(document.querySelector(".ambient-dust")).display === "none"),
      "behind a table the dust is not drawn",
    );

    // A resize of the height alone (a phone's address bar, its keyboard)
    // moves no row's buttons: the sliding highlights are not measured again.
    // A change of width still is.
    await eventually(() => page.locator(`${root}[data-pill-ready]`).count(), { label: "a row with its sliding highlight placed" });
    await untilStill(page);
    // Every placement takes the row's data-pill-ready off and puts it back
    // (src/lib/motion/pill.ts), so a count of those changes is a count of
    // rows measured.
    const watch = () =>
      page.evaluate(() => {
        window.__pillMoves = 0;
        window.__pillWatch = new MutationObserver((records) => {
          window.__pillMoves += records.length;
        });
        window.__pillWatch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-pill-ready"] });
      });
    const placements = () =>
      page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        window.__pillWatch.disconnect();
        return window.__pillMoves;
      });
    await watch();
    await page.evaluate(() => {
      for (let i = 0; i < 5; i += 1) window.dispatchEvent(new Event("resize"));
    });
    const still = await placements();
    check(still === 0, `a resize that keeps the width measured the highlight rows again (${still} changes)`);
    const size = page.viewportSize();
    await watch();
    await page.setViewportSize({ width: size.width - 24, height: size.height });
    await page.waitForTimeout(200);
    const moved = await placements();
    check(moved > 0, "a change of width places the highlights again");
    await page.setViewportSize(size);

    // And comes back with the page that shows it.
    await t.open("/characters");
    await eventually(() => page.evaluate(() => document.documentElement.dataset.backdrop === undefined), { label: "the backdrop uncovered after the table" });
    check(
      await page.evaluate(() => getComputedStyle(document.querySelector(".ambient-dust")).display !== "none"),
      "back on a page that shows the backdrop, the dust is drawn again",
    );
  },
};

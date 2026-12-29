// PR 1643 (arc run 2026-12-26, item 44): a fight's board holds what its
// place's layout names. Five boards of that run were drawn from a seed and
// the word "dungeon": a scriptorium of reading desks had no desk, a gallery
// "at chest depth" was dry stone.
//
// The table's place reads "A heavy desk stands in the middle of the floor,
// and the door they came through is at the near end. A pool of still water
// has gathered in the east corner, and shelves line the far wall." Its
// fight's board carries a label for each (Desk, Door, Pool, Shelves), which a
// player reads too: on the board, clear of each other, large enough to read
// on a desk and on a phone, by night and by day. The reader and the board's
// terrain are held by scripts/test-place-features.mjs and
// scripts/test-enforce-place-board.mjs.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const LABELS = ["Desk", "Door", "Pool", "Shelves"];

export default {
  name: "place-board",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport } = t;
    const phone = viewport === "phone";
    const table = ids.flowTables[viewport].board;
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    await t.open(`/campaigns/${table.id}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table" });
    if (phone) await openPanelTab(t, "battle");
    const board = page.locator(`${root}svg[aria-label="Battle map"]`).locator("visible=true").first();
    await eventually(() => board.count(), { timeoutMs: 30_000, label: "the fight's board" });
    await page.getByText(/roll initiative/i).locator("visible=true").first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {});
    await untilStill(page);

    // The player's own view of the board holds the labels, none kept for the GM.
    const view = (await (await api.get(`${base}/api/campaigns/${table.id}/battle-map`)).json()).view;
    const sent = (view?.labels ?? []).map((label) => label.text);
    check(LABELS.every((label) => sent.includes(label)), `the player is sent each label (${sent.join(", ")})`);
    check((view?.labels ?? []).every((label) => !label.dmOnly), "none of them kept for the GM alone");
    // What the board runs under them is not open floor, and the pool is not
    // the desk (the suites named above hold which terrain each is).
    const tile = (label) => {
      const at = view.labels.find((entry) => entry.text === label);
      return view.terrain[at.y * view.width + at.x];
    };
    check(tile("Pool") !== "." && tile("Desk") !== "." && tile("Pool") !== tile("Desk"), `the pool and the desk are terrain of their own (${tile("Pool")}, ${tile("Desk")})`);

    const drawn = async () =>
      board.evaluate((svg, labels) => {
        const frame = svg.getBoundingClientRect();
        const texts = [...svg.querySelectorAll("text")];
        return labels.map((label) => {
          const node = texts.find((entry) => entry.textContent === label);
          if (!node) return { label, missing: true };
          const rect = node.getBoundingClientRect();
          return { label, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height, inside: rect.left >= frame.left - 1 && rect.right <= frame.right + 1 && rect.top >= frame.top - 1 && rect.bottom <= frame.bottom + 1 };
        });
      }, LABELS);
    const boxes = await drawn();
    check(boxes.every((box) => !box.missing), `each label is drawn on the board (${JSON.stringify(boxes.filter((box) => box.missing))})`);
    check(boxes.every((box) => box.inside), `each label lies whole inside the board (${JSON.stringify(boxes.filter((box) => !box.inside))})`);
    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        check(apart, `${a.label} and ${b.label} do not lie over each other (${JSON.stringify([a, b])})`);
      }
    }
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the board does not push the page sideways");
    await t.shot("labels-night");
    await setTheme("light");
    await untilStill(page);
    const byDay = await drawn();
    check(byDay.every((box) => !box.missing && box.inside), "the labels stand by day as by night");
    await t.shot("labels-day");
    await setTheme("dark");
    // Large enough to read. The whole board fitted to a phone draws all of
    // its writing small, and the board's own zoom is how it is read there.
    const tall = async () => Math.max(...(await drawn()).filter((box) => !box.missing).map((box) => box.height));
    const zoomIn = page.locator(`${root}.board-view button[aria-label="Zoom in"]`).locator("visible=true").first();
    for (let press = 0; phone && press < 4 && (await tall()) < 11; press += 1) {
      await t.tap(zoomIn);
      await untilStill(page);
    }
    check((await tall()) >= 11, `the labels are large enough to read${phone ? " once the board is zoomed in" : ""} (${(await tall()).toFixed(1)}px tall)`);
    if (phone) await t.shot("labels-zoomed");
  },
};

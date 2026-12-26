// Moving parts of a map (src/lib/battlemap/moving-parts.ts) as the table sees
// them. A player: the drawbridge comes down by the button for the lever beside
// them, the floor flips over a pit under a walk nobody warned them of, and the
// map key says what a pit is; rotten boards crack under them; nothing on their board gave the flipping floor
// away before. A GM: every part under the board with a Do it now, and in the
// editor a kind picked by name, dragged onto the map and set off from there.
import { axeViolations, check, eventually, openPanelTab, sleep, untilStill } from "../lib.mjs";

const BOARD = '[aria-label^="Board view"]';

async function toBoard(t) {
  const { page, root } = t;
  const tab = page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /battle|map/i }).first();
  if ((await tab.count()) && (await tab.isVisible())) {
    await t.tap(tab);
  }
  await eventually(() => page.locator(`${root}${BOARD}`).locator("visible=true").count(), { timeoutMs: 30_000, label: "the board" });
}

// Holds the board's change halfway, so the picture shows it and not the still
// before or after.
async function midway(t, name, at = 420) {
  const { page, root } = t;
  await eventually(() => page.locator(`${root}[data-board-shift]`).count(), { every: 40, timeoutMs: 8_000, label: `${name}: the change playing on the board` });
  const style = await page.locator(`${root}[data-board-shift]`).first().getAttribute("data-board-shift");
  const moving = await page.evaluate((time) => {
    const mine = document.getAnimations().filter((animation) => animation.effect?.target?.closest?.("[data-board-shift]"));
    for (const animation of mine) {
      animation.pause();
      animation.currentTime = time;
    }
    return mine.length;
  }, at);
  check(moving > 0, `${name}: something moves (${moving} animations)`);
  await t.shot(name);
  await page.evaluate(() => document.getAnimations().filter((animation) => animation.effect?.target?.closest?.("[data-board-shift]")).forEach((animation) => animation.finish()));
  await eventually(async () => (await page.locator(`${root}[data-board-shift]`).count()) === 0, { every: 60, label: `${name}: the board at rest` });
  return style;
}

const viewOf = async (t, id) => (await (await t.api.get(`${t.base}/api/campaigns/${id}/battle-map`)).json()).view;
const charAt = (view, x, y) => view.terrain[y * view.width + x];

export default {
  name: "moving-parts",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids } = t;
    const { player, gm } = ids.partsTables[t.viewport];

    // ---- the player's hall ----
    await t.open(`/campaigns/${player.id}`);
    await toBoard(t);
    const first = await viewOf(t, player.id);
    check(first.movingParts === undefined && !JSON.stringify(first).includes("False floor"), "the player's board does not hold the hidden floor");
    const lever = page.locator(`${root}.board-parts button`).filter({ hasText: "Drawbridge" }).locator("visible=true").first();
    await eventually(() => lever.count(), { label: "the lever's button" });
    const size = await lever.boundingBox();
    check(t.viewport !== "phone" || !t.app || size.height >= 40, `the lever's button is finger-sized (${size.height}px)`);
    await untilStill(page);
    await t.shot("player-hall");
    for (const theme of ["dark", "light"]) {
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
      await untilStill(page);
      const found = await axeViolations(page, ".board-parts");
      check(!found.length, `the buttons under the board pass axe (${theme}): ${found.map((violation) => violation.id).join(", ")}`);
    }
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));

    await t.tap(lever);
    check((await midway(t, "drawbridge", 260)) === "slide", "the drawbridge slides out");
    check(charAt(await viewOf(t, player.id), 11, 5) === ".", "the drawbridge can be walked");

    const walked = await api.post(`${base}/api/campaigns/${player.id}/battle-map/move`, { data: { x: 9, y: 5 } });
    check(walked.ok(), `the walk was allowed (${walked.status()})`);
    check((await midway(t, "floor-flips")) === "flip", "the floor flips");
    const fallen = await viewOf(t, player.id);
    check(charAt(fallen, 6, 5) === "&", "a pit is where the floor was");
    await sleep(1200);
    await t.shot("in-the-pit");
    const key = page.locator(`${root}.board-map-key`).locator("visible=true").first();
    if ((await key.count()) && (await key.getAttribute("data-open")) === null) {
      await t.tap(page.locator(`${root}.board-map-key-button`).locator("visible=true").first());
      await sleep(500);
    }
    check(/Pit/.test(await key.innerText()), "the map key names the pit");
    await t.shot("key");

    // Out of the pit, over the bridge and along the rotten boards: each cracks
    // underfoot, and the cracks are the painted mark, not a missing picture.
    const over = await api.post(`${base}/api/campaigns/${player.id}/battle-map/move`, { data: { x: 18, y: 3 } });
    check(over.ok(), `the walk over the bridge was allowed (${over.status()})`);
    const cracks = page.locator(`${root}.board-part-crack image`);
    await eventually(async () => (await cracks.count()) >= 3, { label: "the cracks behind the walker" });
    const drawn = await cracks.first().evaluate(async (image) => {
      const picture = new Image();
      picture.src = image.href.baseVal;
      await picture.decode();
      return picture.naturalWidth;
    });
    check(drawn > 0, "the painted crack loads");
    await sleep(1200);
    await t.shot("cracks");

    // ---- the GM's hall ----
    await t.open(`/campaigns/${gm.id}`);
    await toBoard(t);
    const flip = page.locator(`${root}.board-parts button`).filter({ hasText: "False floor" }).locator("visible=true").first();
    await eventually(() => flip.count(), { label: "the GM's button for the hidden floor" });
    await untilStill(page);
    await t.shot("gm-hall");
    await t.tap(flip);
    check((await midway(t, "gm-flips")) === "flip", "the floor flips when the GM says so");
    await eventually(async () => /Put it back/.test(await flip.innerText()), { label: "the way back" });

    await openPanelTab(t, "dm");
    await t.tap(page.locator(`${root}button.dm-tab`).filter({ hasText: /^Maps$/ }).locator("visible=true").first());
    const tool = page.locator(`${root}button[aria-label^="Moving part ("]`).locator("visible=true").first();
    await eventually(() => tool.count(), { timeoutMs: 30_000, label: "the Moving part tool" });
    await tool.scrollIntoViewIfNeeded();
    await t.tap(tool);
    // On a phone the tool's choices are a sheet over the map.
    const sheet = page.locator(`${root}button[aria-expanded]`).filter({ hasText: /^Moving part$/ }).locator("visible=true").first();
    const inSheet = async (open) => {
      if ((await sheet.count()) && ((await sheet.getAttribute("aria-expanded")) === "true") !== open) {
        await t.tap(open ? sheet : page.locator(`${root}[role="dialog"][aria-label="Tool options"] button`).first());
        await untilStill(page);
      }
    };
    await inSheet(true);
    const preset = page.locator(`${root}[data-part-preset="trapdoor"]`).locator("visible=true").first();
    await eventually(() => preset.count(), { label: "the kinds of part" });
    await untilStill(page);
    await t.shot("gm-kinds");
    await t.tap(preset);
    await inSheet(false);

    // Dragged over the ground beside the ice, then set off from its card.
    const canvas = page.locator(`${root}.cursor-crosshair canvas`).locator("visible=true").first();
    await eventually(() => canvas.count(), { label: "the map under the tool" });
    await canvas.scrollIntoViewIfNeeded();
    await untilStill(page);
    const box = await canvas.boundingBox();
    const at = (x, y) => [box.x + ((x + 0.5) * box.width) / gm.width, box.y + ((y + 0.5) * box.height) / gm.height];
    await page.mouse.move(...at(7, 9));
    await page.mouse.down();
    await page.mouse.move(...at(8, 10), { steps: 4 });
    await page.mouse.up();
    const own = async () => (await viewOf(t, gm.id)).movingParts.filter((part) => part.name === "Trapdoor");
    await eventually(async () => (await own()).length === 1, { label: "the new trapdoor kept with the board" });
    check((await own())[0].tiles.length === 4, `the drag covers its four squares (${(await own())[0].tiles.length})`);
    await inSheet(true);
    const now = page.locator(`${root}button`).filter({ hasText: /^Do it now$/ }).locator("visible=true").first();
    await eventually(() => now.count(), { label: "the new part's own card" });
    await untilStill(page);
    await t.shot("gm-card");
    for (const theme of ["dark", "light"]) {
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
      await untilStill(page);
      const found = await axeViolations(page, ".map-panel-in");
      check(!found.length, `the part's card passes axe (${theme}): ${found.map((violation) => violation.id).join(", ")}`);
      if (theme === "light") await t.shot("gm-card-day");
    }
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await t.tap(now);
    await eventually(async () => charAt(await viewOf(t, gm.id), 7, 9) === "&", { label: "the trapdoor open" });
  },
};

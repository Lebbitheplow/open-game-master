// The mirror canyon (docs/mirror-canyon-audit-2026-12-13.md) as the table
// sees it: the player's board on the Blind Canyon (nothing found but the
// square a goblin stands on), on the Mirror Canyon (every platform the
// mirrors show), and the GM's board, which shows everything. The board must
// draw the drop, the found platforms and the mirrors with no page error, and
// must never draw an unseen square the party has not found. It explains
// itself: a map key names each kind on the board and folds away, and a step
// off the edge is marked only under the pointer, never along the whole rim.
import { check, eventually, hydrated, newContext, seeAllTours, settle, signIn, sleep } from "../lib.mjs";

const BOARD = '[aria-label^="Board view"]';
const KEY_BUTTON = ".board-map-key-button";

async function enlarged(t, page) {
  const root = t.root;
  // On a phone the board sits under the Battle tab of the bottom bar.
  const tab = page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /battle/i }).first();
  if ((await tab.count()) && (await tab.isVisible())) {
    await (t.page === page ? t.tap(tab) : tab.click());
  }
  await eventually(() => page.locator(`${root}${BOARD}`).locator("visible=true").count(), { timeoutMs: 30_000, label: "the board" });
  const enlarge = page.locator(`${root}[aria-label="Enlarge battle map"]`).locator("visible=true").first();
  if (await enlarge.count()) {
    await (t.page === page ? t.tap(enlarge) : enlarge.click());
    await eventually(() => page.locator(`[role="dialog"] ${BOARD}`).count(), { label: "the enlarged board" });
    // The dialog fades in; the board's reveal settles after it.
    await sleep(1500);
  }
}

// The terrain the server hands this viewer's board (its own projection).
async function viewTerrain(t, campaignId) {
  const response = await t.api.get(`${t.base}/api/campaigns/${campaignId}/battle-map`);
  check(response.ok(), `the board answered ${response.status()}`);
  const body = await response.json();
  return String(body.view?.terrain ?? body.terrain ?? "");
}

// The board on screen: the enlarged one when it is open.
const boardSvg = (page) => page.locator(`[role="dialog"] svg[aria-label="Battle map"]`).first();
const markers = (page) => page.locator(`[role="dialog"] [data-brink-marker]`).count();

export default {
  name: "mirror-canyon-look",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, ids, base } = t;
    const tables = ids.canyonTables[t.viewport];
    const phone = t.viewport === "phone";

    await t.open(`/campaigns/${tables.blind.id}`);
    await enlarged(t, page);
    const blind = await viewTerrain(t, tables.blind.id);
    check(blind.includes("_"), "the player's board has no drop");
    check(!blind.includes("*"), "the player's board carries an unseen wall the party has not found");
    check((blind.match(/=/g) ?? []).length === 1, `only the platform under the goblin is found on the Blind Canyon (${(blind.match(/=/g) ?? []).length})`);
    // The map key opens by itself on a first look where the board has room
    // round it, and starts folded on a phone, where it would cover the map.
    // It names only what this player's board holds: the drop and the one
    // platform found.
    const key = page.locator(`[role="dialog"] .board-map-key`).first();
    await eventually(() => key.count(), { label: "the map key" });
    check(((await key.getAttribute("data-open")) !== null) === !phone, phone ? "the map key starts folded on a phone" : "the map key is open on a first look");
    if (phone) {
      await t.tap(page.locator(`[role="dialog"] ${KEY_BUTTON}`).first());
      await eventually(async () => (await key.getAttribute("data-open")) !== null, { label: "the key opening on a phone" });
      await sleep(500);
    }
    const keyText = await key.innerText();
    check(/Chasm/.test(keyText) && /Platform/.test(keyText), `the key names the drop and the platform (${keyText.replace(/\s+/g, " ")})`);
    check(!/Unseen wall/.test(keyText) && !/Mirror/.test(keyText), "the key names nothing the Blind Canyon's player has not found");
    // Quiet rim: no square is marked as a step off until one is pointed at.
    check((await markers(page)) === 0, "no step off the edge is marked before one is pointed at");
    await t.shot("player-blind", { animations: "disabled" });

    if (!phone) {
      // The hero stands at (3, 7); the drop's west rim runs down x = 5. The
      // square at (5, 6) is a step off the edge within the hero's walk.
      const box = await boardSvg(page).boundingBox();
      check(box, "the enlarged board has a box");
      const cell = box.width / tables.blind.width;
      await page.mouse.move(box.x + 5.5 * cell, box.y + 6.5 * cell);
      await eventually(() => markers(page), { label: "the step off the edge under the pointer" });
      check((await markers(page)) === 1, "exactly one step off the edge is marked: the one under the pointer");
      await sleep(400);
      await t.shot("player-blind-step-off", { animations: "disabled" });
      await page.mouse.move(box.x + 2.5 * cell, box.y + 2.5 * cell);
      await eventually(async () => (await markers(page)) === 0, { label: "the mark leaving with the pointer" });
    }

    await page.keyboard.press("Escape");
    await t.open(`/campaigns/${tables.mirror.id}`);
    await enlarged(t, page);
    await t.shot("player-mirror", { animations: "disabled" });
    const mirror = await viewTerrain(t, tables.mirror.id);
    check((mirror.match(/=/g) ?? []).length >= 8, `the mirrors show the way across (${(mirror.match(/=/g) ?? []).length} platforms)`);
    const mirrorKey = page.locator(`[role="dialog"] .board-map-key`).first();
    check(/Mirror pool/.test(await mirrorKey.innerText()), "the Mirror Canyon's key names its mirror pool");

    // The key folds to its button and stays folded on this device.
    await t.tap(page.locator(`[role="dialog"] ${KEY_BUTTON}`).first());
    await eventually(async () => (await mirrorKey.getAttribute("data-open")) === null, { label: "the key folding" });
    check(await page.evaluate(() => window.localStorage.getItem("odm.board.mapKey.closed") === "1"), "the folded key is remembered");
    await sleep(500);
    await t.shot("player-mirror-key-folded", { animations: "disabled" });
    await t.tap(page.locator(`[role="dialog"] ${KEY_BUTTON}`).first());
    await eventually(async () => (await mirrorKey.getAttribute("data-open")) !== null, { label: "the key opening again" });

    if (t.app) return;
    const other = await newContext(page.context().browser(), t.viewport, { app: false });
    try {
      await signIn(other, base, ids.player, ids.password);
      await seeAllTours(other.request, base);
      const gm = await other.newPage();
      await gm.goto(`${base}/campaigns/${tables.mirror.id}`, { waitUntil: "networkidle", timeout: 120_000 });
      await hydrated(gm);
      await settle(gm);
      await enlarged(t, gm);
      // The GM's key says what the faded, dashed squares are.
      const gmKey = gm.locator(`[role="dialog"] .board-map-key`).first();
      await eventually(() => gmKey.count(), { label: "the GM's map key" });
      if ((await gmKey.getAttribute("data-open")) === null) {
        await gm.locator(`[role="dialog"] ${KEY_BUTTON}`).first().click();
        await eventually(async () => (await gmKey.getAttribute("data-open")) !== null, { label: "the GM's key opening" });
        await sleep(500);
      }
      const gmText = await gmKey.innerText();
      check(/Unseen wall/.test(gmText) && /Hidden from players/.test(gmText), `the GM's key explains the hidden squares (${gmText.replace(/\s+/g, " ")})`);
      await gm.screenshot({ path: t.shotPath("gm-mirror"), animations: "disabled" });
      // The drawn board, with painted maps off on this device (or a host
      // without the painted sets): the same canyon in the board's own cells.
      await gm.evaluate(() => {
        window.localStorage.setItem("odm:painted-maps", "off");
        window.dispatchEvent(new Event("odm:painted-maps"));
      });
      await eventually(async () => (await gm.locator(`[role="dialog"] canvas[data-painted-map]`).count()) === 0, { label: "the drawn board" });
      await sleep(800);
      await gm.screenshot({ path: t.shotPath("gm-mirror-drawn"), animations: "disabled" });
    } finally {
      await other.close();
    }
  },
};

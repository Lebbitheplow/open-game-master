// One tool per intent (issue #471): at a table a person runs, the DM's
// token menu deals an enemy's damage, sets its condition and teleports it
// through apply_damage, set_condition and move_token, the tools that took in
// damage_enemy, set_enemy_condition and teleport_token. On desktop and
// phone, on the website and in the app's own screens, which an older host
// would refuse.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "directed-token-menu",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport } = t;
    const { id: campaignId, goblin } = ids.directed[viewport];
    const enemy = async () => {
      const response = await api.get(`${base}/api/campaigns/${campaignId}/encounter`);
      const body = response.ok() ? await response.json() : {};
      return (body.encounter?.enemies ?? []).find((entry) => entry.id === goblin) ?? null;
    };
    const token = async () => {
      const response = await api.get(`${base}/api/campaigns/${campaignId}/battle-map`);
      const body = response.ok() ? await response.json() : {};
      return (body.view?.tokens ?? []).find((entry) => entry.refId === goblin) ?? null;
    };

    await t.open(`/campaigns/${campaignId}`);
    await openPanelTab(t, "battle");
    const board = page.locator(`${root}.board-panel`).locator("visible=true").first();
    const frame = board.locator(".board-view").first();
    await eventually(() => frame.isVisible(), { timeoutMs: 30_000, label: "the DM's board" });
    const figure = frame.getByRole("img", { name: /^Goblin/ }).first();
    const menu = board.getByRole("menu", { name: /^Actions for Goblin/ });
    const pick = async (action) => {
      await eventually(() => figure.isVisible(), { label: "the goblin on the board" });
      if (!(await menu.count())) {
        await t.tap(figure);
      }
      await eventually(() => menu.count(), { label: "the goblin's menu" });
      await t.tap(menu.getByLabel(action, { exact: true }));
    };
    // The dial comes back behind the prompt until what was asked is done, and
    // closes then: a pick before that would press a dial on its way out.
    const dialClosed = () => eventually(async () => (await menu.count()) === 0, { label: "the dial closed behind the prompt" });

    // Damage: apply_damage with the enemy's id.
    const before = await enemy();
    check(before, "the goblin in the fight");
    const hpBefore = Number(before.currentHp ?? before.hp);
    await pick("Damage");
    const amount = page.getByRole("dialog", { name: /^Damage Goblin/ }).getByRole("textbox").first();
    await eventually(() => amount.isVisible(), { label: "the damage prompt" });
    await amount.fill("3");
    await untilStill(page);
    await t.shot("damage-prompt");
    await amount.press("Enter");
    await eventually(async () => Number((await enemy())?.currentHp ?? (await enemy())?.hp) === hpBefore - 3, {
      timeoutMs: 15_000,
      label: `the goblin down 3 from ${hpBefore}`,
    });
    await dialClosed();

    // A condition: set_condition with the enemy's id. The app's run meets
    // the same table after the website's, so it lays another.
    const wanted = t.app ? "blinded" : "prone";
    await pick("Condition");
    const condition = page.getByRole("dialog", { name: /^Condition on Goblin/ }).getByRole("textbox").first();
    await eventually(() => condition.isVisible(), { label: "the condition prompt" });
    await condition.fill(wanted);
    await condition.press("Enter");
    await eventually(async () => ((await enemy())?.conditions ?? []).some((entry) => String(entry).startsWith(wanted)), {
      timeoutMs: 15_000,
      label: `the goblin ${wanted}`,
    });
    await dialClosed();

    // A teleport: move_token with teleport, to the tile two to the left.
    const from = await token();
    check(from, "the goblin's token on the board");
    await pick("Teleport");
    await eventually(() => board.getByText("Tap the tile it appears on").count(), { label: "the teleport hint" });
    // While it waits for the tile the dial keeps only its hint and Close, as
    // it does while a target is chosen. Its sigils keep their size at any
    // zoom, so on a zoomed-out board they lay over the very squares around
    // the goblin a DM would pick, and a tap there landed on the ring.
    await untilStill(page);
    check((await menu.getByRole("menuitem").count()) === 0, "no sigil of the dial waits over the board while the tile is chosen");
    for (const dx of [-2, 2]) {
      const square = frame.locator(`[data-tile-x="${from.x + dx}"][data-tile-y="${from.y}"]`);
      if (!(await square.count())) continue;
      const clear = await square.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === node;
      });
      check(clear, `the square ${dx > 0 ? "two right of" : "two left of"} the goblin is clear of the dial`);
    }
    // The first square along the row that is on top where the pointer lands
    // is the one tapped.
    let destination = null;
    for (const dx of [-2, -3, -4, 2, 3, 4]) {
      const square = frame.locator(`[data-tile-x="${from.x + dx}"][data-tile-y="${from.y}"]`);
      const open = (await square.count()) > 0 && (await square.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === node;
      }));
      if (open) {
        destination = square;
        break;
      }
    }
    check(destination, "a square along the goblin's row is clear of the action ring");
    const box = await destination.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await eventually(async () => {
      const now = await token();
      return now && now.x !== from.x && now.y === from.y;
    }, { timeoutMs: 15_000, label: "the goblin teleported along its row" });
    await untilStill(page);
    await t.shot("after-teleport");
  },
};

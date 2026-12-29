// The GM's table tools at a table a person runs, mid-fight. The board's order
// opens as the GM's fight tracker: each row's hit points and armor class, and
// the quick buttons, whose damage lands through the console's own ruling. The
// timer starts from the tracker as a turn timer and shows on a player's board;
// the standby screen covers the player's board and the TV view but not the
// GM's; the TV view runs the turn order along its foot with the turn under way
// lit and breathing, leaves a creature the GM hid off it, and draws the timer
// as the setting's clock. A goblin whose nerve broke is marked on its row, and
// Steady it gives the nerve back. Checked with axe by night and by day.
import { axeViolations, check, eventually, newContext, signIn, untilStill } from "../lib.mjs";

export default {
  name: "gm-table-tools",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport } = t;
    const table = ids.gmTools[viewport];
    const route = (path) => `${base}/api/campaigns/${table.id}${path}`;
    const snapshot = async () => (await api.get(route(""))).json();
    try {
      await t.open(`/campaigns/${table.id}`);
      const rail = page.locator(`${root}[data-tour="battle-initiative"]`).locator("visible=true").first();
      await eventually(() => rail.count(), { timeoutMs: 30_000, label: "the board's initiative rail" });
      await t.tap(rail);
      // The order dialog's tracker: the side panel's copy sits behind the
      // modal, hidden from assistive tech while it is open.
      const tracker = page.getByRole("dialog").locator("[data-gm-tracker]").first();
      await eventually(() => tracker.count(), { label: "the GM's fight tracker" });

      // The hero's row: hit points, armor class, and the quick buttons.
      const meter = tracker.locator(`[data-tracker-stats="${table.hero}"] [role="meter"]`);
      await eventually(() => meter.count(), { label: "the hero's hit point bar" });
      const before = Number(await meter.getAttribute("aria-valuenow"));
      const toggle = tracker.getByRole("button", { name: "Quick actions for Ilse Marr" });
      if ((await toggle.getAttribute("aria-expanded")) !== "true") {
        await t.tap(toggle);
      }
      const quick = tracker.getByRole("group", { name: "Quick actions for Ilse Marr" });
      await eventually(() => quick.count(), { label: "the hero's quick buttons" });
      await quick.getByLabel("Hit points for Ilse Marr").fill("2");
      await t.tap(quick.getByRole("button", { name: "Damage", exact: true }));
      await eventually(async () => Number(await meter.getAttribute("aria-valuenow")) === before - 2, {
        timeoutMs: 20_000,
        label: "the hero's bar after 2 damage",
      });
      const hero = (await snapshot()).sheets.find((sheet) => sheet.id === table.hero);
      check(hero.currentHp === before - 2, `the console's ruling landed the damage (${hero.currentHp})`);

      // A turn timer, from the tracker's own bar.
      await t.tap(tracker.getByRole("button", { name: "Timer", exact: true }));
      const picker = tracker.getByRole("group", { name: "Start a timer" });
      await eventually(() => picker.count(), { label: "the timer's picker" });
      await t.tap(picker.getByRole("radio", { name: "30 sec", exact: true }));
      await t.tap(picker.getByRole("button", { name: /^Start 30 sec/ }));
      await eventually(() => tracker.locator('[role="timer"]').count(), { label: "the running timer in the tracker" });
      const timer = (await snapshot()).tableTimer;
      check(timer?.kind === "turn" && timer.seconds === 30, `the snapshot carries the turn timer (${JSON.stringify(timer)})`);

      // The standby screen: down for the table, not over the GM's own board.
      await t.tap(tracker.getByRole("button", { name: "Standby screen" }));
      await eventually(async () => Boolean((await snapshot()).curtain), { label: "the standby screen down" });
      check((await page.locator(`${root}[data-table-standby]`).count()) === 0, "the GM's own board stays uncovered");
      await untilStill(page);
      await t.shot("tracker");
      for (const theme of ["dark", "light"]) {
        await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
        await untilStill(page);
        const found = await axeViolations(page, "[data-gm-tracker]");
        check(!found.length, `the tracker passes axe (${theme}): ${found.map((violation) => violation.id).join(", ")}`);
      }
      await t.shot("tracker-day-checked");
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));

      // The goblin whose nerve broke: marked, and steadied with one press.
      const shaken = tracker.locator(`[data-tracker-stats="${table.goblins[0]}"] [data-broken]`);
      await eventually(() => shaken.count(), { label: "the broken goblin's mark" });
      check((await tracker.locator("[data-broken]").count()) === 1, "only the one whose nerve failed is marked");
      await shaken.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("tracker-broken");
      const steady = shaken.getByRole("button", { name: /^Steady .+: it fights on$/ });
      const box = await steady.boundingBox();
      check(viewport !== "phone" || box.height >= 40, `the Steady button is a finger's size on a phone (${box.height}px)`);
      await t.tap(steady);
      await eventually(async () => (await tracker.locator("[data-broken]").count()) === 0, { label: "the mark gone once steadied" });
      const goblin = (await snapshot()).encounter.enemies.find((enemy) => enemy.id === table.goblins[0]);
      check(goblin && !goblin.broken, "the goblin has its nerve again");
      await page.keyboard.press("Escape");

      // A player's board: the standby screen over it, then the timer on it.
      const seat = await newContext(page.context().browser(), viewport, { app: false });
      try {
        await signIn(seat, base, ids.player, ids.password);
        const player = await seat.newPage();
        await player.goto(`${base}/campaigns/${table.id}`, { waitUntil: "networkidle", timeout: 120_000 });
        await eventually(() => player.locator("[data-table-standby]").locator("visible=true").count(), {
          timeoutMs: 30_000,
          label: "the standby screen over the player's board",
        });
        const raised = await api.post(route("/dm/curtain"), { data: { down: false } });
        check(raised.ok(), `raising the standby screen answered ${raised.status()}`);
        await eventually(async () => (await player.locator("[data-table-standby]").count()) === 0, { label: "the player's board uncovered" });
        await eventually(() => player.locator(".timer-chip").locator("visible=true").count(), { label: "the timer on the player's board" });
      } finally {
        await seat.close();
      }

      // The TV view: the GM opened it, and it shows the table's view.
      const hide = await api.post(route("/dm/board"), { data: { do: "visibility", refId: table.goblins[1], hidden: true } });
      check(hide.ok(), `hiding a goblin answered ${hide.status()}`);
      const lowered = await api.post(route("/dm/curtain"), { data: { down: true } });
      check(lowered.ok(), `lowering the standby screen answered ${lowered.status()}`);
      await t.open(`/campaigns/${table.id}/table`);
      await eventually(() => page.locator("[data-table-standby]").locator("visible=true").count(), { timeoutMs: 30_000, label: "the TV under the standby screen" });
      await untilStill(page);
      await t.shot("tv-standby");
      await api.post(route("/dm/curtain"), { data: { down: false } });
      const ribbon = page.locator(".tv-initiative").locator("visible=true").first();
      await eventually(() => ribbon.count(), { timeoutMs: 30_000, label: "the TV's initiative ribbon" });
      const plates = await ribbon.locator(".tv-plate").count();
      const order = (await snapshot()).encounter.order;
      check(plates === order.length - 1, `the hidden goblin is off the TV's order (${plates} plates of ${order.length})`);
      const lit = ribbon.locator('.tv-plate[aria-current="step"] .tv-plate-face').first();
      await eventually(() => lit.count(), { label: "the turn under way lit on the TV" });
      const breathing = await lit.evaluate((node) => node.getAnimations().length);
      check(breathing > 0, "the turn under way breathes on the TV");
      await eventually(() => page.locator(".tv-timer").locator("visible=true").count(), { label: "the timer on the TV" });
      check((await page.locator('[data-timer-face="hourglass"]').count()) === 1, "a fantasy table's timer is an hourglass");
      await untilStill(page);
      await t.shot("tv");
    } finally {
      await api.post(route("/dm/timer"), { data: { op: "stop" } });
      await api.post(route("/dm/curtain"), { data: { down: false } });
      await api.post(route("/dm/board"), { data: { do: "visibility", refId: table.goblins[1], hidden: false } });
    }
  },
};

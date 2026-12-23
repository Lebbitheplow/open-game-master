// "Take out of the fight": a creature that should not be in the fight is
// lifted off the board from its own menu and set back where it stood. A GM has
// it on the token's dial and in the tracker's quick actions, asked about first
// only for a goblin that has been hurt; the lead of a table the AI runs has it
// on the token's plate and the roster, and is offered to call the fight off
// once no foe is left, with no experience. The figure fades off the board and
// the row folds away; the entries are finger-sized on a phone, reached by
// keyboard, and pass axe by night and by day.
import { axeViolations, check, eventually, laidOutBox, openPanelTab, untilStill } from "../lib.mjs";

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default {
  name: "take-out-of-fight",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport, app } = t;
    const phone = viewport === "phone";
    const { gm, lead: siteLead, leadApp } = ids.takeOut[viewport];
    const lead = app ? leadApp : siteLead;
    const snapshot = async (table) => (await api.get(`${base}/api/campaigns/${table.id}`)).json();
    const fight = async (table) => (await snapshot(table)).encounter ?? null;
    const inFight = async (table, foe) => Boolean((await fight(table))?.enemies.some((enemy) => enemy.id === foe.id));
    const dialog = (name) => page.getByRole("dialog", { name }).locator("visible=true").first();
    const board = page.locator(`${root}.board-panel`).locator("visible=true").first();
    const figure = (foe) => board.getByRole("img", { name: new RegExp(`^${escape(foe.name)}( ·|$)`) }).first();
    const backOf = (scope, foe) => scope.getByRole("button", { name: `Put ${foe.name} back in the fight` }).locator("visible=true").first();

    const openBoard = async (table, figures) => {
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
      if (phone) await openPanelTab(t, "battle");
      await eventually(async () => (await page.locator(`${root}[data-token-id]`).locator("visible=true").count()) >= figures, { timeoutMs: 30_000, label: "the figures on the board" });
      const title = page.getByText("Roll initiative", { exact: true }).locator("visible=true");
      await eventually(async () => (await title.count()) === 0, { timeoutMs: 30_000, label: "the title card gone" });
      await untilStill(page).catch(() => undefined);
    };
    // Every animation that starts from now on, by its name: a figure's fade is
    // over before a check could look for it.
    const watchMotion = () =>
      page.evaluate(() => {
        window.takeOutMotion = [];
        document.addEventListener("animationstart", (event) => window.takeOutMotion.push(event.animationName), true);
      });
    const moved = (name) => page.evaluate((wanted) => window.takeOutMotion.includes(wanted), name);
    const themes = async (selector, what) => {
      const was = await page.evaluate(() => document.documentElement.dataset.theme ?? "dark");
      for (const theme of ["dark", "light"]) {
        await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
        await untilStill(page).catch(() => undefined);
        const found = await axeViolations(page, selector);
        check(!found.length, `${what} passes axe (${theme}): ${JSON.stringify(found)}`);
        await t.shot(`${what.replace(/\W+/g, "-")}-${theme}`);
      }
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), was);
    };

    // ---- the GM: the token's dial ----
    const [first, second, hurt] = gm.foes;
    await openBoard(gm, 4);
    await watchMotion();
    await t.tap(figure(first));
    const dial = board.getByRole("menu", { name: `Actions for ${first.name}` });
    await eventually(() => dial.count(), { label: "the goblin's dial" });
    await untilStill(page).catch(() => undefined);
    await t.shot("dial");
    const sigils = await dial.getByRole("menuitem").evaluateAll((nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2, size: box.width }; }));
    check(sigils.length === 7, `the dial holds ${sigils.length} sigils`);
    const gaps = sigils.slice(1).map((at, index) => Math.hypot(at.x - sigils[index].x, at.y - sigils[index].y));
    check(Math.min(...gaps) >= sigils[0].size * 0.85, `two sigils of the dial cover each other (${gaps.map(Math.round).join(", ")} px apart)`);
    await t.tap(dial.getByRole("menuitem", { name: "Take out of the fight" }));
    await eventually(async () => !(await inFight(gm, first)), { label: "the unhurt goblin gone with no question asked" });
    check((await page.getByRole("dialog", { name: /out of the fight\?/ }).count()) === 0, "a goblin nobody has touched was asked about");
    await eventually(async () => (await figure(first).count()) === 0, { label: "its figure off the board" });
    await eventually(() => moved("token-out"), { timeoutMs: 3_000, label: "the figure fading off the board" });
    const under = backOf(board.locator("xpath=.."), first);
    await eventually(() => page.getByText(`${first.name} is out of the fight.`).locator("visible=true").count(), { label: "the line that says so" });
    await t.shot("dial-taken-out");
    const putBack = (await under.count()) ? under : backOf(page, first);
    if (phone) {
      const box = await laidOutBox(putBack);
      check(box.height >= 40, `Put back is ${box.height}px tall on a phone`);
    }
    await putBack.focus();
    await page.keyboard.press("Enter");
    await eventually(() => inFight(gm, first), { label: "the goblin back, by keyboard" });
    await eventually(() => figure(first).count(), { label: "its figure back on the board" });
    await eventually(() => moved("token-in"), { timeoutMs: 3_000, label: "the figure fading back in" });

    // ---- the GM: the tracker, for a goblin that has been hurt ----
    const rail = page.locator(`${root}[data-tour="battle-initiative"]`).locator("visible=true").first();
    await t.tap(rail);
    const tracker = page.getByRole("dialog").locator("[data-gm-tracker]").first();
    await eventually(() => tracker.count(), { label: "the GM's fight tracker" });
    const toggle = tracker.getByRole("button", { name: `Quick actions for ${hurt.name}` });
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await t.tap(toggle);
    const quick = tracker.getByRole("group", { name: `Quick actions for ${hurt.name}` });
    const entry = quick.getByRole("button", { name: "Take out of the fight" });
    await eventually(() => entry.count(), { label: "the entry among its quick actions" });
    await entry.scrollIntoViewIfNeeded();
    if (phone) {
      const box = await laidOutBox(entry);
      check(box.height >= 40, `the entry is ${box.height}px tall on a phone`);
    }
    await themes("[data-gm-tracker]", "tracker");
    await t.tap(entry);
    const question = dialog(`Take ${hurt.name} out of the fight?`);
    await eventually(() => question.count(), { label: "the question about a goblin that was hurt" });
    await untilStill(page).catch(() => undefined);
    await t.shot("asked");
    await t.tap(question.getByRole("button", { name: "Cancel" }));
    await eventually(async () => (await question.count()) === 0, { label: "the question closed" });
    check(await inFight(gm, hurt), "the goblin went though the GM said no");
    await t.tap(entry);
    await eventually(() => question.count(), { label: "the question again" });
    await t.tap(question.getByRole("button", { name: "Take out" }));
    await eventually(async () => !(await inFight(gm, hurt)), { label: "the hurt goblin gone" });
    await eventually(() => backOf(tracker, hurt).count(), { label: "its way back in the tracker" });
    await eventually(() => moved("app-conceal-rows"), { timeoutMs: 3_000, label: "its row folding out of the order" });
    await backOf(tracker, hurt).scrollIntoViewIfNeeded();
    await themes("[data-gm-tracker]", "tracker taken out");
    await t.tap(backOf(tracker, hurt));
    await eventually(() => inFight(gm, hurt), { label: "the hurt goblin back" });
    const returned = (await fight(gm)).enemies.find((enemy) => enemy.id === hurt.id);
    check(returned.currentHp === hurt.maxHp - 2, `it came back with ${returned.currentHp} of ${hurt.maxHp} hit points`);
    check((await fight(gm)).enemies.length === 3 && (await inFight(gm, second)), "the fight has its three goblins again");
    await page.keyboard.press("Escape");

    // ---- the lead of a table the AI runs: the plate, then the roster ----
    const [one, other] = lead.foes;
    const earned = async () => JSON.stringify((await snapshot(lead)).sheets.map((sheet) => sheet.xp ?? 0));
    const before = await earned();
    await openBoard(lead, 3);
    await t.tap(figure(one));
    const plate = page.locator('[role="dialog"][data-pinned]').locator("visible=true").first();
    await eventually(() => plate.count(), { label: "the goblin's plate held open" });
    await untilStill(page).catch(() => undefined);
    await themes('[role="dialog"][data-pinned]', "plate");
    const onPlate = plate.getByRole("button", { name: `Take ${one.name} out of the fight` });
    if (phone) {
      const box = await laidOutBox(onPlate);
      check(box.height >= 40, `the plate's entry is ${box.height}px tall on a phone`);
    }
    await t.tap(onPlate);
    await eventually(async () => !(await inFight(lead, one)), { label: "the lead's goblin gone" });
    await eventually(async () => (await plate.count()) === 0, { label: "its plate closed" });
    await eventually(() => backOf(page, one).count(), { label: "the lead's way back under the board" });
    await t.shot("lead-taken-out");
    if (phone) {
      // Another tab puts the board away, and the way back is still under it.
      await openPanelTab(t, "party");
      await openPanelTab(t, "battle");
      await eventually(() => backOf(page, one).count(), { label: "the way back under the board after a look at another tab" });
    }
    await openPanelTab(t, "party");
    const row = page.locator(`${root}[data-enemy-row="${other.id}"]`).locator("visible=true").first();
    await eventually(() => row.count(), { timeoutMs: 30_000, label: "the last goblin on the roster" });
    await eventually(() => page.locator(`${root}[data-taken-out]`).locator("visible=true").count(), { label: "whoever was taken out, under the roster" });
    await row.scrollIntoViewIfNeeded();
    const onRow = row.getByRole("button", { name: `Take ${other.name} out of the fight` });
    if (phone) {
      const box = await laidOutBox(onRow);
      check(box.height >= 40 && box.width >= 40, `the roster's entry is ${box.width} by ${box.height}px on a phone`);
    }
    await untilStill(page).catch(() => undefined);
    await t.shot("lead-roster");
    await t.tap(onRow);
    const offer = dialog("Call the fight off?");
    await eventually(() => offer.count(), { label: "the offer to call the fight off" });
    check(Boolean(await fight(lead)), "the last foe's going ended the fight by itself");
    await untilStill(page).catch(() => undefined);
    await t.shot("last-foe");
    await t.tap(offer.getByRole("button", { name: "Call it off" }));
    await eventually(async () => !(await fight(lead)), { label: "the fight called off" });
    check((await earned()) === before, "experience was paid for a fight with nobody in it");
  },
};

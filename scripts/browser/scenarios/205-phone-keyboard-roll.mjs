// A roll with real dice typed in on a phone. The keyboard was only known to
// the message box: under a die's field the tab bar stayed, in a page too short
// for the card and the box together, and lay over the dice and their plus and
// minus keys (seen with advantage, on Android). As in phone-keyboard (177) no
// keyboard can be raised here, so the window loses its height.
import { request } from "playwright-core";
import { check, eventually, sleep, untilStill } from "../lib.mjs";

const SIZES = [
  { width: 360, height: 740, keyboard: 330 },
  { width: 360, height: 640, keyboard: 260, theme: "light" },
  { width: 412, height: 892, keyboard: 300 },
];

export default {
  name: "phone-keyboard-roll",
  viewports: ["phone"],
  async run(t) {
    const { page, root, ids, base, api } = t;
    const table = ids.digitalDiceTables.phone;
    const gm = await request.newContext();
    try {
      const signed = await gm.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the GM signed in (${signed.status()})`);
      const real = await api.patch(`${base}/api/campaigns/${table.id}/members/me`, { data: { diceRolls: { initiative: "physical", attack: "physical", check: "physical", save: "physical", other: "physical" } } });
      check(real.ok(), `the player rolls real dice (${real.status()})`);
      // The roll waits only for a player who is at the table.
      await t.open(`/campaigns/${table.id}`);
      const asked = await gm.post(`${base}/api/campaigns/${table.id}/dm/invoke`, {
        data: { name: "request_roll", args: { characterId: table.hero, kind: "ability_check", ability: "cha", dc: 15, advantage: "advantage", reason: "Pass for a merchant and walk by the guards at the gate" } },
      });
      check(asked.ok(), `the GM asked for the roll (${asked.status()})`);
      const again = await gm.post(`${base}/api/campaigns/${table.id}/dm/invoke`, {
        data: { name: "request_roll", args: { characterId: table.hero, kind: "ability_check", ability: "wis", dc: 12, reason: "Notice who follows" } },
      });
      check(again.ok(), `and for another (${again.status()})`);

      const card = page.locator(`${root}.check-card`).filter({ hasText: "2 × d20" }).filter({ has: page.locator("input") }).last();
      const dice = card.locator("input");
      const submit = card.getByRole("button", { name: "Submit roll" });
      const bar = page.locator(`${root}nav.cine-bottombar`).first();
      const box = page.locator(`${root}[data-tour="composer-input"] textarea`).first();
      await eventually(() => dice.count(), { timeoutMs: 30_000, label: "the roll card's dice" });
      await eventually(async () => (await page.locator(`${root}.check-card`).filter({ has: page.locator("input") }).count()) >= 2, { label: "both rolls waiting" });

      // On the screen and under nothing, read at its middle and near its ends.
      const inReach = (locator) =>
        locator.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          if (rect.height <= 0 || rect.top < -1 || rect.bottom > window.innerHeight + 1) return false;
          return [rect.left + 5, (rect.left + rect.right) / 2, rect.right - 5].every((x) => {
            const hit = document.elementFromPoint(x, (rect.top + rect.bottom) / 2);
            return Boolean(hit && (hit === node || node.contains(hit)));
          });
        });

      for (const { width, height, keyboard, theme = "dark" } of SIZES) {
        const where = `${width}x${height}`;
        await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
        await page.setViewportSize({ width, height });
        await untilStill(page);
        check(await bar.isVisible(), `the tab bar is there at rest at ${where}`);
        await t.tap(dice.first());
        await page.setViewportSize({ width, height: height - keyboard });
        await eventually(async () => !(await bar.isVisible()), { timeoutMs: 5_000, label: `the tab bar standing down for a die's field at ${where}` });
        await untilStill(page);
        await t.shot(`phone-keyboard-roll-${where}`);
        const slid = await page.evaluate(() => {
          const table = document.querySelector("main.cine-stage").getBoundingClientRect();
          return { top: Math.round(table.top), under: Math.round(table.bottom - window.innerHeight), desk: Math.round(document.querySelector(".session-desk").getBoundingClientRect().bottom - window.innerHeight) };
        });
        check(Math.abs(slid.top) <= 1 && slid.under <= 1 && slid.desk <= 1, `the table keeps its place and holds the card at ${where} (${JSON.stringify(slid)})`);
        const keys = await card.locator("input, button").filter({ visible: true }).all();
        check(keys.length >= 7, `both dice, their keys and Submit are there at ${where} (${keys.length})`);
        for (const key of [dice.nth(0), dice.nth(1), ...(await card.locator("button:has(~ input), input ~ button").all()), submit]) {
          check(await inReach(key), `${await key.evaluate((node) => node.getAttribute("aria-label") || node.textContent)} is in reach over the keyboard at ${where}`);
        }
        await dice.first().evaluate((node) => node.blur());
        await page.setViewportSize({ width, height });
        await eventually(async () => (await bar.isVisible()) && (await box.isVisible()), { timeoutMs: 5_000, label: `the tab bar and the box back at ${where}` });
      }
      const waiting = page.locator(`${root}.check-card`).filter({ has: page.locator("input") });
      const before = await waiting.count();
      await dice.nth(0).fill("14");
      await dice.nth(1).fill("9");
      await t.tap(submit);
      await eventually(async () => (await waiting.count()) < before, { timeoutMs: 15_000, label: "the roll sent" });

      // The Hand has a field of its own, the search of a full spellbook. The
      // Hand stands down for a die's field, but not for this one: a field
      // hidden under its writer loses the focus, and the keyboard with it.
      const hand = ids.spellbook.phone;
      const tab = page.locator(`${root}button, ${root}[role="tab"]`).filter({ hasText: /^\s*table\s*$/i }).locator("visible=true");
      const spells = page.locator(`${root}button.hand-group-card[data-group-id="group:spells"]`).first();
      const search = page.locator(`${root}.hand-group input[type="search"]`).first();
      await page.setViewportSize({ width: 360, height: 740 });
      await t.open(`/campaigns/${hand.id}`);
      if (await tab.count()) await t.tap(tab.first());
      await eventually(() => spells.count(), { timeoutMs: 30_000, label: "the Spells card in the fan" });
      await untilStill(page);
      await t.tap(spells);
      await eventually(() => search.count(), { label: "the spellbook's search" });
      for (const { width, height, keyboard, theme = "dark" } of SIZES) {
        const where = `${width}x${height}`;
        await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
        await page.setViewportSize({ width, height });
        await untilStill(page);
        await t.tap(search);
        await page.setViewportSize({ width, height: height - keyboard });
        await eventually(async () => !(await bar.isVisible()), { timeoutMs: 5_000, label: `the tab bar standing down for the search at ${where}` });
        // The late reading of a field that lost the focus (useSoftKeyboard.ts).
        await sleep(600);
        await untilStill(page);
        await t.shot(`phone-keyboard-search-${where}`);
        const kept = await search.evaluate((node) => node === document.activeElement && node.checkVisibility());
        check(kept && (await inReach(search)), `the Hand's search keeps the keyboard it raised at ${where}`);
        await search.evaluate((node) => node.blur());
      }
    } finally {
      await gm.dispose();
    }
  },
};

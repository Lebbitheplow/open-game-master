// Who rolls a player's dice: server dice, digital dice (rolled on screen by
// the player) or physical dice, for all their rolls or by roll type. The
// rules are held by scripts/test-enforce-dice-by-roll-type.mjs and the throw
// by scripts/test-dice-throw.mjs; this is what only a page can see: the
// picker reached from the table's Dice menu and from the party card, usable
// from the keyboard, finger-sized, inside the phone's width, in the day and
// night themes and in the app shell; a digital roll's card with its Roll
// button and its die; the die picked up and thrown with the pointer, which
// rolls it; and the die set back down, which does not.
import { request } from "playwright-core";
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const PICKER = '[role="radiogroup"][aria-label="Who rolls your dice"]';
const SERVER = { initiative: "server", attack: "server", check: "server", save: "server", other: "server" };

// Drags from the middle of `locator` by (dx, dy) over `ms`, and lets go.
async function drag(page, locator, dx, dy, ms, steps = 8) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(x + (dx * step) / steps, y + (dy * step) / steps);
    await page.waitForTimeout(ms / steps);
  }
  return () => page.mouse.up();
}

const scenario = {
  name: "digital-dice",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, base, viewport } = t;
    const table = ids.digitalDiceTables[viewport];
    // The table is the player's to run: the GM's calls go out as them.
    const gm = await request.newContext();
    const mine = async () => {
      const snapshot = await (await gm.get(`${base}/api/campaigns/${table.id}`)).json();
      const hero = snapshot.sheets.find((sheet) => sheet.id === table.hero);
      return { snapshot, member: snapshot.members.find((member) => member.userId === hero.userId) };
    };
    const ask = async (args) => {
      const asked = await gm.post(`${base}/api/campaigns/${table.id}/dm/invoke`, {
        data: { name: "request_roll", args: { characterId: table.hero, reason: "Lift the gate", ...args } },
      });
      const body = await asked.json().catch(() => ({}));
      check(asked.ok(), `the GM's call went out (${asked.status()}): ${JSON.stringify(body).slice(0, 200)}`);
      return body.result ?? body;
    };
    try {
      const signed = await gm.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the player signed in (${signed.status()})`);
      await t.open(`/campaigns/${table.id}`);

      // ---- the picker: from the Dice menu, or from the party card on a phone ----
      const dialog = page.getByRole("dialog").filter({ has: page.locator(PICKER) });
      const openPicker = async () => {
        const menu = page.locator(`${root}[data-tour="header-dice"]`).locator("visible=true");
        if (viewport === "desktop" && (await menu.count())) {
          await t.tap(menu.first());
          const item = page.locator("[data-my-dice-menu]").locator("visible=true");
          await eventually(() => item.count(), { label: "Who rolls my dice, in the Dice menu" });
          await t.tap(item);
        } else {
          await openPanelTab(t, "party");
          const button = page.locator(`${root}[data-my-dice-open]`).locator("visible=true").first();
          await eventually(() => button.count(), { timeoutMs: 30_000, label: "My dice, on the party card" });
          await button.scrollIntoViewIfNeeded();
          await untilStill(page);
          await t.tap(button);
        }
        await eventually(() => dialog.count(), { label: "the dice picker" });
        await untilStill(page);
      };
      await openPicker();
      const card = (name) => dialog.locator(PICKER).getByRole("radio", { name: new RegExp(`^${name}`) });
      check((await card("Server dice").getAttribute("aria-checked")) === "true", "a player starts on the server's dice");
      check(await card("Physical dice").count(), "physical dice are offered where the table allows them");
      for (const name of ["Server dice", "Digital dice", "Physical dice", "By roll type"]) {
        const box = await card(name).boundingBox();
        check((box?.height ?? 0) >= 40, `${name} is a finger-sized choice (${box?.height}px)`);
      }
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the picker does not push the page sideways");
      const found = await axeViolations(page, '[role="dialog"]');
      check(!found.length, `axe on the picker: ${found.map((entry) => entry.id).join(", ")}`);
      await t.shot("picker");

      // Digital dice, from the keyboard.
      await card("Digital dice").focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await card("Digital dice").getAttribute("aria-checked")) === "true", { label: "digital dice chosen" });
      await eventually(async () => JSON.stringify((await mine()).member.diceRolls) === JSON.stringify({ ...SERVER, initiative: "digital", attack: "digital", check: "digital", save: "digital", other: "digital" }), {
        label: "the table holding digital dice for every kind of roll",
      });
      check((await mine()).member.holdRolls === true, "an older screen reads it as rolls that wait");

      // By roll type: the rows open, and one kind goes back to the server.
      await t.tap(card("By roll type"));
      const rows = dialog.getByRole("group", { name: "Dice by roll type" });
      await eventually(() => rows.count(), { label: "the kinds of roll" });
      await untilStill(page);
      const saves = rows.getByRole("radiogroup", { name: "Who rolls: Saving throws" });
      check((await rows.getByRole("radiogroup").count()) === 5, "five kinds of roll");
      const serverSaves = saves.getByRole("radio", { name: "Server" });
      const box = await serverSaves.boundingBox();
      check((box?.height ?? 0) >= (t.touch ? 40 : 30), `a kind's choice is finger-sized on a phone (${box?.height}px)`);
      await t.tap(serverSaves);
      await eventually(async () => (await mine()).member.diceRolls?.save === "server", { label: "saving throws back on the server's dice" });
      check((await mine()).member.diceRolls?.check === "digital", "the other kinds stay as chosen");
      await untilStill(page);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the rows do not push the page sideways");
      const byType = await axeViolations(page, '[role="dialog"]');
      check(!byType.length, `axe on the kinds of roll: ${byType.map((entry) => entry.id).join(", ")}`);
      await t.shot("by-roll-type");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      const day = await axeViolations(page, '[role="dialog"]');
      check(!day.length, `axe on the picker by day: ${day.map((entry) => entry.id).join(", ")}`);
      await t.shot("by-roll-type-day");
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await page.keyboard.press("Escape");
      await eventually(async () => !(await dialog.count()), { label: "the picker closed" });

      if (viewport === "phone") {
        const tab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true });
        if (await tab.count()) await t.tap(tab);
      }

      // ---- a kind on the server's dice is rolled at once ----
      const save = await ask({ kind: "saving_throw", ability: "dex", dc: 12 });
      check(save.parked !== true && typeof save.total === "number", `the save was rolled by the server (${JSON.stringify(save).slice(0, 160)})`);

      // ---- a kind on digital dice waits on its card ----
      const parked = await ask({ kind: "ability_check", ability: "str", dc: 15 });
      check(parked.parked === true, `the check waits for its player (${JSON.stringify(parked).slice(0, 160)})`);
      const roll = page.locator(`${root}button[data-roll-digital]`).locator("visible=true");
      const die = page.locator(`${root}[data-throw-die]`).locator("visible=true");
      await eventually(() => roll.count(), { timeoutMs: 30_000, label: "the roll card's Roll button" });
      await untilStill(page);
      check((await die.getAttribute("data-throw-die")) === "idle", "the die rests in its well");
      const rollBox = await roll.boundingBox();
      check((rollBox?.height ?? 0) >= (t.touch ? 40 : 34), `Roll is finger-sized (${rollBox?.height}px)`);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the card does not push the page sideways");
      const cardRoot = `${root}.check-card`;
      const onCard = await axeViolations(page, cardRoot);
      check(!onCard.length, `axe on the roll card: ${onCard.map((entry) => entry.id).join(", ")}`);
      await t.shot("card");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      const cardDay = await axeViolations(page, cardRoot);
      check(!cardDay.length, `axe on the roll card by day: ${cardDay.map((entry) => entry.id).join(", ")}`);
      await t.shot("card-day");
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));

      // Picked up and set back down: nothing is rolled, and the die is home.
      const setDown = await drag(page, die, 30, -10, 500);
      check((await page.locator("[data-throw-ghost]").count()) === 1, "the die follows the pointer");
      check((await die.getAttribute("data-throw-die")) === "carried", "its well is empty while it is carried");
      await t.shot("carried");
      await page.waitForTimeout(250);
      await setDown();
      await eventually(async () => (await page.locator("[data-throw-ghost]").count()) === 0, { label: "the die back in its well" });
      check((await die.getAttribute("data-throw-die")) === "idle", "set down, the die rests again");
      check((await mine()).snapshot.pendingRolls?.length === 1, "setting the die down rolled nothing");

      // Thrown: the roll is released, and the server draws the number.
      const letGo = await drag(page, die, 160, -120, 120);
      await letGo();
      const flying = await page.evaluate(() => {
        const ghost = document.querySelector("[data-throw-ghost]");
        return ghost ? ghost.getAnimations().length : -1;
      });
      const still = await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      check(still || flying > 0, `the thrown die flies (${flying} animations on it)`);
      await eventually(async () => !(await roll.count()), { timeoutMs: 15_000, label: "the card gone once the roll lands" });
      await eventually(async () => (await page.locator("[data-throw-ghost]").count()) === 0, { label: "the thrown die gone" });
      const after = await mine();
      check(!after.snapshot.pendingRolls?.length, "nothing is left waiting");

      // And from the keyboard: the Roll button rolls the next one.
      const again = await ask({ kind: "ability_check", ability: "str", dc: 15 });
      check(again.parked === true, "the next check waits too");
      await eventually(() => roll.count(), { timeoutMs: 30_000, label: "the next roll card" });
      await untilStill(page);
      await roll.focus();
      await page.keyboard.press("Enter");
      await eventually(async () => !(await roll.count()), { timeoutMs: 15_000, label: "the card gone after Roll" });
      check(!(await mine()).snapshot.pendingRolls?.length, "the keyboard's roll landed");

      // ---- a host older than the choice by roll type ----
      // The app's screens can be newer than the host they open on: without
      // the host's flag the picker keeps its three kinds of dice, which such
      // a host takes as the two flags it has always read, and offers no
      // choice it would drop. On the website only: the app keeps what the
      // host said it can do for half a minute.
      if (!t.app) {
        const reset = await t.api.patch(`${base}/api/campaigns/${table.id}/members/me`, { data: { diceRolls: SERVER } });
        check(reset.ok(), `the lead back on the server's dice (${reset.status()})`);
        await page.route("**/api/capabilities", async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          delete body.features?.diceByRollType;
          await route.fulfill({ response, json: body });
        });
        await t.open(`/campaigns/${table.id}`);
        await openPicker();
        check((await dialog.locator(PICKER).getByRole("radio").count()) === 3, "an older host is offered the three kinds of dice");
        check(!(await card("By roll type").count()), "and no choice by roll type");
        await t.tap(card("Digital dice"));
        await eventually(async () => (await mine()).member.holdRolls === true, { label: "digital dice, as the flag an older host reads" });
        await page.unroute("**/api/capabilities");
      }
    } finally {
      await gm.dispose();
    }
  },
};

export default scenario;

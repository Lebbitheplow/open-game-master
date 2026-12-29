// A familiar on the board (src/lib/dm/pet-token.ts, arc run 2026-12-28 #42):
// it used to stand in its owner's square, so an imp could neither fly ahead
// nor be seen. It has its own figure with its picture; its player picks it by
// a tap on the figure or in "Who moves", sends it to a lit square, sees it
// slide there while the warlock stays where she is, and gives it its name
// from her card, which the figure then goes by.
import { axeViolations, check, eventually, openPanelTab, untilStill, upTo } from "../lib.mjs";

const IMP = 'image[href*="/monster/imp"]';
// The apps draw a figure's picture from an object URL, which names nothing.
const APP_PICTURE = 'image[href^="blob:"]';

export default {
  name: "pet-token",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport, app } = t;
    const table = ids.petTables[viewport][app ? "app" : "web"];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const board = async () => {
      const data = await (await api.get(`${campaign}/battle-map`)).json();
      return data.view ?? data;
    };
    const bothThemes = async (name) => {
      await untilStill(page);
      await t.shot(name);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot(`${name}-day`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
    };

    const view = await board();
    const [pet] = view.pets ?? [];
    check(Boolean(pet), "the warlock's imp is offered to move");
    const start = view.tokens.find((token) => token.id === pet.tokenId);
    const hero = view.tokens.find((token) => token.id === view.myTokenId);
    check(start && hero && Math.max(Math.abs(start.x - hero.x), Math.abs(start.y - hero.y)) === 1, "the imp stands beside her, in a square of its own");

    await t.open(`/campaigns/${table.id}`);
    if (viewport === "phone") {
      await openPanelTab(t, "battle");
    }
    const figure = page.locator(`${root}[data-token-id="${pet.tokenId}"]`).locator("visible=true").first();
    await eventually(() => figure.count(), { timeoutMs: 30_000, label: "the imp's figure on the board" });
    await eventually(async () => (await page.getByText(/^roll initiative$/i).locator("visible=true").count()) === 0, { timeoutMs: 30_000, label: "the fight's opening card gone" });
    await eventually(() => figure.evaluate((node, art) => node.querySelectorAll(art).length, app ? APP_PICTURE : IMP), { label: "the imp's picture on its figure" });

    // Who walks: a named group of two, a finger high, worked by the keyboard.
    const group = page.getByRole("radiogroup", { name: "Who moves" }).locator("visible=true").first();
    await eventually(() => group.count(), { label: "Who moves under the board" });
    const pill = (name) => group.getByRole("radio", { name, exact: true });
    check((await pill(table.hero).getAttribute("aria-checked")) === "true", "her own figure moves until another is picked");
    for (const name of [table.hero, pet.name]) {
      const box = await pill(name).boundingBox();
      check(Boolean(box && box.height >= 39.5), `${name}'s pill is a finger high (${box?.height})`);
    }
    await pill(pet.name).focus();
    await page.keyboard.press("Enter");
    await eventually(async () => (await pill(pet.name).getAttribute("aria-checked")) === "true", { label: "the imp picked by the keyboard" });
    const serious = (await axeViolations(page, `${root}[role="radiogroup"][aria-label="Who moves"]`)).filter((violation) => ["serious", "critical"].includes(violation.impact));
    check(!serious.length, `axe finds nothing serious in Who moves (${serious.map((violation) => violation.id).join(", ")})`);
    await bothThemes("picked");

    // Four squares on, over open floor and still far from the goblin.
    const lit = new Set(pet.reachable);
    const tileAt = (square) => page.locator(`${root}[data-tile-x="${square.x}"][data-tile-y="${square.y}"]`).locator("visible=true").first();
    let target = null;
    for (const [dx, dy] of [[4, 0], [3, 1], [3, -1], [3, 0], [2, 1], [2, -1], [2, 0]]) {
      const square = { x: hero.x + dx, y: hero.y + dy };
      const open = lit.has(square.y * view.width + square.x) && (await tileAt(square).evaluate((node) => {
        const box = node.getBoundingClientRect();
        return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === node;
      }).catch(() => false));
      if (open) {
        target = square;
        break;
      }
    }
    check(Boolean(target), "a lit square for the imp that a finger can reach");
    // Every transition the figure runs from here on, so the slide is seen
    // however short it is.
    await figure.evaluate((node) => {
      window.petSlides = [];
      node.addEventListener("transitionrun", (event) => {
        if (event.target === node) window.petSlides.push(...node.getAnimations().map((animation) => animation.transitionProperty ?? animation.animationName));
      });
    });
    const at = async () => {
      const now = await board();
      const token = now.tokens.find((entry) => entry.id === pet.tokenId);
      return token.x === target.x && token.y === target.y;
    };
    await t.tap(tileAt(target));
    await upTo(at, 600);
    if (!(await at())) {
      await t.tap(tileAt(target));
    }
    await eventually(at, { label: `the imp at (${target.x},${target.y})` });
    await eventually(() => page.evaluate(() => window.petSlides.includes("transform")), { label: "the imp's figure sliding there" });
    const after = await board();
    const stayed = after.tokens.find((token) => token.id === after.myTokenId);
    check(stayed.x === hero.x && stayed.y === hero.y && after.budgetLeft === view.budgetLeft, "the warlock has not moved, nor spent any of her walk");
    await bothThemes("flown");

    // Its own name, from her card.
    await openPanelTab(t, "party");
    const menu = page.getByRole("button", { name: `Options for ${table.hero}` }).locator("visible=true").first();
    await eventually(() => menu.count(), { label: "her card's menu" });
    await t.tap(menu);
    const item = page.getByRole("menuitem", { name: `Rename ${pet.name}` }).locator("visible=true").first();
    await upTo(() => item.count(), 5_000);
    check((await item.count()) > 0, `her card offers "Rename ${pet.name}"`);
    await untilStill(page);
    await t.shot("rename-menu");
    await t.tap(item);
    const name = page.getByRole("textbox", { name: "Its name" });
    await eventually(() => name.count(), { label: "the name asked for" });
    await name.fill("Ledger");
    await bothThemes("rename");
    await name.press("Enter");
    await eventually(async () => (await board()).tokens.some((token) => token.id === pet.tokenId && token.name === "Ledger"), { label: "the figure named Ledger" });
    if (viewport === "phone") {
      await openPanelTab(t, "battle");
    }
    await eventually(() => page.locator(`${root}[data-token-id="${pet.tokenId}"][aria-label*="Ledger"]`).locator("visible=true").count(), { label: "Ledger on the board with no reload" });
    await untilStill(page);
    await t.shot("named");
  },
};

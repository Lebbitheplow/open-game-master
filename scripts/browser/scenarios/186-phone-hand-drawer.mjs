// A fight on a phone's Table tab left the chronicle 72 px: the Hand took the
// rest, so a played card's answer stayed unseen. The desk's Hand is out on a
// first visit, folds into one strip after a card and opens again from all of
// it, and stays out for a reader who is customizing it when the card's beat
// ends. The board's dock keeps its cards.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const HAND = 'section[aria-label="Your hand"]';

const scenario = {
  name: "phone-hand-drawer",
  viewports: ["phone"],
  async run(t) {
    const { page, root, ids } = t;
    const tableTab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true });
    const openDesk = async () => {
      await t.open(`/campaigns/${ids.campaignId}`);
      // The fight opens on the board; open it, wait for its Hand, then leave
      // for the desk.
      await openPanelTab(t, "battle");
      await eventually(
        () => page.locator(`${root}.board-hand-dock .hand`).count(),
        { timeoutMs: 30_000, label: "the fight's board and its Hand" },
      );
      await eventually(() => tableTab.count(), { timeoutMs: 15_000, label: "the Table tab" });
      await t.tap(tableTab);
    };
    await openDesk();

    const hand = page.locator(`${root}.session-compose-hand ${HAND}`).first();
    const head = hand.locator(".hand-head").first();
    const fold = hand.locator(".hand-fold").first();
    const cards = page.locator(`${root}.session-compose-hand .hand-fan .hand-card`).locator("visible=true");
    const story = page.locator(`${root}.cine-chat > .session-transcript`).first();
    const field = page.locator(`${root}[data-tour="composer-input"] textarea`).locator("visible=true").first();
    const bar = page.locator(`${root}nav.cine-bottombar`).locator("visible=true").first();
    const name = hand.locator(".hand-label");
    const pips = hand.locator(".hand-pip[data-cost]");

    const stripHeight = () => head.evaluate((node) => node.getBoundingClientRect().height);
    const checkStripText = async (where) => {
      const words = await name.evaluate((node) => ({ width: node.clientWidth, scroll: node.scrollWidth }));
      check(words.width > 40 && words.scroll <= words.width + 1, `the name is whole at ${where} (${words.width} px wide, ${words.scroll} px of words)`);
      const boxes = await pips.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { left, right } = node.getBoundingClientRect();
          return { left, right };
        }),
      );
      check(boxes.length === 3, `three pips sit on the strip at ${where} (${boxes.length})`);
      const gaps = boxes.slice(1).map((box, index) => box.left - boxes[index].right);
      check(gaps.every((gap) => gap < 12), `the pips sit together at ${where} (${gaps.map((gap) => Math.round(gap)).join(", ")} px)`);
    };
    const tapStrip = async () => {
      const box = await head.boundingBox();
      check(box, "the strip has a box to touch");
      const at = { x: box.x + 12, y: box.y + box.height / 2 };
      if (t.touch) await page.touchscreen.tap(at.x, at.y);
      else await page.mouse.click(at.x, at.y);
    };

    // A first visit has no saved fold, and the cards are out.
    await eventually(async () => (await cards.count()) >= 3, { timeoutMs: 30_000, label: "the cards out on a first visit" });
    check((await hand.getAttribute("data-folded")) === null, "a first visit does not start in the strip");
    const saved = await page.evaluate(() => localStorage.getItem("odm:hand-collapsed-table"));
    check(saved === null, `nothing is saved before the reader folds the Hand (${saved})`);
    await untilStill(page);
    await t.shot("table-first-visit");
    await t.tap(fold);
    await eventually(async () => (await hand.getAttribute("data-folded")) === "true", {
      timeoutMs: 15_000,
      label: "the Hand put away in its strip",
    });
    await untilStill(page);

    // (a) The strip leaves the chronicle room to be read.
    const strip = await stripHeight();
    check(strip >= 40 && strip <= 48, `the folded Hand is one strip of 40 to 48 px (${Math.round(strip)} px)`);
    check((await cards.count()) === 0, `no card is dealt while the drawer waits (${await cards.count()})`);
    const storyHeight = await story.evaluate((node) => node.getBoundingClientRect().height);
    check(storyHeight >= 200, `the chronicle keeps at least 200 px to be read (${Math.round(storyHeight)} px)`);
    await checkStripText("412 px");
    await t.shot("table-folded");

    // (b) The name lies over the button, so the touch has to pass through it.
    await tapStrip();
    await eventually(async () => (await fold.getAttribute("aria-expanded")) === "true", {
      timeoutMs: 15_000,
      label: "the strip opened from its left end",
    });
    await eventually(async () => (await cards.count()) >= 3, {
      timeoutMs: 15_000,
      label: "the cards dealt once the drawer opens",
    });
    check((await hand.getAttribute("data-folded")) === null, "the opened Hand leaves its strip");
    await untilStill(page);
    await t.shot("table-open");

    // (c) The board's dock is not the desk, so its own key keeps its cards.
    await t.tap(fold);
    await eventually(async () => (await hand.getAttribute("data-folded")) === "true", {
      timeoutMs: 15_000,
      label: "the Table drawer folded again",
    });
    const tableFold = await page.evaluate(() => localStorage.getItem("odm:hand-collapsed-table"));
    check(tableFold === "1", `the Table tab's fold is saved (${tableFold})`);
    await openPanelTab(t, "battle");
    const boardCards = page.locator(`${root}.board-hand-dock .hand-fan .hand-card`).locator("visible=true");
    await eventually(async () => (await boardCards.count()) >= 3, {
      timeoutMs: 30_000,
      label: "the cards dealt on the board's dock",
    });
    const tableFoldAfter = await page.evaluate(() => localStorage.getItem("odm:hand-collapsed-table"));
    check(tableFoldAfter === "1", `the Table tab stays folded while the board deals its cards (${tableFoldAfter})`);
    await untilStill(page);
    await t.shot("battle-dealt");

    // (d) The answer a card drew is read with the fan out of its way.
    await t.tap(tableTab);
    await eventually(async () => (await hand.getAttribute("data-folded")) === "true", {
      timeoutMs: 30_000,
      label: "the Table drawer back, still folded",
    });
    await tapStrip();
    await eventually(async () => (await cards.count()) >= 3, {
      timeoutMs: 15_000,
      label: "the cards back out in the desk",
    });
    const dodge = page.locator(`${root}.session-compose-hand .hand-card[data-card-id="basic:dodge"]`).locator("visible=true").first();
    const play = page.locator(`${root}.hand-aim`).getByRole("button", { name: "Dodge", exact: true });
    const playDodge = async () => {
      if (!(await dodge.count())) {
        // A full hand folds its basic actions into one group.
        const actions = page.locator(`${root}.session-compose-hand`).getByRole("button", { name: /^Actions:/ }).first();
        await eventually(() => actions.count(), { timeoutMs: 15_000, label: "the actions group in the hand" });
        await t.tap(actions);
      }
      await eventually(() => dodge.count(), { timeoutMs: 15_000, label: "the Dodge card in the hand" });
      await t.tap(dodge);
      await eventually(() => play.count(), { timeoutMs: 15_000, label: "the Dodge card raised in the aim bar" });
      await t.tap(play);
    };
    const posted = [];
    // Answered here so the world does not move.
    await page.route("**/actions", async (route) => {
      posted.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
    try {
      // Customizing the Hand while the card leaves is being at the Hand: it
      // stays out, and folds after the next card once that is closed.
      const customize = hand.getByRole("button", { name: "Customize your hand", exact: true });
      const arrange = page.getByRole("dialog", { name: "Customize your hand" });
      await playDodge();
      await eventually(() => posted.length === 1, { timeoutMs: 15_000, label: "the first card sent" });
      await t.tap(customize);
      await eventually(() => arrange.count(), { timeoutMs: 15_000, label: "the Hand's own settings open" });
      // The card's beat is 1240 ms and the fold's 420 (Hand.tsx).
      await page.waitForTimeout(2_500);
      check((await hand.getAttribute("data-folded")) === null, "the Hand does not fold while it is being customized");
      check((await arrange.count()) === 1, "the Hand's settings stay open past the card's beat");
      await t.shot("table-customizing");
      await page.keyboard.press("Escape");
      await eventually(async () => (await arrange.count()) === 0, { timeoutMs: 15_000, label: "the Hand's settings closed" });
      posted.length = 0;

      // A card sent waits for the GM and cannot be sent twice, and nobody
      // answers here: the table is opened afresh for the second.
      await openDesk();
      await eventually(async () => (await cards.count()) >= 3, { timeoutMs: 30_000, label: "the cards still out when the table is opened again" });
      await playDodge();
      await eventually(async () => (await hand.getAttribute("data-folded")) === "true", {
        timeoutMs: 20_000,
        label: "the drawer folding after the card",
      });
    } finally {
      await page.unroute("**/actions");
    }
    check(posted.length === 1, `one action was sent for the card (${posted.length})`);
    check(String(posted[0]?.content ?? "").includes("Dodge"), `the card played was Dodge (${String(posted[0]?.content ?? "").slice(0, 80)})`);
    check((await cards.count()) === 0, `the played card left with the fan (${await cards.count()})`);
    await untilStill(page);
    await t.shot("table-played-folded");

    // (e) The strip and the box fit the smallest phone.
    await page.setViewportSize({ width: 360, height: 640 });
    await untilStill(page);
    const smallStrip = await stripHeight();
    check(smallStrip >= 40 && smallStrip <= 48, `the strip keeps its height at 360 px (${Math.round(smallStrip)} px)`);
    await checkStripText("360 px");
    const spill = await head.evaluate((node) => node.scrollWidth - node.clientWidth);
    check(spill <= 1, `the strip does not run past its own edge at 360 px (${spill} px)`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(wide <= 1, `the folded table is not wider than the screen at 360 px (${wide} px)`);
    const box = await field.boundingBox();
    const tabs = await bar.boundingBox();
    check(box && tabs && box.y >= 0 && box.y + box.height <= tabs.y + 1, `the box is above the tab bar at 360 px (${JSON.stringify(box)}, the bar at ${tabs?.y})`);
    await t.shot("360-folded");

    // (f) The strip reads by night and by day.
    const passes = async (theme) => {
      await page.evaluate((mode) => {
        document.documentElement.dataset.theme = mode;
        document.documentElement.style.colorScheme = mode;
      }, theme);
      await untilStill(page);
      const faults = await axeViolations(page, `${root}.session-compose-hand .hand`);
      check(!faults.length, `the folded strip passes axe in the ${theme} theme: ${JSON.stringify(faults).slice(0, 500)}`);
      await t.shot(`strip-${theme}`);
    };
    await passes("dark");
    await passes("light");
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
      document.documentElement.style.colorScheme = "";
    });
  },
};

export default scenario;

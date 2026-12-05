// A player who joins a table already in play landed on the ways to a hero
// with nothing but the whole transcript to tell them what had happened. The
// gate now tells the story so far above those ways, from what the Story tab
// already keeps: the act that ended in its recap, the chapters of the act in
// play (the newest whole), and where the rest can be read. It scrolls inside
// the gate, by keyboard too, so the ways to a hero stay on screen.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "story-so-far",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    await t.open(`/campaigns/${ids.storySoFarTableId}`);

    const card = page.locator(`${root}[data-story-so-far]`).locator("visible=true").first();
    await eventually(() => card.count(), { timeoutMs: 30_000, label: "the story so far" });
    // textContent, not innerText: the heading is uppercased by CSS.
    const words = (await card.textContent()) ?? "";
    check(/The story so far/.test(words), `headed The story so far: ${words.slice(0, 120)}`);
    check(/Act I: The Dark Road/.test(words) && /paid the warden of Harrow Bridge in song/.test(words), "the act that ended is told by its recap");
    check(!/Nine Dark Lanterns/.test(words) && !/The Toll at Harrow Bridge/.test(words), "its chapters are not told a second time");
    check(/Chapter 3: The Chandler's Daughter/.test(words) && /The chandler admitted her daughter Wick took the last lit lantern north\./.test(words), "an earlier chapter of the act in play gets its line");
    check(!/The town had agreed not to speak of it/.test(words), "and not its whole summary");
    check(/Chapter 4: What the Fen Keeps/.test(words) && /three nights before she lit the last lantern for good/.test(words), "the newest chapter is told whole");
    check(/the sleeper under the water/.test(words) && !/\*the sleeper\*/.test(words), "without the emphasis marks the GM writes in");
    check(/Chapter 5 is being played now\. Every chapter stays in the Story tab\./.test(words), `it says where the story stands and where the rest is: ${words.slice(-120)}`);
    check(!/STORY-SECRET/.test((await page.locator("body").textContent()) ?? ""), "nothing of the GM's arc reaches the newcomer");

    const passages = await card.locator("[data-story-passage]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-story-passage")));
    check(passages.join(",") === "act,chapter,chapter", `one act and two chapters: ${passages.join(",")}`);

    // The ways to a hero are still on screen under the story.
    const routes = page.locator(`${root}[data-hero-routes]`).locator("visible=true").first();
    await eventually(async () => (await routes.count()) && (await routes.getAttribute("aria-busy")) === "false", { timeoutMs: 20_000, label: "the ways to a hero" });
    await untilStill(page);
    const place = await routes.locator("[data-hero-route]").first().evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom, height: window.innerHeight };
    });
    check(place.top >= 0 && place.top < place.height, `the first way to a hero is on screen (${Math.round(place.top)} of ${place.height})`);
    // And the last one can be reached and tapped: on a phone the story
    // pushed it under the bottom bar.
    const last = routes.locator("[data-hero-route]").last();
    await last.scrollIntoViewIfNeeded();
    await untilStill(page);
    const tappable = await last.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return Boolean(hit && element.contains(hit));
    });
    check(tappable, "the last way to a hero can be tapped");
    await card.scrollIntoViewIfNeeded();

    // The story scrolls inside the gate, and the keyboard scrolls it.
    const scroller = card.locator(".story-so-far-scroll");
    const size = await scroller.evaluate((element) => ({ scroll: element.scrollHeight, client: element.clientHeight, tab: element.tabIndex }));
    check(size.tab === 0, "the scrolling story takes keyboard focus");
    if (size.scroll > size.client + 1) {
      await scroller.focus();
      await page.keyboard.press("End");
      await eventually(() => scroller.evaluate((element) => element.scrollTop > 0), { label: "the story scrolled by keyboard" });
      await page.keyboard.press("Home");
      await eventually(() => scroller.evaluate((element) => element.scrollTop === 0), { label: "the story back at its start" });
      await scroller.evaluate((element) => element.blur());
    }
    if (viewport === "phone") {
      const width = await card.evaluate((element) => element.getBoundingClientRect().width);
      const viewportWidth = await page.evaluate(() => window.innerWidth);
      check(width <= viewportWidth, `the story fits a phone (${width} of ${viewportWidth})`);
    }

    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    for (const mode of ["dark", "light"]) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
      // Settled first: a fresh shot catches the theme and the reveals mid-fade.
      await untilStill(page);
      const found = await axeViolations(page, `${root}[data-story-so-far]`);
      check(!found.length, `axe on the story so far by ${mode === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
      await t.shot(`story-so-far-${mode === "dark" ? "night" : "day"}`);
    }
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
  },
};

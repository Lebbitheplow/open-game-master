// A guided tour stays as it is while the page behind it draws itself again.
// The two workshop pages gave the tour a new onClose on every render, and the
// tour's step effect listed it (src/components/ui/GuidedTour.tsx): each time
// the page drew, the step's prepare was broadcast again, its target scrolled
// back into view, the focus taken back to Next and the card laid again. Here
// the Encounters tour stands on the step that opens the editor, the page is
// made to draw three times (its address's query changes, which the page
// reads), and none of the three happens; then Escape still ends the tour, so
// the page's own onClose is the one that is called.
//
// Then the same tour once more, for three faults of the same card: a step
// whose target comes late (the editor a step opens is its own download) is
// scrolled to when it comes, and once; Enter on End the tour ends the tour
// where it went on to the next step; and the keyboard goes back to Help,
// which it was taken from.
import { check, eventually, sleep, upTo } from "../lib.mjs";

const TOUR = '[role="dialog"][aria-label="Guided tour"]';

export default {
  name: "tour-host-redraw",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Tour redraw ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const card = page.locator(TOUR);
    const stepOf = () => card.evaluateAll((cards) => cards[0]?.getAttribute("data-tour-step") ?? null);
    try {
      await t.open(`/workshop/${id}?system=encounters`);
      const help = page.locator(`${root}[data-tour="system-help"]`).locator("visible=true").first();
      await eventually(() => help.isVisible(), { timeoutMs: 30_000, label: "Help" });
      await help.click();
      const start = page.getByRole("dialog").getByRole("button", { name: "Tour Encounters", exact: true });
      await eventually(() => start.isVisible(), { timeoutMs: 10_000, label: "the Tour Encounters button" });
      await start.click();
      await eventually(() => card.count(), { timeoutMs: 15_000, label: "the Encounters tour opening" });

      // To the roster step, whose prepare opens the encounter editor.
      for (let guard = 0; guard < 20 && (await stepOf()) !== "picker"; guard += 1) {
        const was = await stepOf();
        await page.keyboard.press("ArrowRight");
        await upTo(async () => (await stepOf()) !== was, 1_000);
      }
      check((await stepOf()) === "picker", `the tour reached the roster step (at ${await stepOf()})`);
      // The step's own measurements run for 600 ms after it is reached.
      await sleep(1_500);

      // Counted from here: the prepare broadcast (src/lib/tours/prepare.ts),
      // a scroll into view, and a focus taken inside the tour's card.
      await page.evaluate(() => {
        const seen = { prepare: 0, scroll: 0, focus: 0 };
        window.__tourSeen = seen;
        window.addEventListener("odm-tour-prepare", () => (seen.prepare += 1));
        const scroll = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = function scrollIntoView(...args) {
          seen.scroll += 1;
          return scroll.apply(this, args);
        };
        const focus = HTMLElement.prototype.focus;
        HTMLElement.prototype.focus = function focusCounted(...args) {
          if (this.closest?.('[aria-label="Guided tour"]')) seen.focus += 1;
          return focus.apply(this, args);
        };
      });
      const seen = () => page.evaluate(() => ({ ...window.__tourSeen }));
      await sleep(1_500);
      check(JSON.stringify(await seen()) === JSON.stringify({ prepare: 0, scroll: 0, focus: 0 }), `the tour at rest did something: ${JSON.stringify(await seen())}`);

      // The page draws again, three times: its address's query changes.
      for (let turn = 0; turn < 3; turn += 1) {
        await page.evaluate((n) => window.history.replaceState(null, "", `${location.pathname}?system=encounters&redraw=${n}`), turn);
        await sleep(1_200);
      }
      check(/redraw=2/.test(page.url()), `the address changed (${page.url()})`);
      const after = await seen();
      check(after.prepare === 0, `the step's prepare was asked again ${after.prepare} time(s) as the page drew`);
      check(after.scroll === 0, `the step's target was scrolled into view again ${after.scroll} time(s) as the page drew`);
      check(after.focus === 0, `the focus was taken back to the card ${after.focus} time(s) as the page drew`);
      check((await stepOf()) === "picker", `the tour left its step (at ${await stepOf()})`);

      // The page's onClose, as it is now, is the one called.
      await page.keyboard.press("Escape");
      await eventually(async () => (await card.count()) === 0, { timeoutMs: 5_000, label: "Escape ending the tour" });

      // A target that comes late: the editor's parts answer to no name until
      // a second and a half after the step asked for them.
      await t.open(`/workshop/${id}?system=encounters`);
      await eventually(() => help.isVisible(), { timeoutMs: 30_000, label: "Help again" });
      await help.click();
      await eventually(() => start.isVisible(), { timeoutMs: 10_000, label: "the Tour Encounters button again" });
      await start.click();
      await eventually(() => card.count(), { timeoutMs: 15_000, label: "the Encounters tour opening again" });
      await page.evaluate(() => {
        const late = { until: Infinity, scrolled: 0 };
        window.__late = late;
        const all = Document.prototype.querySelectorAll;
        Document.prototype.querySelectorAll = function querySelectorAll(selector) {
          const card = all.call(document, '[aria-label="Guided tour"]')[0];
          const waits = card?.getAttribute("data-tour-step") === "picker" && performance.now() < late.until;
          return all.call(this, waits && selector.startsWith("[data-tour=") ? "[data-late-target]" : selector);
        };
        const scroll = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = function scrollIntoView(...args) {
          if (this.hasAttribute("data-tour") && all.call(document, '[data-tour-step="picker"]').length) late.scrolled += 1;
          return scroll.apply(this, args);
        };
      });
      for (let guard = 0; guard < 20 && (await stepOf()) !== "picker"; guard += 1) {
        const was = await stepOf();
        await page.keyboard.press("ArrowRight");
        await upTo(async () => (await stepOf()) !== was, 1_000);
      }
      check((await stepOf()) === "picker", `the tour reached the roster step again (at ${await stepOf()})`);
      await sleep(1_500);
      check((await page.evaluate(() => window.__late.scrolled)) === 0, "nothing to scroll to before the target is there");
      await page.evaluate(() => (window.__late.until = 0));
      await eventually(() => page.evaluate(() => window.__late.scrolled === 1), { timeoutMs: 3_000, label: "the late target scrolled to" });
      const spot = page.locator("[data-tour-spot]");
      await eventually(() => spot.evaluate((lit) => ((box) => box.bottom > 0 && box.top < window.innerHeight)(lit.getBoundingClientRect())), { timeoutMs: 3_000, label: "the light on it, on the screen" });
      await sleep(1_000);
      check((await page.evaluate(() => window.__late.scrolled)) === 1, "and it is scrolled to once");
      await page.keyboard.press("Escape");
      await eventually(async () => (await card.count()) === 0, { timeoutMs: 5_000, label: "Escape ending the second tour" });

      // Enter on End the tour, and the keyboard back on Help.
      await t.open(`/workshop/${id}?system=encounters`);
      await eventually(() => help.isVisible(), { timeoutMs: 30_000, label: "Help a third time" });
      await help.click();
      await eventually(() => start.isVisible(), { timeoutMs: 10_000, label: "the Tour Encounters button a third time" });
      await start.click();
      await eventually(() => card.count(), { timeoutMs: 15_000, label: "the Encounters tour opening a third time" });
      const held = () => page.evaluate(() => document.activeElement?.closest("[data-tour]")?.getAttribute("data-tour") ?? document.activeElement?.tagName);
      await eventually(() => card.evaluate((node) => node.contains(document.activeElement)), { timeoutMs: 5_000, label: "the card taking the keyboard" });
      await sleep(800);
      check(await card.evaluate((node) => node.contains(document.activeElement)), `the card keeps the keyboard once the Help window has gone (on ${await held()})`);
      await card.locator('button[aria-label="End the tour"]').focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await card.count()) === 0, { timeoutMs: 5_000, label: "Enter on End the tour ending it" });
      check(await upTo(async () => (await held()) === "system-help", 2_000), `the keyboard is back on Help (on ${await held()})`);
    } finally {
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

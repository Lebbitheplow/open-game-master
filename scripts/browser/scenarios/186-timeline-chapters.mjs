// The campaign's chapters on its world's Timeline. At a table, the World
// tab's Timeline ends with a band of the story's closed chapters, in the
// order they were played: each with its number and title, the day it closed
// on where one was recorded, and its act. A chapter's row opens its summary.
// "Open in Story" turns to the Story tab with that chapter open there.
// "Keep as an event" writes a draft event from the chapter's title and
// summary and opens it for editing; saved, the chapter reads "Kept as an
// event" and offers no second copy. A workshop's Timeline has no band.
//
// Date placing (src/lib/worldforge/chapter-dates.ts): the game master says
// once which year of the world the table clock's year is. The chapters that
// closed with the clock's moment on record then stand among the world's
// events at their year; the one closed before moments were kept stays in the
// band; a chapter kept then carries its year. Untied, all return to the band.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "timeline-chapters",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.chapterLineTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });

    await t.open(`/campaigns/${table.id}`);
    await openPanelTab(t, "world");
    const panel = page.locator(`${root}[data-world-at="table"]`).locator("visible=true").first();
    await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the World tab's panel" });
    await t.tap(panel.locator('[data-tour="world-view-timeline"]').first());

    const band = panel.locator('[data-testid="timeline-chapters"]').first();
    await eventually(() => band.isVisible().catch(() => false), { timeoutMs: 30_000, label: "the chapters under the world's events" });
    const rows = band.locator("li[data-chapter]");
    await eventually(async () => (await rows.count()) === 3, { label: "three closed chapters" });
    const words = await rows.evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""));
    check(/Day 2 of Harvestmoon, dusk/.test(words[0]) && /1\. The Salt Gate/.test(words[0]) && /Act I(?!I)/.test(words[0]), `the first chapter with its day and act: ${words[0]}`);
    check(/2\. Low Water/.test(words[1]) && !/Harvestmoon/.test(words[1]), `the second, closed with no day, shows none: ${words[1]}`);
    check(/Day 9 of Harvestmoon, midnight/.test(words[2]) && /3\. The Warden's Ledger/.test(words[2]) && /Act II/.test(words[2]), `the third in the second act: ${words[2]}`);
    check(!/\b4\./.test(words.join(" ")), "the chapter still being played is not listed");
    // The band comes after the world's events.
    const order = await panel.evaluate((node) => {
      const line = node.querySelector('ol[aria-label="Timeline"]');
      const chapters = node.querySelector('[data-testid="timeline-chapters"]');
      return Boolean(line && chapters && line.compareDocumentPosition(chapters) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    check(order, "the chapters stand after the world's events");
    check(/The Salt Gate is raised/.test(await panel.getByRole("list", { name: "Timeline" }).innerText()), "the world's own event is still on the line");

    // A row opens its chapter's summary in place.
    const third = rows.nth(2);
    await third.scrollIntoViewIfNeeded();
    const opener = third.locator("button[aria-expanded]").first();
    check((await opener.getAttribute("aria-expanded")) === "false" && !/harbourmaster of Brinehold/.test(await third.innerText()), "a chapter's summary starts closed");
    await t.tap(opener);
    await eventually(async () => /harbourmaster of Brinehold/.test(await third.innerText()), { label: "the third chapter's summary" });
    check((await opener.getAttribute("aria-expanded")) === "true", "the row says it is open");
    await untilStill(page);
    const fits = await band.evaluate((node) => node.scrollWidth <= node.clientWidth + 1);
    check(fits, "the band fits its column");
    await t.shot("chapters");

    // "Open in Story" turns to the Story tab's chapters with that chapter
    // open, in view and holding the keyboard's place.
    const second = rows.nth(1);
    await second.scrollIntoViewIfNeeded();
    check((await rows.locator('[data-testid="timeline-open-chapter"]').count()) === 3, "every chapter on the Timeline can be opened in Story");
    await t.tap(second.locator('[data-testid="timeline-open-chapter"]'));
    const cards = page.locator(`${root}li[data-chapter]:has(> button[aria-expanded])`).locator("visible=true");
    const cardOf = (index) => page.locator(`${root}li[data-chapter="${index}"]:has(> button[aria-expanded])`).locator("visible=true").first();
    await eventually(async () => (await cardOf(2).count()) === 1 && (await panel.count()) === 0, { timeoutMs: 30_000, label: "the Story tab's chapters in place of the World tab" });
    const asked = cardOf(2);
    await eventually(async () => /walked it to the drowned chapel/.test(await asked.innerText()), { label: "the asked chapter's summary, open" });
    check((await asked.locator("> button[aria-expanded]").getAttribute("aria-expanded")) === "true", "the asked chapter says it is open");
    check((await cards.count()) === 3 && (await page.locator(`${root}li[data-chapter] > button[aria-expanded="true"]`).locator("visible=true").count()) === 1, "and it is the only chapter opened");
    check(!/harbourmaster of Brinehold|raised the gate alone/.test(await cards.evaluateAll((nodes) => nodes.map((node) => node.textContent).join(" "))), "the other chapters stay closed");
    await untilStill(page);
    const seen = await asked.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + 12);
      return { inView: box.top >= 0 && box.top < window.innerHeight - 40, onTop: Boolean(top && node.contains(top)), held: node.contains(document.activeElement) && document.activeElement?.getAttribute("aria-expanded") === "true" };
    });
    check(seen.inView && seen.onTop, `the asked chapter is in view, under nothing: ${JSON.stringify(seen)}`);
    check(seen.held, "the keyboard is on the chapter's own button");
    await t.shot("opened-in-story");

    // The ask is taken once: the Story tab opened again shows its list.
    await openPanelTab(t, "world");
    await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the World tab again" });
    await eventually(() => band.isVisible().catch(() => false), { timeoutMs: 30_000, label: "still on its Timeline" });
    await openPanelTab(t, "story");
    await eventually(async () => (await cards.count()) === 3, { timeoutMs: 30_000, label: "the Story tab's chapters again" });
    check((await page.locator(`${root}li[data-chapter] > button[aria-expanded="true"]`).locator("visible=true").count()) === 0, "a later visit to the Story tab opens no chapter");
    await openPanelTab(t, "world");
    await eventually(() => band.isVisible().catch(() => false), { timeoutMs: 30_000, label: "the Timeline's chapters again" });
    await eventually(async () => (await rows.count()) === 3, { label: "the three chapters again" });

    // Keep the first chapter: a draft event, open for editing.
    const first = rows.nth(0);
    await first.scrollIntoViewIfNeeded();
    await t.tap(first.getByRole("button", { name: "Keep as an event" }));
    const title = panel.getByRole("textbox", { name: "What happened", exact: true }).locator("visible=true").first();
    await eventually(() => title.isVisible().catch(() => false), { timeoutMs: 20_000, label: "the kept event open for editing" });
    check((await title.inputValue()) === "The Salt Gate", `titled from the chapter: ${await title.inputValue()}`);
    const body = panel.getByRole("textbox", { name: "What happened, in full" }).locator("visible=true").first();
    check(/raised the gate alone/.test(await body.inputValue()), "its text is the chapter's summary");
    check((await panel.getByRole("radio", { name: "draft" }).first().getAttribute("aria-checked")) === "true", "and it is a draft");
    await untilStill(page);
    await t.shot("kept-open");
    const doc = async () => (await (await api.get(`${campaign}/world`)).json()).doc;
    const stored = (await doc()).events.find((event) => event.title === "The Salt Gate");
    check(Boolean(stored) && stored.canon === "draft" && Boolean(stored.fromChapter), `the draft is saved with the chapter it came from: ${JSON.stringify(stored)}`);

    // The game master edits and saves it; the chapter is kept once.
    await title.fill("The Salt Gate holds");
    await t.tap(panel.getByRole("button", { name: "Save event" }).first());
    const line = panel.getByRole("list", { name: "Timeline" });
    await eventually(async () => /The Salt Gate holds/.test(await line.innerText()), { timeoutMs: 20_000, label: "the kept event on the line" });
    check(/draft/i.test(await line.locator("li", { hasText: "The Salt Gate holds" }).first().innerText()), "marked as a draft there");
    await eventually(() => first.getByRole("button", { name: "Kept as an event" }).count(), { label: "the chapter reads as kept" });
    check((await first.getByRole("button", { name: "Keep as an event" }).count()) === 0, "with no second copy on offer");
    check((await rows.nth(1).getByRole("button", { name: "Keep as an event" }).count()) === 1, "the other chapters can still be kept");
    const after = (await doc()).events.filter((event) => event.fromChapter === stored.fromChapter);
    check(after.length === 1 && after[0].title === "The Salt Gate holds", `one event for the chapter, as edited: ${JSON.stringify(after)}`);
    await first.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("kept");

    // "Kept as an event" opens that event again.
    await t.tap(first.getByRole("button", { name: "Kept as an event" }));
    await eventually(async () => (await title.isVisible().catch(() => false)) && (await title.inputValue()) === "The Salt Gate holds", { label: "the kept event open again" });
    await t.tap(panel.getByRole("button", { name: "Cancel" }).first());

    // Left as it was found for the next run of this viewport's table.
    const now = await doc();
    const cleared = await api.patch(`${campaign}/world`, { data: { events: now.events.filter((event) => !event.fromChapter) } });
    check(cleared.ok(), `the kept event taken off again (${cleared.status()})`);

    // ---- Date placing ----
    await t.open(`/campaigns/${table.id}`);
    await openPanelTab(t, "world");
    await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the World tab's panel again" });
    await t.tap(panel.locator('[data-tour="world-view-timeline"]').first());
    const tie = panel.locator('[data-testid="clock-years"]').first();
    await eventually(() => tie.isVisible().catch(() => false), { timeoutMs: 30_000, label: "the line that says the clock is not tied" });
    check(/not tied to the world's years/.test(await tie.innerText()), `untied to start with: ${await tie.innerText()}`);
    await eventually(async () => (await rows.count()) === 3, { label: "every chapter in the band while untied" });
    await t.tap(tie.getByRole("button", { name: "Tie the clock to a calendar" }));
    const form = panel.locator('[data-testid="clock-years-form"]').first();
    await eventually(() => form.isVisible().catch(() => false), { label: "the form that ties the clock" });
    check(/Which year of the world is year 2 on the table's clock\?/.test(await form.innerText()), `it asks about the clock's year now: ${await form.innerText()}`);
    check((await form.getByRole("button", { name: "Save" }).isDisabled()), "nothing to save before a year is typed");
    await form.getByRole("spinbutton", { name: "Year in the world's calendar" }).fill("216");
    await untilStill(page);
    await t.shot("tie-form");
    await t.tap(form.getByRole("button", { name: "Save" }));
    await eventually(async () => /Year 2 on the table's clock is 216 RT/.test(await tie.innerText().catch(() => "")), { timeoutMs: 20_000, label: "the sentence that says how the clock reads" });

    // Chapters 1 and 3 stand on the line at 215 and 216; chapter 2 has no
    // moment on record and keeps the band.
    const onLine = line.locator("li[data-chapter]");
    await eventually(async () => (await onLine.count()) === 2, { label: "two chapters among the world's events" });
    const lineWords = (await line.locator(":scope > li").evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""))).map((text) => text.replace(/\s+/g, " "));
    const at = (pattern) => lineWords.findIndex((text) => pattern.test(text));
    check(lineWords.length === 4, `four rows on the line: ${JSON.stringify(lineWords)}`);
    check(at(/212 RT.*The Salt Gate is raised/) === 0 && at(/215 RT.*The gate's keys change hands/) === 1 && at(/215 RT.*1\. The Salt Gate/) === 2 && at(/216 RT.*3\. The Warden's Ledger/) === 3, `in the order of their years, a chapter after its own year's event: ${JSON.stringify(lineWords)}`);
    check(/Day 2 of Harvestmoon, dusk/.test(lineWords[2]) && /Act I(?!I)/.test(lineWords[2]), `a chapter on the line keeps its day and act: ${lineWords[2]}`);
    await eventually(async () => (await rows.count()) === 1, { label: "one chapter left in the band" });
    check(/2\. Low Water/.test(await rows.first().innerText()), "the chapter with no moment on record");
    check(/no place among the world's years/.test(await band.innerText()), "and the band says why it is there");
    const lineFits = await line.evaluate((node) => node.scrollWidth <= node.clientWidth + 1);
    check(lineFits, "the line fits its column");
    await line.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("dated");

    // A chapter on the line opens its summary, and is kept under its year.
    const ledger = onLine.nth(1);
    await ledger.scrollIntoViewIfNeeded();
    await t.tap(ledger.locator("button[aria-expanded]").first());
    await eventually(async () => /harbourmaster of Brinehold/.test(await ledger.innerText()), { label: "the summary of a chapter on the line" });
    await t.tap(ledger.getByRole("button", { name: "Keep as an event" }));
    await eventually(() => title.isVisible().catch(() => false), { timeoutMs: 20_000, label: "the dated chapter's event open for editing" });
    check((await title.inputValue()) === "The Warden's Ledger", `titled from the chapter: ${await title.inputValue()}`);
    check((await panel.getByRole("spinbutton", { name: "Year", exact: true }).locator("visible=true").first().inputValue()) === "216", "and dated with the chapter's year");
    const keptDated = (await doc()).events.find((event) => event.title === "The Warden's Ledger");
    check(keptDated?.when?.yearNum === 216 && keptDated.when.calendarId === "cal_tides" && keptDated.canon === "draft", `saved under its year: ${JSON.stringify(keptDated)}`);
    await t.tap(panel.getByRole("button", { name: "Cancel" }).first());
    // Its event now stands for it on the line, and the chapter reads as kept
    // in the band.
    await eventually(async () => (await onLine.count()) === 1 && (await rows.count()) === 2, { label: "the kept chapter back in the band" });
    check((await rows.nth(1).getByRole("button", { name: "Kept as an event" }).count()) === 1, "where it reads as kept");
    check(/216 RT/.test(await line.locator("li", { hasText: "The Warden's Ledger" }).first().innerText()), "its event on the line at 216 RT");

    // Untied, every chapter returns to the band.
    await tie.scrollIntoViewIfNeeded();
    await t.tap(tie.getByRole("button", { name: "Change" }));
    await eventually(() => form.isVisible().catch(() => false), { label: "the form again" });
    check((await form.getByRole("spinbutton", { name: "Year in the world's calendar" }).inputValue()) === "216", "holding what was said");
    await t.tap(form.getByRole("button", { name: "Untie the clock" }));
    await eventually(async () => (await onLine.count()) === 0 && (await rows.count()) === 3, { timeoutMs: 20_000, label: "every chapter back in the band" });
    check(/not tied to the world's years/.test(await tie.innerText()), "and the line says the clock is untied");

    // Left as it was found for the next run of this viewport's table.
    const untied = await api.delete(`${campaign}/world/clock-years`);
    check(untied.ok(), `the clock untied (${untied.status()})`);
    const last = await doc();
    const swept = await api.patch(`${campaign}/world`, { data: { events: last.events.filter((event) => !event.fromChapter) } });
    check(swept.ok(), `the dated event taken off again (${swept.status()})`);

    // A workshop has no chapters, and its Timeline no band.
    const shop = await api.post(`${base}/api/workshops`, { data: { title: `Chapterless ${Date.now().toString(36)}`, description: "" } });
    check(shop.ok(), `a workshop to look at (${shop.status()})`);
    const shopId = (await shop.json()).workshop.id;
    try {
      await t.open(`/workshop/${shopId}?system=world&view=timeline`);
      await eventually(() => page.locator(`${root}[data-tour="world-new-event"]`).locator("visible=true").count(), { timeoutMs: 30_000, label: "the workshop's timeline" });
      check((await page.locator('[data-testid="timeline-chapters"]').count()) === 0, "a workshop's Timeline has no chapters");
      check((await page.locator('[data-testid="clock-years"]').count()) === 0, "and nothing about a table's clock");
    } finally {
      await api.delete(`${base}/api/workshops/${shopId}`).catch(() => {});
    }
  },
};

// A section heading too long for its panel. On the arc card of the narrow
// desktop panel, "Planned events (may never fire)" dropped under its icon
// and ran past the card's edge: the heading could neither shrink nor break
// (seen in the arc-run fixes' screenshots, and on the release before them).
// It now breaks onto a second line and stays beside its icon. Only this
// heading asks for that: the titles beside it, which fit, stay on one line.
//
// At the seed's Arc Card tables the lead opens the Story tab's arc card. The
// heading is measured as it is, and once more with the old rule put back by
// hand, so the pictures show both and the scenario cannot pass on a panel
// too wide to have had the fault.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const HEADING = "Planned events (may never fire)";
// The rule as it was: one line, whatever the panel's width.
const OLD_RULE = ".section-head-title { white-space: nowrap !important; max-width: none !important; min-width: auto !important; }";

export default {
  name: "arc-card-heading",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.arcCardTables[viewport];
    await t.open(`/campaigns/${table.id}`);
    await openPanelTab(t, "story");
    const toggle = page.getByRole("button", { name: /GM story arc/ }).locator("visible=true").first();
    await eventually(() => toggle.count(), { timeoutMs: 30_000, label: "the arc card" });
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await t.tap(toggle);
    }
    const heading = page.locator(`${root}.section-head-title`).filter({ hasText: HEADING }).locator("visible=true").first();
    await eventually(() => heading.count(), { timeoutMs: 30_000, label: "the planned events heading" });
    await heading.scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);

    // Where the heading, its icon and its row sit.
    const measure = () =>
      heading.evaluate((title) => {
        const row = title.closest(".section-head");
        const icon = row?.firstElementChild === title ? null : row?.firstElementChild;
        const rect = (element) => {
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
        };
        // The nearest box that clips or frames the row: the card.
        let card = row?.parentElement ?? null;
        while (card && card.parentElement && getComputedStyle(card).overflowX === "visible" && card.clientWidth === row.clientWidth) {
          card = card.parentElement;
        }
        return { title: rect(title), row: row ? rect(row) : null, icon: icon ? rect(icon) : null, card: card ? rect(card) : null, lines: Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight || "16")) };
      });
    const pastEdge = (at) => at.row && at.title.right > at.row.right + 1;
    const underIcon = (at) => at.icon && at.title.top >= at.icon.bottom - 1;

    // ---- as it was: the old rule, put back for the picture ----
    const style = await page.addStyleTag({ content: OLD_RULE });
    await untilStill(page).catch(() => undefined);
    const before = await measure();
    await t.shot("before");
    await style.evaluate((element) => element.remove());
    await untilStill(page).catch(() => undefined);

    // ---- as it is ----
    const after = await measure();
    await t.shot("after");
    check(!pastEdge(after), `the heading ends inside its row (${JSON.stringify(after)})`);
    check(!underIcon(after), `the heading stays beside its icon (${JSON.stringify(after)})`);
    check(after.card === null || after.title.right <= after.card.right + 1, `and inside the card (${JSON.stringify(after)})`);
    // The card's own title wears the same class in a row that sizes itself by
    // its words: given the same rule it broke at every space.
    const lines = await toggle.evaluate((button) => {
      const title = button.querySelector(".section-head-title");
      return title ? title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight) : 0;
    });
    check(lines > 0 && lines < 1.6, `the arc card's own title is still one line (${lines.toFixed(2)} lines)`);
    const text = ((await heading.textContent()) ?? "").trim();
    check(text === HEADING, `the heading reads whole (${text})`);
    if (viewport === "desktop") {
      // The narrow desktop panel is where it broke: with the old rule the
      // heading is under its icon or past the row's edge, so this scenario
      // measures a panel that had the fault.
      check(pastEdge(before) || underIcon(before), `with the old rule the heading overflows or drops under its icon here (${JSON.stringify(before)})`);
    }
  },
};

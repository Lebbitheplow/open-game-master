// The lore editor of a table's Story tab on a phone: every control a finger
// presses is 40 px or more each way (AGENTS.md, "a finger-sized target on
// phones"), none lies over another and nothing scrolls sideways.
// 202-world-link-phone reads the WorldForge views; the lore editor shares its
// picture and visibility buttons with an entry's editor there
// (src/app/workshop/lore/LoreFields.tsx), which were 40 px, while its own
// buttons (Write and Preview, who reads it, how it is dressed, the PDF) were
// 34, so the editor mixed the two sizes side by side.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const FINGER = 39.5;

const scenario = {
  name: "lore-editor-phone",
  viewports: ["phone"],
  async run(t) {
    const { page, root, ids } = t;
    await t.open(`/campaigns/${ids.quietId}`);
    await openPanelTab(t, "story");
    const facts = page.locator(`${root}[data-pill-group] button`).filter({ hasText: /^\s*Facts\s*$/ }).locator("visible=true").first();
    if (await facts.count()) await t.tap(facts);
    const add = page.getByRole("button", { name: /Add entry/ }).locator("visible=true").first();
    await eventually(() => add.count(), { timeoutMs: 30_000, label: "Add entry" });
    await add.scrollIntoViewIfNeeded();
    await t.tap(add);
    // "Some players" opens the players to choose from, so they are read too.
    const some = page.getByRole("button", { name: "Some players" }).locator("visible=true").first();
    await eventually(() => some.isVisible(), { label: "the lore editor" });
    await some.scrollIntoViewIfNeeded();
    await t.tap(some);
    await untilStill(page).catch(() => undefined);

    // The editor is the panel that holds the entry's text. A tick box is
    // pressed through its label, so the label is read in its place.
    const found = await some.evaluate((node) => {
      let editor = node.parentElement;
      while (editor && !(editor.classList.contains("panel") && editor.querySelector("textarea"))) editor = editor.parentElement;
      if (!editor) return null;
      const parts = [];
      const seen = new Set();
      for (const control of editor.querySelectorAll("button, a[href], input, select, textarea, summary, [role=radio], [role=tab], [role=switch]")) {
        const pressed = control.matches("input[type=checkbox], input[type=radio]") ? control.closest("label") ?? control : control;
        if (seen.has(pressed)) continue;
        seen.add(pressed);
        const box = pressed.getBoundingClientRect();
        if (box.width === 0 || box.height === 0 || getComputedStyle(pressed).visibility === "hidden") continue;
        const name = pressed.getAttribute("aria-label") || pressed.getAttribute("placeholder") || (pressed.textContent || "").trim().replace(/\s+/g, " ").slice(0, 50) || pressed.tagName;
        // A control that reaches past its face (.tap-reach, kit.css) is read
        // at its reach.
        const reach = getComputedStyle(pressed, "::after");
        const reaches = pressed.classList.contains("tap-reach") && reach.content !== "none";
        parts.push({
          name,
          w: reaches ? Math.max(box.width, parseFloat(reach.width) || 0) : box.width,
          h: reaches ? Math.max(box.height, parseFloat(reach.height) || 0) : box.height,
          left: box.left,
          top: box.top,
          right: box.right,
          bottom: box.bottom,
        });
      }
      return parts;
    });
    check(found !== null, "the lore editor's panel");
    for (const name of ["Write", "Preview", "Everyone", "Some players"]) check(found.some((part) => part.name === name), `the lore editor has ${name}`);
    const small = found.filter((part) => part.w < FINGER || part.h < FINGER).map((part) => `${part.name} ${Math.round(part.w * 10) / 10}x${Math.round(part.h * 10) / 10}`);
    check(small.length === 0, `the lore editor: every control is finger-sized (${small.join("; ")})`);
    const lying = [];
    for (const [index, one] of found.entries()) {
      for (const other of found.slice(index + 1)) {
        const over = Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1 && Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 1;
        if (over) lying.push(`${one.name} over ${other.name}`);
      }
    }
    check(lying.length === 0, `the lore editor: no control lies over another (${lying.join("; ")})`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(wide <= 1, `the lore editor: the page does not scroll sideways (${wide}px)`);
    await t.shot("lore-editor");
  },
};

export default scenario;

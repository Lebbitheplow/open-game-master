// Text size, Motion and Reading font (src/components/DisplayOptions.tsx), on
// the website and on the apps' own screens. None of it shows in a unit suite:
// the build turns pixel font sizes into rem (scripts/postcss-font-rem.mjs),
// Still rewrites the sheets' reduced-motion conditions as the page runs
// (src/lib/motion-still.ts), and the apps confine the game's sheet to its
// own root and redefine its font variables there. So, in Settings (the
// account page on the website, the shell's Settings in the apps):
//
// - the block is there under the themes, its controls named for a screen
//   reader, and axe finds nothing serious in it;
// - 150% grows the root and a font size written in pixels (`text-[11px]`)
//   with it, and six main screens still fit a phone's width;
// - Still stills what the device's reduced-motion setting stills (the d20's
//   tumble) and Match device brings it back;
// - Plain sets titles in the interface's own letters, and Book puts the
//   engraved face back;
// - the choices hold over a reload, from the first paint;
// - the theme panel at the table carries the same block.
import { axeViolations, check, eventually } from "../lib.mjs";

const KEYS = ["odm.ui-scale", "odm.lettering", "odm:effects"];

// What the page draws, measured on probes laid inside the game's root (where
// the apps confine the game sheet) or the body.
const measure = (page) => page.evaluate(() => {
  const host = document.querySelector(".game-root") ?? document.body;
  let probes = host.querySelector(":scope > [data-display-probe]");
  if (!probes) {
    probes = document.createElement("div");
    probes.dataset.displayProbe = "";
    probes.setAttribute("aria-hidden", "true");
    probes.style.cssText = "position:fixed;left:-9999px;top:0;";
    probes.innerHTML = '<span class="text-[11px]">a</span><span class="animate-d20-roll">b</span><span class="font-display">c</span><span class="font-sans">d</span>';
    host.append(probes);
  }
  const [small, die, display, sans] = probes.children;
  const first = (family) => family.split(",")[0].trim();
  return {
    root: parseFloat(getComputedStyle(document.documentElement).fontSize),
    small: parseFloat(getComputedStyle(small).fontSize),
    tumble: getComputedStyle(die).animationName,
    display: first(getComputedStyle(display).fontFamily),
    sans: first(getComputedStyle(sans).fontFamily),
    motion: document.documentElement.dataset.reducedMotion ?? "full",
    lettering: document.documentElement.dataset.lettering ?? "book",
  };
});

export default {
  name: "display-options",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, app } = t;
    const clear = () => page.evaluate((keys) => keys.forEach((key) => window.localStorage.removeItem(key)), KEYS).catch(() => undefined);
    await clear();

    const openSettings = async () => {
      if (app) await page.evaluate(() => window.odmShell.openSettings());
      else await t.open("/settings");
      const block = page.locator(".display-options").locator("visible=true").first();
      await eventually(() => block.count(), { timeoutMs: 30_000, label: "the display options in Settings" });
      return block;
    };
    let block = await openSettings();
    await block.scrollIntoViewIfNeeded();
    const size = block.getByRole("slider", { name: "Text size" });
    check(await size.count() === 1, "Text size is a slider named for a screen reader");
    check(await block.getByRole("group", { name: "Motion" }).count() === 1, "Motion is a named group");
    check(await block.getByRole("group", { name: "Reading font" }).count() === 1, "Reading font is a named group");
    const serious = (await axeViolations(page, ".display-options")).filter((violation) => ["serious", "critical"].includes(violation.impact));
    check(serious.length === 0, `axe: ${serious.map((violation) => `${violation.id} (${violation.help})`).join("; ")}`);

    const before = await measure(page);
    check(before.root === 16 && before.small === 12, `at 100% the root is 16px and text-[11px] is held to a readable 12px (${before.root}, ${before.small})`);
    check(before.tumble !== "none", `the d20 tumbles with motion on (${before.tumble})`);
    check(before.display !== before.sans, `Book sets titles in their own face (${before.display} against ${before.sans})`);

    // Text size: End takes the slider to its top, 150%.
    await size.focus();
    await page.keyboard.press("End");
    const big = await eventually(async () => {
      const now = await measure(page);
      return now.root === 24 ? now : null;
    }, { label: "the root at 150%" });
    check(big.small === 18, `a font size written in pixels follows Text size: text-[11px] at 150% is ${big.small}px, not 18px`);
    await t.shot("text-150");

    // Motion: Still stills what reduced motion stills, Match device restores it.
    await t.tap(block.getByRole("group", { name: "Motion" }).getByRole("button", { name: "Still", exact: true }));
    const still = await eventually(async () => {
      const now = await measure(page);
      return now.tumble === "none" ? now : null;
    }, { label: "the d20's tumble stilled" });
    check(still.motion === "reduce", `<html> is marked for reduced motion (${still.motion})`);

    // Reading font: Plain, the interface's letters in titles.
    await t.tap(block.getByRole("group", { name: "Reading font" }).getByRole("button", { name: "Plain", exact: true }));
    const plain = await eventually(async () => {
      const now = await measure(page);
      return now.display === now.sans ? now : null;
    }, { label: "titles in the plain face" });
    check(plain.lettering === "plain", `<html> is marked plain (${plain.lettering})`);
    await t.shot("still-plain");

    // The choices hold from the first paint of the next page.
    if (!app) {
      await page.reload();
      block = await openSettings();
      const kept = await measure(page);
      check(kept.root === 24 && kept.small === 18, `Text size held over a reload (${kept.root}, ${kept.small})`);
      check(kept.tumble === "none" && kept.motion === "reduce", `Still held over a reload (${kept.tumble}, ${kept.motion})`);
      check(kept.display === kept.sans, `Plain held over a reload (${kept.display})`);
    }

    // At 150% the main screens keep to the width of the screen: on a phone
    // the picture row in Settings, a section head's aside in the lobby and
    // the workshop's import button each ran off its edge.
    // The apps' home is their own screen, not the server's.
    for (const [label, url, ready] of [
      ...(app ? [] : [["home", "/", "main"]]),
      ["characters", "/characters", "main"],
      ["settings", "/settings", ".display-options"],
      ["lobby", `/campaigns/${ids.lobbyId}`, "[data-theme-button]"],
      ["workshop", "/workshop", "main"],
      ["table", `/campaigns/${ids.campaignId}`, ".hand-card"],
    ]) {
      await t.open(url);
      await eventually(() => page.locator(`${root}${ready}`).count(), { timeoutMs: 30_000, label: `the ${label} at 150%` });
      const width = await page.evaluate(() => ({ scroll: document.scrollingElement.scrollWidth, view: window.innerWidth }));
      check(width.scroll <= width.view + 1, `the ${label} at 150% is wider than the screen (${width.scroll} > ${width.view})`);
    }
    await t.shot("table-150");

    // The theme panel at the table carries the same block.
    await t.open(`/campaigns/${ids.lobbyId}`);
    const button = page.locator(`${root}[data-theme-button]`).locator("visible=true").first();
    await eventually(() => button.count(), { timeoutMs: 30_000, label: "the lobby's Theme button" });
    await t.tap(button);
    const panel = page.locator(".theme-panel").locator("visible=true");
    await eventually(() => panel.locator(".display-options").count(), { timeoutMs: 20_000, label: "the display options in the theme panel" });
    await t.tap(panel.getByRole("group", { name: "Motion" }).getByRole("button", { name: "Match device", exact: true }));
    await t.tap(panel.getByRole("group", { name: "Reading font" }).getByRole("button", { name: "Book", exact: true }));
    const back = await eventually(async () => {
      const now = await measure(page);
      return now.tumble !== "none" && now.display !== now.sans ? now : null;
    }, { label: "motion and the book face back from the panel" });
    check(back.motion === "full" && back.lettering === "book", `Match device and Book are laid (${back.motion}, ${back.lettering})`);
    await t.tap(panel.locator(".display-options").getByRole("button", { name: "Reset" }));
    await eventually(async () => (await measure(page)).root === 16, { label: "Reset back to 100%" });
    await page.keyboard.press("Escape");
    await clear();
  },
};

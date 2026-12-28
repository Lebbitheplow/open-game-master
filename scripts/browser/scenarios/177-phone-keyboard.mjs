// With a phone's keyboard up in a fight the message box, Send and the X-card
// lay under the tab bar, and the chronicle was 0 px tall, so a player wrote
// without seeing the words. The 4.5rem floor of issue 713 did not hold there:
// it stops under 560 px, the height of a phone on its side. A real keyboard
// cannot be raised here, so this does what it does to the page: the window
// loses its height while the box has the focus (layout.tsx asks for
// interactiveWidget "resizes-content"; the Android app shrinks its page the
// same way). The fight is the seed's on the hero's turn with an offer over the
// box; the quiet table has no Hand to give way.
import { check, eventually, sleep, untilStill } from "../lib.mjs";

// A phone's keyboard takes 250 to 330 px, while an address bar coming back
// takes about 56. 72 px is the floor issue 713 gave the chronicle (hand.css,
// 4.5rem), which a keyboard used to switch off, and the quiet table has room
// for more than one line.
const ADDRESS_BAR = 56;
const CHRONICLE_FLOOR = 72;
const QUIET_ROOM = 140;

export default {
  name: "phone-keyboard",
  viewports: ["phone"],
  async run(t) {
    const { page, root, ids } = t;
    // First and never filtered on visible: a hidden bar or a pane 0 px tall
    // is exactly what this measures, and a filtered locator would wait for it
    // instead of reading it.
    const pane = page.locator(`${root}.cine-chat > .session-transcript`).first();
    const well = page.locator(`${root}[data-tour="composer-input"]`).first();
    const box = well.locator("textarea").first();
    const send = well.getByRole("button", { name: "Send", exact: true }).first();
    const xCard = well.getByRole("button", { name: "Raise the X-card", exact: true }).first();
    const bar = page.locator(`${root}nav.cine-bottombar`).first();
    const controls = page.locator(`${root}.cine-header .session-controls`).first();
    const ask = page.locator(`${root}[data-ask-dock]`).first();
    const askButton = ask.locator(`button[data-tour="ask-dm"]`).first();
    const askField = ask.locator("textarea").first();

    const shown = (locator) => locator.evaluate((node) => node.checkVisibility());
    const onTop = (locator) =>
      locator.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        if (
          rect.width <= 0 ||
          rect.height <= 0 ||
          rect.left < -1 ||
          rect.top < -1 ||
          rect.right > window.innerWidth + 1 ||
          rect.bottom > window.innerHeight + 1
        ) {
          return false;
        }
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return Boolean(hit && (hit === node || node.contains(hit)));
      });
    const belowFold = () => pane.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
    const blur = () => page.evaluate(() => document.activeElement?.blur?.());
    const bars = async () => ({ bar: await shown(bar), controls: await shown(controls), ask: await shown(ask) });
    const atEnd = async (where) => {
      await eventually(async () => {
        const gap = await belowFold();
        if (gap > 1) throw new Error(`${Math.round(gap)} px below the fold`);
        return true;
      }, { timeoutMs: 10_000, label: `the newest line in view ${where}` });
    };
    const openTable = async (campaignId) => {
      await t.open(`/campaigns/${campaignId}`);
      const tab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true }).first();
      await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the Table tab" });
      await t.tap(tab);
      await eventually(async () => (await tab.getAttribute("aria-current")) === "page", {
        timeoutMs: 30_000,
        label: "the Table view",
      });
      await eventually(async () => (await pane.count()) > 0 && (await box.count()) > 0, {
        timeoutMs: 30_000,
        label: "the table's chronicle and box",
      });
      await untilStill(page);
    };

    try {
      await openTable(ids.campaignId);
      const sizes = [
        { width: 412, height: 892, keyboard: 300 },
        { width: 360, height: 740, keyboard: 270 },
        { width: 360, height: 640, keyboard: 260 },
      ];
      for (const size of sizes) {
        await page.setViewportSize({ width: size.width, height: size.height });
        for (const theme of ["dark", "light"]) {
          const where = `${size.width}x${size.height} in the ${theme} theme`;
          await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
          await blur();
          await untilStill(page);
          const resting = await bars();
          check(resting.bar && resting.controls && resting.ask, `the tab bar, controls and Ask are shown at rest at ${where} (shown: ${JSON.stringify(resting)})`);

          // The focus alone is no keyboard: the bar and the strips stay put.
          await t.tap(box);
          const active = await page.evaluate(() => document.activeElement?.tagName ?? "none");
          check(await box.evaluate((node) => node === document.activeElement), `the box takes the focus at ${where} (active element: ${active})`);
          const focused = await bars();
          check(focused.bar && focused.controls && focused.ask, `the focus alone leaves the tab bar, controls and Ask shown at ${where} (shown: ${JSON.stringify(focused)})`);

          // An address bar coming back is not a keyboard.
          await page.setViewportSize({ width: size.width, height: size.height - ADDRESS_BAR });
          await untilStill(page);
          const address = await bars();
          check(address.bar && address.controls && address.ask, `${ADDRESS_BAR} px less is an address bar, not a keyboard, at ${where} (shown: ${JSON.stringify(address)})`);

          // The keyboard: the bars stand down, the box, Send and the X-card
          // stay above it, and the newest line stays in view.
          await page.setViewportSize({ width: size.width, height: size.height - size.keyboard });
          await eventually(async () => {
            const visible = await shown(bar);
            if (visible) throw new Error("the tab bar is still shown");
            return true;
          }, { timeoutMs: 10_000, label: `the tab bar standing under the keyboard at ${where}` });
          await untilStill(page);
          const under = await bars();
          check(!under.bar && !under.controls && !under.ask, `the tab bar, controls and Ask stand down under the keyboard at ${where} (shown: ${JSON.stringify(under)})`);
          const places = { box: await box.boundingBox(), send: await send.boundingBox(), xCard: await xCard.boundingBox() };
          check(await onTop(box), `the box lies above the keyboard at ${where} (${JSON.stringify(places.box)})`);
          check(await onTop(send), `Send lies above the keyboard at ${where} (${JSON.stringify(places.send)})`);
          check(await onTop(xCard), `the X-card lies above the keyboard at ${where} (${JSON.stringify(places.xCard)})`);
          const paneHeight = await pane.evaluate((node) => node.getBoundingClientRect().height);
          check(paneHeight >= CHRONICLE_FLOOR, `the chronicle keeps ${CHRONICLE_FLOOR} px above the keyboard at ${where} (${Math.round(paneHeight)} px)`);
          await atEnd(`under the keyboard at ${where}`);
          await t.shot(`${size.width}x${size.height}-${theme}-keyboard`);

          // Android's back gesture closes the keyboard and leaves the box
          // focused: the window grows back and everything returns.
          await page.setViewportSize({ width: size.width, height: size.height });
          await eventually(async () => {
            const back = await bars();
            if (!back.bar || !back.controls || !back.ask) throw new Error(`shown: ${JSON.stringify(back)}`);
            return true;
          }, { timeoutMs: 10_000, label: `the tab bar, controls and Ask back at full height at ${where}` });
          await untilStill(page);
          const back = await bars();
          check(back.bar && back.controls && back.ask, `the tab bar, controls and Ask return at full height at ${where} (shown: ${JSON.stringify(back)})`);
          await atEnd(`at full height at ${where}`);
          if (size.width === 412 && size.height === 892) await t.shot(`${size.width}x${size.height}-${theme}`);
          await blur();
        }
      }

      // A window that lost its height some other way, with no keyboard: the
      // late blur reading must bring the bars back without a resize.
      await page.setViewportSize({ width: 412, height: 892 });
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await untilStill(page);
      await t.tap(box);
      await page.setViewportSize({ width: 412, height: 892 - 300 });
      await eventually(async () => {
        const visible = await shown(bar);
        if (visible) throw new Error("the tab bar is still shown");
        return true;
      }, { timeoutMs: 10_000, label: "the tab bar standing under the keyboard at 412x892 dark" });
      await untilStill(page);
      await blur();
      await eventually(async () => {
        const visible = await bars();
        if (!visible.bar || !visible.controls || !visible.ask) throw new Error(`shown: ${JSON.stringify(visible)}`);
        return true;
      }, { timeoutMs: 10_000, label: "the bars back after a blur without a resize at 412x892 dark" });
      await untilStill(page);
      const split = await bars();
      check(split.bar && split.controls && split.ask, `a window shorter with no keyboard leaves the tab bar, controls and Ask shown at 412x892 dark (shown: ${JSON.stringify(split)})`);

      // Direct adds a row over the box, the tallest arrangement: the keyboard
      // must still leave the box and its buttons above the tab bar.
      await page.setViewportSize({ width: 360, height: 640 });
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await blur();
      await untilStill(page);
      const modes = page.locator(`${root}[data-tour="composer-modes"]`).first();
      const direct = modes.getByRole("button", { name: "Direct", exact: true }).first();
      const doing = modes.getByRole("button", { name: "Do", exact: true }).first();
      await t.tap(direct);
      await untilStill(page);
      await t.tap(box);
      await page.setViewportSize({ width: 360, height: 640 - 260 });
      await eventually(async () => {
        const visible = await shown(bar);
        if (visible) throw new Error("the tab bar is still shown");
        return true;
      }, { timeoutMs: 10_000, label: "the tab bar standing under the keyboard in Direct at 360x640 dark" });
      await untilStill(page);
      const directPlaces = { box: await box.boundingBox(), send: await send.boundingBox(), xCard: await xCard.boundingBox() };
      check(await onTop(box), `the box lies above the keyboard in Direct at 360x640 dark (${JSON.stringify(directPlaces.box)})`);
      check(await onTop(send), `Send lies above the keyboard in Direct at 360x640 dark (${JSON.stringify(directPlaces.send)})`);
      check(await onTop(xCard), `the X-card lies above the keyboard in Direct at 360x640 dark (${JSON.stringify(directPlaces.xCard)})`);
      await page.setViewportSize({ width: 360, height: 640 });
      await untilStill(page);
      await blur();
      await t.tap(doing);

      // At rest, the 72 px chronicle has room for two whole lines of the story:
      // it shows two where it showed one, since 24 px under the newest line
      // were blank. The last text node's own paragraph gives its line, not the
      // larger wrapper; the last line's bottom is the range's last rectangle
      // plus half the line it does not fill, and the room is that bottom less
      // the pane's top. Two lines and no more than 0.5 px short of them.
      await page.setViewportSize({ width: 412, height: 892 });
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await blur();
      await untilStill(page);
      await eventually(async () => {
        const visible = await shown(bar);
        if (!visible) throw new Error("the tab bar is still hidden");
        return true;
      }, { timeoutMs: 10_000, label: "the fight's tab bar at rest at 412x892 dark" });
      const room = await pane.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let last = null;
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (text.nodeValue?.trim()) last = text;
        }
        if (!last) return { error: "the pane has no text" };
        const parent = last.parentElement;
        if (!parent) return { error: "the last text node has no parent" };
        const range = document.createRange();
        range.selectNodeContents(last);
        const rects = range.getClientRects();
        const lastRect = rects[rects.length - 1];
        if (!lastRect) return { error: "the last text node has no rectangle" };
        const paneBox = node.getBoundingClientRect();
        const line = Number.parseFloat(getComputedStyle(parent).lineHeight);
        const bottom = lastRect.bottom + (line - lastRect.height) / 2;
        return {
          room: bottom - paneBox.top,
          line,
          rectHeight: lastRect.height,
          paneTop: paneBox.top,
          clientHeight: node.clientHeight,
          text: (last.nodeValue ?? "").trim().slice(0, 80),
        };
      });
      check(
        !room.error && room.room >= room.line * 2 - 0.5,
        `the chronicle has room for two whole lines at rest in the fight at 412x892 dark (${JSON.stringify(room)})`,
      );

      // The quiet table has no Hand to give way: the box still keeps its room
      // above the keyboard, well past one line.
      await page.setViewportSize({ width: 360, height: 640 });
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await untilStill(page);
      await openTable(ids.quietId);
      await blur();
      await untilStill(page);
      await t.tap(box);
      const quietActive = await page.evaluate(() => document.activeElement?.tagName ?? "none");
      check(await box.evaluate((node) => node === document.activeElement), `the quiet table's box takes the focus at 360x640 dark (active element: ${quietActive})`);
      await page.setViewportSize({ width: 360, height: 640 - 260 });
      await eventually(async () => {
        const visible = await shown(bar);
        if (visible) throw new Error("the tab bar is still shown");
        return true;
      }, { timeoutMs: 10_000, label: "the quiet table's tab bar standing under the keyboard" });
      await untilStill(page);
      const quietPlaces = { box: await box.boundingBox(), send: await send.boundingBox() };
      check(await onTop(box), `the quiet table's box lies above the keyboard at 360x640 dark (${JSON.stringify(quietPlaces.box)})`);
      check(await onTop(send), `the quiet table's Send lies above the keyboard at 360x640 dark (${JSON.stringify(quietPlaces.send)})`);
      const quietPane = await pane.evaluate((node) => node.getBoundingClientRect().height);
      check(quietPane >= QUIET_ROOM, `the quiet table's chronicle keeps ${QUIET_ROOM} px above the keyboard at 360x640 dark (${Math.round(quietPane)} px)`);
      await t.shot("quiet-360x640-dark-keyboard");
      await page.setViewportSize({ width: 360, height: 640 });
      await eventually(async () => {
        const visible = await shown(bar);
        if (!visible) throw new Error("the tab bar is still hidden");
        return true;
      }, { timeoutMs: 10_000, label: "the quiet table's tab bar back at full height" });
      await untilStill(page);
      const quietBack = await shown(bar);
      check(quietBack, `the quiet table's tab bar returns at full height at 360x640 dark (shown: ${quietBack})`);

      // A keyboard raised by the Ask field is not the composer's keyboard:
      // the dock stays, and only the bar gives its room (187-phone-ask-panel
      // reads the question box itself). A field
      // hidden under its writer loses the focus, and with it the keyboard, so
      // the field must still hold the focus when the dock is read.
      await t.tap(askButton);
      await eventually(() => shown(askField), { timeoutMs: 10_000, label: "the Ask field open at 360x640 dark" });
      await askField.focus();
      await page.setViewportSize({ width: 360, height: 640 - 260 });
      await untilStill(page);
      await sleep(600);
      const asked = { field: await shown(askField), focused: await askField.evaluate((node) => node === document.activeElement), dock: await shown(askButton), bar: await shown(bar) };
      check(asked.field && asked.focused && asked.dock && !asked.bar, `the Ask field and its dock stay shown, and the tab bar stands down, while the Ask keyboard is up at 360x640 dark (shown: ${JSON.stringify(asked)})`);
      await blur();
      await page.setViewportSize({ width: 360, height: 640 });
      await untilStill(page);
      await t.tap(askButton);
    } finally {
      await page.setViewportSize({ width: 412, height: 892 }).catch(() => {});
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark")).catch(() => {});
    }
  },
};

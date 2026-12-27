// PR 1643 (arc run 2026-12-26, item 37): a short line can be said out of turn
// in a fight. "Louder, lass! It hates that!", said while another hero acted,
// was refused with "Use OOC for table talk", and table talk is not what the
// hero says.
//
// On somebody else's turn the box stays shut for a move and opens for Say,
// with a hint that says what it is and what it costs. A line posts and the
// whole table reads it; nothing of the fight changes and the GM is not woken
// (the table's storyteller is a stand-in that counts its calls: none). The
// box says its limit of 200 characters before the send, as it says every
// mode's, and holds a longer line; the route refuses one in plain words, and
// a move out of turn as before. A hero at 0 hit points cannot speak and is
// not offered it. Night and day, phone width, axe on the box. The rule is
// held by scripts/test-enforce-fight-aside.mjs.
import { request } from "playwright-core";
import { axeViolations, check, eventually, laidOutBox, sleep, standInNarrator, untilStill } from "../lib.mjs";

const HINT = "Not your turn: Wren Hale can still say a short line. It spends nothing.";
const SHUT = "Corin Vale's turn in combat... (OOC still open)";
const SHOUT = "Louder, lass! It hates that!";
// Exactly the limit, and one character past it.
const AT_LIMIT = `${"Hold the line. ".repeat(13)}Hold.`;
const OVER_LIMIT = `${AT_LIMIT}!`;

export default {
  name: "say-out-of-turn",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport } = t;
    const phone = viewport === "phone";
    const { aside, down } = ids.flowTables[viewport];
    check(AT_LIMIT.length === 200 && OVER_LIMIT.length === 201, `the scenario's lines are 200 and 201 characters (${AT_LIMIT.length}, ${OVER_LIMIT.length})`);
    const model = await standInNarrator();
    const playerApi = await request.newContext();
    const campaign = (table) => `${base}/api/campaigns/${table.id}`;
    const snapshot = async (table) => (await api.get(campaign(table))).json();
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    const box = page.locator(`${root}[data-tour="composer-input"] textarea`).locator("visible=true").first();
    const send = page.locator(`${root}[data-tour="composer-input"] button[aria-label="Send"]`).locator("visible=true").first();
    const mode = (kind) => page.locator(`${root}[data-tour="composer-modes"] button[data-mode="${kind}"]`).locator("visible=true").first();
    const sitDown = async (table) => {
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table" });
      // A phone opens a fight on the board; the box is on its Table tab.
      const tableTab = page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /^\s*Table\s*$/i }).locator("visible=true").first();
      if (await tableTab.count()) await t.tap(tableTab);
      await eventually(() => box.count(), { timeoutMs: 20_000, label: "the message box" });
      await page.getByText(/roll initiative/i).locator("visible=true").first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {});
      await untilStill(page);
    };
    // What the fight and the hero hold, to say nothing was spent.
    const held = async (table) => {
      const state = await snapshot(table);
      const wren = (state.sheets ?? []).find((sheet) => sheet.id === table.wren);
      return JSON.stringify({ acting: state.encounter?.acting, round: state.encounter?.round, turnIndex: state.encounter?.turnIndex, budget: state.encounter?.turnBudget ?? null, floor: state.campaign?.floor ?? state.floor ?? null, hp: wren?.currentHp, resources: wren?.resources, conditions: wren?.conditions, reaction: state.battleMap?.turnParts ?? null });
    };
    try {
      for (const table of [aside, down]) {
        const pointed = await api.patch(`${campaign(table)}/story-settings`, { data: { textProvider: "custom", customBaseUrl: model.url, customModel: "stand-in-narrator" } });
        check(pointed.ok(), `pointing ${table.title} at the stand-in answered ${pointed.status()}`);
      }
      check((await playerApi.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } })).ok(), "Corin's player signs in");

      await sitDown(aside);
      const before = await held(aside);

      // ---- a move waits for the turn; Say is open, and says what it is ----
      await t.tap(mode("do"));
      await eventually(async () => (await box.getAttribute("placeholder")) === SHUT, { label: "the box shut for a move off the turn" });
      check(await box.isDisabled(), "a move cannot be typed off the turn");
      await untilStill(page);
      await page.evaluate(() => {
        window.__boxMoves = [];
        const area = [...document.querySelectorAll('[data-tour="composer-input"] textarea')].find((node) => node.getClientRects().length);
        new MutationObserver(() => window.__boxMoves.push(area.getAnimations().map((animation) => animation.transitionProperty ?? animation.animationName ?? "animation"))).observe(area, { attributes: true, attributeFilter: ["disabled"] });
      });
      await t.tap(mode("say"));
      await eventually(async () => (await box.getAttribute("placeholder")) === HINT, { label: "Say open off the turn, with its hint" });
      check(await box.isEnabled(), "a line can be typed off the turn");
      check((await mode("say").getAttribute("data-on")) !== null, "Say is the mode shown as chosen");
      const opened = await page.evaluate(() => window.__boxMoves);
      check(opened.length >= 1 && opened.every((names) => names.includes("opacity")), `the box lights with a movement as Say opens it (${JSON.stringify(opened)})`);
      await untilStill(page);
      // The whole hint shows in the box: laid out at the box's own width and
      // type, it is no taller than the box.
      const hint = await box.evaluate((area) => {
        const style = getComputedStyle(area);
        const probe = document.createElement("div");
        for (const name of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "paddingLeft", "paddingRight", "paddingTop", "paddingBottom", "boxSizing"]) probe.style[name] = style[name];
        probe.style.cssText += `position:absolute;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;width:${area.clientWidth}px;`;
        probe.textContent = area.placeholder;
        document.body.append(probe);
        const needs = probe.offsetHeight;
        probe.remove();
        return { needs, has: area.clientHeight, wide: area.clientWidth };
      });
      check(hint.needs <= hint.has + 1, `the hint is not cut off in the box (${JSON.stringify(hint)})`);
      // Named for a screen reader: the box is described by its limit.
      const described = await box.evaluate((area) => document.getElementById(area.getAttribute("aria-describedby") ?? "")?.textContent ?? "");
      check(/Up to 200 characters\./.test(described), `the box says its limit to a screen reader (${described})`);
      for (const kind of ["do", "say", "ooc"]) {
        const size = await laidOutBox(mode(kind));
        check((size?.height ?? 0) >= (phone ? 40 : 28), `the ${kind} mode keeps a finger's size (${size?.height}px)`);
      }
      const night = await axeViolations(page, `${root}[data-tour="composer-input"]`);
      check(!night.length, `axe on the open box at night: ${JSON.stringify(night).slice(0, 400)}`);
      await t.shot("say-open-night");
      await setTheme("light");
      await untilStill(page);
      const day = await axeViolations(page, `${root}[data-tour="composer-input"]`);
      check(!day.length, `axe on the open box by day: ${JSON.stringify(day).slice(0, 400)}`);
      await t.shot("say-open-day");
      await setTheme("dark");
      await untilStill(page);

      // ---- the shout: posted, read by the table, nothing spent, no GM turn ----
      await box.fill(SHOUT);
      check(await send.isEnabled(), "the line can be sent");
      await t.tap(send);
      await eventually(() => page.getByText(SHOUT).locator("visible=true").count(), { timeoutMs: 20_000, label: "the line on the table" });
      await eventually(async () => (await box.inputValue()) === "", { label: "the box emptied by the send" });
      // Once in quotation marks wherever it is read: the chronicle beside the
      // board sets a line in its own, and showed the stored pair inside them.
      check((await page.getByText(`“"${SHOUT}`).count()) === 0, "the line is not set in two pairs of quotation marks");
      const seen = await (await playerApi.get(`${campaign(aside)}/messages?limit=5`)).json();
      const line = (seen.messages ?? []).find((message) => message.content.includes(SHOUT));
      check(line?.characterId === aside.wren && line.authorType === "player", "the other player reads it as Wren's line");
      check(line?.intent?.aside === true, "marked as said out of turn");
      // Time is the check: a turn woken by the line would have called the stand-in by now.
      await sleep(3_000);
      check(model.state.asked === 0, `no GM turn began for it (${model.state.asked} calls to the storyteller)`);
      const after = await snapshot(aside);
      check(after.dmStatus === "idle", `the GM stays asleep (${after.dmStatus})`);
      check((await held(aside)) === before, `nothing of the fight or the hero changed (${before} -> ${await held(aside)})`);
      check((await box.getAttribute("placeholder")) === HINT, "Say stays open for another line");
      await t.shot("said");

      // ---- the limit: said before the send, held in the box, refused by the route ----
      await box.fill(AT_LIMIT);
      const count = page.locator(`${root}p`).filter({ hasText: /200\s*\/\s*200/ }).locator("visible=true");
      await eventually(() => count.count(), { label: "the count once the line nears its limit" });
      check((await box.getAttribute("aria-invalid")) === null && (await send.isEnabled()), "a line of 200 characters can be sent");
      await box.fill(OVER_LIMIT);
      const over = page.getByText("1 over the limit: shorten it to send.").locator("visible=true");
      await eventually(() => over.count(), { label: "the box saying the line is over its limit" });
      check((await box.getAttribute("aria-invalid")) === "true", "the box is marked invalid for a screen reader");
      check(await send.isDisabled(), "a line over the limit is held, not sent");
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the note does not push the page sideways");
      await untilStill(page);
      await t.shot("over-limit-night");
      await setTheme("light");
      await untilStill(page);
      const overDay = await axeViolations(page, `${root}[data-tour="composer-input"]`);
      check(!overDay.length, `axe on the over-limit box by day: ${JSON.stringify(overDay).slice(0, 400)}`);
      await t.shot("over-limit-day");
      await setTheme("dark");
      await box.fill(AT_LIMIT);
      await eventually(() => send.isEnabled(), { label: "Send open again at the limit" });
      await t.tap(send);
      await eventually(() => page.getByText(AT_LIMIT).locator("visible=true").count(), { timeoutMs: 20_000, label: "the 200 character line on the table" });
      const long = await api.post(`${campaign(aside)}/actions`, { data: { content: "word ".repeat(50), kind: "say" } });
      check(long.status() === 409, `the route refuses a longer line (${long.status()})`);
      const longWords = (await long.json()).error ?? "";
      check(/^A line said out of turn is a short one: up to 200 characters, and this one has 249\. Shorten it, or say the rest on Wren Hale's turn\.$/.test(longWords), `in plain words (${longWords})`);
      const move = await api.post(`${campaign(aside)}/actions`, { data: { content: "Wren charges the goblin.", kind: "do" } });
      check(move.status() === 409, `the route refuses a move out of turn (${move.status()})`);
      const moveWords = (await move.json()).error ?? "";
      check(moveWords === "It is Corin Vale's turn in the initiative order. Use OOC for table talk.", `in plain words (${moveWords})`);
      check(model.state.asked === 0 && (await held(aside)) === before, "and still nothing is spent and no GM turn began");

      // ---- a hero at 0 hit points cannot speak, and is not offered it ----
      await sitDown(down);
      await t.tap(mode("say"));
      await eventually(async () => (await box.getAttribute("placeholder")) === SHUT, { label: "Say shut for a hero who is down" });
      check(await box.isDisabled(), "a hero at 0 hit points is not offered a line");
      const mute = await api.post(`${campaign(down)}/actions`, { data: { content: SHOUT, kind: "say" } });
      check(mute.status() === 409, `the route refuses a line from a hero who is down (${mute.status()})`);
      const muteWords = (await mute.json()).error ?? "";
      check(muteWords === "Wren Hale is at 0 HP and cannot speak. Use OOC for table talk.", `in plain words (${muteWords})`);
      await t.tap(mode("ooc"));
      await eventually(() => box.isEnabled(), { label: "table talk still open to them" });
      await t.shot("down");
      check(model.state.asked === 0, "no GM turn began at either table");
    } finally {
      for (const table of [aside, down]) {
        await api.patch(`${campaign(table)}/story-settings`, { data: { textProvider: "none" } }).catch(() => undefined);
      }
      await playerApi.dispose();
      model.close();
    }
  },
};

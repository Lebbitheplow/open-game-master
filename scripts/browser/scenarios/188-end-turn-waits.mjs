// PR 1643 (arc run 2026-12-26, item 11): End turn waits while the GM is still
// answering the player's own move. A Fire Bolt card was owed the GM's next
// reply; the player pressed End turn while that reply was reading it, the
// server took it, and the round was lost.
//
// The table's storyteller is a stand-in the scenario holds in the middle of
// its reply (lib.mjs standInNarrator). While it is held, each End turn control
// waits and says why in the same words: the board's corner button, and where
// the board is not beside the Hand, the round's banner and the Hand's End
// turn card. The line is a polite status a screen reader hears, fades in,
// fits a phone, and reads by night and by day. When the narration lands the
// controls open again by themselves. A reply the lead stops (or that fails)
// leaves nothing on its way: End turn is open though the move was never
// answered, and it passes the turn. The rule itself is held by
// scripts/test-enforce-end-turn-waits.mjs.
import { axeViolations, check, eventually, laidOutBox, openPanelTab, standInNarrator, untilStill } from "../lib.mjs";

const WAITING = "The GM is still answering your last move. You can end your turn once that is told.";
const RULE = "Your turn ends when you press End turn or say so, or by itself once your action, bonus action and movement are all used.";
const PASSAGE = "The goblin shifts its grip on the knife and watches for an opening.";

export default {
  name: "end-turn-waits",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport } = t;
    const phone = viewport === "phone";
    const table = ids.flowTables[viewport].wait;
    const campaign = `${base}/api/campaigns/${table.id}`;
    const model = await standInNarrator({ passage: PASSAGE });
    const snapshot = async () => (await api.get(campaign)).json();
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    try {
      const pointed = await api.patch(`${campaign}/story-settings`, { data: { textProvider: "custom", customBaseUrl: model.url, customModel: "stand-in-narrator" } });
      check(pointed.ok(), `pointing the table at the stand-in answered ${pointed.status()}`);

      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table" });

      // The two views of a fight: the board with the Hand beside it, where the
      // board's own End turn is the one End turn, and the story with the Hand
      // in the desk, where the banner and the Hand's card carry it.
      const stageToggle = page.locator(`${root}[data-tour="header-stage"]`).locator("visible=true").first();
      const showBoard = async () => {
        if (phone) {
          await openPanelTab(t, "battle");
        } else if ((await stageToggle.getAttribute("aria-pressed")) !== "true") {
          await t.tap(stageToggle);
        }
        await eventually(() => boardEnd.count(), { timeoutMs: 20_000, label: "the board's End turn" });
        // The fight's opening card lies over the board for a moment each time it is shown.
        await page.getByText(/roll initiative/i).locator("visible=true").first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {});
        await untilStill(page);
      };
      const showStory = async () => {
        if (phone) {
          await t.tap(page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /^\s*Table\s*$/i }).first());
        } else if ((await stageToggle.getAttribute("aria-pressed")) === "true") {
          await t.tap(stageToggle);
        }
        await eventually(() => bannerEnd.count(), { timeoutMs: 20_000, label: "the banner's End turn" });
        await untilStill(page);
      };
      const boardEnd = page.locator(`${root}.board-endturn button`).filter({ hasText: /^\s*End turn\s*$/ }).locator("visible=true");
      const boardNote = page.locator(`${root}.board-endturn [role="status"]`).filter({ hasText: WAITING }).locator("visible=true");
      const banner = page.locator(`${root}.session-banner`).filter({ hasText: /Round \d+/ }).locator("visible=true");
      const bannerEnd = banner.locator("button").filter({ hasText: /^\s*End turn\s*$/ });
      const bannerNote = banner.locator('[role="status"]').filter({ hasText: WAITING }).locator("visible=true");
      const hand = page.locator(`${root}section[aria-label="Your hand"]`).locator("visible=true");
      const endCard = page.locator(`${root}.hand-card[data-card-id="basic:end-turn"]`).locator("visible=true");
      const cardHeld = () => endCard.first().evaluate((node) => (node.closest("[aria-disabled]") ?? node.querySelector("[aria-disabled]"))?.getAttribute("aria-disabled") === "true");
      const cardName = () => endCard.first().evaluate((node) => (node.closest("[aria-label]") ?? node.querySelector("[aria-label]"))?.getAttribute("aria-label") ?? "");

      // Each waiting line that arrives is caught as it mounts, with the
      // animations it starts on: by the time a check runs the fade is over.
      const watchControls = () => page.evaluate((line) => {
        window.__waitingNotes = [];
        window.__endTurnMoves = [];
        new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (!(node instanceof Element)) continue;
              const notes = [node, ...node.querySelectorAll('[role="status"]')].filter((entry) => entry.matches('[role="status"]') && (entry.textContent ?? "").includes(line));
              for (const note of notes) {
                // One mounted where it is not drawn (the view not on screen) starts nothing.
                if (!note.getClientRects().length) continue;
                window.__waitingNotes.push(note.getAnimations().map((animation) => animation.animationName ?? "transition"));
              }
            }
          }
          // An End turn control that starts or stops waiting: what moves on it.
          for (const record of records) {
            const control = record.type === "attributes" && record.target instanceof Element ? record.target : null;
            if (!control || !control.getClientRects().length) continue;
            const endTurn = control.matches('[data-card-id="basic:end-turn"]') || (control.matches("button") && /^\s*end turn\s*$/i.test(control.textContent ?? ""));
            if (!endTurn) continue;
            const moving = control.getAnimations().map((animation) => animation.transitionProperty ?? animation.animationName ?? "animation");
            window.__endTurnMoves.push({ waits: control.matches(':disabled, [aria-disabled="true"]'), moving });
          }
        }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "aria-disabled"] });
      }, WAITING);
      await watchControls();
      const controlMoves = () => page.evaluate(() => window.__endTurnMoves.splice(0));

      // ---- before any move: open, with the rule as its hint ----
      await showBoard();
      check(await boardEnd.first().isEnabled(), "the board's End turn is open before any move");
      check((await boardEnd.first().getAttribute("title")) === RULE, `the board's End turn says when a turn ends (${await boardEnd.first().getAttribute("title")})`);
      check((await boardEnd.first().getAttribute("aria-busy")) === null, "an open End turn is not marked busy");
      check((await boardNote.count()) === 0, "no waiting line before any move");

      // ---- the move, and the reply held open ----
      model.hold();
      const moved = await api.post(`${campaign}/actions`, { data: { content: "Wren circles left, shield high, watching the goblin's knife hand.", kind: "do" } });
      check(moved.ok(), `Wren's move answered ${moved.status()}`);
      await eventually(() => model.waiting(), { timeoutMs: 30_000, label: "the GM's reply held open by the stand-in" });

      const waitingChecks = async (label, button, note) => {
        await eventually(() => note.count(), { timeoutMs: 20_000, label: `${label}: the waiting line` });
        check(await button.first().isDisabled(), `${label}: End turn waits and cannot be pressed`);
        check((await button.first().getAttribute("aria-busy")) === "true", `${label}: the waiting End turn is marked busy for a screen reader`);
        check(/^\s*End turn\s*$/.test((await button.first().textContent()) ?? ""), `${label}: the control keeps its name (${await button.first().textContent()})`);
        check((await note.first().getAttribute("aria-live")) === "polite", `${label}: the line is said politely to a screen reader`);
        await untilStill(page);
        const box = await laidOutBox(button.first());
        check((box?.height ?? 0) >= (phone ? 40 : 24), `${label}: the control keeps a finger's size (${box?.height}px)`);
        // The whole line shows: inside the window, and not cut by its own box.
        const fit = await note.first().evaluate((node) => {
          const rect = node.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, cut: node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1, wide: window.innerWidth, tall: window.innerHeight };
        });
        check(fit.left >= 0 && fit.right <= fit.wide + 1 && fit.top >= 0 && fit.bottom <= fit.tall + 1 && !fit.cut, `${label}: the whole line shows (${JSON.stringify(fit)})`);
        check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: the line does not push the page sideways`);
      };
      // The line's ink against the plate it is written on. The board's plate
      // lies over the map's picture, which axe cannot measure through, so the
      // two colours are read and compared here (WCAG's contrast ratio, the
      // plate laid over white where it is not opaque: the worst case).
      const inkContrast = (note) =>
        note.first().evaluate((node) => {
          const parse = (value) => (value.match(/[\d.]+/g) ?? []).map(Number);
          const luminance = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, at) => sum + v * [0.2126, 0.7152, 0.0722][at], 0);
          let plate = null;
          for (let at = node; at && !plate; at = at.parentElement) {
            const [r, g, b, a = 1] = parse(getComputedStyle(at).backgroundColor);
            if (a > 0.5) plate = [r, g, b].map((v) => v * a + 255 * (1 - a));
          }
          if (!plate) return null;
          const [ink, ground] = [luminance(parse(getComputedStyle(node).color)), luminance(plate)];
          return (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05);
        });
      const bothThemes = async (label, scope, shot, note) => {
        const night = await axeViolations(page, scope);
        check(!night.length, `axe on ${label} at night: ${JSON.stringify(night).slice(0, 400)}`);
        const nightInk = await inkContrast(note);
        check(nightInk === null || nightInk >= 4.5, `${label}: the line reads on its plate at night (contrast ${nightInk?.toFixed(2)})`);
        await t.shot(`${shot}-night`);
        await setTheme("light");
        await untilStill(page);
        const day = await axeViolations(page, scope);
        check(!day.length, `axe on ${label} by day: ${JSON.stringify(day).slice(0, 400)}`);
        const dayInk = await inkContrast(note);
        check(dayInk === null || dayInk >= 4.5, `${label}: the line reads on its plate by day (contrast ${dayInk?.toFixed(2)})`);
        await t.shot(`${shot}-day`);
        await setTheme("dark");
        await untilStill(page);
      };

      await waitingChecks("the board", boardEnd, boardNote);
      const arrived = await page.evaluate(() => window.__waitingNotes);
      // The app's screens carry the same keyframes under a prefix of their own.
      check(arrived.length >= 1 && arrived.every((names) => names.some((name) => name.endsWith("fade-up"))), `the waiting line fades in as it arrives (${JSON.stringify(arrived)})`);
      const dimmed = await controlMoves();
      check(dimmed.some((move) => move.waits) && dimmed.filter((move) => move.waits).every((move) => move.moving.length), `an End turn that starts waiting dims with a movement (${JSON.stringify(dimmed)})`);
      await bothThemes("the board's waiting End turn", `${root}.board-endturn`, "board-waiting", boardNote);

      // The server holds the same rule for a screen that does not know it.
      const refused = await api.post(`${campaign}/encounter/end-turn`);
      check(refused.status() === 409, `the route refuses End turn while the reply runs (${refused.status()})`);
      check((await refused.json()).error === "The GM is still answering Wren Hale's last move: end the turn once that is told.", "and says why in plain words");

      await showStory();
      await waitingChecks("the banner", bannerEnd, bannerNote);
      check((await bannerEnd.first().getAttribute("title")) === RULE, "the banner's End turn says when a turn ends");
      await eventually(() => endCard.count(), { timeoutMs: 20_000, label: "the Hand's End turn card" });
      check(await cardHeld(), "the Hand's End turn card is held back");
      check((await cardName()).includes(WAITING), `the held card's name says why for a screen reader (${await cardName()})`);
      // A card held back still takes a press, which tells the reason.
      // (aria-disabled, so the press is made without waiting for "enabled").
      await (t.touch && t.app ? endCard.first().tap({ force: true }) : endCard.first().click({ force: true }));
      await eventually(async () => (await hand.first().innerText()).replace(/\s+/g, " ").includes(WAITING), { timeoutMs: 10_000, label: "the Hand saying why its End turn waits" });
      const playable = await page.locator(`${root}.hand-card:not([data-card-id="basic:end-turn"])`).locator("visible=true").evaluateAll((cards) => cards.filter((card) => !(card.closest("[aria-disabled]") ?? card.querySelector("[aria-disabled]"))).length);
      check(playable >= 1, `the rest of the Hand plays on while End turn waits (${playable} cards open)`);
      await bothThemes("the banner's waiting End turn", `${root}.session-banner`, "banner-waiting", bannerNote);
      check((await snapshot()).encounter?.acting?.id === table.wren, "the turn is still Wren's");

      // A phone's round strip is one row, its order cut short: the waiting
      // line under it is read whole at every phone width, beside buttons as
      // long as the reader's language makes them.
      if (phone) {
        const strip = page.locator(`${root}.session-banner[data-tone="blood"]`).locator("visible=true").first();
        const line = strip.locator('.session-banner-body > [role="status"]').first();
        const speak = (locale) =>
          page.evaluate((value) => {
            window.localStorage.setItem("odm.locale", value);
            document.cookie = `odm_locale=${value}; path=/; max-age=3600; SameSite=Lax`;
          }, locale);
        try {
          // The app keeps its page between screens, and its language with it.
          for (const locale of t.app ? ["en"] : ["de", "es", "fr", "ru", "tr", "zh", "en"]) {
            if (!t.app) {
              await speak(locale);
              await t.open(`/campaigns/${table.id}`);
              await eventually(() => page.locator(`${root}nav.cine-bottombar button`).count(), { timeoutMs: 30_000, label: `the tabs in ${locale}` });
              await t.tap(page.locator(`${root}nav.cine-bottombar button`).first());
            }
            await eventually(() => line.count(), { timeoutMs: 20_000, label: `the waiting line in ${locale}` });
            for (const [width, height] of [[360, 640], [375, 667], [393, 852], [412, 892]]) {
              await page.setViewportSize({ width, height });
              await untilStill(page);
              const seen = await strip.evaluate((node) => {
                const box = (one) => {
                  const { left, right, top, bottom, width: wide, height: tall } = one.getBoundingClientRect();
                  return { left, right, top, bottom, wide, tall };
                };
                const note = node.querySelector('.session-banner-body > [role="status"]');
                return {
                  strip: box(node),
                  note: { ...box(note), cut: note.scrollWidth > note.clientWidth + 1 || note.scrollHeight > note.clientHeight + 1, lines: Math.round(note.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(note).lineHeight)) },
                  buttons: [...node.querySelectorAll(".session-banner-actions button")].map(box),
                };
              });
              const where = `${width} px in ${locale}`;
              check(!seen.note.cut && seen.note.left >= seen.strip.left && seen.note.right <= seen.strip.right + 0.5 && seen.note.bottom <= seen.strip.bottom + 0.5, `the waiting line is whole inside its strip at ${where} (${JSON.stringify(seen)})`);
              check(seen.note.lines <= 3, `the waiting line keeps to three lines at ${where} (${seen.note.lines})`);
              check(seen.buttons.length >= 1 && seen.buttons.every((one) => one.tall >= 39.5 && one.right <= seen.strip.right + 0.5 && one.bottom <= seen.note.top + 0.5), `the strip's buttons keep a finger's size and lie clear of the line at ${where} (${JSON.stringify(seen.buttons)})`);
              if (width === 360) await t.shot(`banner-360-${locale}`);
            }
          }
        } finally {
          await page.setViewportSize({ width: 412, height: 892 });
        }
        // The page was loaded afresh for each language, its watcher with it.
        if (!t.app) await watchControls();
      }

      // ---- the narration lands: the controls open again by themselves ----
      await controlMoves();
      model.release();
      await eventually(() => page.getByText(PASSAGE).locator("visible=true").count(), { timeoutMs: 60_000, label: "the GM's narration on the table" });
      await eventually(async () => (await bannerNote.count()) === 0 && (await bannerEnd.first().isEnabled()), { timeoutMs: 30_000, label: "the banner's End turn open again once the narration landed" });
      check((await bannerEnd.first().getAttribute("aria-busy")) === null, "the banner's End turn is no longer busy");
      check(!(await cardHeld()), "the Hand's End turn card is open again");
      const opened = await controlMoves();
      check(opened.some((move) => !move.waits) && opened.filter((move) => !move.waits).every((move) => move.moving.length), `an End turn that opens again does so with a movement (${JSON.stringify(opened)})`);
      await showBoard();
      check((await boardNote.count()) === 0 && (await boardEnd.first().isEnabled()), "the board's End turn is open again");
      await t.shot("answered");

      // ---- a reply that is stopped locks nobody in ----
      model.hold();
      const again = await api.post(`${campaign}/actions`, { data: { content: "Wren feints high and steps in behind her shield.", kind: "do" } });
      check(again.ok(), `Wren's second move answered ${again.status()}`);
      await eventually(() => model.waiting(), { timeoutMs: 30_000, label: "the second reply held open" });
      await eventually(() => boardNote.count(), { timeoutMs: 20_000, label: "the board waiting on the second reply" });
      const job = (await snapshot()).dmJob;
      check(Boolean(job?.id), "the GM's turn is running");
      const stopped = await api.post(`${campaign}/dm-turn/stop`, { data: { jobId: job.id } });
      check(stopped.ok(), `the lead's Stop answered ${stopped.status()}`);
      await eventually(async () => (await snapshot()).dmStatus === "idle", { timeoutMs: 30_000, label: "the GM's turn stopped" });
      await eventually(async () => (await boardNote.count()) === 0 && (await boardEnd.first().isEnabled()), { timeoutMs: 20_000, label: "End turn open once nothing is being answered" });
      check((await page.getByText("Wren feints high and steps in behind her shield.").count()) > 0, "though the move was never answered");
      await t.tap(boardEnd.first());
      await eventually(async () => (await snapshot()).encounter?.acting?.id === table.corin, { timeoutMs: 20_000, label: "the turn passing to Corin" });
      await eventually(async () => (await boardEnd.count()) === 0, { timeoutMs: 20_000, label: "no End turn left on screen off the turn" });
      await t.shot("passed");
    } finally {
      await api.patch(`${campaign}/story-settings`, { data: { textProvider: "none" } }).catch(() => undefined);
      model.close();
    }
  },
};

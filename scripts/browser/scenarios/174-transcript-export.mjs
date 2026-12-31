// The voice transcript and the story export (notes and recordings wave, X1).
// The lead of a table that talks in the voice room opens Story > Transcript:
// the session in play opens first, the story around a line unfolds under
// it, a search finds a line from the session before and opens it there, the
// lead corrects a misheard line and names an unlabelled voice for a whole
// session. Export from the transcript opens one dialog for that session:
// every format, a checklist all ticked, the GM's copy offered and the
// players' chosen; the file downloads and holds the session's words and
// none of the secrets. A player reads the same transcript and cannot change
// another's line or take the GM's copy. At a table with a written recap, the
// whole story's export offers Session recaps, and a player's file holds the
// party's recap and their own part only.
import { request } from "playwright-core";
import { axeViolations, check, eventually, laidOutBox, openPanelTab, untilStill } from "../lib.mjs";

// The day theme, returning the theme the page had so it can be put back.
async function dayTheme(page) {
  const was = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  return was;
}

export default {
  name: "transcript-export",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.transcriptTables[viewport];
    const playerApi = await request.newContext();
    try {
      const signed = await playerApi.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the player's sign-in answered ${signed.status()}`);

      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
      await openPanelTab(t, "story");
      const tab = page.locator(`${root}button.session-subtab`).filter({ hasText: /^\s*Transcript\s*$/ }).locator("visible=true").first();
      await eventually(() => tab.count(), { timeoutMs: 30_000, label: "Story > Transcript" });
      await t.tap(tab);

      // The session in play opens first, with who spoke and how much.
      const line = (pattern) => page.locator(`${root}li[data-line-id]`).filter({ hasText: pattern }).locator("visible=true").first();
      await eventually(() => line(/silver blade/).count(), { timeoutMs: 30_000, label: "session 2's lines" });
      check((await line(/Who rings a bell/).count()) === 0, "only the open session's lines are shown");
      const panelText = (await page.locator(`${root}ol[aria-label="Session 2"]`).locator("..").textContent()) ?? "";
      check(/Speaker\s*2/.test(panelText) && /Mira Holt\s*1/.test(panelText), `the speakers and their counts: ${panelText.slice(0, 200)}`);
      await untilStill(page);
      await t.shot("transcript");
      const night = await axeViolations(page, `${root}li[data-line-id]`);
      check(!night.length, `a transcript line passes axe at night (${night.map((violation) => violation.id).join(", ")})`);
      const theme = await dayTheme(page);
      await untilStill(page);
      await t.shot("transcript-day");
      const day = await axeViolations(page, `${root}li[data-line-id]`);
      check(!day.length, `a transcript line passes axe in the day theme (${day.map((violation) => violation.id).join(", ")})`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

      // The story around a line unfolds under it, and moves as it does.
      await t.tap(line(/silver blade/).getByRole("button", { name: "Show the story at this moment" }));
      const moment = line(/silver blade/).locator('div[aria-label="The story at this moment"]');
      await eventually(() => moment.count(), { label: "the story at this moment" });
      await eventually(async () => /rope cut clean/.test((await moment.textContent()) ?? ""), { label: "the narration told before the line" });
      // Its entrance may have run by the time its words are found (the app's
      // screens on a busy machine): what it is drawn with says it moves in,
      // as session-recaps reads its card.
      const moving = await moment.evaluate((element) => element.getAnimations().length > 0 || getComputedStyle(element).animationName !== "none");
      check(moving, "the story at this moment animates in");
      await t.shot("story-moment");

      // A search reaches the session before; its line opens that session.
      const search = page.locator(`${root}input[type="search"]`).locator("visible=true").first();
      await search.fill("midnight");
      const found = line(/Who rings a bell at midnight/);
      await eventually(() => found.count(), { label: "the search across sessions" });
      await t.tap(found.getByRole("button", { name: "Session 1" }));
      await eventually(async () => (await line(/Nobody honest/).count()) > 0 && (await search.inputValue()) === "", { label: "session 1 opened at the line" });

      // The lead corrects a misheard line.
      // Held by its id: while the editor is open the row's words sit in a
      // textarea, which the app's screens do not count as the row's text.
      const wrenId = await line(/Nobody honest/).getAttribute("data-line-id");
      const wren = page.locator(`${root}li[data-line-id="${wrenId}"]`).locator("visible=true").first();
      await t.tap(wren.getByRole("button", { name: "Correct this line" }));
      const editor = wren.locator("textarea");
      await eventually(() => editor.count(), { label: "the line's editor" });
      await editor.fill("Nobody honest. I climb the bell tower to look.");
      await t.tap(wren.getByRole("button", { name: "Save" }));
      await eventually(async () => /climb the bell tower/.test((await line(/Nobody honest/).textContent()) ?? "") && /corrected/.test((await line(/Nobody honest/).textContent()) ?? ""), {
        label: "the corrected line, marked corrected",
      });

      // Session 2's unlabelled voice is named once for the whole session.
      const sessionPick = page.locator(`${root}button[aria-label="Which session"]`).locator("visible=true").first();
      await t.tap(sessionPick);
      await t.tap(page.getByRole("menuitemradio", { name: /Session 2, in play/ }).first());
      await eventually(() => line(/silver knife/).count(), { label: "session 2 again" });
      await t.tap(page.locator(`${root}button[aria-pressed]`).filter({ hasText: /^Speaker/ }).locator("visible=true").first());
      const rename = page.getByRole("group", { name: "Rename a speaker" }).locator("visible=true").first();
      await eventually(() => rename.count(), { label: "the rename form" });
      await untilStill(page);
      await t.shot("rename");
      await t.tap(rename.getByRole("button", { name: "Rename" }));
      await eventually(async () => !/Speaker/.test((await line(/silver knife/).textContent()) ?? ""), { label: "the voice named across the session" });

      // Export this session: one dialog, every format, all ticked.
      await t.tap(page.locator(`${root}button`).filter({ hasText: /^\s*Export\s*$/ }).locator("visible=true").first());
      const dialog = page.getByRole("dialog").filter({ hasText: "Export session 2" }).locator("visible=true").first();
      await eventually(() => dialog.getByRole("checkbox").count(), { label: "the export dialog's checklist" });
      const boxes = dialog.getByRole("checkbox");
      const states = await boxes.evaluateAll((items) => items.map((item) => item.getAttribute("aria-checked")));
      check(states.length >= 2 && states.every((state) => state === "true"), `every section starts ticked: ${states}`);
      check((await dialog.getByRole("radio", { name: /Players' copy/ }).count()) === 1, "the lead is offered the GM's copy beside the players'");
      check(/Voice transcript/.test((await dialog.textContent()) ?? ""), "the voice transcript is a section");
      for (const box of await boxes.all()) {
        const size = await laidOutBox(box);
        check(size && size.height >= 40, `a checklist row is a finger's height (${size?.height})`);
      }
      await untilStill(page);
      await t.shot("export-dialog");
      const dialogAxe = await axeViolations(page, '[role="dialog"]');
      check(!dialogAxe.length, `the export dialog passes axe (${dialogAxe.map((violation) => violation.id).join(", ")})`);
      const dialogTheme = await dayTheme(page);
      await untilStill(page);
      await t.shot("export-dialog-day");
      const dayAxe = await axeViolations(page, '[role="dialog"]');
      check(!dayAxe.length, `the export dialog passes axe in the day theme (${dayAxe.map((violation) => violation.id).join(", ")})`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), dialogTheme);

      await t.tap(dialog.getByRole("radio", { name: /Markdown/ }));
      if (!t.app) {
        const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), t.tap(dialog.getByRole("button", { name: /^Export$/ }))]);
        check(/session_2\.md$/.test(download.suggestedFilename()), `the file names the session (${download.suggestedFilename()})`);
        const { readFileSync } = await import("node:fs");
        const text = readFileSync(await download.path(), "utf8");
        check(text.includes("silver knife") && text.includes("Session 2"), "the file holds the session's words");
        check(!text.includes("smugglers") && !text.includes("drowned crown"), "the players' copy holds no secret");
        check(!text.includes("Who rings a bell"), "one session's file holds that session alone");
        await eventually(() => dialog.getByText(/Ready: /).count(), { label: "the dialog saying the file is ready" });
      }
      // A PDF is looked at first, and saved from there.
      await t.tap(dialog.getByRole("radio", { name: /PDF/ }).first());
      await t.tap(dialog.locator('[data-testid="story-preview"]'));
      const pages = page.locator('[data-testid="pdf-preview"]').locator("visible=true").first();
      await eventually(() => pages.locator('canvas[data-page="1"]').first().isVisible(), { timeoutMs: 60_000, label: "the session's pages before they are saved" });
      await untilStill(page);
      await t.shot("export-preview");
      await page.keyboard.press("Escape");
      await eventually(async () => (await pages.count()) === 0 && (await dialog.isVisible()), { label: "back in the export" });
      await page.keyboard.press("Escape");

      // Jumps into the chronicle (I1). A line of the story there carries its
      // id and seq; a jump lands on it inside the story's own scroller, in
      // view and flashing, bringing in lines older than the table's hundred
      // when it has to. On a phone the panel covers the story, so a jump
      // brings the story back first.
      // The glow is written down as it starts, with whether the line was in
      // view: it is over in 1.6 s, and a look that comes later than that on a
      // busy machine would never see it.
      await page.evaluate(() => {
        window.__glowed = [];
        document.addEventListener("animationstart", (event) => {
          const pane = event.animationName === "app-arrive" && event.target.closest(".session-transcript")?.getBoundingClientRect();
          if (pane) {
            const box = event.target.getBoundingClientRect();
            window.__glowed.push({ id: event.target.dataset.messageId, shown: box.bottom > pane.top + 8 && box.top < pane.bottom - 8 });
          }
        });
      });
      const landed = async (label, messageId) => {
        const anchor = page.locator(`${root}.session-transcript [data-message-id="${messageId}"]`).first();
        await eventually(
          async () =>
            (await anchor.count()) > 0 &&
            (await anchor.evaluate((element) => {
              const pane = element.closest(".session-transcript").getBoundingClientRect();
              const box = element.getBoundingClientRect();
              const shown = pane.height > 0 && box.height > 0 && box.bottom > pane.top + 8 && box.top < pane.bottom - 8;
              return shown && window.__glowed.some((glow) => glow.id === element.dataset.messageId);
            })),
          { timeoutMs: 20_000, label: `${label}: the line in view and flashing` },
        );
        const glows = await page.evaluate((id) => window.__glowed.splice(0).filter((glow) => glow.id === id), messageId);
        check(glows.every((glow) => glow.shown), `${label}: the glow waits until the line is in view`);
        check(Number(await anchor.getAttribute("data-seq")) > 0, `${label}: the line carries its seq`);
      };
      const transcriptTab = async () => {
        await openPanelTab(t, "story");
        await t.tap(page.locator(`${root}button.session-subtab`).filter({ hasText: /^\s*Transcript\s*$/ }).locator("visible=true").first());
      };

      // A memory pinned on an early hour, out of the snapshot's hundred.
      check(
        (await page.locator(`${root}.session-transcript [data-message-id="${table.pinnedId}"]`).count()) === 0,
        "the pinned hour is older than the lines the table holds",
      );
      await openPanelTab(t, "story");
      await t.tap(page.locator(`${root}button.session-subtab`).filter({ hasText: /^\s*Facts\s*$/ }).locator("visible=true").first());
      const pinRow = page.locator(`${root}li`).filter({ hasText: /Hour 3 of the watch/ }).locator("visible=true").first();
      await eventually(() => pinRow.count(), { label: "the pinned memory" });
      await t.tap(pinRow.getByRole("button", { name: "Jump to message" }));
      await landed("Jump to message", table.pinnedId);
      await untilStill(page);
      await t.shot("jump-pin");

      // A line of session 2 jumps to the story told just before it.
      await transcriptTab();
      await eventually(() => line(/silver knife/).count(), { label: "session 2's lines again" });
      const jumpButton = line(/silver knife/).getByRole("button", { name: "Jump to the story at this moment" });
      const size = await jumpButton.boundingBox();
      check(size && size.height >= (viewport === "phone" ? 40 : 24), `the jump is a finger's size on a phone (${size?.height})`);
      await jumpButton.focus();
      await page.keyboard.press("Enter");
      await landed("Jump to the story", table.ropeId);
      await t.shot("jump-transcript");

      // Session 1's line jumps back past the snapshot, to the bell.
      await transcriptTab();
      await t.tap(page.locator(`${root}button[aria-label="Which session"]`).locator("visible=true").first());
      await t.tap(page.getByRole("menuitemradio", { name: /^Session 1/ }).first());
      await eventually(() => line(/bell tower/).count(), { label: "session 1's lines" });
      await t.tap(line(/bell tower/).getByRole("button", { name: "Jump to the story at this moment" }));
      await landed("Jump to the story, further back", table.bellId);
      await untilStill(page);
      await t.shot("jump-transcript-older");

      // A player reads it all and changes only their own.
      const read = await (await playerApi.get(`${base}/api/campaigns/${table.id}/transcript?session=1`)).json();
      check(read.canEdit === false && read.lines.length === 2, "the player reads session 1 and may not correct it");
      const others = read.lines.find((entry) => /bell tower/.test(entry.text));
      check(others && others.removable === false, "another's line is not the player's to remove");
      const refused = await playerApi.delete(`${base}/api/campaigns/${table.id}/transcript/${others.id}`);
      check(refused.status() === 403, `removing another's line answered ${refused.status()}`);
      const gmCopy = await playerApi.post(`${base}/api/campaigns/${table.id}/export/jobs`, { data: { format: "md", copy: "gm" } });
      check(gmCopy.status() === 403, `a player asking for the GM's copy answered ${gmCopy.status()}`);
      const leadCopy = await api.get(`${base}/api/campaigns/${table.id}/export?format=md&copy=gm&sections=facts,lore`);
      const leadText = await leadCopy.text();
      check(leadText.includes("smugglers") && leadText.includes("drowned crown") && /\\\[Secret\\\]/.test(leadText), "the GM's copy holds the secrets, marked");

      // A table whose first session has its recap: the whole story's export
      // offers Session recaps, ticked, and the player's file holds the
      // party's recap and their own part, never the GM's track or another
      // seat's. People and places come from the player's Codex.
      const recapTable = ids.recapReady[viewport];
      await t.open(`/campaigns/${recapTable.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the recap table's stage" });
      await openPanelTab(t, "story");
      const exportStory = page.locator(`${root}button`).filter({ hasText: /^\s*Export story\s*$/ }).locator("visible=true").first();
      await eventually(() => exportStory.count(), { timeoutMs: 30_000, label: "Story's Export story button" });
      await t.tap(exportStory);
      const whole = page.getByRole("dialog").filter({ hasText: "Export the story" }).locator("visible=true").first();
      const recapRow = whole.getByRole("checkbox").filter({ hasText: /Session recaps/ });
      await eventually(() => recapRow.count(), { timeoutMs: 30_000, label: "the Session recaps row" });
      const recapRowText = (await recapRow.textContent()) ?? "";
      check((await recapRow.getAttribute("aria-checked")) === "true" && /Session recaps\s*1/.test(recapRowText), `Session recaps is offered, ticked, with its one session: ${recapRowText}`);
      await untilStill(page);
      await t.shot("export-recaps");
      // Campaign data is always the whole campaign, so picking it puts the
      // checklist away and says what the file holds instead.
      const asData = whole.getByRole("radio", { name: /Campaign data/ });
      check((await asData.getAttribute("aria-checked")) === "false", "campaign data waits to be picked");
      await t.tap(asData);
      await eventually(async () => (await asData.getAttribute("aria-checked")) === "true", { label: "campaign data picked" });
      check((await whole.getByRole("checkbox").count()) === 0, "campaign data has no sections to tick");
      check((await whole.getByText(/the times the party split up/).count()) === 1, "and says what it holds");
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, theme);
        await untilStill(page);
        const violations = await axeViolations(page, '[role="dialog"]');
        check(violations.length === 0, `the export with campaign data picked has no axe violations by ${theme === "dark" ? "night" : "day"}: ${violations.map((entry) => entry.id).join(", ")}`);
        await asData.scrollIntoViewIfNeeded();
        await t.shot(`export-campaign-data-${theme}`);
      }
      await page.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
      });
      // The app hands the file to its own shell, which a browser cannot watch.
      const dataSaved = t.app ? null : page.waitForEvent("download", { timeout: 60_000 });
      await t.tap(whole.getByRole("button", { name: /^\s*Export( again)?\s*$/ }));
      await eventually(() => whole.getByText(/Ready: \S+-campaign\.json/).count(), { timeoutMs: 60_000, label: "the campaign data ready, by its name" });
      if (dataSaved) {
        check(/-campaign\.json$/.test((await dataSaved).suggestedFilename()), "the campaign downloads as data");
      }
      await page.evaluate(() => window.localStorage.removeItem("ogm-export-format"));
      await page.keyboard.press("Escape");
      const offered = await (await playerApi.get(`${base}/api/campaigns/${recapTable.id}/export/sections`)).json();
      check(offered.sections.find((row) => row.id === "recaps")?.count === 1, "the player is offered the recap too");
      const playerRecap = await (await playerApi.get(`${base}/api/campaigns/${recapTable.id}/export?format=md&sections=recaps,people`)).text();
      check(
        playerRecap.includes("Where we left off") && playerRecap.includes("silver bell from the drowned chapel") && playerRecap.includes("You hailed Old Mara"),
        "the player's file holds the party's recap and their own part",
      );
      check(!playerRecap.includes("drowned the chapel's priest") && !playerRecap.includes("scouted the landing"), "and neither the GM's track nor another seat's");
      check(/#### Old Mara/.test(playerRecap), "people and places as the player's Codex lists them");
      const gmRecap = await (await api.get(`${base}/api/campaigns/${recapTable.id}/export?format=md&copy=gm&sections=recaps`)).text();
      check(gmRecap.includes("drowned the chapel") && gmRecap.includes("For the GM"), "the GM's copy carries the GM's track");
    } finally {
      await playerApi.dispose().catch(() => {});
    }
  },
};

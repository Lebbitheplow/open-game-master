// The Codex (notes wave C1). The lead of an AI-run table opens Story, Codex:
// everyone and everywhere the party has met, newest seen first, with the
// person the table never heard of and the place it never reached marked for
// the lead alone. An entry opens in a sheet with when and where they were
// last seen, what the party knows (the lead's secret under a lock), bonds and
// the lore that links them. The lead renames the fence everywhere: a grouped
// preview with counts and sample lines, one press, the story text changed,
// then Undo puts it back. The preview lists the session recaps that name her,
// and her stand-in face stays the face the table knows under the new name.
// With pictures on, the lead is offered Paint from this entry on her entry,
// which has no portrait. The player's codex holds only what the table knows,
// and its payload never carries the secret.
import { request } from "playwright-core";
import { axeViolations, check, eventually, hydrated, laidOutBox, newContext, openPanelTab, settle, signIn, untilStill } from "../lib.mjs";

async function openCodex(t) {
  const { page, root } = t;
  await openPanelTab(t, "story");
  const pill = page.locator(`${root}[data-pill-group] button`, { hasText: /^\s*Codex\s*$/ }).locator("visible=true").first();
  await eventually(() => pill.count(), { timeoutMs: 30_000, label: "the Codex section of the Story tab" });
  await t.tap(pill);
  const panel = page.locator(`${root}[data-codex-panel]`).locator("visible=true").first();
  await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the codex list" });
  return panel;
}

export default {
  name: "codex",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, ids, api, base, viewport } = t;
    const table = ids.codexTables[viewport];
    const codexUrl = `${base}/api/campaigns/${table.id}/codex`;
    const playerApi = await request.newContext();
    let renameId = "";
    try {
      const signed = await playerApi.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the player's sign-in answered ${signed.status()}`);

      // What a player is sent: who the table knows, where the party stood.
      const forPlayer = await (await playerApi.get(codexUrl)).json();
      const playerNames = forPlayer.entries.map((entry) => entry.name);
      for (const name of ["Marla Venn", "Brother Oswin", "The Gilded Goose", "Goose Cellar"]) {
        check(playerNames.includes(name), `the player's codex holds ${name}`);
      }
      check(!playerNames.includes("The Hooded Factor"), "someone the table never heard of stays the story's");
      check(!playerNames.includes("The Sunken Archive"), "a place not reached stays off the player's list");
      const playerEntry = await (await playerApi.get(`${codexUrl}/person/${table.marla}`)).json();
      check(!JSON.stringify(playerEntry).includes("Hooded Factor"), "the player's entry never carries the GM's secret");
      check(forPlayer.unit === "session", "the codex counts in sessions once one has ended");

      // The player's own screen: the list and an entry, nothing secret on it.
      const playerContext = await newContext(page.context().browser(), viewport, { app: false });
      try {
        await signIn(playerContext, base, ids.player, ids.password);
        const playerPage = await playerContext.newPage();
        await playerPage.goto(`${base}/campaigns/${table.id}`, { waitUntil: "networkidle", timeout: 120_000 });
        await hydrated(playerPage);
        await settle(playerPage);
        const playerTab = playerPage.locator('[data-tour="tab-story"]').locator("visible=true").first();
        await eventually(() => playerTab.count(), { timeoutMs: 30_000, label: "the player's Story tab" });
        await (t.touch ? playerTab.tap() : playerTab.click());
        const playerPill = playerPage.locator("[data-pill-group] button", { hasText: /^\s*Codex\s*$/ }).locator("visible=true").first();
        await eventually(() => playerPill.count(), { label: "the player's Codex section" });
        await (t.touch ? playerPill.tap() : playerPill.click());
        const playerRows = playerPage.locator("[data-codex-panel] [data-codex-row]").locator("visible=true");
        await eventually(async () => (await playerRows.count()) === 4, { timeoutMs: 20_000, label: "the player's four entries" });
        check(!/Not met yet|Hooded/.test(await playerPage.locator("[data-codex-panel]").innerText()), "the player's list holds no one the table never met");
        await untilStill(playerPage);
        await playerPage.screenshot({ path: t.shotPath("player-list") }).catch(() => {});
        await (t.touch ? playerRows.filter({ hasText: "Marla Venn" }).first().tap() : playerRows.filter({ hasText: "Marla Venn" }).first().click());
        const playerSheet = playerPage.getByRole("dialog").filter({ hasText: "What the party knows" }).locator("visible=true").first();
        await eventually(() => playerSheet.count(), { timeoutMs: 20_000, label: "the player's entry" });
        const playerText = await playerSheet.innerText();
        check(/owes the dockside guild/.test(playerText), "the player reads the party's fact");
        check(!/Hooded Factor|Only you see this|Rename everywhere/.test(playerText), "and nothing the GM keeps");
        check(/Tamsin Holt: Friendly/.test(playerText), "and their own bond");
        await untilStill(playerPage);
        await playerPage.screenshot({ path: t.shotPath("player-entry") }).catch(() => {});
      } finally {
        await playerContext.close().catch(() => {});
      }

      // The lead's codex, every entry and its marks.
      await t.open(`/campaigns/${table.id}`);
      const panel = await openCodex(t);
      const rows = panel.locator("[data-codex-row]");
      await eventually(async () => (await rows.count()) >= 6, { timeoutMs: 20_000, label: "the lead's six entries" });
      check(/Not met yet/.test(await panel.innerText()), "the lead sees who the table has not met, marked");
      check(/Not reached yet/.test(await panel.innerText()), "and the place the party has not reached");
      check(/Last seen: Session 2, Goose Cellar/.test(await rows.filter({ hasText: "Marla Venn" }).first().innerText()), "Marla was last seen in session 2, in the cellar");
      await untilStill(page);
      await t.shot("lead-list");
      const night = await axeViolations(page, "[data-codex-panel]");
      check(!night.length, `the codex passes axe at night (${night.map((violation) => violation.id).join(", ")})`);

      // Search narrows the list as a phone keyboard types.
      const search = panel.getByRole("searchbox", { name: "Search the codex by name" });
      await search.fill("oswin");
      await eventually(async () => (await rows.count()) === 1, { label: "the search finding one entry" });
      await search.fill("");
      await eventually(async () => (await rows.count()) >= 6, { label: "the list back whole" });

      // An entry: when, where, what is known, the lore that links it.
      await t.tap(rows.filter({ hasText: "Marla Venn" }).first());
      const sheet = page.getByRole("dialog").filter({ hasText: "What is known" }).locator("visible=true").first();
      await eventually(() => sheet.count(), { timeoutMs: 20_000, label: "Marla's entry" });
      const moving = await page.evaluate(() => document.getAnimations().length);
      check(moving > 0, "the entry opens with motion");
      const text = await sheet.innerText();
      check(/First seen: Session 1, The Gilded Goose/.test(text), "first seen at the inn in session 1");
      check(/Reports to the Hooded Factor|reports to the Hooded Factor/.test(text), "the lead reads the secret fact");
      check((await sheet.getByLabel("Secret: only you know this").count()) === 1, "marked as a secret");
      check(/Tamsin Holt: Friendly/.test(text), "the bond reads as the Bonds tab words it");
      check(/The Lantern Coast/.test(text), "the lore that links her");
      await untilStill(page);
      await t.shot("lead-entry");

      // Paint from this entry: she has no portrait and the table paints.
      const paintStart = sheet.locator('[data-testid="codex-paint-start"]');
      await eventually(() => paintStart.count(), { timeoutMs: 20_000, label: "Paint from this entry on her entry" });
      check(/Paint from this entry/.test((await paintStart.textContent()) ?? ""), "the button says what it does");
      check(/what the party knows of them/.test(await sheet.locator('[data-testid="codex-paint"]').innerText()), "and how she is painted");
      const paintBox = await laidOutBox(paintStart);
      check(paintBox && paintBox.height >= 40, `the Paint button is a finger-sized target (${paintBox?.height}px)`);
      await paintStart.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("paint-offer");
      await t.tap(paintStart);
      const paintState = sheet.locator('[data-testid="world-paint"] [data-paint-state]');
      await eventually(async () => (await paintState.count()) > 0, { timeoutMs: 20_000, label: "where her picture is: waiting, painting, ready or refused" });
      if ((await paintState.first().getAttribute("data-paint-state")) === "failed") {
        check((await sheet.locator('[data-testid="world-paint"]').getByRole("button", { name: /Retry/ }).count()) === 1, "a refusal offers Retry");
      }
      const paintAxe = await axeViolations(page, '[data-testid="codex-paint"]');
      check(!paintAxe.length, `Paint on the codex entry passes axe (${paintAxe.map((violation) => violation.id).join(", ")})`);
      await sheet.locator('[data-testid="world-paint"]').scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("paint-state");
      const faceBefore = await rows.filter({ hasText: "Marla Venn" }).first().locator("img").first().getAttribute("src");

      // Rename everywhere: the preview first.
      await t.tap(sheet.getByRole("button", { name: "Rename everywhere" }));
      const rename = page.getByRole("dialog").filter({ hasText: "Rename Marla Venn everywhere" }).locator("visible=true").first();
      await eventually(() => rename.count(), { label: "the rename dialog" });
      await rename.getByLabel("New name").fill("Mirela Venn");
      await t.tap(rename.getByRole("button", { name: "See what changes" }));
      await eventually(async () => /The story text/.test(await rename.innerText()), { timeoutMs: 20_000, label: "the grouped preview" });
      const preview = await rename.innerText();
      check(/Mirela Venn waves you over/.test(preview), "a sample line shows the story text as it will read");
      check(/What players wrote stays as they wrote it/.test(preview), "the preview says a player's words are kept");
      check(/Recaps/.test(preview), "the session recaps are a group of their own");
      check(/Session 1/.test(preview) && /Mirela Venn slid a sealed letter/.test(preview), "with a sample line from session 1's recap as it will read");
      await untilStill(page);
      await t.shot("rename-preview");
      const unchanged = await (await api.get(`${codexUrl}/person/${table.marla}`)).json();
      check(unchanged.entry.name === "Marla Venn", "the preview wrote nothing");
      await t.tap(rename.getByRole("button", { name: /^Rename \(\d+ changes\)$/ }));
      const banner = page.locator("[data-codex-panel] [role=status]").locator("visible=true").first();
      await eventually(async () => /Marla Venn is now Mirela Venn everywhere/.test(await banner.innerText().catch(() => "")), { timeoutMs: 20_000, label: "the renamed banner with Undo" });
      await eventually(async () => (await rows.filter({ hasText: "Mirela Venn" }).count()) === 1, { timeoutMs: 20_000, label: "the list under the new name" });
      const faceAfter = await rows.filter({ hasText: "Mirela Venn" }).first().locator("img").first().getAttribute("src");
      check(faceBefore && faceAfter === faceBefore, `her stand-in face stays the one the table knows (${faceBefore} then ${faceAfter})`);
      const recap = await (await api.get(`${base}/api/campaigns/${table.id}/session-recaps/1`)).json();
      check(/Mirela Venn slid a sealed letter/.test(JSON.stringify(recap)), "session 1's recap reads the new name");
      const state = await (await api.get(`${base}/api/campaigns/${table.id}`)).json();
      check(state.messages.some((message) => /Mirela Venn waves you over/.test(message.content)), "the story text reads the new name");
      renameId = (await (await api.get(`${codexUrl}/person/${table.marla}`)).json()).entry.gm.lastRename.id;
      await untilStill(page);
      await t.shot("renamed");

      // Undo puts it back.
      await t.tap(banner.getByRole("button", { name: "Undo" }));
      await eventually(async () => /has the old name back/.test(await panel.innerText()), { timeoutMs: 20_000, label: "the undo note" });
      await eventually(async () => (await rows.filter({ hasText: "Marla Venn" }).count()) === 1, { timeoutMs: 20_000, label: "the old name back on the list" });
      renameId = "";

      // The day theme.
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot("lead-list-day");
      const day = await axeViolations(page, "[data-codex-panel]");
      check(!day.length, `the codex passes axe in the day theme (${day.map((violation) => violation.id).join(", ")})`);
    } finally {
      if (renameId) {
        await api.delete(`${codexUrl}/rename/${renameId}`).catch(() => {});
      }
      await playerApi.dispose().catch(() => {});
    }
  },
};

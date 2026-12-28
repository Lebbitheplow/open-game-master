// A page written in a language (issue #1609), from the author's pick to each
// seat's reading of it, on desktop and phone, on the website and in the app's
// screens:
//
//   - the lore editor's "Write in a language" turns the selected words into a
//     passage and the preview says what it is written in; clean under axe by
//     day and night, and a finger's size on a phone;
//   - put on the table, the GM reads the words and a player whose hero does
//     not read the language sees only what it is written in: the words are
//     not in the page at all;
//   - with Comprehend Languages on that hero the open page turns into words
//     by itself, and closes again when the spell ends;
//   - kept to one player and shown again, that player and the GM read its
//     title from the lore, since the event every seat gets no longer has it.
import { axeViolations, check, eventually, laidOutBox, newContext, openPanelTab, signIn, untilStill } from "../lib.mjs";

const WORDS = "Speak the name of the moon.";

async function themed(page, scope, name, shot) {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await untilStill(page).catch(() => undefined);
    const serious = (await axeViolations(page, scope)).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
    check(!serious.length, `axe finds nothing serious on the ${name} by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
    await shot(`${name}-${theme === "dark" ? "night" : "day"}`);
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
}

export default {
  name: "sealed-writing",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const tableId = ids.loreDiceTables[viewport];
    const campaign = `${base}/api/campaigns/${tableId}`;
    const title = `The Moon Door ${viewport}${t.app ? " app" : ""}`;
    const invoke = async (name, args) => {
      const response = await api.post(`${campaign}/dm/invoke`, { data: { name, args } });
      const answer = await response.json().catch(() => ({}));
      check(response.ok() && !answer.result?.error, `${name} (${JSON.stringify(answer).slice(0, 300)})`);
      return answer.result;
    };
    const kept = async () => (await (await api.get(`${campaign}/lore`)).json()).entries.find((entry) => entry.title === title);
    const heroId = (await (await api.get(campaign)).json()).sheets.find((sheet) => sheet.name === "Wren Ashford").id;
    const playerContext = await newContext(page.context().browser(), viewport, { app: false });
    try {
      // ---- the author writes a passage in a language ----
      await t.open(`/campaigns/${tableId}`);
      await openPanelTab(t, "story");
      const factsPill = page.locator(`${root}[data-pill-group] button`, { hasText: /^\s*Facts\s*$/ }).locator("visible=true").first();
      if (await factsPill.count()) await t.tap(factsPill);
      const add = page.locator(`${root}button`).filter({ hasText: /Add entry/ }).locator("visible=true").first();
      await eventually(() => add.count(), { timeoutMs: 30_000, label: "Add entry" });
      await t.tap(add);
      const name = page.locator(`${root}[data-tour="lore-title"] input`).locator("visible=true").first();
      await eventually(() => name.count(), { timeoutMs: 15_000, label: "the lore editor" });
      await name.fill(title);
      const body = page.locator(`${root}textarea[data-tour="lore-body"]`).locator("visible=true").first();
      await body.fill(`A door of grey stone, taller than two men. ${WORDS} Moss covers the rest.`);
      await body.evaluate((field, words) => {
        field.focus();
        const at = field.value.indexOf(words);
        field.setSelectionRange(at, at + words.length);
      }, WORDS);
      const pick = page.locator(`${root}[data-testid="lore-language"] select`).locator("visible=true").first();
      await eventually(async () => (await pick.locator("option").allTextContents()).includes("Elvish"), { timeoutMs: 10_000, label: "the languages to write in" });
      if (viewport === "phone") {
        const box = await laidOutBox(pick);
        check(box && box.height >= 39.5, `the pick is a finger's size (${box?.height}px)`);
      }
      await pick.selectOption("Elvish");
      await eventually(async () => (await body.inputValue()).includes(`\n\n:::language Elvish\n${WORDS}\n:::\n\nMoss`), { timeoutMs: 5_000, label: "the words fenced" });
      if (viewport === "phone") await t.tap(page.locator(`${root}[data-pill-group] button`, { hasText: /^\s*Preview\s*$/ }).locator("visible=true").first());
      const passage = page.locator(`${root}[data-testid="language-writing"]`).locator("visible=true").first();
      await eventually(async () => /Written in Elvish/.test(await passage.innerText()), { timeoutMs: 10_000, label: "the preview's passage" });
      await pick.scrollIntoViewIfNeeded();
      await themed(page, `${root}[data-testid="lore-language"]`, "editor", (shot) => t.shot(shot));
      await t.tap(page.locator(`${root}[data-tour="lore-save"] button`).first());
      await eventually(async () => Boolean(await kept()), { timeoutMs: 20_000, label: "the entry kept" });

      // ---- on the table: the GM reads it, the player does not ----
      await signIn(playerContext, base, ids.player, ids.password);
      const seat = await playerContext.newPage();
      await seat.goto(`${base}/campaigns/${tableId}`, { waitUntil: "networkidle", timeout: 120_000 });
      const shown = await invoke("show_handout", { lore: title });
      check(shown.note === "No hero reads its Elvish; they see only what it is written in.", `the GM is told who reads it (${shown.note})`);
      const handout = (where) => where.getByRole("dialog", { name: title }).last();
      await eventually(async () => (await handout(page).innerText()).includes(WORDS), { timeoutMs: 30_000, label: "the GM's page" });
      await untilStill(page);
      await t.shot("gm-page");
      const sealed = handout(seat).locator('[data-testid="sealed-writing"]');
      await eventually(async () => /Written in Elvish/.test(await sealed.innerText()), { timeoutMs: 30_000, label: "the player's sealed page" });
      check(!(await seat.content()).includes("name of the moon"), "the words are not in the player's page");
      const playerShot = (shot) => seat.screenshot({ path: t.shotPath(shot) });
      await themed(seat, '[data-testid="sealed-writing"]', "player-sealed", playerShot);

      // ---- Comprehend Languages opens it while it lasts ----
      await invoke("set_condition", { characterId: heroId, condition: "comprehend languages", reason: "her own spell", hours: 1 });
      await eventually(async () => (await handout(seat).innerText()).includes(WORDS), { timeoutMs: 20_000, label: "the page opening to the spell" });
      await themed(seat, '[data-testid="language-writing"]', "player-open", playerShot);
      await invoke("clear_condition", { characterId: heroId, condition: "comprehend languages" });
      await eventually(async () => (await sealed.count()) === 1 && !(await handout(seat).innerText()).includes(WORDS), { timeoutMs: 20_000, label: "the page sealed again" });

      // ---- kept to that player alone: sent without its title, read with it ----
      await invoke("dismiss_handout", {});
      await eventually(async () => (await handout(page).count()) === 0 && (await handout(seat).count()) === 0, { timeoutMs: 15_000, label: "the page put away" });
      const reader = (await (await api.get(campaign)).json()).sheets.find((sheet) => sheet.id === heroId).userId;
      const narrowed = await api.patch(`${campaign}/lore/${(await kept()).id}`, { data: { audience: [reader] } });
      check(narrowed.ok(), `the entry kept to one player (${narrowed.status()})`);
      await invoke("show_handout", { lore: title });
      await eventually(async () => (await handout(seat).count()) === 1 && (await handout(page).count()) === 1, { timeoutMs: 20_000, label: "the page named to its reader and the GM" });
      await untilStill(seat);
      await playerShot("player-kept");
    } finally {
      await playerContext.close().catch(() => {});
      await api.post(`${campaign}/dm/invoke`, { data: { name: "clear_condition", args: { characterId: heroId, condition: "comprehend languages" } } }).catch(() => {});
      await api.post(`${campaign}/dm/invoke`, { data: { name: "dismiss_handout", args: {} } }).catch(() => {});
      const entry = await kept().catch(() => null);
      if (entry) await api.delete(`${campaign}/lore/${entry.id}`).catch(() => {});
    }
  },
};

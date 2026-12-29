// How to say a name (src/lib/worldforge/say.ts). In a workshop, an entry's
// page shows the line its author wrote small and faint under the name, and
// nothing where there is none; Edit has one input for it beside the name,
// and a new line saved there is the one the page shows. At a table, a player
// who opens a lore entry reads the line under its title, and the player's
// own request carries it for that entry alone. The page and the card pass
// axe by night and by day, and on a phone neither scrolls sideways.
import { axeViolations, check, eventually, newContext, openPanelTab, signIn, untilStill } from "../lib.mjs";

const LABEL = "How to say it";
// The line as a reader sees it: the words after the label a screen reader hears first.
const shown = async (locator) => ((await locator.textContent()) ?? "").replace(`${LABEL}: `, "").trim();

export default {
  name: "world-say-name",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root, ids } = t;
    const stamp = `${Date.now().toString(36)}${t.viewport[0]}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Names aloud ${stamp}`, description: "" } });
    check(made.ok(), `a workshop for the check (${made.status()})`);
    const id = (await made.json()).workshop.id;
    const workshop = `${base}/api/campaigns/${id}`;
    const table = `${base}/api/campaigns/${ids.quietId}`;
    const theme = async (target, name) => {
      await target.evaluate((value) => (document.documentElement.dataset.theme = value), name);
      await untilStill(target).catch(() => undefined);
    };
    const sideways = (target) => target.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const entry = async (campaign, data) => {
      const answer = await api.post(`${campaign}/world/entities`, { data });
      check(answer.ok(), `the entry ${data.name} was made (${answer.status()})`);
      return (await answer.json()).entity;
    };
    const title = `The Aoife Accord ${stamp}`;
    let tableRef = "";
    const playerContext = await newContext(page.context().browser(), t.viewport, { app: false });
    try {
      const reach = await entry(workshop, { typeId: "t_location", name: `Xiulan Reach ${stamp}`, text: "A salt harbour under white cliffs.", article: "The Reach was three villages until the sea wall joined them.", say: "shoo-LAN reach" });
      check(reach.entry.say === "shoo-LAN reach", `the entry kept its line (${JSON.stringify(reach.entry.say)})`);
      const plain = await entry(workshop, { typeId: "t_character", name: `Mira Fenn ${stamp}`, tagline: "A sluice-keeper's apprentice." });
      check(!("say" in plain.entry), "an entry made without a line keeps no slot for one");

      // ---- the entry's own page ----
      await t.open(`/workshop/${id}?system=world&view=wiki&entry=${encodeURIComponent(reach.ref)}`);
      const pageOf = page.locator(`${root}[data-tour="world-entry"]`).locator("visible=true").first();
      await eventually(() => pageOf.locator("h3", { hasText: reach.name }).count(), { timeoutMs: 30_000, label: "the entry's page" });
      const line = pageOf.locator('[data-testid="say-line"]');
      await eventually(() => line.count(), { label: "the line under the name" });
      check((await line.count()) === 1, `the page shows the line once (${await line.count()})`);
      check((await shown(line)) === "shoo-LAN reach", `the line reads as written: ${await shown(line)}`);
      check((await line.getAttribute("title")) === LABEL, `the line says what it is on hover: ${await line.getAttribute("title")}`);
      check(((await line.textContent()) ?? "").startsWith(`${LABEL}: `), "a screen reader hears what the line is first");
      const head = await pageOf.locator("h3").first().boundingBox();
      const under = await line.boundingBox();
      check(head && under && under.y >= head.y + head.height - 1, `the line sits under the name (${JSON.stringify([head, under])})`);
      check(under && head && under.height < head.height, "and is smaller than the name");
      for (const mode of ["dark", "light"]) {
        await theme(page, mode);
        const found = await axeViolations(page, `${root}[data-tour="world-entry"]`);
        check(!found.length, `axe on the entry's page by ${mode === "dark" ? "night" : "day"}: ${found.map((violation) => `${violation.id}: ${violation.help}`).join("; ").slice(0, 400)}`);
        await t.shot(`entry-page-${mode}`);
      }
      await theme(page, "dark");
      if (t.viewport === "phone") check((await sideways(page)) <= 1, `the entry's page scrolls sideways on a phone by ${await sideways(page)}px`);

      // ---- the editor ----
      await t.tap(pageOf.getByRole("button", { name: "Edit", exact: true }));
      const input = page.locator(`${root}[data-testid="entry-say-input"]`).locator("visible=true").first();
      await eventually(() => input.count(), { label: "the editor's input" });
      check((await input.inputValue()) === "shoo-LAN reach", `the input opens with the entry's line: ${await input.inputValue()}`);
      check((await input.getAttribute("maxlength")) === "80", "the input stops at the line's length");
      const labelled = page.locator(`${root}label`, { has: page.locator("[data-testid=\"entry-say-input\"]") }).locator("visible=true").first();
      check(/How to say it/i.test((await labelled.innerText()) ?? ""), `the input is labelled: ${await labelled.innerText()}`);
      check(/Optional\./.test((await labelled.innerText()) ?? ""), "and says it is optional");
      await input.fill("  SHYOO-lahn reach  ");
      await input.scrollIntoViewIfNeeded();
      for (const mode of ["dark", "light"]) {
        await theme(page, mode);
        const found = await axeViolations(page, `${root}form:has([data-testid="entry-say-input"])`);
        check(!found.length, `axe on the editor by ${mode === "dark" ? "night" : "day"}: ${found.map((violation) => `${violation.id}: ${violation.help}`).join("; ").slice(0, 400)}`);
        await t.shot(`editor-${mode}`);
      }
      await theme(page, "dark");
      if (t.viewport === "phone") check((await sideways(page)) <= 1, `the editor scrolls sideways on a phone by ${await sideways(page)}px`);
      const save = page.locator(`${root}form:has([data-testid="entry-say-input"])`).getByRole("button", { name: "Save", exact: true });
      await save.scrollIntoViewIfNeeded();
      await t.tap(save);
      await eventually(async () => ((await line.count()) ? await shown(line) : "") === "SHYOO-lahn reach", { label: "the saved line on the page, trimmed" });

      // An entry with no line shows none, and its input is empty.
      await t.open(`/workshop/${id}?system=world&view=wiki&entry=${encodeURIComponent(plain.ref)}`);
      await eventually(() => pageOf.locator("h3", { hasText: plain.name }).count(), { timeoutMs: 30_000, label: "the other entry's page" });
      check((await pageOf.locator('[data-testid="say-line"]').count()) === 0, "an entry with no line shows none");

      // ---- a player's lore card at a table ----
      const lore = await entry(table, { typeId: "t_history", name: title, text: "The three villages swore it on the sea wall.", say: "EE-fuh" });
      tableRef = lore.ref;
      const quiet = await entry(table, { typeId: "t_history", name: `The Salt Tithe ${stamp}`, text: "A tenth of every catch." });
      await signIn(playerContext, base, ids.player, ids.password);
      const sent = await (await playerContext.request.get(`${table}/lore`)).json();
      const theirs = sent.entries.find((row) => row.id === lore.id);
      check(theirs?.say === "EE-fuh", `the player's own request carries the line with its entry (${JSON.stringify(theirs?.say)})`);
      check(!("say" in sent.entries.find((row) => row.id === quiet.id)), "and none with an entry that has none");
      const playerPage = await playerContext.newPage();
      await playerPage.goto(`${base}/campaigns/${ids.quietId}`, { waitUntil: "networkidle", timeout: 120_000 });
      await openPanelTab({ ...t, page: playerPage, root: "", tap: (locator) => (t.touch ? locator.tap() : locator.click()) }, "story");
      const facts = playerPage.locator("[data-pill-group] button", { hasText: /^\s*Facts\s*$/ }).locator("visible=true").first();
      if (await facts.count()) await (t.touch ? facts.tap() : facts.click());
      const opener = playerPage.getByRole("button", { name: title }).locator("visible=true").first();
      await eventually(() => opener.count(), { timeoutMs: 30_000, label: "the entry in the player's lore" });
      const card = playerPage.locator("li").filter({ has: playerPage.getByRole("button", { name: title }) }).locator("visible=true").first();
      check((await card.locator('[data-testid="say-line"]').count()) === 0, "a closed card is the title alone");
      await opener.scrollIntoViewIfNeeded();
      await (t.touch ? opener.tap() : opener.click());
      const said = card.locator('[data-testid="say-line"]');
      await eventually(() => said.count(), { label: "the line on the player's open card" });
      check((await shown(said)) === "EE-fuh", `the player reads the line: ${await shown(said)}`);
      const top = await opener.boundingBox();
      const below = await said.boundingBox();
      const body = await card.getByText("swore it on the sea wall", { exact: false }).first().boundingBox();
      check(top && below && body && below.y >= top.y && below.y + below.height <= body.y + 1, `the line sits between the title and the text (${JSON.stringify([top, below, body])})`);
      check((await playerPage.locator('[data-testid="say-line"]').count()) === 1, "and nowhere else on the player's page");
      await card.scrollIntoViewIfNeeded();
      for (const mode of ["dark", "light"]) {
        await theme(playerPage, mode);
        const found = await axeViolations(playerPage, 'li:has([data-testid="say-line"])');
        check(!found.length, `axe on the player's card by ${mode === "dark" ? "night" : "day"}: ${found.map((violation) => `${violation.id}: ${violation.help}`).join("; ").slice(0, 400)}`);
        await playerPage.screenshot({ path: t.shotPath(`player-lore-card-${mode}`) }).catch(() => {});
      }
      if (t.viewport === "phone") check((await sideways(playerPage)) <= 1, `the player's lore scrolls sideways on a phone by ${await sideways(playerPage)}px`);
      await api.delete(`${table}/world/entities/${encodeURIComponent(quiet.ref)}`);
    } finally {
      if (tableRef) await api.delete(`${table}/world/entities/${encodeURIComponent(tableRef)}`);
      await playerContext.close().catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

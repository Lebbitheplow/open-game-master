// Secrets, clues and clocks (src/lib/story/): the Storyboard warns in plain
// words when a secret the story waits on has fewer than three clues and when
// a clue reveals nothing, and its meter fills as clues are written; the GM
// moves a clock on the campaign's Story tab, its wedges move with it, and a
// full clock raises a notice; a clue ticked as given lands in the chronicle;
// the Next session page gathers it all and links each line back to its
// panel. Checked with axe by night and by day.
//
// The workshop is this run's own; the table is the seed's Story Prep Table,
// one per viewport, which the lead runs.
import { axeViolations, check, eventually, settle, untilStill } from "../lib.mjs";

async function axeBothThemes(t, selector, label) {
  const { page } = t;
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await untilStill(page);
    const violations = await axeViolations(page, selector);
    check(violations.length === 0, `${label} has no axe violations by ${theme === "dark" ? "night" : "day"}: ${violations.map((entry) => `${entry.id} (${entry.nodes})`).join(", ")}`);
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
}

export default {
  name: "story-prep",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, base, api, ids, viewport } = t;

    // ---- the Storyboard's secrets, clues and warnings ----
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Clues ${viewport} ${Date.now().toString(36)}` } });
    check(made.ok(), `a workshop was created over the API (${made.status()})`);
    const { workshop } = await made.json();
    const board = `${base}/api/campaigns/${workshop.id}/dm/storyboard`;
    const add = async (kind, title) => (await (await api.post(board, { data: { kind, title } })).json()).beat;
    await add("setting", "Millbrook");
    const secret = await add("secret", "The reeve sold the miller's daughter");
    const confront = await add("event", "Confront the reeve");
    const linked = await api.patch(`${board}/${secret.id}`, { data: { ...secret, edges: [confront.id] } });
    check(linked.ok(), `the hidden card leads to the scene that waits on it (${linked.status()})`);
    await api.post(`${base}/api/campaigns/${workshop.id}/dm/clues`, { data: { text: "A clue about nothing yet" } });

    await t.open(`/workshop/${workshop.id}`);
    const storyboardCard = page.locator(`${root}[data-tour="hub-systems"] button`, { hasText: /Storyboard/ }).locator("visible=true").first();
    await eventually(() => storyboardCard.count(), { timeoutMs: 30_000, label: "the hub's Storyboard card" });
    await t.tap(storyboardCard);
    await settle(page);

    const warnings = page.locator(`${root}[data-compile-warnings]`).locator("visible=true").first();
    await eventually(() => warnings.count(), { timeoutMs: 30_000, label: "the compile preview's warnings" });
    const said = ((await warnings.textContent()) ?? "").replace(/\s+/g, " ");
    check(/"Confront the reeve" waits on the party learning "The reeve sold the miller's daughter", and nothing teaches it yet/.test(said), `the Three Clue warning names the scene and the secret (${said.slice(0, 160)})`);
    check(/at least three clues/.test(said), "the warning says how many a secret wants");
    check(/does not point at anything hidden yet/.test(said), "the orphan clue is named");

    const clues = page.locator(`${root}[data-story-clues]`).locator("visible=true").first();
    await clues.scrollIntoViewIfNeeded();
    const meter = clues.locator(`[data-clue-meter]`).first();
    check((await meter.getAttribute("data-clue-meter")) === "0", "the meter starts empty");
    await t.tap(clues.getByRole("button", { name: "Add a clue" }).first());
    const clueText = clues.locator(`[data-clue-form] input`).first();
    await eventually(() => clueText.count(), { label: "the clue form" });
    await clueText.fill("A torn page in the reeve's ledger");
    await t.tap(clues.getByRole("button", { name: "Add the clue" }).first());
    await eventually(async () => (await meter.getAttribute("data-clue-meter")) === "1", { label: "the meter's first pip" });
    await eventually(async () => /only 1 clue leads to it/.test(((await warnings.textContent()) ?? "").replace(/\s+/g, " ")), { label: "the warning recounted" });
    await t.shot("storyboard-clues");
    await axeBothThemes(t, "[data-story-clues]", "the Storyboard's secrets and clues");
    await axeBothThemes(t, "[data-compile-warnings]", "the compile preview's warnings");

    // A clock beside the board, made from picks.
    const clocks = page.locator(`${root}[data-story-clocks]`).locator("visible=true").first();
    await clocks.scrollIntoViewIfNeeded();
    await t.tap(clocks.getByRole("button", { name: "New clock" }).first());
    const form = clocks.locator("[data-clock-form]").first();
    await eventually(() => form.count(), { label: "the clock form" });
    await form.locator("input").first().fill("Flood season");
    await t.tap(form.getByRole("button", { name: "8", exact: true }));
    await form.locator("textarea").first().fill("The lower town floods.");
    await t.tap(form.getByRole("button", { name: "Make the clock" }));
    await eventually(() => clocks.locator("[data-clock-row]").count(), { label: "the new clock" });
    check((await clocks.locator("[data-clock-face]").first().getAttribute("data-segments")) === "8", "the clock has the eight segments picked");
    await t.shot("storyboard-clocks");

    // ---- the GM's clocks at the table, opened by a link ----
    const table = ids.storyPrep[viewport];
    await t.open(`/campaigns/${table.id}?panel=story&section=clocks`);
    const panel = page.locator(`${root}[data-story-clocks]`).locator("visible=true").first();
    await eventually(() => panel.count(), { timeoutMs: 45_000, label: "the Clocks section, opened by the link" });
    const ritual = panel.locator(`[data-clock-row="${table.ritual}"]`).first();
    await eventually(() => ritual.count(), { label: "the ritual's clock" });
    const face = ritual.locator("[data-clock-face]").first();
    check((await face.getAttribute("data-filled")) === "2", "the ritual starts half full");
    await t.tap(ritual.getByRole("button", { name: /Move "The ritual at the weir" on one segment/ }));
    await eventually(async () => (await face.getAttribute("data-filled")) === "3", { label: "the clock moved on" });
    const moving = await face.evaluate((svg) => svg.getAnimations({ subtree: true }).length);
    check(moving > 0, `the wedge that filled animates (${moving} animations)`);
    await t.shot("gm-clock-moved");

    await t.tap(ritual.getByRole("button", { name: /Move "The ritual at the weir" on one segment/ }));
    await eventually(async () => (await face.getAttribute("data-filled")) === "4", { label: "the clock filled" });
    const notice = page.locator(`[data-clock-notice="${table.ritual}"]`).locator("visible=true").first();
    await eventually(() => notice.count(), { timeoutMs: 20_000, label: "the GM's notice that the clock filled" });
    check(/the dead rise in the churchyard/.test((await notice.textContent()) ?? ""), "the notice says what the clock promised");
    await t.shot("gm-clock-notice");
    await axeBothThemes(t, "[data-story-clocks]", "the GM's clocks");

    // The notice's link opens the clocks in place, even though the address
    // already named them: the GM has moved on to the Secrets meanwhile.
    const secretsTab = page.locator(`${root}button`, { hasText: /^\s*Secrets\s*$/ }).locator("visible=true").first();
    await t.tap(secretsTab);
    const secrets = page.locator(`${root}[data-story-clues]`).locator("visible=true").first();
    await eventually(() => secrets.count(), { label: "the Secrets section" });
    await t.tap(notice.getByRole("link", { name: "Open the clocks" }));
    await eventually(() => page.locator(`${root}[data-story-clocks]`).locator("visible=true").count(), { label: "the clocks, opened by the notice" });
    await eventually(async () => (await notice.count()) === 0, { label: "the notice, done once followed" });

    // ---- a clue given, from the Secrets section ----
    await t.tap(secretsTab);
    await eventually(() => secrets.count(), { label: "the Secrets section again" });
    const given = secrets.getByRole("checkbox", { name: /Given to the party: A torn page/ }).first();
    await t.tap(given);
    await eventually(async () => (await given.getAttribute("aria-checked")) === "true", { label: "the clue ticked as given" });
    const listed = await (await api.get(`${base}/api/campaigns/${table.id}/dm/clues`)).json();
    check(listed.clues.some((clue) => clue.deliveredAt), "the server keeps the clue as given");
    // The transcript stands beside the panel on a desktop; a phone shows one
    // column at a time, and this one is the panel.
    if (viewport === "desktop") {
      const chronicle = page.getByText("A clue: A torn page in the reeve's ledger").locator("visible=true").first();
      await eventually(() => chronicle.count(), { timeoutMs: 20_000, label: "the chronicle's line for the clue" });
    }
    await t.shot("gm-secrets");
    await axeBothThemes(t, "[data-story-clues]", "the GM's secrets");

    // ---- the Next session page ----
    await t.open(`/campaigns/${table.id}/next-session`);
    const sheet = page.locator("[data-next-session]").first();
    await eventually(() => sheet.locator("[data-next-section]").count(), { timeoutMs: 30_000, label: "the Next session sheet" });
    const start = sheet.locator(`[data-next-section="start"]`).first();
    check(/The ritual at the weir/.test((await start.textContent()) ?? ""), "the filled clock is the strong start");
    const threads = ((await sheet.locator(`[data-next-section="threads"]`).first().textContent()) ?? "").replace(/\s+/g, " ");
    check(/Find the miller's daughter/.test(threads), "the open quest is a loose thread");
    const secretBlock = ((await sheet.locator(`[data-next-section="secrets"]`).first().textContent()) ?? "").replace(/\s+/g, " ");
    check(/The reeve sold the miller's daughter/.test(secretBlock) && /No clue left to give/.test(secretBlock), "the open secret shows it has no clue left");
    await t.shot("next-session");
    await axeBothThemes(t, "[data-next-session]", "the Next session page");
    await t.tap(start.locator("a").first());
    await eventually(async () => /panel=story&section=clocks/.test((await t.url()).search), { label: "the line's link back" });
    await eventually(() => page.locator(`${root}[data-story-clocks]`).locator("visible=true").count(), { timeoutMs: 45_000, label: "the clocks it links to" });

    // Leave the clock as the seed made it, for a second pass of the run.
    await api.post(`${base}/api/campaigns/${table.id}/dm/clocks/${table.ritual}`, { data: { by: -2 } });
  },
};

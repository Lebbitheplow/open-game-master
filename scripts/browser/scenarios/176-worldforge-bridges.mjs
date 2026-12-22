// WorldForge and the features built beside it, seen from the story's seat.
//
// At a table: a Codex entry opens the same person's World page and the World
// page opens their Codex entry (a door each way, finger-sized, reachable by
// keyboard); Rename everywhere lists WorldForge's own texts as a group of
// its own; a place's World page shows what has happened to it with the chip
// the region map uses, and its "located in" link beside the region map's
// Part of, applied with one press. In a workshop: saving a WorldForge file
// says what that file has no place for.
import { axeViolations, check, eventually, laidOutBox, openPanelTab, settle, untilStill } from "../lib.mjs";

async function axeBothThemes(t, selector, label) {
  const { page } = t;
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await untilStill(page);
    const violations = await axeViolations(page, selector);
    check(violations.length === 0, `${label} passes axe in the ${theme} theme: ${JSON.stringify(violations).slice(0, 400)}`);
    if (theme === "light") await t.shot(`${label.replace(/[^a-z]+/gi, "-").toLowerCase()}-day`);
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
}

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
  name: "worldforge-bridges",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const stamp = Date.now().toString(36);
    const table = ids.codexTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    const world = await (await api.get(`${campaign}/world`)).json();
    const named = (name) => world.entities.find((entity) => entity.name === name);
    const marla = named("Marla Venn");
    const inn = named("The Gilded Goose");
    const cellar = named("Goose Cellar");
    check(marla && inn && cellar, "the seeded table's people and places are World entries");
    const entityUrl = (ref) => `${campaign}/world/entities/${encodeURIComponent(ref)}`;
    const linkId = `l_in_${stamp}`;
    let shopId = "";
    try {
      const written = await api.patch(entityUrl(marla.ref), { data: { article: "Marla Venn keeps two ledgers, one of them true.", notes: "Play Marla Venn as tired." } });
      check(written.ok(), `Marla's World page has an article (${written.status()})`);
      const linked = await api.patch(`${campaign}/world`, { data: { links: [{ id: linkId, from: cellar.ref, to: inn.ref, label: "located in", veracity: "known", oneway: false, rank: "" }] } });
      check(linked.ok(), `the cellar is located in the inn, as a World link (${linked.status()})`);
      const troubled = await api.put(`${campaign}/places/${table.inn}`, { data: { kind: "besieged", factionId: "", why: "The harbour guard closed the street." } });
      check(troubled.ok(), `the inn is besieged (${troubled.status()})`);

      // The Codex entry opens the same person's World page.
      await t.open(`/campaigns/${table.id}`);
      const list = await openCodex(t);
      const row = list.locator("[data-codex-row]").filter({ hasText: "Marla Venn" }).first();
      await eventually(() => row.count(), { timeoutMs: 20_000, label: "Marla in the codex" });
      await t.tap(row);
      const sheet = page.getByRole("dialog").filter({ hasText: "Only you see this" }).locator("visible=true").first();
      await eventually(() => sheet.count(), { timeoutMs: 20_000, label: "Marla's codex entry" });
      const toWorld = sheet.locator('[data-testid="codex-open-world"]');
      await eventually(() => toWorld.count(), { label: "the door to her World page" });
      await toWorld.scrollIntoViewIfNeeded();
      const doorBox = await laidOutBox(toWorld);
      check(doorBox && doorBox.height >= 40, `Open in World is a finger-sized target (${doorBox?.height})`);
      await untilStill(page);
      await t.shot("codex-entry-door");
      // By keyboard: focus and Enter.
      await toWorld.focus();
      check(await toWorld.evaluate((node) => node === document.activeElement), "the door takes keyboard focus");
      await page.keyboard.press("Enter");
      const panel = page.locator(`${root}[data-world-at="table"]`).locator("visible=true").first();
      await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the World tab" });
      const entry = panel.locator('[data-tour="world-entry"]').first();
      await eventually(async () => (await entry.count()) && /Marla Venn/.test(await entry.locator("h3").first().innerText()), { timeoutMs: 30_000, label: "Marla's World page, opened from the Codex" });
      check(/keeps two ledgers/.test(await entry.innerText()), "with her article");
      await untilStill(page);
      await t.shot("world-from-codex");

      // And the World page opens her Codex entry.
      const toCodex = entry.locator('[data-testid="world-open-codex"]');
      check((await toCodex.count()) === 1, "the World page has a door to the Codex");
      if (viewport === "phone") {
        const box = await laidOutBox(toCodex);
        check(box && box.height >= 40, `Codex is a finger-sized target on a phone (${box?.height})`);
      }
      await toCodex.focus();
      check(await toCodex.evaluate((node) => node === document.activeElement), "the Codex door takes keyboard focus");
      await page.keyboard.press("Enter");
      const back = page.getByRole("dialog").filter({ hasText: "Only you see this" }).locator("visible=true").first();
      await eventually(async () => (await back.count()) && /Marla Venn/.test(await back.innerText()), { timeoutMs: 30_000, label: "Marla's codex entry, opened from the World tab" });
      await untilStill(page);
      await t.shot("codex-from-world");

      // Rename everywhere lists WorldForge's texts as their own group. Nothing is applied.
      await t.tap(back.getByRole("button", { name: "Rename everywhere" }));
      const rename = page.getByRole("dialog").filter({ hasText: "New name" }).locator("visible=true").first();
      await eventually(() => rename.count(), { label: "the rename dialog" });
      await rename.locator("input").first().fill("Mirela Venn");
      await t.tap(rename.getByRole("button", { name: "See what changes" }));
      const preview = page.getByRole("list", { name: "What changes, by where" }).locator("visible=true").first();
      await eventually(() => preview.count(), { timeoutMs: 20_000, label: "the grouped preview" });
      const group = preview.locator("li", { hasText: "WorldForge" }).first();
      await eventually(() => group.count(), { label: "WorldForge as a group of the preview" });
      const words = await group.innerText();
      check(/2 changes/.test(words), `her article and notes are counted (${words.slice(0, 160)})`);
      check(/Mirela Venn keeps two ledgers/.test(words), "with her article as a sample line");
      await group.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("rename-preview-worldforge");
      await page.keyboard.press("Escape");
      await settle(page);
      if (await page.getByRole("dialog").locator("visible=true").count()) await page.keyboard.press("Escape");
      await settle(page);
      check((await (await api.get(entityUrl(marla.ref).replace(/\/entities\/.*/, ""))).json()).entities.find((entity) => entity.ref === marla.ref).name === "Marla Venn", "nothing was renamed by looking");

      // The inn's World page: what has happened to it, and its parts.
      const openEntry = async (ref, name) => {
        await openPanelTab(t, "story");
        await page.evaluate(([key, value]) => sessionStorage.setItem(key, value), [`odm:world-place:${table.id}`, JSON.stringify({ view: "wiki", entry: ref })]);
        await openPanelTab(t, "world");
        await eventually(async () => (await entry.count()) && (await entry.locator("h3").first().innerText()).includes(name), { timeoutMs: 30_000, label: `${name}'s World page` });
      };
      await openEntry(inn.ref, "The Gilded Goose");
      const standing = entry.locator('[data-testid="world-place-standing"]');
      await eventually(() => standing.locator('[data-place-state="besieged"]').count(), { timeoutMs: 20_000, label: "the inn's state on its World page" });
      check(/Besieged/.test(await standing.innerText()), "in the words the region map uses");
      check(/closed the street/.test(await standing.innerText()), "with why");
      const moving = await standing.locator("[data-place-state]").first().evaluate((node) => node.getAnimations().length > 0 || getComputedStyle(node).animationName !== "none");
      check(moving, "the chip arrives with the motion the place card gives it");
      await untilStill(page);
      await t.shot("place-state-on-world-page");
      await axeBothThemes(t, '[data-tour="world-entry"]', "a place's World page");

      // The cellar: its located in link beside the region map's Part of.
      await openEntry(cellar.ref, "Goose Cellar");
      const inPlay = entry.locator('[data-testid="world-in-play-parent"]');
      await eventually(() => inPlay.count(), { timeoutMs: 20_000, label: "Part of, in play" });
      const candidate = inPlay.locator('[data-testid="world-in-play-link"]').first();
      const before = await candidate.getAttribute("data-state");
      if (before !== "same") {
        const use = inPlay.getByRole("button", { name: /Use The Gilded Goose in play/ });
        check((await use.count()) === 1, `the link is offered into play (${before})`);
        await t.tap(use);
      }
      await eventually(async () => (await inPlay.locator('[data-testid="world-in-play-link"]').first().getAttribute("data-state")) === "same", { timeoutMs: 20_000, label: "play agrees with the link" });
      check(/The Gilded Goose/.test(await inPlay.locator('[data-testid="world-in-play-current"]').innerText()), "Part of reads the inn");
      check(/Part of\s+The Gilded Goose/.test(await entry.getByRole("group", { name: "At the table" }).innerText()), "and shows among the place's facts");
      const places = (await (await api.get(`${campaign}/overworld`)).json().catch(() => ({}))) ?? {};
      check(JSON.stringify(places).includes("Goose Cellar"), "the region map still knows the cellar");
      await untilStill(page);
      await t.shot("part-of-in-play");
      await axeBothThemes(t, '[data-testid="world-in-play"]', "Part of in play");

      // A workshop: saving a WorldForge file says what the file cannot hold.
      const made = await api.post(`${base}/api/workshops`, { data: { title: `Temple notes ${stamp}`, description: "" } });
      check(made.ok(), `a workshop (${made.status()})`);
      shopId = (await made.json()).workshop.id;
      const shop = `${base}/api/campaigns/${shopId}`;
      const secretId = `sec_out_${stamp}`;
      await api.patch(`${shop}/world`, { data: { secrets: [{ id: secretId, title: `The bell rings for the drowned ${stamp}`, subject: "", notes: "", knownBy: [], partyKnows: false }] } });
      const clue = await api.post(`${shop}/dm/clues`, { data: { revelationId: secretId, text: "Wet rope in the belfry" } });
      check(clue.ok(), `a clue on the workshop's secret (${clue.status()})`);
      await t.open(`/workshop/${shopId}?system=world`);
      const save = page.locator(`${root}[data-tour="world-export"]`).locator("visible=true").first();
      await eventually(() => save.count(), { timeoutMs: 30_000, label: "Save as a WorldForge file" });
      await t.tap(save);
      const outside = page.locator(`${root}[data-testid="world-export-outside"]`).locator("visible=true").first();
      await eventually(() => outside.count(), { timeoutMs: 20_000, label: "what the file has no place for" });
      const said = await page.locator(`${root}[data-testid="world-export-losses"]`).locator("visible=true").first().innerText();
      check(/1 clue/.test(said), `the clue is named (${said.slice(0, 200)})`);
      check(/workshop bundle carries all of it/.test(said), "and the bundle that carries it");
      check(!/storyboard/.test(said), "with nothing said of a storyboard this world does not have");
      await untilStill(page);
      await t.shot("export-says-what-stays");
      await axeBothThemes(t, '[data-testid="world-export-losses"]', "the WorldForge file note");
      await t.tap(page.locator(`${root}[data-testid="world-export-losses"]`).getByRole("button", { name: "Cancel" }));
      await eventually(async () => (await page.locator(`${root}[data-testid="world-export-losses"]`).count()) === 0, { label: "the note closed" });
    } finally {
      if (shopId) await api.delete(`${base}/api/workshops/${shopId}`).catch(() => {});
      await api.put(`${campaign}/places/${table.inn}`, { data: { kind: null, why: "" } }).catch(() => {});
      await api.patch(`${campaign}/world`, { data: { links: [] } }).catch(() => {});
      await api.patch(entityUrl(marla.ref), { data: { article: "", notes: "" } }).catch(() => {});
    }
  },
};

// The web of what the party knows (src/lib/worldforge/party-web.ts), for
// whoever runs the story at a table. The Web view has a switch, "What the
// party knows". Off, the web is the GM's own: every entry and every link.
// On, it is cut down to what the players have received: the people the
// party has heard of, with the one they have not left out; a link only once
// it is marked as known to the party, however well they know both ends; a
// blank ring, with no name under it, for the entry one link beyond; and one
// line that counts it. The chosen entry's card offers its links to tick, and
// a tick draws the link at once. A player at the same table is sent none of
// it. A workshop has no party and no switch. The party's web adds no axe finding to
// the GM's own by night or by day, and on a phone the page does not scroll sideways.
import { axeViolations, check, eventually, newContext, openPanelTab, signIn, untilStill } from "../lib.mjs";

export default {
  name: "world-party-web",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root, ids } = t;
    const stamp = `${Date.now().toString(36)}${t.viewport[0]}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    const table = `${base}/api/campaigns/${ids.quietId}`;
    const theme = async (name) => {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), name);
      await untilStill(page).catch(() => undefined);
    };
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const made = [];
    const entry = async (campaign, data) => {
      const answer = await api.post(`${campaign}/world/entities`, { data });
      check(answer.ok(), `the entry ${data.name} was made (${answer.status()})`);
      const entity = (await answer.json()).entity;
      if (campaign === table) made.push(entity.ref);
      return entity;
    };
    const playerContext = await newContext(page.context().browser(), t.viewport, { app: false });
    const linkIds = [`l_wed_${stamp}`, `l_kin_${stamp}`, `l_oath_${stamp}`];
    try {
      const mira = await entry(table, { typeId: "t_character", name: `Mira Vance ${stamp}`, tagline: "Keeps the sluice." });
      const ivo = await entry(table, { typeId: "t_character", name: `Ivo Vance ${stamp}`, tagline: "A ferryman." });
      const oswin = await entry(table, { typeId: "t_character", name: `Oswin Grey ${stamp}`, tagline: "Nobody has seen him yet." });
      const pact = await entry(table, { typeId: "t_history", name: `The Tide Pact ${stamp}`, text: "Sworn on the sea wall." });
      // The table has heard of two of the three people.
      for (const person of [mira, ivo]) {
        const shown = await api.patch(`${table}/codex/person/${person.id}`, { data: { shown: true } });
        check(shown.ok(), `${person.name} shown to the players (${shown.status()})`);
      }
      const before = (await (await api.get(`${table}/world`)).json()).doc.links;
      const link = (id, from, to, label) => ({ id, from, to, label, veracity: "known", oneway: false, rank: "" });
      const seeded = await api.patch(`${table}/world`, {
        data: { links: [...before, link(linkIds[0], mira.ref, ivo.ref, "spouse of"), link(linkIds[1], ivo.ref, oswin.ref, "sibling of"), link(linkIds[2], mira.ref, pact.ref, "sworn to")] },
      });
      check(seeded.ok(), `three links, none marked (${seeded.status()})`);

      await t.open(`/campaigns/${ids.quietId}`);
      await openPanelTab(t, "world");
      const panel = page.locator(`${root}[data-world-at="table"]`).locator("visible=true").first();
      await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the World tab's panel" });
      await t.tap(page.locator(`${root}[data-tour="world-view-web"]`).locator("visible=true").first());
      const web = panel.locator('[data-tour="world-web"]').first();
      const node = (entity) => web.getByRole("button", { name: entity.name, exact: true });
      await eventually(() => node(oswin).count(), { timeoutMs: 30_000, label: "the GM's web" });

      // ---- off: the web as it always was ----
      const toggle = panel.locator('[data-testid="web-party-switch"]');
      check((await toggle.getAttribute("aria-pressed")) === "false", "the switch starts off");
      check((await panel.locator('[data-testid="web-party-count"]').count()) === 0, "no count while it is off");
      check((await web.locator('[data-testid="web-party-outline"]').count()) === 0, "and no blank ring");
      for (const entity of [mira, ivo, oswin, pact]) check((await node(entity).count()) === 1, `the GM's web shows ${entity.name}`);
      await web.scrollIntoViewIfNeeded();
      await t.shot("off-dark");
      // What axe already says of the GM's own web with an entry chosen (the
      // shared type chip's colour on its card): the party's web is held to
      // adding nothing to it.
      await t.tap(node(mira));
      await eventually(() => web.getByRole("button", { name: /Open in the wiki/ }).count(), { label: "the chosen entry's card" });
      const already = new Set((await axeViolations(page, `${root}[data-tour="world-web"]`)).map((violation) => violation.id));

      // ---- on: what the party knows ----
      await t.tap(toggle);
      const count = panel.locator('[data-testid="web-party-count"]');
      await eventually(() => count.count(), { timeoutMs: 20_000, label: "the count line" });
      check((await toggle.getAttribute("aria-pressed")) === "true", "the switch says it is on");
      await eventually(() => node(mira).count(), { label: "the party's web" });
      check((await node(ivo).count()) === 1, "both people the party has heard of are there");
      check((await node(oswin).count()) === 0, "the one they have not heard of is not");
      check(!(await web.innerText()).includes("Oswin"), "nor is his name anywhere in the web");
      check((await web.locator('[data-testid="web-party-outline"]').count()) >= 1, "a blank ring stands one link beyond");
      check((await web.locator('[data-testid="web-party-outline"] text').count()) === 0, "with nothing written under it");
      check(!/spouse of/.test(await web.locator("svg").first().textContent()), "the link between two known people is not drawn until it is marked");
      check(/ and 0 of \d+ links\./.test(await count.innerText()), `the count says no link is known: ${await count.innerText()}`);
      await web.scrollIntoViewIfNeeded();
      await t.shot("on-unmarked-dark");

      // ---- a tick on the chosen entry's card draws the link ----
      await t.tap(node(mira));
      const ticks = web.locator('[data-testid="web-party-links"]');
      await eventually(() => ticks.count(), { label: "the chosen entry's links to tick" });
      check(/spouse of/.test(await ticks.innerText()), `the card offers the link to tick: ${await ticks.innerText()}`);
      check(!/Oswin/.test(await ticks.innerText()), "and no link to someone the party does not know");
      const box = ticks.locator("label", { hasText: "spouse of" }).locator('input[type="checkbox"]');
      check(!(await box.isChecked()), "unticked to start");
      await t.tap(box);
      await eventually(async () => /spouse of/.test(await web.locator("svg").first().textContent()), { label: "the marked link drawn, with its words" });
      await eventually(async () => / and 1 of \d+ links\./.test(await count.innerText()), { label: "the count follows" });
      const stored = (await (await api.get(`${table}/world`)).json()).doc.links;
      check(stored.find((row) => row.id === linkIds[0])?.partyKnows === true, "the mark is saved on the link");
      check(stored.filter((row) => linkIds.includes(row.id) && row.partyKnows).length === 1, "and on no other");
      for (const mode of ["dark", "light"]) {
        await theme(mode);
        const found = (await axeViolations(page, `${root}[data-tour="world-web"]`)).filter((violation) => !already.has(violation.id));
        check(!found.length, `axe on the party's web, beyond the GM's own, by ${mode === "dark" ? "night" : "day"}: ${found.map((violation) => `${violation.id}: ${violation.help}`).join("; ").slice(0, 400)}`);
        // The web is wider than the table's side column and scrolls sideways:
        // bring the drawn link into sight for the picture.
        await web.scrollIntoViewIfNeeded();
        await node(mira).evaluate((el) => el.scrollIntoView({ inline: "center", block: "nearest" }));
        await t.shot(`on-marked-${mode}`);
      }
      await theme("dark");
      if (t.viewport === "phone") check((await sideways()) <= 1, `the page scrolls sideways on a phone by ${await sideways()}px`);

      // ---- off again: everything back ----
      await t.tap(toggle);
      await eventually(() => node(oswin).count(), { label: "the whole web again" });
      check((await panel.locator('[data-testid="web-party-count"]').count()) === 0, "the count goes with the switch");
      check((await web.locator('[data-testid="web-party-outline"]').count()) === 0, "and the blank rings");

      // ---- a player is sent none of it ----
      await signIn(playerContext, base, ids.player, ids.password);
      const refused = await playerContext.request.get(`${table}/world`);
      check(refused.status() === 403, `the player's world request answered ${refused.status()}`);
      for (const route of ["lore", "factions", "world/atlas/party", "codex"]) {
        const answer = await playerContext.request.get(`${table}/${route}`);
        const text = await answer.text();
        check(!text.includes("partyKnows") && !text.includes(linkIds[0]), `the player's ${route} answer carries no link and no mark`);
      }

      // ---- a workshop has no party, so no switch ----
      const shop = await api.post(`${base}/api/workshops`, { data: { title: `No party here ${stamp}`, description: "" } });
      check(shop.ok(), `a workshop for the check (${shop.status()})`);
      const shopId = (await shop.json()).workshop.id;
      try {
        const a = await entry(`${base}/api/campaigns/${shopId}`, { typeId: "t_character", name: `Shop Mira ${stamp}` });
        const b = await entry(`${base}/api/campaigns/${shopId}`, { typeId: "t_character", name: `Shop Ivo ${stamp}` });
        await api.patch(`${base}/api/campaigns/${shopId}/world`, { data: { links: [link(`l_shop_${stamp}`, a.ref, b.ref, "spouse of")] } });
        await t.open(`/workshop/${shopId}?system=world&view=web`);
        const shopWeb = page.locator(`${root}[data-tour="world-web"]`).locator("visible=true").first();
        await eventually(() => shopWeb.getByRole("button", { name: a.name, exact: true }).count(), { timeoutMs: 30_000, label: "the workshop's web" });
        check((await page.locator(`${root}[data-testid="web-party-switch"]`).count()) === 0, "the workshop's web has no party switch");
      } finally {
        await api.delete(`${base}/api/workshops/${shopId}`);
      }
    } finally {
      const now = await api.get(`${table}/world`);
      if (now.ok()) await api.patch(`${table}/world`, { data: { links: (await now.json()).doc.links.filter((row) => !linkIds.includes(row.id)) } });
      for (const ref of made) await api.delete(`${table}/world/entities/${encodeURIComponent(ref)}`);
      await playerContext.close().catch(() => {});
    }
  },
};

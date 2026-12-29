// The web of what the party knows, as a player reads it
// (src/app/campaigns/[campaignId]/PartyWebPanel.tsx, /world/party-web). Story
// has a section, Web, at every seat. Signed in as a player: the two people
// the party has heard of and the lore it may read stand there by name; the
// one link the GM marked is drawn with its words and the unmarked one is
// not; the person nobody has met is a blank ring with nothing under it, and
// his name is in nothing the host sent this page; nothing in the view marks
// or edits; a chosen entry opens its own page in the Codex; a mark the GM
// sets shows without a reload; a party that knows nothing reads a plain
// sentence. By night and by day, with no axe finding, and on a phone the
// page does not scroll sideways.
import { axeViolations, check, enterApp, eventually, newContext, openPanelTab, pageHarness, seeAllTours, signIn, untilStill } from "../lib.mjs";

export default {
  name: "world-party-web-players",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { base, api, ids, app, viewport } = t;
    const stamp = `${Date.now().toString(36)}${viewport[0]}`;
    const table = `${base}/api/campaigns/${ids.quietId}`;
    const made = [];
    const entry = async (data) => {
      const answer = await api.post(`${table}/world/entities`, { data });
      check(answer.ok(), `the entry ${data.name} was made (${answer.status()})`);
      const entity = (await answer.json()).entity;
      made.push(entity.ref);
      return entity;
    };
    const linkIds = [`l_wed_${stamp}`, `l_kin_${stamp}`, `l_oath_${stamp}`];
    const context = await newContext(t.page.context().browser(), viewport, { app });
    const page = await context.newPage();
    const seat = pageHarness({ page, base, ids: { ...ids, lead: ids.player }, app, viewport, outDir: "", tag: "player", api: context.request });
    // Everything the host sends the player's page about the table.
    const sent = [];
    page.on("response", async (response) => {
      if (response.url().startsWith(table) && /json/.test(response.headers()["content-type"] ?? "")) sent.push({ url: response.url().slice(base.length), text: await response.text().catch(() => "") });
    });
    const theme = async (name) => {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), name);
      await untilStill(page).catch(() => undefined);
    };
    const shot = (name) => page.screenshot({ path: t.shotPath(name), fullPage: false }).catch(() => {});
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    try {
      const mira = await entry({ typeId: "t_character", name: `Mira Vance ${stamp}`, tagline: "Keeps the sluice." });
      const ivo = await entry({ typeId: "t_character", name: `Ivo Vance ${stamp}`, tagline: "A ferryman." });
      const oswin = await entry({ typeId: "t_character", name: `Oswin Grey ${stamp}`, tagline: "Nobody has seen him yet." });
      const pact = await entry({ typeId: "t_history", name: `The Tide Pact ${stamp}`, text: "Sworn on the sea wall." });
      for (const person of [mira, ivo]) {
        const shown = await api.patch(`${table}/codex/person/${person.id}`, { data: { shown: true } });
        check(shown.ok(), `${person.name} shown to the players (${shown.status()})`);
      }
      const before = (await (await api.get(`${table}/world`)).json()).doc.links;
      const link = (id, from, to, label, extra = {}) => ({ id, from, to, label, veracity: "known", oneway: false, rank: "", ...extra });
      // One marked (a false belief the party holds), one to a stranger, one
      // between two known entries that nobody marked.
      const seeded = await api.patch(`${table}/world`, {
        data: { links: [...before, link(linkIds[0], mira.ref, ivo.ref, "spouse of", { veracity: "believed", partyKnows: true }), link(linkIds[1], ivo.ref, oswin.ref, "sibling of"), link(linkIds[2], mira.ref, pact.ref, "sworn to")] },
      });
      check(seeded.ok(), `three links, one marked (${seeded.status()})`);

      if (app) {
        await enterApp(page, new URL(t.page.url()).origin, base, { ...ids, lead: ids.player }, t.touch);
      } else {
        await signIn(context, base, ids.player, ids.password);
        await seeAllTours(context.request, base);
      }
      await seat.open(`/campaigns/${ids.quietId}`);
      await openPanelTab(seat, "story");
      const section = page.locator(`${seat.root}.session-subtab`, { hasText: /^\s*Web\s*$/ }).locator("visible=true").first();
      await eventually(() => section.count(), { timeoutMs: 30_000, label: "Story's Web section" });
      await seat.tap(section);
      const web = page.locator(`${seat.root}[data-testid="party-web"]`).locator("visible=true").first();
      const node = (entity) => web.getByRole("button", { name: entity.name, exact: true });
      await eventually(() => node(mira).count(), { timeoutMs: 30_000, label: "the party's web" });

      // ---- what is drawn ----
      check((await node(ivo).count()) === 1, "both people the party has heard of are there");
      check((await node(pact).count()) === 1, "and the lore it may read");
      check((await node(oswin).count()) === 0, "the one nobody has met is not");
      const drawn = async () => (await web.locator("svg").first().textContent()) ?? "";
      check(/spouse of/.test(await drawn()), "the marked link is drawn with its words");
      check(!/sworn to/.test(await drawn()), "the unmarked link between two known entries is not");
      check(!/sibling of/.test(await drawn()), "nor the words of the link to a stranger");
      check((await web.locator('[data-testid="web-party-outline"]').count()) === 1, "one blank ring stands one link beyond");
      check((await web.locator('[data-testid="web-party-outline"] text').count()) === 0, "with nothing written under it");
      check((await web.locator(".wf-edge-dashed").count()) === 0, "a false belief the party holds is drawn as any link");
      check((await web.locator('input, [data-testid="web-party-switch"], [data-testid="web-party-links"]').count()) === 0, "nothing in the view marks or edits");
      await web.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      for (const mode of ["dark", "light"]) {
        await theme(mode);
        const found = await axeViolations(page, `${seat.root}[data-testid="party-web"]`);
        check(!found.length, `axe on the players' web by ${mode === "dark" ? "night" : "day"}: ${found.map((violation) => `${violation.id}: ${violation.help}`).join("; ").slice(0, 400)}`);
        await node(mira).evaluate((el) => el.scrollIntoView({ inline: "center", block: "nearest" }));
        await shot(`web-${mode}`);
      }
      await theme("dark");
      if (viewport === "phone") check((await sideways()) <= 1, `the page scrolls sideways on a phone by ${await sideways()}px`);

      // ---- a mark the GM sets shows without a reload ----
      const now = (await (await api.get(`${table}/world`)).json()).doc.links;
      const marked = await api.patch(`${table}/world`, { data: { links: now.map((row) => (row.id === linkIds[2] ? { ...row, partyKnows: true } : row)) } });
      check(marked.ok(), `the GM marks a second link (${marked.status()})`);
      await eventually(async () => /sworn to/.test(await drawn()), { timeoutMs: 20_000, label: "the newly marked link, drawn at the player's seat" });

      // ---- a chosen entry opens its own page ----
      await seat.tap(node(mira));
      const card = web.locator('[data-testid="party-web-chosen"]');
      await eventually(() => card.count(), { label: "the chosen entry's card" });
      check((await card.innerText()).includes(mira.name), "the card names the entry");
      await card.scrollIntoViewIfNeeded();
      await shot("chosen-dark");
      await seat.tap(card.locator('[data-testid="party-web-open"]'));
      await eventually(async () => (await page.locator(`${seat.root}[data-codex-panel]`).count()) > 0 && (await page.getByText(mira.name).count()) > 0, { timeoutMs: 20_000, label: "the Codex, open on the chosen person" });

      // ---- nothing the host sent this page names what the party does not know ----
      await untilStill(page).catch(() => undefined);
      const answered = sent.filter((row) => row.url.endsWith("/world/party-web"));
      check(answered.length >= 2, `the web was read again after the mark (${answered.length} reads)`);
      for (const row of sent) {
        check(!row.text.includes(oswin.name) && !row.text.includes(oswin.id), `${row.url} names the stranger`);
        check(!row.text.includes("sibling of") && !row.text.includes(linkIds[1]), `${row.url} carries the link to the stranger`);
        check(!row.text.includes("partyKnows") && !row.text.includes('"veracity"'), `${row.url} carries a mark or a truth`);
      }
      check(!sent.some((row) => /\/world(\?|$)/.test(row.url) || row.url.includes("/world/player-view")), "the player's page never asked for the world's document");
      // The app's player is signed in with a token this request does not carry.
      if (app) await signIn(context, base, ids.player, ids.password);
      const refused = await context.request.get(`${table}/world`);
      check(refused.status() === 403, `the player's world request answered ${refused.status()}`);

      // ---- a party that knows nothing ----
      await page.route("**/world/party-web", (route) => route.fulfill({ json: { entries: [], links: [], outlines: [], ties: [] } }));
      await seat.open(`/campaigns/${ids.quietId}`);
      await openPanelTab(seat, "story");
      await seat.tap(page.locator(`${seat.root}.session-subtab`, { hasText: /^\s*Web\s*$/ }).locator("visible=true").first());
      const empty = page.getByText("Your party knows nothing of this world yet.").locator("visible=true").first();
      await eventually(() => empty.count(), { timeoutMs: 30_000, label: "the empty web's sentence" });
      await empty.scrollIntoViewIfNeeded();
      for (const mode of ["dark", "light"]) {
        await theme(mode);
        await shot(`empty-${mode}`);
      }
      await page.unroute("**/world/party-web");
      check(!seat.fails.length, `the player's page had no error: ${seat.fails.join("; ").slice(0, 300)}`);
    } finally {
      const now = await api.get(`${table}/world`);
      if (now.ok()) await api.patch(`${table}/world`, { data: { links: (await now.json()).doc.links.filter((row) => !linkIds.includes(row.id)) } });
      for (const ref of made) await api.delete(`${table}/world/entities/${encodeURIComponent(ref)}`);
      await context.close().catch(() => {});
    }
  },
};

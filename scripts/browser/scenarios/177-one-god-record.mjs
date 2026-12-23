// A god is one record. In a workshop, lore about a god offers "Make this a
// god characters can worship": the page says what will happen before it does
// anything, a secret one becomes a god the party has not heard of, one that
// Factions already has is joined, and the wiki opens on the god. At a table,
// a god the party has not heard of is marked for the GM and is sent to no
// player until the GM shows it.
import { axeViolations, check, enterApp, eventually, laidOutBox, newContext, pageHarness, seeAllTours, signIn, untilStill } from "../lib.mjs";

async function axeBothThemes(page, selector, label) {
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
  name: "one-god-record",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api, ids, viewport, app } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "factions"].map((tool) => ({ id: `workshop-${tool}`, version: 1, how: "ended" })) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: "One god record", description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${id}`;
    const world = async () => (await api.get(`${shop}/world`)).json();
    const entry = page.locator(`${root}[data-tour="world-entry"]`).locator("visible=true").first();
    const offer = page.locator(`${root}[data-testid="god-from-lore"]`).locator("visible=true").first();
    const dialog = page.getByRole("dialog").filter({ has: page.locator('[data-testid="god-move"]') }).locator("visible=true").first();
    try {
      // The world as one from before still holds it: a lore type for gods.
      const { doc } = await world();
      const typed = await api.patch(`${shop}/world`, { data: { types: [...doc.types, { id: "t_deity", name: "Deity", color: "#d08a3c", shelf: "lore", loreCategory: "religion", fields: [{ id: "f_domains", name: "Domains", kind: "text", options: [], authorOnly: false, role: "" }] }] } });
      check(typed.ok(), `the older lore type (${typed.status()})`);
      const write = async (name, text) => (await (await api.post(`${shop}/world/entities`, { data: { typeId: "t_deity", name, text, fields: { f_domains: "Knowledge" } } })).json()).entity;
      const open = await write("Asterelle", "She counts the stars over the fens, and misses one.");
      const secret = await write("Orcaval", "The god nobody in the valley will admit to.");
      const twice = await write("The Tidemother", "Her priests wade in at dusk.");
      const kept = await api.patch(`${shop}/lore/${secret.id}`, { data: { visibility: "dm" } });
      check(kept.ok(), `one is the GM's alone (${kept.status()})`);
      const own = await api.post(`${shop}/factions`, { data: { name: "The Tidemother", kind: "deity", blurb: "She keeps the drowned." } });
      check(own.ok(), `Factions has one of them already (${own.status()})`);
      const onPage = async (ref, name) => {
        await t.open(`/workshop/${id}?system=world&view=wiki&entry=${encodeURIComponent(ref)}`);
        await eventually(async () => (await entry.count()) && (await entry.locator("h3").first().innerText()).includes(name), { timeoutMs: 45_000, label: `${name}'s page` });
      };
      const ask = async () => {
        await eventually(() => offer.count(), { timeoutMs: 20_000, label: "the offer on lore about a god" });
        const button = offer.getByRole("button", { name: "Make this a god characters can worship" });
        const box = await laidOutBox(button);
        check(box && box.height >= 40, `a finger-sized button (${box?.height})`);
        await button.focus();
        await page.keyboard.press("Enter");
        await eventually(() => dialog.count(), { timeoutMs: 20_000, label: "what it would change" });
      };

      // Known lore: said, left alone, then done.
      await onPage(open.ref, "Asterelle");
      await offer.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("offer");
      await axeBothThemes(page, '[data-testid="god-from-lore"]', "the offer");
      await ask();
      const arriving = await dialog.evaluate((node) => node.getAnimations({ subtree: true }).length > 0 || getComputedStyle(node).animationName !== "none");
      check(arriving, "the dialog arrives with motion");
      const says = await dialog.innerText();
      check(/Make Asterelle a god\?/.test(says) && /cannot be undone/.test(says) && /players will see its name/.test(says), `it says what happens first (${says.slice(0, 200)})`);
      await untilStill(page);
      await t.shot("known-god");
      await axeBothThemes(page, '[role="dialog"]', "the dialog");
      await t.tap(dialog.getByRole("button", { name: "Leave it as lore" }));
      await eventually(async () => (await dialog.count()) === 0, { label: "the dialog closed" });
      check((await world()).entities.some((entity) => entity.ref === open.ref), "nothing changed by looking");
      await ask();
      await t.tap(dialog.getByRole("button", { name: "Make it a god" }));
      await eventually(async () => (await offer.count()) === 0 && (await entry.count()) && (await entry.locator("h3").first().innerText()).includes("Asterelle"), { timeoutMs: 30_000, label: "the god's own page" });
      const now = (await world()).entities.find((entity) => entity.name === "Asterelle");
      check(now.shelf === "faction" && now.table.god === true && !now.table.unheard, "Asterelle is a god the party may know");
      check(now.entry.fields.f_domains === "Knowledge", "with its field");
      await untilStill(page);
      await t.shot("made-a-god");

      // The GM's own secret stays one.
      await onPage(secret.ref, "Orcaval");
      await ask();
      check(/has not heard of yet/.test(await dialog.locator('[data-testid="god-move-known"]').innerText()), "a secret god is said to stay unheard of");
      await untilStill(page);
      await t.shot("secret-god");
      await t.tap(dialog.getByRole("button", { name: "Make it a god" }));
      await eventually(async () => /The party has not heard of it/.test((await entry.count()) ? await entry.innerText() : ""), { timeoutMs: 30_000, label: "the mark on the unheard god's page" });
      const hush = (await (await api.get(`${shop}/factions`)).json()).factions.find((faction) => faction.name === "Orcaval");
      check(hush.hidden === true && hush.blurb === "", "hidden, and its text is not the line players read");

      // One Factions has already: joined, not doubled.
      await onPage(twice.ref, "The Tidemother");
      await ask();
      await untilStill(page);
      await t.shot("join");
      await t.tap(dialog.getByRole("button", { name: "Join them" }));
      await eventually(async () => (await world()).entities.filter((entity) => entity.name === "The Tidemother").length === 1, { timeoutMs: 30_000, label: "one Tidemother" });
      const one = (await world()).entities.find((entity) => entity.name === "The Tidemother");
      check(one.tagline === "She keeps the drowned." && /wade in at dusk/.test(one.entry.article), "with both texts");
    } finally {
      await api.delete(`${base}/api/workshops/${id}`);
    }

    // At a table: a god nobody has heard of yet.
    const table = ids.godFavour[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const added = await api.post(`${campaign}/factions`, { data: { name: "The Sleeper Below", kind: "deity", blurb: "It dreams under the ford.", hidden: true } });
    check(added.ok(), `a god kept from the party (${added.status()})`);
    const sleeper = (await added.json()).faction.id;
    const context = await newContext(page.context().browser(), viewport, { app });
    try {
      const other = await context.newPage();
      const seat = pageHarness({ page: other, base, ids: { ...ids, lead: ids.player }, app, viewport, outDir: "", tag: "player", api: context.request });
      if (app) {
        await enterApp(other, new URL(page.url()).origin, base, { ...ids, lead: ids.player }, t.touch);
      } else {
        await signIn(context, base, ids.player, ids.password);
        await seeAllTours(context.request, base);
      }
      const factions = `/campaigns/${table.id}?panel=party&section=factions`;
      const cards = (which) => which.page.locator(`${which.root}[data-tour="factions-list"] li`);
      await seat.open(factions);
      await eventually(() => cards(seat).filter({ hasText: "The Morning Lord" }).count(), { timeoutMs: 45_000, label: "the player's factions" });
      check((await cards(seat).filter({ hasText: "The Sleeper Below" }).count()) === 0, "a player sees no unheard god");

      await t.open(factions);
      const card = cards(t).filter({ hasText: "The Sleeper Below" }).locator("visible=true").first();
      await eventually(() => card.count(), { timeoutMs: 45_000, label: "the GM's card of it" });
      check(/The party has not heard of it/.test(await card.innerText()), "marked for the GM");
      await card.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("unheard-card");
      await axeBothThemes(page, '[data-tour="factions-list"]', "the factions with an unheard god");
      // From the card's menu, or by the switch in its form where no mouse is.
      if (viewport === "desktop") {
        await card.click({ button: "right", position: { x: 80, y: 12 } });
        await t.tap(page.getByRole("menuitem", { name: "Show it to the party" }).locator("visible=true").first());
      } else {
        await t.tap(card.getByRole("button", { name: /Edit/ }).first());
        const form = page.locator(`${root}[data-testid="faction-hidden"]`).locator("visible=true").first();
        await eventually(() => form.count(), { timeoutMs: 20_000, label: "the switch in the form" });
        await form.scrollIntoViewIfNeeded();
        await untilStill(page);
        await t.shot("unheard-switch");
        await t.tap(form.getByRole("switch", { name: "The party has not heard of it yet" }));
        await t.tap(page.locator(`${root}button`, { hasText: /^\s*Save/ }).locator("visible=true").first());
      }
      await eventually(async () => !/The party has not heard of it/.test(await card.innerText()), { timeoutMs: 20_000, label: "the mark gone" });
      // The player's page hears of it by itself.
      await eventually(() => cards(seat).filter({ hasText: "The Sleeper Below" }).count(), { timeoutMs: 30_000, label: "the god on the player's page once shown" });
      check(!seat.fails.length, `behind the player's page: ${seat.fails.slice(0, 5).join("; ")}`);
    } finally {
      await context.close().catch(() => undefined);
      await api.delete(`${campaign}/factions/${sleeper}`).catch(() => {});
    }
  },
};

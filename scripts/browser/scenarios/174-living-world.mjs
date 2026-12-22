// The living world (src/lib/world): a place the GM changes shows on its card
// and in the region map's key, marked as the GM's secret until the party
// hears; the GM changes it again from the place's menu and the card plays its
// entrance; the News section shows the untold news and lets the GM tell the
// party, after which the player's own reads hold it (and nothing still
// untold); a clock's form offers the place a filled clock will change. Then
// who did it: the GM picks the party as the one that freed a held town, the
// party's standing with the faction that lost it moves by itself and its rank
// lands, the player's seat reads the party's own doing and no other cause;
// and the GM spends that faction's power, says the party brought it down, and
// the standing moves again. Checked with axe by night and by day.
//
// The table is the seed's Living World Table, one per viewport, run by the
// owner as a human GM with one player seated.
import { request } from "playwright-core";
import { axeViolations, check, eventually, laidOutBox, openPanelTab, untilStill } from "../lib.mjs";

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

// Records getAnimations() on each element matching `selector` the moment it
// enters the page: an entrance is short, and checked after the fact it has
// already finished.
async function watchEntrances(page, selector) {
  await page.evaluate((wanted) => {
    const seen = (window.__entrances ??= {});
    seen[wanted] = [];
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          for (const element of [node, ...node.querySelectorAll(wanted)]) {
            if (element.matches(wanted)) seen[wanted].push(element.getAnimations().length);
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }, selector);
}

async function entrances(page, selector) {
  return page.evaluate((wanted) => window.__entrances?.[wanted] ?? [], selector);
}

export default {
  name: "living-world",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, base, api, ids, viewport } = t;
    const table = ids.livingWorld[viewport];
    const places = `${base}/api/campaigns/${table.id}/places`;

    // A fresh secret for this pass: Fairhaven at peace, then held by the
    // Iron Hand while the party stands a road away in Millbrook.
    check((await api.put(`${places}/${table.fairhaven}`, { data: { kind: null } })).ok(), "Fairhaven returns to peace");
    const held = await api.put(`${places}/${table.fairhaven}`, { data: { kind: "held", factionId: table.ironHand, why: "The garrison opened the gates at night." } });
    check(held.ok(), `the GM's change is taken (${held.status()})`);
    check((await held.json()).place.state.heard === false, "the party, a road away, has not heard");

    // ---- the place card and the region map's key ----
    await t.open(`/campaigns/${table.id}`);
    await openPanelTab(t, "map");
    const key = page.locator(`${root}[data-testid="region-place-states"]`).locator("visible=true").first();
    await eventually(() => key.count(), { timeoutMs: 45_000, label: "the region map's key of what has changed" });
    const keyed = ((await key.textContent()) ?? "").replace(/\s+/g, " ");
    check(/Fairhaven/.test(keyed) && /Held by The Iron Hand/.test(keyed) && /only you know/.test(keyed), `the key names the place, its holder and that it is the GM's secret (${keyed.slice(0, 160)})`);

    const row = page.locator(`${root}button`, { hasText: /^Fairhaven/ }).locator("visible=true").first();
    await row.scrollIntoViewIfNeeded();
    await t.tap(row);
    const card = page.locator(`${root}[data-testid="place-state"]`).locator("visible=true").first();
    await eventually(() => card.count(), { timeoutMs: 20_000, label: "Fairhaven's card shows what happened to it" });
    check((await card.locator("[data-place-state='held']").count()) === 1, "the card says the place is held");
    check((await card.locator("[data-place-secret]").count()) === 1, "the card marks it as the GM's secret");
    await t.shot("place-card-held");
    await axeBothThemes(t, "[data-testid='place-state']", "the place card's state");

    // ---- the GM changes it from the place's menu ----
    await t.tap(page.getByRole("button", { name: "Actions for Fairhaven" }).locator("visible=true").first());
    await t.tap(page.getByRole("menuitem", { name: "What has happened here" }).first());
    const dialog = page.locator("[data-testid='place-state-dialog']").first();
    await eventually(() => dialog.count(), { label: "the What has happened dialog" });
    await t.tap(dialog.getByRole("radio", { name: /^Razed/ }).first());
    await dialog.locator("input").last().fill("Fire took the granaries.");
    await t.shot("place-state-dialog");
    await axeBothThemes(t, "[data-testid='place-state-dialog']", "the What has happened dialog");
    await watchEntrances(page, "[data-place-state='razed']");
    await t.tap(dialog.getByRole("button", { name: "Save what happened" }));
    await eventually(async () => (await dialog.count()) === 0, { label: "the dialog closed once saved" });
    const razed = card.locator("[data-place-state='razed']").first();
    await eventually(() => razed.count(), { timeoutMs: 20_000, label: "the card shows the razing" });
    const moving = await entrances(page, "[data-place-state='razed']");
    check(moving.some((count) => count > 0), `the new state plays its entrance (${moving.join(", ")} animations)`);
    check((await card.locator("[data-place-history]").count()) === 1, "the held state it replaced is in the history");
    await t.shot("place-card-razed");

    // ---- the News: the GM's untold news, told ----
    await t.open(`/campaigns/${table.id}?panel=story&section=news`);
    const news = page.locator(`${root}[data-testid="world-news"]`).locator("visible=true").first();
    await eventually(() => news.locator("[data-news-item='untold']").count(), { timeoutMs: 45_000, label: "the GM's untold news" });
    const razing = news.locator("[data-news-item='untold']", { hasText: /Fairhaven is now razed/ }).first();
    await eventually(() => razing.count(), { label: "the razing as news" });
    await t.shot("news-gm");
    await axeBothThemes(t, "[data-testid='world-news']", "the News section");
    await watchEntrances(page, "[data-news-item='heard']");
    await t.tap(razing.getByRole("button", { name: /Let the party hear/ }));
    const told = news.locator("[data-news-item='heard']", { hasText: /Fairhaven is now razed/ }).first();
    await eventually(() => told.count(), { timeoutMs: 20_000, label: "the razing, heard" });
    const entering = await entrances(page, "[data-news-item='heard']");
    check(entering.some((count) => count > 0), `the news the party now holds plays its entrance (${entering.join(", ")} animations)`);

    // ---- what the player may read ----
    const playerApi = await request.newContext();
    try {
      const signed = await playerApi.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the player signs in (${signed.status()})`);
      const theirs = await (await playerApi.get(`${base}/api/campaigns/${table.id}/news`)).json();
      check(theirs.canShare === false, "a player cannot tell the party anything");
      check(theirs.items.some((item) => /Fairhaven is now razed/.test(item.text)), "the player reads the news the GM told");
      check(theirs.items.every((item) => item.heard), "the player reads nothing still untold");
      const seen = await (await playerApi.get(places)).json();
      const fairhaven = seen.places.find((place) => place.locationId === table.fairhaven);
      check(fairhaven?.state?.kind === "razed", "the player's map shows the razing now that it is heard");
      check(seen.factions.length === 0, "a player is not sent the factions to pick from");
      const refused = await playerApi.put(`${places}/${table.fairhaven}`, { data: { kind: null } });
      check(!refused.ok(), `a player cannot change a place (${refused.status()})`);
    } finally {
      await playerApi.dispose();
    }

    // ---- who did it: the party frees a held town ----
    const factionsUrl = `${base}/api/campaigns/${table.id}/factions`;
    const ironHand = async () => (await (await api.get(factionsUrl)).json()).factions.find((faction) => faction.id === table.ironHand);
    check((await api.put(`${places}/${table.fairhaven}`, { data: { kind: "held", factionId: table.ironHand, why: "The Iron Hand marched back in." } })).ok(), "the Iron Hand holds Fairhaven again");
    const standingBefore = (await ironHand()).standing;
    await t.open(`/campaigns/${table.id}`);
    await openPanelTab(t, "map");
    const fairhavenRow = page.locator(`${root}button`, { hasText: /^Fairhaven/ }).locator("visible=true").first();
    await eventually(() => fairhavenRow.count(), { timeoutMs: 45_000, label: "Fairhaven in the Map tab" });
    await fairhavenRow.scrollIntoViewIfNeeded();
    await t.tap(fairhavenRow);
    await t.tap(page.getByRole("button", { name: "Actions for Fairhaven" }).locator("visible=true").first());
    await t.tap(page.getByRole("menuitem", { name: "What has happened here" }).first());
    const freeing = page.locator("[data-testid='place-state-dialog']").first();
    await eventually(() => freeing.count(), { label: "the What has happened dialog, again" });
    await t.tap(freeing.getByRole("radio", { name: /^At peace/ }).first());
    const cause = freeing.locator("[data-testid='place-cause']").first();
    const pick = cause.getByRole("button", { name: "Who did it" });
    check((await pick.count()) === 1, "the dialog asks who did it, with a pick");
    check(/The world on its own/.test((await pick.textContent()) ?? ""), `the world is the answer already picked (${await pick.textContent()})`);
    const target = await laidOutBox(pick);
    check(Boolean(target) && target.height >= 40, `the pick is a finger-sized target (${Math.round(target?.height ?? 0)}px)`);
    await pick.focus();
    await page.keyboard.press("Enter");
    const party = page.getByRole("menuitemradio", { name: "The party" }).first();
    await eventually(() => party.count(), { label: "the pick opens by keyboard and offers the party" });
    await watchEntrances(page, "[data-testid='place-cause'] p");
    await t.tap(party);
    await eventually(() => cause.getByText(/The party knows of it at once/).count(), { label: "the hint says what picking the party does" });
    const hinted = await entrances(page, "[data-testid='place-cause'] p");
    check(hinted.some((count) => count > 0), `the hint's change plays its entrance (${hinted.join(", ")} animations)`);
    // The dialog was checked with axe above, the pick in it; a second pass
    // here, straight after the list closed, never came to rest on a phone.
    await t.shot("place-cause-party");
    await t.tap(freeing.getByRole("button", { name: "Save what happened" }));
    await eventually(async () => (await freeing.count()) === 0, { label: "the dialog closed once saved" });
    await eventually(async () => (await ironHand()).standing === standingBefore - 2, { timeoutMs: 20_000, label: "the party's standing with the faction that lost the town fell two steps" });
    check((await ironHand()).rankId === "wanted", `the rank of grievance landed (${(await ironHand()).rankId})`);
    const said = page.getByText(/Word spreads of what the party did at Fairhaven/).first();
    await eventually(() => said.count(), { timeoutMs: 20_000, label: "the table's line that the party's doing is known" });
    const playerSeat = await request.newContext();
    try {
      check((await playerSeat.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } })).ok(), "the player signs in again");
      const seen = await (await playerSeat.get(places)).json();
      const history = seen.places.find((place) => place.locationId === table.fairhaven)?.history ?? [];
      check(history[history.length - 1]?.cause?.kind === "party", "the player's seat reads the freeing as the party's own doing");
      check(history.every((entry) => !entry.cause || entry.cause.kind === "party" || entry.cause.kind === "characters"), "no other cause reaches the player's seat");
      check(!("characters" in seen) || seen.characters.length === 0, "a player is not sent the characters to pick from");
    } finally {
      await playerSeat.dispose();
    }

    // ---- who brought it down: the faction's power spent to nothing ----
    await t.open(`/campaigns/${table.id}?panel=party&section=factions`);
    const hand = page.locator(`${root}li, ${root}article, ${root}div`).filter({ has: page.getByRole("button", { name: /Edit/ }) }).filter({ hasText: "The Iron Hand" }).last();
    await eventually(() => hand.count(), { timeoutMs: 45_000, label: "the Iron Hand's card" });
    await t.tap(hand.getByRole("button", { name: /Edit/ }).first());
    const power = page.getByRole("slider", { name: "Power" }).locator("visible=true").first();
    await eventually(() => power.count(), { label: "the faction's editor" });
    check((await page.locator("[data-testid='faction-fell-by']").count()) === 0, "nothing is asked while the faction still has power");
    await power.fill("0");
    const fell = page.locator("[data-testid='faction-fell-by']").locator("visible=true").first();
    await eventually(() => fell.count(), { label: "with no power left, the editor asks who brought it down" });
    await fell.scrollIntoViewIfNeeded();
    await axeBothThemes(t, "[data-testid='faction-fell-by']", "the who brought it down pick");
    const fellPick = fell.getByRole("button", { name: "Who brought it down" });
    const fellTarget = await laidOutBox(fellPick);
    check(Boolean(fellTarget) && fellTarget.height >= 40, `that pick is a finger-sized target (${Math.round(fellTarget?.height ?? 0)}px)`);
    await t.tap(fellPick);
    await t.tap(page.getByRole("menuitemradio", { name: "The party" }).first());
    await eventually(() => fell.getByText(/down with what is left of them/).count(), { label: "the hint says what the party's doing moves" });
    await t.shot("faction-fell-by");
    const standingFallen = (await ironHand()).standing;
    await t.tap(page.getByRole("button", { name: /^Save/ }).locator("visible=true").first());
    await eventually(async () => (await ironHand()).power === 0, { timeoutMs: 20_000, label: "the faction has fallen" });
    await eventually(async () => (await ironHand()).standing === Math.max(-5, standingFallen - 2), { timeoutMs: 20_000, label: "what is left of it holds the fall against the party" });

    // ---- a clock that changes a place when it fills ----
    await t.open(`/campaigns/${table.id}?panel=story&section=clocks`);
    const clocks = page.locator(`${root}[data-story-clocks]`).locator("visible=true").first();
    await eventually(() => clocks.count(), { timeoutMs: 45_000, label: "the Clocks section" });
    await t.tap(clocks.getByRole("button", { name: "New clock" }).first());
    const form = clocks.locator("[data-clock-form]").first();
    await eventually(() => form.locator("[data-clock-place]").count(), { label: "the clock form's place pick" });
    await form.locator("[data-clock-place]").scrollIntoViewIfNeeded();
    await t.shot("clock-place-pick");
    await axeBothThemes(t, "[data-clock-form]", "the clock form with its place pick");
    await t.tap(form.getByRole("button", { name: "Cancel" }));
  },
};

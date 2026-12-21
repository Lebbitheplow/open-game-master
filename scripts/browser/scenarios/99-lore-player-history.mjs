// Lore activation keys, the player view and version history in the
// workshop (src/lib/dm/lore-keys-logic.ts, src/lib/worldforge/
// player-view-logic.ts, src/lib/db/record-versions.ts,
// src/lib/db/workshop-snapshots.ts). The GM sees which lore a line would hand
// the storyteller and why, the lore, the Region map and WorldForge as a
// player receives them, an entry's earlier versions, and the workshop's
// safety copies with a restore.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "lore-player-history",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api, viewport } = t;
    // The page's own content: the app's copy of it in the shell.
    const scope = () => page.locator(root ? root.trim() : "body");
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    const made = await api.post(`${base}/api/workshops`, { data: { title: "Lenses and history", description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "cast", "lore", "factions", "region"].map((tool) => ({ id: `workshop-${tool}`, version: 1, how: "ended" })) } });
    try {
      const lore = `${base}/api/campaigns/${id}/lore`;
      const guild = await api.post(lore, { data: { category: "factions", title: "The Ashen Guild", body: "Smugglers in ash masks.\n:::secret\nThe Guild answers to the harbour master.\n:::", aliases: ["the Masks"], priority: "keep" } });
      check(guild.ok(), `the guild entry answered ${guild.status()}`);
      const guildId = (await guild.json()).entry.id;
      await api.post(lore, { data: { category: "other", title: "Weather lore", body: "Rain comes from the west in spring." } });
      await api.post(lore, { data: { category: "history", title: "The harbour master's debt", body: "Only the GM knows this.", visibility: "dm" } });
      // A save that changes the entry keeps the version it replaced.
      const edited = await api.patch(`${lore}/${guildId}`, { data: { body: "Smugglers in ash masks, feared on every wharf.\n:::secret\nThe Guild answers to the harbour master.\n:::" } });
      check(edited.ok(), `the edit answered ${edited.status()}`);

      // What the storyteller sees: a line naming the guild by its alias.
      await t.open(`/workshop/${id}?system=lore`);
      const lenses = page.locator(`${root}[data-testid="lore-lenses"]`).first();
      await eventually(() => lenses.count(), { timeoutMs: 30_000, label: "the lore lenses" });
      await t.tap(lenses.getByRole("button", { name: "What the storyteller sees" }));
      const sees = page.locator('[data-testid="storyteller-sees"]').first();
      await eventually(() => sees.count(), { timeoutMs: 15_000, label: "the storyteller sheet" });
      await sees.getByLabel("Write a line the players might say").fill("Who are the Masks working for?");
      await t.tap(sees.getByRole("button", { name: "Show the lore" }));
      const answer = page.locator('[data-testid="storyteller-sees-answer"]').first();
      await eventually(() => answer.getByText("The Ashen Guild").count(), { timeoutMs: 30_000, label: "the guild handed to the storyteller" });
      const moving = await answer.evaluate((node) => node.getAnimations({ subtree: true }).length).catch(() => 0);
      check(moving > 0, "the answer animates in");
      check((await answer.getByText('named: "the Masks" in the newest message').count()) === 1, "the reason names the alias that matched");
      const handed = answer.locator('section[aria-label="Handed to the storyteller"]').first();
      check((await handed.getByText("The Ashen Guild").count()) === 1, "the guild among what is handed over");
      check((await handed.getByText("Weather lore").count()) === 0, "an entry nothing named is not handed over");
      await untilStill(page).catch(() => undefined);
      await t.shot("storyteller-sees");
      const sheetAxe = await axeViolations(page, '[data-testid="storyteller-sees"]');
      check(sheetAxe.length === 0, `the storyteller sheet passes axe: ${JSON.stringify(sheetAxe).slice(0, 400)}`);
      await page.keyboard.press("Escape");

      // The lore as a player reads it: the GM-only entry and the secret
      // passage are gone.
      await t.tap(lenses.getByRole("button", { name: "View as a player" }));
      const playerLore = page.locator(`${root}[data-testid="player-lore"]`).first();
      await eventually(() => playerLore.getByText("The Ashen Guild").count(), { timeoutMs: 30_000, label: "the players' lore" });
      check((await playerLore.getByText("The harbour master's debt").count()) === 0, "a GM-only entry shown to players");
      await t.tap(playerLore.getByRole("button", { name: "The Ashen Guild" }));
      await eventually(() => playerLore.getByText("feared on every wharf", { exact: false }).count(), { label: "the guild's body as players read it" });
      check((await playerLore.getByText("answers to the harbour master", { exact: false }).count()) === 0, "a secret passage shown to players");
      await untilStill(page).catch(() => undefined);
      await t.shot("lore-as-player");
      await t.tap(lenses.getByRole("button", { name: "Back to the GM's view" }));

      // The entry's earlier versions, and its other names in the editor.
      await t.tap(scope().getByRole("button", { name: /The Ashen Guild/ }).first());
      const keys = page.locator('[data-testid="lore-key-fields"]').first();
      await eventually(() => keys.getByText("the Masks").count(), { timeoutMs: 15_000, label: "the alias in the editor" });
      check((await keys.getByRole("radio", { name: "Keep it in" }).getAttribute("aria-checked")) === "true", "the priority the entry was saved with");
      const versions = page.locator('[data-testid="earlier-versions"]').first();
      await t.tap(versions.getByRole("button", { name: "Earlier versions" }));
      await eventually(() => versions.getByRole("button", { name: /^Open The Ashen Guild as it was on/ }).count(), { timeoutMs: 15_000, label: "an earlier version listed" });
      await versions.scrollIntoViewIfNeeded().catch(() => undefined);
      await untilStill(page).catch(() => undefined);
      await t.shot("lore-earlier-versions");
      await page.keyboard.press("Escape");

      // A place hidden until the party gets there, and the Region map as a
      // player sees it.
      const region = `${base}/api/campaigns/${id}/overworld`;
      await api.get(region);
      const placed = await api.patch(region, { data: { places: [{ name: "Millbrook", blurb: "A mill town." }, { name: "The Bone Lair", blurb: "Bones." }] } });
      check(placed.ok(), `the places answered ${placed.status()}`);
      const lair = (await placed.json()).locations.find((place) => place.name === "The Bone Lair");
      const hid = await api.patch(region, { data: { placeHidden: { locationId: lair.id, hidden: true } } });
      check(hid.ok(), `hiding the lair answered ${hid.status()}`);
      const seen = await (await api.get(`${region}?as=player`)).json();
      check(!seen.locations.some((place) => place.name === "The Bone Lair"), "the hidden lair on the players' map");
      check(seen.locations.some((place) => place.name === "Millbrook"), "Millbrook missing from the players' map");
      await t.open(`/workshop/${id}?system=region`);
      const lens = page.locator(`${root}[data-testid="region-lens"]`).first();
      await eventually(() => lens.count(), { timeoutMs: 30_000, label: "the region lens" });
      // The GM taps the lair: its row says it is hidden, by a switch.
      const canvas = page.locator(`${root}[data-tour="region-canvas"] canvas`).locator("visible=true").first();
      await eventually(async () => Number(await canvas.getAttribute("data-places")) > 0, { timeoutMs: 30_000, label: "the region map drawn" });
      const anchor = (await (await api.get(region)).json()).locations.find((place) => place.name === "The Bone Lair").anchor;
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      const [vx, vy, zoom] = String(await canvas.getAttribute("data-view")).split(",").map(Number);
      const at = { x: box.x + vx + (anchor.x * 16 + 8) * zoom, y: box.y + vy + (anchor.y * 16 + 8) * zoom };
      if (viewport === "phone") await page.touchscreen.tap(at.x, at.y).catch(() => page.mouse.click(at.x, at.y));
      else await page.mouse.click(at.x, at.y);
      const hiddenRow = page.locator(`${root}[data-testid="place-hidden"]`).locator("visible=true").first();
      await eventually(() => hiddenRow.count(), { timeoutMs: 15_000, label: "the lair's hidden switch" });
      check((await hiddenRow.getByRole("switch").getAttribute("aria-checked")) === "true", "the lair's switch reads hidden");
      await hiddenRow.scrollIntoViewIfNeeded().catch(() => undefined);
      await untilStill(page).catch(() => undefined);
      await t.shot("place-hidden-switch");
      const switchAxe = await axeViolations(page, `${root}[data-testid="region-place-actions"]`);
      check(switchAxe.length === 0, `the place's row passes axe: ${JSON.stringify(switchAxe).slice(0, 400)}`);
      await t.tap(lens.getByRole("button", { name: "View as a player" }));
      await eventually(() => lens.getByText("The map as a player sees it", { exact: false }).count(), { label: "the players' map" });
      await untilStill(page).catch(() => undefined);
      await t.shot("region-as-player");

      // WorldForge as a player sees it.
      await t.open(`/workshop/${id}?system=world&view=wiki`);
      await eventually(() => scope().getByRole("button", { name: "View as a player" }).count(), { timeoutMs: 30_000, label: "the WorldForge lens" });
      await t.tap(scope().getByRole("button", { name: "View as a player" }).first());
      const world = page.locator(`${root}[data-testid="player-world"]`).first();
      await eventually(() => world.getByText("The Ashen Guild").count(), { timeoutMs: 30_000, label: "the world as a player sees it" });
      check((await world.getByText("1 place is hidden until the party gets there.").count()) === 1, "the hidden place counted, not named");
      check((await world.getByText("The Bone Lair").count()) === 0, "the hidden place named in the players' view");
      await untilStill(page).catch(() => undefined);
      await t.shot("world-as-player");
      const worldAxe = await axeViolations(page, '[data-testid="player-world"]');
      check(worldAxe.length === 0, `the players' world passes axe: ${JSON.stringify(worldAxe).slice(0, 400)}`);
      try {
        await setTheme("light");
        await page.waitForTimeout(600);
        const dayAxe = await axeViolations(page, '[data-testid="player-world"]');
        check(dayAxe.length === 0, `the players' world passes axe by day: ${JSON.stringify(dayAxe).slice(0, 400)}`);
        await t.shot("world-as-player-day");
      } finally {
        await setTheme("dark");
      }

      // A reroll of the Region map keeps a safety copy first; the header
      // lists it, and Restore puts the workshop back.
      const rolled = await api.patch(region, { data: { regenerate: true, seed: 4242 } });
      check(rolled.ok(), `the reroll answered ${rolled.status()}`);
      await api.delete(`${lore}/${guildId}`);
      // The workshop's header, on its hub.
      await t.open(`/workshop/${id}`);
      await eventually(() => page.locator(`${root}[data-testid="safety-copies"]`).count(), { timeoutMs: 30_000, label: "the safety copies button" });
      await t.tap(page.locator(`${root}[data-testid="safety-copies"]`).first());
      const copies = page.locator('[data-testid="safety-copies-list"]').first();
      await eventually(() => copies.getByText("Before the Region map was rolled again").count(), { timeoutMs: 15_000, label: "the reroll's safety copy" });
      if (viewport === "phone") {
        const small = await copies.locator("button").evaluateAll((buttons) => buttons.filter((button) => button.offsetHeight < 40).map((button) => button.textContent));
        check(small.length === 0, `the restore buttons are finger-sized (${small.join(", ") || "all"})`);
      }
      await untilStill(page).catch(() => undefined);
      await t.shot("safety-copies");
      await t.tap(copies.getByRole("button", { name: /^Restore the workshop as it was on/ }).first());
      const confirm = page.getByRole("button", { name: "Put it back" }).last();
      await eventually(() => confirm.count(), { label: "the restore's confirm" });
      await t.tap(confirm);
      await eventually(async () => {
        const entries = (await (await api.get(lore)).json()).entries ?? [];
        return entries.some((entry) => entry.title === "The Ashen Guild");
      }, { timeoutMs: 30_000, label: "the deleted entry back after the restore" });
    } finally {
      await api.delete(`${base}/api/workshops/${id}`);
    }
  },
};

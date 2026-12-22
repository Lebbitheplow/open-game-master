// Issue 1352: a table that spans three realms (seed.mjs, Realms Table). The
// lead's Map tab names the realm on screen, marks the ship to the Ashlands
// and the portal to the Glass Deep beside their places, and opens the
// Ashlands' map from the ship, where a line says the party is at home with a
// button back. The Ashlands' settings show its danger as Perilous; Deadly
// saves. A seated player sees the Ashlands but never the Glass Deep, the
// portal or what it asks, on screen or on the wire. When the party's place
// moves to the Ashlands, a short "You arrive in" card says so and goes when
// dismissed. By day the bar, the ways out and the card pass axe too. The
// table is put back as it was.
import { axeViolations, check, eventually, hydrated, newContext, openPanelTab, settle, signIn, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true").first();

export default {
  name: "realms",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, api, base } = t;
    const table = ids.realmTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        window.localStorage.setItem("odm.theme", choice);
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    const axe = async (locator, label) => {
      await locator.evaluate((node) => node.setAttribute("data-axe-realms", ""));
      const faults = await axeViolations(page, "[data-axe-realms]");
      await locator.evaluate((node) => node.removeAttribute("data-axe-realms"));
      check(!faults.length, `${label} passes axe: ${JSON.stringify(faults).slice(0, 500)}`);
    };
    const browser = page.context().browser();
    const playerContext = await newContext(browser, viewport, { app: false });
    let quayBack = null;
    try {
      await t.open(`/campaigns/${table.id}`);
      await openPanelTab(t, "map");
      const bar = visible(page.locator(`${root}[data-testid="realm-bar"]`));
      await eventually(() => bar.isVisible().catch(() => false), { timeoutMs: 30_000, label: "the realm bar on a table of three realms" });
      const title = visible(page.locator(`${root}.section-head-title`, { hasText: /^(Home|The Ashlands|The Glass Deep|The region)$/ }));
      await eventually(async () => (await title.textContent()) === "Home", { label: "the map titled with the home realm" });
      const canvas = visible(page.locator(`${root}[data-tour="region-canvas"] canvas`));
      await eventually(async () => Number(await canvas.getAttribute("data-places")) === 2, { label: "the home map's two places" });

      // Both ways off the home map, as buttons and as markers.
      const exits = visible(page.locator(`${root}[data-testid="realm-exits"]`));
      const exitsText = (await exits.textContent()) ?? "";
      check(exitsText.includes("Ship to The Ashlands") && exitsText.includes("Portal to The Glass Deep"), `the lead sees both ways out (${exitsText})`);
      check(!(await visible(page.locator(`${root}[data-testid="realm-party-elsewhere"]`)).count()), "no 'party is elsewhere' line on the party's own map");
      await untilStill(page).catch(() => undefined);
      await t.shot("home-night");
      await axe(bar, "the realm bar by night");
      await axe(exits, "the ways out by night");

      // The ship opens the Ashlands' map.
      await t.tap(visible(exits.getByRole("button", { name: /Ship to The Ashlands/ })));
      const detail = visible(page.locator(`${root}[data-testid="realm-exit-detail"]`));
      await eventually(async () => /Saltmarsh Quay.*Cinder Harbour.*420 miles/s.test((await detail.textContent().catch(() => "")) ?? ""), { label: "the ship's way told: from, to, miles" });
      await t.tap(visible(detail.getByRole("button", { name: "Open the map of The Ashlands" })));
      await eventually(async () => (await title.textContent()) === "The Ashlands", { label: "the Ashlands on screen" });
      // One "Shape the region" and one realm settings: the two shared a key
      // on the home realm, and React drew another copy on every switch.
      check((await page.locator(`${root}[data-tour="region-shape"]`).locator("visible=true").count()) === 1, "one Shape the region after switching realms");
      await eventually(async () => (await page.locator(`${root}[data-testid="realm-settings"]`).locator("visible=true").count()) === 1, { label: "one realm settings section, once the realm's settings are read" });
      await eventually(async () => Number(await canvas.getAttribute("data-places")) === 2, { label: "the Ashlands' two places" });
      const elsewhere = visible(page.locator(`${root}[data-testid="realm-party-elsewhere"]`));
      await eventually(async () => /party is in the home realm/.test((await elsewhere.textContent().catch(() => "")) ?? ""), { label: "the line saying the party is at home" });
      await untilStill(page).catch(() => undefined);
      await t.shot("ashlands");

      // The Ashlands' settings: Perilous, and Deadly saves.
      const settings = visible(page.locator(`${root}[data-testid="realm-settings"]`));
      await t.tap(visible(settings.getByRole("button", { name: "Settings of The Ashlands" })));
      const perilous = visible(settings.getByRole("radio", { name: "Perilous" }));
      await eventually(async () => (await perilous.getAttribute("aria-checked")) === "true", { label: "the Ashlands read as Perilous" });
      await settings.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      await t.shot("settings");
      await axe(settings, "the realm settings by night");
      await t.tap(visible(settings.getByRole("radio", { name: "Deadly" })));
      await eventually(async () => (await (await api.get(`${campaign}/realms`)).json()).realms.find((realm) => realm.id === table.ashlands)?.danger === 250, { label: "Deadly saved" });

      // The Atlas's way in (odm:open-realm-map): the Ashlands' pin opens its map.
      await t.tap(visible(elsewhere.getByRole("button", { name: "Back to the party" })));
      await eventually(async () => (await title.textContent()) === "Home", { label: "back home before the Atlas opens a realm" });
      await page.evaluate((detail) => window.dispatchEvent(new CustomEvent("odm:open-realm-map", { detail })), { campaignId: table.id, realmId: table.ashlands });
      await eventually(async () => (await title.textContent()) === "The Ashlands", { label: "the Atlas's pin opened the Ashlands' map" });

      // Back to the party.
      await t.tap(visible(elsewhere.getByRole("button", { name: "Back to the party" })));
      await eventually(async () => (await title.textContent()) === "Home", { label: "back on the party's map" });

      // By day.
      await setTheme("light");
      await t.open(`/campaigns/${table.id}`);
      await openPanelTab(t, "map");
      await eventually(() => bar.isVisible().catch(() => false), { timeoutMs: 30_000, label: "the realm bar by day" });
      await untilStill(page).catch(() => undefined);
      await t.shot("home-day");
      await axe(bar, "the realm bar by day");
      await axe(visible(page.locator(`${root}[data-testid="realm-exits"]`)), "the ways out by day");

      // A seated player: the Ashlands, never the Glass Deep.
      await signIn(playerContext, base, ids.player, ids.password);
      const playerPage = await playerContext.newPage();
      await playerPage.goto(`${base}/campaigns/${table.id}`, { waitUntil: "networkidle", timeout: 120_000 });
      await hydrated(playerPage);
      await settle(playerPage);
      const mapTab = playerPage.locator('[data-tour="tab-map"]').locator("visible=true").first();
      await eventually(() => mapTab.count(), { timeoutMs: 30_000, label: "the player's Map tab" });
      await (t.touch ? mapTab.tap() : mapTab.click());
      const playerExits = playerPage.locator('[data-testid="realm-exits"]').locator("visible=true").first();
      await eventually(() => playerExits.isVisible().catch(() => false), { timeoutMs: 30_000, label: "the player's ways out" });
      const playerSees = (await playerPage.locator('[data-testid="realm-bar"]').locator("visible=true").first().textContent()) + (await playerExits.textContent());
      check(playerSees.includes("Ship to The Ashlands"), `the player sees the known ship (${playerSees})`);
      check(!playerSees.includes("Glass Deep") && !playerSees.includes("Portal"), `the player sees nothing of the hidden plane (${playerSees})`);
      for (const route of ["overworld", "realms"]) {
        const wire = JSON.stringify(await (await playerContext.request.get(`${campaign}/${route}`)).json());
        check(!wire.includes("Glass Deep") && !wire.includes("moon glass"), `/${route} keeps the hidden plane from the player's browser`);
      }

      // The party's place moves to the Ashlands: the card says so.
      const moved = await api.patch(`${campaign}/realms/${table.ashlands}`, { data: { movePlace: table.quay } });
      check(moved.ok(), `the quay moved to the Ashlands (${moved.status()})`);
      // What the move changed (issue 1536: the ship stops naming the quay),
      // for putting the table back as it was.
      quayBack = (await moved.json()).moved ?? null;
      const card = visible(page.locator(`${root}[data-testid="realm-arrival"]`));
      await eventually(async () => /You arrive in\s*The Ashlands/.test((await card.textContent().catch(() => "")) ?? ""), { timeoutMs: 20_000, label: "the arrival card" });
      await eventually(() => playerPage.locator('[data-testid="realm-arrival"]').locator("visible=true").count(), { timeoutMs: 20_000, label: "the arrival card at the player's seat" });
      await page.waitForTimeout(1_200);
      const header = await visible(page.locator(`${root}.session-header`)).boundingBox();
      const cardBox = await card.boundingBox();
      check(!header || !cardBox || cardBox.y >= header.y + header.height - 1, `the card sits under the header, not over its buttons (${cardBox?.y} vs ${header && header.y + header.height})`);
      await t.shot("arrival-day");
      await axe(card, "the arrival card by day");
      await t.tap(visible(card.getByRole("button", { name: "Dismiss" })));
      await eventually(async () => !(await page.locator(`${root}[data-testid="realm-arrival"]`).count()), { label: "the card gone when dismissed" });
      await eventually(async () => (await title.textContent()) === "The Ashlands", { label: "the map follows the party to the Ashlands" });
    } finally {
      await setTheme("dark").catch(() => {});
      const putBack = quayBack ? { ...(quayBack.anchor ? { anchor: quayBack.anchor } : {}), ...(quayBack.ways?.length ? { ways: quayBack.ways } : {}) } : undefined;
      await api.patch(`${campaign}/realms/home`, { data: { movePlace: table.quay, ...(putBack ? { putBack } : {}) } }).catch(() => {});
      await api.patch(`${campaign}/realms/${table.ashlands}`, { data: { danger: 150 } }).catch(() => {});
      await playerContext.close().catch(() => {});
    }
  },
};

// Issue 1536: a place could be moved to another realm only from the play
// table's area list, which a workshop does not have, so a workshop's author
// had no way to do it. Both places they looked now offer it, and only once
// there is a second realm to move to:
//
// - The place's WorldForge entry says which realm it lies in and offers
//   "Move to another realm". The picker says what goes with it (the hall
//   inside the town), moves on a pick by keyboard, and stays on what it did.
// - A dot tapped on the Region map offers the same picker beside "Part of a
//   bigger place". The moved place has a dot on the map it lands on, "Show
//   the map" opens that map, and Undo puts a place back on the dot it left.
// - At a play table the same button says the ways between realms that stop
//   naming the place and that the party goes with the place it stands in;
//   Undo gives the portal its place back; a player's own request is refused.
//
// The status line fades in (its animation is read off the element the frame
// it appears, not only seen), the picker passes axe by night and by day, and
// the new buttons are as tall as the buttons beside them and as the kit's
// own controls on a phone (2.5rem). The workshop is deleted and the seeded table is
// put back as it was.
import { axeViolations, check, eventually, newContext, openPanelTab, signIn, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true").first();

export default {
  name: "place-realm-move",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, api, base, touch } = t;
    const phone = viewport === "phone";
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        window.localStorage.setItem("odm.theme", choice);
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    // The animations on the line saying what moved, read on the first frame
    // it is in the page: started before the pick, awaited after it.
    const watchMotion = () =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const started = performance.now();
            const tick = () => {
              const node = document.querySelector('[data-testid="place-realm-moved"]');
              if (node) return resolve(node.getAnimations().map((animation) => animation.animationName ?? "transition"));
              if (performance.now() - started > 20_000) return resolve([]);
              requestAnimationFrame(tick);
            };
            tick();
          }),
      );
    // The kit's own finger-sized controls are 2.5rem (panels.css .pk-tap).
    const fingerHeight = async () => (await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))) * 2.5 - 0.5;
    const picker = page.locator('[data-testid="place-realm"]');
    const moved = page.locator('[data-testid="place-realm-moved"]');
    const pick = (name) => picker.getByRole("radio", { name, exact: true });
    const canvas = visible(page.locator(`${root}[data-tour="region-canvas"] canvas`));
    const title = visible(page.locator(`${root}.section-head-title`, { hasText: /^(Home|The Ashlands|The region)$/ }));
    const row = visible(page.locator(`${root}[data-testid="region-place-actions"]`));
    const rowMove = visible(page.locator(`${root}[data-testid="region-place-realm"]`));
    const axe = async (selector, label) => {
      const faults = await axeViolations(page, selector);
      check(!faults.length, `${label} passes axe: ${JSON.stringify(faults).slice(0, 500)}`);
    };
    // A tap on a place's dot, on the map of the realm on screen.
    const tapPlace = async (campaign, realm, name) => {
      const data = await (await api.get(`${campaign}/overworld?realm=${encodeURIComponent(realm)}`)).json();
      const place = data.locations.find((entry) => entry.name === name);
      check(place?.anchor, `${name} has a dot on that realm's map`);
      await eventually(async () => String(await canvas.getAttribute("data-view")).split(",").length === 3, { label: "the map's view" });
      await untilStill(page).catch(() => undefined);
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      const [x, y, zoom] = String(await canvas.getAttribute("data-view")).split(",").map(Number);
      const at = { x: box.x + x + (place.anchor.x * 16 + 8) * zoom, y: box.y + y + (place.anchor.y * 16 + 8) * zoom };
      await (touch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
      await eventually(async () => ((await row.textContent().catch(() => "")) ?? "").includes("Part of a bigger place"), { label: `${name}'s row under the map` });
      return place;
    };
    const tall = async (locator, neighbour, label) => {
      const [own, beside] = [await locator.boundingBox(), await neighbour.boundingBox()];
      check(own && beside && own.height >= beside.height - 0.5, `${label} is as tall as the button beside it (${own?.height} vs ${beside?.height})`);
      if (phone) check(own.height >= (await fingerHeight()), `${label} is a finger's height on a phone (${own.height})`);
    };

    const made = await api.post(`${base}/api/workshops`, { data: { title: "Two lands", description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${id}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "region"].map((tool) => ({ id: `workshop-${tool}`, version: 1, how: "ended" })) } });
    const table = ids.realmTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const browser = page.context().browser();
    const playerContext = await newContext(browser, viewport, { app: false });
    let millAtTable = null;
    let portal = null;
    try {
      // Hollowmere with its hall inside it, and Millbrook, all at home.
      const placed = await (await api.patch(`${shop}/overworld`, { data: { realmId: "", places: [{ name: "Hollowmere" }, { name: "Hollowmere Hall" }, { name: "Millbrook" }] } })).json();
      const idOf = (name) => placed.locations.find((entry) => entry.name === name)?.id;
      check(idOf("Hollowmere") && idOf("Hollowmere Hall") && idOf("Millbrook"), "three places made");
      check((await api.patch(`${shop}/overworld`, { data: { realmId: "", parent: { locationId: idOf("Hollowmere Hall"), parentName: "Hollowmere" } } })).ok(), "the hall filed under the town");
      const entry = `/workshop/${id}?system=world&entry=${encodeURIComponent(`location:${idOf("Hollowmere")}`)}`;
      const heading = page.locator(`${root}[data-tour="world-entry"] h3`, { hasText: "Hollowmere" });
      const realmRow = page.locator(`${root}[data-testid="world-place-realm"]`);

      // One realm: nothing to move to, so no control at all.
      await t.open(entry);
      await eventually(() => heading.count(), { timeoutMs: 30_000, label: "the town's entry" });
      check((await realmRow.count()) === 0, "no realm line on a workshop of one realm");

      const ashlands = (await (await api.post(`${shop}/realms`, { data: { name: "The Ashlands", kind: "continent" } })).json()).realm;
      check(ashlands?.id, "a second realm");
      check((await api.patch(`${shop}/overworld`, { data: { realmId: ashlands.id, places: [{ name: "Cinder Harbour" }] } })).ok(), "a port in the Ashlands");

      // The WorldForge entry: where it lies, and the way to move it.
      await t.open(entry);
      await eventually(() => realmRow.count(), { timeoutMs: 30_000, label: "the entry's realm line" });
      const realmName = realmRow.locator('[data-testid="world-place-realm-name"]');
      check(((await realmName.textContent()) ?? "").trim() === "Home", "the entry says the town lies at home");
      const entryMove = realmRow.getByRole("button", { name: "Move Hollowmere to another realm" });
      await tall(entryMove, page.locator(`${root}[data-tour="world-edit"]`), "the entry's Move to another realm");
      if (phone) {
        await t.tap(entryMove);
      } else {
        // By keyboard: the button opens the picker.
        await entryMove.focus();
        await page.keyboard.press("Enter");
      }
      await eventually(() => picker.count(), { label: "the realm picker" });
      const review = page.locator('[data-testid="place-realm-review"]');
      await eventually(async () => ((await review.textContent().catch(() => "")) ?? "").includes("Moves with it: Hollowmere Hall"), { label: "the picker says the hall goes with the town" });
      check((await pick("Home").getAttribute("aria-checked")) === "true", "the realm it lies in is the one picked");
      if (phone) {
        // Its laid-out height: the dialog is still scaling in, which a
        // bounding box would measure.
        const height = await pick("The Ashlands").evaluate((node) => node.offsetHeight);
        check(height >= (await fingerHeight()), `a realm is a finger's height (${height})`);
      }
      await untilStill(page).catch(() => undefined);
      await t.shot("wiki-picker");
      await axe('[role="dialog"]', "the picker by night");
      const entryMotion = watchMotion();
      if (phone) {
        await t.tap(pick("The Ashlands"));
      } else {
        await pick("The Ashlands").focus();
        await page.keyboard.press("Enter");
      }
      await eventually(async () => /Hollowmere is now in The Ashlands, with the place inside it\./.test((await moved.textContent().catch(() => "")) ?? ""), { label: "the picker says what it moved" });
      check((await entryMotion).some((name) => name.replace(/^odm-game-/, "") === "fade-up"), `the line saying what moved fades in (${JSON.stringify(await entryMotion)})`);
      check((await pick("The Ashlands").getAttribute("aria-checked")) === "true", "the Ashlands is now the realm picked");
      const there = await (await api.get(`${shop}/overworld?realm=${ashlands.id}`)).json();
      check(["Hollowmere", "Hollowmere Hall", "Cinder Harbour"].every((name) => there.locations.some((place) => place.name === name)), "the town and its hall are in the Ashlands");
      check(there.locations.find((place) => place.name === "Hollowmere")?.anchor, "the town has a dot on the Ashlands' map");
      check(there.locations.find((place) => place.name === "Hollowmere Hall")?.parentName === "Hollowmere", "the hall is still part of the town");
      const home = await (await api.get(`${shop}/overworld?realm=`)).json();
      check(home.locations.map((place) => place.name).join() === "Millbrook", `only Millbrook is left at home (${home.locations.map((place) => place.name)})`);
      await untilStill(page).catch(() => undefined);
      await t.shot("wiki-moved");
      await t.tap(moved.getByRole("button", { name: "Done" }));
      await eventually(async () => !(await picker.count()), { label: "the picker closed" });
      await eventually(async () => ((await realmName.textContent().catch(() => "")) ?? "").trim() === "The Ashlands", { label: "the entry now says the Ashlands" });
      if (!phone) {
        // Once the dialog has finished closing.
        await eventually(() => entryMove.evaluate((node) => node === document.activeElement), { label: "focus back on the button that opened the picker" });
      }
      await t.shot("wiki-entry");

      // The Region tool: a tapped dot offers it beside Part of a bigger place.
      await t.open(`/workshop/${id}?system=region`);
      await eventually(async () => (await title.textContent().catch(() => "")) === "Home", { timeoutMs: 30_000, label: "the home realm's map" });
      await eventually(async () => Number(await canvas.getAttribute("data-places")) === 1, { label: "one place left at home" });
      await tapPlace(shop, "", "Millbrook");
      await tall(rowMove, visible(row.getByRole("button", { name: "Where is Millbrook?" })), "the map's Move to another realm");
      await row.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      await t.shot("region-row");
      await axe(`${root}[data-testid="region-place-actions"]`, "the place's row by night");
      await t.tap(rowMove);
      await eventually(() => picker.count(), { label: "the picker from the map" });
      const mapMotion = watchMotion();
      await t.tap(pick("The Ashlands"));
      await eventually(async () => /Millbrook is now in The Ashlands\./.test((await moved.textContent().catch(() => "")) ?? ""), { label: "Millbrook moved" });
      check((await mapMotion).some((name) => name.replace(/^odm-game-/, "") === "fade-up"), `the line saying what moved fades in on the map too (${JSON.stringify(await mapMotion)})`);
      await t.tap(moved.getByRole("button", { name: "Show the map of The Ashlands" }));
      await eventually(async () => (await title.textContent().catch(() => "")) === "The Ashlands", { label: "the Ashlands' map opened from the picker" });
      await eventually(async () => Number(await canvas.getAttribute("data-places")) === 3, { label: "the port, the town and Millbrook on the Ashlands' map" });
      await untilStill(page).catch(() => undefined);
      await t.shot("region-ashlands");

      // Undo puts a place back on the dot it left.
      const stood = await tapPlace(shop, ashlands.id, "Millbrook");
      await t.tap(rowMove);
      await eventually(() => picker.count(), { label: "the picker again" });
      await t.tap(pick("Home"));
      await eventually(async () => /Millbrook is now in Home\./.test((await moved.textContent().catch(() => "")) ?? ""), { label: "Millbrook moved home" });
      await t.tap(moved.getByRole("button", { name: "Undo" }));
      const undone = page.locator('[data-testid="place-realm-undone"]');
      await eventually(async () => /Millbrook is back in The Ashlands, where it stood\./.test((await undone.textContent().catch(() => "")) ?? ""), { label: "the Undo said" });
      const back = (await (await api.get(`${shop}/overworld?realm=${ashlands.id}`)).json()).locations.find((place) => place.name === "Millbrook");
      check(back?.anchor?.x === stood.anchor.x && back?.anchor?.y === stood.anchor.y, `Undo put Millbrook back on its dot (${JSON.stringify(back?.anchor)} vs ${JSON.stringify(stood.anchor)})`);
      await page.keyboard.press("Escape");
      await eventually(async () => !(await picker.count()), { label: "the picker closed on Escape" });

      // By day.
      await setTheme("light");
      // The app does not mount again a route it is already on, so its Region
      // tool would still show the Ashlands: leave it first.
      if (t.app) await t.open("/");
      await t.open(`/workshop/${id}?system=region`);
      await eventually(async () => (await title.textContent().catch(() => "")) === "Home", { timeoutMs: 30_000, label: "the map by day" });
      // Home is empty now: the Ashlands' map, the way an Atlas pin opens it.
      await page.evaluate((detail) => window.dispatchEvent(new CustomEvent("odm:open-realm-map", { detail })), { campaignId: id, realmId: ashlands.id });
      await eventually(async () => (await title.textContent().catch(() => "")) === "The Ashlands", { label: "the Ashlands' map by day" });
      await eventually(async () => Number(await canvas.getAttribute("data-places")) === 3, { label: "its three places by day" });
      await tapPlace(shop, ashlands.id, "Millbrook");
      await t.tap(rowMove);
      await eventually(() => picker.count(), { label: "the picker by day" });
      await untilStill(page).catch(() => undefined);
      await t.shot("region-picker-day");
      await axe('[role="dialog"]', "the picker by day");
      await page.keyboard.press("Escape");
      await eventually(async () => !(await picker.count()), { label: "the picker closed" });
      await axe(`${root}[data-testid="region-place-actions"]`, "the place's row by day");
      await setTheme("dark");

      // A play table (seed.mjs, Realms Table): the same button, for the GM.
      await t.open(`/campaigns/${table.id}`);
      await openPanelTab(t, "map");
      await eventually(async () => Number(await canvas.getAttribute("data-places")) === 2, { timeoutMs: 30_000, label: "the table's home map" });
      const realmsNow = async () => (await (await api.get(`${campaign}/realms`)).json()).crossings;
      portal = (await realmsNow()).find((crossing) => crossing.kind === "portal");
      check(portal?.fromPlace === "Millbrook", "the portal starts at Millbrook");
      millAtTable = await tapPlace(campaign, "", "Millbrook");
      await t.tap(rowMove);
      await eventually(() => picker.count(), { label: "the picker at the table" });
      await eventually(async () => /1 way between realms starts or ends here/.test((await page.locator('[data-testid="place-realm-review"]').textContent().catch(() => "")) ?? ""), { label: "the picker names the portal that will stop naming Millbrook" });
      await t.tap(pick("The Ashlands"));
      await eventually(async () => /Millbrook is now in The Ashlands\./.test((await moved.textContent().catch(() => "")) ?? ""), { label: "Millbrook moved at the table" });
      check((await realmsNow()).find((crossing) => crossing.id === portal.id)?.fromPlace === "", "the portal no longer names Millbrook");
      await t.tap(moved.getByRole("button", { name: "Undo" }));
      await eventually(async () => (await realmsNow()).find((crossing) => crossing.id === portal.id)?.fromPlace === "Millbrook", { label: "Undo gave the portal its place back" });
      const restored = (await (await api.get(`${campaign}/overworld?realm=`)).json()).locations.find((place) => place.name === "Millbrook");
      check(restored?.anchor?.x === millAtTable.anchor.x && restored?.anchor?.y === millAtTable.anchor.y, "Undo put Millbrook back on its dot at the table");
      await page.keyboard.press("Escape");
      await eventually(async () => !(await picker.count()), { label: "the picker closed at the table" });

      // The party's own place: the picker says the party goes with it.
      await eventually(async () => Number(await canvas.getAttribute("data-places")) === 2, { label: "the home map with Millbrook back" });
      await tapPlace(campaign, "", "Saltmarsh Quay");
      await t.tap(rowMove);
      const standing = page.locator('[data-testid="place-realm-standing"]');
      await eventually(async () => /The party is here, so the party goes with it/.test((await standing.textContent().catch(() => "")) ?? ""), { label: "the picker says the party goes with its place" });
      await untilStill(page).catch(() => undefined);
      await t.shot("table-party");
      await page.keyboard.press("Escape");
      await eventually(async () => !(await picker.count()), { label: "the picker closed" });

      // A player: no button, and the routes refuse them.
      await signIn(playerContext, base, ids.player, ids.password);
      const refusedMove = await playerContext.request.patch(`${campaign}/realms/${table.ashlands}`, { data: { movePlace: millAtTable.id } });
      check(refusedMove.status() === 403, `a player's move is refused (${refusedMove.status()})`);
      const refusedReview = await playerContext.request.get(`${campaign}/realms/place-move?place=${millAtTable.id}`);
      check(refusedReview.status() === 403, `a player's review is refused (${refusedReview.status()})`);
      const still = (await (await api.get(`${campaign}/overworld?realm=`)).json()).locations.some((place) => place.name === "Millbrook");
      check(still, "Millbrook stayed where the GM left it");
    } finally {
      await setTheme("dark").catch(() => {});
      if (millAtTable && portal) {
        // Nothing happens when it is already home; otherwise as it stood.
        await api.patch(`${campaign}/realms/home`, { data: { movePlace: millAtTable.id, putBack: { anchor: millAtTable.anchor, ways: [{ id: portal.id, end: "from", place: "Millbrook" }] } } }).catch(() => {});
      }
      await playerContext.close().catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

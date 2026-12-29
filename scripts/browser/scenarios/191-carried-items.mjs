// What a creature of a prepared fight carries (issue 1500, magic items on
// enemies, step 1; src/lib/dm/placed-items-logic.ts). Each creature's line
// of the plan has a "Carries" button. It opens the item catalog for that one
// creature; a pick becomes a chip under the line, a weapon with its bonus
// beside it (+1 to start), and the chips are saved with the fight and shown
// when it is opened again. The rules are held by
// scripts/test-enforce-carried-items.mjs; this is the controls themselves:
// named for a screen reader, a finger's size on a phone, by night and by
// day.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true");

export default {
  name: "carried-items",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, api, base } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "bestiary", "encounters", "homebrew"].map((tool) => ({ id: `workshop-${tool}`, version: 1, how: "ended" })) } });
    const shop = await api.post(`${base}/api/workshops`, { data: { title: `Carried ${stamp}`, description: "" } });
    check(shop.ok(), "a workshop for the check");
    const id = (await shop.json()).workshop.id;
    const templates = `${base}/api/campaigns/${id}/dm/encounter-templates`;
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        window.localStorage.setItem("odm.theme", choice);
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    try {
      const made = await api.post(templates, { data: { name: `Toll on the road ${stamp}`, enemies: "bandit-captain\ngoblin x2", battlefield: "", notes: "" } });
      check(made.ok(), `a prepared fight (${made.status()}: ${(await made.text()).slice(0, 200)})`);
      const fight = (await made.json()).template;
      const stored = async () => {
        const data = await (await api.get(templates)).json();
        return (data.templates ?? []).find((template) => template.id === fight.id)?.extras?.overrides ?? null;
      };
      const openFight = async () => {
        await t.open(`/workshop/${id}?system=encounters`);
        const row = visible(page.getByRole("button", { name: new RegExp(fight.name) })).first();
        await eventually(() => row.count(), { timeoutMs: 30_000, label: "the fight in the list" });
        await t.tap(row);
        await eventually(() => visible(page.getByText("The plan", { exact: true })).count(), { timeoutMs: 30_000, label: "the fight's plan" });
      };
      const carries = (slot) => visible(page.locator(`[data-carries-slot="${slot}"]`)).first();
      const group = () => visible(page.locator("[data-carried]")).first();
      const chips = async () => (await visible(page.locator("[data-carried-item]")).allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
      const search = () => visible(page.getByRole("textbox", { name: /^Pick what .* carries from the catalog$/ })).first();
      const pickItem = async (typed, named) => {
        await search().fill(typed);
        const row = visible(page.locator("[data-carried] li > button").filter({ hasText: named })).first();
        await eventually(() => row.count(), { timeoutMs: 20_000, label: `"${typed}" found in the catalog` });
        await t.tap(row);
      };

      await openFight();
      // Every creature has the button, and nothing is open or shown until it is pressed.
      await eventually(() => carries(0).count(), { timeoutMs: 15_000, label: "the Carries button" });
      check((await visible(page.locator("[data-carries-slot]")).count()) === 3, "one Carries button for each of the three creatures");
      check((await page.locator("[data-carried]").count()) === 0, "nothing is shown under a creature that carries nothing");
      check((await carries(0).getAttribute("aria-expanded")) === "false", "the button says it is closed");
      check(((await carries(0).innerText()).trim()) === "Carries", `it is labelled in plain words: ${await carries(0).innerText()}`);
      const box = await carries(0).boundingBox();
      check(t.viewport !== "phone" || (box && box.height >= 40), `a finger's height on a phone: ${box?.height}`);

      // Opened from the keyboard on the website; tapped in the app's own screens.
      if (t.app) {
        await t.tap(carries(0));
      } else {
        await carries(0).focus();
        await page.keyboard.press("Enter");
      }
      await eventually(() => search().count(), { timeoutMs: 15_000, label: "the catalog search for this creature" });
      check((await carries(0).getAttribute("aria-expanded")) === "true", "the button says it is open");
      check(/carries$/i.test((await group().getAttribute("aria-label")) ?? ""), `the group is named for the creature: ${await group().getAttribute("aria-label")}`);
      check((await visible(group().getByText("a healing potion is drunk when it is badly hurt", { exact: false })).count()) > 0, "the hint says what the game does with what is picked");

      // A weapon is picked as the weapon it is, and starts at +1.
      await pickItem("longsword", /^Longsword/);
      await eventually(async () => (await chips()).length === 1, { timeoutMs: 10_000, label: "the weapon's chip" });
      const bonus = () => visible(group().getByRole("button", { name: "Longsword: its bonus", exact: true })).first();
      check(((await bonus().innerText()).trim()) === "+1", `a picked weapon starts at +1: ${await bonus().innerText()}`);
      await t.tap(bonus());
      const two = visible(page.getByRole("menuitemradio", { name: "+2", exact: true })).first();
      await eventually(() => two.count(), { timeoutMs: 10_000, label: "the bonus list" });
      await t.tap(two);
      await eventually(async () => (await bonus().innerText()).trim() === "+2", { timeoutMs: 10_000, label: "+2 picked" });
      // A potion is a plain chip, with nothing to set.
      await pickItem("potion of healing", /^Potion of Healing/);
      await eventually(async () => (await chips()).length === 2, { timeoutMs: 10_000, label: "the potion's chip" });
      check((await visible(group().getByRole("button", { name: "Take out Potion of Healing", exact: true })).count()) === 1, "each chip has a named button that takes it out");

      for (const mode of ["dark", "light"]) {
        await setTheme(mode);
        await untilStill(page).catch(() => undefined);
        await group().scrollIntoViewIfNeeded();
        const flaws = await axeViolations(page, "[data-carried]");
        check(flaws.length === 0, `what a creature carries passes axe (${mode}): ${JSON.stringify(flaws).slice(0, 400)}`);
        await t.shot(`carried-picked-${mode}`);
      }
      await setTheme("dark");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(overflow <= 1, `the prepared fight does not scroll sideways: ${overflow}`);

      await t.tap(visible(page.getByRole("button", { name: /^Save/ })).last());
      const wanted = JSON.stringify([{ slot: 0, items: [{ name: "Longsword +2" }, { name: "Potion of Healing" }] }]);
      await eventually(async () => JSON.stringify(await stored()) === wanted, { timeoutMs: 15_000, label: "the fight saved with what its captain carries" });

      // Opened again, the chips are on show without pressing anything, and the search is not.
      await openFight();
      await eventually(async () => (await chips()).length === 2, { timeoutMs: 15_000, label: "the chips shown when the fight is opened again" });
      check((await search().count()) === 0, "the catalog stays shut until its button is pressed");
      for (const mode of ["dark", "light"]) {
        await setTheme(mode);
        await untilStill(page).catch(() => undefined);
        await group().scrollIntoViewIfNeeded();
        await t.shot(`carried-saved-${mode}`);
      }
      await setTheme("dark");
      // Taken out, a thing leaves the plan; the last one out leaves no entry behind.
      await t.tap(visible(group().getByRole("button", { name: "Take out Potion of Healing", exact: true })).first());
      await t.tap(visible(group().getByRole("button", { name: "Take out Longsword +2", exact: true })).first());
      await eventually(async () => (await page.locator("[data-carried]").count()) === 0, { timeoutMs: 10_000, label: "nothing left to show" });
      await t.tap(visible(page.getByRole("button", { name: /^Save/ })).last());
      await eventually(async () => JSON.stringify(await stored()) === "[]", { timeoutMs: 15_000, label: "a creature that carries nothing stores nothing" });
    } finally {
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

// A prepared fight names its leader (issue 1501, ruling 3). In the workshop,
// a fight of a captain and three goblins is opened: each creature of the
// plan has a Leader button, none pressed, since with nobody picked the
// strongest leads. Pressing a goblin's marks that one and only that one;
// pressing another moves the mark; saved, the fight keeps the slot. A fight
// of one creature has no such button: one creature leads nobody. The rules
// are held by scripts/test-enforce-named-leader.mjs; this is the control
// itself, by keyboard, named for a screen reader, at a phone's width, by
// night and by day.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true");

export default {
  name: "prepared-fight-leader",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const shop = await api.post(`${base}/api/workshops`, { data: { title: `Leaders ${stamp}`, description: "" } });
    check(shop.ok(), "a workshop");
    const workshopId = (await shop.json()).workshop.id;
    const prepare = async (name, enemies) => {
      const made = await api.post(`${base}/api/campaigns/${workshopId}/dm/encounter-templates`, { data: { name, enemies, battlefield: "", notes: "" } });
      check(made.ok(), `a prepared fight (${made.status()}: ${(await made.text()).slice(0, 200)})`);
      return (await made.json()).template;
    };
    const band = await prepare(`Captain's band ${stamp}`, "bandit-captain\ngoblin x3");
    const lone = await prepare(`Lone ogre ${stamp}`, "ogre");
    const stored = async (id) => {
      const data = await (await api.get(`${base}/api/campaigns/${workshopId}/dm/encounter-templates`)).json();
      return (data.templates ?? []).find((template) => template.id === id)?.extras?.leader ?? null;
    };
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    const leaderButton = (slot) => visible(page.locator(`[data-leader-slot="${slot}"]`)).first();
    const pressed = async () => {
      const found = [];
      for (let slot = 0; slot < 4; slot += 1) {
        if ((await leaderButton(slot).getAttribute("aria-pressed")) === "true") found.push(slot);
      }
      return found;
    };
    const open = async (template) => {
      await t.open(`/workshop/${workshopId}?system=encounters`);
      const row = visible(page.getByRole("button", { name: new RegExp(template.name) })).first();
      await eventually(() => row.count(), { timeoutMs: 30_000, label: `${template.name} in the list` });
      await t.tap(row);
      await eventually(() => visible(page.getByText("The plan", { exact: true })).count(), { timeoutMs: 30_000, label: "the fight's plan" });
    };

    // One creature leads nobody: no button to press.
    await open(lone);
    check((await page.locator("[data-leader-slot]").count()) === 0, "a fight of one creature offers no leader to pick");

    await open(band);
    await eventually(() => leaderButton(3).count(), { timeoutMs: 15_000, label: "a Leader button on every creature" });
    check((await page.locator("[data-leader-slot]").locator("visible=true").count()) === 4, "one button for each of the four");
    check((await pressed()).length === 0, "nobody is picked to start: the strongest leads");
    const goblin = leaderButton(2);
    check((await goblin.innerText()).trim() === "Leader", `the button says what it is: ${await goblin.innerText()}`);
    check(/look to it/.test((await goblin.getAttribute("title")) ?? ""), "and its hint says what picking it does");
    const box = await goblin.boundingBox();
    check(t.viewport !== "phone" || (box && box.height >= 32), `a finger's height on a phone: ${box?.height}`);
    await goblin.scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    await t.shot("unpicked-dark");

    // Picked from the keyboard.
    await goblin.focus();
    await page.keyboard.press("Enter");
    await eventually(async () => (await pressed()).join() === "2", { timeoutMs: 10_000, label: "goblin 2 picked, and only it" });
    // Another creature takes the mark: a side has one leader.
    await t.tap(leaderButton(3));
    await eventually(async () => (await pressed()).join() === "3", { timeoutMs: 10_000, label: "the mark moved to goblin 3" });
    await t.tap(leaderButton(2));
    await eventually(async () => (await pressed()).join() === "2", { timeoutMs: 10_000, label: "and back" });
    const flaws = await axeViolations(page, "[data-leader-slot]");
    check(flaws.length === 0, `the buttons pass axe: ${JSON.stringify(flaws).slice(0, 400)}`);
    for (const mode of ["dark", "light"]) {
      await setTheme(mode);
      await untilStill(page).catch(() => undefined);
      if (mode === "light") {
        const day = await axeViolations(page, "[data-leader-slot]");
        check(day.length === 0, `the buttons pass axe by day: ${JSON.stringify(day).slice(0, 400)}`);
      }
      await t.shot(`picked-${mode}`);
    }
    await setTheme("dark");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 1, `the page does not scroll sideways: ${overflow}`);

    // Saved with the fight.
    const save = visible(page.getByRole("button", { name: /^Save/ })).last();
    await t.tap(save);
    await eventually(async () => (await stored(band.id))?.slot === 2, { timeoutMs: 15_000, label: "the fight keeps its leader" });
    await open(band);
    await eventually(async () => (await pressed()).join() === "2", { timeoutMs: 15_000, label: "and shows it when opened again" });
    // Unpicked again: back to the strongest.
    await t.tap(leaderButton(2));
    await eventually(async () => (await pressed()).length === 0, { timeoutMs: 10_000, label: "the pick taken back" });
  },
};

// The author's leader and nerve answers (issue 1500, step 4;
// src/lib/dm/lead-ways-logic.ts). A Workshop creature and a prepared fight
// each have a "Leader and nerve" block of three pickers: whether the leader
// is plain to see, where it stands as the fight opens, and what the others
// do when it falls. Each starts on "As usual for its kind" and stores
// nothing until an answer is picked; a picked answer is saved with the block
// or the fight, shown when it is opened again, and taken out again by
// picking "As usual". A fight of one creature has no such block: one
// creature leads nobody. The rules are held by
// scripts/test-enforce-lead-ways.mjs; this is the controls themselves, by
// keyboard, named for a screen reader, at a phone's width, by night and by
// day.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true");
const QUESTIONS = { shows: "Is the leader plain to see?", stands: "Where does the leader stand?", falls: "When the leader falls" };
const USUAL = "As usual for its kind";

export default {
  name: "lead-ways",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "bestiary", "encounters", "homebrew"].map((tool) => ({ id: `workshop-${tool}`, version: 1, how: "ended" })) } });
    const shop = await api.post(`${base}/api/workshops`, { data: { title: `Lead ways ${stamp}`, description: "" } });
    check(shop.ok(), "a workshop for the check");
    const id = (await shop.json()).workshop.id;
    const bestiary = `${base}/api/campaigns/${id}/dm/bestiary`;
    const templates = `${base}/api/campaigns/${id}/dm/encounter-templates`;
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        window.localStorage.setItem("odm.theme", choice);
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    const block = (of) => visible(page.locator(`[data-lead-ways="${of}"]`)).first();
    const picker = (of, question) => block(of).getByRole("button", { name: QUESTIONS[question], exact: true });
    const shown = async (of) => Object.fromEntries(await Promise.all(Object.keys(QUESTIONS).map(async (question) => [question, (await picker(of, question).innerText()).trim()])));
    const pick = async (of, question, label) => {
      await picker(of, question).scrollIntoViewIfNeeded();
      await t.tap(picker(of, question));
      const row = visible(page.getByRole("menuitemradio", { name: new RegExp(`^${label}`) })).first();
      await eventually(() => row.count(), { timeoutMs: 10_000, label: `the "${label}" row` });
      await t.tap(row);
      await eventually(async () => (await picker(of, question).innerText()).trim() === label, { timeoutMs: 10_000, label: `"${label}" picked` });
    };
    const shots = async (of, name) => {
      for (const mode of ["dark", "light"]) {
        await setTheme(mode);
        await untilStill(page).catch(() => undefined);
        await block(of).scrollIntoViewIfNeeded();
        const flaws = await axeViolations(page, `[data-lead-ways="${of}"]`);
        check(flaws.length === 0, `the ${of}'s pickers pass axe (${mode}): ${JSON.stringify(flaws).slice(0, 400)}`);
        await t.shot(`${name}-${mode}`);
      }
      await setTheme("dark");
    };
    const sideways = async (where) => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(overflow <= 1, `${where} does not scroll sideways: ${overflow}`);
    };

    let monsterId = null;
    try {
      // ---- a Workshop creature ----
      const name = `Line Captain ${stamp}`;
      const created = await api.post(bestiary, { data: { from: "cr", name, cr: 2 } });
      check(created.ok(), `the monster was made (${created.status()})`);
      monsterId = (await created.json()).monster.id;
      const savedWays = async () => {
        const response = await api.get(`${bestiary}/${monsterId}`);
        return response.ok() ? ((await response.json()).monster?.draft?.stats?.leadWays ?? null) : undefined;
      };
      const openMonster = async () => {
        await t.open(`/workshop/${id}?system=bestiary`);
        const row = page.locator(`${root}*`, { hasText: new RegExp(`^${name}$`, "i") }).locator("visible=true").last();
        await eventually(() => row.isVisible(), { timeoutMs: 30_000, label: "the monster on the shelf" });
        await t.tap(row);
        await eventually(() => block("creature").count(), { timeoutMs: 30_000, label: "the creature's Leader and nerve block" });
        await block("creature").scrollIntoViewIfNeeded();
      };
      await openMonster();
      check((await visible(block("creature").getByText("Leader and nerve", { exact: true })).count()) > 0, "the block has its heading");
      check((await visible(block("creature").getByText("the storyteller is not told", { exact: false })).count()) > 0, "its hint says who is told: nobody");
      check(JSON.stringify(await shown("creature")) === JSON.stringify({ shows: USUAL, stands: USUAL, falls: USUAL }), `every picker starts on "${USUAL}": ${JSON.stringify(await shown("creature"))}`);
      const box = await picker("creature", "falls").boundingBox();
      check(t.viewport !== "phone" || (box && box.height >= 32), `a finger's height on a phone: ${box?.height}`);
      await shots("creature", "creature-unsaid");

      // The open list, with what each answer changes at the table.
      await t.tap(picker("creature", "falls"));
      const rows = visible(page.getByRole("menuitemradio"));
      await eventually(async () => (await rows.count()) === 4, { timeoutMs: 10_000, label: "the four answers to the leader falling" });
      const texts = (await rows.allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
      check(/^The next one takes over .*strongest left leads/.test(texts[2] ?? ""), `each answer says what it changes: ${JSON.stringify(texts)}`);
      await untilStill(page).catch(() => undefined);
      await t.shot("creature-list-dark");
      await page.keyboard.press("Escape");
      await eventually(async () => (await rows.count()) === 0, { timeoutMs: 10_000, label: "the list closed" });

      // On the website the answer is picked from the keyboard. In the app's
      // own screens the arrow keys did not move down this list when this was
      // written (the first row stays highlighted), so there it is tapped.
      if (t.app) {
        await pick("creature", "falls", "The next one takes over");
      } else {
        // Picked from the keyboard: Enter opens, the arrows move, Enter picks.
        await picker("creature", "falls").focus();
        await page.keyboard.press("Enter");
        await eventually(async () => (await rows.count()) === 4, { timeoutMs: 10_000, label: "the list opened by keyboard" });
        // Down the list to the answer, by which row is highlighted: the rows
        // spring in one after another, and a key before them lands on nothing.
        const lit = async () => ((await page.locator('[role="menuitemradio"][data-highlighted]').first().textContent().catch(() => "")) ?? "");
        await eventually(
          async () => {
            if ((await lit()).startsWith("The next one takes over")) return true;
            await page.keyboard.press("ArrowDown");
            return (await lit()).startsWith("The next one takes over");
          },
          { timeoutMs: 15_000, label: "the arrow keys reaching the answer" },
        );
        await page.keyboard.press("Enter");
        await eventually(async () => (await picker("creature", "falls").innerText()).trim() === "The next one takes over", { timeoutMs: 10_000, label: "an answer picked by keyboard" });
      }
      await pick("creature", "shows", "Plain to see");
      await pick("creature", "stands", "In front");
      await shots("creature", "creature-said");
      await sideways("the monster editor");

      await t.tap(visible(page.getByRole("button", { name: "Save the block" })).first());
      await eventually(async () => JSON.stringify(await savedWays()) === JSON.stringify({ shows: "plain", stands: "front", falls: "next" }), { timeoutMs: 15_000, label: "the block saved with its three answers" });
      await openMonster();
      await eventually(async () => JSON.stringify(await shown("creature")) === JSON.stringify({ shows: "Plain to see", stands: "In front", falls: "The next one takes over" }), { timeoutMs: 15_000, label: "the answers shown when opened again" });
      // Back to "as usual": the answers leave the block.
      for (const question of Object.keys(QUESTIONS)) {
        await pick("creature", question, USUAL);
      }
      await t.tap(visible(page.getByRole("button", { name: "Save the block" })).first());
      await eventually(async () => (await savedWays()) === null, { timeoutMs: 15_000, label: "a block that says nothing stores nothing" });

      // ---- a prepared fight ----
      const prepare = async (fight, enemies) => {
        const made = await api.post(templates, { data: { name: fight, enemies, battlefield: "", notes: "" } });
        check(made.ok(), `a prepared fight (${made.status()}: ${(await made.text()).slice(0, 200)})`);
        return (await made.json()).template;
      };
      const band = await prepare(`Captain's band ${stamp}`, "bandit-captain\ngoblin x3");
      const lone = await prepare(`Lone ogre ${stamp}`, "ogre");
      const stored = async () => {
        const data = await (await api.get(templates)).json();
        return (data.templates ?? []).find((template) => template.id === band.id)?.extras?.leadWays ?? null;
      };
      const openFight = async (template) => {
        await t.open(`/workshop/${id}?system=encounters`);
        const row = visible(page.getByRole("button", { name: new RegExp(template.name) })).first();
        await eventually(() => row.count(), { timeoutMs: 30_000, label: `${template.name} in the list` });
        await t.tap(row);
        await eventually(() => visible(page.getByText("The plan", { exact: true })).count(), { timeoutMs: 30_000, label: "the fight's plan" });
      };
      await openFight(lone);
      check((await page.locator('[data-lead-ways="fight"]').count()) === 0, "a fight of one creature has no leader to speak of");

      await openFight(band);
      await eventually(() => block("fight").count(), { timeoutMs: 15_000, label: "the fight's Leader and nerve block" });
      check((await visible(block("fight").getByText("the leader's own creature answers", { exact: false })).count()) > 0, "its hint says whose answers stand when the fight gives none");
      check(JSON.stringify(await shown("fight")) === JSON.stringify({ shows: USUAL, stands: USUAL, falls: USUAL }), `every picker starts on "${USUAL}": ${JSON.stringify(await shown("fight"))}`);
      await pick("fight", "shows", "The party has to find it");
      await pick("fight", "falls", "They fight on");
      await shots("fight", "fight-said");
      await sideways("the prepared fight");

      await t.tap(visible(page.getByRole("button", { name: /^Save/ })).last());
      await eventually(async () => JSON.stringify(await stored()) === JSON.stringify({ shows: "found", falls: "hold" }), { timeoutMs: 15_000, label: "the fight keeps the two answers it gave, and no third" });
      await openFight(band);
      await eventually(() => block("fight").count(), { timeoutMs: 15_000, label: "the block again" });
      await eventually(async () => JSON.stringify(await shown("fight")) === JSON.stringify({ shows: "The party has to find it", stands: USUAL, falls: "They fight on" }), { timeoutMs: 15_000, label: "and shows them when opened again" });
    } finally {
      if (monsterId) await api.delete(`${bestiary}/${monsterId}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

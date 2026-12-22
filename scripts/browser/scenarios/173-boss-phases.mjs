// A creature's phases and regional effects (src/lib/bestiary/phase-logic.ts,
// regional-logic.ts), on desktop and phone, by night and by day, on the
// website and in the app's screens: the bestiary editor's Phases group shows
// a saved phase, adds a second that moves in, and saves it; the Regional
// effects group shows its lines and the fading; a test fight against the
// creature, bloodied from the GM seat, puts the phase on the tracker with a
// chip that pops in. Axe-clean in both themes, finger-sized on a phone.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const claw = { name: "Claw", toHit: 5, damage: "1d6+3", type: "slashing" };
const lava = { name: "Lava Spit", toHit: 6, damage: "2d8", type: "fire" };

const scenario = {
  name: "boss-phases",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base } = t;
    const phone = t.viewport === "phone";
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["bestiary", "homebrew", "world"].map((tool) => ({ id: `workshop-${tool}`, version: 2, how: "ended" })) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Phases ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const bestiary = `${base}/api/campaigns/${workshopId}/dm/bestiary`;
    const name = `Ember Wyrm ${t.viewport}${t.app ? "a" : "w"}`;
    const created = await api.post(bestiary, {
      data: {
        from: "draft",
        desc: "",
        draft: {
          name,
          ac: 15,
          maxHp: 100,
          dexMod: 0,
          saveMods: {},
          speed: "40",
          cr: 2,
          attacks: [claw],
          attacksPerTurn: 1,
          traits: [],
          specials: [
            { name: "Fire Breath", recharge: 5, save: "dex", dc: 13, damage: "6d6", damageType: "fire", halfOnSave: true },
            { name: "Smoke Cloud", perDay: 1, save: "con", dc: 12, condition: "blinded" },
          ],
          resist: "",
          immune: "",
          vulnerable: "",
          conditionImmune: "",
          type: "dragon",
          size: "Large",
          phases: [{ name: "Molten Fury", at: 50, ac: 18, attacks: [lava], resist: "cold", look: "fire-elemental", line: "The wyrm's scales crack and fire pours out." }],
          regional: { effects: ["Springs within a mile of its lair run hot.", "Ash falls like snow at dusk."], fadeDays: "1d10" },
        },
      },
    });
    check(created.ok(), `the creature saved (${created.status()})`);
    const monster = (await created.json()).monster;
    const reread = async () => (await (await api.get(bestiary)).json()).monsters.find((entry) => entry.id === monster.id);

    const themes = async (shot, scope) => {
      await page.locator(scope).first().evaluate((node) => node.setAttribute("data-axe-scope", "phases"));
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        const found = await axeViolations(page, '[data-axe-scope="phases"]');
        check(found.length === 0, `axe on ${shot} by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
        await t.shot(theme === "dark" ? shot : `${shot}-day`);
      }
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await page.locator('[data-axe-scope="phases"]').first().evaluate((node) => node.removeAttribute("data-axe-scope"));
    };
    const fingerSized = async (scope, what) => {
      if (!phone) return;
      const small = await page.locator(scope).first().evaluate((node) =>
        // Every control, the block's attack editor and defence chips reused
        // in a phase included (their shared classes are 40px on a phone).
        [...node.querySelectorAll("button, input:not([type=checkbox]), select")]
          // A stepper's target is the whole 40px stepper (kit.css .kit-stepper),
          // as scenario 167 measures it; a glyph with a 40px reach round it
          // (.tap-reach on an ⓘ, a switch's press area, globals.css) by that
          // reach, as scenario 92 does.
          .filter((entry) => {
            const box = (entry.closest(".kit-stepper") ?? entry).getBoundingClientRect();
            const reached = ["::after", "::before"].map((pseudo) => getComputedStyle(entry, pseudo)).map((reach) => (reach.content !== "none" && reach.position === "absolute" ? parseFloat(reach.height) || 0 : 0));
            return box.height > 0 && Math.max(box.height, ...reached) < 39.5;
          })
          .map((entry) => entry.getAttribute("aria-label") || entry.textContent?.trim() || entry.getAttribute("placeholder") || entry.tagName),
      );
      check(small.length === 0, `every button in ${what} is finger-sized (${small.join(", ")})`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(over <= 1, `the page does not scroll sideways (${over}px)`);
    };

    // ---- the editor: Phases ----
    await t.open(`/workshop/${workshopId}?system=bestiary&open=${monster.id}`);
    const group = (id) => page.locator(`${root}[data-group="monster-${id}"], [role="dialog"] [data-group="monster-${id}"]`).locator("visible=true").first();
    const phases = group("phases");
    // The link opens the editor by itself a moment after the list is drawn:
    // read at once, the group was not there yet, the row was pressed, and by
    // then the editor the link had opened lay over it (the desktop app shell).
    await eventually(() => phases.isVisible(), { timeoutMs: 8_000, label: "the editor the link opens" }).catch(() => undefined);
    if (!(await phases.isVisible().catch(() => false))) {
      const row = page.locator(`${root}li button`, { hasText: name }).locator("visible=true").first();
      await eventually(() => row.isVisible(), { timeoutMs: 30_000, label: "the creature's row" });
      await t.tap(row);
    }
    await eventually(() => phases.isVisible(), { timeoutMs: 30_000, label: "the Phases group" });
    const toggle = phases.locator(".cc-group-toggle");
    check(/Molten Fury at 50%/.test(await toggle.innerText()), `the closed group says what it holds (${await toggle.innerText()})`);
    await t.tap(toggle);
    const first = phases.locator('[data-phase-card="0"]');
    await eventually(() => first.isVisible(), { label: "the saved phase" });
    check((await first.getByRole("textbox").first().inputValue()) === "Molten Fury", "its name reads back");
    check(await first.evaluate((node) => [...node.querySelectorAll("input")].some((input) => input.value === "Lava Spit")), "its attack reads back");
    check(/fire elemental/i.test(await first.innerText()), "its look reads back");
    await t.tap(phases.getByRole("button", { name: "Add a phase" }));
    const second = phases.locator('[data-phase-card="1"]');
    await eventually(() => second.isVisible(), { label: "the new phase" });
    const moving = await second.evaluate((node) => node.getAnimations().length);
    check(moving > 0, `the new phase moves in (${moving} animations)`);
    check(/When it falls to a quarter|When it drops to 0/.test(await second.innerText()), "the new phase starts lower than the first");
    await second.getByRole("textbox").first().fill("Last Ember");
    await first.scrollIntoViewIfNeeded();
    await untilStill(page);
    await themes("editor-phases", `${root}[data-group="monster-phases"], [role="dialog"] [data-group="monster-phases"]`);
    await fingerSized('[data-group="monster-phases"]', "the Phases group");
    // The phase's own breath, in place of the block's, through the block's
    // own special editor; and a block special it loses, picked.
    const ownSpecials = first.locator('[data-kit-reused="specials"]');
    await t.tap(ownSpecials.getByRole("button", { name: "Breath, gaze or other action" }));
    const breathName = ownSpecials.locator('input[placeholder="Fire Breath"]').first();
    await eventually(() => breathName.isVisible(), { label: "the phase's new special" });
    check((await breathName.evaluate((node) => node.closest(".live-in")?.getAnimations().length ?? 0)) > 0, "the phase's new special moves in");
    await breathName.fill("Fire Breath");
    const loses = first.getByRole("group", { name: /Specials Molten Fury loses/ });
    await eventually(() => loses.isVisible(), { label: "the specials it loses" });
    check(/Fire Breath/.test(await loses.innerText()) && /Smoke Cloud/.test(await loses.innerText()), "the block's specials are offered to lose");
    const smoke = loses.getByRole("button", { name: "Smoke Cloud" });
    await t.tap(smoke);
    check((await smoke.getAttribute("aria-pressed")) === "true", "a picked special is marked lost");
    // The chip's tap ripple ends before the page is read as still: pressed,
    // the chip re-renders under it.
    await eventually(() => smoke.evaluate((node) => node.getAnimations({ subtree: true }).every((entry) => entry.playState !== "running")), { label: "the picked chip at rest" });
    await untilStill(page);
    await t.shot("editor-phase-specials");
    await fingerSized('[data-group="monster-phases"]', "the Phases group with a special of its own");
    // The phase's own specials and spellcasting: a picked spellcasting opens
    // the block's spell editor, reused.
    const casting = first.getByRole("combobox", { name: /Spellcasting in/ }).or(first.getByRole("button", { name: /Spellcasting in/ })).first();
    if (await casting.isVisible().catch(() => false)) {
      await t.tap(casting);
      const different = page.locator('[role="menuitemradio"], [role="option"], [role="menuitem"]', { hasText: "Different spells" }).first();
      if (await different.isVisible().catch(() => false)) {
        await t.tap(different);
        await eventually(() => first.locator('[data-kit-reused="spellcasting"]').isVisible(), { label: "the phase's spell editor" });
        await untilStill(page);
        await t.shot("editor-phase-spellcasting");
        await fingerSized('[data-group="monster-phases"]', "the Phases group with its spell editor open");
      } else {
        check(false, "the spellcasting picker offers Different spells");
      }
    } else {
      check(false, "a phase offers its spellcasting picker");
    }
    // The block's own attack editor, sized the same on a phone.
    const blockAttack = page.locator('input[placeholder="Bite"]').filter({ hasNot: page.locator("[data-kit-reused]") }).first();
    await blockAttack.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("editor-block-attacks");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    await t.shot("editor-block-attacks-day");
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    if (phone) {
      const height = await blockAttack.evaluate((node) => node.getBoundingClientRect().height);
      check(height >= 39.5, `the block's own attack name box is finger-sized on a phone (${height}px)`);
    }

    // ---- the editor: Regional effects ----
    const regional = group("regional");
    await regional.scrollIntoViewIfNeeded();
    check(/2 effects · fade over 1d10 days/.test(await regional.locator(".cc-group-toggle").innerText()), "the closed group counts the effects and the fading");
    await t.tap(regional.locator(".cc-group-toggle"));
    await eventually(() => regional.locator('[data-regional-line="1"]').isVisible(), { label: "the regional lines" });
    check((await regional.locator('[data-regional-line="0"] textarea').inputValue()) === "Springs within a mile of its lair run hot.", "the first line reads back");
    await untilStill(page);
    await themes("editor-regional", `${root}[data-group="monster-regional"], [role="dialog"] [data-group="monster-regional"]`);
    await fingerSized('[data-group="monster-regional"]', "the Regional effects group");

    // ---- saved ----
    await t.tap(page.getByRole("button", { name: "Save the block" }).locator("visible=true").first());
    await eventually(async () => ((await reread())?.draft.stats.phases?.length ?? 0) === 2, { timeoutMs: 20_000, label: "the second phase saved" });
    const saved = (await reread()).draft.stats.phases;
    check(saved[1].name === "Last Ember", `the second phase keeps its name (${saved[1].name})`);
    check(saved[1].at < 50, `and starts lower (${saved[1].at})`);
    check(saved[0].specials?.[0]?.name === "Fire Breath" && saved[0].specials[0].recharge === 5, `the first phase keeps its own breath (${JSON.stringify(saved[0].specials)})`);
    check(JSON.stringify(saved[0].dropSpecials) === JSON.stringify(["Smoke Cloud"]), `and the special it loses (${JSON.stringify(saved[0].dropSpecials)})`);

    // ---- at the table: the tracker ----
    const started = await api.post(`${base}/api/workshops/${workshopId}/test-fight`, { data: { creature: { monster: monster.slug, count: 1 }, runner: "person" } });
    check(started.ok(), `a test fight against it (${started.status()}): ${(await started.text()).slice(0, 200)}`);
    const tableId = (await started.json()).campaignId;
    await eventually(async () => (await (await api.get(`${base}/api/campaigns/${tableId}`)).json()).encounter?.orderReady, { timeoutMs: 60_000, label: "the test fight's order" });
    // A test table is on no home list, so it is followed as its link is,
    // in the app by the shell's own navigation (as scenario 166 does).
    if (t.app) {
      await page.evaluate((to) => window.odmShell.navigation.push(to), `/campaigns/${tableId}`);
      await eventually(async () => (await t.url()).pathname === `/campaigns/${tableId}`, { timeoutMs: 30_000, label: "the test table in the app" });
    } else {
      await t.open(`/campaigns/${tableId}`);
    }
    await openPanelTab(t, "party");
    const enemy = (await (await api.get(`${base}/api/campaigns/${tableId}`)).json()).encounter.enemies[0];
    await page.evaluate(() => {
      window.__phaseChips = [];
      document.addEventListener("animationstart", (event) => {
        if (event.target instanceof Element && event.target.hasAttribute("data-enemy-phase")) window.__phaseChips.push(event.animationName);
      }, true);
    });
    const hurt = await api.post(`${base}/api/campaigns/${tableId}/dm/invoke`, { data: { name: "damage_enemy", args: { enemyId: enemy.id, amount: 55, type: "slashing", source: "hazard" } } });
    check(hurt.ok(), `the GM seat bloodied it (${hurt.status()})`);
    const told = JSON.stringify(await hurt.json());
    check(/fire pours out/.test(told), `the result tells of the change (${told.slice(0, 200)})`);
    check(/can now use Fire Breath \(ready\)/.test(told) && /can no longer use Smoke Cloud/.test(told), `the result names the breath it now has and the special it lost (${told.slice(0, 400)})`);
    const chip = page.locator(`${root}[data-enemy-phase="Molten Fury"]`).locator("visible=true").first();
    await eventually(() => chip.isVisible(), { timeoutMs: 20_000, label: "the phase on the tracker" });
    // The chip is in the page a frame before its animation starts, and the
    // event is told a frame after that: on a busy machine a read made the
    // moment the chip shows comes before both. Wait for the event itself.
    await eventually(() => page.evaluate(() => window.__phaseChips.length > 0), { timeoutMs: 5_000, label: "the chip's pop" }).catch(() => undefined);
    const popped = await page.evaluate(() => window.__phaseChips.length);
    check(popped > 0, `the chip popped in (${popped})`);
    await chip.scrollIntoViewIfNeeded();
    await untilStill(page);
    const tracker = await chip.evaluate((node) => {
      const row = node.closest("li") ?? node.parentElement;
      row?.setAttribute("data-phase-row", "1");
      return Boolean(row);
    });
    check(tracker, "the chip sits on the enemy's row");
    await themes("tracker-phase", `${root}[data-phase-row="1"]`);
    await api.delete(`${base}/api/workshops/${workshopId}/test-fight`).catch(() => undefined);
  },
};

export default scenario;

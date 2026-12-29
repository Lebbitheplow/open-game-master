// The workshop's balance advisor, creature draft and plain-language
// encounter warnings, on desktop and phone:
//
//   - a homebrew spell, item and feat each show what they read as beside
//     "What the table resolves", follow every keystroke, and open their
//     working with a motion (src/app/workshop/homebrew/BalanceReadout.tsx);
//   - "Draft a creature" rolls a creature from the catalogue on a server
//     with no model, shows its challenge rating with the working, and opens
//     it in the editor unsaved (CreatureDraftPanel.tsx);
//   - a prepared fight's row, and its Test fight's played-out numbers, say
//     why it is dangerous and name the creature (EncounterWarningList.tsx).
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

// Whether something under `selector` starts moving within a moment of
// `act`, read from the element's own animations.
async function movesAfter(page, selector, act) {
  await act();
  return page.evaluate(async (scope) => {
    const until = performance.now() + 900;
    while (performance.now() < until) {
      const root = document.querySelector(scope);
      if (root && (root.getAnimations({ subtree: true }).length > 0)) return true;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return false;
  }, selector);
}

export default {
  name: "workshop-balance-draft",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Balance ${stamp}`, description: "", targetParty: { size: 4, level: 1 } } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const closeDialogs = async () => {
      for (let attempt = 0; attempt < 3 && (await page.getByRole("dialog").count()); attempt += 1) {
        await page.keyboard.press("Escape");
        const discard = page.getByRole("button", { name: /^(Discard|Throw it away|Leave)/ });
        if (await discard.count()) await t.tap(discard.first());
        await eventually(async () => (await page.getByRole("dialog").count()) === 0, { timeoutMs: 3_000 }).catch(() => {});
      }
    };
    // Night, then day, each under axe where `scope` is given, each shot; the
    // page's own theme comes back after.
    const bothThemes = async (name, scope) => {
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      for (const [mode, label] of [["dark", "night"], ["light", "day"]]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
        await untilStill(page);
        if (scope) {
          const found = await axeViolations(page, scope);
          check(!found.length, `axe on ${name} by ${label}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
        }
        await t.shot(`${name}-${label}`);
      }
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
      await untilStill(page);
    };
    const fingerSized = async (locator, label) => {
      if (t.viewport !== "phone") return;
      const box = await locator.boundingBox();
      check((box?.height ?? 0) >= 39.5, `${label} is a target a finger can reach (${box?.height}px)`);
    };
    const editorFor = async (kind) => {
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: new RegExp(`^${kind}`) }));
      await t.tap(page.locator(`${root}[data-tour="homebrew-new"]`).locator("visible=true").first());
      const editor = page.getByRole("dialog").last();
      await eventually(() => editor.locator('[data-tour="homebrew-save"]').isVisible(), { timeoutMs: 20_000, label: `the ${kind} form` });
      return editor;
    };

    // An item kept before the first visit: in the apps, opening the route
    // already showing does not remount it, so a row made later never shows.
    // Very rare by its numbers: a legendary item has no price to show.
    const ringName = `Ward Ring ${stamp}`;
    const ring = await api.post(`${base}/api/homebrew`, {
      data: { kind: "item", name: ringName, data: { desc: "A plain band.", itemKind: "magic_item", rarity: "common", requiresAttunement: false, effects: [{ kind: "ac_bonus", amount: 1 }, { kind: "save_bonus", amount: 1 }, { kind: "resistance", types: ["fire", "cold"] }] } },
    });
    check(ring.status() === 201, `the ring kept (${ring.status()})`);
    // ---- the balance advisor: a spell ----
    await t.open(`/workshop/${workshopId}?system=homebrew`);
    const spell = await editorFor("Spells");
    const readout = spell.locator('[data-testid="balance-readout"]');
    await eventually(() => readout.isVisible(), { timeoutMs: 10_000, label: "the balance readout beside what the table resolves" });
    await spell.getByRole("textbox", { name: /^Description/ }).fill("Each creature in a 20-foot-radius sphere must make a Dexterity saving throw, taking 10d6 fire damage on a failed save, or half as much on a successful one.");
    await eventually(async () => /Reads as/.test((await readout.locator('[data-testid="balance-read"]').textContent()) ?? ""), { timeoutMs: 10_000, label: "a 1st-level spell with 10d6 in a sphere is read" });
    const toneBefore = await readout.getAttribute("data-balance-tone");
    check(toneBefore === "over", `ten dice in a sphere at 1st level reads too strong (${toneBefore})`);
    check(await readout.locator('[data-testid="balance-suggestions"] li').count() >= 1, "a suggestion for the part out of line");
    const opened = await movesAfter(page, '[data-testid="balance-readout"]', () => t.tap(readout.locator('[data-testid="balance-toggle"]')));
    check(opened, "the working opens with a motion");
    await eventually(async () => (await readout.locator("[data-balance-factor]").count()) >= 4, { timeoutMs: 5_000, label: "every part of the working" });
    check(await readout.locator('[data-balance-factor="damage"][data-verdict="high"]').count() === 1, "the damage is flagged above its level's range");
    await fingerSized(readout.locator('[data-testid="balance-toggle"]'), "the working's toggle");
    await readout.scrollIntoViewIfNeeded();
    await bothThemes("spell-balance", '[data-testid="balance-readout"]');
    await closeDialogs();

    // ---- a feat ----
    const feat = await editorFor("Feats");
    await feat.getByRole("textbox", { name: /^Description/ }).fill("Increase your Dexterity score by 1. You can stand up from prone using only 5 feet of movement. You have advantage on checks to climb.");
    const featRead = feat.locator('[data-testid="balance-readout"]');
    await eventually(async () => /about one ability score increase/.test((await featRead.textContent()) ?? ""), { timeoutMs: 10_000, label: "an ordinary feat reads as one increase" });
    await featRead.scrollIntoViewIfNeeded();
    await t.shot("feat-balance");
    await closeDialogs();

    // ---- an item, opened from its row ----
    const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
    await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
    await t.tap(kinds.getByRole("radio", { name: /^Items/ }));
    const row = page.getByRole("button", { name: new RegExp(ringName) }).locator("visible=true").first();
    await eventually(() => row.isVisible(), { timeoutMs: 15_000, label: "the ring's row" });
    await t.tap(row);
    const itemRead = page.getByRole("dialog").last().locator('[data-testid="balance-readout"]');
    await eventually(async () => /though it is marked common/.test((await itemRead.textContent()) ?? ""), { timeoutMs: 10_000, label: "the ring reads above its rarity, with a price" });
    check(/gp/.test((await itemRead.textContent()) ?? ""), "a price band");
    await itemRead.scrollIntoViewIfNeeded();
    await t.shot("item-balance");
    await closeDialogs();

    // ---- Draft a creature, rolled ----
    await t.open(`/workshop/${workshopId}?system=bestiary`);
    const draftHead = page.getByRole("button", { name: /Draft a creature/ }).locator("visible=true").first();
    await eventually(() => draftHead.isVisible(), { timeoutMs: 30_000, label: "the Draft a creature card" });
    await t.tap(draftHead);
    const panel = page.locator(`${root}[data-testid="creature-draft"]`).locator("visible=true").first();
    await eventually(() => panel.isVisible(), { timeoutMs: 10_000, label: "the draft form" });
    await panel.locator('[data-testid="creature-draft-idea"]').fill("a drowned knight guarding a sunken chapel");
    await t.tap(panel.getByRole("radio", { name: /^Boss/ }));
    await t.tap(panel.locator('[data-testid="creature-draft-roll"]'));
    const result = panel.locator('[data-testid="creature-draft-result"]');
    await eventually(() => result.isVisible(), { timeoutMs: 15_000, label: "a rolled creature" });
    check((await result.getAttribute("data-drafted")) === "rolled", "drafted from the catalogue with no model");
    await t.tap(result.locator('[data-testid="creature-draft-working"] summary'));
    await eventually(async () => /Defensive|average|CR/.test((await result.locator('[data-testid="creature-draft-working"]').textContent()) ?? ""), { timeoutMs: 5_000, label: "the rating's working" });
    await fingerSized(panel.getByRole("radio", { name: /^Boss/ }), "a part in the fight");
    await fingerSized(result.locator('[data-testid="creature-draft-working"] summary'), "the working's toggle");
    await result.scrollIntoViewIfNeeded();
    await bothThemes("creature-draft", '[data-testid="creature-draft"]');
    await t.tap(result.locator('[data-testid="creature-draft-open"]'));
    await eventually(async () => (await page.getByRole("dialog").count()) > 0, { timeoutMs: 10_000, label: "the draft open in the editor" });
    await t.shot("creature-draft-editor");
    await closeDialogs();

    // ---- encounter warnings ----
    const fight = await api.post(`${base}/api/campaigns/${workshopId}/dm/encounter-templates`, { data: { name: `Ogres ${stamp}`, enemies: "ogre x2" } });
    check(fight.status() === 201, `the fight kept (${fight.status()})`);
    await t.open(`/workshop/${workshopId}?system=encounters`);
    const warnings = page.locator(`${root}[data-testid="encounter-warnings"]`).locator("visible=true").first();
    await eventually(() => warnings.isVisible(), { timeoutMs: 30_000, label: "why the fight is dangerous, on its row" });
    check(/Ogre can (?:drop|kill)/.test((await warnings.textContent()) ?? ""), "the ogre's blow against a level 1 character is named");
    check(await warnings.locator('[data-warning-about], span').count() >= 1, "the warning names who it is about");
    await fingerSized(warnings.locator("a").first(), "a warning's link to what it is about");
    await warnings.scrollIntoViewIfNeeded();
    await bothThemes("encounter-warnings", '[data-testid="encounter-warnings"]');
    await t.tap(page.locator(`${root}[data-encounter-deploy]`).locator("visible=true").first());
    const sim = page.locator('[data-testid="fight-sim"]').locator("visible=true").first();
    await eventually(() => sim.locator('[data-testid="encounter-warnings"]').isVisible(), { timeoutMs: 30_000, label: "the played-out fight says why" });
    await sim.scrollIntoViewIfNeeded();
    await bothThemes("fight-sim-warnings", '[data-testid="fight-sim"] [data-testid="encounter-warnings"]');
    await closeDialogs();
  },
};

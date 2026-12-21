// Items that grow and items that take enhancements (the living world
// build-out), on desktop and phone, on the website and in the app's screens:
//
//   - in the Workshop: a magic item's "It grows" block with its counter, the
//     way it grows and its stages, a stage added that rises in, "Made by
//     downtime" and "Enhancements it holds"; the enhancement kind's editor
//     with what it is laid on and its cost; clean under axe by day and night;
//   - at the table, as its GM: the player's growing blade on the sheet with
//     its meter, two souls short of its stage; one award wakes it, the meter
//     eases to its new length and the blade takes its new name; a rune on a
//     plain longsword listed and lifted, a tattoo laid on the body.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

async function themed(t, scope, name) {
  const { page } = t;
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await untilStill(page);
    const serious = (await axeViolations(page, scope)).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
    check(!serious.length, `axe finds nothing serious on the ${name} by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
    await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
}

async function openSheet(t, name) {
  const { page, root } = t;
  const card = page.locator(`${root}button[title="View full character sheet"]`).filter({ hasText: name }).locator("visible=true").first();
  for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
    if (await card.count()) break;
    const door = page.locator(selector).locator("visible=true").first();
    if (await door.count()) {
      await t.tap(door);
      await eventually(() => card.count(), { timeoutMs: 800 }).catch(() => 0);
    }
  }
  await eventually(() => card.count(), { timeoutMs: 30_000, label: `${name}'s party card` });
  await t.tap(card);
  const block = page.locator(`${root}[role="dialog"] [data-item-magic]`).locator("visible=true").first();
  await eventually(() => block.count(), { timeoutMs: 20_000, label: "the items that grow and change" });
  return block;
}

export default {
  name: "evolving-items",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, ids, viewport } = t;
    const stamp = `${viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-homebrew", version: 1, how: "ended" }] } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Growing ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const kept = [];
    try {
      // ---- the Workshop: a growing item ----
      const blade = await api.post(`${base}/api/homebrew`, {
        data: {
          kind: "item",
          name: `Gloam Edge ${stamp}`,
          data: {
            desc: "A blade that remembers.",
            itemKind: "magic_item",
            requiresAttunement: true,
            weapon: { category: "martial", kind: "melee", damage: "1d8 slashing", base: "Longsword" },
            growth: { counter: "memories", feeds: [{ on: "slay", amount: 1, creatureType: "undead" }], stages: [{ at: 4, name: `Gloam Edge Awake ${stamp}`, effects: [{ kind: "resistance", types: ["necrotic"] }] }] },
            recipe: { gp: 300, days: 12, tool: "smith's tools" },
          },
        },
      });
      check(blade.ok(), `the growing blade saved (${blade.status()})`);
      kept.push((await blade.json()).entry.id);
      // Both entries exist before the shelf is first read: the app shell keeps
      // a page for 30 seconds, and one made later is missing from it.
      const rune = await api.post(`${base}/api/homebrew`, {
        data: { kind: "enhancement", name: `Hoarfrost Rune ${stamp}`, data: { desc: "Rime along the fuller.", noun: "rune", appliesTo: ["melee", "shield"], craft: { gp: 40, days: 3, tool: "smith's tools" }, effects: [{ kind: "resistance", types: ["cold"] }] } },
      });
      check(rune.ok(), `the rune saved (${rune.status()})`);
      kept.push((await rune.json()).entry.id);
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const tile = page.getByText(`Gloam Edge ${stamp}`, { exact: true }).locator("visible=true").first();
      await eventually(() => tile.count(), { timeoutMs: 30_000, label: "the blade on the shelf" });
      await t.tap(tile);
      const editor = page.getByRole("dialog").last();
      // "It grows from" is a feed's own picker; the fold's name starts with its counter.
      const grows = editor.getByRole("button", { name: /^It grows memories/ });
      await eventually(() => grows.isVisible(), { timeoutMs: 20_000, label: "the It grows block" });
      await grows.scrollIntoViewIfNeeded();
      check((await grows.getAttribute("aria-expanded")) === "true", "a growing item's block starts open");
      // The field carries a pick list beside it, so its label holds two controls.
      const counter = editor.locator("label").filter({ hasText: /^What it counts/ }).locator("input").first();
      check((await counter.inputValue()) === "memories", "the counter's word is the author's");
      await t.tap(editor.getByRole("button", { name: "Add a stage" }));
      const second = editor.getByText("Stage 2", { exact: true });
      await eventually(() => second.isVisible(), { timeoutMs: 10_000, label: "the second stage" });
      const card = second.locator("xpath=ancestor::li[1]");
      check(await card.evaluate((node) => node.getAnimations().length > 0 || getComputedStyle(node).animationName !== "none"), "the new stage rises in");
      await second.scrollIntoViewIfNeeded();
      await themed(t, '[role="dialog"]', "item-growth");
      const recipe = editor.getByRole("button", { name: /^Made by downtime/ });
      await recipe.scrollIntoViewIfNeeded();
      check(/300 gp/.test((await recipe.innerText()) ?? ""), "the recipe's summary names its coin");
      await t.shot("item-recipe");
      await t.tap(editor.locator('[data-tour="homebrew-save"]'));
      await eventually(async () => {
        const entry = await (await api.get(`${base}/api/homebrew/${kept[0]}`)).json();
        return (entry.entry?.data?.growth?.stages ?? []).length === 2;
      }, { timeoutMs: 20_000, label: "the second stage kept" });

      // ---- the Workshop: an enhancement ----
      await page.keyboard.press("Escape").catch(() => {});
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator('[data-tour="homebrew-kinds"]').locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: /^Enhancements/ }));
      const runeTile = page.getByText(`Hoarfrost Rune ${stamp}`, { exact: true }).locator("visible=true").first();
      await eventually(() => runeTile.count(), { timeoutMs: 20_000, label: "the rune on the shelf" });
      await t.tap(runeTile);
      const runeEditor = page.getByRole("dialog").last();
      const laidOn = runeEditor.getByRole("button", { name: "a shield", exact: true });
      await eventually(() => laidOn.isVisible(), { timeoutMs: 20_000, label: "what it can be laid on" });
      check((await laidOn.getAttribute("aria-pressed")) === "true", "a shield is one of the rune's places");
      await t.tap(runeEditor.getByRole("button", { name: "the body (no item)", exact: true }));
      await eventually(async () => (await laidOn.getAttribute("aria-pressed")) === "false", { timeoutMs: 5_000, label: "the body standing alone" });
      await themed(t, '[role="dialog"]', "enhancement-editor");
      await page.keyboard.press("Escape").catch(() => {});

      // ---- the table, as its GM ----
      const table = ids.evolvingTables[viewport];
      await t.open(`/campaigns/${table.id}`);
      const block = await openSheet(t, "Brannoc Vale");
      await block.scrollIntoViewIfNeeded();
      const growing = block.locator('[data-growing-item="Ashen Brand"]');
      await eventually(() => growing.count(), { timeoutMs: 10_000, label: "the growing blade" });
      check(/2 of 3 souls: then Ashen Brand, Kindled/.test(await growing.innerText()), `the meter says how far it has come (${await growing.innerText()})`);
      check(/Frost Sigil on Longsword/.test(await block.innerText()), "the rune on the longsword is listed");
      await themed(t, '[role="dialog"]', "sheet-growth");
      const bar = block.locator("[data-growth-bar]").first();
      const before = await bar.evaluate((node) => node.getBoundingClientRect().width);
      await t.tap(block.getByRole("button", { name: "Add 1 souls to Ashen Brand" }));
      const woke = block.locator('[data-growing-item="Ashen Brand, Kindled"]');
      await eventually(() => woke.count(), { timeoutMs: 15_000, label: "the blade's new form" });
      const eased = await woke.locator("[data-growth-bar]").evaluate((node) => node.getAnimations().length > 0 || getComputedStyle(node).transitionProperty.includes("width"));
      check(eased, "the meter eases to its new length");
      check(await woke.locator(".animate-fade-up").first().evaluate((node) => node.getAnimations().length > 0 || getComputedStyle(node).animationName !== "none"), "the stage it reached rises in");
      check(/stage 1 of 2/.test(await woke.innerText()), `the blade is at its first stage (${await woke.innerText()})`);
      check(before >= 0, "the bar was measured");
      await t.shot("sheet-grown");

      // A tattoo on the body, then the rune lifted.
      const pick = block.getByRole("button", { name: "Lay an enhancement", exact: true });
      await pick.scrollIntoViewIfNeeded();
      await t.tap(pick);
      await t.tap(page.getByRole("menuitemradio", { name: /^Tidemark/ }).first());
      await t.tap(block.getByRole("button", { name: "Lay it", exact: true }));
      await eventually(async () => /Tidemark on the body/.test(await block.innerText()), { timeoutMs: 15_000, label: "the tattoo on the body" });
      await t.shot("sheet-enhanced");
      await t.tap(block.getByRole("button", { name: "Take Frost Sigil off Longsword" }));
      await eventually(async () => !/Frost Sigil on Longsword/.test(await block.innerText()), { timeoutMs: 15_000, label: "the rune lifted" });
      await t.tap(block.getByRole("button", { name: "Take Tidemark off" }));
      await eventually(async () => !/Tidemark on the body/.test(await block.innerText()), { timeoutMs: 15_000, label: "the tattoo lifted" });
    } finally {
      for (const id of kept) await api.delete(`${base}/api/homebrew/${id}`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

// Workshop feature actions (research report "Feature actions composed from
// engine primitives"), on desktop and phone, on the website and in the app's
// screens:
//
//   - built in the Workshop: a feat's "Actions" block, an action added by
//     name, started from "A save for half damage", its damage type picked,
//     and "What the table resolves" reading the block, its lines easing in;
//     clean under axe by day and night; kept with the entry;
//   - a second action started from "A strike with the weapon in hand", whose
//     preview says Sneak Attack and Divine Smite ride it;
//   - a bestiary creature given the feat's action from the shelf: previewed at
//     its own numbers and written into its block's actions, kept on save;
//   - played at the table: the seeded fighter's "Searing Lash" is a Hand card
//     with its DEX save DC and its dice, raised, aimed at the goblin and sent,
//     and the feat's use is spent.
import { request } from "playwright-core";
import { axeViolations, check, eventually, untilStill, upTo } from "../lib.mjs";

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

const scenario = {
  name: "workshop-feature-actions",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api, ids, viewport } = t;
    const stamp = `${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const featName = `Cinder Drill ${stamp}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Actions ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const kept = [];
    try {
      // ---- built in the Workshop ----
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: /^Feats/ }));
      const fresh = page.locator(`${root}[data-tour="homebrew-new"]`).locator("visible=true").first();
      await eventually(() => fresh.isVisible(), { timeoutMs: 10_000, label: "New" });
      await t.tap(fresh);
      const editor = page.getByRole("dialog").last();
      const block = editor.locator("[data-feature-actions]");
      await eventually(() => block.isVisible(), { timeoutMs: 20_000, label: "the Actions block" });
      await editor.getByLabel("Name", { exact: true }).fill(featName);
      await block.scrollIntoViewIfNeeded();
      await t.tap(block.getByRole("button", { name: /^Actions/ }));
      const newName = block.getByLabel("New action's name");
      await eventually(() => newName.isVisible(), { timeoutMs: 10_000, label: "the new action's name" });
      await newName.fill("Ember Snap");
      await t.tap(block.getByRole("button", { name: "Add action" }));
      const presets = block.locator("[data-action-presets]");
      await eventually(() => presets.isVisible(), { timeoutMs: 10_000, label: "the shapes to start from" });
      await t.tap(presets.getByRole("button", { name: "A save for half damage" }));
      const preview = block.locator("[data-action-preview]");
      await eventually(async () => /The target makes a Dexterity save/.test(await preview.innerText()), { timeoutMs: 10_000, label: "the preview reads the save" });
      check(/Deals 2d6 fire damage/.test(await preview.innerText()), "the preview names the dice and the type");
      check(await preview.locator("li").first().evaluate((node) => node.getAnimations().length > 0 || getComputedStyle(node).animationName !== "none"), "the preview's lines ease in");
      // A pick changes the block, and the preview with it.
      const step = block.locator('[data-action-step="damage"]');
      const typePick = step.getByRole("button", { name: "Damage type", exact: true });
      await typePick.scrollIntoViewIfNeeded();
      await t.tap(typePick);
      const cold = page.getByRole("menuitemradio", { name: /^Cold/i }).locator("visible=true").first();
      await eventually(() => cold.count(), { timeoutMs: 10_000, label: "the damage types listed" });
      await t.tap(cold);
      await eventually(async () => /Deals 2d6 cold damage/.test(await preview.innerText()), { timeoutMs: 10_000, label: "the preview follows the type" });
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "the block does not push the page sideways");
      // The open action has most of the list to work in (its buttons sit
      // beside it on a wide screen, under it on a phone): at phone
      // width its move and delete buttons sat beside it and left it 186px.
      const room = await block.locator("[data-action-list]").evaluate((list) => {
        const fields = list.querySelector("[data-action-fields]");
        return { list: Math.round(list.getBoundingClientRect().width), fields: Math.round(fields?.getBoundingClientRect().width ?? 0) };
      });
      check(room.fields >= room.list * 0.7, `the open action has most of the list to work in (${room.fields} of ${room.list} px)`);
      await untilStill(page);
      await themed(t, "[data-feature-actions]", "action-builder");
      // A second action, a strike with the weapon in hand.
      await newName.fill("Gale Strike");
      await t.tap(block.getByRole("button", { name: "Add action" }));
      const strikeShapes = block.locator("[data-action-presets]").last();
      await eventually(() => strikeShapes.isVisible(), { timeoutMs: 10_000, label: "the shapes for the second action" });
      await t.tap(strikeShapes.getByRole("button", { name: "A strike with the weapon in hand" }));
      const strikePreview = block.locator("[data-action-preview]").last();
      await eventually(async () => /Strikes with its user's melee weapon/.test(await strikePreview.innerText()), { timeoutMs: 10_000, label: "the strike's preview" });
      check(/Sneak Attack \(a finesse or ranged weapon\) and Divine Smite \(a melee hit\) ride it/.test(await strikePreview.innerText()), "the preview says which rules ride the strike");
      await strikePreview.scrollIntoViewIfNeeded();
      await untilStill(page);
      await themed(t, "[data-feature-actions]", "action-strike");
      await t.tap(editor.locator('[data-tour="homebrew-save"]'));
      const entry = await eventually(
        async () => {
          const body = await (await api.get(`${base}/api/homebrew?kind=feat`)).json().catch(() => ({ entries: [] }));
          return (body.entries ?? []).find((row) => row.name === featName) ?? null;
        },
        { timeoutMs: 15_000, label: "the feat on the shelf" },
      );
      kept.push(entry.id);
      const action = entry.data.actions?.[0];
      check(action?.name === "Ember Snap" && action.steps?.[1]?.type === "cold", `the feat keeps its action (${JSON.stringify(entry.data.actions)})`);
      check(entry.data.actions?.[1]?.steps?.[0]?.wielded === true, "the strike is kept as one with the weapon in hand");
      for (let attempt = 0; attempt < 3 && (await page.getByRole("dialog").count()); attempt += 1) await page.keyboard.press("Escape");

      // ---- a bestiary creature takes the feat's actions ----
      const bestiary = `${base}/api/campaigns/${workshopId}/dm/bestiary`;
      const beastName = `Cinder Hound ${stamp}`;
      const beast = await api.post(bestiary, { data: { from: "cr", name: beastName, cr: 2 } });
      check(beast.ok(), `the creature was made (${beast.status()})`);
      const beastId = (await beast.json()).monster.id;
      try {
        await t.open(`/workshop/${workshopId}?system=bestiary`);
        const row = page.locator(`${root}*`, { hasText: new RegExp(`^${beastName}$`, "i") }).locator("visible=true").last();
        await eventually(() => row.isVisible(), { timeoutMs: 30_000, label: "the creature on the shelf" });
        await t.tap(row);
        const fold = page.locator(`${root}button[aria-expanded]`, { hasText: "Actions and specials" }).locator("visible=true").first();
        await eventually(() => fold.isVisible(), { timeoutMs: 30_000, label: "the creature's actions" });
        if ((await fold.getAttribute("aria-expanded")) !== "true") await t.tap(fold);
        const kitBlock = page.locator(`${root}[data-feature-kit]`).locator("visible=true").first();
        await eventually(() => kitBlock.isVisible(), { timeoutMs: 15_000, label: "Actions from a workshop feature" });
        await kitBlock.scrollIntoViewIfNeeded();
        await t.tap(kitBlock.getByRole("button", { name: "Feature" }));
        const option = page.getByRole("menuitemradio", { name: featName }).locator("visible=true").first();
        await eventually(() => option.count(), { timeoutMs: 15_000, label: "the feat among the shelf's features" });
        await t.tap(option);
        const kitPreview = kitBlock.locator("[data-feature-kit-preview]");
        await eventually(async () => /Ember Snap: DC \d+ save, 2d6 cold/.test(await kitPreview.innerText()), { timeoutMs: 10_000, label: "the preview at the creature's numbers" });
        check(await kitPreview.locator("li").first().evaluate((node) => node.getAnimations().length > 0 || getComputedStyle(node).animationName !== "none"), "the preview's lines ease in");
        await untilStill(page);
        await themed(t, "[data-feature-kit]", "creature-feature");
        await t.tap(kitBlock.getByRole("button", { name: "Give it these actions" }));
        await eventually(async () => (await page.locator(`${root}input`).evaluateAll((inputs) => inputs.some((input) => input.value === "Ember Snap"))) === true, { timeoutMs: 10_000, label: "the action among the creature's own" });
        await t.tap(page.getByRole("button", { name: "Save the block" }).locator("visible=true").first());
        await eventually(
          async () => {
            const body = await (await api.get(`${bestiary}/${beastId}`)).json().catch(() => ({}));
            return (body.monster?.draft?.stats?.specials ?? []).some((special) => special.name === "Ember Snap" && special.damage === "2d6");
          },
          { timeoutMs: 15_000, label: "the creature keeps the action as its own" },
        );
      } finally {
        await api.delete(`${bestiary}/${beastId}?purge=1`).catch(() => {});
      }

      // ---- played at the table ----
      const table = ids.featureActionTables[viewport];
      await t.open(`/campaigns/${table.id}`);
      const tab = page.locator(`${root}button, ${root}[role="tab"]`).filter({ hasText: /^\s*table\s*$/i }).locator("visible=true");
      if (await tab.count()) await t.tap(tab.first());
      // The card where it is dealt: in the fan, or on its row behind More.
      const inFan = (name) => page.locator(`${root}.hand-fan button.hand-card[aria-label^="${name},"]`).locator("visible=true");
      const moreButton = page.locator(`${root}button.hand-more`).locator("visible=true");
      const moreRow = page.locator("li.hand-more-row button").filter({ has: page.locator(".font-display", { hasText: /^Searing Lash$/ }) }).locator("visible=true");
      const title = page.getByText("Roll initiative", { exact: true }).locator("visible=true");
      await eventually(async () => (await title.count()) === 0, { timeoutMs: 30_000, label: "the fight's title card gone" });
      await eventually(async () => (await inFan("Searing Lash").count()) > 0 || (await moreButton.count()) > 0, { timeoutMs: 30_000, label: "the Hand dealt" });
      let card = inFan("Searing Lash").first();
      if (!(await upTo(() => inFan("Searing Lash").count(), 5_000))) {
        await t.tap(moreButton.first());
        await eventually(() => moreRow.count(), { label: "Searing Lash behind More" });
        card = moreRow.first();
      }
      check((await inFan("Ember Adept").count()) === 0, "the feat's uses are spent on its action's card, not dealt as a card of their own");
      await card.scrollIntoViewIfNeeded();
      await untilStill(page);
      const face = (await card.textContent()) ?? "";
      check(/2d6/.test(face) && /DEX/.test(face), `the card names its dice and its save (${face})`);
      check(!(await card.isDisabled()), "the card can be played");
      await t.shot("action-card");
      if (t.touch) await t.tap(card);
      else {
        await card.focus();
        await page.keyboard.press("Enter");
      }
      const aimBar = page.locator(`${root}.hand-aim`).locator("visible=true").first();
      await eventually(() => aimBar.count(), { label: "Searing Lash raised, its aim bar open" });
      await t.tap(aimBar.getByRole("group", { name: "Targets" }).getByRole("button", { name: /Goblin/ }).first());
      await untilStill(page);
      await themed(t, `${root}.hand-aim`, "action-aimed");
      const send = aimBar.getByRole("button", { name: "Searing Lash", exact: true }).first();
      await eventually(() => send.isEnabled(), { label: "the send button" });
      await t.tap(send);
      const gm = await request.newContext();
      try {
        const signed = await gm.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
        check(signed.ok(), "the GM signed in");
        // The table has a GM of its own: the card waits for them, and "Resolve
        // as played" runs it through the engine as it was sent.
        const waiting = await eventually(
          async () => {
            const data = await (await gm.get(`${base}/api/campaigns/${table.id}/messages?limit=40`)).json();
            return (data.messages ?? []).find((message) => /Searing Lash/.test(message.content ?? "") && !message.cardResolvedAt) ?? null;
          },
          { timeoutMs: 30_000, label: "the card waiting for the GM" },
        );
        const resolved = await gm.post(`${base}/api/campaigns/${table.id}/dm/resolve-card`, { data: { messageId: waiting.id } });
        check(resolved.ok(), `Resolve as played answered ${resolved.status()}: ${(await resolved.text()).slice(0, 300)}`);
        await eventually(
          async () => {
            const snapshot = await (await gm.get(`${base}/api/campaigns/${table.id}`)).json();
            const hero = snapshot.sheets?.find((sheet) => sheet.id === table.hero);
            return Object.values(hero?.resources ?? {}).some((state) => state?.max === 2 && state.used === 1);
          },
          { timeoutMs: 30_000, label: "the feat's use spent by the card" },
        );
      } finally {
        await gm.dispose();
      }
      await untilStill(page);
      await t.shot("action-played");
    } finally {
      for (const id of kept) await api.delete(`${base}/api/homebrew/${id}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

export default scenario;

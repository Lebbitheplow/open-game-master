// Audit WA-09 and WA-10 (the Workshop audit of 2026-10-26), on
// desktop and phone:
//
//   - WorldForge with no entries is no listbox: its empty state holds the
//     buttons to make a first entry, and axe found a listbox holding no
//     options (aria-required-children). The empty wiki passes axe now, and
//     the list is a listbox again once it has a row.
//   - Shops had no way in: the Market sits under Lore's entries. Create
//     offers a Shop, which opens Lore with the Market's form ready, and the
//     command palette's New shop does the same. A shop whose opening is lost
//     on the connection says so and keeps its name (WA-05).
//
// Issue 1543, first: the strip of tools over an open tool shows every tool
// (Rules, Plugin and Share sat past its right edge, on a strip that scrolls
// sideways with no scrollbar), and a variant rule's switch shows its new
// state where it was pressed, keeps the one pressed before it, and goes back
// with the server's reason when the change is refused.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const TOOLS = ["world", "storyboard", "party", "maps", "region", "encounters", "cast", "factions", "bestiary", "homebrew", "lore", "tables", "themes", "rules", "plugin", "share"];

export default {
  name: "workshop-discovery",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Discovery ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["hub", "world", "lore", "rules", "share"].map((tool) => ({ id: `workshop-${tool}`, version: 2, how: "ended" })) } });
    const params = async () => (await t.url()).searchParams;
    const shopName = () => page.getByRole("textbox", { name: "Shop name" }).locator("visible=true").first();

    // ---- issue 1543: every tool is on the strip ----
    // Share is the last cell: the one a sideways strip hid first.
    await t.open(`/workshop/${id}?system=share`);
    const rail = page.locator(`${root}[data-tour="system-rail"] nav`).locator("visible=true").first();
    await eventually(() => rail.isVisible(), { timeoutMs: 30_000, label: "the tool strip" });
    await untilStill(page);
    const cells = await rail.evaluate((nav) => {
      const box = nav.getBoundingClientRect();
      const right = Math.min(box.right, window.innerWidth);
      return [...nav.querySelectorAll('[data-tour^="system-tab-"]')].map((cell) => {
        const rect = cell.getBoundingClientRect();
        return {
          id: (cell.getAttribute("data-tour") ?? "").replace("system-tab-", ""),
          current: cell.getAttribute("aria-current") === "page",
          shown: rect.width > 0 && rect.left >= box.left - 1 && rect.right <= right + 1,
        };
      });
    });
    check(cells.map((cell) => cell.id).join(",") === TOOLS.join(","), `the strip lists every tool (${cells.map((cell) => cell.id).join(",")})`);
    const open = cells.find((cell) => cell.current);
    check(open?.id === "share" && open.shown, `the open tool's own cell is on screen (${JSON.stringify(open)})`);
    // A phone's strip is swiped; a window with a mouse shows them all.
    if (t.viewport !== "phone") {
      const hidden = cells.filter((cell) => !cell.shown).map((cell) => cell.id);
      check(hidden.length === 0, `no tool sits past the strip's edge (${hidden.join(", ")})`);
    }
    await t.shot("tool-strip");

    // ---- issue 1543: a variant rule's switch answers where it is pressed ----
    await t.open(`/workshop/${id}?system=rules`);
    const rule = (name) => page.getByRole("switch", { name, exact: true }).locator("visible=true").first();
    const isOn = async (name) => (await rule(name).getAttribute("aria-checked")) === "true";
    await eventually(() => rule("Flanking").isVisible(), { timeoutMs: 30_000, label: "the variant rules" });
    check(!(await isOn("Flanking")) && !(await isOn("Encumbrance")), "a new workshop starts with both rules off");
    await t.tap(rule("Flanking"));
    await eventually(() => isOn("Flanking"), { timeoutMs: 5_000, label: "Flanking switched on where it was pressed" });
    await t.tap(rule("Encumbrance"));
    await eventually(() => isOn("Encumbrance"), { timeoutMs: 5_000, label: "Encumbrance switched on where it was pressed" });
    // The second change carried the first: both are kept, not only the last.
    await eventually(async () => {
      const kept = (await (await api.get(`${base}/api/workshops/${id}`)).json()).workshop?.gameSettings?.variantRules;
      return Boolean(kept?.flanking && kept?.encumbrance);
    }, { timeoutMs: 10_000, label: "both rules kept by the server" });
    check(await isOn("Flanking"), "Flanking is still on after the second rule");
    // A refused change goes back, and says why in the server's words.
    const settingsRoute = /\/api\/campaigns\/[^/]+\/settings$/;
    await page.route(settingsRoute, (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "The check refused that rule." }) })
        : route.continue(),
    );
    await t.tap(rule("Flanking"));
    const refused = page.getByRole("alert").filter({ hasText: "The check refused that rule." }).locator("visible=true").first();
    await eventually(() => refused.isVisible(), { timeoutMs: 10_000, label: "the refusal, said as an alert" });
    await eventually(() => isOn("Flanking"), { timeoutMs: 5_000, label: "the refused switch back on" });
    await page.unroute(settingsRoute);
    await t.shot("variant-rules");

    // ---- the empty wiki ----
    await t.open(`/workshop/${id}?system=world`);
    const empty = page.locator(`${root}[data-testid="world-empty-create"]`).locator("visible=true").first();
    await eventually(() => empty.isVisible(), { timeoutMs: 30_000, label: "the empty wiki" });
    const scoped = await empty.evaluate((node) => {
      // The entries box that holds the empty state; axe runs over it.
      let box = node.parentElement;
      while (box && !String(box.className).includes("max-h-[60vh]")) box = box.parentElement;
      if (!box) return { found: false, role: null };
      box.setAttribute("data-axe-scope", "empty-entries");
      return { found: true, role: box.getAttribute("role") };
    });
    check(scoped.found, "the entries box around the empty state");
    check(scoped.role === null, `the empty entries box claims no role (${scoped.role})`);
    const violations = await axeViolations(page, '[data-axe-scope="empty-entries"]');
    check(violations.length === 0, `axe on the empty wiki: ${violations.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
    await t.shot("empty-wiki");

    // ---- Create: a Shop opens the Market's form under Lore ----
    await t.tap(empty.locator('[data-testid="create-open"]'));
    const chooser = page.getByRole("dialog");
    await t.tap(chooser.locator('[data-testid="create-choice-shop"]'));
    const lands = (await chooser.locator('[data-testid="create-lands"]').innerText()).trim();
    check(/Lore/.test(lands) && /Market/.test(lands), `a shop says it lands in Lore's Market (${lands})`);
    await t.shot("create-shop");
    await t.tap(chooser.locator('[data-testid="create-step"]', { hasText: "Open a shop" }));
    await eventually(async () => (await params()).get("system") === "lore", { timeoutMs: 20_000, label: "the Lore tool" });
    await eventually(() => shopName().isVisible(), { timeoutMs: 20_000, label: "the Market's form, opened" });
    await eventually(() => shopName().evaluate((node) => node === document.activeElement), { timeoutMs: 5_000, label: "the shop's name taking the focus" });
    await t.shot("shop-form");

    // ---- the Lore card names its shops ----
    const shop = `Marla's Sundries ${Date.now().toString(36)}`;
    await shopName().fill(shop);
    const bare = page.getByRole("switch", { name: /Stock the shelves/ }).locator("visible=true").first();
    if ((await bare.getAttribute("aria-checked")) === "true") await t.tap(bare);
    // A connection that drops before the server answers (audit WA-05): the
    // market is read again, the shop is not there, it says so, and the name
    // stays to press Open it again.
    const shopsRoute = /\/api\/campaigns\/[^/]+\/shops$/;
    await page.route(shopsRoute, (route) => (route.request().method() === "POST" ? route.abort("failed") : route.continue()));
    await t.tap(page.getByRole("button", { name: "Open it" }).locator("visible=true").first());
    const alert = page.getByRole("alert").filter({ hasText: /not opened|not known yet/ }).locator("visible=true").first();
    await eventually(() => alert.isVisible(), { timeoutMs: 15_000, label: "the lost opening said as an alert" });
    check((await shopName().inputValue()) === shop, "the shop's name is kept");
    await page.unroute(shopsRoute);
    await t.tap(page.getByRole("button", { name: "Open it" }).locator("visible=true").first());
    await eventually(async () => {
      const body = await (await api.get(`${base}/api/campaigns/${id}/shops`)).json().catch(() => ({}));
      return (body.shops ?? []).some((entry) => entry.name === shop);
    }, { timeoutMs: 15_000, label: "the shop kept" });

    // ---- the palette's New shop, from the hub ----
    await t.open(`/workshop/${id}`);
    const cards = page.locator(`${root}[data-tour="hub-systems"]`).locator("visible=true").first();
    await eventually(() => cards.isVisible(), { timeoutMs: 30_000, label: "the hub's systems" });
    // The card's figure counts the shop; its line says shops live here.
    const lore = cards.locator("li", { hasText: "Facts, handouts & shops" }).first();
    await eventually(async () => /(^|\D)1(\D|$)/.test((await lore.textContent()) ?? ""), { timeoutMs: 15_000, label: "the Lore card counting the shop" });
    const palette = page.getByRole("button", { name: /open the command palette/ }).locator("visible=true").first();
    await t.tap(palette);
    const search = page.getByRole("dialog").getByRole("combobox").or(page.getByRole("dialog").getByRole("textbox")).first();
    await eventually(() => search.isVisible(), { timeoutMs: 10_000, label: "the palette" });
    await search.fill("shop");
    const option = page.getByRole("option", { name: /New shop/ }).first();
    await eventually(() => option.isVisible(), { timeoutMs: 10_000, label: "New shop in the palette" });
    await t.tap(option);
    await eventually(async () => (await params()).get("system") === "lore", { timeoutMs: 20_000, label: "the Lore tool from the palette" });
    await eventually(() => shopName().isVisible(), { timeoutMs: 20_000, label: "the Market's form, from the palette" });

    // ---- the wiki is a listbox again once it has a row ----
    const entry = await api.post(`${base}/api/campaigns/${id}/world/entities`, { data: { typeId: "t_location", name: "Saltreach", text: "A harbour." } });
    if (entry.ok()) {
      await t.open(`/workshop/${id}?system=world`);
      const list = page.locator(`${root}[role="listbox"][aria-label="Entries"]`).locator("visible=true").first();
      await eventually(() => list.count(), { timeoutMs: 30_000, label: "the wiki's listbox with a row" });
      check((await list.getByRole("option").count()) >= 1, "its rows are options");
    }
  },
};

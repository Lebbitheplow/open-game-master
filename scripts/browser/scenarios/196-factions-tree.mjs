// The Factions shelf as a tree by who serves whom (the factions design,
// step 1), on desktop and phone: a group sits under the one it serves
// first, its card says whom it serves and what it is a member of, the list
// can be read A to Z and one type at a time, and a group that serves two
// says on the link which it serves first. A shelf where nobody serves
// anybody is shown no layout control.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "factions-tree",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "factions"].flatMap((tool) => [1, 2].map((version) => ({ id: `workshop-${tool}`, version, how: "ended" }))) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Tree ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${id}`;
    const read = async (url) => (await api.get(url)).json();
    const part = (testid) => page.locator(`${root}[data-testid="${testid}"], [role="dialog"] [data-testid="${testid}"]`).locator("visible=true").last();
    const clean = async (locator, name) => {
      await locator.evaluate((node, scope) => node.setAttribute("data-axe-scope", scope), name);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        const found = await axeViolations(page, `[data-axe-scope="${name}"]`);
        check(found.length === 0, `axe on ${name} by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
        await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
      }
      if (t.viewport !== "phone") return;
      const small = await locator.evaluate((node) => [...node.querySelectorAll("button")].filter((entry) => ((box) => box.height > 0 && box.height < 39.5)(entry.getBoundingClientRect())).map((entry) => entry.textContent || entry.getAttribute("aria-label")));
      check(small.length === 0, `every button of ${name} is finger-sized (${small.join(", ")})`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(over <= 1, `the page does not scroll sideways at ${name} (${over}px)`);
    };
    // The shelf as drawn: each card's name and how far it is set in.
    const drawn = () =>
      page.locator(`${root}[data-tour="factions-list"]`).locator("visible=true").last().evaluate((list) =>
        [...list.querySelectorAll('[data-testid="faction-row"]')].map((row) => ({
          name: row.querySelector("p span")?.textContent ?? "",
          depth: Number(row.getAttribute("data-depth")),
          left: Math.round(row.getBoundingClientRect().left),
          ties: row.querySelector('[data-testid="faction-ties"]')?.textContent ?? "",
        })),
      );
    const option = (name) => page.getByRole("option", { name }).or(page.getByRole("menuitemradio", { name })).or(page.getByRole("menuitem", { name })).locator("visible=true").first();
    try {
      const entities = `${shop}/world/entities`;
      const group = async (name, tagline) => (await (await api.post(entities, { data: { typeId: "t_faction", name, tagline } })).json()).entity;
      const crown = await group("The River Crown", "It rules the river.");
      const reed = await group("The Reed Clan", "They hold the crossings.");
      const ash = await group("Ash Company", "Hired spears.");
      const league = await group("The Ford League", "Towns that trade.");
      check((await api.post(`${shop}/factions`, { data: { name: "The Drowned Mother", kind: "deity", blurb: "She keeps what the river takes." } })).ok(), "a god on the shelf");

      // ---- nobody serves anybody: a list, and no layout control ----
      await t.open(`/workshop/${id}?system=factions`);
      const list = page.locator(`${root}[data-tour="factions-list"]`).locator("visible=true").last();
      await eventually(async () => (await drawn()).length === 5, { timeoutMs: 30_000, label: "the five on the shelf" });
      check((await page.locator('[data-testid="factions-view-tree"]').count()) === 0, "a shelf with no tree is offered no layout");
      check((await drawn()).every((row) => row.depth === 0 && !row.ties), "no card is set in or names a tie");

      // ---- the ties: the clan serves the crown (a hidden truth) and sits in the league; the company serves the clan ----
      const link = (lid, from, to, label, extra = {}) => ({ id: lid, from: from.ref, to: to.ref, label, veracity: "known", oneway: false, rank: "", ...extra });
      const links = [link("l_a", reed, crown, "serves", { veracity: "hidden" }), link("l_b", ash, reed, "serves"), link("l_c", reed, league, "member of", { rank: "Second Seat" })];
      check((await api.patch(`${shop}/world`, { data: { links } })).ok(), "the ties are kept");
      // By way of another tool: in the app, opening the page one is on is no
      // navigation, and the shelf would keep what it had read.
      await t.open(`/workshop/${id}?system=world`);
      await t.open(`/workshop/${id}?system=factions`);
      const controls = part("factions-shelf-controls");
      await eventually(() => controls.isVisible(), { timeoutMs: 30_000, label: "the shelf's layout and filter" });
      await eventually(async () => (await drawn()).some((row) => row.depth === 2), { label: "the tree" });
      const tree = await drawn();
      const at = (name) => tree.find((row) => row.name === name);
      check(tree.map((row) => `${row.depth} ${row.name}`).join(" | ") === "0 The Drowned Mother | 0 The Ford League | 0 The River Crown | 1 The Reed Clan | 2 Ash Company", `the tree by who serves whom (${tree.map((row) => `${row.depth} ${row.name}`).join(" | ")})`);
      check(at("The Reed Clan").left > at("The River Crown").left && at("Ash Company").left > at("The Reed Clan").left, "a group is set in under the one it serves");
      check(/Serves The River Crown/.test(at("The Reed Clan").ties) && /Hidden truth/.test(at("The Reed Clan").ties) && /Member of The Ford League \(Second Seat\)/.test(at("The Reed Clan").ties), `the card names its ties (${at("The Reed Clan").ties})`);
      check(/Serves The Reed Clan/.test(at("Ash Company").ties) && !at("The River Crown").ties, "serving is said on the one who serves");
      await untilStill(page);
      await clean(controls, "shelf-controls");
      await clean(list, "shelf-tree");

      // ---- A to Z ----
      await t.tap(part("factions-view-az"));
      await eventually(async () => (await drawn()).every((row) => row.depth === 0), { label: "the list by name" });
      check((await drawn()).map((row) => row.name).join(" | ") === "Ash Company | The Drowned Mother | The Ford League | The Reed Clan | The River Crown", `A to Z (${(await drawn()).map((row) => row.name).join(" | ")})`);
      check(/Serves The River Crown/.test((await drawn()).find((row) => row.name === "The Reed Clan").ties), "a card still names its ties");
      await untilStill(page);
      await clean(list, "shelf-az");
      await t.tap(part("factions-view-tree"));
      await eventually(async () => (await drawn()).some((row) => row.depth === 2), { label: "the tree again" });

      // ---- one type ----
      const god = (await read(`${shop}/factions`)).factions.find((faction) => faction.name === "The Drowned Mother").type ?? "God";
      const filter = part("factions-type-filter");
      await t.tap(filter.getByRole("combobox", { name: "Show one type" }).or(filter.getByRole("button", { name: "Show one type" })).first());
      await t.tap(option(god));
      await eventually(async () => (await drawn()).length === 1, { label: "one type alone" });
      check((await drawn())[0].name === "The Drowned Mother", "the filter shows the gods");
      await t.tap(filter.getByRole("combobox", { name: "Show one type" }).or(filter.getByRole("button", { name: "Show one type" })).first());
      await t.tap(option("Every type"));
      await eventually(async () => (await drawn()).length === 5, { label: "every type again" });

      // ---- a second group served: which one first ----
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(reed.ref)}`);
      const add = page.getByRole("button", { name: "Add a link" }).locator("visible=true").last();
      await eventually(() => add.isVisible(), { timeoutMs: 30_000, label: "the clan's page" });
      await t.tap(add);
      const find = page.getByRole("textbox", { name: "Find the other end" }).locator("visible=true").last();
      await eventually(() => find.isVisible(), { label: "the other end of the link" });
      await find.fill("Ford League");
      await t.tap(page.getByRole("option", { name: /The Ford League/ }).locator("visible=true").last());
      const words = page.getByRole("combobox", { name: "The link's words" }).or(page.getByRole("button", { name: "The link's words" })).locator("visible=true").last();
      await eventually(() => words.isVisible(), { label: "the link's words" });
      check((await page.locator('[data-testid="world-link-first"]').count()) === 0, "a link that is not serving is not asked which comes first");
      await t.tap(words);
      await t.tap(option("serves"));
      const first = part("world-link-first");
      await eventually(() => first.isVisible(), { label: "which it serves first" });
      await untilStill(page);
      // The new box alone: the editor's older buttons are not this check's.
      await first.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await clean(first, "link-first");
      const tall = await first.evaluate((node) => node.getBoundingClientRect().height);
      check(tall >= 39.5, `the box is finger-sized (${tall}px)`);
      await t.tap(first.getByRole("checkbox"));
      await t.tap(page.getByRole("button", { name: "Add link" }).locator("visible=true").last());
      await eventually(async () => (await read(`${shop}/world`)).doc?.links?.some((entry) => entry.to === league.ref && entry.label === "serves" && entry.first === true), { timeoutMs: 15_000, label: "the link kept as served first" });
      const shelf = await read(`${shop}/factions`);
      const under = (entity) => shelf.tree.find((row) => row.id === entity.ref.split(":")[1])?.depth;
      check(under(reed) === 1 && under(league) === 0 && under(ash) === 2, `the clan sits under the league now (${JSON.stringify(shelf.tree)})`);
      check(shelf.factions.find((faction) => faction.name === "The Reed Clan").ties.map((tie) => `${tie.kind} ${tie.name}${tie.first ? " first" : ""}`).join(" | ") === "serves The Ford League first | serves The River Crown | member The Ford League", "its card names the rest");
    } finally {
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

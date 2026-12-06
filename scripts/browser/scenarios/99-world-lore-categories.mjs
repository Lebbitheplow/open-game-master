// Issue 1267. Lore written as the World Lore writes it (a category and no
// WorldForge type) shows in the wiki under its category, not all under
// Other. And an entry's page lists a family link added from the other end
// with its own links, read from its own end: Ashley's "child of" holds both
// Uther, whom she was linked to, and Irene, who was linked to her as her
// parent, with no second, unlabelled list under a rule.
import { check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "world-lore-categories",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    // The same pages by day too, the theme being the viewer's saved choice.
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    const made = await api.post(`${base}/api/workshops`, { data: { title: "Lore categories", description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "cast", "lore", "factions"].map((tool) => ({ id: `workshop-${tool}`, version: 1, how: "ended" })) } });
    try {
      for (const [category, title] of [["geography", "The Ashen Coast"], ["history", "The Long Winter"], ["religion", "The Quiet Choir"]]) {
        const lore = await api.post(`${base}/api/campaigns/${id}/lore`, { data: { category, title, body: `${title}, as the World Lore wrote it.` } });
        check(lore.ok(), `the ${category} lore entry answered ${lore.status()}`);
      }
      const entities = `${base}/api/campaigns/${id}/world/entities`;
      const character = async (name) => (await (await api.post(entities, { data: { typeId: "t_character", name } })).json()).entity;
      const ashley = await character("Ashley Raigor");
      const uther = await character("Uther Raigor");
      const irene = await character("Irene Murdrel");
      const link = (id, from, label, to) => ({ id, from, to, label, veracity: "known", oneway: false, rank: "" });
      const linked = await api.patch(`${base}/api/campaigns/${id}/world`, {
        data: { links: [link("l_child", ashley.ref, "child of", uther.ref), link("l_parent", irene.ref, "parent of", ashley.ref)] },
      });
      check(linked.ok(), `the links answered ${linked.status()}`);

      // The wiki's type filter names each category; nothing is Other.
      await t.open(`/workshop/${id}?system=world&view=wiki`);
      const types = page.locator(`${root}[role="group"][aria-label="Types"]`).first();
      for (const name of ["Geography 1", "History 1", "Religion 1", "Character 3"]) {
        await eventually(() => types.getByRole("button", { name }).count(), { timeoutMs: 30_000, label: `the ${name} filter` });
      }
      check((await types.getByRole("button", { name: /^Other/ }).count()) === 0, "a lore entry still filed as Other");
      await t.shot("wiki-types");

      // Ashley's links: one "child of" row with both parents.
      await t.open(`/workshop/${id}?system=world&view=wiki&entry=${encodeURIComponent(ashley.ref)}`);
      const links = page.locator(`${root}section[aria-label="Links"]`).first();
      await eventually(() => links.getByText("Irene Murdrel").count(), { timeoutMs: 30_000, label: "Irene on Ashley's page" });
      const childOf = links.locator("div", { has: page.getByText("child of", { exact: true }) }).last();
      check((await childOf.getByText("Uther Raigor").count()) === 1 && (await childOf.getByText("Irene Murdrel").count()) === 1, "both parents under Ashley's child of");
      check((await links.getByText("parent of Ashley Raigor").count()) === 0, "Irene's link still read as a sentence under a rule");
      await links.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      await t.shot("ashley-links");

      // Uther's page shows the link Ashley holds, turned round.
      await t.open(`/workshop/${id}?system=world&view=wiki&entry=${encodeURIComponent(uther.ref)}`);
      const utherLinks = page.locator(`${root}section[aria-label="Links"]`).first();
      await eventually(() => utherLinks.getByText("parent of", { exact: true }).count(), { timeoutMs: 30_000, label: "Uther's parent of" });
      check((await utherLinks.getByText("Ashley Raigor").count()) === 1, "Ashley under Uther's parent of");

      try {
        await setTheme("light");
        await t.open(`/workshop/${id}?system=world&view=wiki&entry=${encodeURIComponent(ashley.ref)}`);
        const byDay = page.locator(`${root}section[aria-label="Links"]`).first();
        await eventually(() => byDay.getByText("Irene Murdrel").count(), { timeoutMs: 30_000, label: "Ashley's page by day" });
        await byDay.scrollIntoViewIfNeeded();
        await untilStill(page).catch(() => undefined);
        await t.shot("ashley-links-day");
      } finally {
        await setTheme("dark");
      }
    } finally {
      await api.delete(`${base}/api/workshops/${id}`);
    }
  },
};

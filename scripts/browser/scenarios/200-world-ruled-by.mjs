// Factions step 2 in the browser: a place's entry in the World editor says
// who rules it, and where that is said when it is not the place's own link.
// Vessen is "ruled by" the Salt Crown; the Docks are part of Vessen and say
// so. The link editor says under such a link what it does, and says a false
// belief names no ruler. Exactly one thing on the page is called "Ruled by":
// the type's older free-text field reads "How it is ruled", and where a place
// has those words and no ruler, one line says what the game reads. Read by
// night and by day.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const scenario = {
  name: "world-ruled-by",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const made = await api.post(`${base}/api/workshops`, { data: { title: "Who rules here", description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    // The tool's first-visit tour opens over whatever is about to be pressed.
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    const entities = `${base}/api/campaigns/${id}/world/entities`;
    const entity = async (typeId, name) => (await (await api.post(entities, { data: { typeId, name } })).json()).entity;
    const heading = (name) => page.locator(`${root}[data-tour="world-entry"] h3`, { hasText: name });
    const entry = page.locator(`${root}[data-tour="world-entry"]`);
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    try {
      const vessen = await entity("t_location", "Vessen");
      const docks = await entity("t_location", "The Docks");
      const crown = await entity("t_faction", "The Salt Crown");
      const filed = await api.patch(`${base}/api/campaigns/${id}/overworld`, { data: { parent: { locationId: docks.id, parentName: "Vessen" } } });
      check(filed.ok(), `the Docks filed under Vessen: ${filed.status()}`);
      const patched = await api.patch(`${base}/api/campaigns/${id}/world`, {
        data: { links: [{ id: "l_crown", from: vessen.ref, to: crown.ref, label: "ruled by", veracity: "known", oneway: false, rank: "" }] },
      });
      check(patched.ok(), "the link saved");

      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(vessen.ref)}`);
      await eventually(() => heading("Vessen").count(), { timeoutMs: 30_000, label: "Vessen's entry" });
      await eventually(async () => /Ruled by\s*The Salt Crown/.test((await entry.innerText().catch(() => "")) ?? ""), { label: "Vessen says who rules it" });
      check(!/Ruler named on/.test(await entry.innerText()), "its own link needs no second line");
      await untilStill(page).catch(() => undefined);
      await t.shot("place-dark");

      // The link editor says what the link does, and what a false belief does not.
      const edit = entry.getByRole("button", { name: "Edit the link to The Salt Crown" }).first();
      await edit.scrollIntoViewIfNeeded();
      await edit.click({ force: true });
      const note = page.locator(`${root}[data-testid="world-link-ruler-note"]`);
      await eventually(() => note.count(), { label: "the ruler note" });
      check(/The ruler is the law in this place/.test(await note.innerText()), "the note says the ruler is the law");
      for (const mode of ["dark", "light"]) {
        await setTheme(mode);
        await page.waitForTimeout(400);
        const faults = await axeViolations(page, `${root}[data-tour="world-link-editor"]`);
        check(!faults.length, `the link editor passes axe (${mode}): ${JSON.stringify(faults).slice(0, 400)}`);
        await note.scrollIntoViewIfNeeded();
        await untilStill(page).catch(() => undefined);
        await t.shot(`link-${mode}`);
      }
      await setTheme("dark");

      // The author's own words on a place nobody rules: the hint, and no fact.
      const gull = await entity("t_location", "Gullhaven");
      const words = await api.patch(`${entities}/${encodeURIComponent(gull.ref)}`, { data: { fields: { f_ruler: "The harbour council" } } });
      check(words.ok(), `Gullhaven's words saved: ${words.status()}`);
      const sameWords = await api.patch(`${entities}/${encodeURIComponent(vessen.ref)}`, { data: { fields: { f_ruler: "A crown of salt, by old right" } } });
      check(sameWords.ok(), "Vessen's words saved");
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(gull.ref)}`);
      await eventually(() => heading("Gullhaven").count(), { timeoutMs: 30_000, label: "Gullhaven's entry" });
      const hint = page.locator(`${root}[data-testid="world-ruler-hint"]`);
      await eventually(() => hint.count(), { label: "the hint under a place with words and no ruler" });
      check(/"How it is ruled" is your own words/.test(await hint.innerText()), "the hint names the field");
      check(/How it is ruled\s*The harbour council/.test(await entry.innerText()), "the old field under its new label, its words kept");
      check(!/Ruled by/.test(await entry.innerText()), "nothing here is called Ruled by: nobody rules it");
      await hint.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      await t.shot("words-dark");
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(vessen.ref)}`);
      await eventually(() => heading("Vessen").count(), { timeoutMs: 30_000, label: "Vessen again" });
      await eventually(async () => /How it is ruled\s*A crown of salt/.test((await entry.innerText().catch(() => "")) ?? ""), { label: "Vessen's words" });
      check(((await entry.innerText()).match(/Ruled by/g) ?? []).length === 1, "one thing on the page is called Ruled by: the tie");
      check(!(await hint.count()), "no hint where a ruler is set");
      await setTheme("light");
      await page.waitForTimeout(400);
      await untilStill(page).catch(() => undefined);
      await t.shot("both-light");
      await setTheme("dark");

      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(docks.ref)}`);
      await eventually(() => heading("The Docks").count(), { timeoutMs: 30_000, label: "the Docks' entry" });
      await eventually(async () => /Ruled by\s*The Salt Crown[\s\S]*Ruler named on\s*Vessen/.test((await entry.innerText().catch(() => "")) ?? ""), { label: "the Docks say who rules them, and through which place" });
      await setTheme("light");
      await page.waitForTimeout(400);
      await untilStill(page).catch(() => undefined);
      await t.shot("part-light");
    } finally {
      await api.delete(`${base}/api/workshops/${id}`);
    }
  },
};

export default scenario;

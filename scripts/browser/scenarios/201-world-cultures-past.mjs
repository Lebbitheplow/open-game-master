// Factions step 5 in the browser, on desktop and phone: the link editor on
// a Cast member's entry. A second culture asks which comes first; a
// homeland says whose subject it makes them, and the entry then says so; a
// tie that has ended is kept with "formerly" before its words, its years
// and a note, and the entry's link shows the years. Each new part is read by
// axe by night and by day, and is finger-sized on a phone.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const scenario = {
  name: "world-cultures-past",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [1, 2].map((version) => ({ id: "workshop-world", version, how: "ended" })) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `From ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${id}`;
    const read = async (url) => (await api.get(url)).json();
    const part = (testid) => page.locator(`${root}[data-testid="${testid}"]`).locator("visible=true").last();
    const entry = page.locator(`${root}[data-tour="world-entry"]`);
    const option = (name) => page.getByRole("option", { name, exact: true }).or(page.getByRole("menuitemradio", { name, exact: true })).or(page.getByRole("menuitem", { name, exact: true })).locator("visible=true").first();
    const clean = async (locator, name) => {
      await locator.evaluate((node, scope) => {
        node.setAttribute("data-axe-scope", scope);
        node.scrollIntoView({ block: "center" });
      }, name);
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
          document.documentElement.style.colorScheme = value;
        }, theme);
        await untilStill(page).catch(() => undefined);
        const found = await axeViolations(page, `[data-axe-scope="${name}"]`);
        check(found.length === 0, `axe on ${name} by ${theme === "dark" ? "night" : "day"}: ${found.map((fault) => `${fault.id} (${fault.impact})`).join(", ")}`);
        await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
      }
      await page.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
        document.documentElement.style.colorScheme = "dark";
      });
      if (t.viewport !== "phone") return;
      const small = await locator.evaluate((node) =>
        [...node.querySelectorAll("label, input:not([type=checkbox])")].filter((part) => ((box) => box.height > 0 && box.height < 39.5)(part.getBoundingClientRect())).map((part) => part.textContent || part.getAttribute("placeholder") || part.tagName),
      );
      check(small.length === 0, `every control of ${name} is finger-sized (${small.join(", ")})`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(over <= 1, `the page does not scroll sideways at ${name} (${over}px)`);
    };
    // A new link from the open entry to the one named, worded as asked.
    const start = async (other, words) => {
      const add = page.getByRole("button", { name: "Add a link" }).locator("visible=true").last();
      await eventually(() => add.isVisible(), { timeoutMs: 30_000, label: "the entry's Add a link" });
      await t.tap(add);
      const find = page.getByRole("textbox", { name: "Find the other end" }).locator("visible=true").last();
      await eventually(() => find.isVisible(), { label: "the other end of the link" });
      await find.fill(other);
      await t.tap(page.getByRole("option", { name: new RegExp(other) }).locator("visible=true").last());
      const box = page.getByRole("combobox", { name: "The link's words" }).or(page.getByRole("button", { name: "The link's words" })).locator("visible=true").last();
      await eventually(() => box.isVisible(), { label: "the link's words" });
      await t.tap(box);
      await t.tap(option(words));
    };
    const keep = () => t.tap(page.getByRole("button", { name: "Add link" }).locator("visible=true").last());
    const links = async () => (await read(`${shop}/world`)).doc?.links ?? [];
    try {
      const entities = `${shop}/world/entities`;
      const entity = async (typeId, name, extra = {}) => (await (await api.post(entities, { data: { typeId, name, ...extra } })).json()).entity;
      const mira = await entity("t_character", "Mira", { tagline: "A ferrywoman." });
      const folk = await entity("t_culture", "River Folk", { text: "They live by the water." });
      await entity("t_culture", "Hill Clans", { text: "They keep the high passes." });
      const orrin = await entity("t_location", "Orrin");
      const reed = await entity("t_faction", "The Reed Clan", { tagline: "They hold Orrin." });
      const crown = await entity("t_faction", "The River Crown", { tagline: "It rules the river." });
      const link = (lid, from, to, label) => ({ id: lid, from: from.ref, to: to.ref, label, veracity: "known", oneway: false, rank: "" });
      check((await api.patch(`${shop}/world`, { data: { links: [link("l_folk", mira, folk, "culture is"), link("l_rule", orrin, reed, "ruled by")] } })).ok(), "one culture, and a ruled land");

      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(mira.ref)}`);
      await eventually(() => entry.locator("h3", { hasText: "Mira" }).count(), { timeoutMs: 30_000, label: "Mira's entry" });

      // ---- a second culture: which one first ----
      await start("Hill Clans", "culture is");
      const note = part("world-link-culture-note");
      await eventually(() => note.isVisible(), { label: "what a culture link does" });
      check(/One of Mira's cultures/.test(await note.innerText()), `the note says what the link is (${await note.innerText()})`);
      const first = part("world-link-first-culture");
      await eventually(() => first.isVisible(), { label: "which culture comes first" });
      await untilStill(page).catch(() => undefined);
      await clean(first, "link-first-culture");
      await t.tap(first.getByRole("checkbox"));
      await keep();
      await eventually(async () => (await links()).some((kept) => kept.label === "culture is" && kept.first === true && kept.to !== folk.ref), { timeoutMs: 15_000, label: "the second culture kept as the first" });
      check((await links()).filter((kept) => kept.first === true).length === 1, "one culture is first");
      await eventually(() => entry.locator('[data-testid="world-link-first-mark"]').count(), { label: "the entry marks the first culture" });

      // ---- a homeland: whose subject ----
      await start("Orrin", "homeland is");
      const home = part("world-link-homeland-note");
      await eventually(() => home.isVisible(), { label: "what a homeland link does" });
      check(/Mira is a subject of whoever rules this place/.test(await home.innerText()), `the note says whose subject (${await home.innerText()})`);
      check((await page.locator('[data-testid="world-link-first-culture"]').count()) === 0, "a homeland is not asked which comes first");
      await untilStill(page).catch(() => undefined);
      await clean(home, "link-homeland");
      await keep();
      await eventually(async () => (await links()).some((kept) => kept.label === "homeland is" && kept.to === orrin.ref), { timeoutMs: 15_000, label: "the homeland kept" });
      await t.open(`/workshop/${id}?system=world`);
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(mira.ref)}`);
      await eventually(async () => /Homeland\s*Orrin[\s\S]*Subject of\s*The Reed Clan[\s\S]*As ruler of their homeland\s*Orrin/.test((await entry.innerText().catch(() => "")) ?? ""), { timeoutMs: 30_000, label: "the entry says where she is from and whose subject she is" });

      // ---- a tie that has ended ----
      await start("The River Crown", "member of");
      const past = part("world-link-past");
      await eventually(() => past.isVisible(), { label: "the box for a tie that has ended" });
      check((await page.locator('[data-testid="world-link-past-since"]').count()) === 0, "a live tie is asked no years");
      const rank = page.getByPlaceholder("Second Warden").locator("visible=true").last();
      await rank.fill("Second Oar");
      await t.tap(part("world-link-past-box"));
      check(await rank.isVisible(), "a membership that has ended still says its rank");
      await eventually(() => part("world-link-past-since").isVisible(), { label: "the years and the note" });
      check(/It reads "formerly member of"/.test(await past.innerText()), `the box says how it will read (${await past.innerText()})`);
      await part("world-link-past-since").fill("1203");
      await part("world-link-past-until").fill("1210");
      await part("world-link-past-note").fill("Left after the purge");
      await untilStill(page).catch(() => undefined);
      await clean(past, "link-past");
      await keep();
      await eventually(async () => (await links()).some((kept) => kept.to === crown.ref && kept.label === "formerly member of"), { timeoutMs: 15_000, label: "the ended tie kept" });
      const ended = (await links()).find((kept) => kept.to === crown.ref);
      check(JSON.stringify(ended.past) === JSON.stringify({ since: "1203", until: "1210", note: "Left after the purge" }), `its years and note are kept (${JSON.stringify(ended.past)})`);
      check(ended.rank === "Second Oar", `and the rank it was held at (${ended.rank})`);
      const mark = entry.locator('[data-testid="world-link-past-mark"]').first();
      await eventually(() => mark.count(), { label: "the entry's link shows the years" });
      check(/1203/.test(await mark.innerText()) && /1210/.test(await mark.innerText()), `the years on the link (${await mark.innerText()})`);
      await mark.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      // The whole entry is older than this step: pictured, and its new parts read above.
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
          document.documentElement.style.colorScheme = value;
        }, theme);
        await untilStill(page).catch(() => undefined);
        await t.shot(`entry-${theme === "dark" ? "night" : "day"}`);
      }
    } finally {
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

export default scenario;

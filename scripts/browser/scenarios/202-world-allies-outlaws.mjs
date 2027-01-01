// Factions step 3 in the browser, on desktop and phone: the link editor on
// a group's entry. "Enemy of" between two groups says what the game reads
// from it, and kept over an older alliance it ends that one as "formerly
// allied with"; as a hidden truth it says it outlaws nobody; "outlawed in"
// from a group to a place says how far it reaches. The entry then says the
// group's enemies and where it is outlawed, and the Factions shelf says how
// each group stands on its card. Each new part is read by axe by night and
// by day, and the page does not scroll sideways on a phone.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const scenario = {
  name: "world-allies-outlaws",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "factions"].flatMap((tool) => [1, 2].map((version) => ({ id: `workshop-${tool}`, version, how: "ended" }))) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Ties ${Date.now().toString(36)}`, description: "" } });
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
      const crown = await entity("t_faction", "The River Crown", { tagline: "It rules the river." });
      const guild = await entity("t_faction", "The Salt Guild", { tagline: "It sells the salt." });
      const reed = await entity("t_faction", "The Reed Clan", { tagline: "They hold the crossings." });
      const orrin = await entity("t_location", "Orrin");
      const link = (lid, from, to, label, extra = {}) => ({ id: lid, from: from.ref, to: to.ref, label, veracity: "known", oneway: false, rank: "", ...extra });
      check((await api.patch(`${shop}/world`, { data: { links: [link("l_ally", crown, guild, "allied with"), link("l_rule", orrin, crown, "ruled by")] } })).ok(), "an alliance, and a ruled land");

      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(crown.ref)}`);
      await eventually(() => entry.locator("h3", { hasText: "The River Crown" }).count(), { timeoutMs: 30_000, label: "the Crown's entry" });
      await eventually(async () => /Allies\s*The Salt Guild/.test((await entry.innerText().catch(() => "")) ?? ""), { timeoutMs: 30_000, label: "the entry names its ally" });

      // ---- a word that is no tie says nothing ----
      await start("The Salt Guild", "rival of");
      check((await page.locator('[data-testid="world-link-standing-note"]').count()) === 0, "a rival is a plain fact: no note");

      // ---- enemy of: what the game reads, and the older alliance ends ----
      const words = page.getByRole("combobox", { name: "The link's words" }).or(page.getByRole("button", { name: "The link's words" })).locator("visible=true").last();
      await t.tap(words);
      await t.tap(option("enemy of"));
      const note = part("world-link-standing-note");
      await eventually(() => note.isVisible(), { label: "what an enemy link does" });
      check(/The game reads this: The River Crown counts them an enemy/.test(await note.innerText()) && /outlawed where the ruler openly counts it an enemy/.test(await note.innerText()), `the note says what the tie does (${await note.innerText()})`);
      check(!/hidden truth/i.test(await note.innerText()), "a known tie says nothing of secrets");
      check(await note.evaluate((node) => node.closest('[aria-live="polite"]') !== null), "the note is read out as it changes");
      const oneway = page.getByRole("checkbox", { name: /^One way/ }).locator("visible=true").last();
      const tall = await oneway.evaluate((node) => node.closest("label").getBoundingClientRect().height);
      check(tall >= 40, `"One way" decides whom the tie speaks for: a finger finds it (${tall}px)`);
      await untilStill(page).catch(() => undefined);
      await clean(note, "link-enemy");
      await keep();
      await eventually(async () => (await links()).some((kept) => kept.label === "enemy of" && kept.from === crown.ref && kept.to === guild.ref), { timeoutMs: 15_000, label: "the enmity kept" });
      const older = (await links()).find((kept) => kept.id === "l_ally");
      check(older.label === "formerly allied with", `the older alliance has ended (${older.label})`);
      await t.open(`/workshop/${id}?system=world`);
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(crown.ref)}`);
      await eventually(async () => /Enemies\s*The Salt Guild/.test((await entry.innerText().catch(() => "")) ?? ""), { timeoutMs: 30_000, label: "the entry names its enemy" });
      check(!/Allies\s*The Salt Guild/.test(await entry.innerText()), "and no longer an ally");

      // ---- a hidden truth: the game goes by it, and it outlaws nobody ----
      await start("The Reed Clan", "allied with");
      await eventually(() => note.isVisible(), { label: "what an ally link does" });
      check(/counts them an ally/.test(await note.innerText()) && /besieges, takes or razes/.test(await note.innerText()), `the note says how an alliance ends (${await note.innerText()})`);
      await t.tap(page.getByRole("radiogroup", { name: "Who knows it" }).getByRole("radio", { name: "Hidden truth" }).locator("visible=true").last());
      await eventually(async () => /it outlaws nobody and players are not shown it/.test(await note.innerText()), { label: "what a hidden tie does" });
      await untilStill(page).catch(() => undefined);
      await clean(note, "link-ally-hidden");
      await keep();
      await eventually(async () => (await links()).some((kept) => kept.label === "allied with" && kept.to === reed.ref && kept.veracity === "hidden"), { timeoutMs: 15_000, label: "the alliance kept" });

      // ---- outlawed in: from a group to a place ----
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(guild.ref)}`);
      await eventually(() => entry.locator("h3", { hasText: "The Salt Guild" }).count(), { timeoutMs: 30_000, label: "the Guild's entry" });
      await eventually(async () => /Outlawed wherever these rule\s*The River Crown/.test((await entry.innerText().catch(() => "")) ?? ""), { timeoutMs: 30_000, label: "the entry says whose land outlaws it" });
      await start("Orrin", "outlawed in");
      const law = part("world-link-law-note");
      await eventually(() => law.isVisible(), { label: "what an outlawed link does" });
      check(/The Salt Guild is outlawed in this place and the places that are part of it/.test(await law.innerText()), `the note says how far it reaches (${await law.innerText()})`);
      check((await page.locator('[data-testid="world-link-standing-note"]').count()) === 0, "a law is not a tie between groups");
      await untilStill(page).catch(() => undefined);
      await clean(law, "link-outlawed");
      await keep();
      await eventually(async () => (await links()).some((kept) => kept.label === "outlawed in" && kept.from === guild.ref && kept.to === orrin.ref), { timeoutMs: 15_000, label: "the warrant kept" });
      await t.open(`/workshop/${id}?system=world`);
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(guild.ref)}`);
      await eventually(async () => /Outlawed in\s*Orrin/.test((await entry.innerText().catch(() => "")) ?? ""), { timeoutMs: 30_000, label: "the entry says where it is outlawed" });
      await untilStill(page).catch(() => undefined);
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
          document.documentElement.style.colorScheme = value;
        }, theme);
        await untilStill(page).catch(() => undefined);
        await t.shot(`entry-${theme === "dark" ? "night" : "day"}`);
      }
      await page.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
        document.documentElement.style.colorScheme = "dark";
      });

      // ---- the Factions shelf: how each group stands, on its card ----
      await t.open(`/workshop/${id}?system=factions`);
      const list = page.locator(`${root}[data-tour="factions-list"]`).locator("visible=true").last();
      const stands = () =>
        list.evaluate((node) => Object.fromEntries([...node.querySelectorAll('[data-testid="faction-row"]')].map((row) => [row.querySelector("p span")?.textContent ?? "", row.querySelector('[data-testid="faction-stands"]')?.textContent ?? ""])));
      await eventually(async () => /Enemy of The Salt Guild/.test((await stands())["The River Crown"] ?? ""), { timeoutMs: 30_000, label: "the Crown's card names its enemy" });
      const cards = await stands();
      check(/Enemy of The River Crown/.test(cards["The Salt Guild"]), `an enmity that is not one way is the other's too (${cards["The Salt Guild"]})`);
      check(/Allied with The Reed Clan/.test(cards["The River Crown"]), `and the alliance (${cards["The River Crown"]})`);
      check(!/Allied with The Salt Guild/.test(cards["The River Crown"]), "the ended alliance is not on the card");
      await untilStill(page).catch(() => undefined);
      await clean(list, "shelf-stands");
    } finally {
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

export default scenario;

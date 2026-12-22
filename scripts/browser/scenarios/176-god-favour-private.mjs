// A character's favour with their god is theirs: two players follow one god,
// and each reads their own favour, the rank they hold and the next one, never
// the other's. The other is named among the god's faithful and no more, on
// the god's card and on their sheet, and nothing the page was sent says
// otherwise. The GM, who runs the table as the lead, reads them both.
//
// The table is the seed's God Favour Table, one per viewport.
import { axeViolations, check, enterApp, eventually, newContext, pageHarness, seeAllTours, signIn, untilStill } from "../lib.mjs";

async function axeBothThemes(page, selector, label) {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await untilStill(page);
    const violations = await axeViolations(page, selector);
    check(violations.length === 0, `${label} has no axe violations by ${theme === "dark" ? "night" : "day"}: ${violations.map((entry) => `${entry.id} (${entry.nodes})`).join(", ")}`);
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
}

export default {
  name: "god-favour-private",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { base, ids, viewport, app } = t;
    const table = ids.godFavour[viewport];
    const godCard = (seat) => seat.page.locator(`${seat.root}[data-tour="factions-list"] li`, { hasText: "The Morning Lord" }).locator("visible=true").first();
    const factions = `/campaigns/${table.id}?panel=party&section=factions`;

    // The GM's own card: both, each with their favour.
    await t.open(factions);
    await eventually(() => godCard(t).count(), { timeoutMs: 45_000, label: "the god's card for the GM" });
    const forGm = (await godCard(t).textContent()) ?? "";
    check(/Wren Ashby/.test(forGm) && /Tamsin Vole/.test(forGm), "the GM reads both worshippers");
    check((await godCard(t).locator("[data-favour-private]").count()) === 0, "the GM is not told the favour is only theirs");

    // Each player's own page, signed in as them (or the app entered as them).
    const seatAs = async (username, name) => {
      const context = await newContext(t.page.context().browser(), viewport, { app });
      const page = await context.newPage();
      const seat = pageHarness({ page, base, ids: { ...ids, lead: username }, app, viewport, outDir: "", tag: name, api: context.request });
      // Everything the host sends this page about the table, to read after.
      const sent = [];
      page.on("response", async (response) => {
        if (response.url().startsWith(`${base}/api/campaigns/${table.id}`) && /json/.test(response.headers()["content-type"] ?? "")) {
          sent.push({ url: response.url().slice(base.length), text: await response.text().catch(() => "") });
        }
      });
      if (app) {
        await enterApp(page, new URL(t.page.url()).origin, base, { ...ids, lead: username }, t.touch);
      } else {
        await signIn(context, base, username, ids.password);
        await seeAllTours(context.request, base);
      }
      return { ...seat, context, sent };
    };

    for (const { username, own, other, held, next, beyond } of [
      { username: table.other, own: "Tamsin Vole", other: "Wren Ashby", held: null, next: "Devout", beyond: ["Herald of Dawn", "Chosen of Morning"] },
      { username: ids.player, own: "Wren Ashby", other: "Tamsin Vole", held: "Devout", next: "Herald of Dawn", beyond: ["Chosen of Morning"] },
    ]) {
      const seat = await seatAs(username, own);
      try {
        await seat.open(factions);
        const card = godCard(seat);
        await eventually(() => card.count(), { timeoutMs: 45_000, label: `the god's card for ${own}'s player` });
        const row = card.locator("li", { hasText: own }).first();
        await eventually(() => row.count(), { label: `${own}'s own row` });
        check(!held || new RegExp(held).test((await row.textContent()) ?? ""), `${own}'s row names the rank held`);
        check((await card.locator("li", { hasText: other }).count()) === 0, `${other} has no row of favour`);
        check(((await card.locator("[data-faithful]").first().textContent()) ?? "").includes(`Worshipped by ${other}`), `${other} is named among the faithful`);
        check(/Only you and whoever runs the story/.test((await card.locator("[data-favour-private]").first().textContent()) ?? ""), "the card says who reads this favour");
        await seat.tap(card.getByRole("button", { name: "What its ranks bring" }));
        const ladder = card.locator("[data-faction-ranks]").first();
        await eventually(() => ladder.isVisible(), { label: "the ranks" });
        const words = (await ladder.textContent()) ?? "";
        check(words.includes(next) && (!held || words.includes(held)), `the ladder shows the rank held and the next (${words.slice(0, 200)})`);
        for (const rank of beyond) check(!words.includes(rank), `the ladder stops before ${rank}`);
        // The standing in words stays inside the card, however narrow it is.
        const spill = await card.evaluate((node) => [...node.querySelectorAll("span, p")].filter((part) => part.getBoundingClientRect().right > node.getBoundingClientRect().right + 1).map((part) => part.textContent));
        check(!spill.length, `the god's card holds its own words (${spill.join(" | ")})`);
        await untilStill(seat.page);
        await seat.page.screenshot({ path: t.shotPath(`card-${own.split(" ")[0].toLowerCase()}`) });
        await axeBothThemes(seat.page, '[data-tour="factions-list"]', `the god's card for ${own}'s player`);

        // The other's sheet names their god and nothing of the favour.
        await seat.open(`/campaigns/${table.id}?panel=party`);
        const party = seat.page.locator(`${seat.root}[data-party-card="${other === "Wren Ashby" ? table.wren : table.tamsin}"]`).locator("visible=true").first();
        await eventually(() => party.count(), { timeoutMs: 30_000, label: `${other}'s party card` });
        await untilStill(seat.page);
        await seat.tap(party.getByRole("button", { name: `Options for ${other}` }));
        await seat.tap(seat.page.getByRole("menuitem", { name: "View sheet" }).locator("visible=true").first());
        const faith = seat.page.locator(`${seat.root}[data-sheet-faith]`).locator("visible=true").first();
        await eventually(async () => /The Morning Lord/.test((await faith.textContent()) ?? ""), { timeoutMs: 20_000, label: `${other}'s god on their sheet` });
        check(!/Favour [+0-9-]|Devout/.test((await faith.textContent()) ?? ""), `${other}'s sheet keeps their favour (${await faith.textContent()})`);
        await faith.scrollIntoViewIfNeeded();
        await untilStill(seat.page);
        await seat.page.screenshot({ path: t.shotPath(`sheet-of-${other.split(" ")[0].toLowerCase()}`) });

        // What the page was sent, whatever it drew.
        const otherId = other === "Wren Ashby" ? table.wren : table.tamsin;
        const answered = seat.sent.filter((entry) => entry.url.includes("/factions"));
        check(answered.length > 0, "the page asked for the factions");
        for (const { url, text } of seat.sent) {
          for (const rank of beyond) check(!text.includes(rank), `${url} tells ${own}'s player of ${rank}`);
          check(!new RegExp(`"favour":\\{[^}]*"${otherId}"`).test(text), `${url} carries ${other}'s favour`);
        }
        const god = JSON.parse(answered.at(-1).text).factions.find((entry) => entry.id === table.god);
        check(god.worshippers.every((entry) => entry.id !== otherId), `the factions answer carries no favour of ${other}`);
        check(!seat.fails.length, `behind ${own}'s page: ${seat.fails.slice(0, 5).join("; ")}`);
      } finally {
        await seat.context.close().catch(() => undefined);
      }
    }
  },
};

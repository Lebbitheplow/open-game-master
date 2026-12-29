// The Flurry of Blows card (src/lib/battlemap/hand-class.ts kiCards): one card
// aims both strikes and takes the Open Hand rider, where it used to spend the
// ki and leave the strikes to the Unarmed strike card. What only a page can
// see: the aim bar shares two strikes out in finger-sized steps, the rider is
// picked once, the sentence says both, and playing it rolls two strikes for one
// ki. Desktop and phone, night and day. The rules are held by
// scripts/test-enforce-declared-whole.mjs.
import { axeViolations, check, eventually, sleep, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true");

export default {
  name: "flurry-card",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.flurryTables[viewport];
    const [first, second] = table.goblins;
    const snapshot = () => page.evaluate(async (id) => (await fetch(`/api/campaigns/${id}`)).json(), table.id);
    await t.open(`/campaigns/${table.id}`);
    const tab = visible(page.locator(`${root}button, ${root}[role="tab"]`).filter({ hasText: /^\s*table\s*$/i }));
    if (await tab.count()) await t.tap(tab.first());

    const card = visible(page.locator(`${root}.hand-fan button.hand-card[aria-label^="Flurry of Blows,"]`));
    await eventually(() => card.count(), { timeoutMs: 30_000, label: "the Flurry of Blows card" });
    // The fight's banner fades before the shot.
    await sleep(3_500);
    await card.first().scrollIntoViewIfNeeded();
    await untilStill(page);
    const face = (await card.first().textContent()) ?? "";
    check(/2 unarmed strikes/i.test(face) && /to hit/i.test(face), `the card names its strikes and their to-hit (${face})`);
    check(!/then play/i.test(face), `the card sends nobody to another card (${face})`);
    await t.shot("card");

    if (t.touch) {
      await t.tap(card.first());
    } else {
      await card.first().focus();
      await page.keyboard.press("Enter");
    }
    const bar = visible(page.locator(`${root}.hand-aim`));
    await eventually(() => bar.count(), { label: "Flurry of Blows raised, its aim bar open" });
    const target = bar.getByRole("group", { name: "Targets" }).getByRole("button", { name: new RegExp(first.name) });
    await t.tap(target.first());
    const shares = bar.getByRole("group", { name: "Share out the strikes" });
    await eventually(() => shares.count(), { label: "the two strikes to share out" });
    const more = shares.getByRole("button", { name: new RegExp(`One more strike on ${second.name}`) });
    const box = await more.boundingBox();
    check(!t.touch || (box?.height ?? 0) >= 40, `a finger-sized step (${box?.height}px)`);
    await t.tap(more);
    await eventually(async () => /takes 1 strike\./.test((await shares.textContent()) ?? ""), { label: "one strike each" });
    const prone = bar.getByRole("button", { name: "Knock prone" });
    await eventually(() => prone.count(), { label: "the Open Hand rider on the card" });
    await t.tap(prone.first());
    await untilStill(page);
    check((await prone.first().getAttribute("aria-pressed")) === "true", "the rider is chosen");
    const said = (await bar.textContent()) ?? "";
    check(said.includes(second.name) && /Open Hand Technique/.test(said), `the line says who takes the second strike and the rider (${said.slice(0, 400)})`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the bar does not push the page sideways");
    const night = await axeViolations(page, `${root}.hand-aim`);
    check(!night.length, `axe on the bar: ${night.map((entry) => entry.id).join(", ")}`);
    await t.shot("aimed");
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await sleep(1_000);
    await untilStill(page);
    const day = await axeViolations(page, `${root}.hand-aim`);
    check(!day.length, `axe on the bar by day: ${day.map((entry) => entry.id).join(", ")}`);
    await t.shot("aimed-day");
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);

    // Played from the card: one ki, both strikes rolled, nothing left to declare.
    await t.tap(bar.getByRole("button", { name: /Flurry of Blows/ }).last());
    await eventually(async () => (await snapshot()).sheets.find((sheet) => sheet.id === table.monk)?.resources?.ki?.used === 1, { timeoutMs: 20_000, label: "one ki spent" });
    await eventually(async () => ((await snapshot()).rolls ?? []).filter((roll) => roll.kind === "attack" && roll.characterId === table.monk).length >= 2, { timeoutMs: 20_000, label: "two strikes rolled" });
    await untilStill(page);
    await t.shot("played");
  },
};

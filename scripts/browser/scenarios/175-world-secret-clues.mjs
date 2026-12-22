// A WorldForge secret and a "Something hidden" card are one idea, so a
// secret takes its clues where it is written and is listed with the board's
// hidden cards, instead of being typed a second time to give it clues.
//
// In a workshop's WorldForge a clue is added under a secret, and the count
// beside "Clues" moves. The Storyboard's Secrets and clues then lists that
// secret, marked as a WorldForge secret, with the same clue under it, and no
// warning calls the clue an orphan.
import { axeViolations, check, eventually, laidOutBox, settle, untilStill } from "../lib.mjs";

async function axeBothThemes(t, selector, label) {
  const { page } = t;
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await untilStill(page);
    const violations = await axeViolations(page, selector);
    check(violations.length === 0, `${label} passes axe in the ${theme} theme: ${JSON.stringify(violations).slice(0, 400)}`);
    if (theme === "light") await t.shot(`${label.replace(/[^a-z]+/gi, "-").toLowerCase()}-day`);
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
}

export default {
  name: "world-secret-clues",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const stamp = Date.now().toString(36);
    const title = `The warden sold the codes ${stamp}`;
    const clue = `The ledger has a page torn out ${stamp}`;
    const secretId = `sec_clue_${stamp}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Harbour secrets ${stamp}`, description: "" } });
    check(made.ok(), `a workshop for the secret (${made.status()})`);
    const shopId = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${shopId}`;
    const clues = async () => (await (await api.get(`${shop}/dm/clues`)).json());
    try {
      const seeded = await api.patch(`${shop}/world`, { data: { secrets: [{ id: secretId, title, subject: "", notes: "Comes out in the tower.", knownBy: [], partyKnows: false }] } });
      check(seeded.ok(), `a secret in the workshop's world (${seeded.status()})`);

      await t.open(`/workshop/${shopId}?system=world&view=secrets`);
      const card = page.locator(`${root}li`, { hasText: title }).locator("visible=true").first();
      await eventually(() => card.count(), { timeoutMs: 30_000, label: "the secret's card" });
      const under = card.locator(`[data-secret-clues="${secretId}"]`);
      await eventually(() => under.count(), { label: "the secret's clues, under it" });
      check((await under.locator("[data-secret-clue-count]").getAttribute("data-secret-clue-count")) === "0", "no clue leads here yet");
      const add = under.getByRole("button", { name: "Add a clue" });
      const box = await laidOutBox(add);
      check(box && box.height >= 40, `Add a clue is a finger-sized target (${box?.height})`);
      await t.tap(add);
      const words = under.getByPlaceholder("The ferryman's ledger has a page torn out").first();
      await eventually(() => words.count(), { label: "the clue's form" });
      await words.fill(clue);
      await t.tap(under.getByRole("button", { name: "Add the clue" }).first());
      await eventually(async () => (await clues()).clues.some((entry) => entry.text === clue && entry.revelationId === secretId), { label: "the clue saved on the secret" });
      await eventually(async () => (await under.locator("[data-secret-clue-count]").getAttribute("data-secret-clue-count")) === "1", { label: "the count moved" });
      await eventually(() => under.locator("[data-clue-row]").filter({ hasText: clue }).count(), { label: "the clue under its secret" });
      await t.shot("secret-with-clue");
      await axeBothThemes(t, `[data-secret-clues="${secretId}"]`, "a secret's clues in WorldForge");

      // The Storyboard lists the same secret and the same clue.
      const payload = await clues();
      const listed = payload.revelations.find((entry) => entry.id === secretId);
      check(listed?.source === "world" && listed.clues === 1, `the secret is a revelation with its clue (${JSON.stringify(listed)})`);
      check(!payload.warnings.some((warning) => warning.kind === "orphan"), "the clue is no orphan");
      await t.open(`/workshop/${shopId}`);
      const storyboardCard = page.locator(`${root}[data-tour="hub-systems"] button`, { hasText: /Storyboard/ }).locator("visible=true").first();
      await eventually(() => storyboardCard.count(), { timeoutMs: 30_000, label: "the hub's Storyboard card" });
      await t.tap(storyboardCard);
      await settle(page);
      const panel = page.locator(`${root}[data-story-clues]`).locator("visible=true").first();
      await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the Storyboard's secrets and clues" });
      await panel.scrollIntoViewIfNeeded();
      const row = panel.locator(`[data-revelation="${secretId}"]`);
      await eventually(() => row.count(), { label: "the WorldForge secret among the board's secrets" });
      check((await row.locator('[data-revelation-source="world"]').count()) === 1, "it says where its words live");
      check((await row.locator("[data-clue-row]").filter({ hasText: clue }).count()) === 1, "with the clue written in WorldForge");
      await t.shot("board-lists-world-secret");
    } finally {
      await api.delete(`${base}/api/workshops/${shopId}`).catch(() => {});
    }
  },
};

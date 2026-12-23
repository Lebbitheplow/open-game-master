// A "Something hidden" Storyboard card uses a secret already written in
// WorldForge, picked rather than typed a second time (gaps wave G5).
//
// In a workshop with no secrets the card shows no pick at all. With some, the
// pick fills the card with the secret's words, clearing it before a save puts
// the typed words back, and a save makes the two one: Secrets and clues lists
// it once, an edit on the card reads in WorldForge, and unlinking leaves the
// card its words. Driven by finger on a phone and by keyboard on a desk.
import { axeViolations, check, eventually, laidOutBox, settle, untilStill } from "../lib.mjs";

export default {
  name: "card-world-secret",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const stamp = Date.now().toString(36);
    const secret = { id: `sec_reeve_${stamp}`, title: `The reeve sold her ${stamp}`, subject: "", notes: "To the river cult, for salt.", knownBy: [], partyKnows: false };
    const other = { ...secret, id: `sec_barrow_${stamp}`, title: `The mill stands on a barrow ${stamp}`, notes: "" };
    const typed = `Who took the miller's daughter ${stamp}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-storyboard", version: 1, how: "ended" }] } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `The mill ${stamp}`, description: "" } });
    check(made.ok(), `a workshop (${made.status()})`);
    const shopId = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${shopId}`;
    const board = async () => await (await api.get(`${shop}/dm/storyboard`)).json();
    const stored = async () => (await board()).board.nodes.find((node) => node.id === cardId);
    let cardId = "";
    // Read again each time: the app stays on a screen it is already on.
    const freshBoard = async () => {
      await t.open(`/workshop/${shopId}?system=storyboard`);
      await t.reload();
    };
    const openCard = async (title) => {
      await freshBoard();
      const card = page.locator(`${root}button[aria-label="Open ${title}"]`).locator("visible=true").first();
      await eventually(() => card.count(), { timeoutMs: 30_000, label: `the card "${title}"` });
      // Before the tap: settle closes whatever dialog is open, the card's too.
      await settle(page);
      await t.tap(card);
      const body = page.getByRole("textbox", { name: "What happens" }).locator("visible=true").first();
      await eventually(() => body.count(), { label: "the card's editor" });
      await untilStill(page);
      return body;
    };
    const pick = () => page.locator('[data-testid="secret-pick"]').locator("visible=true").first();
    const trigger = () => pick().getByRole("button", { name: "Use a secret from your world" });
    const choose = async (name) => {
      await t.tap(trigger());
      const option = page.getByRole("menuitemradio", { name }).locator("visible=true").first();
      await eventually(() => option.count(), { label: `the option ${name}` });
      await t.tap(option);
      await untilStill(page);
    };
    try {
      const card = await api.post(`${shop}/dm/storyboard`, { data: { kind: "secret", title: typed, body: "Decide later." } });
      check(card.ok(), `a hidden card (${card.status()})`);
      cardId = (await card.json()).beat.id;
      await api.post(`${shop}/dm/clues`, { data: { revelationId: cardId, text: `A torn ledger page ${stamp}` } });

      const plain = await openCard(typed);
      check((await plain.count()) === 1 && (await page.locator('[data-testid="secret-pick"]').count()) === 0, "a world with no secrets offers no pick");

      const seeded = await api.patch(`${shop}/world`, { data: { secrets: [secret, other] } });
      check(seeded.ok(), `two secrets in the world (${seeded.status()})`);
      await api.post(`${shop}/dm/clues`, { data: { revelationId: secret.id, text: `River mud on his boots ${stamp}` } });

      const body = await openCard(typed);
      const title = page.getByRole("textbox", { name: "The entry" }).locator("visible=true").first();
      await eventually(() => pick().count(), { label: "Use a secret from your world" });
      const box = await laidOutBox(trigger());
      check(box && box.height >= 40, `the pick is a finger-sized target (${box?.height})`);
      await trigger().scrollIntoViewIfNeeded();
      await t.shot("offered");

      // Every animation that starts on the pick from here on.
      await pick().evaluate((node) => {
        window.__pickMoves = [];
        node.addEventListener("animationstart", (event) => window.__pickMoves.push(event.animationName), true);
      });
      await choose(new RegExp(secret.title));
      check((await title.inputValue()) === secret.title, "the card says what the secret says");
      check((await body.inputValue()) === secret.notes, "with its notes");
      const hint = pick().locator("p");
      await eventually(() => hint.count(), { label: "what the pick does, in words" });
      check((await page.evaluate(() => window.__pickMoves.length)) > 0, "and they arrive with the kit's own motion");
      await choose(/None: this card has its own words/);
      check((await title.inputValue()) === typed, "clearing an unsaved pick puts the typed title back");
      check((await body.inputValue()) === "Decide later.", "and the typed words");

      if (t.viewport === "desktop") {
        // By keyboard: open, type to the option, take it.
        await trigger().focus();
        await page.keyboard.press("Enter");
        const option = page.getByRole("menuitemradio", { name: new RegExp(secret.title) }).locator("visible=true").first();
        await eventually(() => option.count(), { label: "the options, opened by keyboard" });
        // The rows spring in one after another, and a key before them lands on
        // nothing (scenario 128): an arrow, a look, until the row is lit.
        const lit = page.locator('[role="menuitemradio"][data-highlighted]').filter({ hasText: secret.title });
        await eventually(async () => {
          if (await lit.count()) return true;
          await page.keyboard.press("ArrowDown");
          await page.waitForTimeout(150);
          return (await lit.count()) > 0;
        }, { label: "the secret's row, lit by the arrows" });
        await page.keyboard.press("Enter");
        await untilStill(page);
        check((await title.inputValue()) === secret.title, "the pick works from the keyboard");
        await eventually(() => trigger().evaluate((node) => node === document.activeElement), { timeoutMs: 3_000, label: "the focus back on the pick, not on the dialog" });
      } else {
        await choose(new RegExp(secret.title));
      }
      await untilStill(page);
      await t.shot("picked");
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, theme);
        await untilStill(page);
        const violations = await axeViolations(page, '[data-testid="secret-pick"]');
        check(violations.length === 0, `the pick passes axe in the ${theme} theme: ${JSON.stringify(violations).slice(0, 400)}`);
        if (theme === "light") await t.shot("picked-day");
      }
      await page.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
      });

      const save = page.getByRole("button", { name: "Save the card" }).locator("visible=true").first();
      await t.tap(save);
      await eventually(async () => (await stored()).links.secretId === secret.id, { label: "the link saved" });
      const clues = await (await api.get(`${shop}/dm/clues`)).json();
      const listed = clues.revelations.filter((entry) => entry.title === secret.title);
      check(listed.length === 1 && listed[0].id === secret.id && listed[0].clues === 2, `one secret with both clues (${JSON.stringify(listed)})`);

      // An edit on the card is an edit of the secret.
      const reworded = `${secret.title}, for salt`;
      await title.fill(reworded);
      await t.tap(save);
      const inWorld = async () => (await (await api.get(`${shop}/world`)).json()).doc.secrets.find((entry) => entry.id === secret.id);
      await eventually(async () => (await inWorld()).title === reworded, { label: "WorldForge says the same" });

      // On the board it says where its words live, and Secrets and clues has
      // it once.
      await freshBoard();
      const chip = page.locator(`${root}button[aria-label="Open ${reworded}"]`).locator("visible=true").first();
      await eventually(() => chip.count(), { timeoutMs: 30_000, label: "the renamed card" });
      check(/WorldForge secret/.test(await chip.innerText()), "the board marks the card as a WorldForge secret");
      const panel = page.locator(`${root}[data-story-clues]`).locator("visible=true").first();
      await eventually(() => panel.count(), { label: "Secrets and clues" });
      await eventually(() => panel.locator(`[data-revelation="${secret.id}"]`).count(), { label: "the secret in the list" });
      check((await panel.locator(`[data-revelation="${secret.id}"]`).count()) === 1 && (await panel.locator(`[data-revelation="${cardId}"]`).count()) === 0, "listed once");
      await t.shot("board");

      // Unlinked, the card keeps the words and the secret is offered again.
      await openCard(reworded);
      await choose(/None: this card has its own words/);
      check((await title.inputValue()) === reworded, "a saved link lets go and leaves the words");
      await t.tap(page.getByRole("button", { name: "Save the card" }).locator("visible=true").first());
      await eventually(async () => !(await stored()).links.secretId, { label: "unlinked" });
      check((await stored()).title === reworded, "the card is whole");
      check((await inWorld()).title === reworded, "and so is the secret");
    } finally {
      await api.delete(`${base}/api/workshops/${shopId}`).catch(() => {});
    }
  },
};

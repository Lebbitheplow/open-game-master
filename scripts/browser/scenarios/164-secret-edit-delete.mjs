// Issue 1365: a workshop secret can be changed and deleted. Its pencil and
// bin are icon actions (.reveal-on-hover), which fade in when their card, a
// .group, is hovered; the secret's card is no .group, so under a mouse both
// stayed at opacity 0 and the author found no way to edit or delete one.
// An icon action with no .group round it is now always on show, and the
// secret's two are kept on show besides, as the only doors to the change.
//
// With the pointer away from the card, the pencil and the bin are seen, and
// so is every other icon action on the page outside a .group (the workshop
// header's among them). The pencil opens the secret's form, named as an
// edit, and a new title saved keeps the secret's id; the bin takes it off
// the page and out of the world.
import { check, eventually } from "../lib.mjs";

const opacity = (locator) => locator.evaluate((element) => getComputedStyle(element).opacity);

export default {
  name: "secret-edit-delete",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const stamp = Date.now().toString(36);
    const title = `The miller hides the grain ${stamp}`;
    const renamed = `The miller sold the grain ${stamp}`;
    const secretId = `sec_edit_${stamp}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Mill secrets ${stamp}`, description: "" } });
    check(made.ok(), `a workshop for the secret (${made.status()})`);
    const shopId = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${shopId}`;
    const secrets = async () => (await (await api.get(`${shop}/world`)).json()).doc.secrets;
    try {
      const seeded = await api.patch(`${shop}/world`, { data: { secrets: [{ id: secretId, title, subject: "", notes: "Under the floor of the mill.", knownBy: [], partyKnows: false }] } });
      check(seeded.ok(), `a secret in the workshop's world (${seeded.status()})`);

      await t.open(`/workshop/${shopId}?system=world&view=secrets`);
      const card = page.locator(`${root}li`, { hasText: title }).locator("visible=true").first();
      await eventually(() => card.count(), { timeoutMs: 30_000, label: "the secret's card" });
      const edit = card.locator('[data-testid="secret-edit"]');
      const remove = card.locator('[data-testid="secret-delete"]');

      // Seen without a hover: the pointer is parked away from the card.
      if (!t.touch) {
        check(await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches), "the desktop is a mouse, where icon actions fade");
        await page.mouse.move(1, 1);
      }
      await eventually(async () => (await opacity(edit)) === "1" && (await opacity(remove)) === "1", { label: "the secret's pencil and bin on show without a hover" });
      check((await edit.getAttribute("aria-label")) === `Edit ${title}`, `the pencil is named as an edit (${await edit.getAttribute("aria-label")})`);
      const hidden = await page.evaluate(() =>
        [...document.querySelectorAll(".reveal-on-hover")]
          .filter((element) => !element.closest(".group") && element.getClientRects().length && getComputedStyle(element).opacity !== "1")
          .map((element) => element.getAttribute("aria-label") || element.getAttribute("title") || element.outerHTML.slice(0, 80)),
      );
      check(hidden.length === 0, `no icon action outside a card is hidden: ${JSON.stringify(hidden)}`);
      await t.shot("secret-actions");

      // The pencil edits the secret in place.
      await t.tap(edit);
      const box = page.getByRole("textbox", { name: "The secret" }).locator("visible=true").first();
      await eventually(() => box.count(), { label: "the secret's form" });
      check((await box.inputValue()) === title, "the form opens on the secret's own title");
      await box.fill(renamed);
      await t.tap(page.locator("form").filter({ has: box }).getByRole("button", { name: "Save secret" }));
      await eventually(async () => (await secrets()).some((secret) => secret.id === secretId && secret.title === renamed), { label: "the new title saved on the same secret" });
      check((await secrets()).length === 1, "an edit, not a copy");
      const after = page.locator(`${root}li`, { hasText: renamed }).locator("visible=true").first();
      await eventually(() => after.count(), { label: "the card under its new title" });

      // The bin deletes it.
      await t.tap(after.locator('[data-testid="secret-delete"]'));
      await eventually(async () => (await secrets()).length === 0, { label: "the secret gone from the world" });
      await eventually(async () => (await page.locator(`${root}li`, { hasText: renamed }).locator("visible=true").count()) === 0, { label: "and from the page" });
    } finally {
      await api.delete(`${base}/api/workshops/${shopId}`).catch(() => {});
    }
  },
};

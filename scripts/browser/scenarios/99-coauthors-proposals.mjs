// Workshop co-authors and From play (the workshop build-out of 2026-12).
//
// Co-authors: the owner invites another account from the workshop's
// Co-authors dialog; the invite waits on that person's answer, who then
// finds the workshop shared with them. With the co-author holding a World
// entry open, the owner's editor says who has it and offers to read it or
// take it over, and taking it over hands the form back. A Homebrew save
// made over the co-author's newer save is refused and laid side by side,
// and Keep mine saves it knowingly.
//
// From play: a table whose session ended lists, in the World tab, what the
// session proposes for the world. The seeded server has no text model, so
// the list is the names the session said that the world lacks, each with
// its line; the GM ticks, renames and applies, and the entry is made.
import { request } from "playwright-core";
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "coauthors-proposals",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const coauthor = await request.newContext();
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        window.localStorage.setItem("odm.theme", choice);
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    try {
      const signed = await coauthor.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the co-author's sign-in answered ${signed.status()}`);
      await api.post(`${base}/api/profile/tours`, {
        data: { finished: ["workshop-hub", "workshop-world", "workshop-homebrew", "workshop-shelf"].map((id) => ({ id, version: 1, how: "ended" })) },
      });
      const made = await api.post(`${base}/api/workshops`, { data: { title: `The Shared Abbey (${viewport})`, description: "" } });
      check(made.ok(), "a workshop to share");
      const workshopId = (await made.json()).workshop.id;

      // The owner invites from the Co-authors dialog.
      await t.open(`/workshop/${workshopId}`);
      const opener = page.locator(`${root}[data-testid="open-coauthors"]`).locator("visible=true").first();
      await eventually(() => opener.count(), { timeoutMs: 30_000, label: "the Co-authors button" });
      await t.tap(opener);
      const dialog = page.locator('[data-testid="coauthors-dialog"]').locator("visible=true").first();
      await eventually(() => dialog.count(), { label: "the Co-authors dialog" });
      await dialog.locator('[data-testid="invite-name"]').fill(ids.player);
      await t.tap(dialog.locator('[data-testid="invite-send"]'));
      await eventually(async () => /Invited, waiting/.test(await dialog.textContent()), { label: "the invite listed as waiting" });
      const appeared = await dialog.locator('[data-testid="coauthor-row"]').first().evaluate((row) => row.getAnimations().length);
      check(appeared > 0, "the new row animates in");
      await untilStill(page);
      await t.shot("coauthors-dialog");
      const dialogAxe = await axeViolations(page, '[data-testid="coauthors-dialog"]');
      check(!dialogAxe.length, `the dialog passes axe (${dialogAxe.map((violation) => violation.id).join(", ")})`);
      await page.keyboard.press("Escape");

      // The invited person answers, and finds it shared with them.
      const waiting = await (await coauthor.get(`${base}/api/workshops`)).json();
      check(waiting.invites.some((invite) => invite.workshopId === workshopId), "the invite waits in their list");
      const accepted = await coauthor.post(`${base}/api/workshops/invites/${workshopId}`, { data: { accept: true } });
      check(accepted.ok(), `accepting answered ${accepted.status()}`);
      const shared = await (await coauthor.get(`${base}/api/workshops`)).json();
      check(shared.shared.some((row) => row.id === workshopId && row.ownerName === ids.lead), "the workshop is listed as shared, with whose it is");
      check((await coauthor.delete(`${base}/api/workshops/${workshopId}`)).status() === 403, "a co-author cannot delete it");

      // Turns: the co-author has an entry open; the owner is told and takes over.
      const entity = await (await api.post(`${base}/api/campaigns/${workshopId}/world/entities`, { data: { typeId: "t_character", name: "Sister Veil" } })).json();
      const ref = entity.entity.ref;
      const held = await (await coauthor.post(`${base}/api/workshops/${workshopId}/editing`, { data: { kind: "world", recordId: ref, action: "open" } })).json();
      check(held.mine === true, "the co-author holds the entry");
      await t.open(`/workshop/${workshopId}?system=world&view=wiki&entry=${encodeURIComponent(ref)}`);
      const edit = page.locator(`${root}[data-tour="world-edit"]`).locator("visible=true").first();
      await eventually(() => edit.count(), { timeoutMs: 30_000, label: "Edit on Sister Veil" });
      await t.tap(edit);
      const notice = page.locator(`${root}[data-testid="editing-notice"]`).locator("visible=true").first();
      await eventually(() => notice.count(), { timeoutMs: 20_000, label: "the notice that someone else is editing" });
      check(new RegExp(ids.player).test(await notice.textContent()), "the notice names the co-author");
      check((await notice.evaluate((node) => node.getAnimations().length)) > 0, "the notice animates in");
      check((await page.locator(`${root}fieldset:disabled`).count()) > 0, "the form is read-only until the owner chooses");
      await untilStill(page);
      await t.shot("someone-editing");
      for (const mode of ["light", "dark"]) {
        await setTheme(mode);
        const found = await axeViolations(page, `${root}[data-testid="editing-notice"]`);
        check(!found.length, `the notice passes axe (${mode}): ${found.map((violation) => violation.id).join(", ")}`);
      }
      await t.tap(notice.locator('[data-testid="editing-take"]'));
      await eventually(async () => (await page.locator(`${root}[data-testid="editing-notice"]`).locator("visible=true").count()) === 0, { label: "the notice gone after taking over" });
      check((await page.locator(`${root}fieldset:disabled`).count()) === 0, "the form is the owner's to edit");
      const beat = await (await coauthor.post(`${base}/api/workshops/${workshopId}/editing`, { data: { kind: "world", recordId: ref, action: "beat" } })).json();
      check(beat.mine === false && beat.holder?.name === ids.lead, "the co-author's editor is told the owner took it");

      // A clashing Homebrew save: compare, then keep mine.
      const brewed = await (await api.post(`${base}/api/homebrew?workshop=${workshopId}`, { data: { kind: "feat", name: `Tidewise (${viewport})`, data: { desc: "You read the sea." } } })).json();
      const entry = brewed.entry;
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const feats = page.locator(`${root}[data-tour="homebrew-kinds"]`).getByText(/^Feats/).locator("visible=true").first();
      await eventually(() => feats.count(), { timeoutMs: 30_000, label: "the Feats shelf" });
      await t.tap(feats);
      const tile = page.getByText(`Tidewise (${viewport})`, { exact: true }).locator("visible=true").first();
      await eventually(() => tile.count(), { timeoutMs: 30_000, label: "the feat on the owner's shelf" });
      await t.tap(tile);
      const save = page.getByRole("button", { name: /^Save$/ }).locator("visible=true").first();
      await eventually(() => save.count(), { timeoutMs: 30_000, label: "the entry's Save" });
      const theirs = await coauthor.patch(`${base}/api/homebrew/${entry.id}?workshop=${workshopId}`, { data: { data: { desc: "The co-author's words." }, base: entry.updatedAt } });
      check(theirs.ok(), `the co-author's save answered ${theirs.status()}`);
      await t.tap(save);
      const clash = page.locator('[data-testid="save-conflict"]').locator("visible=true").first();
      await eventually(() => clash.count(), { timeoutMs: 20_000, label: "the compare after a clashing save" });
      check(/co-author's words/.test(await clash.textContent()), "their version is shown beside mine");
      await untilStill(page);
      await t.shot("save-conflict");
      const clashAxe = await axeViolations(page, '[data-testid="save-conflict"]');
      check(!clashAxe.length, `the compare passes axe (${clashAxe.map((violation) => violation.id).join(", ")})`);
      await t.tap(clash.locator('[data-testid="keep-mine"]'));
      await eventually(async () => (await page.locator('[data-testid="save-conflict"]').locator("visible=true").count()) === 0, { label: "the compare gone once kept" });
      const stored = await (await api.get(`${base}/api/homebrew/${entry.id}?workshop=${workshopId}`)).json();
      check(stored.entry.data.desc === "You read the sea.", `mine was kept: ${stored.entry.data.desc}`);

      // From play: the ended session's names, applied.
      const table = ids.fromPlay[viewport];
      await t.open(`/campaigns/${table.id}`);
      await openPanelTab(t, "world");
      const fromPlay = page.locator(`${root}[data-tour="world-view-play"]`).locator("visible=true").first();
      await eventually(() => fromPlay.count(), { timeoutMs: 30_000, label: "From play in the World tab" });
      await t.tap(fromPlay);
      const view = page.locator(`${root}[data-testid="session-proposals"]`).locator("visible=true").first();
      await eventually(() => view.count(), { timeoutMs: 20_000, label: "the From play view" });
      const read = view.locator('[data-testid="proposals-read"]');
      await eventually(() => read.count(), { label: "Read this session" });
      await t.tap(read);
      const rows = view.locator('[data-testid="proposal-row"]');
      await eventually(async () => (await rows.count()) > 0, { timeoutMs: 60_000, label: "the session's proposals" });
      check((await view.locator('[data-testid="proposals-names"]').count()) === 1, "with no model the list says it is the names the session said");
      const sela = rows.filter({ has: page.locator('input[value="Sela Marrow"]') }).first();
      check((await sela.count()) === 1, "Sela Marrow is proposed");
      check(/hooded woman named Sela Marrow/.test(await sela.locator('[data-testid="proposal-quote"]').textContent()), "it quotes the line it came from");
      await untilStill(page);
      await t.shot("from-play");
      const playAxe = await axeViolations(page, `${root}[data-testid="session-proposals"]`);
      check(!playAxe.length, `From play passes axe (${playAxe.map((violation) => violation.id).join(", ")})`);
      // Untick all but Sela, rename her, apply.
      const boxes = rows.locator('input[type="checkbox"]');
      for (let index = 0; index < (await boxes.count()); index += 1) {
        const row = rows.nth(index);
        if ((await row.locator('input[value="Sela Marrow"]').count()) === 0) await boxes.nth(index).uncheck();
      }
      await sela.locator('input[value="Sela Marrow"]').fill("Sela Marrow of the Gate");
      await t.tap(view.locator('[data-testid="proposals-apply"]'));
      await eventually(async () => /Applied 1/.test((await view.locator('[data-testid="proposals-report"]').textContent().catch(() => "")) ?? ""), { timeoutMs: 20_000, label: "the apply report" });
      const world = await (await api.get(`${base}/api/campaigns/${table.id}/world`)).json();
      check(world.entities.some((row) => row.name === "Sela Marrow of the Gate"), "the renamed entry is in the world");
      await setTheme("light");
      await untilStill(page);
      await t.shot("from-play-applied-day");
      await setTheme("dark");
    } finally {
      await coauthor.dispose();
    }
  },
};

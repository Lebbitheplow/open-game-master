// A secret told to one character and then to the rest. The lead of the AI
// campaign opens the World tab's Secrets, presses Reveal to the party, picks
// the player's hero instead of the whole party and confirms: the card says
// who was told and offers the rest, and the player (who plays that hero)
// finds the entry in their lore without a reload. "Tell the rest of the
// party" then moves the secret to the learned list, in the same lore entry.
// The quiet table's secrets and lore are put back as they were, since every
// viewport and later scenario shares them.
import { check, eventually, newContext, openPanelTab, settle, signIn, hydrated, untilStill } from "../lib.mjs";

const HERO = "Corin Vale";

export default {
  name: "world-secret-told",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const stamp = Date.now().toString(36);
    const secretTitle = `The bridge rope was cut ${stamp}`;
    const toldTitle = `A cut rope ${stamp}`;
    const toldBody = "The frayed end is too clean: somebody cut the bridge rope from the far bank.";
    const campaign = `${base}/api/campaigns/${ids.quietId}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    const before = (await (await api.get(`${campaign}/world`)).json()).doc.secrets;
    const secretId = `sec_${stamp}`;
    const seeded = await api.patch(`${campaign}/world`, {
      data: { secrets: [...before, { id: secretId, title: secretTitle, subject: "", notes: "Only a close look shows it.", knownBy: [], partyKnows: false }] },
    });
    check(seeded.ok(), `a secret in the quiet table's world (${seeded.status()})`);
    const browser = page.context().browser();
    const playerContext = await newContext(browser, viewport, { app: false });
    let entryId = "";
    try {
      // The player of the hero, reading the table's lore.
      await signIn(playerContext, base, ids.player, ids.password);
      const playerPage = await playerContext.newPage();
      await playerPage.goto(`${base}/campaigns/${ids.quietId}`, { waitUntil: "networkidle", timeout: 120_000 });
      await hydrated(playerPage);
      await settle(playerPage);
      const storyTab = playerPage.locator('[data-tour="tab-story"]').locator("visible=true").first();
      await eventually(() => storyTab.count(), { timeoutMs: 30_000, label: "the player's Story tab" });
      await (t.touch ? storyTab.tap() : storyTab.click());
      const facts = playerPage.locator("[data-pill-group] button", { hasText: /^\s*Facts\s*$/ }).locator("visible=true").first();
      await eventually(() => facts.count(), { label: "the Facts section" });
      await (t.touch ? facts.tap() : facts.click());
      await eventually(() => playerPage.getByText("World lore").locator("visible=true").count(), { timeoutMs: 20_000, label: "the player's lore list" });

      // The lead tells the player's hero alone.
      await t.open(`/campaigns/${ids.quietId}`);
      await openPanelTab(t, "world");
      const panel = page.locator(`${root}[data-world-at="table"]`).locator("visible=true").first();
      await eventually(() => panel.count(), { timeoutMs: 30_000, label: "the World tab" });
      await t.tap(panel.locator('[data-tour="world-view-secrets"]').first());
      const card = panel.locator("li", { hasText: secretTitle }).first();
      await eventually(() => card.isVisible().catch(() => false), { timeoutMs: 20_000, label: "the secret's card" });
      await card.scrollIntoViewIfNeeded();
      await t.tap(card.locator('[data-testid="secret-reveal"]'));
      const form = card.locator('[data-testid="secret-reveal-form"]');
      await eventually(() => form.isVisible(), { label: "the reveal form" });
      const who = form.locator('[data-testid="secret-reveal-who"]');
      check((await who.getByRole("button", { name: "The whole party" }).getAttribute("aria-pressed")) === "true", "the whole party is told unless a character is picked");
      // Measured once the form has finished opening: it grows from 0.6.
      await untilStill(page);
      for (const chip of await who.getByRole("button").all()) {
        const size = await chip.boundingBox();
        check(size && size.height >= 40, `a "Who learns it" chip is ${size?.height}px tall`);
      }
      await t.tap(who.getByRole("button", { name: HERO }));
      check(/Only whoever plays Corin Vale/.test(await form.innerText()), "the form says who will read it");
      await form.getByLabel("What the party learns, as a title").fill(toldTitle);
      await form.getByLabel("What the party reads").fill(toldBody);
      await t.shot("tell-one-form");
      const confirm = form.locator('[data-testid="secret-reveal-confirm"]');
      check((await confirm.textContent()).includes(`Tell ${HERO}`), "the button names the character");
      await t.tap(confirm);
      await eventually(async () => new RegExp(`Only ${HERO} can read`).test(await panel.locator('[data-testid="secret-told"]').innerText().catch(() => "")), { label: "the panel saying only that character reads it" });
      const record = panel.locator("li", { hasText: secretTitle }).locator('[data-testid="secret-revealed"]');
      await eventually(() => record.isVisible().catch(() => false), { label: "the record of the telling" });
      check(new RegExp(`Told to ${HERO} only`).test(await record.innerText()), "the record names the character");
      const more = panel.locator("li", { hasText: secretTitle }).locator('[data-testid="secret-tell-more"]');
      check(await more.locator('[data-testid="secret-tell-rest"]').isVisible(), "the rest of the party can be told");
      check((await more.locator('[data-testid="secret-tell-one"]').count()) >= 1, "or one more character");
      const doc = (await (await api.get(`${campaign}/world`)).json()).doc;
      const kept = doc.secrets.find((row) => row.id === secretId);
      check(kept.partyKnows === false && kept.toldTo?.length === 1, "the party as a whole does not know yet");
      await t.shot("told-to-one");

      // The hero's player reads it, live.
      await eventually(() => playerPage.getByText(toldTitle).locator("visible=true").count(), { timeoutMs: 20_000, label: "the entry in the lore of the hero's player without a reload" });
      const lore = await (await playerContext.request.get(`${campaign}/lore`)).json();
      const entry = (lore.entries ?? []).find((row) => row.title === toldTitle);
      check(entry && entry.body === toldBody, "the player reads the words the lead wrote");
      entryId = entry?.id ?? "";

      // The rest are told: the same entry, and the secret is the party's.
      await t.tap(more.locator('[data-testid="secret-tell-rest"]'));
      await eventually(async () => /The party can read/.test(await panel.locator('[data-testid="secret-told"]').innerText().catch(() => "")), { label: "the panel saying the party can read it" });
      const learned = panel.locator("li", { hasText: secretTitle }).locator('[data-testid="secret-revealed"]');
      await eventually(async () => /Told to the party/.test(await learned.innerText().catch(() => "")), { label: "the secret told to the party" });
      const after = (await (await api.get(`${campaign}/world`)).json()).doc.secrets.find((row) => row.id === secretId);
      check(after.partyKnows === true && !after.toldTo && after.revealedAs === `lore:${entryId}`, "the same entry, now the party's");
      const all = (await (await api.get(`${campaign}/lore`)).json()).entries ?? [];
      check(all.filter((row) => row.title === toldTitle).length === 1, "and no second entry");
      await t.shot("told-to-the-rest");
    } finally {
      if (!entryId) {
        const lore = await (await api.get(`${campaign}/lore`)).json();
        entryId = (lore.entries ?? []).find((row) => row.title === toldTitle)?.id ?? "";
      }
      if (entryId) await api.delete(`${campaign}/lore/${entryId}`);
      await api.patch(`${campaign}/world`, { data: { secrets: before } });
      await playerContext.close().catch(() => {});
    }
  },
};

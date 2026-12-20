// Issue 1480: a druid built from the recommended kit with the Entertainer
// background carried a "Druidic Focus" and a "Favor of an admirer", and the
// ⓘ beside each on the sheet read "No details available. The content pack
// may not be installed, or this item was added by hand." The pack files the
// druid's focus as a sprig of mistletoe and lists no keepsakes at all. The
// card now reads the SRD's own paragraph on the druidic focus, and says the
// favor is a keepsake from the Entertainer's kit with no rules of its own
// (scripts/test-kit-gear-cards.mjs holds every kit item to a card). Pip is
// handed both for the run and has them taken back after it.
import { check, eventually, untilStill } from "../lib.mjs";

const scenario = {
  name: "kit-gear-card",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base } = t;
    const table = ids.commandTableId;
    const sheetOf = async () => {
      const body = await (await api.get(`${base}/api/campaigns/${table}`)).json();
      return (body.sheets ?? []).find((sheet) => sheet.id === ids.pip);
    };
    const before = await sheetOf();
    const kept = before.equipment;
    try {
      const given = await api.patch(`${base}/api/campaigns/${table}/sheets/${ids.pip}`, {
        data: { equipment: [...kept, { name: "Druidic Focus", qty: 1 }, { name: "Favor of an admirer", qty: 1 }], reason: "The issue's kit" },
      });
      check(given.ok(), `Pip is handed the druid's focus and the Entertainer's keepsake (${given.status()})`);

      await t.open(`/campaigns/${table}`);
      const party = page.locator(`${root}button[title="View full character sheet"]`).filter({ hasText: before.name }).locator("visible=true").first();
      for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
        if (await party.count()) break;
        const door = page.locator(selector).locator("visible=true").first();
        if (await door.count()) {
          await t.tap(door);
          await eventually(() => party.count(), { timeoutMs: 800 }).catch(() => 0);
        }
      }
      await eventually(() => party.count(), { timeoutMs: 30_000, label: "Pip's party card" });
      await t.tap(party);

      for (const [name, words, shot] of [
        ["Druidic Focus", "A druidic focus might be a sprig of mistletoe or holly", "druidic-focus"],
        ["Favor of an admirer", "A love letter, a lock of hair or a small trinket", "favor-of-an-admirer"],
      ]) {
        const chip = page.locator(`${root}[data-chip="${name}"]`).locator("visible=true").first();
        await eventually(() => chip.count(), { timeoutMs: 20_000, label: `the ${name} chip on Pip's sheet` });
        await chip.scrollIntoViewIfNeeded().catch(() => undefined);
        await t.tap(chip.getByRole("button").last());
        const card = page.locator(`${root}[role="dialog"]`).filter({ hasText: words }).last();
        await eventually(() => card.count(), { timeoutMs: 20_000, label: `the ${name} card in the book's or the kit's words` });
        check((await card.getByText("No details available").count()) === 0, `the ${name} card is no "No details available"`);
        await untilStill(page);
        await t.shot(shot);
        await page.keyboard.press("Escape");
        await eventually(async () => (await card.count()) === 0, { timeoutMs: 10_000, label: `the ${name} card closes` });
      }
    } finally {
      await api.patch(`${base}/api/campaigns/${table}/sheets/${ids.pip}`, { data: { equipment: kept, reason: "The issue's kit, taken back" } }).catch(() => undefined);
    }
  },
};

export default scenario;

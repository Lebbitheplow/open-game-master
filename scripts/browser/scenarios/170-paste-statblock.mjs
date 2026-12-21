// "Paste a stat block", where an entry came from, and notes through the
// adventure import (src/app/workshop/paste, src/app/workshop/ProvenanceLine.tsx,
// src/lib/doc-import), on desktop and phone:
//
//   - In the Bestiary, a creature's text copied out of a PDF is read beside
//     the box with no model: its name, numbers, attacks and the lines it
//     could not read, which pick out of the box to fix. "Make the draft"
//     opens it in the editor unsaved, saying it was imported from pasted
//     text with no known licence, and kept, it stays so.
//   - In Homebrew, a spell's text opens as a spell draft, and "Credit and
//     licence" takes the author's own licence, which lifts the line saying
//     it stays private.
//   - A creature pasted in Homebrew is handed to the Bestiary.
//   - A Markdown file goes through the adventure import to its review,
//     which asks whose words they are.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const CREATURE = `Hollow Scarecrow
Medium construct, chaotic evil
Armor Class 11
Hit Points 36 (8d8)
Speed 20 ft.
STR DEX CON INT WIS CHA
11 (+0) 13 (+1) 11 (+0) 10 (+0) 10 (+0) 13 (+1)
Hit Dice 8
Challenge 1 (200 XP)
Rattling Straw. The scarecrow has advantage on Stealth checks in a field.
Actions
Claw. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 6 (2d4 + 1) slashing damage.`;

const SPELL = `Ember Lance
2nd-level evocation
Casting Time: 1 action
Range: 90 feet
Components: V, S, M (a scorched iron nail)
Duration: Instantaneous
A lance of embers streaks from your hand. Make a ranged spell attack against the target. On a hit, the target takes 3d8 fire damage.`;

const NOTES = `# The Night Wheel

## Marrowford

The village of Marrowford sits where the river bends twice. Its miller vanished in the spring, and since then the wheel turns at night.

## River finds

| d4 | Find |
| --- | --- |
| 1 | A boot |
| 2 | A brass key |
| 3 | A dead fish |
| 4 | Nothing |
`;

export default {
  name: "paste-statblock",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Paste ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const dialog = () => page.locator('[data-testid="paste-statblock"]').locator("visible=true").first();

    // ---- the Bestiary: a creature read beside the box ----
    await t.open(`/workshop/${workshopId}?system=bestiary`);
    const pasteButton = page.locator(`${root}[data-testid="bestiary-paste"]`).locator("visible=true").first();
    await eventually(() => pasteButton.isVisible(), { timeoutMs: 30_000, label: "the Bestiary's Paste a stat block" });
    await t.tap(pasteButton);
    await eventually(() => dialog().isVisible(), { timeoutMs: 10_000, label: "the paste dialog" });
    await eventually(() => page.locator('[data-testid="paste-empty"]').isVisible(), { label: "the empty side says what to do" });
    await dialog().locator('[data-testid="paste-text"]').fill(CREATURE);
    const preview = dialog().locator('[data-testid="paste-preview"]');
    await eventually(async () => (await preview.locator('[data-testid="paste-name"]').textContent())?.includes("Hollow Scarecrow"), { timeoutMs: 15_000, label: "the creature read" });
    // What it read arrives moving, not as a jump.
    const moved = await preview.evaluate((node) => node.getAnimations({ subtree: true }).length + (node.classList.contains("live-in") ? 1 : 0));
    check(moved > 0, "what it read appeared without motion");
    const unread = dialog().locator('[data-testid="paste-unread"]');
    await eventually(() => unread.isVisible(), { label: "the lines it could not read" });
    check(/Line 8/.test((await unread.textContent()) ?? ""), "the unread line was not named by its number");
    check(/AC\s*11/.test((await preview.textContent()) ?? ""), "its Armor Class was not shown");
    // Picking the unread line selects it in the box.
    await t.tap(unread.getByRole("button").first());
    const selected = await dialog().locator('[data-testid="paste-text"]').evaluate((box) => box.value.slice(box.selectionStart, box.selectionEnd));
    check(selected === "Hit Dice 8", `picking the line selected "${selected}"`);
    // Legible and passing axe in the night theme and the day one.
    const themed = async (step, selector) => {
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      for (const mode of ["dark", "light"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
        await untilStill(page).catch(() => undefined);
        const found = await axeViolations(page, selector);
        check(found.length === 0, `${step} fails axe in the ${mode} theme: ${found.map((entry) => `${entry.id} ${entry.help}`).join("; ")}`);
        await t.shot(`${step}-${mode}`);
      }
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    };
    await themed("paste-creature", '[data-testid="paste-statblock"]');

    await t.tap(dialog().locator('[data-testid="paste-land"]'));
    const provenance = page.locator('[data-testid="provenance-line"]').locator("visible=true").first();
    await eventually(() => provenance.isVisible(), { timeoutMs: 15_000, label: "the draft's provenance line" });
    check(/Imported from pasted text/.test((await provenance.textContent()) ?? ""), "the draft does not say it was pasted");
    await eventually(() => page.locator('[data-testid="provenance-private"]').locator("visible=true").first().isVisible(), { label: "the line saying it stays private" });
    await untilStill(page);
    await t.shot("pasted-creature-draft");
    await t.tap(page.getByRole("button", { name: "Keep it" }).locator("visible=true").first());
    await eventually(async () => {
      const response = await api.get(`${base}/api/homebrew?kind=monster`);
      const entries = (await response.json()).entries ?? [];
      return entries.some((entry) => entry.name === "Hollow Scarecrow" && entry.data.provenance?.format === "pasted text" && entry.data.provenance?.licence === "unknown");
    }, { timeoutMs: 15_000, label: "the kept creature saying where it came from" });
    await page.keyboard.press("Escape");
    await eventually(async () => (await page.getByRole("dialog").count()) === 0, { timeoutMs: 5_000 }).catch(() => {});

    // ---- Homebrew: a spell, its credit and licence ----
    await t.open(`/workshop/${workshopId}?system=homebrew`);
    const homebrewPaste = page.locator(`${root}[data-testid="homebrew-paste"]`).locator("visible=true").first();
    await eventually(() => homebrewPaste.isVisible(), { timeoutMs: 30_000, label: "Homebrew's Paste a stat block" });
    await t.tap(homebrewPaste);
    await dialog().locator('[data-testid="paste-text"]').fill(SPELL);
    await eventually(async () => (await dialog().locator('[data-testid="paste-name"]').textContent())?.includes("Ember Lance"), { timeoutMs: 15_000, label: "the spell read" });
    check(/Spell/.test((await dialog().getByRole("radiogroup").first().textContent()) ?? ""), "the kind picker is missing");
    await t.tap(dialog().locator('[data-testid="paste-land"]'));
    const credit = page.locator('[data-testid="provenance-open"]').locator("visible=true").first();
    await eventually(() => credit.isVisible(), { timeoutMs: 15_000, label: "Credit and licence" });
    await t.tap(credit);
    const fields = page.locator('[data-testid="provenance-fields"]').locator("visible=true").first();
    await eventually(() => fields.isVisible(), { label: "the credit fields" });
    await fields.getByRole("textbox", { name: /Author or authors/ }).fill("Ada Quill");
    await t.tap(fields.getByRole("button", { name: /Licence/ }).first());
    await t.tap(page.getByRole("menu").getByText("The author's own work", { exact: true }));
    await eventually(async () => (await page.locator('[data-testid="provenance-private"]').locator("visible=true").count()) === 0, { label: "the private line lifted by a licence" });
    await page.locator('[data-testid="provenance"]').locator("visible=true").first().scrollIntoViewIfNeeded();
    await themed("pasted-spell-credit", '[data-testid="provenance"]');
    await page.keyboard.press("Escape");
    const discard = page.getByRole("button", { name: /^(Discard|Throw it away|Leave)/ });
    if (await discard.count()) await t.tap(discard.first());

    // ---- a creature pasted in Homebrew goes to the Bestiary ----
    await eventually(() => homebrewPaste.isVisible(), { timeoutMs: 15_000, label: "Homebrew again" });
    await t.tap(homebrewPaste);
    await dialog().locator('[data-testid="paste-text"]').fill(CREATURE.replace("Hollow Scarecrow", "Field Warden"));
    await eventually(async () => /Open it in the Bestiary/.test((await dialog().locator('[data-testid="paste-land"]').textContent()) ?? ""), { timeoutMs: 15_000, label: "the way to the Bestiary" });
    await t.tap(dialog().locator('[data-testid="paste-land"]'));
    await eventually(() => page.url().includes("system=bestiary"), { timeoutMs: 15_000, label: "the Bestiary opened" });
    await eventually(async () => (await page.getByRole("dialog").locator("input").first().inputValue().catch(() => "")) === "Field Warden", { timeoutMs: 20_000, label: "the handed creature open in the Bestiary's editor" });
    await page.keyboard.press("Escape");
    if (await discard.count()) await t.tap(discard.first());

    // ---- notes through the adventure import ----
    await t.open("/workshop");
    const importer = page.locator('[data-testid="pdf-import"]').first();
    await eventually(() => importer.isVisible(), { timeoutMs: 30_000, label: "the import button" });
    check(/Import an adventure or notes/.test((await importer.textContent()) ?? ""), "the import does not say it takes notes");
    await importer.locator('input[type="file"]').setInputFiles({ name: `night-wheel-${stamp}.md`, mimeType: "text/markdown", buffer: Buffer.from(NOTES) });
    const review = page.locator('[data-testid="pdf-review"]');
    await eventually(() => review.isVisible(), { timeoutMs: 60_000, label: "the notes' review" });
    check(/Whose words are these/.test((await review.textContent()) ?? ""), "the review does not ask whose words they are");
    check(/1 Roll table/.test((await review.textContent()) ?? ""), "the notes' table was not found");
    check(!/book's publisher/.test((await review.textContent()) ?? ""), "the notes' review talks of a book's publisher");
    await untilStill(page);
    await t.shot("notes-review");
    await t.tap(review.getByRole("button", { name: /^Discard/ }).first()).catch(() => {});
  },
};

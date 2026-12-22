// Telling voices apart (workstream N2, src/lib/speaker-separation): a
// session recorded with one microphone has been written down and waits for
// the GM to say who its voices are. The table shows a "Say who is
// speaking" chip; the dialog lists each voice with a sample to hear, what
// it said and, where a voice was heard before, a guess to confirm in one
// tap. The GM confirms one, names another, writes the story without the
// last, and session 1 lands. The GM's own voice print is then forgotten
// from the table's settings. Phone and desktop, day and night, axe on the
// dialog and the settings card, motion proved with getAnimations.
import { axeViolations, check, eventually, laidOutBox, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "speaker-separation",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.voicesTables[viewport];
    await t.open(`/campaigns/${table.id}`);

    // The table says what it waits on, where the GM already is.
    const chip = page.locator(`${root}[data-session-upload-strip]`).getByRole("button", { name: "Say who is speaking" }).locator("visible=true").first();
    await eventually(() => chip.count(), { timeoutMs: 30_000, label: "the say-who-is-speaking chip on the table" });
    await untilStill(page);
    await t.shot("chip");
    await t.tap(chip);

    const dialog = page.getByRole("dialog").filter({ hasText: /Add a session|Who is speaking/ }).locator("visible=true").first();
    const voices = dialog.locator("[data-session-voices]");
    await eventually(() => voices.count(), { timeoutMs: 20_000, label: "the voices in the dialog" });
    check(/Say who 2 voices are and the story gets written/.test(await dialog.textContent()), "the progress line says what the story waits on");
    const rows = voices.locator("[data-voice]");
    check((await rows.count()) === 3, `three voices listed (${await rows.count()})`);
    check(/A guess: sounds like Mara Quill/.test(await rows.nth(0).textContent()), "the voice heard before is offered as a guess");
    check(/I pick the lock on the cellar door/.test(await rows.nth(0).textContent()), "each voice shows what it said");
    await untilStill(page);
    await t.shot("voices");
    const axe = await axeViolations(page, '[role="dialog"]');
    check(!axe.length, `the voices pass axe (${axe.map((violation) => violation.id).join(", ")})`);

    // Hear the first voice: the button says it is playing and the dot breathes.
    const hear = rows.nth(0).getByRole("button", { name: "Hear Speaker 1" });
    const box = await laidOutBox(hear);
    check(box && box.height >= 40 && box.width >= 40, `the play button is finger-sized (${box?.width}x${box?.height})`);
    await t.tap(hear);
    const stop = rows.nth(0).getByRole("button", { name: "Stop Speaker 1" });
    await eventually(() => stop.count(), { label: "the sample playing" });
    const breathing = await rows.nth(0).locator(".breathe").evaluate((dot) => dot.getAnimations().length);
    check(breathing > 0, "the playing voice's dot moves");
    await t.tap(stop);

    // One tap confirms the guess. The pop is short, so a slow run can find it
    // already over: its start is caught as it happens as well.
    await rows.nth(0).evaluate((row) => {
      row.addEventListener("animationstart", (event) => {
        if (event.target instanceof Element && event.target.closest(".reveal-pop")) row.dataset.popped = "1";
      });
    });
    await t.tap(rows.nth(0).getByRole("button", { name: "That's right" }));
    const named = rows.nth(0).getByText("Named");
    await eventually(() => named.count(), { label: "the first voice named" });
    const pops = await rows.nth(0).locator(".reveal-pop").evaluate((chipEl) => chipEl.getAnimations().length);
    const popped = (await rows.nth(0).getAttribute("data-popped")) === "1";
    check(pops > 0 || popped, "the named mark animates in");
    // The second is the GM, picked from the list.
    await rows.nth(1).getByRole("combobox", { name: "Who is Speaker 2?" }).selectOption({ label: "GM" });
    await eventually(async () => /Say who one voice is and the story gets written/.test(await dialog.textContent()), { label: "one voice left to name" });
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    await t.shot("voices-day");
    const day = await axeViolations(page, '[role="dialog"]');
    check(!day.length, `the voices pass axe in the day theme (${day.map((violation) => violation.id).join(", ")})`);
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

    // The last voice stays unnamed: the GM writes the story without it.
    await t.tap(dialog.getByRole("button", { name: "Write it without names" }));
    await eventually(async () => /Session 1 is in the story/.test(await dialog.textContent()), { timeoutMs: 90_000, label: "session 1 in the story" });
    await untilStill(page);
    await t.shot("written");
    const listed = await (await api.get(`${base}/api/campaigns/${table.id}/session-uploads`)).json();
    const upload = listed.uploads.find((entry) => entry.id === table.uploadId);
    check(upload?.voices?.[0]?.choice?.label === "Mara Quill" && upload.voices[1].choice?.kind === "gm" && !upload.voices[2].choice, "the names the GM gave are kept, the last left open");
    await page.keyboard.press("Escape");
    await eventually(() => dialog.count().then((count) => count === 0), { label: "the dialog closing" });

    // The GM's own voice print, in the table's settings: forgotten on request.
    await openPanelTab(t, "settings");
    const card = page.locator(`${root}[data-voice-print]`).locator("visible=true").first();
    await eventually(() => card.count(), { timeoutMs: 20_000, label: "the voice print card in the settings" });
    await card.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("voice-print");
    const cardAxe = await axeViolations(page, `${root}[data-voice-print]`);
    check(!cardAxe.length, `the voice print card passes axe (${cardAxe.map((violation) => violation.id).join(", ")})`);
    await t.tap(card.getByRole("button", { name: "Forget my voice print" }));
    const confirm = page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ hasText: /Forget your voice print/ }).locator("visible=true").first();
    await eventually(() => confirm.count(), { label: "the forget question" });
    await t.tap(confirm.getByRole("button", { name: "Forget it" }));
    await eventually(async () => /Forgotten/.test(await card.textContent()), { label: "the print forgotten" });
    await untilStill(page);
    await t.shot("voice-print-forgotten");
    const after = await (await api.get(`${base}/api/campaigns/${table.id}/voice-print`)).json();
    check(after.sessions === 0, "the server holds no print of the GM's voice at this table any more");
  },
};

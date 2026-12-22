// Add a session (workstream N1, src/lib/session-upload): a campaign a person
// runs that plays at a kitchen table opens on "Add your first session"
// instead of a page waiting for input. The GM pastes a transcript and it
// becomes session 1 in the chronicle; then uploads a Discord bot's zip of
// one track per person, read by a stand-in speech service, says who one
// track is, and session 2 lands with its lines labelled. Story > Transcript
// then holds each session's lines under that session, the newest first,
// speakers as the GM named them, though both were stored long after they
// were played (the I1 wiring of X1's transcript and N1's uploads). Phone and desktop,
// day and night, axe on the dialog. The stand-in is set as the server's
// Whisper service for the run and the setting put back after.
import { createServer } from "node:http";
import JSZip from "jszip";
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

function wav(seconds, bursts) {
  const rate = 16_000;
  const samples = new Int16Array(seconds * rate);
  for (const [from, length] of bursts) {
    for (let index = 0; index < length * rate; index += 1) {
      const at = from * rate + index;
      const swell = 0.55 + 0.45 * Math.sin((2 * Math.PI * 4 * index) / rate);
      samples[at] = Math.round(0.3 * swell * Math.sin((2 * Math.PI * 220 * index) / rate) * 0x7fff);
    }
  }
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset, value) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  bytes.set(new Uint8Array(samples.buffer), 44);
  return bytes;
}

export default {
  name: "session-upload",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.elsewhere[viewport];
    let heard = 0;
    const whisper = createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        heard += 1;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ text: heard % 2 ? "I pick the lock on the cellar door." : "The miller keeps his ledger under the floorboards." }));
      });
    });
    await new Promise((resolve) => whisper.listen(0, "127.0.0.1", resolve));
    const before = (await (await api.get(`${base}/api/admin/settings`)).json()).speech ?? {};
    const pointed = await api.patch(`${base}/api/admin/settings`, {
      data: { speech: { sttUrl: `http://127.0.0.1:${whisper.address().port}`, sttModel: "stand-in-whisper" } },
    });
    check(pointed.ok(), `pointing the server at the stand-in speech service answered ${pointed.status()}`);
    try {
      await t.open(`/campaigns/${table.id}`);
      const card = page.locator(`${root}[data-first-session]`).locator("visible=true").first();
      await eventually(() => card.count(), { timeoutMs: 30_000, label: "the first-session card in the empty chronicle" });
      check(/Add your first session/.test(await card.textContent()), "the GM is offered the first session");
      await untilStill(page);
      await t.shot("first-session");
      const cardAxe = await axeViolations(page, `${root}[data-first-session]`);
      check(!cardAxe.length, `the card passes axe (${cardAxe.map((violation) => violation.id).join(", ")})`);

      // Paste a transcript: session 1.
      await t.tap(card.getByRole("button", { name: /Paste or write/ }));
      const dialog = page.getByRole("dialog").filter({ hasText: /Add a session/ }).locator("visible=true").first();
      await eventually(() => dialog.count(), { label: "the Add a session dialog" });
      await dialog.getByRole("textbox").fill("[00:00:10] GM: You reach the old mill at dusk.\n[00:01:00] Mara: I check the cellar door.\n[00:02:30] GM: It is locked, and something moves below.");
      await eventually(async () => /Read as a transcript/.test(await dialog.textContent()), { label: "the paste read as a transcript" });
      await untilStill(page);
      await t.shot("paste");
      await t.tap(dialog.getByRole("button", { name: "Add to the story" }));
      await eventually(async () => /Session 1 is in the story/.test(await dialog.textContent()), { timeoutMs: 90_000, label: "session 1 in the story" });
      await untilStill(page);
      await t.shot("paste-done");
      await page.keyboard.press("Escape");
      // Gone before the next press: a click on a dialog still fading out lands on its overlay.
      await eventually(() => dialog.count().then((count) => count === 0), { label: "the dialog closing" });
      await eventually(() => card.count().then((count) => count === 0), { timeoutMs: 20_000, label: "the first-session card giving way to the story" });
      // The story just added can be read clear of the floating Session over
      // banner: scrolled to its top, its first line starts below the banner
      // (a chronicle this short had nothing to scroll out from under it).
      await eventually(
        () =>
          page.evaluate((root) => {
            const shown = (selector) => [...document.querySelectorAll(`${root}${selector}`)].find((element) => element.getBoundingClientRect().width > 0);
            const over = shown(".session-hold-banner");
            const pane = shown(".session-transcript");
            if (pane) pane.scrollTop = 0;
            const first = shown(".session-transcript .chronicle-line");
            return Boolean(over && first && first.getBoundingClientRect().top >= over.getBoundingClientRect().bottom);
          }, root),
        { timeoutMs: 15_000, label: "the story's first line clear of the Session over banner" },
      );
      const state = await (await api.get(`${base}/api/campaigns/${table.id}`)).json();
      check(state.messages.some((message) => message.content === "Session 1 ends."), "the chronicle reads Session 1 ends");
      check(state.sessionHold?.number === 1, "the table is between sessions after it");

      // Upload a Discord bot's zip: session 2, from the banner between sessions.
      const banner = page.locator(`${root}.session-hold-banner`).locator("visible=true").first();
      await eventually(() => banner.count(), { timeoutMs: 20_000, label: "the between-sessions banner" });
      await t.tap(banner.locator("[data-session-add]"));
      await eventually(() => dialog.count(), { label: "the dialog from the banner" });
      const upload = dialog.getByRole("button", { name: /Upload a recording/ });
      await eventually(() => upload.isEnabled(), { label: "uploading offered with a speech service" });
      await untilStill(page);
      await t.shot("choose");
      await t.tap(upload);
      const zip = new JSZip();
      zip.file(`1-${ids.player}.wav`, wav(20, [[2, 3]]));
      zip.file("2-uncle_ned.wav", wav(20, [[9, 3]]));
      const bytes = await zip.generateAsync({ type: "nodebuffer" });
      await dialog.locator('input[type="file"]').setInputFiles({ name: "friday.zip", mimeType: "application/zip", buffer: bytes });
      const who = dialog.getByRole("heading", { name: "Who is who" });
      await eventually(() => who.count(), { timeoutMs: 60_000, label: "who is who for the zip's tracks" });
      await untilStill(page);
      await t.shot("who-is-who");
      const ned = dialog.getByRole("combobox", { name: /Who is uncle ned/ });
      await ned.selectOption({ label: "A guest" });
      await eventually(async () => /Session 2 is in the story/.test(await dialog.textContent()), { timeoutMs: 90_000, label: "session 2 in the story" });
      check(heard >= 2, `the speech service heard the two tracks' speech (${heard})`);
      await untilStill(page);
      await t.shot("upload-done");
      const night = await axeViolations(page, '[role="dialog"]');
      check(!night.length, `the dialog passes axe at night (${night.map((violation) => violation.id).join(", ")})`);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot("upload-done-day");
      const day = await axeViolations(page, '[role="dialog"]');
      check(!day.length, `the dialog passes axe in the day theme (${day.map((violation) => violation.id).join(", ")})`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
      const listed = await (await api.get(`${base}/api/campaigns/${table.id}/session-uploads`)).json();
      const second = listed.uploads.find((entry) => entry.sessionNumber === 2);
      check(second && second.tracks["uncle ned"]?.kind === "guest", "the GM's answer for the track is kept");

      // Story > Transcript: session 2 opens first, its tracks' lines under
      // it as the GM named them; session 1's pasted lines are under session 1.
      await page.keyboard.press("Escape");
      await eventually(() => dialog.count().then((count) => count === 0), { label: "the dialog closing before the transcript" });
      await openPanelTab(t, "story");
      const subtab = page.locator(`${root}button.session-subtab`).filter({ hasText: /^\s*Transcript\s*$/ }).locator("visible=true").first();
      await eventually(() => subtab.count(), { timeoutMs: 30_000, label: "Story > Transcript" });
      await t.tap(subtab);
      const sessionLines = (number) => page.locator(`${root}ol[aria-label="Session ${number}"]`).locator("visible=true").first();
      await eventually(async () => /cellar door|ledger/.test((await sessionLines(2).textContent().catch(() => "")) ?? ""), { timeoutMs: 30_000, label: "session 2's uploaded lines" });
      const secondText = (await sessionLines(2).textContent()) ?? "";
      check(!/old mill/.test(secondText), "session 1's pasted lines are not under session 2");
      const speakers = (await sessionLines(2).locator("..").textContent()) ?? "";
      check(/Guest|uncle ned/i.test(speakers), `the guest track's lines carry the GM's answer: ${speakers.slice(0, 200)}`);
      await untilStill(page);
      await t.shot("transcript-session-2");
      await t.tap(page.locator(`${root}button[aria-label="Which session"]`).locator("visible=true").first());
      await t.tap(page.getByRole("menuitemradio", { name: /Session 1/ }).first());
      await eventually(async () => /old mill at dusk/.test((await sessionLines(1).textContent().catch(() => "")) ?? ""), { label: "session 1's pasted lines under session 1" });
      const firstText = (await sessionLines(1).textContent()) ?? "";
      check(/Mara/.test(firstText) && /cellar door/.test(firstText) && !/ledger/.test(firstText), `session 1 holds its own lines only: ${firstText.slice(0, 200)}`);
      await untilStill(page);
      await t.shot("transcript-session-1");
    } finally {
      await api.patch(`${base}/api/admin/settings`, { data: { speech: { sttUrl: before.sttUrl ?? "", sttModel: before.sttModel ?? "" } } }).catch(() => undefined);
      whisper.close();
    }
  },
};

// Recordings brought into Add a session from outside the dialog (workstream
// N3, the apps' Share to Open Game Master): a link that names a way in opens
// the dialog there and leaves the address; the apps' share sheet hands the
// table two tracks (?addSession=shared, odmShell.takeSharedRecordings, stood
// in for here) and they go up at once as one zip of tracks, dated the day
// they were recorded; and recordings dropped on the dialog's ways in go up
// the same way. Phone and desktop, day and night, axe on the dialog with
// the files listed. A stand-in speech service hears the tracks.
import { createServer } from "node:http";
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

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
  return [...bytes];
}

// Two days before the run, in the evening: the day a phone saved them.
function twoDaysAgo() {
  const day = new Date();
  day.setDate(day.getDate() - 2);
  day.setHours(22, 40, 0, 0);
  return day.getTime();
}

export default {
  name: "session-upload-share",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.sharedIn[viewport];
    let heard = 0;
    const whisper = createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        heard += 1;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ text: heard % 2 ? "The ferry waits at the drowned gate." : "I pay the ferrywoman in silver." }));
      });
    });
    await new Promise((resolve) => whisper.listen(0, "127.0.0.1", resolve));
    const before = (await (await api.get(`${base}/api/admin/settings`)).json()).speech ?? {};
    const pointed = await api.patch(`${base}/api/admin/settings`, {
      data: { speech: { sttUrl: `http://127.0.0.1:${whisper.address().port}`, sttModel: "stand-in-whisper" } },
    });
    check(pointed.ok(), `pointing the server at the stand-in speech service answered ${pointed.status()}`);
    const recorded = twoDaysAgo();
    const tracks = [
      { name: `1-${ids.player}.wav`, bytes: wav(12, [[2, 3]]) },
      { name: "2-uncle_ned.wav", bytes: wav(12, [[7, 3]]) },
    ];
    const dialog = page.getByRole("dialog").filter({ hasText: /Add a session/ }).locator("visible=true").first();
    const closeDialog = async () => {
      await page.keyboard.press("Escape");
      await eventually(() => dialog.count().then((count) => count === 0), { label: "the dialog closing" });
    };
    // A link followed in place: the browser's own history on the website,
    // which Next reads; in the apps the shell's router (window.odmShell,
    // src/lib/shell-host.ts), which is what the share sheet itself pushes
    // and the only address the apps' screens read. A pushState there moved
    // the window's address and no screen, so the dialog never opened.
    const follow = (way) =>
      page.evaluate(
        ({ id, way }) => {
          const to = `/campaigns/${id}?addSession=${way}`;
          const navigation = window.odmShell?.navigation;
          if (navigation?.push) navigation.push(to);
          else window.history.pushState(null, "", to);
        },
        { id: table.id, way },
      );
    try {
      // A link that names the way in, followed once the table is up: the
      // harness's settle() closes whatever dialog greets a fresh page.
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}[data-first-session]`).locator("visible=true").count(), { timeoutMs: 60_000, label: "the table" });
      await follow("upload");
      await eventually(() => dialog.count(), { timeoutMs: 30_000, label: "the dialog from ?addSession=upload" });
      await eventually(async () => /Choose a recording/.test(await dialog.textContent()), { label: "the upload way in" });
      check(!/addSession/.test(page.url()), `the address lets the word go once read (${page.url()})`);
      await closeDialog();

      // The apps' share sheet: two tracks handed to the table, already chosen.
      await page.evaluate(
        ({ files, lastModified }) => {
          const sources = files.map(({ name, bytes }) => new File([new Uint8Array(bytes)], name, { type: "audio/wav", lastModified }));
          const host = window.odmShell ?? { showServers() {} };
          let taken = false;
          host.takeSharedRecordings = async () => {
            if (taken) return [];
            taken = true;
            return sources.map((file) => ({ name: file.name, size: file.size, lastModified: file.lastModified, slice: async (start, end) => file.slice(start, end) }));
          };
          window.odmShell = host;
        },
        { files: tracks, lastModified: recorded },
      );
      // Each piece held a moment, so the upload is seen going up.
      const slow = (route) => setTimeout(() => void route.continue().catch(() => undefined), 1200);
      await page.route("**/session-uploads/*/pieces*", slow);
      await follow("shared");
      await eventually(() => dialog.count(), { timeoutMs: 20_000, label: "the dialog from the share sheet" });
      const listed = page.locator(`${root}[data-upload-files]`).locator("visible=true").first();
      await eventually(() => listed.count(), { label: "the shared tracks listed" });
      const words = await dialog.textContent();
      check(words.includes(tracks[0].name) && words.includes("2-uncle_ned.wav"), "both shared tracks are named");
      check(/one person's track/.test(words), "several recordings are said to be one person's track each");
      const weekday = new Date(recorded).toLocaleDateString("en", { weekday: "short" });
      check(new RegExp(`played ${weekday}`).test(words), `the session is dated the day the tracks were recorded (${words.slice(0, 120)})`);
      await untilStill(page);
      await t.shot("shared-uploading");
      const axe = await axeViolations(page, '[role="dialog"]');
      check(!axe.length, `the dialog with shared files passes axe (${axe.map((violation) => violation.id).join(", ")})`);
      await page.unroute("**/session-uploads/*/pieces*", slow);
      const who = dialog.getByRole("heading", { name: "Who is who" });
      await eventually(() => who.count(), { timeoutMs: 60_000, label: "who is who for the shared tracks" });
      await eventually(async () => /Session 1 is in the story/.test(await dialog.textContent()), { timeoutMs: 90_000, label: "session 1 in the story" });
      await untilStill(page);
      await t.shot("shared-done");
      const listedUploads = await (await api.get(`${base}/api/campaigns/${table.id}/session-uploads`)).json();
      const first = listedUploads.uploads.find((entry) => entry.sessionNumber === 1);
      check(first && first.files.length === 2, `the zip of tracks arrived as two tracks (${JSON.stringify(first?.files?.map((file) => file.name))})`);
      check(first && new Date(first.playedAt).getDate() === new Date(recorded).getDate(), `played on the recording's day (${first?.playedAt})`);
      check(!/addSession/.test(page.url()), "the share's word left the address");
      await closeDialog();

      // Recordings dropped on the ways in.
      const banner = page.locator(`${root}.session-hold-banner`).locator("visible=true").first();
      await eventually(() => banner.count(), { timeoutMs: 20_000, label: "the between-sessions banner" });
      await t.tap(banner.locator("[data-session-add]"));
      await eventually(() => dialog.count(), { label: "the dialog from the banner" });
      const ways = page.locator(`${root}[data-add-session]`).locator("visible=true").first();
      await eventually(async () => /Upload a recording/.test(await ways.textContent()), { label: "the ways in" });
      const transfer = await page.evaluateHandle(
        ({ files, lastModified }) => {
          const data = new DataTransfer();
          for (const { name, bytes } of files) data.items.add(new File([new Uint8Array(bytes)], name, { type: "audio/wav", lastModified }));
          return data;
        },
        { files: tracks, lastModified: Date.now() },
      );
      await ways.dispatchEvent("dragover", { dataTransfer: transfer });
      await eventually(async () => /Drop the recording to upload it/.test(await ways.textContent()), { label: "the drop target" });
      await t.shot("drop-over");
      await ways.dispatchEvent("drop", { dataTransfer: transfer });
      await eventually(async () => /Session 2 is in the story/.test(await dialog.textContent()), { timeoutMs: 90_000, label: "session 2 from the drop" });
      check(heard >= 4, `the speech service heard every track (${heard})`);
      await untilStill(page);
      await t.shot("drop-done");
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot("drop-done-day");
      const day = await axeViolations(page, '[role="dialog"]');
      check(!day.length, `the dialog passes axe in the day theme (${day.map((violation) => violation.id).join(", ")})`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
    } finally {
      await api.patch(`${base}/api/admin/settings`, { data: { speech: { sttUrl: before.sttUrl ?? "", sttModel: before.sttModel ?? "" } } }).catch(() => undefined);
      whisper.close();
    }
  },
};

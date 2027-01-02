// The pop scare (src/lib/dm/scare-logic.ts): a picture the Game Master asks
// to land on every screen at once. The seed's player runs this table by
// hand and the lead plays at it.
//
// A table starts with scares off, and a scare asked for then is refused.
// Switched on, a scare on its way shows no "Illustrating the scene..." under
// its passage, and when its picture arrives the player's screen cuts to it,
// full size, and it is gone again within a few seconds, leaving the picture
// under its passage. Its scream starts with it, even when a potion and a purse
// are heard in the same instant. The phone runs with reduced motion: nothing covers the
// screen there at all, and the picture is simply under its passage.
//
// A scare that changes, where pictures can be changed: the server's OpenAI
// picture backend is pointed at a stand-in here that paints one flat
// picture and "edits" it into another. The scene's picture is painted and
// hung as an ordinary one; the scare asked for next turns that very picture:
// the screen cuts to it, and it turns into the second, which is left under
// the scare's passage. Under reduced motion only the picture under the
// passage arrives.
//
// The switch itself sits with the picture settings, says what it does, reads
// as pressed or not to a screen reader, is a finger-sized target on a phone,
// and goes away with the pictures. Checked by axe in the night and day
// themes.
import http from "node:http";
import zlib from "node:zlib";
import { axeViolations, check, eventually, freePort, openPanelTab, seeAllTours, signIn, sleep, untilStill } from "../lib.mjs";

// A real PNG of the given size and flat shade.
function pngBytes(width, height, shade = 120) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  // Each row is a filter byte (0, none) and then its pixels.
  const row = Buffer.alloc(width * 3 + 1, shade);
  row[0] = 0;
  const rows = zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", rows), chunk("IEND", Buffer.alloc(0))]);
}

// The same, as a data URL for /api/upload.
const pngDataUrl = (width, height) => `data:image/png;base64,${pngBytes(width, height).toString("base64")}`;

// A stand-in for the OpenAI images API: a new picture is one shade, an edit
// of a picture another.
async function fakePainter(port) {
  const asked = [];
  const server = http.createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      asked.push(request.url);
      const edit = request.url === "/v1/images/edits";
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ data: [{ b64_json: pngBytes(1024, 1024, edit ? 200 : 60).toString("base64") }] }));
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { asked, close: () => new Promise((resolve) => server.close(resolve)) };
}

// When the scare covered the screen, and when each sound really started.
function watchScare() {
  if (window.__odmScare) return;
  const seen = { stage: 0, sounds: [] };
  window.__odmScare = seen;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (!this.__odmTimed) {
      this.__odmTimed = true;
      this.addEventListener("playing", () => seen.sounds.push({ asked: this.getAttribute("data-odm-src") || this.currentSrc, at: performance.now(), element: this }));
    }
    return play.apply(this, args);
  };
  new MutationObserver(() => {
    if (!seen.stage && document.querySelector(".scare-stage")) seen.stage = performance.now();
  }).observe(document, { childList: true, subtree: true });
}

export default {
  name: "pop-scare",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, base } = t;
    const table = ids.masked[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const reduced = viewport === "phone";
    if (reduced) {
      await page.emulateMedia({ reducedMotion: "reduce" });
    }

    // The storyteller's own session, a browser of its own on the website.
    const storyteller = await page.context().browser().newContext({ viewport: reduced ? { width: 390, height: 844 } : { width: 1366, height: 900 } });
    await signIn(storyteller, base, ids.player, ids.password);
    await seeAllTours(storyteller.request, base);
    const gm = storyteller.request;
    const settings = async () => (await (await gm.get(`${campaign}/story-settings`)).json()).settings;
    const save = async (update, what) => check((await gm.patch(`${campaign}/story-settings`, { data: update })).ok(), `${what} saved`);
    const invoke = async (args) => {
      const response = await gm.post(`${campaign}/dm/invoke`, { data: { name: "generate_image", args } });
      return { status: response.status(), body: await response.json().catch(() => ({})) };
    };
    const narrate = async (content) => {
      const response = await gm.post(`${campaign}/dm/narrate`, { data: { content } });
      check(response.ok(), `the narration answered ${response.status()}`);
      return (await response.json()).messageId;
    };
    const before = await settings();
    const stage = page.locator(".scare-stage");
    const waiting = page.getByText("Illustrating the scene...");

    try {
      check(before.popScares === false, "a table starts with pop scares off");
      await save({ imageGenerationEnabled: true, popScares: false }, "pictures on, scares off");
      const plant = () => window.localStorage.setItem("odm_ambience_muted", "0");
      await page.context().addInitScript(plant);
      await page.context().addInitScript(watchScare);
      if (t.app) {
        await page.evaluate(plant);
        await page.evaluate(watchScare);
      }
      await t.open(`/campaigns/${table.id}`);

      // Off: asking for one is refused, in words that say where the switch is.
      await narrate("The ferry rope creaks, and then it stops creaking.");
      const refused = await invoke({ prompt: "a pale face under the water, looking up", scare: true });
      check(refused.status === 409 && /Pop scares are off/.test(refused.body.error ?? ""), `a scare at a table that has them off is refused: ${JSON.stringify(refused)}`);

      // The gesture the browser wants before sound.
      await page.keyboard.press("Escape");

      // On. The scare is asked for, and nothing under the passage says so.
      await save({ popScares: true }, "scares on");
      const passage = await narrate("Something under the ferry knocks, three times.");
      await eventually(() => page.getByText("Something under the ferry knocks, three times.").count(), { label: "the passage on the player's screen" });
      const asked = await invoke({ prompt: "a pale face under the water, looking up", scare: true, sting: "scream_close" });
      check(asked.status === 200 && asked.body.result?.illustrating === passage, `the scare was asked for: ${JSON.stringify(asked)}`);
      // Time is the check: a placeholder would show within this while.
      await sleep(1_500);
      check((await waiting.count()) === 0, "a scare on its way shows no placeholder under its passage");
      check((await stage.count()) === 0, "and nothing has jumped yet");

      // Its picture arrives (hung by the storyteller, as the picture queue
      // would have): the screen cuts to it, or under reduced motion does not.
      const uploaded = await gm.post(`${base}/api/upload`, { data: { dataUrl: pngDataUrl(640, 480), name: "face.png", type: "image/png" } });
      check(uploaded.ok(), `the picture uploaded: ${uploaded.status()}`);
      const face = (await uploaded.json()).url;
      const [hung] = await Promise.all([
        gm.post(`${campaign}/dm/messages/${passage}/image`, { data: { url: face } }),
        ...["drink", "heal", "coin"].map((sting) => gm.post(`${campaign}/ambience`, { data: { sting } })),
      ]);
      check(hung.ok(), `the picture was hung: ${hung.status()}`);
      const inline = page.locator(`${root}button[aria-label^="Enlarge image"]`).locator("visible=true");
      if (reduced) {
        await eventually(() => inline.count(), { label: "the picture under its passage" });
        // Time is the check: the overlay would have cut in within this while.
        await sleep(2_000);
        check((await stage.count()) === 0, "a device that asks for reduced motion is never covered");
        await t.shot("reduced-motion");
      } else {
        await eventually(() => stage.count(), { timeoutMs: 10_000, label: "the scare on the player's screen" });
        const box = await stage.boundingBox();
        const size = page.viewportSize();
        check(box && box.width >= size.width - 1 && box.height >= size.height - 1, `the scare covers the screen: ${JSON.stringify(box)}`);
        check((await stage.getAttribute("aria-label")) === "Close the picture", "and says how to close it");
        const scream = () =>
          page.evaluate(() => {
            const { stage: shown, sounds } = window.__odmScare;
            const found = sounds.find((entry) => entry.asked.includes("/scream_close"));
            return found ? { late: Math.round(found.at - shown), still: found.element.getAttribute("data-odm-src") || found.element.currentSrc, sounds: sounds.length } : null;
          });
        const heard = await eventually(scream, { timeoutMs: 5_000, every: 50, label: "the scream heard" });
        check(heard.late < 250, `the scream starts with the picture, not ${heard.late} ms after it`);
        await t.shot("scare");
        await eventually(async () => (await stage.count()) === 0, { timeoutMs: 8_000, label: "the scare gone on its own" });
        await eventually(() => inline.count(), { label: "the picture left under its passage" });
        check((await scream()).still.includes("/scream_close"), "no other sound took the scream's place while it was heard");
      }

      // A second picture, not asked for as a scare, is an ordinary one.
      const quiet = await narrate("The river is only a river again.");
      const plain = await invoke({ prompt: "the empty river at dusk" });
      check(plain.status === 200, `an ordinary picture was asked for: ${JSON.stringify(plain)}`);
      await eventually(() => waiting.count(), { label: "an ordinary picture says it is coming" });
      const second = await gm.post(`${base}/api/upload`, { data: { dataUrl: pngDataUrl(320, 240), name: "river.png", type: "image/png" } });
      check((await gm.post(`${campaign}/dm/messages/${quiet}/image`, { data: { url: (await second.json()).url } })).ok(), "the second picture was hung");
      await eventually(async () => (await inline.count()) >= 2, { label: "the second picture under its passage" });
      await sleep(1_000);
      check((await stage.count()) === 0, "an ordinary picture never jumps");

      // A scare that changes: the stand-in paints the scene, then changes it.
      const port = await freePort();
      const painter = await fakePainter(port);
      const found = (await (await t.api.get(`${base}/api/admin/settings`)).json().catch(() => ({})))?.images ?? {};
      try {
        const pointed = await t.api.patch(`${base}/api/admin/settings`, {
          data: { images: { openaiBaseUrl: `http://127.0.0.1:${port}/v1`, openaiModel: "stand-in", openaiApiKey: "sk-not-real" } },
        });
        check(pointed.ok(), `pointing the picture backend at the stand-in answered ${pointed.status()}`);
        await save({ imageBackend: "openai" }, "the OpenAI picture backend");
        await narrate("You lean out over the rail. The water is black and flat.");
        const pictures = await inline.count();
        const scene = await invoke({ prompt: "still black water beside a ferry rail" });
        check(scene.status === 200, `the scene's picture was asked for: ${JSON.stringify(scene)}`);
        await eventually(async () => (await inline.count()) > pictures, { timeoutMs: 20_000, label: "the scene's picture under its passage" });
        check((await stage.count()) === 0, "the scene's picture is hung without a jump");
        await narrate("Something rises under the black water.");
        const turning = await invoke({ prompt: "a pale face surging up out of the water", scare: true });
        check(turning.status === 200, `a scare was asked for: ${JSON.stringify(turning)}`);
        const landed = async () => (await inline.count()) > pictures + 1;
        if (reduced) {
          await eventually(landed, { timeoutMs: 20_000, label: "the picture it turned into under its passage" });
          check((await stage.count()) === 0, "and nothing covered a screen that asks for reduced motion");
        } else {
          await eventually(() => stage.locator(".scare-picture-calm").count(), { timeoutMs: 20_000, every: 50, label: "the screen cut to the scene's picture" });
          await eventually(() => stage.locator(".scare-picture-turn").count(), { timeoutMs: 5_000, every: 50, label: "the picture turned" });
          await t.shot("turned");
          await eventually(async () => (await stage.count()) === 0, { timeoutMs: 8_000, label: "the scare gone on its own" });
          await eventually(landed, { label: "the picture it turned into left under its passage" });
        }
        check(painter.asked.join(" ") === "/v1/images/generations /v1/images/edits", `the scene painted once, then changed: ${painter.asked.join(" ")}`);
      } finally {
        await save({ imageBackend: before.imageBackend }, "the picture backend put back");
        await t.api
          .patch(`${base}/api/admin/settings`, {
            data: { images: { openaiBaseUrl: found.openaiBaseUrl ?? "", openaiModel: found.openaiModel ?? "", ...(found.hasOpenaiApiKey ? {} : { openaiApiKey: "" }) } },
          })
          .catch(() => undefined);
        await painter.close();
      }

      // The switch, as whoever runs the story sees it.
      const desk = await storyteller.newPage();
      const w = { ...t, page: desk, app: false, root: "", tap: (locator) => locator.click() };
      await desk.goto(`${base}/campaigns/${table.id}`, { waitUntil: "networkidle", timeout: 120_000 });
      await openPanelTab(w, "settings");
      const panel = desk.locator("#ss-ai").locator("visible=true").first();
      const toggle = panel.getByRole("button", { name: "Pop scares" });
      await eventually(() => toggle.count(), { timeoutMs: 30_000, label: "the Pop scares switch" });
      await toggle.scrollIntoViewIfNeeded();
      check((await toggle.getAttribute("aria-pressed")) === "true", "the switch reads as on");
      check((await panel.getByText("A sudden full-screen picture at a frightening moment.", { exact: false }).count()) > 0, "and says what it does");
      if (reduced) {
        const target = await toggle.boundingBox();
        check(target && target.height >= 40, `a finger-sized target on a phone: ${JSON.stringify(target)}`);
      }
      // The themes are "dark" and "light" on <html>; the shots keep their names.
      for (const [theme, mode] of [["night", "dark"], ["day", "light"]]) {
        await desk.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
        await untilStill(desk);
        const found = await axeViolations(desk, "#ss-ai");
        check(!found.length, `axe on the picture settings (${theme}): ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 600)}`);
        await desk.screenshot({ path: t.shotPath(`switch-${theme}`) }).catch(() => {});
      }
      await toggle.click();
      await eventually(async () => (await settings()).popScares === false, { label: "the switch turned scares off" });
      await eventually(async () => (await toggle.getAttribute("aria-pressed")) === "false", { label: "the switch reads as off" });
      await untilStill(desk);
      await desk.screenshot({ path: t.shotPath("switch-off") }).catch(() => {});
      // With pictures off there is nothing for it to switch.
      await save({ imageGenerationEnabled: false }, "pictures off");
      await eventually(async () => (await toggle.count()) === 0, { label: "the switch gone with the pictures" });
      await desk.close();
    } finally {
      await gm.patch(`${campaign}/story-settings`, { data: { imageGenerationEnabled: before.imageGenerationEnabled, popScares: before.popScares } }).catch(() => {});
      await storyteller.close();
    }
  },
};

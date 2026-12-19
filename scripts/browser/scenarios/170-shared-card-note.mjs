// Issue 1403: a storyteller and ComfyUI on one dedicated graphics card are
// slower for each other, since each model is moved out of the card's memory
// for the other. Admin > Images says so under the ComfyUI it is set up with,
// and says nothing where the machine's memory holds both, or where the
// storyteller is somewhere else. The ComfyUI here is a fake one that
// describes its card.
import http from "node:http";
import { axeViolations, check, currentStep, eventually, freePort, sleep, untilStill } from "../lib.mjs";

const CARD = {
  system: { comfyui_version: "0.49.1", pytorch_version: "2.9.0+cu128", ram_total: 32 * 1024 ** 3 },
  devices: [{ name: "cuda:0 NVIDIA GeForce RTX 3070 Ti : cudaMallocAsync", type: "cuda", vram_total: 8 * 1024 ** 3 }],
};
const POOL = {
  system: { comfyui_version: "0.49.1", pytorch_version: "2.14.0+rocm7.2", ram_total: 125 * 1024 ** 3 },
  devices: [{ name: "cuda:0 AMD Radeon 8060S Graphics : native", type: "cuda", vram_total: 120 * 1024 ** 3 }],
};

function fakeComfy(port) {
  const list = (node, input, names) => ({ [node]: { input: { required: { [input]: [names] } } } });
  const machine = { stats: CARD };
  const routes = {
    "/object_info/CheckpointLoaderSimple": list("CheckpointLoaderSimple", "ckpt_name", ["waiIllustriousSDXL_v160.safetensors"]),
    "/object_info/UNETLoader": list("UNETLoader", "unet_name", []),
    "/object_info/CLIPLoader": list("CLIPLoader", "clip_name", []),
    "/object_info/VAELoader": list("VAELoader", "vae_name", []),
    "/object_info/LoraLoaderModelOnly": list("LoraLoaderModelOnly", "lora_name", []),
  };
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://x").pathname;
    const body = pathname === "/system_stats" ? machine.stats : routes[pathname];
    if (!body) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ machine, close: () => server.close() })));
}

const NOTE = /The storyteller and ComfyUI share one graphics card here\./;

export default {
  name: "shared-card-note",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base } = t;
    const port = await freePort();
    const comfy = await fakeComfy(port);
    const before = await (await api.get(`${base}/api/admin/settings`)).json().catch(() => ({}));
    const kept = { images: before?.config?.images ?? before?.images ?? {}, text: before?.config?.text ?? before?.text ?? {} };
    const save = async (data, what) => {
      const saved = await api.patch(`${base}/api/admin/settings`, { data });
      check(saved.ok(), `${what} answered ${saved.status()}`);
    };
    const section = page.locator(`${root}#admin-images`).first();
    const note = section.locator("[data-shared-card]");
    const checked = () =>
      eventually(async () => /Installed checkpoints from ComfyUI\./.test(await section.innerText()), {
        timeoutMs: 30_000,
        label: "the ComfyUI check's answer",
      });
    try {
      // A model server of the host's own, at a loopback address, beside a
      // ComfyUI on a loopback address: one machine.
      await save(
        {
          text: { provider: "custom", customBaseUrl: "http://localhost:8080/v1", customModel: "story-model" },
          images: { defaultBackend: "comfyui", comfyUrl: `http://127.0.0.1:${port}`, comfyWorkflowPreset: "checkpoint", comfyCheckpoint: "waiIllustriousSDXL_v160.safetensors" },
        },
        "pointing the storyteller and Images at this machine",
      );
      await t.open("/admin");
      await checked();
      await eventually(() => note.count(), { label: "the note under a ComfyUI that shares the storyteller's card" });
      const said = (await note.first().innerText()).replace(/\s+/g, " ");
      check(NOTE.test(said) && /turns and pictures are slower/.test(said), `the note says what is slower (${said})`);
      check((await note.first().getAttribute("role")) === "note", "the note is named as one for a screen reader");
      // The folded model list under the note arrives with the same answer,
      // and its entrance never reports its end while it is folded: waited on
      // at once, the page would read as still moving.
      await sleep(600);
      await note.first().scrollIntoViewIfNeeded();
      await untilStill(page);
      const box = await note.first().boundingBox();
      const frame = await section.boundingBox();
      check(box && frame && box.x >= frame.x - 1 && box.x + box.width <= frame.x + frame.width + 1, "the note stays inside the Images section at this width");
      const violations = await axeViolations(page, `${root}#admin-images`);
      check(violations.length === 0, `axe finds nothing in Admin > Images with the note shown (${JSON.stringify(violations).slice(0, 400)})`);
      await t.shot("note");
      // Legible in the day theme too. The whole page changes colour with the
      // theme, and the sections far out of view never finish doing so, so the
      // wait is axe's own, for this section.
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      const day = await axeViolations(page, `${root}#admin-images`);
      check(day.length === 0, `axe finds nothing in the day theme (${JSON.stringify(day).slice(0, 400)})`);
      await t.shot("note-day");
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

      // The guided setup says the same on its pictures step, where a new
      // host first puts the two on one card. The storyteller and the ComfyUI
      // are the saved ones, so each step before it only needs Continue.
      await t.open("/setup");
      // Every step of the wizard is on the page at once; the one showing is
      // the one its stepper marks.
      for (let step = 0; step < 4 && !/pictures/i.test(await currentStep(page, root)); step += 1) {
        const next = page.getByRole("button", { name: /^(Begin|Continue)/i }).locator("visible=true").first();
        await eventually(() => next.isVisible(), { timeoutMs: 20_000, label: `setup step ${step + 1}` });
        const before = await currentStep(page, root);
        await t.tap(next);
        await eventually(async () => (await currentStep(page, root)) !== before, { timeoutMs: 20_000, label: `leaving ${before}` });
        await untilStill(page).catch(() => undefined);
      }
      check(/pictures/i.test(await currentStep(page, root)), `the setup reached its pictures step (${await currentStep(page, root)})`);
      const setupNote = page.locator(`${root}[data-shared-card]`).locator("visible=true").first();
      await eventually(() => setupNote.count(), { timeoutMs: 20_000, label: "the note on the setup's pictures step" });
      check(NOTE.test((await setupNote.innerText()).replace(/\s+/g, " ")), "the setup's pictures step says the two share one card");
      await setupNote.scrollIntoViewIfNeeded();
      await untilStill(page).catch(() => undefined);
      const seen = await setupNote.boundingBox();
      const view = page.viewportSize();
      check(seen && view && seen.y >= 0 && seen.y + seen.height <= view.height && seen.x >= 0 && seen.x + seen.width <= view.width, "the note is on screen on the pictures step");
      await t.shot("setup-note");
      await t.open("/admin");
      await checked();

      // A machine with one pool of memory for both: nothing is slower, so
      // nothing is said.
      comfy.machine.stats = POOL;
      await t.tap(section.getByRole("button", { name: "Refresh" }).first());
      await eventually(async () => (await note.count()) === 0, { label: "no note on a unified pool" });

      // The card again, with the storyteller behind an API.
      comfy.machine.stats = CARD;
      await save({ text: { provider: "custom", customBaseUrl: "https://api.openai.com/v1" } }, "moving the storyteller to an API");
      // Left and come back to: the app keeps the screen it is already on,
      // and with it the storyteller the form read when it opened.
      await t.open("/");
      await t.open("/admin");
      await checked();
      check((await note.count()) === 0, "a storyteller behind an API shares no card");
    } finally {
      await api.patch(`${base}/api/admin/settings`, {
        data: {
          text: { provider: kept.text.provider ?? "", customBaseUrl: kept.text.customBaseUrl ?? "", customModel: kept.text.customModel ?? "" },
          images: {
            defaultBackend: kept.images.defaultBackend ?? "",
            comfyUrl: kept.images.comfyUrl ?? "",
            comfyWorkflowPreset: kept.images.comfyWorkflowPreset || "checkpoint",
            comfyCheckpoint: kept.images.comfyCheckpoint ?? "",
          },
        },
      });
      comfy.close();
    }
  },
};

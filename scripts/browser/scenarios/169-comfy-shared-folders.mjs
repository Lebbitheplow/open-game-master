// A ComfyUI whose diffusion_models folder also reads models/checkpoints
// (extra_model_paths.yaml, or one shared model folder) lists every
// checkpoint under both loaders. Admin > Images took them all for bare
// diffusion models and offered none ("No checkpoints reported by ComfyUI"),
// found Anima only under its first release's name, and on an 8 GB card
// hid every measured model, SDXL and Anima among them, as unable to paint
// there. The ComfyUI here is a fake one serving such a machine's lists.
import http from "node:http";
import { check, eventually, freePort, untilStill } from "../lib.mjs";

const SHARED = [
  "7th_anime_v3_C.ckpt",
  "Anima-2.9B-preview-v1.safetensors",
  "Anima-2.9B-v1.1-Qwen06B-stripped.safetensors",
  "illumiyumeXL_v35VPred.safetensors",
  "waiIllustriousSDXL_v160.safetensors",
];

function fakeComfy(port) {
  const list = (node, input, names) => ({ [node]: { input: { required: { [input]: [names] } } } });
  const routes = {
    "/system_stats": {
      system: { comfyui_version: "0.49.1", pytorch_version: "2.9.0+cu128", ram_total: 32 * 1024 ** 3 },
      devices: [{ name: "cuda:0 NVIDIA GeForce RTX 3070 Ti : cudaMallocAsync", vram_total: 8 * 1024 ** 3 }],
    },
    "/object_info/CheckpointLoaderSimple": list("CheckpointLoaderSimple", "ckpt_name", SHARED),
    "/object_info/UNETLoader": list("UNETLoader", "unet_name", SHARED),
    "/object_info/CLIPLoader": list("CLIPLoader", "clip_name", ["qwen_3_06b_base.safetensors"]),
    "/object_info/VAELoader": list("VAELoader", "vae_name", ["qwen_image_vae.safetensors"]),
    "/object_info/LoraLoaderModelOnly": list("LoraLoaderModelOnly", "lora_name", []),
  };
  const server = http.createServer((req, res) => {
    const body = routes[new URL(req.url ?? "/", "http://x").pathname];
    if (!body) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ close: () => server.close() })));
}

export default {
  name: "comfy-shared-folders",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base } = t;
    const port = await freePort();
    const comfy = await fakeComfy(port);
    const before = await (await api.get(`${base}/api/admin/settings`)).json().catch(() => ({}));
    const kept = before?.images ?? {};
    try {
      const saved = await api.patch(`${base}/api/admin/settings`, {
        data: { images: { defaultBackend: "comfyui", comfyUrl: `http://127.0.0.1:${port}`, comfyWorkflowPreset: "checkpoint", comfyCheckpoint: "" } },
      });
      check(saved.ok(), `pointing Images at the fake ComfyUI answered ${saved.status()}`);

      await t.open("/admin");
      const section = page.locator(`${root}#admin-images`).first();
      await eventually(async () => /Installed checkpoints from ComfyUI\./.test(await section.innerText()), {
        timeoutMs: 30_000,
        label: "the checkpoints a shared-folder ComfyUI lists",
      });
      const text = async () => (await section.innerText()).replace(/\s+/g, " ");
      check(!/No checkpoints reported by ComfyUI/.test(await text()), "the picker is not told there are no checkpoints");

      // Both installed models are counted and listed without "Show them".
      const catalog = section.locator("details").filter({ hasText: "Image models for this machine" }).first();
      await catalog.locator("summary").first().scrollIntoViewIfNeeded();
      check(/2 installed/.test(await catalog.locator("summary").first().innerText()), "SDXL and Anima count as installed");
      await t.tap(catalog.locator("summary").first());
      await eventually(async () => (await catalog.getAttribute("open")) !== null, { label: "the model list open" });
      const listed = (await catalog.innerText()).replace(/\s+/g, " ");
      check(/Stable Diffusion XL/.test(listed) && /Anima/.test(listed), "SDXL and Anima are listed on an 8 GB card");
      check(/more than this GPU has/.test(listed), "a model bigger than the card still says so");
      await untilStill(page);
      await t.shot("catalog");

      // The picker offers the checkpoints and Anima, and not Anima's
      // weights as a checkpoint.
      const picker = section.locator('[role="group"][aria-label="Image model"] button.kit-select').first();
      await picker.scrollIntoViewIfNeeded();
      await t.tap(picker);
      const menu = page.getByRole("menu").locator("visible=true").first();
      await eventually(() => menu.count(), { label: "the Image model menu" });
      const offered = (await menu.innerText()).replace(/\s+/g, " ");
      for (const name of ["illumiyumeXL_v35VPred.safetensors", "waiIllustriousSDXL_v160.safetensors", "7th_anime_v3_C.ckpt", "Anima"]) {
        check(offered.includes(name), `the picker offers ${name}`);
      }
      check(!offered.includes("Anima-2.9B"), "Anima's weights are not offered as a checkpoint");
      await untilStill(page);
      await t.shot("picker");
      await page.keyboard.press("Escape");
    } finally {
      await api.patch(`${base}/api/admin/settings`, {
        data: {
          images: {
            defaultBackend: kept.defaultBackend ?? "",
            comfyUrl: kept.comfyUrl ?? "",
            comfyWorkflowPreset: kept.comfyWorkflowPreset || "checkpoint",
            comfyCheckpoint: kept.comfyCheckpoint ?? "",
          },
        },
      });
      comfy.close();
    }
  },
};

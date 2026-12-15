// A workshop species' own faces (issue 1375), from the Workshop to the
// builder, on desktop and phone, on the website and in the app's own screens:
//
//   - in Homebrew, a species' Faces section shows its three looks; a face
//     uploaded through the square crop is kept at once, and shows on its
//     tile and as the species' thumbnail on the shelf; Paint is offered only
//     where the server has an image model, and says so where it has none;
//     every control is a finger's size on a phone, named, and clean under
//     axe; day and night;
//   - the character builder's card for the species shows that face, not the
//     plate its name's family would draw;
//   - a hero of the species with no portrait reaches it through the face
//     route, which answers with the picture.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { axeViolations, check, currentStep, eventually, untilStill, upTo } from "../lib.mjs";

const MIN = 39.5;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
// Any square picture will do: one of the shipped species plates.
const PICTURE = path.join(ROOT, "public", "assets", "placeholders", "character-race", "elf-feminine.webp");

async function smallTargets(scope) {
  return scope.evaluate((root, min) => {
    const found = [];
    for (const control of root.querySelectorAll('button, [role="button"]')) {
      if (!(control instanceof HTMLElement) || !control.offsetWidth || !control.offsetHeight) continue;
      if (control.offsetHeight >= min && control.offsetWidth >= min) continue;
      found.push(`${control.getAttribute("aria-label") || control.textContent?.trim().slice(0, 40) || control.tagName} ${control.offsetWidth}x${control.offsetHeight}`);
    }
    return found;
  }, MIN);
}

const visible = (page, root, text) => page.locator(`${root}button`).filter({ hasText: text }).locator("visible=true");
// The address a picture asked for: the apps swap it for an object URL and
// keep the asked one beside it.
const asked = (img) => img.evaluate((element) => element.getAttribute("data-odm-src") ?? element.getAttribute("src") ?? "");

export default {
  name: "species-faces",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const tag = `${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-3)}`;
    const species = `Vhal'Thir ${tag}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Faces ${tag}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    let entryId = null;
    const day = async (on) => {
      await page.evaluate((light) => {
        document.documentElement.dataset.theme = light ? "light" : "dark";
      }, on);
      await untilStill(page);
    };
    try {
      const brewed = await api.post(`${base}/api/homebrew`, {
        data: { kind: "race", name: species, data: { desc: "Elves who walked back out of the grave.", size: "Medium", speed: { walk: 30 }, traits: "" } },
      });
      check(brewed.ok(), `the species was kept (${brewed.status()})`);
      entryId = (await brewed.json()).entry.id;

      // ---- the editor ----
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: /^Species/ }));
      const row = page.locator(`${root}ul button`, { hasText: species }).locator("visible=true").first();
      await eventually(() => row.isVisible(), { timeoutMs: 15_000, label: "the species in the list" });
      await t.tap(row);
      const editor = page.getByRole("dialog").last();
      const faces = editor.locator('section[aria-labelledby="species-pictures-title"]');
      await eventually(() => faces.isVisible(), { timeoutMs: 20_000, label: "the Faces section" });
      check((await faces.locator("[data-look]").count()) === 3, "three looks");

      // Paint where there is an image model, a word where there is none.
      const paints = await faces.getByRole("button", { name: /^Paint a / }).count();
      const hint = await faces.getByText(/Painting faces needs an image model/).count();
      check(paints === 3 ? hint === 0 : paints === 0 && hint === 1, `Paint (${paints}) and its hint (${hint}) agree`);

      await t.tap(faces.getByRole("button", { name: "Upload a feminine face" }).last());
      const crop = page.getByRole("dialog", { name: /feminine face/i });
      await eventually(() => crop.isVisible(), { timeoutMs: 10_000, label: "the crop dialog" });
      await crop.locator('input[type="file"]').setInputFiles(PICTURE);
      const save = crop.getByRole("button", { name: /^\s*Save\s*$/ });
      await eventually(() => save.isEnabled(), { timeoutMs: 15_000, label: "the crop's Save" });
      await t.tap(save);
      const tile = faces.locator('[data-look="feminine"] img');
      await eventually(() => tile.count(), { timeoutMs: 20_000, label: "the feminine face on its tile" });
      const kept = await eventually(
        async () => {
          const body = await (await api.get(`${base}/api/homebrew/${entryId}/pictures`)).json().catch(() => null);
          return body?.pictures?.feminine ?? null;
        },
        { timeoutMs: 15_000, label: "the face kept without a Save" },
      );
      check(/^\/uploads\//.test(kept), `the face is an upload (${kept})`);
      check((await faces.getByRole("button", { name: "Take away the feminine face" }).count()) === 1, "a kept face can be taken away");

      if (t.touch) {
        const small = await smallTargets(faces.locator("ul"));
        check(!small.length, `the faces' controls are a finger's size: ${small.join("; ")}`);
      }
      const violations = await axeViolations(page, `${root}[role="dialog"] section[aria-labelledby="species-pictures-title"]`.trim());
      const serious = violations.filter((violation) => ["serious", "critical"].includes(violation.impact));
      check(!serious.length, `the Faces section passes axe: ${serious.map((violation) => violation.id).join(", ")}`);
      await faces.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await untilStill(page);
      await t.shot("faces-night");
      await day(true);
      await t.shot("faces-day");
      await day(false);

      for (let attempt = 0; attempt < 3 && (await page.getByRole("dialog").count()); attempt += 1) {
        await page.keyboard.press("Escape");
        await upTo(async () => (await page.getByRole("dialog").count()) === 0, 300);
      }
      const thumb = page.locator(`${root}ul button`, { hasText: species }).locator("img").locator("visible=true").first();
      await eventually(() => thumb.count(), { timeoutMs: 15_000, label: "the face as the shelf's thumbnail" });
      check((await asked(thumb)).startsWith(kept), "the shelf shows the species' own face");

      // ---- the face route: a hero of the species with no portrait ----
      const face = await api.get(`${base}/api/homebrew/${entryId}/face?look=feminine&class=wizard`, { maxRedirects: 0 });
      check(face.status() === 302, `the face route redirects (${face.status()})`);
      check((face.headers().location ?? "").startsWith(kept), `to the species' face (${face.headers().location})`);

      // The page's own fetch, as a token's picture is fetched: the website's
      // cookie, or in the apps the shell's token through the redirect.
      const fetched = await page.evaluate(async (address) => {
        const answer = await fetch(address);
        return { ok: answer.ok, type: answer.headers.get("content-type") ?? "", bytes: (await answer.arrayBuffer()).byteLength };
      }, `/api/homebrew/${entryId}/face?look=feminine&class=wizard`);
      check(fetched.ok && /^image\//.test(fetched.type) && fetched.bytes > 0, `the face reaches the page as a picture (${JSON.stringify(fetched)})`);

      // ---- the builder's card ----
      await t.open("/characters/new");
      const startFresh = visible(page, root, /^Start fresh$/);
      if (await startFresh.count()) await t.tap(startFresh.first());
      const fighter = page.locator(`${root}section[data-active] .creator-card`).filter({ hasText: /^\s*Fighter/ }).locator("visible=true").first();
      await eventually(() => fighter.count(), { timeoutMs: 30_000, label: "the fighter card" });
      await t.tap(fighter);
      const fill = page.locator(`${root}section[data-active] [data-quick-fill]`).locator("visible=true");
      await eventually(() => fill.count(), { timeoutMs: 10_000, label: "Fill what's left" });
      await t.tap(fill.first());
      await eventually(() => page.locator(`${root}[data-quick-readback]`).count(), { timeoutMs: 20_000, label: "the read-back" });
      await t.tap(visible(page, root, /^Keep them$/).first());
      const ancestry = page.locator(`${root}button[aria-label^="Go to step 2:"]`).locator("visible=true");
      await eventually(async () => (await ancestry.count()) && ancestry.first().isEnabled(), { timeoutMs: 15_000, label: "the Ancestry diamond" });
      await t.tap(ancestry.first());
      await eventually(async () => /^Step 2:/.test(await currentStep(page, root)), { timeoutMs: 10_000, label: "the Ancestry step" });
      const step = page.locator(`${root}section[data-active]`);
      await step.getByRole("searchbox", { name: "Search lineages" }).or(step.locator('input[aria-label="Search lineages"]')).first().fill(species);
      const card = step.locator(".creator-card").filter({ hasText: species }).locator("visible=true").first();
      await eventually(() => card.count(), { timeoutMs: 20_000, label: "the species' card" });
      const art = card.locator("img").first();
      await eventually(async () => (await asked(art)).startsWith(kept), { timeoutMs: 15_000, label: "the card shows the species' face, not the elf's plate" });
      await card.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await untilStill(page);
      await t.shot("builder-night");
      await day(true);
      await t.shot("builder-day");
      await day(false);
    } finally {
      if (entryId) await api.delete(`${base}/api/homebrew/${entryId}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

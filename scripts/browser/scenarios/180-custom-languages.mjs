// A language made in the workshop (issue #1609), from its form to a
// character's pick, on desktop and phone, on the website and in the app's
// screens:
//
//   - in Homebrew, Languages is one of the kinds; its form asks who speaks it
//     and how it sounds, holds a name with a comma back and says why, and
//     keeps the rest; clean under axe by day and night;
//   - a species' Known languages offers it beside the published ones;
//   - in the character builder a Human's free language offers it, and once it
//     is picked says who speaks it.
import { axeViolations, check, currentStep, eventually, laidOutBox, untilStill } from "../lib.mjs";

const visible = (page, root, text) => page.locator(`${root}button`).filter({ hasText: text }).locator("visible=true");

async function themed(t, scope, name) {
  const { page } = t;
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await untilStill(page);
    const serious = (await axeViolations(page, scope)).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
    check(!serious.length, `axe finds nothing serious on the ${name} by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
    await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
}

export default {
  name: "custom-languages",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api, viewport } = t;
    const stamp = `${viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const language = `Reedspeech ${stamp}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-homebrew", version: 1, how: "ended" }] } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Tongues ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const mine = async () => ((await (await api.get(`${base}/api/homebrew`)).json()).entries ?? []).filter((entry) => entry.kind === "language" && entry.name.includes(stamp));
    try {
      // ---- the form ----
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      const kind = kinds.getByRole("radio", { name: /^Languages/ });
      await eventually(() => kind.count(), { timeoutMs: 10_000, label: "Languages among the kinds" });
      await t.tap(kind);
      const fresh = page.locator(`${root}[data-tour="homebrew-new"]`).locator("visible=true").first();
      await eventually(async () => /New language/.test(await fresh.innerText()), { timeoutMs: 10_000, label: "New language" });
      await t.tap(fresh);
      const editor = page.getByRole("dialog").last();
      const speakers = editor.getByLabel("Who speaks it");
      const sound = editor.getByLabel("How it sounds");
      await eventually(() => speakers.isVisible(), { timeoutMs: 20_000, label: "the language form" });
      await untilStill(page);
      await t.shot("form-default");
      const name = editor.getByLabel("Name", { exact: true });
      check((await name.getAttribute("maxlength")) === "40", "the name takes the letters a sheet keeps");
      for (const field of viewport === "phone" ? [name, speakers, sound] : []) {
        const box = await laidOutBox(field);
        check(box && box.height >= 39.5, `a field is a finger's size (${box?.height}px)`);
      }
      await name.fill(`Reed, ${stamp}`);
      const save = editor.locator('[data-tour="homebrew-save"]');
      await eventually(async () => /cannot hold a comma/.test(await editor.innerText()), { timeoutMs: 10_000, label: "why a comma is refused" });
      check(await save.isDisabled(), "a name a stat block could not list is not saved");
      await t.shot("form-refused");
      await name.fill(language);
      await speakers.fill("River traders, ferry folk");
      await sound.fill('Soft and rolling: "sela" (water)');
      await themed(t, '[role="dialog"]', "form");
      await t.tap(save);
      await eventually(async () => (await mine())[0]?.data?.speakers === "River traders, ferry folk", { timeoutMs: 20_000, label: "the language kept" });
      // The saved entry's own form: closed before it lands, the save opens it again.
      await eventually(() => editor.getByRole("button", { name: "Forget it" }).count(), { timeoutMs: 10_000, label: "the kept language's form" });

      // ---- a species' languages ----
      await page.keyboard.press("Escape").catch(() => {});
      await eventually(async () => (await page.getByRole("dialog").count()) === 0, { timeoutMs: 10_000, label: "the editor closed" });
      await t.tap(kinds.getByRole("radio", { name: /^Species/ }));
      await eventually(async () => /New species/.test(await fresh.innerText()), { timeoutMs: 10_000, label: "New species" });
      await t.tap(fresh);
      const species = page.getByRole("dialog").last();
      const add = species.getByLabel("Add a language", { exact: true }).first();
      await eventually(() => add.count(), { timeoutMs: 20_000, label: "the species' languages" });
      await eventually(async () => (await add.locator("option").allTextContents()).includes(language), { timeoutMs: 10_000, label: "the language among a species' languages" });
      await add.scrollIntoViewIfNeeded();
      await add.selectOption(language);
      await eventually(async () => (await species.getByText(language, { exact: true }).count()) > 0, { timeoutMs: 10_000, label: "the species speaking it" });
      await untilStill(page);
      await t.shot("species-pick");

      // ---- the character builder ----
      await t.open("/characters/new");
      const startFresh = visible(page, root, /^Start fresh$/);
      if (await startFresh.count()) await t.tap(startFresh.first());
      const fighter = page.locator(`${root}section[data-active] .creator-card`).filter({ hasText: /^\s*Fighter/ }).locator("visible=true").first();
      await eventually(() => fighter.count(), { timeoutMs: 30_000, label: "the fighter card" });
      await t.tap(fighter);
      // Everything else filled, so the next step can be reached.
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
      const human = step.locator(".creator-card").filter({ hasText: /^\s*Human/ }).locator("visible=true").first();
      await eventually(() => human.count(), { timeoutMs: 20_000, label: "the Human card" });
      await t.tap(human);
      const pick = step.getByRole("button", { name: /^Bonus language 1/ }).locator("visible=true").first();
      await eventually(() => pick.count(), { timeoutMs: 10_000, label: "the free language" });
      await pick.scrollIntoViewIfNeeded();
      await t.tap(pick);
      const offered = page.getByRole("menuitemradio", { name: language }).locator("visible=true").first();
      await eventually(() => offered.count(), { timeoutMs: 10_000, label: "the language in the builder" });
      await t.tap(offered);
      const note = step.locator('[data-testid="own-languages"]').locator("visible=true").first();
      await eventually(async () => /spoken by River traders, ferry folk/.test(await note.innerText()), { timeoutMs: 10_000, label: "who speaks it, under the pick" });
      await note.scrollIntoViewIfNeeded();
      await themed(t, `${root}[data-testid="own-languages"]`, "builder-pick");
    } finally {
      for (const entry of await mine().catch(() => [])) await api.delete(`${base}/api/homebrew/${entry.id}`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

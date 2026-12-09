// The numbers on the 3D dice could not be read: the default gold sat on a
// white face (1.8 to 1), the trays lit white as grey, and the library's
// outline was a 5px hairline. Now numbers too close to their face get an
// outline, drawn thick, under a brighter light (src/lib/dice/dice-look.ts,
// src/lib/dice/dice-number-outline.ts). This scenario opens the account
// page's dice editor on the default look and reads what a player meets:
// the outline switch off, the note that these numbers are outlined anyway,
// and the preset swatch ringed in black. A browser with WebGL also builds
// the preview, for the screenshot.
//
// ODM_DICE_SHOTS=1 keeps a screenshot of the editor, with its preview.
import { check, eventually, sleep } from "../lib.mjs";

const NOTE = "These numbers get an outline anyway, so they can be read.";
const SET_ASIDE = "This outline is too close to the number colour to see, so the dice leave it out.";

export default {
  name: "dice-number-contrast",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root } = t;
    const plant = () => window.localStorage.removeItem("odm:diceLook");
    await page.context().addInitScript(plant);
    if (t.app) await page.evaluate(plant);
    await t.open("/settings");
    const customize = page.locator(`${root}button[aria-expanded]`).filter({ hasText: /^Customize$/ }).locator("visible=true").first();
    await eventually(() => customize.count(), { timeoutMs: 30_000, label: "the dice Customize button" });
    await customize.scrollIntoViewIfNeeded();
    await t.tap(customize);

    const outlineSwitch = page.getByRole("switch", { name: "Outline the numbers" }).locator("visible=true").first();
    await eventually(() => outlineSwitch.count(), { label: "the outline switch" });
    check((await outlineSwitch.getAttribute("aria-checked")) === "false", "the default look chooses no outline");
    const note = page.getByText(NOTE).locator("visible=true");
    await eventually(() => note.count(), { label: "the note that the default's numbers are outlined anyway" });

    const radiant = page.getByRole("button", { name: "Radiant dice" }).locator("visible=true").first();
    const ring = await radiant.locator("span").first().evaluate((node) => getComputedStyle(node).boxShadow);
    check(/rgb\(0, 0, 0\)/.test(ring), `the Radiant swatch is ringed in black like its dice (${ring})`);

    // Ivory's black numbers stand out on their own: no note.
    await t.tap(page.getByRole("button", { name: "Ivory dice" }).locator("visible=true").first());
    await eventually(async () => (await note.count()) === 0, { label: "the note gone for Ivory" });
    await t.tap(radiant);
    await eventually(() => note.count(), { label: "the note back for Radiant" });

    // Switched on, an outline colour too close to the gold is set aside by
    // the tray: the editor says so instead of the picker looking broken.
    await t.tap(outlineSwitch);
    const picker = page.getByLabel("Outline colour").locator("visible=true").first();
    await eventually(() => picker.count(), { label: "the outline colour picker" });
    await picker.fill("#ffe0a0");
    const setAside = page.getByText(SET_ASIDE).locator("visible=true");
    await eventually(() => setAside.count(), { label: "the note that a pale outline round gold is left out" });
    await picker.fill("#000000");
    await eventually(async () => (await setAside.count()) === 0, { label: "no note for a black outline" });
    await t.tap(radiant);
    await eventually(() => note.count(), { label: "the note back for Radiant after the outline check" });

    const webgl = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
    });
    if (!webgl) {
      console.log("[dice-number-contrast] no WebGL in this browser: the preview tray is not built here");
    } else {
      const preview = page.locator(`${root}[id^="dice-look-preview-"] canvas`).locator("visible=true").first();
      await eventually(() => preview.count(), { timeoutMs: 30_000, label: "the 3D preview" });
      await preview.scrollIntoViewIfNeeded();
      await sleep(4_000);
    }
    if (process.env.ODM_DICE_SHOTS) {
      await t.shot("dice-radiant");
      await t.tap(page.getByRole("button", { name: "Fire dice" }).locator("visible=true").first());
      await sleep(webgl ? 5_000 : 0);
      await t.shot("dice-fire");
      await t.tap(radiant);
      await eventually(() => note.count(), { label: "the note back for the shot" });
      await sleep(webgl ? 5_000 : 0);
      await note.first().scrollIntoViewIfNeeded();
      await t.shot("outline-note");
    }
  },
};

// The Bonds table has a GM and an NPC. Cast both from one saved mix,
// without ever needing a speech model or sending a line to one.
import { axeViolations, check, eventually, openPanelTab, openSettingsGroup, untilStill } from "../lib.mjs";

const voiceMixer = {
  name: "voice-mixer",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, ids, base, viewport } = t;
    const id = ids.bondTables[viewport].id;
    const url = base + "/api/campaigns/" + id;
    const settings = async () => (await (await api.get(url)).json()).campaign.gameSettings;
    const cast = async () => (await (await api.get(url + "/voices")).json()).roster.find((v) => v.name === "Mira Vell");
    const before = await settings();
    const npc = await cast();
    check(npc?.kind === "npc", "Mira is in the cast");
    const set = async (data) => check((await api.patch(url + "/settings", { data })).ok(), "the GM can set narration");
    const btn = (name) => page.getByRole("button", { name, exact: typeof name === "string" }).locator("visible=true").first();
    const item = (name) => page.getByRole("menuitemradio", { name }).first();
    const dialog = page.getByRole("dialog", { name: "Voice mixer" });
    const openMixer = async () => {
      await t.tap(item(/^Mix voices/));
      await dialog.waitFor({ state: "visible", timeout: 8000 });
      await untilStill(page);
    };
    try {
      await set({ ttsEnabled: true, ttsVoice: "af_heart", genre: "horror" });
      await t.open("/campaigns/" + id);
      await openPanelTab(t, "settings");
      await openSettingsGroup(t, "narration");
      const narrator = page.locator(root + '[aria-label="Narration voice"]:visible').first();
      await narrator.scrollIntoViewIfNeeded();
      await t.shot("picker");
      await narrator.press("Enter");
      await item(/Androgynous blend/).waitFor();
      check(await page.getByText("Recommended for Horror", { exact: true }).count(), "the menu follows the genre");
      await untilStill(page);
      await t.shot("picks");
      await openMixer();
      const slider = dialog.getByRole("slider");
      const right = await btn("Second voice").innerText();
      const formula = "af_nicole(63)+" + (right.trim() === "Onyx" ? "am_onyx" : "bm_george") + "(37)";
      check((await slider.inputValue()) === "40", "the Horror pairing starts at 60/40");
      for (const theme of ["dark", "light"]) {
        await page.evaluate((v) => { document.documentElement.dataset.theme = v; }, theme);
        await untilStill(page);
        const found = await axeViolations(page, '[role="dialog"][data-state="open"]');
        await t.shot("mixer-" + theme);
        check(!found.length, "axe on mixer: " + JSON.stringify(found).slice(0, 800));
        check(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), "the mixer fits the screen");
      }
      await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
      for (let i = 0; i < 3; i++) await slider.press("ArrowLeft");
      await dialog.getByRole("textbox").fill("Ferry at dusk");
      await t.tap(btn("Save favourite"));
      await dialog.getByText(/Saved on this device as/).waitFor();
      await t.tap(btn("Cancel"));
      check((await settings()).ttsVoice === "af_heart", "saving and cancelling left narration untouched");
      await t.tap(narrator);
      await openMixer();
      await t.tap(btn("Saved mixes"));
      await t.tap(item(/^Ferry at dusk/));
      check((await slider.inputValue()) === "37", "loading a favourite restores the balance");
      await t.tap(btn("Use mix"));
      await eventually(async () => (await settings()).ttsVoice === formula, { label: "the narrator mix is saved" });

      await t.tap(btn(/^Character voices/));
      await t.tap(btn("Voice for Mira Vell"));
      await openMixer();
      await t.tap(btn("Saved mixes"));
      await t.tap(item(/^Ferry at dusk/));
      await untilStill(page);
      await t.shot("npc");
      await t.tap(btn("Use mix"));
      await eventually(async () => (await cast()).voice?.voiceId === formula, { label: "Mira has the same mix" });
      await t.tap(btn("Voice for Mira Vell"));
      await openMixer();
      check((await slider.inputValue()) === "37", "an assigned mix can be edited");
      await t.tap(btn("Remove Ferry at dusk from favourites"));
      await t.tap(btn("Cancel"));
      check((await cast()).voice.voiceId === formula, "removing a favourite leaves the assigned voice intact");
      await t.tap(btn("Voice for Mira Vell"));
      await t.tap(item(/Androgynous blend/));
      const preset = formula.replace("(63)", "(60)").replace("(37)", "(40)");
      await eventually(async () => (await cast()).voice?.voiceId === preset, { label: "the NPC can use the genre pick directly" });
      await t.tap(btn("Voice for Mira Vell"));
      await openMixer();
      await t.tap(btn("First voice"));
      await t.tap(item(/^Emma/));
      await t.tap(btn("Second voice"));
      await t.tap(item(/^Fable/));
      await t.tap(btn("Use mix"));
      await eventually(async () => (await cast()).voice?.voiceId === "bf_emma(60)+bm_fable(40)", { label: "both source voices can change" });
      check((await settings()).ttsVoice === formula, "recasting Mira leaves the narrator alone");
    } finally {
      await set({ ttsEnabled: before.ttsEnabled, ttsVoice: before.ttsVoice, genre: before.genre });
      await api.put(url + "/voices", { data: { key: npc.key, voice: npc.voice } });
    }
  },
};

export default voiceMixer;

// Full arc run 2026-12-28, #8 and #87: a night asked for "until first light"
// ended at midnight, and torches left the packs with no word of it. The
// console's Rest takes the hour a rest ends: the field is labelled, blank by
// default, a finger's height on a phone and legible by day and by night. Sent
// from eight in the evening, the party waits in camp, the clock reads sunrise
// and the table reads both. Then four hours in an unlit crypt: the table reads
// which light was lit and which burned out. The seed's Clock Table, one per
// viewport.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "rest-until",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.clockTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const invoke = async (name, args) => {
      const response = await api.post(`${campaign}/dm/invoke`, { data: { name, args } });
      check(response.ok(), `${name} answered ${response.status()}: ${await response.text()}`);
      return response.json();
    };
    const clock = async () => {
      const response = await api.get(`${campaign}/dm/clock`);
      check(response.ok(), `the clock answered ${response.status()}`);
      return (await response.json()).reads;
    };
    const bothThemes = async (name) => {
      await untilStill(page);
      await t.shot(name);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot(`${name}-day`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
    };
    // The rest by the fire and its card cover the table until they are sent away.
    const dismiss = async () => {
      const over = page.getByText(/to return to the table/).locator("visible=true").first();
      await eventually(() => over.count(), { timeoutMs: 8_000, label: "the rest's moment" }).catch(() => undefined);
      for (let tries = 0; tries < 4 && (await over.count()); tries += 1) {
        await page.keyboard.press("Escape");
        await untilStill(page);
      }
    };

    const patched = await api.patch(`${campaign}/sheets/${table.hero}`, {
      data: { currentHp: 5, deathSaves: null, equipment: [{ name: "Torch", qty: 5 }], reason: "Patched up by the fire" },
    });
    check(patched.ok(), `the correction answered ${patched.status()}: ${await patched.text()}`);
    // Two days on, so no earlier rest is in the way, and eight in the evening.
    await invoke("pass_time", { amount: 2, unit: "days", reason: "two days on the moor" });
    await invoke("pass_time", { until: "20:00", reason: "until the evening" });

    await t.open(`/campaigns/${table.id}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    await openPanelTab(t, "dm");
    const tab = page.locator(`${root}[data-tour="dm-console-tabs"] button`).filter({ hasText: /^party$/i }).locator("visible=true").first();
    await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the console's Party tab" });
    await t.tap(tab);
    const open = page.getByRole("button", { name: /^Rest\b/ }).locator("visible=true").first();
    await eventually(() => open.count(), { label: "the console's Rest" });
    await t.tap(open);
    await untilStill(page);
    const until = page.getByLabel("Rest until").locator("visible=true").first();
    await eventually(() => until.count(), { label: "the Rest until field, labelled" });
    check((await until.inputValue()) === "", "Rest until starts blank: they rest now");
    if (viewport === "phone") {
      const box = await until.boundingBox();
      check(Boolean(box && box.height >= 39.5), `Rest until is a target a finger can reach (${box?.height}px)`);
    }
    await t.tap(page.getByRole("button", { name: "Rest", exact: true }).locator("visible=true").last());
    const long = page.getByRole("menuitemradio", { name: "Long rest" }).locator("visible=true").first();
    await eventually(() => long.count(), { label: "Long rest under Rest" });
    await t.tap(long);
    await until.fill("first light");
    await until.scrollIntoViewIfNeeded();
    await bothThemes("until");

    const answered = page.waitForResponse((response) => response.url().endsWith(`/api/campaigns/${table.id}/dm/invoke`) && response.request().method() === "POST");
    await t.tap(page.getByRole("button", { name: "Run", exact: true }).locator("visible=true").first());
    const body = await (await answered).text();
    check(!/"error"/.test(body), `the rest was refused: ${body.slice(0, 400)}`);
    check(/\(0[4-8]:\d\d\)/.test(await clock()), `the night ended at ${await clock()}, not at first light`);
    await dismiss();

    await t.open(`/campaigns/${table.id}`);
    const camp = page.getByText(/The party takes a long rest \(8 hours\) after \d+ hours?( \d+ minutes)? in camp/).locator("visible=true").first();
    await eventually(() => camp.count(), { timeoutMs: 30_000, label: "the table reading the wait in camp" });

    await invoke("move_party", { name: "The Bone Hall", scene: "crypt", layout: "A vaulted crypt with no light of its own." });
    await invoke("pass_time", { amount: 4, unit: "hours", reason: "searching the crypt" });
    const lights = page.getByText(/^(Lit in the dark|Burned out): .*Torch/).locator("visible=true").first();
    await eventually(() => lights.count(), { timeoutMs: 30_000, label: "the table reading what burned" });
    // The new day's title passes over the table first.
    const dawn = page.getByText("Dawn", { exact: true }).locator("visible=true");
    await eventually(() => dawn.count(), { timeoutMs: 6_000, label: "the day's title" }).catch(() => undefined);
    await eventually(async () => !(await dawn.count()), { timeoutMs: 20_000, label: "the day's title gone" });
    await camp.scrollIntoViewIfNeeded();
    await bothThemes("lines");
  },
};

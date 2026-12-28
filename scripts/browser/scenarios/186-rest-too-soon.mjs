// Arc run 2026-12-26, #27 and #28: a long rest taken too soon after the last
// used to give nothing and say only "No benefit", and "wait until 11 at
// night" had no control. At a person's table (the seed's Clock Table, one per
// viewport) the GM rests the party twice running: the table reads that the
// hours count as a short rest and from which hour a long rest will count.
// The console's Time passes then takes a clock time to wait until: the field
// is labelled, a finger can reach it on a phone, and the clock reads that
// hour once the call is sent.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const scenario = {
  name: "rest-too-soon",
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
    // The seed leaves the hero dying on the road: on their feet for this one.
    const patched = await api.patch(`${campaign}/sheets/${table.hero}`, { data: { currentHp: 5, deathSaves: null, reason: "Patched up by the fire" } });
    check(patched.ok(), `the correction answered ${patched.status()}: ${await patched.text()}`);

    await t.open(`/campaigns/${table.id}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });

    // The rest by the fire and its card cover the table until they are sent away.
    const dismiss = async () => {
      const over = page.getByText(/to return to the table/).locator("visible=true").first();
      await eventually(() => over.count(), { timeoutMs: 8_000, label: "the rest's moment" }).catch(() => undefined);
      for (let tries = 0; tries < 4 && (await over.count()); tries += 1) {
        await page.keyboard.press("Escape");
        await untilStill(page);
      }
    };
    await invoke("take_rest", { kind: "long", reason: "a night by the road" });
    await dismiss();
    await invoke("take_rest", { kind: "long", reason: "and straight back to the bedrolls" });
    await dismiss();
    const told = page.getByText(/Too soon for another long rest for .*\(one in 24 hours\): the hours count as a short rest for them\. A long rest begun (from now on|at \d\d:\d\d( tomorrow)? or later) will count\./).locator("visible=true").first();
    await eventually(() => told.count(), { timeoutMs: 30_000, label: "the table reading that the rest came too soon" });
    await told.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("too-soon");
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    await t.shot("too-soon-day");
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

    // The console's Time passes: an amount, or a clock time to wait until.
    await openPanelTab(t, "dm");
    const tab = page.locator(`${root}[data-tour="dm-console-tabs"] button`).filter({ hasText: /^world$/i }).locator("visible=true").first();
    await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the console's World tab" });
    await t.tap(tab);
    const open = page.getByRole("button", { name: /^Time passes\b/ }).locator("visible=true").first();
    await eventually(() => open.count(), { label: "the console's Time passes" });
    await t.tap(open);
    await untilStill(page);
    const until = page.getByLabel("Or until").locator("visible=true").first();
    await eventually(() => until.count(), { label: "the Or until field, labelled" });
    await until.fill("23:00");
    if (viewport === "phone") {
      const box = await until.boundingBox();
      check(Boolean(box && box.height >= 39.5), `Or until is a target a finger can reach (${box?.height}px)`);
    }
    await t.shot("until");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    await t.shot("until-day");
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

    await invoke("pass_time", { until: "23:00", reason: "waiting for the night" });
    await eventually(async () => /\(23:00\)/.test(await clock()), { label: "the clock at eleven at night" });
  },
};

export default scenario;

// The sanctuary (src/app/sanctuary): the lead's hound and horse (seeded in
// seed.mjs) stand in the painted vale and in the list below it. Opening the
// hound brings it close: Pet answers in words the live region reads out, the
// bond's meter is named, every action is a finger's height on a phone, and
// the page and the stage pass axe by night and by day. On a host from before
// the sanctuary (no `features`), the home menu offers no way in, on the
// website only: the app keeps one page and its capabilities for 30 seconds.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const serious = (list) => list.filter((violation) => violation.impact === "serious" || violation.impact === "critical");

export default {
  name: "sanctuary",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, viewport } = t;
    await t.open("/sanctuary");
    const hound = page.locator(`${root}.sanc-vale .sanc-resident-button`, { hasText: "Bramble" });
    await eventually(() => hound.count(), { timeoutMs: 30_000, label: "Bramble in the vale" });
    check((await page.locator(`${root}.sanc-card`, { hasText: "Juniper" }).count()) === 1, "Juniper the horse is in the list");
    await untilStill(page);
    const page1 = serious(await axeViolations(page, `${root}main`));
    check(!page1.length, `the sanctuary passes axe (${page1.map((violation) => violation.id).join(", ")})`);
    await t.shot("vale");

    await t.tap(page.locator(`${root}.sanc-card`, { hasText: "Bramble" }).first());
    const stage = page.locator(`${root}[role="dialog"]`).last();
    await eventually(() => stage.locator(".sanc-creature").count(), { timeoutMs: 15_000, label: "the stage" });
    const pet = stage.getByRole("button", { name: "Pet Bramble" }).last();
    await t.tap(pet);
    await eventually(async () => /Bramble/.test(await stage.locator(".sanc-line").innerText()), { label: "Bramble's answer in the live region" });
    check((await stage.locator('[role="progressbar"]').getAttribute("aria-label")) === "Bond with Bramble", "the bond's meter is named");
    await eventually(async () => /Brought down Goblin/.test(await stage.innerText()), { label: "the goblin it brought down, among its memories" });
    if (viewport === "phone") {
      for (const action of await stage.locator(".sanc-action").all()) {
        const box = await action.boundingBox();
        check(Boolean(box && box.height >= 39.5), `an action is a finger's height (${box?.height})`);
      }
    }
    await untilStill(page);
    const night = serious(await axeViolations(page, `${root}[role="dialog"]`));
    check(!night.length, `the stage passes axe (${night.map((violation) => violation.id).join(", ")})`);
    await t.shot("stage");
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    const day = serious(await axeViolations(page, `${root}[role="dialog"]`));
    check(!day.length, `the stage passes axe in the day theme (${day.map((violation) => violation.id).join(", ")})`);
    await t.shot("stage-day");
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
    await page.keyboard.press("Escape");

    if (t.app) return;
    await page.route("**/api/capabilities**", async (route) => {
      const response = await route.fetch();
      const body = await response.json().catch(() => ({}));
      delete body.features;
      await route.fulfill({ response, json: body });
    });
    await t.open("/");
    await eventually(() => page.locator(`${root}[data-tour="tile-characters"]`).count(), { timeoutMs: 30_000, label: "the home menu" });
    check((await page.locator(`${root}[data-tour="tile-sanctuary"]`).count()) === 0, "an older host's home offers no Sanctuary");
    await page.unroute("**/api/capabilities**");
  },
};

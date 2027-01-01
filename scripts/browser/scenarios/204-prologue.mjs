// A campaign opens with a prologue: the world, the heroes and why they are
// here, told before the first scene. The table reads it under its own name,
// and the scene after it is the Game Master's as ever.
import { check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "prologue",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    await t.open(`/campaigns/${ids.bench2.prologue[viewport].id}`);
    const told = page.locator(`${root}p`).filter({ hasText: "Aldermere lives by the river" }).first();
    await eventually(() => told.count(), { timeoutMs: 30_000, label: "the prologue in the log" });
    const headings = await page.evaluate(() => [...document.querySelectorAll("*")].filter((node) => node.children.length === 0 && /^(Prologue|Game Master)$/i.test(node.textContent.trim()) && node.getClientRects().length).map((node) => node.textContent.trim().toLowerCase()));
    check(headings.filter((text) => text === "prologue").length === 1, `the passage is headed Prologue once (${headings.join(", ")})`);
    check(headings.includes("game master"), "the opening scene is the Game Master's");
    const overflow = await told.evaluate((node) => node.getBoundingClientRect().right - window.innerWidth);
    check(overflow <= 0, "the prologue fits the screen");
    await told.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("prologue");
  },
};

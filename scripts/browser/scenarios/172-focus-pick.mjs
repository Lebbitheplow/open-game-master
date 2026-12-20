// Issue 1480: "a druidic focus", "an arcane focus" and "a holy symbol" are
// kinds, sold in several forms (SRD 5.1, Adventuring Gear), and the builder
// handed out the kind's bare row with no say in it. The kit line now opens a
// picker under it, as "any other musical instrument" does: each form by its
// name, what it costs and weighs, and its ⓘ. A druid takes the wooden staff;
// a wizard takes the arcane focus over the component pouch, which opens the
// picker, and an orb. The pick lands in the gear the character carries.
import { check, eventually, untilStill } from "../lib.mjs";

const KEY = "odm:builder-draft:library";
const draft = (page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "null"), KEY);
const visible = (page, root, text) => page.locator(`${root}button`).filter({ hasText: text }).locator("visible=true");

// The class's card, then the draft resumed on the gear step, as a player
// coming back to the builder would (127-gear-receipt-coins).
async function atGear(t, classId, label) {
  const { page, root } = t;
  const active = `${root}section[data-active]`;
  if (t.app) await t.open("/characters");
  await t.open("/characters/new");
  const fresh = visible(page, root, /^Start fresh$/);
  if (await fresh.count()) await t.tap(fresh.first());
  const card = page.locator(`${active} .creator-card[aria-label^="${label}"]`).locator("visible=true").first();
  await card.waitFor({ state: "visible", timeout: 30_000 });
  await t.tap(card);
  await eventually(async () => (await draft(page))?.fields?.classId === classId, { label: `the ${label.toLowerCase()} kept on the device` });
  await page.evaluate((key) => {
    const kept = JSON.parse(window.localStorage.getItem(key) ?? "null");
    window.localStorage.setItem(key, JSON.stringify({ ...kept, savedAt: Date.now(), step: "spells-gear", fields: { ...kept.fields, raceId: "human", backgroundId: "acolyte" } }));
  }, KEY);
  if (t.app) await t.open("/characters");
  await t.open("/characters/new");
  const resume = visible(page, root, /^Resume$/);
  await eventually(() => resume.count(), { timeoutMs: 15_000, label: "the Resume offer" });
  await t.tap(resume.first());
}

// The focus picker under its caption: open it, check every form is offered
// with its price, take one, and see it in the gear.
async function pick(t, caption, forms, take, carried, shot) {
  const { page, root } = t;
  const trigger = page.locator(`${root}button[aria-haspopup="listbox"]`).filter({ hasText: forms[0] }).locator("visible=true").first();
  await eventually(() => trigger.count(), { timeoutMs: 20_000, label: `the ${caption} picker, on the book's first form` });
  const name = await trigger.evaluate((node) => node.getAttribute("aria-labelledby").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
  check(name.includes(caption), `the picker is named by its line ("${name}")`);
  const box = await trigger.boundingBox();
  check(box && box.height >= 40, `the picker is finger-sized (${box?.height}px)`);
  await trigger.scrollIntoViewIfNeeded().catch(() => undefined);
  await t.tap(trigger);
  const list = page.locator(`${root}[role="listbox"]`).locator("visible=true").first();
  await eventually(() => list.count(), { label: `the ${caption} forms` });
  const offered = await list.locator('[role="option"]').allTextContents();
  for (const form of forms) {
    check(offered.some((text) => text.includes(form)), `${form} is offered (${offered.join(" | ")})`);
  }
  check(offered.every((text) => /\d+\s*gp/.test(text)), `every form says what it costs (${offered.join(" | ")})`);
  await untilStill(page);
  await t.shot(`${shot}-open`);
  await t.tap(list.locator('[role="option"]').filter({ hasText: take }).first());
  await eventually(async () => (await draft(page))?.fields?.kitChoices?.picks?.includes(carried), { label: `${carried} kept as the pick` });
  await eventually(() => page.locator(`${root}*`).filter({ hasText: new RegExp(`^${carried.replace(/[()]/g, "\\$&")}$`) }).locator("visible=true").count(), { label: `${carried} in the gear` });
  await untilStill(page);
  await t.shot(`${shot}-taken`);
}

const scenario = {
  name: "focus-pick",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root } = t;

    await atGear(t, "druid", "Druid");
    await pick(t, "A druidic focus", ["Sprig of mistletoe or totem", "Wooden staff", "Yew wand"], "Wooden staff", "Wooden Staff (druidic focus)", "druid");

    await atGear(t, "wizard", "Wizard");
    const pouch = page.locator(`${root}[role="group"] button`).filter({ hasText: "an arcane focus" }).locator("visible=true").first();
    await eventually(() => pouch.count(), { timeoutMs: 20_000, label: "the wizard's (b) an arcane focus" });
    check((await page.locator(`${root}button[aria-haspopup="listbox"]`).filter({ hasText: "Crystal" }).count()) === 0, "with the component pouch taken, no focus picker shows");
    await t.tap(pouch);
    await pick(t, "An arcane focus", ["Crystal", "Orb", "Rod", "Staff", "Wand"], "Orb", "Orb (arcane focus)", "wizard");
  },
};

export default scenario;

// The story can end (src/lib/dm/story-ending.ts). A saga played to its end
// used to roll straight into a sequel, announced in the breath that closed
// the finale (arc run of 2026-12-26). It now rests, and its lead is asked
// once, above the composer where the lead's other prompts sit: keep playing,
// end the story here, or not now. Not now puts the question away and leaves
// the choice on the arc card in the Story tab; ending asks first, in the
// words the settings' End the campaign uses, and every seat then sees the
// campaign ended.
import { check, eventually, openPanelTab } from "../lib.mjs";

// How bright a computed colour is, 0 (black) to 1 (white).
const brightness = (color) => {
  const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
};
// Whether an ink of this brightness is the theme's own: dark by day, light
// by night.
const wears = (theme, color) => (theme === "light" ? brightness(color) < 0.45 : brightness(color) > 0.55);

// Runs `body` in the night theme and then the day one, and leaves the page
// in the night theme the other scenarios expect. The choice is written where
// the app keeps it and announced the way another tab's change is, so the
// app lays the whole look itself (the app shell does not listen, so the
// theme's mark is set by hand as well); the kit's buttons then fade to the
// new ink, and a picture taken before they arrive shows the old ink on the
// new surface.
async function inBothThemes(page, key, body) {
  const wear = async (choice) => {
    await page.evaluate((theme) => {
      window.localStorage.setItem("odm.theme", theme);
      document.documentElement.dataset.theme = theme;
      document.documentElement.style.colorScheme = theme;
      window.dispatchEvent(new StorageEvent("storage", { key: "odm.theme" }));
    }, choice);
    await eventually(async () => wears(choice, await key.evaluate((element) => getComputedStyle(element).color)), { label: `the ${choice} theme laid` });
  };
  for (const [choice, name] of [["dark", "night"], ["light", "day"]]) {
    await wear(choice);
    await body(name);
  }
  await wear("dark");
}

export default {
  name: "story-ending",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.storyEndTables[viewport];
    await t.open(`/campaigns/${table.id}`);

    // The question, in plain words, with the saga it is about.
    const banner = page.locator(`${root}.story-ending-banner`).locator("visible=true").first();
    await eventually(() => banner.count(), { timeoutMs: 30_000, label: "the lead's question above the composer" });
    const words = await banner.innerText();
    check(/The story has reached its end/i.test(words), `the banner says what happened: ${words}`);
    check(words.includes(table.saga), `it names the saga that ended: ${words}`);
    check(/no hurry/i.test(words), `it says nothing waits on the answer: ${words}`);
    // It arrives the way the banners around it do, and its body is a live
    // region, so a screen reader hears the question once.
    check((await banner.evaluate((element) => getComputedStyle(element).animationName)) !== "none", "the banner comes in with the kit's banner motion");
    check((await banner.locator("[role=status]").count()) === 1, "the question is announced to a screen reader");
    const choices = {
      on: banner.getByRole("button", { name: "Keep playing" }),
      end: banner.getByRole("button", { name: "End the story here" }),
      later: banner.getByRole("button", { name: "Not now" }),
    };
    for (const [name, button] of Object.entries(choices)) {
      check((await button.count()) === 1, `the ${name} choice is a real button with a name`);
      const box = await button.boundingBox();
      // A finger-sized target on a phone, the size of the kit's own controls.
      check(viewport !== "phone" || (box?.height ?? 0) >= 40, `the ${name} button is ${Math.round(box?.height ?? 0)}px tall on a phone`);
    }
    // Reachable and usable by keyboard, with a focus ring.
    await choices.later.focus();
    check(await choices.later.evaluate((element) => element === document.activeElement), "the choices take keyboard focus");
    // Legible by night and by day.
    await inBothThemes(page, choices.later, async (theme) => {
      const ink = await banner.evaluate((element) => {
        const body = element.querySelector("[role=status]");
        const choice = element.querySelector("[data-story-ending=later]");
        return { text: getComputedStyle(body).color, back: getComputedStyle(element).backgroundColor, choice: getComputedStyle(choice).color };
      });
      check(ink.text !== ink.back, `the question reads against its banner in the ${theme} theme (${ink.text} on ${ink.back})`);
      check(wears(theme === "day" ? "light" : "dark", ink.choice), `the choices read in the ${theme} theme (${ink.choice})`);
      await t.shot(`asked-${theme}`);
    });

    // Not now: the question is put away and the story rests.
    await page.keyboard.press("Enter");
    await eventually(() => banner.count().then((count) => count === 0), { label: "the banner leaving after Not now" });
    const state = await (await api.get(`${base}/api/campaigns/${table.id}`)).json();
    check(state.storyEnding === null, "the question no longer stands in the table's snapshot");
    check(state.campaign?.status === "active", "and the campaign plays on");

    // The choice stays on the lead's arc card in the Story tab.
    await openPanelTab(t, "story");
    const arcCard = page.locator(`${root}button`).filter({ hasText: /GM story arc/ }).locator("visible=true").first();
    await eventually(() => arcCard.count(), { label: "the arc card in the Story tab" });
    if ((await arcCard.getAttribute("aria-expanded")) !== "true") {
      await t.tap(arcCard);
    }
    const rests = page.locator(`${root}[data-story-rests]`).locator("visible=true").first();
    await eventually(() => rests.count(), { label: "the resting story's choice on the arc card" });
    check(/Nothing new is planned while the story rests/.test(await rests.innerText()), "the card says the story rests");
    check((await rests.getByRole("button", { name: "Keep playing" }).count()) === 1, "the card still offers Keep playing");
    await rests.scrollIntoViewIfNeeded();
    await inBothThemes(page, rests.getByRole("button", { name: "End the story here" }), (theme) => t.shot(`rests-${theme}`));

    // End the story here: a confirm first, then the campaign is ended the
    // way the app already knows it.
    await t.tap(rests.getByRole("button", { name: "End the story here" }));
    const dialog = page.getByRole("dialog");
    await eventually(() => dialog.count(), { label: "the confirm before ending" });
    check(/cannot be undone/i.test(await dialog.innerText()), "the confirm says ending is for good");
    await t.shot("end-confirm");
    await t.tap(dialog.getByRole("button", { name: "End the campaign" }));
    await eventually(async () => (await (await api.get(`${base}/api/campaigns/${table.id}`)).json()).campaign?.status === "ended", {
      label: "the campaign saved as ended",
    });
    const tableView = page.locator(`${root}.cine-bottombar button`).filter({ hasText: /^\s*Table\s*$/ }).locator("visible=true").first();
    if (await tableView.count()) {
      await t.tap(tableView);
    }
    await eventually(() => page.locator(`${root}.campaign-ended-banner`).locator("visible=true").count(), { label: "the ended banner above the composer" });
    check((await page.locator(`${root}.story-ending-banner`).locator("visible=true").count()) === 0, "an ended campaign asks nothing more");
    await t.shot("ended");
  },
};

// The project's Discord and GitHub in the title screen's header. They sit
// beside the account menu where there is room, and never push it or the
// wordmark: a narrow window leaves them out, and the footer has both links.
import { check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "community-links",
  viewports: ["laptop", "phone"],
  async run(t) {
    const { page, root, viewport } = t;
    const header = page.locator(`${root}.ts-header`);
    const discord = header.getByRole("link", { name: "Join us on Discord" });
    const github = header.getByRole("link", { name: "Open Game Master on GitHub" });
    const size = page.viewportSize();
    await t.open("/");
    await header.waitFor({ state: "visible" });

    const widths = viewport === "phone" ? [size.width] : [1024, 1280, size.width];
    for (const width of widths) {
      await page.setViewportSize({ width, height: size.height });
      await eventually(async () => (await discord.isVisible()) === width >= 1024, { label: `the icons ${width >= 1024 ? "shown" : "left out"} at ${width}px` });
      await untilStill(page);
      const facts = await header.evaluate((node) => {
        const word = node.querySelector(".ts-wordmark");
        const account = node.querySelector('[aria-label="Account"]').getBoundingClientRect();
        return { cut: word.scrollWidth > word.clientWidth, accountRight: account.right, wide: document.documentElement.scrollWidth, window: innerWidth };
      });
      check(facts.accountRight <= width && facts.wide <= facts.window, `the header fits ${width}px: ${JSON.stringify(facts)}`);
      if (width >= 1024) {
        check(!facts.cut, `the wordmark is whole beside the icons at ${width}px`);
        for (const [link, href] of [[discord, "https://discord.gg/B2tQFr3TYD"], [github, "https://github.com/Lebbitheplow/open-game-master"]]) {
          check((await link.getAttribute("href")) === href, `an icon goes to ${href}`);
          const box = await link.boundingBox();
          check(box.width >= 40 && box.height >= 40, `an icon is a 40px target (${box.width} by ${box.height})`);
        }
      }
    }
    await page.setViewportSize(size);

    for (const theme of ["dark", "light"]) {
      await page.evaluate((choice) => {
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, theme);
      await untilStill(page);
      await t.shot(`header-${theme}`);
    }
    if (viewport !== "phone") {
      await discord.focus();
      await page.keyboard.press("Tab");
      check(await github.evaluate((node) => node === document.activeElement), "Tab goes from Discord to GitHub");
      await t.shot("focus");
    }
    const footer = page.locator(`${root}.ts-footer`);
    await footer.scrollIntoViewIfNeeded();
    for (const name of ["Join us on Discord", "Star on GitHub"]) check(await footer.getByRole("link", { name }).isVisible(), `the footer has ${name}`);
    // The server's QR button floats over the page's lower right corner.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await untilStill(page);
    const dock = page.locator(".server-address-dock button").locator("visible=true").first();
    if (await dock.count()) {
      const button = await dock.boundingBox();
      const link = await footer.getByRole("link", { name: "Join us on Discord" }).boundingBox();
      const apart = link.x + link.width <= button.x || button.x + button.width <= link.x || link.y + link.height <= button.y || button.y + button.height <= link.y;
      check(apart, `the footer's invite scrolls clear of the QR button: ${JSON.stringify({ link, button })}`);
    }
    await t.shot("footer");
  },
};

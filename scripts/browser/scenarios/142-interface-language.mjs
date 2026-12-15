// The interface's language (PR #1016): Settings > Language to French fetches
// the French catalog as its own chunk (src/lib/i18n/catalog-loader.ts, kept
// out of every page's first load) and the page switches over; a reload is
// rendered in French by the server from the cookie and hydrates without React
// throwing the French HTML away (locale.tsx CatalogGate); Automatic
// brings English back. In the apps the shell applies the device's choice.
// Spanish goes the same road with its own catalog (issue 1125): Español
// turns the page to Spanish, a reload stays Spanish, Automatic is English.
// German the same again (issue 1197): Deutsch turns the page to German.
// Simplified Chinese too (discussion 1307): 简体中文 turns the page to Chinese.
import { check, eventually } from "../lib.mjs";

export default {
  name: "interface-language",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root } = t;
    const errors = [];
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    page.on("pageerror", (error) => errors.push(String(error)));
    await t.open("/settings");
    const french = page.locator(`${root}button[aria-pressed]`).filter({ hasText: "Français" }).first();
    await eventually(() => french.count(), { timeoutMs: 30_000, label: "the Language section" });
    check(/en/.test(await page.evaluate(() => document.documentElement.lang)), "English to start");
    if (!t.app) {
      const turkishDevice = await page.context().browser().newContext({
        locale: "tr-TR",
        storageState: await page.context().storageState(),
      });
      try {
        const automatic = await turkishDevice.newPage();
        await automatic.goto(page.url());
        await automatic.getByRole("group", { name: "Dil", exact: true }).waitFor();
        await eventually(async () => (await automatic.locator("html").getAttribute("lang")) === "tr-TR", { timeoutMs: 20_000, label: "Automatic follows the Turkish device language" });
      } finally {
        await turkishDevice.close();
      }
    }
    await t.tap(french);
    await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "fr-FR", { timeoutMs: 20_000, label: "html lang turns fr-FR once the catalog is in" });
    await eventually(async () => /Langue/.test(await page.locator(root || "body").first().innerText()), { timeoutMs: 20_000, label: "the section heading reads Langue" });
    await t.shot("french-live");
    if (!t.app) {
      await page.reload();
      await eventually(async () => /Langue/.test(await page.locator("body").innerText()), { timeoutMs: 20_000, label: "French after a reload" });
      const ssr = await (await page.request.get(page.url())).text();
      check(/lang="fr-FR"/.test(ssr), "the server renders <html lang=fr-FR> from the cookie");
      await t.shot("french-reload");
    }
    const hydration = errors.filter((text) => /hydrat|did not match|Minified React error #4(18|19|23|25)/i.test(text));
    check(hydration.length === 0, `no hydration error: ${hydration.join(" | ")}`);
    const auto = page.locator(`${root}button[aria-pressed]`).filter({ hasText: /Automatique|Automático|Automatisch|自动|Automatic/ }).first();
    await t.tap(auto);
    await eventually(async () => /^en/.test(await page.evaluate(() => document.documentElement.lang)), { timeoutMs: 20_000, label: "English back on Automatic" });

    const spanish = page.locator(`${root}button[aria-pressed]`).filter({ hasText: "Español" }).first();
    check((await spanish.count()) === 1, "the Language section offers Español");
    await t.tap(spanish);
    await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "es", { timeoutMs: 20_000, label: "html lang turns es once the catalog is in" });
    await eventually(async () => /Idioma/.test(await page.locator(root || "body").first().innerText()), { timeoutMs: 20_000, label: "the section heading reads Idioma" });
    check(!/Langue/.test(await page.locator(root || "body").first().innerText()), "no French left on a Spanish page");
    // Each language choice sits on one even grid, at a phone's width too.
    // Layout sizes, not the drawn box: the button just tapped can still be
    // pressed in (motion-press scales it to 0.97) on a busy machine.
    await spanish.scrollIntoViewIfNeeded();
    const boxes = await page.locator(`${root}[role="group"] button[aria-pressed]`).filter({ hasText: /Automático|English|Français|Español|Deutsch|简体中文|Türkçe|Русский/ }).evaluateAll((buttons) => buttons.map((button) => ({ width: button.offsetWidth, height: button.offsetHeight })));
    check(boxes.length === 8 && boxes.every((box) => Math.abs(box.width - boxes[0].width) <= 1 && box.height >= 40), `eight language buttons of one size, finger-high: ${JSON.stringify(boxes)}`);
    await t.shot("spanish-live");
    if (!t.app) {
      await page.reload();
      await eventually(async () => /Idioma/.test(await page.locator("body").innerText()), { timeoutMs: 20_000, label: "Spanish after a reload" });
      const ssr = await (await page.request.get(page.url())).text();
      check(/lang="es"/.test(ssr), "the server renders <html lang=es> from the cookie");
      await t.shot("spanish-reload");
    }
    const hydrationEs = errors.filter((text) => /hydrat|did not match|Minified React error #4(18|19|23|25)/i.test(text));
    check(hydrationEs.length === 0, `no hydration error in Spanish: ${hydrationEs.join(" | ")}`);
    await t.tap(page.locator(`${root}button[aria-pressed]`).filter({ hasText: /Automático|Automatic/ }).first());
    await eventually(async () => /^en/.test(await page.evaluate(() => document.documentElement.lang)), { timeoutMs: 20_000, label: "English back on Automatic after Spanish" });

    const german = page.locator(`${root}button[aria-pressed]`).filter({ hasText: "Deutsch" }).first();
    check((await german.count()) === 1, "the Language section offers Deutsch");
    await t.tap(german);
    await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "de", { timeoutMs: 20_000, label: "html lang turns de once the catalog is in" });
    await eventually(async () => /Sprache/.test(await page.locator(root || "body").first().innerText()), { timeoutMs: 20_000, label: "the section heading reads Sprache" });
    check(!/Idioma|Langue/.test(await page.locator(root || "body").first().innerText()), "no Spanish or French left on a German page");
    await t.shot("german-live");
    if (!t.app) {
      await page.reload();
      await eventually(async () => /Sprache/.test(await page.locator("body").innerText()), { timeoutMs: 20_000, label: "German after a reload" });
      const ssr = await (await page.request.get(page.url())).text();
      check(/lang="de"/.test(ssr), "the server renders <html lang=de> from the cookie");
      await t.shot("german-reload");
    }
    const hydrationDe = errors.filter((text) => /hydrat|did not match|Minified React error #4(18|19|23|25)/i.test(text));
    check(hydrationDe.length === 0, `no hydration error in German: ${hydrationDe.join(" | ")}`);
    await t.tap(page.locator(`${root}button[aria-pressed]`).filter({ hasText: /Automatisch|Automatic/ }).first());
    await eventually(async () => /^en/.test(await page.evaluate(() => document.documentElement.lang)), { timeoutMs: 20_000, label: "English back on Automatic after German" });

    const chinese = page.locator(`${root}button[aria-pressed]`).filter({ hasText: "简体中文" }).first();
    check((await chinese.count()) === 1, "the Language section offers 简体中文");
    await t.tap(chinese);
    await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "zh-Hans", { timeoutMs: 20_000, label: "html lang turns zh-Hans once the catalog is in" });
    await eventually(async () => /语言/.test(await page.locator(root || "body").first().innerText()), { timeoutMs: 20_000, label: "the section heading reads 语言" });
    check(!/Sprache|Idioma|Langue/.test(await page.locator(root || "body").first().innerText()), "no German, Spanish or French left on a Chinese page");
    await t.shot("chinese-live");
    if (!t.app) {
      await page.reload();
      await eventually(async () => /语言/.test(await page.locator("body").innerText()), { timeoutMs: 20_000, label: "Chinese after a reload" });
      const ssr = await (await page.request.get(page.url())).text();
      check(/lang="zh-Hans"/.test(ssr), "the server renders <html lang=zh-Hans> from the cookie");
      await t.shot("chinese-reload");
    }
    const hydrationZh = errors.filter((text) => /hydrat|did not match|Minified React error #4(18|19|23|25)/i.test(text));
    check(hydrationZh.length === 0, `no hydration error in Chinese: ${hydrationZh.join(" | ")}`);
    await t.tap(page.locator(`${root}button[aria-pressed]`).filter({ hasText: /自动|Automatic/ }).first());
    await eventually(async () => /^en/.test(await page.evaluate(() => document.documentElement.lang)), { timeoutMs: 20_000, label: "English back on Automatic after Chinese" });

    const turkish = page.locator(`${root}button[aria-pressed]`).filter({ hasText: "Türkçe" }).first();
    await t.tap(turkish);
    await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "tr-TR", { timeoutMs: 20_000, label: "the Turkish catalog sets the document language" });
    await eventually(async () => (await page.getByRole("group", { name: "Dil", exact: true }).count()) > 0, { timeoutMs: 20_000, label: "the settings language group reads Dil" });
    await t.shot("turkish-live");
    if (!t.app) {
      await page.reload();
      await eventually(async () => (await page.getByRole("group", { name: "Dil", exact: true }).count()) > 0, { timeoutMs: 20_000, label: "Turkish stays selected after reload" });
      const ssr = await (await page.request.get(page.url())).text();
      check(/lang="tr-TR"/.test(ssr), "server-rendered Turkish from the locale cookie");
    }

    const russian = page.locator(`${root}button[aria-pressed]`).filter({ hasText: "Русский" }).first();
    await t.tap(russian);
    await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "ru-RU", { timeoutMs: 20_000, label: "the Russian catalog sets the document language" });
    await eventually(async () => (await page.getByRole("group", { name: "Язык", exact: true }).count()) > 0, { timeoutMs: 20_000, label: "the settings language group reads Язык" });
    await t.shot("russian-live");
    if (!t.app) {
      await page.reload();
      await eventually(async () => (await page.getByRole("group", { name: "Язык", exact: true }).count()) > 0, { timeoutMs: 20_000, label: "Russian stays selected after reload" });
      const ssr = await (await page.request.get(page.url())).text();
      check(/lang="ru-RU"/.test(ssr), "server-rendered Russian from the locale cookie");
    }
  },
};

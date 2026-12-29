// Share to socials (docs/sharing.md): the board's Share opens the share
// dialog, the map card is drawn in the page as a real PNG of the chosen shape
// with the credit in its bytes, a title redraws it, and Save hands over the
// file. Runs on the app's screens too, which draw the card the same way.
import { check, eventually } from "../lib.mjs";

export default {
  name: "share-card",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids } = t;
    await t.open(`/campaigns/${ids.campaignId}`);
    // The board's own Share: the map painted from what this seat explored.
    const button = page.locator(`${root}button[aria-label="Share the map as a picture"]`).locator("visible=true").first();
    await eventually(() => button.count(), { timeoutMs: 30_000, label: "the board's Share button" });
    await t.tap(button);

    const dialog = page.getByRole("dialog", { name: "Share" }).first();
    await eventually(() => dialog.count(), { label: "the share dialog" });
    const preview = dialog.locator('img[alt="Preview of the picture to share"]');
    const size = () => preview.evaluate((img) => (img.complete ? `${img.naturalWidth}x${img.naturalHeight}` : ""));
    await eventually(async () => (await preview.count()) && (await size()) === "1080x1350", { timeoutMs: 20_000, label: "the card drawn as a 1080x1350 post" });
    await t.shot("share-dialog");

    // The shape picker redraws the card at the story's size.
    await t.tap(dialog.getByRole("radio", { name: "Story" }));
    await eventually(async () => (await size()) === "1080x1920", { label: "the card redrawn as a 1080x1920 story" });

    // The title redraws it again; the file is named after it.
    // It is drawn a beat after the typing stops, and nothing can be posted
    // while it is: a press that landed in that beat went nowhere.
    const untitled = await preview.getAttribute("src");
    await dialog.getByLabel("Title").fill("Our first night");
    await eventually(async () => (await preview.getAttribute("src")) !== untitled && !(await dialog.getByRole("status", { name: "Drawing the picture" }).count()), { label: "the card redrawn with its title" });
    await dialog.getByRole("button", { name: "#ttrpg" }).click();
    check((await dialog.locator(".share-tag").allInnerTexts()).some((tag) => tag.includes("#ttrpg")), "a suggested tag becomes a chip");

    // A platform tile opens its composer with the caption written in, and
    // hands the picture over (on the clipboard, or saved) in the same press.
    // The app's phone screens show the share sheet instead of the tiles.
    if (!t.app) {
      const x = dialog.getByRole("button", { name: "Post to X" });
      await eventually(() => x.count(), { label: "the platform tiles" });
      for (const name of ["Instagram", "Reddit", "Bluesky", "Discord", "Mastodon"]) {
        check((await dialog.getByRole("button", { name: `Post to ${name}` }).count()) === 1, `a ${name} tile`);
      }
      // The test machine has no internet: the composer is answered here, so
      // the window keeps the address the tile opened.
      await page.context().route(/^https:\/\/(twitter|x)\.com\//, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>composer</p>" }));
      const [popup] = await Promise.all([page.waitForEvent("popup"), t.tap(x)]);
      await popup.waitForLoadState("domcontentloaded").catch(() => undefined);
      const composer = decodeURIComponent(popup.url());
      check(composer.startsWith("https://twitter.com/intent/tweet") || composer.includes("x.com"), `the X tile opens its composer (${popup.url().slice(0, 60)})`);
      check(
        composer.includes("Our first night") && composer.includes("#ttrpg") && composer.includes("Made with Open Game Master") && composer.includes("https://opengamemaster.com"),
        "the composer's post carries the title, the tag and the credit with its link",
      );
      await popup.close();
      await eventually(() => dialog.getByText(/Paste it into your X post|Attach it to your X post/).count(), { label: "the dialog saying where the picture went" });
    }

    // Save hands over the PNG, credit and all. The app's screens route a
    // download through the app, so the file itself is read in the browser.
    if (!t.app) {
      const [download] = await Promise.all([page.waitForEvent("download"), t.tap(dialog.getByRole("button", { name: "Save" }))]);
      check(download.suggestedFilename() === "our-first-night.png", `the file is named after the title (${download.suggestedFilename()})`);
      const path = await download.path();
      const { readFileSync } = await import("node:fs");
      const bytes = readFileSync(path);
      check(bytes.subarray(1, 4).toString("latin1") === "PNG", "the saved file is a PNG");
      check(bytes.includes(Buffer.from("Open Game Master")) && bytes.includes(Buffer.from("https://opengamemaster.com")), "the PNG carries the credit in its bytes");
      await eventually(() => dialog.getByText("Saved as our-first-night.png.").count(), { label: "the dialog saying what was saved" });
    }
    await page.keyboard.press("Escape");
    await eventually(async () => (await dialog.count()) === 0, { label: "the share dialog closing" });
  },
};

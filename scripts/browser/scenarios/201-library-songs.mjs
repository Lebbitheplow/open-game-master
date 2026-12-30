// Issue 1683: the songs of a mood in the admin's Sound library card. A name
// typed there is the one the table's Sound panel shows, a song moved there is
// moved for the table, and clearing the name gives the file's title back.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "library-songs",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, api, base, root } = t;
    const takes = async () => (await (await api.get(`${base}/api/ambience`)).json()).tracks.battle.map((take) => take.title);
    const before = await takes();
    check(before.length > 1, `the battle mood has more than one song (${before.length})`);
    const songs = page.locator(`${root}[data-library-songs]`);
    const rows = songs.locator("[data-song]");
    const files = () => rows.evaluateAll((all) => all.map((row) => row.dataset.song));
    try {
      await t.open("/admin");
      await eventually(() => songs.count(), { timeoutMs: 30_000, label: "the song list" });
      await t.tap(songs.getByRole("button", { name: "Songs in" }).first());
      await t.tap(page.getByRole("menuitemradio", { name: /^Battle ·/ }).first());
      await eventually(async () => (await rows.count()) === before.length, { label: "the battle songs listed" });

      const first = rows.first().locator("input");
      await first.scrollIntoViewIfNeeded();
      await first.fill("The Long Charge");
      await first.press("Enter");
      await eventually(async () => (await takes())[0] === "The Long Charge", { label: "the typed name reaching the table's list" });

      const order = await files();
      await t.tap(rows.first().getByRole("button", { name: "Move The Long Charge down" }));
      await eventually(async () => (await takes())[1] === "The Long Charge", { label: "the song moved for the table" });
      check((await files())[1] === order[0], "the row moved with it");
      await page.waitForTimeout(400);
      const wore = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        await t.shot(theme === "dark" ? "songs" : "songs-day");
        const violations = await axeViolations(page, `${root}[data-library-songs]`);
        check(!violations.length, `axe, ${theme}: ${JSON.stringify(violations)}`);
      }
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), wore);

      // From the keyboard, and the focus stays on the song that moved.
      const second = rows.nth(1).getByRole("button", { name: "Move The Long Charge up" });
      await second.focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await takes())[0] === "The Long Charge", { label: "the song moved back from the keyboard" });

      await t.tap(rows.first().getByRole("button", { name: "Play The Long Charge" }));
      const stop = rows.first().getByRole("button", { name: "Stop The Long Charge" });
      await eventually(() => stop.count(), { label: "the song playing" });
      await t.tap(stop);

      await first.fill("");
      await first.press("Enter");
      await eventually(async () => JSON.stringify(await takes()) === JSON.stringify(before), { label: "the file's own title back" });
    } finally {
      const listed = (await (await api.get(`${base}/api/admin/ambience/songs`)).json()).cues.find((cue) => cue.cueId === "battle").songs;
      for (const song of listed) if (song.name) await api.patch(`${base}/api/admin/ambience/songs`, { data: { file: song.file, name: "" } });
    }
  },
};

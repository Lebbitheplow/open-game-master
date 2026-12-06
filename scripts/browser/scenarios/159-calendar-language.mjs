// PR #1251: the GM's Calendar section (table Settings, under the rules) reads
// through the reader's catalog. In English it says what it always said: the
// "Now:" line is the server's own clock line character for character, the
// add buttons are "Month", "Moons" and "Festival", an event repeats "once"
// and is seen by the "party". In German the words around the date are German
// while the world's own month names stay as they were saved, in the date and
// in the fields. (The seed's Clock Table, one per viewport; nothing is saved.)
import { check, eventually, openPanelTab } from "../lib.mjs";

export default {
  name: "calendar-language",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.clockTables[viewport];
    const answer = await api.get(`${base}/api/campaigns/${table.id}/dm/clock`);
    check(answer.ok(), `the clock answered ${answer.status()}`);
    const { clock, reads } = await answer.json();
    const months = clock.calendar.months.map((month) => month.name);

    // The Calendar is the panel that carries the "Start from" presets.
    const calendar = page.locator(`${root}#ss-rules [data-pill-group]`).locator("xpath=..").locator("visible=true").first();
    const openCalendar = async () => {
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
      await openPanelTab(t, "settings");
      await eventually(() => calendar.count(), { timeoutMs: 30_000, label: "the Calendar section" });
      await calendar.scrollIntoViewIfNeeded();
    };
    const setLanguage = (choice) =>
      page.evaluate((value) => {
        if (value) {
          window.localStorage.setItem("odm.locale", value);
          document.cookie = `odm_locale=${value}; path=/; max-age=3600; SameSite=Lax`;
        } else {
          window.localStorage.removeItem("odm.locale");
          document.cookie = "odm_locale=; path=/; max-age=0; SameSite=Lax";
        }
      }, choice);
    // The words as written, not as a style capitalizes them (the save button is set in capitals).
    const buttons = async () => (await calendar.locator("button").allTextContents()).map((text) => text.trim());
    // The month name fields, found by the name each carries for a screen reader.
    const monthFields = (label) =>
      calendar.locator("input[aria-label]").evaluateAll(
        (inputs, source) => inputs.filter((input) => new RegExp(source).test(input.getAttribute("aria-label") ?? "")).map((input) => input.value),
        label.source,
      );

    await openCalendar();
    const english = (await calendar.innerText()).replace(/\s+/g, " ");
    check(english.includes(`Now: ${reads}`), `the clock line is the server's own: "${reads}" in "${english.slice(0, 200)}"`);
    const said = await buttons();
    for (const label of ["Twelve months", "The turning year", "Just count the days", "Month", "Moons", "Festival", "Save calendar", "Add"]) {
      check(said.includes(label), `the English button "${label}" among ${JSON.stringify(said)}`);
    }
    check(/\bonce\b/.test(english) && /\bparty\b/.test(english), `an event repeats "once" for the "party": ${english.slice(-300)}`);
    const fields = await monthFields(/^Month \d+ name$/);
    check(fields.join("|") === months.join("|"), `the month fields hold the saved names: ${JSON.stringify(fields)}`);
    await t.shot("english");

    try {
      await setLanguage("de");
      await openCalendar();
      await eventually(async () => /Jetzt: /.test(await calendar.innerText()), { timeoutMs: 20_000, label: "the clock line in German" });
      const german = (await calendar.innerText()).replace(/\s+/g, " ");
      const date = /(?:^|, )([^,]+) (\d+), year (\d+)[^(]*\((\d\d:\d\d)\)/.exec(reads);
      check(date, `the server's line has a month date: ${reads}`);
      check(months.includes(date[1]), `the date names a saved month: ${date[1]}`);
      check(german.includes(`${date[2]}. ${date[1]}, Jahr ${date[3]}`) && german.includes(`(${date[4]} Uhr)`), `the German date keeps the saved month name: ${german.slice(0, 200)}`);
      const gesagt = await buttons();
      for (const label of ["Zwölf Monate", "Monat hinzufügen", "Mond hinzufügen", "Fest hinzufügen", "Kalender speichern"]) {
        check(gesagt.includes(label), `the German button "${label}" among ${JSON.stringify(gesagt)}`);
      }
      check(/Einmalig/.test(german) && /Gruppe/.test(german), `an event repeats "Einmalig" for the "Gruppe": ${german.slice(-300)}`);
      check(!/Start from|Weekdays, comma|Who sees it|Save calendar/.test(german), "no English label left on the German panel");
      const felder = await monthFields(/^Name von Monat \d+$/);
      check(felder.join("|") === months.join("|"), `the month fields still hold the saved names in German: ${JSON.stringify(felder)}`);
      await t.shot("german");
    } finally {
      await setLanguage("");
    }
    // What the server keeps and says was never touched.
    const after = await (await api.get(`${base}/api/campaigns/${table.id}/dm/clock`)).json();
    check(JSON.stringify(after.clock.calendar) === JSON.stringify(clock.calendar), "the saved calendar is unchanged");
    check(/, year \d+/.test(after.reads) && !/Jahr/.test(after.reads), `the server's own line stays English: ${after.reads}`);
  },
};

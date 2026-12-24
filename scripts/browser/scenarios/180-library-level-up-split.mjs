// Level up on a library character with levels in more than one class (issue
// 1589). The button was left out for them, on the grounds that a split
// levelled at a table; a character kept in the library, or one at a table
// that levels between sessions, had no way to gain a level but the whole
// builder. The sheet asks which class takes the level, brings what that
// class's own next level brings (a paladin's fighting style and first
// spells at its 2nd, its oath at its 3rd, both past the character's 2nd),
// and saves the split through the library's own rules check.
//
// The character is made here and deleted at the end. The library pages are
// native screens in the app too.
import { setTheme } from "../creator-audit.mjs";
import { axeViolations, check, eventually, laidOutBox, untilStill } from "../lib.mjs";

const sheetOf = (name) => ({
  name,
  race: "human",
  class: "fighter",
  subclass: "",
  classes: [
    { id: "fighter", subclass: "", level: 1 },
    { id: "paladin", subclass: "", level: 1 },
  ],
  background: "soldier",
  alignment: "LG",
  abilities: { str: 16, dex: 11, con: 14, int: 9, wis: 13, cha: 14 },
  maxHp: 20,
  ac: 16,
  acOverride: false,
  speed: 30,
  hitDice: { die: "d10", total: 2, spent: 0 },
  proficiencies: {
    saves: ["str", "con"],
    skills: ["athletics", "intimidation", "perception", "survival"],
    expertise: [],
    languages: ["Common", "Dwarvish"],
    tools: ["dice set", "vehicles (land)"],
    armor: ["light", "medium", "heavy", "shields"],
    weapons: ["simple", "martial"],
  },
  equipment: [{ name: "Longsword", qty: 1 }, { name: "Chain Mail", qty: 1 }, { name: "Shield", qty: 1 }],
  gold: 10,
  copper: 0,
  feats: [],
  features: [{ name: "Fighting Style: Defense", source: "choice" }],
  asiChoices: [],
  spellcasting: null,
  notes: "",
  backstory: "",
});

export default {
  name: "library-level-up-split",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, base, api } = t;
    const name = `Split Hero ${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const made = await api.post(`${base}/api/characters`, { data: { level: 2, role: "pc", sheet: sheetOf(name) } });
    check(made.ok(), `a fighter 1 / paladin 1 in the library (${made.status()}: ${(await made.text()).slice(0, 200)})`);
    const id = (await made.json()).character.id;
    const stored = async () => (await (await api.get(`${base}/api/characters/${id}`)).json()).character;
    const shown = (selector) => page.locator(`${root}${selector}`).locator("visible=true");
    const sheet = shown("[data-level-up-sheet]");
    const heading = async () => (await shown("h1").first().locator("xpath=following-sibling::p[1]").innerText()).replace(/\s+/g, " ");
    const option = (classId) => shown(`[data-level-up-class-option="${classId}"]`).first();
    const features = async () => (await shown("[data-level-up-features]").first().innerText()).replace(/\s+/g, " ");

    // The character's page, its Level up button, and the sheet it opens.
    async function levelUpTo(target) {
      const button = page.locator(`${root}a`).filter({ hasText: new RegExp(`Level up to ${target}$`) }).locator("visible=true");
      await eventually(() => button.count(), { timeoutMs: 30_000, label: `Level up to ${target} on a character of two classes` });
      await t.tap(button.first());
      await eventually(() => sheet.count(), { timeoutMs: 30_000, label: "the level-up sheet" });
    }
    // Choose for me on what is owed, then the save, back on the page.
    async function fillAndSave(target) {
      const save = shown("button[data-level-up-save]").first();
      check((await save.getAttribute("aria-disabled")) === "true", `the save to ${target} waits for the class's choices`);
      await t.tap(shown("button[data-level-up-fill]").first());
      await eventually(async () => (await save.getAttribute("aria-disabled")) === null, { timeoutMs: 20_000, label: `the save to ${target}, once the choices are made` });
      await t.shot(`chosen-${target}`);
      await t.tap(save);
      await eventually(async () => (await stored()).level === target, { timeoutMs: 20_000, label: `the library's copy at level ${target}` });
      await eventually(async () => (await sheet.count()) === 0, { timeoutMs: 20_000, label: "the character's page after the save" });
    }

    try {
      await t.open(`/characters/${id}`);
      await eventually(async () => /Fighter 1 \/ Paladin 1/.test(await heading()), { timeoutMs: 20_000, label: "both classes on the character's page" });
      await t.shot("page");
      await levelUpTo(3);

      // Which class takes it: the ones held, the first chosen, what each
      // reaches said, and the sheet below for that class.
      const radios = page.locator(`${root}[data-level-up-class] input[type="radio"]`).locator("visible=true");
      check((await radios.count()) === 2, `both classes are offered (${await radios.count()})`);
      check(await option("fighter").locator("input").isChecked(), "the first class is chosen to begin with");
      check(/1 → 2/.test(await option("paladin").innerText()), "the paladin says the level it would reach");
      const box = await laidOutBox(option("paladin"));
      check(box.height >= 40, `a class is a finger's target (${box.height}px)`);
      await eventually(async () => /Action Surge/.test(await features()), { timeoutMs: 15_000, label: "the fighter's 2nd level" });
      check((await shown('[data-level-up-sheet] [data-builder-target="spells"]').count()) === 0, "a fighter's level asks for no spells");

      // The arrow keys move the choice, as in any radio group.
      if (!t.touch) {
        await option("fighter").locator("input").focus();
        await page.keyboard.press("ArrowDown");
      } else {
        await t.tap(option("paladin"));
      }
      await eventually(async () => (await option("paladin").locator("input").isChecked()) && /Divine Smite/.test(await features()), {
        timeoutMs: 15_000,
        label: "the paladin's 2nd level",
      });
      check((await shown('[data-level-up-sheet] [data-builder-target="styles"]').count()) === 1, "the paladin's fighting style is asked");
      check((await shown('[data-level-up-sheet] [data-builder-target="spells"]').count()) === 1, "the paladin's first spells are asked");
      check(/class=paladin/.test((await shown("a[data-level-up-whole]").first().getAttribute("href")) ?? ""), "Edit the whole build keeps the class chosen");
      const words = (await shown("[data-level-up-sheet]").first().innerText()).replace(/\s+/g, " ");
      check(/1 still to choose\. A fighting style/.test(words), "the fighting style says how many are still to choose");
      check((await shown("p").filter({ hasText: "stays as it is. Edit the whole build opens" }).count()) === 1, "the two sentences above the sheet are apart");
      await page.evaluate(() => window.scrollTo(0, 0));
      for (const theme of ["light", "dark"]) {
        await setTheme(page, theme);
        await untilStill(page);
        for (const scope of ["[data-level-up-class]", "[data-level-up-sheet]"]) {
          const violations = await axeViolations(page, `${root}${scope}`);
          check(violations.length === 0, `${scope} passes axe in ${theme}: ${violations.map((entry) => `${entry.id} at ${entry.nodes.join(", ")}`).join("; ")}`);
        }
        if (theme === "light") await t.shot("paladin-day");
      }
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(wide <= 1, `the page does not scroll sideways (${wide}px over)`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await t.shot("paladin");
      await fillAndSave(3);
      let now = await stored();
      check(
        JSON.stringify(now.sheet.classes.map((entry) => [entry.id, entry.level])) === JSON.stringify([["fighter", 1], ["paladin", 2]]),
        `the paladin took the level (${JSON.stringify(now.sheet.classes)})`,
      );
      check((now.sheet.spellcasting?.prepared ?? []).length > 0, "the paladin's spells are saved");
      await eventually(async () => /Fighter 1 \/ Paladin 2/.test(await heading()), { timeoutMs: 20_000, label: "the new split on the page" });

      // The paladin's 3rd: its oath, asked by the paladin's own level, and
      // named after the paladin on the page.
      await levelUpTo(4);
      await t.tap(option("paladin"));
      await eventually(async () => (await shown('[data-level-up-sheet] [data-builder-target="multiclass"]').count()) === 1, { timeoutMs: 15_000, label: "the paladin's oath, asked" });
      check((await shown('[data-level-up-sheet] [data-builder-target="asi"]').count()) === 0, "character level 4 brings a paladin 3 no improvement");
      await fillAndSave(4);
      now = await stored();
      const oath = now.sheet.classes[1].subclass;
      check(Boolean(oath) && now.sheet.classes[1].level === 3 && !now.sheet.classes[0].subclass, `the oath is the paladin's (${JSON.stringify(now.sheet.classes)})`);
      await eventually(async () => (await heading()).includes(`Fighter 1 / Paladin 3 (${oath})`), { timeoutMs: 20_000, label: "the oath beside its own class" });

      // Edit the whole build puts the level in the class chosen here.
      await levelUpTo(5);
      await t.tap(option("paladin"));
      await eventually(async () => /class=paladin/.test((await shown("a[data-level-up-whole]").first().getAttribute("href")) ?? ""), { timeoutMs: 10_000, label: "the class in the link" });
      await t.tap(shown("a[data-level-up-whole]").first());
      await eventually(async () => /Fighter 1 \/ Paladin 4/.test((await shown("[data-finish-summary]").first().innerText()).replace(/\s+/g, " ")), {
        timeoutMs: 30_000,
        label: "the whole build with the level in the paladin",
      });
    } finally {
      await api.delete(`${base}/api/characters/${id}`);
    }
  },
};

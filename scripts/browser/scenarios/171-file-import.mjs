// "Import from a file" for the files other tools write (src/lib/format-import,
// src/app/workshop/file-import), on desktop and phone:
//
//   - A 5etools homebrew file picked on the workshop shelf opens a checklist
//     of its entries, grouped by kind with counts, read in the page and
//     checked by the server a batch at a time, arriving with motion. What
//     could not be read is said under each entry, a copy of a creature the
//     file lacks says what it was built on, a 2024 printing is marked, and
//     a creature offers its Match to SRD 5.1.
//   - A whole kind unticks with one tick, the button counts what is left,
//     and a licence picked lifts the line saying the entries stay private.
//   - The ticks go on to the bundle preview, and importing makes a workshop
//     whose shelf entries say they were converted from 5etools JSON, under
//     the licence picked, with the unticked kind left behind.
//   - Optional features come as option pools their class teaches, and the
//     import lands the class teaching the pool that came with it; a
//     species' swimming and climbing are its own speeds.
//   - A Fight Club 5e compendium opens its own checklist with its classes,
//     their subclasses, species, backgrounds and feats: the SRD 5.1's own
//     class, subclass, species, background and feat start unticked and say
//     so, a class says where its pick's options went, and Cancel closes it.
import fs from "node:fs";
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const fixture = (name) => fs.readFileSync(new URL(`../../fixtures/format-import/${name}`, import.meta.url));

export default {
  name: "file-import",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;

    await t.open("/workshop");
    const door = page.locator('[data-testid="bundle-import"]').locator("visible=true").first();
    await eventually(() => door.isVisible(), { timeoutMs: 30_000, label: "the shelf's import" });
    check(/Import from a file/.test((await door.textContent()) ?? ""), "the shelf's button is not called Import from a file");
    await door.locator('input[type="file"]').setInputFiles({ name: `Tales of the Mire ${stamp}.json`, mimeType: "application/json", buffer: fixture("fivetools-mire.json") });

    const review = page.locator('[data-testid="file-import-review"]').locator("visible=true").first();
    await eventually(() => review.isVisible(), { timeoutMs: 30_000, label: "the file's checklist" });
    // The list arrives moving, not as a jump.
    const moved = await review.evaluate((node) => node.getAnimations({ subtree: true }).length + (node.classList.contains("reveal") ? 1 : 0));
    check(moved > 0, "the checklist appeared without motion");
    check(/Tales of the Mire/.test((await review.textContent()) ?? ""), "the checklist does not name the source");
    check(/converted by Pip Marsh/.test((await review.textContent()) ?? ""), "the source's converter is not credited");
    const next = review.locator('[data-testid="file-import-continue"]');
    await eventually(async () => /^Review \d+ entries$/.test(((await next.textContent()) ?? "").trim()) && (await next.isEnabled()), { timeoutMs: 60_000, label: "every entry checked" });

    for (const kind of ["monster", "spell", "item", "feat", "background", "race", "option_pool", "class", "archetype", "table"]) {
      check((await review.locator(`[data-testid="file-import-group-${kind}"]`).count()) === 1, `no ${kind} group`);
    }
    const row = (name) => review.locator('[data-testid="file-import-entry"]').filter({ hasText: name }).first();
    // A row by its own name, never a longer name holding it ("Mudscale Shaman").
    const named = (name) => review.locator('[data-testid="file-import-entry"]').filter({ has: page.getByRole("checkbox", { name: `Import ${name}`, exact: true }) }).first();
    check(/copy of Goblin/.test((await row("Mire Goblin").textContent()) ?? ""), "a copy does not say what it was built on");
    check(!/speed/.test((await named("Mirefolk").textContent()) ?? ""), "a species' swimming and climbing are said as not kept");
    check(/2024 printing/.test((await row("Reed Stalker").textContent()) ?? ""), "a 2024 printing is not marked");
    check(/Taught by Bogwarden \(levels 2, 5, 9\)/.test((await named("Fen Secrets").textContent()) ?? ""), "an option pool does not say which class teaches it");
    check(/3 options of Eldritch Invocation/.test((await named("Fen Secrets").textContent()) ?? ""), "an option pool does not count its options");
    check(/names no list of options/.test((await named("Swamp Lore").textContent()) ?? ""), "an optional feature of no list does not say it came as a feat");
    check((await row("Bog Lurker").getByRole("button", { name: /Match to SRD 5\.1/ }).count()) <= 1, "a creature offers more than one Match to SRD 5.1");

    // One tick takes a whole kind away, and the button counts what is left.
    const before = Number(/(\d+)/.exec((await next.textContent()) ?? "")?.[1] ?? 0);
    const feats = review.locator('[data-testid="file-import-group-feat"]').getByRole("checkbox").first();
    await t.tap(feats);
    await eventually(async () => (await feats.getAttribute("aria-checked")) === "false", { label: "the feats unticked" });
    const after = Number(/(\d+)/.exec((await next.textContent()) ?? "")?.[1] ?? 0);
    check(after === before - 2, `unticking the feats left ${after} of ${before}`);

    // A licence lifts the line saying they stay private.
    check(/stays yours/.test((await review.textContent()) ?? ""), "the unknown licence does not say the entries stay private");
    await t.tap(review.getByRole("button", { name: /Licence/ }).first());
    await t.tap(page.getByRole("menu").getByText("CC-BY-4.0", { exact: true }));
    await eventually(async () => !/stays yours/.test((await review.textContent()) ?? ""), { label: "the private line lifted by a licence" });

    // Legible and passing axe in the night theme and the day one.
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    for (const mode of ["dark", "light"]) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
      await untilStill(page).catch(() => undefined);
      const found = await axeViolations(page, '[data-testid="file-import-review"]');
      check(found.length === 0, `the checklist fails axe in the ${mode} theme: ${found.map((entry) => `${entry.id} ${entry.help}`).join("; ")}`);
      await review.scrollIntoViewIfNeeded();
      await t.shot(`file-import-review-${mode}`);
    }
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);

    // On to the bundle preview, and in.
    await t.tap(next);
    const confirm = page.getByRole("button", { name: /^\s*Import it\s*$/ }).locator("visible=true").first();
    await eventually(() => confirm.isVisible(), { timeoutMs: 30_000, label: "the bundle preview" });
    await untilStill(page);
    await t.shot("file-import-bundle-preview");
    await t.tap(confirm);
    // The apps route by their own address: the new workshop is known by
    // its title, on the website by its address too.
    // The preview card wears the same title, so it must be gone first. An
    // arrival kept beside an entry of the same name already on the shelf
    // (another scenario's) is said in a notice first: it is read and closed.
    await eventually(
      async () => {
        const notice = page.getByRole("dialog").getByRole("button", { name: /^OK$/ }).locator("visible=true");
        if (await notice.count()) await t.tap(notice.first()).catch(() => undefined);
        return (
          (await page.getByRole("button", { name: /^\s*Import it\s*$/ }).count()) === 0 &&
          (/\/workshop\/[^/?]+/.test(page.url()) || (await page.getByRole("heading", { name: /Tales of the Mire/i }).locator("visible=true").count()) > 0)
        );
      },
      { timeoutMs: 30_000, label: "the new workshop" },
    );
    await untilStill(page).catch(() => undefined);
    await eventually(async () => {
      const response = await api.get(`${base}/api/homebrew`);
      const entries = (await response.json()).entries ?? [];
      const hex = entries.find((entry) => entry.name === "Mire Hex");
      const lurker = entries.find((entry) => entry.kind === "monster" && entry.name === "Bog Lurker");
      return hex?.data.provenance?.format === "5etools JSON" && hex.data.provenance.licence === "cc-by-4.0" && lurker?.data.provenance?.source === "Tales of the Mire";
    }, { timeoutMs: 20_000, label: "the shelf's converted entries saying where they came from" });
    const shelf = (await (await api.get(`${base}/api/homebrew`)).json()).entries ?? [];
    // The class teaches the pool that landed beside it, by its id here; the
    // species keeps its swimming and climbing as speeds.
    const ofThisRun = (entry) => entry.data?.provenance?.file?.includes(stamp);
    const secrets = shelf.find((entry) => entry.kind === "option_pool" && entry.name === "Fen Secrets" && ofThisRun(entry));
    const warden = shelf.find((entry) => entry.kind === "class" && entry.name === "Bogwarden" && ofThisRun(entry));
    check(secrets && secrets.data.options.length === 3, "the option pool did not land with its options");
    check(warden?.data.pools?.[0]?.pool === secrets?.id, `the class does not teach the pool that landed with it: ${JSON.stringify(warden?.data.pools)}`);
    const folk = shelf.find((entry) => entry.kind === "race" && entry.name === "Mirefolk" && ofThisRun(entry));
    check(folk?.data.speed?.swim === 30 && folk?.data.speed?.climb === "walk", `the species' speeds did not land: ${JSON.stringify(folk?.data.speed)}`);
    check(!shelf.some((entry) => entry.name === "Marsh Strider" && entry.data.provenance?.file?.includes(stamp)), "an unticked feat was imported");

    // A Fight Club 5e compendium opens its own checklist; Cancel closes it.
    await t.open("/workshop");
    await eventually(() => door.isVisible(), { timeoutMs: 30_000, label: "the shelf again" });
    await door.locator('input[type="file"]').setInputFiles({ name: `compendium-${stamp}.xml`, mimeType: "text/xml", buffer: fixture("fight-club.xml") });
    await eventually(async () => /Silt Crab/.test((await review.textContent().catch(() => "")) ?? ""), { timeoutMs: 30_000, label: "the compendium's checklist" });
    check(/Fight Club 5e XML/.test((await review.textContent()) ?? ""), "the checklist does not name the format");
    await eventually(async () => /^Review \d+ entries$/.test(((await next.textContent()) ?? "").trim()) && (await next.isEnabled()), { timeoutMs: 60_000, label: "every compendium entry checked" });
    for (const kind of ["option_pool", "class", "archetype", "race", "background", "feat"]) {
      check((await review.locator(`[data-testid="file-import-group-${kind}"]`).count()) === 1, `the compendium has no ${kind} group`);
    }
    for (const name of ["Fighter", "Champion", "Dwarf (Hill)", "Acolyte", "Grappler Variant"]) {
      const tick = review.getByRole("checkbox", { name: `Import ${name}`, exact: true });
      check((await tick.getAttribute("aria-checked")) === "false", `${name}, the SRD's own, starts ticked`);
    }
    check(/already has the class Fighter/.test((await review.textContent()) ?? ""), "the SRD 5.1 class is not named beside the file's");
    check((await review.getByRole("checkbox", { name: "Import Tidewarden", exact: true }).getAttribute("aria-checked")) === "true", "the file's own class starts unticked");
    check(/option pool Fighting Style, one pick at level 2/.test((await named("Tidewarden").textContent()) ?? ""), "a class does not say its pick's options are a pool it teaches");
    check(/subclass of Tidewarden/.test((await named("Oath of the Reef").textContent()) ?? ""), "a subclass does not name its class");
    check(!/speed/.test((await named("Mudscale").textContent()) ?? ""), "a species says its swimming is not kept");
    await named("Fighting Style").scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    await t.shot("file-import-compendium-pool");
    await review.locator('[data-testid="file-import-group-class"]').scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    await t.shot("file-import-compendium-options");
    await t.tap(review.getByRole("button", { name: /^Cancel$/ }));
    await eventually(async () => (await page.locator('[data-testid="file-import-review"]').count()) === 0, { label: "the checklist closed" });

    // What came in leaves the shelf again: the scenarios share one account,
    // and another counts that account's creatures.
    const mine = ((await (await api.get(`${base}/api/homebrew`)).json()).entries ?? []).filter((entry) => entry.data?.provenance?.format === "5etools JSON");
    for (const entry of mine) await api.delete(`${base}/api/homebrew/${entry.id}?purge=1`).catch(() => undefined);
  },
};

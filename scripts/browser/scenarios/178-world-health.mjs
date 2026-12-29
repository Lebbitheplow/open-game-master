// World Health (src/app/workshop/world/HealthView.tsx): the one list of what
// is wrong or unfinished in a world, found by code. On a server with no text
// model, a workshop holds a woman who dies before she is born, her son born
// before her and named in an event before his own birth, a town nobody lives
// in, a crew with no members, a secret nobody keeps and more artifacts with
// nothing filled in than one page of the list shows. The World's rail offers
// "World health" with the number of contradictions on it. The view lists
// each problem under its kind with the entry as a button, tags the draft,
// shows the long kind a step at a time, opens Secrets from a secret's row,
// an entry from its own, and from an event's row that one event on the
// Timeline, ready to edit. A date put right takes its row off the list,
// and an empty world reads as clean. "Leave it" on a row moves it to the
// "Left alone" fold at the foot of the list and out of the rail's count,
// the choice is still there after a reload, "Bring back" returns the row,
// and a silence is forgotten with its finding: the same mistake made again
// is listed again. The list passes axe in the night and day themes, with
// the fold open too, and on a phone it does not scroll sideways and its
// entry buttons are a finger tall.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

async function inTheme(page, theme) {
  await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
  await untilStill(page);
}

const year = (yearNum) => ({ calendarId: "", yearNum, year: "" });
const ARTIFACTS = 52;

export default {
  name: "world-health",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root } = t;
    const stamp = Date.now().toString(36);
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    const workshop = async (title) => {
      const made = await api.post(`${base}/api/workshops`, { data: { title, description: "" } });
      check(made.ok(), `a workshop for the check (${made.status()})`);
      return (await made.json()).workshop.id;
    };
    const id = await workshop(`Salt coast ${stamp}`);
    const bare = await workshop(`Blank slate ${stamp}`);
    const campaign = `${base}/api/campaigns/${id}`;
    try {
      const entry = async (typeId, name, more = {}) => {
        const made = await api.post(`${campaign}/world/entities`, { data: { typeId, name } });
        check(made.ok(), `the entry ${name} was made (${made.status()})`);
        const entity = (await made.json()).entity;
        if (Object.keys(more).length) {
          const saved = await api.patch(`${campaign}/world/entities/${encodeURIComponent(entity.ref)}`, { data: more });
          check(saved.ok(), `the entry ${name} was filled in (${saved.status()})`);
        }
        return entity;
      };
      const maren = await entry("t_character", `Maren ${stamp}`, { fields: { f_born: year(120), f_died: year(90) }, canon: "draft" });
      const kit = await entry("t_character", `Kit ${stamp}`, { fields: { f_born: year(80), f_died: year(140) } });
      await entry("t_location", `Gullhaven ${stamp}`, { fields: { f_ruler: "The harbour council" } });
      await entry("t_faction", `The Tallow Crew ${stamp}`, { fields: { f_seat: "The old chandlery" } });
      for (let at = 1; at <= ARTIFACTS; at += 1) await entry("t_artifact", `Relic ${String(at).padStart(2, "0")} ${stamp}`);
      const patched = await api.patch(`${campaign}/world`, {
        data: {
          links: [{ id: "l_parent", from: maren.ref, to: kit.ref, label: "parent of", veracity: "known", oneway: false, rank: "" }],
          events: [
            { id: "ev_founding", title: "The founding", body: "", era: "", when: year(60), refs: [kit.ref], canon: "canon" },
            { id: "ev_fair", title: "The harvest fair", body: "", era: "", when: year(100), refs: [kit.ref], canon: "canon" },
          ],
          secrets: [{ id: "sec_codes", title: "The warden sold the codes", subject: "", notes: "", knownBy: [], partyKnows: false }],
        },
      });
      check(patched.ok(), `the link, the event and the secret saved (${patched.status()})`);

      // The view is offered though this server has no text model.
      const capabilities = await (await api.get(`${base}/api/capabilities`)).json();
      check(!capabilities.story?.configured, "the server under test has no text model, so this run shows the view needs none");
      await t.open(`/workshop/${id}?system=world&view=health`);
      const view = page.locator(`${root}[data-testid="world-health"]`).locator("visible=true");
      await view.waitFor({ timeout: 30_000 });
      const cell = page.locator(`${root}[data-tour="world-view-health"]`).locator("visible=true");
      check((await cell.getAttribute("aria-current")) === "page", "the rail marks World health as the open view");
      // Dies before born, the event before Kit's birth, Kit born before Maren.
      await eventually(async () => /World health\s*3$/i.test(((await cell.textContent()) ?? "").trim()), { label: `the rail's count of contradictions: ${await cell.textContent()}` });
      check((await page.locator(`${root}[data-tour="world-view-ask"]`).count()) === 0, "Ask is hidden with no text model, and World health is not");

      const contradictions = view.getByRole("region", { name: "Contradictions", exact: true });
      const loose = view.getByRole("region", { name: "Loose ends", exact: true });
      const kind = (name) => view.locator(`[data-health-kind="${name}"]`);
      const rowText = async (name) => ((await kind(name).locator("li").first().textContent()) ?? "").replace(/\s+/g, " ");
      check(/Dies 30 years before being born\./.test(await rowText("dies-before-born")), `the inverted life says how far: ${await rowText("dies-before-born")}`);
      check(/Draft/i.test(await rowText("dies-before-born")), "the draft entry is tagged");
      check(/Takes part in "The founding" 20 years before being born\./.test(await rowText("event-outside-life")), `the event outside a life: ${await rowText("event-outside-life")}`);
      check(new RegExp(`Born 40 years before their parent, Maren ${stamp}\\.`).test(await rowText("born-before-parent")), `the child before the parent: ${await rowText("born-before-parent")}`);
      check(/That parent is a draft\./.test(await rowText("born-before-parent")), "the draft parent is said to be one");
      check((await contradictions.locator("li").count()) === 3, "three contradictions are listed");
      check(/Nobody lives here and nothing is located here\./.test(await rowText("empty-place")), `the empty town: ${await rowText("empty-place")}`);
      check(/Nobody is a member\./.test(await rowText("empty-faction")), `the crew with no members: ${await rowText("empty-faction")}`);
      check(/Nobody keeps the secret "The warden sold the codes"\./.test(await rowText("unkept-secret")), `the secret nobody keeps: ${await rowText("unkept-secret")}`);
      check((await loose.getByRole("heading", { name: /Places with nobody in them/ }).count()) === 1, "each kind has its own heading");

      // The long kind shows a step, then the rest.
      const blank = kind("blank-fields");
      check((await blank.locator("li").count()) === 50, `the long kind shows its first fifty: ${await blank.locator("li").count()}`);
      check(/Nothing filled in yet: Made by\./.test(await rowText("blank-fields")), `an entry with nothing filled in names the fields: ${await rowText("blank-fields")}`);
      const more = blank.getByRole("button", { name: `Show 2 more of ${ARTIFACTS}` });
      await more.scrollIntoViewIfNeeded();
      await more.click();
      await eventually(async () => (await blank.locator("li").count()) === ARTIFACTS, { label: "the rest of the long kind" });
      check((await blank.getByRole("button", { name: /^Show / }).count()) === 0, "nothing more to show once every row is out");

      await contradictions.scrollIntoViewIfNeeded();
      for (const theme of ["dark", "light"]) {
        await inTheme(page, theme);
        const found = await axeViolations(page, `${root}[data-testid="world-health"]`);
        check(!found.length, `axe on World health by ${theme === "dark" ? "night" : "day"}: ${found.map((violation) => `${violation.id}: ${violation.help}`).join("; ").slice(0, 400)}`);
        await t.shot(`list-${theme}`);
      }
      await inTheme(page, "dark");
      // In another language a built-in type's fields read in it too.
      await page.evaluate(() => {
        window.localStorage.setItem("odm.locale", "de");
        document.cookie = "odm_locale=de; path=/; max-age=3600; SameSite=Lax";
      });
      await t.open(`/workshop/${id}?system=world&view=health`);
      await eventually(async () => /Noch nichts ausgefüllt: /.test(await rowText("blank-fields")), { timeoutMs: 30_000, label: "the list in German" });
      check(!/Made by/.test(await rowText("blank-fields")), `the field's name is in German: ${await rowText("blank-fields")}`);
      check(/Weltprüfung/i.test((await cell.textContent()) ?? ""), `the rail names the view in German: ${await cell.textContent()}`);
      await t.shot("list-german");
      await page.evaluate(() => {
        window.localStorage.removeItem("odm.locale");
        document.cookie = "odm_locale=; path=/; max-age=0; SameSite=Lax";
      });
      await t.open(`/workshop/${id}?system=world&view=health`);
      await view.waitFor({ timeout: 30_000 });
      const marenButton = kind("dies-before-born").getByRole("button", { name: `Maren ${stamp}` });
      if (t.viewport === "phone") {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(overflow <= 1, `World health scrolls sideways on a phone by ${overflow}px`);
        const box = await marenButton.boundingBox();
        check(box && box.height >= 40, `an entry's button is ${box?.height}px tall on a phone`);
        const link = await kind("unkept-secret").getByRole("button", { name: "Open Secrets" }).boundingBox();
        check(link && link.height >= 40, `"Open Secrets" is ${link?.height}px tall on a phone`);
      }

      // The keyboard reaches a row's button and opens the entry with it.
      await marenButton.focus();
      check(await marenButton.evaluate((element) => element === document.activeElement), "an entry's button takes the keyboard's focus");
      await page.keyboard.press("Enter");
      await eventually(async () => (await t.url()).searchParams.get("entry") === maren.ref && (await t.url()).searchParams.get("view") === "wiki", { label: "the entry opening from its row" });

      // A secret's row opens Secrets, where its keepers are set.
      await t.open(`/workshop/${id}?system=world&view=health`);
      await view.waitFor({ timeout: 30_000 });
      await kind("unkept-secret").getByRole("button", { name: "Open Secrets" }).click();
      await eventually(async () => (await t.url()).searchParams.get("view") === "secrets", { label: "Secrets opening from a secret's row" });

      // An event's row opens that event on the Timeline, its form open in
      // its place on the line; the other event stays a row.
      await t.open(`/workshop/${id}?system=world&view=health`);
      await view.waitFor({ timeout: 30_000 });
      const openEvent = kind("event-outside-life").getByRole("button", { name: "Open The founding", exact: true });
      if (t.viewport === "phone") {
        const box = await openEvent.boundingBox();
        check(box && box.height >= 40, `an event's "Open" is ${box?.height}px tall on a phone`);
      }
      await openEvent.focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await t.url()).searchParams.get("view") === "timeline", { label: "the Timeline opening from an event's row" });
      const what = page.locator(`${root}input[aria-label="What happened"]`).locator("visible=true");
      await what.waitFor({ timeout: 30_000 });
      check((await what.count()) === 1 && (await what.inputValue()) === "The founding", `the event's own form is open: ${await what.inputValue()}`);
      check(await what.evaluate((element) => element === document.activeElement), "the keyboard is in the opened event's form");
      const line = page.locator(`${root}ol[aria-label="Timeline"]`).locator("visible=true");
      check((await line.getByText("The harvest fair", { exact: true }).count()) === 1, "the other event is still a row on the line");
      await t.shot("event-opened");
      // The ask is spent: leaving the Timeline and coming back opens nothing.
      await page.locator(`${root}[data-tour="world-view-health"]`).locator("visible=true").click();
      await view.waitFor({ timeout: 30_000 });
      await page.locator(`${root}[data-tour="world-view-timeline"]`).locator("visible=true").click();
      await line.waitFor({ timeout: 30_000 });
      check((await page.locator(`${root}input[aria-label="What happened"]`).locator("visible=true").count()) === 0, "coming back to the Timeline opens no form");

      // Leave it: the row moves to the fold at the foot, and out of the count.
      await t.open(`/workshop/${id}?system=world&view=health`);
      await view.waitFor({ timeout: 30_000 });
      const left = view.locator('[data-testid="world-health-left"]');
      const leftSays = async () => ((await left.locator("summary").textContent().catch(() => "")) ?? "").trim();
      const leaveFirst = (name) => kind(name).locator("li").first().getByRole("button", { name: "Leave it", exact: true });
      check((await left.count()) === 0, "nothing is left alone yet, so there is no fold");
      // The buttons wait for the host to say it keeps the choice.
      await leaveFirst("dies-before-born").waitFor({ timeout: 30_000 });
      check((await view.getByRole("button", { name: "Leave it", exact: true }).count()) === 3 + 1 + 1 + 1 + 50, "every row offers to be left");
      if (t.viewport === "phone") {
        const box = await leaveFirst("dies-before-born").boundingBox();
        check(box && box.height >= 40, `"Leave it" is ${box?.height}px tall on a phone`);
      }
      await leaveFirst("dies-before-born").click();
      await eventually(async () => (await leftSays()) === "Left alone (1)", { label: `the fold counting one: ${await leftSays()}` });
      await eventually(async () => /World health\s*2$/i.test(((await cell.textContent()) ?? "").trim()), { label: `the rail not counting a contradiction left alone: ${await cell.textContent()}` });
      check((await kind("dies-before-born").count()) === 0, "the row left alone is out of its list, and its kind with it");
      check(/Contradictions\s*2/.test((await contradictions.getByRole("heading", { name: /Contradictions/ }).textContent()) ?? ""), "the list's own count is of what is shown");
      await leaveFirst("empty-place").click();
      await eventually(async () => (await leftSays()) === "Left alone (2)", { label: `the fold counting two: ${await leftSays()}` });
      check(!(await left.locator("li").first().isVisible()), "the fold starts closed");

      // Still left alone after the world is read again, for anyone who edits it.
      await t.open(`/workshop/${id}?system=world&view=health`);
      await view.waitFor({ timeout: 30_000 });
      await eventually(async () => (await leftSays()) === "Left alone (2)", { label: `the fold after a reload: ${await leftSays()}` });
      await eventually(async () => /World health\s*2$/i.test(((await cell.textContent()) ?? "").trim()), { label: `the rail after a reload: ${await cell.textContent()}` });
      const summary = left.locator("summary");
      await summary.scrollIntoViewIfNeeded();
      await summary.focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await left.locator("li").count()) === 2 && (await left.locator("li").first().isVisible()), { label: "the fold opening from the keyboard" });
      const leftText = ((await left.textContent()) ?? "").replace(/\s+/g, " ");
      check(/Dies 30 years before being born\./.test(leftText) && /Nobody lives here and nothing is located here\./.test(leftText), `the fold says what each one is: ${leftText}`);
      check(new RegExp(`Maren ${stamp}`).test(leftText) && new RegExp(`Gullhaven ${stamp}`).test(leftText), "the fold names the entries, each still a door to its own");
      await left.locator("li").last().scrollIntoViewIfNeeded();
      for (const theme of ["dark", "light"]) {
        await inTheme(page, theme);
        const found = await axeViolations(page, `${root}[data-testid="world-health"]`);
        check(!found.length, `axe on the open fold by ${theme === "dark" ? "night" : "day"}: ${found.map((violation) => `${violation.id}: ${violation.help}`).join("; ").slice(0, 400)}`);
        await t.shot(`left-alone-${theme}`);
      }
      await inTheme(page, "dark");
      if (t.viewport === "phone") {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(overflow <= 1, `the open fold scrolls sideways on a phone by ${overflow}px`);
        const box = await left.getByRole("button", { name: "Bring back", exact: true }).first().boundingBox();
        check(box && box.height >= 40, `"Bring back" is ${box?.height}px tall on a phone`);
      }

      // Bring back: the town is a loose end again.
      await left.locator("li").filter({ hasText: `Gullhaven ${stamp}` }).getByRole("button", { name: "Bring back", exact: true }).click();
      await eventually(async () => (await leftSays()) === "Left alone (1)", { label: `the fold after bringing one back: ${await leftSays()}` });
      await eventually(async () => (await kind("empty-place").locator("li").count()) === 1, { label: "the town back among the loose ends" });

      // The date put right: the row is gone, and the rail counts one fewer.
      const fixed = await api.patch(`${campaign}/world/entities/${encodeURIComponent(maren.ref)}`, { data: { fields: { f_born: year(40), f_died: year(90) } } });
      check(fixed.ok(), `Maren's birth was put right (${fixed.status()})`);
      await t.open(`/workshop/${id}?system=world&view=health`);
      await view.waitFor({ timeout: 30_000 });
      await eventually(async () => (await contradictions.locator("li").count()) === 1, { label: "the fixed rows leaving the list" });
      check((await kind("dies-before-born").count()) === 0 && (await kind("born-before-parent").count()) === 0, "a kind with nothing left is not drawn");
      await eventually(async () => /World health\s*1$/i.test(((await cell.textContent()) ?? "").trim()), { label: `the rail counting one contradiction: ${await cell.textContent()}` });
      // Maren's silence went with her finding: the fold is gone, and the
      // same mistake made again is a contradiction again, not one left alone.
      check((await left.count()) === 0, "a silence is forgotten once its finding is gone");
      const broken = await api.patch(`${campaign}/world/entities/${encodeURIComponent(maren.ref)}`, { data: { fields: { f_born: year(120), f_died: year(90) } } });
      check(broken.ok(), `Maren's birth was put wrong again (${broken.status()})`);
      await t.open(`/workshop/${id}?system=world&view=health`);
      await view.waitFor({ timeout: 30_000 });
      await eventually(async () => (await kind("dies-before-born").locator("li").count()) === 1, { label: "the mistake made again is listed again" });
      check((await left.count()) === 0, "and it is not left alone");
      await eventually(async () => /World health\s*3$/i.test(((await cell.textContent()) ?? "").trim()), { label: `the rail counting it again: ${await cell.textContent()}` });

      // A world with nothing in it is clean.
      await t.open(`/workshop/${bare}?system=world&view=health`);
      const clean = page.locator(`${root}[data-testid="world-health-clean"]`).locator("visible=true");
      await clean.waitFor({ timeout: 30_000 });
      check(/The world is clean/.test((await clean.textContent()) ?? ""), "an empty world reads as clean");
      check(/^World health$/i.test(((await page.locator(`${root}[data-tour="world-view-health"]`).locator("visible=true").textContent()) ?? "").trim()), "a clean world's rail carries no number");
      await t.shot("clean");
    } finally {
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
      await api.delete(`${base}/api/workshops/${bare}`).catch(() => {});
    }
  },
};

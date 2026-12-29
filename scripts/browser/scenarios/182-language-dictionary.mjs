// A language's dictionary (issue #1609), from its author's form to each
// seat's use of it, on desktop and phone, on the website and in the app's
// screens:
//
//   - the workshop's language form takes a list a word to a line, counts what
//     it read and names a line with no meaning; clean under axe by day and
//     night, and a finger's size on a phone;
//   - a page written in the language is put into it by the server: a player
//     whose hero does not read it sees that writing and none of the words;
//   - one whose hero does reads the words, turns to the writing and back, taps
//     a word of the language in the story for its meaning and how it is said,
//     and opens and searches the dictionary from the page and from the sheet;
//   - the seat that does not read the second language is never sent its
//     dictionary.
import { axeViolations, check, eventually, laidOutBox, newContext, signIn, untilStill } from "../lib.mjs";

const REED = [
  "sela = water, river (SEH-lah)",
  "oru = friend (OH-roo)",
  "vael = moon (VAH-el)",
  "k'tar = gate (kuh-TAR)",
  "miru = to speak (MEE-roo)",
  "tolan = to open (toh-LAHN)",
  "luthien = night",
  "gorim = stone",
  "brao = bread",
].join("\n");
const GUIDE = "The first syllable is always the strong one.";
const WORDS = "Speak to the friend of Aldric at the gate.";
const SECOND = "The heir sleeps under the harbor.";

export default {
  name: "language-dictionary",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const tableId = ids.dictionaryTables[viewport];
    const campaign = `${base}/api/campaigns/${tableId}`;
    const reed = `Reedspeech ${viewport}`;
    const stone = `Stonecant ${viewport}`;
    const open = `The Reed Letter ${viewport}`;
    const shut = `The Stone Letter ${viewport}`;
    const made = [];
    let workshopId = null;
    const themed = async (where, scope, name, shot) => {
      for (const theme of ["dark", "light"]) {
        await where.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(where).catch(() => undefined);
        const serious = (await axeViolations(where, scope)).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
        check(!serious.length, `axe finds nothing serious on the ${name} by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
        await shot(`${name}-${theme === "dark" ? "night" : "day"}`);
      }
      await where.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    };
    const post = async (path, data) => {
      const response = await api.post(path, { data });
      const answer = await response.json().catch(() => ({}));
      check(response.ok(), `${path} (${JSON.stringify(answer).slice(0, 300)})`);
      return answer;
    };
    const invoke = async (name, args) => {
      const answer = await post(`${campaign}/dm/invoke`, { name, args });
      check(!answer.result?.error, `${name} (${JSON.stringify(answer).slice(0, 300)})`);
      return answer.result;
    };
    const mine = async () => ((await (await api.get(`${base}/api/homebrew`)).json()).entries ?? []).filter((entry) => entry.kind === "language" && [reed, stone].includes(entry.name));
    const playerContext = await newContext(page.context().browser(), viewport, { app: false });
    try {
      // ---- the author's form ----
      await post(`${base}/api/profile/tours`, { finished: [{ id: "workshop-homebrew", version: 1, how: "ended" }] });
      workshopId = (await post(`${base}/api/workshops`, { title: `Reed words ${viewport}`, description: "" })).workshop.id;
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: /^Languages/ }));
      const fresh = page.locator(`${root}[data-tour="homebrew-new"]`).locator("visible=true").first();
      await eventually(async () => /New language/.test(await fresh.innerText()), { timeoutMs: 10_000, label: "New language" });
      await t.tap(fresh);
      const editor = page.getByRole("dialog").last();
      const list = editor.getByLabel(/^Dictionary/);
      const guide = editor.getByLabel(/^Pronunciation and grammar/);
      await eventually(() => list.isVisible(), { timeoutMs: 20_000, label: "the dictionary's box" });
      check((await list.inputValue()) === "" && (await guide.inputValue()) === "", "both start empty");
      await list.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("form-default");
      await editor.getByLabel("Name", { exact: true }).fill(reed);
      await list.fill(`${REED}\nnouns`);
      const read = editor.locator('[data-testid="dictionary-read"]');
      await eventually(async () => /^9 words · No meaning yet: nouns$/.test((await read.innerText()).trim()), { timeoutMs: 5_000, label: "what the list was read as" });
      await guide.fill(GUIDE);
      await list.scrollIntoViewIfNeeded();
      await themed(page, '[role="dialog"]', "form", (shot) => t.shot(shot));
      await list.fill(REED);
      await t.tap(editor.locator('[data-tour="homebrew-save"]'));
      await eventually(async () => (await mine())[0]?.data?.dictionary === REED, { timeoutMs: 20_000, label: "the dictionary kept" });
      await post(`${base}/api/homebrew`, { kind: "language", name: stone, data: { desc: "Cut, not spoken.", dictionary: "dorn = harbor\nkhaz = stone\nurgu = king" } });

      // ---- two pages on the table ----
      for (const [title, language, words] of [[open, reed, WORDS], [shut, stone, SECOND]]) {
        made.push((await post(`${campaign}/lore`, { category: "history", title, body: `A folded page.\n\n:::language ${language}\n${words}\n:::`, tags: [], visibility: "party" })).entry.id);
      }
      await signIn(playerContext, base, ids.player, ids.password);
      const seat = await playerContext.newPage();
      const playerShot = (shot) => seat.screenshot({ path: t.shotPath(shot) });
      const press = (target) => (viewport === "phone" ? target.tap() : target.click());
      await seat.goto(`${base}/campaigns/${tableId}`, { waitUntil: "networkidle", timeout: 120_000 });
      const sent = await (await playerContext.request.get(`${campaign}/languages`)).json();
      check(JSON.stringify(sent.languages.map((entry) => entry.name)) === JSON.stringify([reed]), `the player is sent the one dictionary their hero reads (${JSON.stringify(sent).slice(0, 200)})`);

      // The page the hero does not read: its writing, never its words.
      await invoke("show_handout", { lore: shut });
      const handout = (where, title) => where.getByRole("dialog", { name: title }).last();
      const sealed = handout(seat, shut).locator('[data-testid="sealed-writing"]');
      await eventually(async () => (await sealed.locator('[data-testid="as-written"]').innerText()).trim().length > 10, { timeoutMs: 30_000, label: "the page as it is written" });
      const writing = await sealed.locator('[data-testid="as-written"]').innerText();
      check(/dorn/i.test(writing) && !/heir|harbor/i.test(writing), `the dictionary's word is there and the page's own are not ("${writing}")`);
      check(!(await seat.content()).includes("heir sleeps"), "the words are not in the player's page");
      check((await sealed.getByRole("button").count()) === 0, "no dictionary and no other side to turn to");
      await themed(seat, '[data-testid="sealed-writing"]', "player-sealed", playerShot);
      await invoke("dismiss_handout", {});

      // The page the hero reads: the words, and the writing at a press. The GM
      // is seated first: a page is laid before the seats that are there.
      await t.open(`/campaigns/${tableId}`);
      await eventually(() => page.locator(`${root}[data-tour="tab-party"]`).locator("visible=true").count(), { timeoutMs: 30_000, label: "the GM at the table" });
      await invoke("show_handout", { lore: open });
      const passage = handout(seat, open).locator('[data-testid="language-writing"]');
      await eventually(async () => (await passage.innerText()).includes(WORDS), { timeoutMs: 30_000, label: "the words for a reader" });
      const turn = passage.getByRole("button", { name: "As it is written" });
      const book = passage.getByRole("button", { name: "Dictionary" });
      for (const door of viewport === "phone" ? [turn, book] : []) {
        const box = await laidOutBox(door);
        check(box && box.height >= 39.5, `a finger's size (${box?.height}px)`);
      }
      await themed(seat, '[data-testid="language-writing"]', "player-words", playerShot);
      await press(turn);
      const asWritten = passage.locator('[data-testid="as-written"]');
      await eventually(async () => /^Miru .*oru.*k'tar\.$/s.test((await asWritten.innerText()).trim()), { timeoutMs: 5_000, label: "the page as it is written, for a reader" });
      check((await turn.getAttribute("aria-pressed")) === "true", "the turn says it is on");
      await themed(seat, '[data-testid="language-writing"]', "player-as-written", playerShot);
      // A word on the page, by the keyboard: what it means and how it is said.
      const dialog = seat.locator('[data-testid="language-book"]');
      const word = asWritten.getByRole("button", { name: "oru" });
      await word.focus();
      await seat.keyboard.press("Enter");
      await eventually(async () => /friend/.test(await dialog.innerText()) && /OH-roo/.test(await dialog.innerText()), { timeoutMs: 10_000, label: "the word's meaning" });
      await untilStill(seat);
      await playerShot("player-word");
      await press(dialog.getByRole("button", { name: "Open the dictionary" }));
      const search = dialog.getByRole("searchbox", { name: "Search the dictionary" });
      await eventually(async () => (await search.count()) && (await dialog.innerText()).includes(GUIDE), { timeoutMs: 10_000, label: "the whole dictionary" });
      await themed(seat, '[data-testid="language-book"]', "player-book", playerShot);
      await search.fill("moon");
      await eventually(async () => (await dialog.getByRole("listitem").count()) === 1 && /vael/.test(await dialog.innerText()), { timeoutMs: 5_000, label: "found by its meaning" });
      await search.fill("zzz");
      await eventually(async () => /No word like that is in it\./.test(await dialog.innerText()), { timeoutMs: 5_000, label: "a word that is not there" });
      await seat.keyboard.press("Escape");
      await eventually(async () => (await dialog.count()) === 0, { timeoutMs: 5_000, label: "the dictionary closed" });
      check((await passage.count()) === 1, "the page is still open under it");

      // The GM's own page, in the app's screens where this run is the app's.
      const gmPassage = handout(page, open).locator('[data-testid="language-writing"]');
      await eventually(async () => (await gmPassage.innerText()).includes(WORDS), { timeoutMs: 30_000, label: "the GM's page" });
      await t.tap(gmPassage.getByRole("button", { name: "As it is written" }));
      await eventually(async () => /oru/.test(await gmPassage.locator('[data-testid="as-written"]').innerText()), { timeoutMs: 5_000, label: "the GM's page as it is written" });
      await untilStill(page);
      await t.shot("gm-as-written");
      await invoke("dismiss_handout", {});
      await eventually(async () => (await handout(page, open).count()) === 0 && (await handout(seat, open).count()) === 0, { timeoutMs: 15_000, label: "the page put away" });

      // ---- the story ----
      await post(`${campaign}/dm/narrate`, { content: "The ferryman lifts his lamp. \u201cSela oru,\u201d he calls, and waits." });
      const told = (where, scope) => where.locator(`${scope}[data-testid="language-word"]`).filter({ hasText: /^oru$/ }).locator("visible=true").last();
      await eventually(() => told(page, root).count(), { timeoutMs: 30_000, label: "the word marked in the GM's story" });
      await eventually(() => told(seat, "").count(), { timeoutMs: 30_000, label: "the word marked in the player's story" });
      await untilStill(seat).catch(() => undefined);
      await playerShot("player-story");
      await press(told(seat, ""));
      await eventually(async () => /friend/.test(await dialog.innerText()), { timeoutMs: 10_000, label: "the story's word looked up" });
      await seat.keyboard.press("Escape");

      // ---- the sheet ----
      const card = page.locator(`${root}button[title="View full character sheet"]`).filter({ hasText: "Ilse Marrow" }).locator("visible=true").first();
      for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
        if (await card.count()) break;
        const door = page.locator(selector).locator("visible=true").first();
        if (await door.count()) {
          await t.tap(door);
          await eventually(() => card.count(), { timeoutMs: 1_500 }).catch(() => 0);
        }
      }
      await eventually(() => card.count(), { timeoutMs: 30_000, label: "the hero's card" });
      await t.tap(card);
      const language = page.locator(`${root}[data-testid="sheet-language-book"]`).locator("visible=true").first();
      await eventually(() => language.count(), { timeoutMs: 20_000, label: "the language on the sheet" });
      check((await language.innerText()).trim() === reed, "the sheet's language opens its dictionary");
      await language.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("sheet");
      await t.tap(language);
      const gmBook = page.locator('[data-testid="language-book"]');
      await eventually(async () => (await gmBook.innerText()).includes(GUIDE), { timeoutMs: 10_000, label: "the dictionary from the sheet" });
      await themed(page, '[data-testid="language-book"]', "sheet-book", (shot) => t.shot(shot));
    } finally {
      await playerContext.close().catch(() => {});
      await api.post(`${campaign}/dm/invoke`, { data: { name: "dismiss_handout", args: {} } }).catch(() => {});
      for (const id of made) await api.delete(`${campaign}/lore/${id}`).catch(() => {});
      for (const entry of await mine().catch(() => [])) await api.delete(`${base}/api/homebrew/${entry.id}`).catch(() => {});
      if (workshopId) await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

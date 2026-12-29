// Issue 1612: a passage streamed as plain prose and, a moment after its last
// word, was drawn again as speaker cards: the whole of it jumped under a reader
// halfway through, faded in over itself, and the log scrolled to its end. The
// cards also cut a sentence into three. Now the draft is laid out as the
// passage it becomes, the line being read keeps its place when the passage
// lands (dice cards over it, a speaker the draft did not know), and a reader
// who wants no cards says so once, beside the reading font.
// The stream is scripted, put through the page's own listener as in
// transcript-follow (116).
import { axeViolations, check, eventually, sleep, untilStill } from "../lib.mjs";

const SPLIT = "Then neither door need go unwatched,";
const REST = "Your party goes in by the cistern.";
const HOLLOW = "Nobody has oiled these hinges in years.";
const FILLER = "The ferryman lifts his lantern and the river answers with a slow cold breath of fog. ";
const OPENING = `"${SPLIT}" says Quarion, and she draws two neat arrows that close on the rooms from either end. "${REST}"`;
const MARK = "The brass compass on the table swings north and stays there";
const PASSAGE = [OPENING, FILLER.repeat(12).trim(), `${MARK}. ${FILLER.repeat(2).trim()}`, `A stranger tries the door. "${HOLLOW}"`, FILLER.repeat(12).trim()].join("\n\n");
// Short enough for the pane to have no room to scroll and make up for a change.
const SHORT = [OPENING, `${MARK}. ${FILLER.trim()}`].join("\n\n");
const ROLL = "11111111-2222-4333-8444-555555555555";
const quarion = { kind: "npc", id: "npc-steady-quarion", name: "Quarion" };
const stranger = { kind: "npc", id: "npc-steady-stranger", name: "Hollis" };

function plant() {
  if (window.__story) return;
  const streams = new Set();
  const listen = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (type === "dm_delta") streams.add(this);
    return listen.call(this, type, ...rest);
  };
  window.__story = {
    listening: () => streams.size > 0,
    send: (type, payload) => {
      // The app opens a table again without a new page: its closed stream is
      // still in the set, and would say everything twice.
      for (const stream of streams) if (stream.readyState !== 2) stream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(payload) }));
    },
  };
}

// Where a stretch of words stands on screen, in the log's visible copy.
const topOf = (log, words) =>
  log.evaluate((pane, needle) => {
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    let top = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.data.lastIndexOf(needle);
      if (at === -1) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      top = range.getBoundingClientRect().top;
    }
    return top;
  }, words);

export default {
  name: "steady-narration",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, app } = t;
    const table = ids.splitLineTables[viewport];
    await page.addInitScript(plant);
    if (app) await page.evaluate(plant);
    // A host with a model to ask: Suggest stands in the message box's row
    // whenever the GM is not at work, and gives its place to the GM's status.
    await page.route("**/api/capabilities**", async (route) => {
      const response = await route.fetch();
      const body = await response.json().catch(() => ({}));
      if (body.story) body.story = { ...body.story, configured: true, reachable: true };
      await route.fulfill({ response, json: body });
    });
    const send = (type, payload) => page.evaluate(([name, data]) => window.__story.send(name, data), [type, payload]);
    const openTable = async () => {
      await t.open(`/campaigns/${table}`);
      await eventually(() => page.evaluate(() => window.__story?.listening()), { timeoutMs: 30_000, label: "the table's stream" });
      const log = page.locator(`${root}.session-transcript`).locator("visible=true").first();
      await log.waitFor({ state: "visible", timeout: 30_000 });
      return log;
    };

    const boxHeight = async () => (await page.locator(`${root}[data-tour="composer-modes"]`).locator("visible=true").first().boundingBox()).height;

    const inBothThemes = async (what) => {
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        await t.shot(`steady-narration-${what}-${theme}`);
      }
    };

    // Streams a passage, with the turn's dice when the server sent them (an
    // older one does not), puts MARK's line across the middle of the pane, lands
    // it, and says how far that line ever moved.
    const play = async (log, id, passage, rolls) => {
      for (let at = 0; at < passage.length; at += 60) {
        const text = passage.slice(at, at + 60);
        const upTo = passage.slice(0, at + 60);
        const lines = [SPLIT, REST].filter((line) => upTo.includes(line) && !passage.slice(0, at).includes(line)).map((line) => ({ line, speaker: quarion }));
        await send("dm_delta", { text, ...(lines.length ? { lines } : {}), ...(rolls && at === 0 ? { rolls } : {}) });
      }
      const draft = log.locator("[data-draft], .session-dm:has(.stream-caret)").last();
      await eventually(async () => (await draft.textContent()).includes(passage.slice(-30)), { label: "the whole passage streamed" });
      await untilStill(page);
      const streamedCards = await draft.locator("p.eyebrow").allTextContents();
      const markTop = await topOf(log, MARK);
      await log.evaluate((pane, top) => {
        const box = pane.getBoundingClientRect();
        pane.scrollTop += top - (box.top + box.height / 2) + 4;
      }, markTop);
      await sleep(200);
      check((await page.locator(`${root}.session-status`).locator("visible=true").count()) === 1, "the GM's status stands where Suggest was");
      const boxBefore = await boxHeight();
      const before = await topOf(log, MARK);
      // Every frame from the landing on: a jump put right a moment later is
      // still a jump.
      await log.evaluate((pane, needle) => {
        window.__tops = [];
        const look = () => {
          const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
          let top = null;
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const at = node.data.lastIndexOf(needle);
            if (at === -1) continue;
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + 1);
            top = range.getBoundingClientRect().top;
          }
          window.__tops.push(top);
          window.__looking = requestAnimationFrame(look);
        };
        look();
      }, MARK);
      await send("message_added", {
        message: {
          id, campaignId: table, seq: 900_000, authorType: "dm", createdAt: new Date().toISOString(),
          content: `[roll:${ROLL}]\n\n${passage}`,
          speech: [{ line: SPLIT, speaker: quarion }, { line: REST, speaker: quarion }, { line: HOLLOW, speaker: stranger }],
        },
      });
      const row = log.locator(`[data-message-id="${id}"]`);
      await row.waitFor({ state: "attached", timeout: 10_000 });
      // The apps read the host's answer before the stand-in above was in place
      // and keep it for half a minute: the website speaks for both.
      if (!app) {
        const suggest = page.locator(`${root}[data-suggest-ask]`).locator("visible=true");
        await eventually(() => suggest.count(), { label: "Suggest back in its place" });
        const boxAfter = await boxHeight();
        check(Math.abs(boxAfter - boxBefore) <= 1, `the message box is as tall with Suggest as with the GM's status (${boxBefore} and ${boxAfter})`);
      }
      const entrance = await row.locator(".session-dm").evaluate((el) => getComputedStyle(el).animationName);
      await sleep(900);
      const tops = await page.evaluate(() => {
        cancelAnimationFrame(window.__looking);
        return window.__tops;
      });
      const moved = Math.max(...tops.map((top) => (top === null ? Infinity : Math.abs(top - before))));
      return { row, streamedCards, entrance, moved };
    };

    // The roll the landed passage carries, so its card lies over the words.
    const roll = {
      id: ROLL, campaignId: table, characterId: null, requestedBy: "dm", kind: "custom", detail: "the gate", expression: "1d20+3",
      advantage: "normal", dc: 12, total: 17, success: true, visibility: "public", messageId: null, targetEnemyId: null, applied: false,
      attacker: null, parts: null, createdAt: new Date().toISOString(),
      breakdown: { expression: "1d20+3", total: 17, natural: 14, terms: [{ kind: "dice", sign: 1, count: 1, sides: 20, dice: [{ value: 14, kept: true }], subtotal: 14 }, { kind: "modifier", sign: 1, value: 3 }] },
    };

    await page.evaluate(() => window.localStorage.removeItem("odm.dialogue")).catch(() => undefined);
    let log = await openTable();
    await send("roll_result", { roll });
    const cards = await play(log, "steady-cards", PASSAGE, null);
    check(JSON.stringify(cards.streamedCards) === JSON.stringify(["Quarion"]), `the draft shows its speaker's card, one for the whole sentence: ${JSON.stringify(cards.streamedCards)}`);
    check(cards.entrance === "none", `words already on screen do not fade in again (${cards.entrance})`);
    check(cards.moved <= 2, `the line being read keeps its place as the passage lands (moved ${Math.round(cards.moved)}px)`);
    const said = cards.row.locator("p.eyebrow", { hasText: "Quarion" }).locator("xpath=following-sibling::p");
    check((await said.count()) === 1 && (await said.textContent()) === OPENING, `the sentence is whole, its marks kept: ${JSON.stringify(await said.allTextContents())}`);
    await said.scrollIntoViewIfNeeded();
    await untilStill(page);
    await inBothThemes("cards");

    // The reader's own choice, made where the reading font is.
    if (app) await page.evaluate(() => window.odmShell.openSettings());
    else await t.open("/settings");
    const choice = page.locator(".display-options").locator("visible=true").first().getByRole("group", { name: "Dialogue in the story" });
    await eventually(() => choice.count(), { timeoutMs: 30_000, label: "the dialogue choice in Settings" });
    await choice.scrollIntoViewIfNeeded();
    check((await choice.getByRole("button", { name: "Speaker cards" }).getAttribute("aria-pressed")) === "true", "speaker cards are the default");
    await inBothThemes("choice");
    await choice.getByRole("button", { name: "As written" }).click();
    check((await choice.getByRole("button", { name: "As written" }).getAttribute("aria-pressed")) === "true", "As written is worn once picked");
    const problems = await axeViolations(page, ".display-options");
    check(!problems.length, `axe on the choice: ${problems.map((entry) => entry.id).join(", ")}`);
    if (app) await page.keyboard.press("Escape");

    log = await openTable();
    await send("roll_result", { roll });
    const prose = await play(log, "steady-prose", SHORT, [ROLL]);
    check(prose.streamedCards.length === 0, `as written, the draft has no cards: ${JSON.stringify(prose.streamedCards)}`);
    check((await prose.row.locator("p.eyebrow, .speech-face").count()) === 0, "nor has the passage");
    check((await prose.row.locator("[data-words]").allTextContents()).join("") === SHORT, "the passage is the GM's own words and marks");
    check(prose.moved <= 2, `and nothing moves as it lands (moved ${Math.round(prose.moved)}px)`);
    await untilStill(page);
    await t.shot("steady-narration-prose");
    await page.evaluate(() => window.localStorage.removeItem("odm.dialogue"));
  },
};

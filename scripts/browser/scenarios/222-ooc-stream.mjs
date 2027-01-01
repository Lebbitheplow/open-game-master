// The full epic run of 2027-01-01 (#42): the GM's answer to a question asked
// out of character came whole after a minute or more of nothing. It is written
// out as it comes now, and from its first word as the aside it becomes: never
// as a passage of the story that turns into an aside when it lands. One that
// fails takes its words off the table again. The stream is scripted, put
// through the page's own listener as in steady-narration (181).
import { check, eventually, untilStill } from "../lib.mjs";

const ANSWER = "Yes, take level 4 on your sheets now. The long rest gives your slots back, and you can call it whenever the party stops for the night.";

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
      for (const stream of streams) if (stream.readyState !== 2) stream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(payload) }));
    },
  };
}

export default {
  name: "ooc-stream",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, app } = t;
    await page.addInitScript(plant);
    if (app) await page.evaluate(plant);
    const send = (type, payload) => page.evaluate(([name, data]) => window.__story.send(name, data), [type, payload]);
    await t.open(`/campaigns/${ids.splitLineTables[viewport]}`);
    await eventually(() => page.evaluate(() => window.__story?.listening()), { timeoutMs: 30_000, label: "the table's stream" });
    const log = page.locator(`${root}.session-transcript`).locator("visible=true").first();
    await log.waitFor({ state: "visible", timeout: 30_000 });

    const draft = log.locator("[data-draft]");
    const label = async () => ((await draft.textContent()) ?? "").replace(/\s+/g, " ").trim();
    const written = `(ooc) ${ANSWER}`;
    await send("dm_delta", { text: written.slice(0, 44) });
    await eventually(() => draft.count(), { label: "the answer's first words" });
    check((await draft.getAttribute("class")).includes("session-dm-aside"), "the first words are already an aside");
    check((await label()).startsWith("Game Master, out of character"), `and say whose (${(await label()).slice(0, 50)})`);
    check((await log.locator(".session-dm[data-draft]").count()) === 0, "nothing of it is drawn as story");
    const first = await draft.evaluate((node) => ((window.__aside = node), node.getAnimations().length));
    check(first > 0 || (await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)), "it arrives with a movement");
    await send("dm_delta", { text: written.slice(44) });
    await eventually(async () => (await label()).includes(ANSWER), { label: "the rest of the answer" });
    check(await draft.evaluate((node) => node === window.__aside), "the same aside goes on, it is not drawn again");
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
      await untilStill(page);
      await t.shot(`ooc-stream-${theme}`);
    }

    await send("dm_draft_reset", { text: "" });
    await eventually(async () => !(await log.textContent()).includes(ANSWER.slice(0, 30)), { label: "an answer that failed leaves the table" });
  },
};

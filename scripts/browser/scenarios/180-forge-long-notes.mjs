// A long text through the forge (src/app/workshop/world/useForge.ts). The
// notes box cut a paste at 20,000 characters without a word. In a workshop
// with one town, the author pastes a long talk and is told how many parts it
// is; the stand-in model is held on the second part while they look at the
// wiki and come back to a list still growing. They stop it, find the rest
// still in the box, change a row, read the rest and see that row as they
// left it. News of the town is a note with the line that says it, and lands
// after the town's own words. Axe in the night and day themes, no sideways
// scroll on a phone, and a part the model fails on is read again.
import http from "node:http";
import { axeViolations, check, eventually, freePort, untilStill } from "../lib.mjs";

async function inTheme(page, theme) {
  await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
  await untilStill(page);
}

// One crew for each part, named in the part's own words, and news of the
// town in the first. `gate.held`: a promise the next answer waits on;
// `gate.fail`: the next answer is a failure.
function readingModel(port, town) {
  const seen = [];
  const gate = { held: null, fail: false };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", async () => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const sent = String(body.messages?.at(-1)?.content ?? "");
      seen.push(sent);
      await gate.held;
      if (gate.fail) {
        res.writeHead(400).end("no");
        return;
      }
      const part = sent.split("The notes:")[1] ?? "";
      const crews = [...new Set([...part.matchAll(/The \w+ Crew/g)].map((match) => match[0]))];
      const content = JSON.stringify({
        entities: crews.map((name) => ({ name, type: "Faction", summary: `${name} runs salt by night.` })),
        links: crews.map((name) => ({ from: name, to: town, label: "located in" })),
        notes: part.includes("floods every spring") ? [{ entry: town, note: "It floods every spring.", secret: false, quote: `${town} floods every spring` }] : [],
      });
      if (body.stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
        res.end("data: [DONE]\n\n");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, seen, gate })));
}

const filler = (from, count) => Array.from({ length: count }, (_, at) => `Speaker ${at % 2 ? "one" : "two"}: and then line ${from + at} went on about the tide and the weather for a while.`).join("\n");

export default {
  name: "forge-long-notes",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root } = t;
    const stamp = Date.now().toString(36);
    const town = `Gullhaven ${stamp}`;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    // The server has no model, so the World hides the forge; this page is
    // told it has one, and the workshop's own settings point at the stand-in.
    await page.route(/\/api\/capabilities(\?|$)/, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.story = { ...body.story, configured: true };
      await route.fulfill({ response, json: body });
    });
    const port = await freePort();
    const model = await readingModel(port, town);
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Long talk ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const campaign = `${base}/api/campaigns/${id}`;
    try {
      const pointed = await api.patch(`${campaign}/story-settings`, { data: { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${port}/v1`, customModel: "forge-test-model" } });
      check(pointed.ok(), `pointing the workshop at the stand-in answered ${pointed.status()}`);
      const types = (await (await api.get(`${campaign}/world`)).json()).doc.types;
      const place = await api.post(`${campaign}/world/entities`, { data: { typeId: types.find((type) => type.shelf === "location").id, name: town } });
      check(place.ok(), `the town was made (${place.status()})`);
      const ref = ((await place.json()).entity ?? {}).ref;
      const wrote = await api.patch(`${campaign}/world/entities/${encodeURIComponent(ref)}`, { data: { article: "A fishing town behind a sea wall." } });
      check(wrote.ok(), `the town's article was written (${wrote.status()})`);

      // The app shell reads the host's capabilities once, when it signs in,
      // so the stand-in model never reaches it and the forge stays gated
      // (177-forge-interview.mjs). The website run covers the same page.
      if (t.app) return;
      await t.open(`/workshop/${id}?system=world&view=forge`);
      const box = page.getByRole("textbox", { name: "Notes to forge" }).locator("visible=true");
      await box.waitFor({ timeout: 30_000 });
      const talk = [`${town} floods every spring. The Tallow Crew likes it.`, filler(0, 90), "The Lantern Crew came later.", filler(100, 90), "The Kelp Crew came last.", filler(200, 90)].join("\n");
      check(talk.length > 20_000, `the talk is ${talk.length} characters`);
      await box.fill(talk);
      check((await box.inputValue()).length === talk.length, "the box took the whole of a long paste");
      const told = (await page.getByTestId("forge-length").locator("visible=true").textContent()) ?? "";
      const parts = Number(/in (\d+) parts/.exec(told)?.[1]);
      check(parts >= 3, `a long text says how many parts it is: ${told}`);

      // Held on its second part: the list has the first one's finds, and is
      // still there and growing after a look at the wiki.
      const forgeIt = page.locator('[data-tour="world-forge"]').locator("visible=true");
      const reading = page.getByTestId("forge-reading").locator("visible=true");
      const found = page.getByRole("region", { name: "What the forge found" }).locator("visible=true");
      let release;
      model.gate.held = null;
      const hold = () => (model.gate.held = new Promise((resolve) => (release = resolve)));
      await page.route(/\/world\/ai$/, async (route) => {
        if (route.request().postDataJSON()?.reading?.found?.length === 1 && !release) hold();
        await route.continue();
      });
      await forgeIt.click();
      await eventually(async () => ((await reading.textContent().catch(() => "")) ?? "").includes(`Reading part 2 of ${parts}`), { timeoutMs: 30_000, label: "the second part being read" });
      check(await found.getByRole("checkbox", { name: "Keep The Tallow Crew", exact: true }).isDisabled(), "a row could be changed while the list grows");
      await found.scrollIntoViewIfNeeded();
      await t.shot("reading");
      await page.locator('[data-tour="world-view-wiki"]').locator("visible=true").click();
      await box.waitFor({ state: "detached" });
      await page.locator('[data-tour="world-view-forge"]').locator("visible=true").click();
      await reading.waitFor({ timeout: 30_000 });
      check((await box.inputValue()) === talk, "the text was lost to a look at the wiki");

      // Stopped: the part it is on is finished, and the rest waits.
      await page.getByRole("button", { name: "Stop here" }).locator("visible=true").click();
      await eventually(async () => ((await reading.textContent()) ?? "").includes("Stopping after part 2"), { label: "the stop said" });
      await eventually(() => Boolean(release), { label: "the second part held" });
      release();
      model.gate.held = null;
      const waiting = page.getByTestId("forge-left").locator("visible=true");
      await waiting.waitFor({ timeout: 30_000 });
      check(((await waiting.textContent()) ?? "").includes(`Read 2 of ${parts} parts.`), `what is left is said: ${await waiting.textContent()}`);
      const crew = found.getByRole("checkbox", { name: "Keep The Tallow Crew", exact: true });
      await crew.uncheck();

      // A part the model fails on is not passed over: it is where the next
      // press starts.
      model.gate.fail = true;
      await page.getByRole("button", { name: "Read the rest" }).locator("visible=true").click();
      await eventually(async () => (await reading.count()) === 0 && (await page.getByText("The model could not be reached.").locator("visible=true").count()) > 0, { timeoutMs: 60_000, label: "the failure said" });
      check(((await waiting.textContent()) ?? "").includes(`Read 2 of ${parts} parts.`), "a failed part counts as read");
      model.gate.fail = false;
      const refused = t.fails.indexOf(`status 502 /api/campaigns/${id}/world/ai`);
      check(refused >= 0, "the failed part answered 502");
      t.fails.splice(refused, 1);
      await page.getByRole("button", { name: "Read the rest" }).locator("visible=true").click();
      await eventually(async () => (await reading.count()) === 0 && (await waiting.count()) === 0, { timeoutMs: 60_000, label: "the rest read" });
      for (const name of ["The Lantern Crew", "The Kelp Crew"]) check(await found.getByRole("checkbox", { name: `Keep ${name}`, exact: true }).isChecked(), `${name} is in the list`);
      check(!(await crew.isChecked()), "a row the author unticked was ticked again by a later part");
      check(model.seen.at(-1).includes("Listed from earlier parts: The Tallow Crew, "), "a later part was not told what was found");

      const note = found.getByTestId("forge-note");
      check((await note.count()) === 1, `${await note.count()} notes on the town`);
      check(((await note.getByTestId("forge-quote").textContent()) ?? "").includes(`${town} floods every spring.`), "the note shows the line that says it");
      for (const theme of ["dark", "light"]) {
        await inTheme(page, theme);
        const bad = await axeViolations(page, `${root}[data-testid="forge"]`);
        check(!bad.length, `axe on the list by ${theme === "dark" ? "night" : "day"}: ${bad.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
        await note.scrollIntoViewIfNeeded();
        await untilStill(page);
        await t.shot(`list-${theme}`);
      }
      await inTheme(page, "dark");
      if (t.viewport === "phone") {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(overflow <= 1, `the list scrolls sideways on a phone by ${overflow}px`);
      }

      await found.getByRole("button", { name: "Add the ticked" }).click();
      const report = page.getByTestId("forge-report").locator("visible=true");
      await report.waitFor({ timeout: 30_000 });
      check(/Added 2 entries, 2 links and 1 note, and kept 1 name to write\./.test((await report.textContent()) ?? ""), `the report says what was added: ${await report.textContent()}`);
      check((await box.inputValue()) === "", "a text read whole is cleared for the next one");
      const world = await (await api.get(`${campaign}/world`)).json();
      const entry = world.entities.find((entity) => entity.ref === ref);
      check(entry.entry.article === "A fishing town behind a sea wall.\n\nIt floods every spring.", `the note went after the town's own words: ${entry.entry.article}`);
    } finally {
      await page.unroute(/\/world\/ai$/).catch(() => {});
      await page.unroute(/\/api\/capabilities(\?|$)/).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
      model.server.close();
    }
  },
};

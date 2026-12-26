// The forge's interview (src/app/workshop/world/ForgeInterview.tsx): the
// second way into the forge, for a game master with an idea and no notes.
// In a workshop that has one town, the author chooses "Be interviewed", says
// what they want to work out and is asked a question by a stand-in model.
// They answer and are asked the next one. A look at the wiki and back finds
// the talk where it was left. "Forge what I said" reads the talk into the
// forge's own list: the new crew ticked, the town shown as already in the
// world. Adding the ticked makes the entry and clears the talk. The notes
// box is still the forge's first way in, the talk passes axe in the night
// and day themes, and the view does not scroll sideways on a phone. The
// interviewer is Neutral until another style is picked; a style and the
// author's own words reach the next question, outlast the talk, and are
// never told to the forge.
import http from "node:http";
import { axeViolations, check, eventually, freePort, untilStill } from "../lib.mjs";

async function inTheme(page, theme) {
  await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
  await untilStill(page);
}

const FIRST = "Who runs salt past the wall: a guild, a family, or one captain?";
const SECOND = "What does the crew want from the town?";

// The stand-in: asks the first question, then the second once an answer is
// in the talk, and forges one new crew and the town the world already has.
// `gate.held`: a promise the forge's own reading waits on.
function interviewingModel(port, town) {
  const seen = [];
  const gate = { held: null };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", async () => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const system = String(body.messages?.[0]?.content ?? "");
      const sent = String(body.messages?.at(-1)?.content ?? "");
      seen.push({ system, sent });
      if (system.includes("deserves an encyclopedia entry")) await gate.held;
      const content = system.includes("deserves an encyclopedia entry")
        ? JSON.stringify({
            entities: [
              { name: "The Tallow Crew", type: "Faction", summary: "Smugglers who run salt past the sea wall by night." },
              { name: town, type: "Location", summary: "A harbour town." },
            ],
            links: [{ from: "The Tallow Crew", to: town, label: "located in" }],
          })
        : sent.includes("The game master answered:")
          ? SECOND
          : FIRST;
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

export default {
  name: "forge-interview",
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
    const model = await interviewingModel(port, town);
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Salt coast ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const campaign = `${base}/api/campaigns/${id}`;
    try {
      const pointed = await api.patch(`${campaign}/story-settings`, { data: { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${port}/v1`, customModel: "interview-test-model" } });
      check(pointed.ok(), `pointing the workshop at the stand-in answered ${pointed.status()}`);
      const types = (await (await api.get(`${campaign}/world`)).json()).doc.types;
      const place = await api.post(`${campaign}/world/entities`, { data: { typeId: types.find((type) => type.shelf === "location").id, name: town, text: "A fishing town behind a sea wall." } });
      check(place.ok(), `the town was made (${place.status()})`);

      // The app shell reads the host's capabilities once, when it signs in,
      // so the stand-in model above never reaches it and the forge stays
      // gated. The view is the same compiled page; the website run covers it.
      if (t.app) return;
      await t.open(`/workshop/${id}?system=world&view=forge`);
      const ways = page.getByRole("radiogroup", { name: "How to tell the forge about the world" }).locator("visible=true");
      await ways.waitFor({ timeout: 30_000 });
      check(await ways.getByRole("radio", { name: "Paste notes" }).isChecked(), "the forge opens on its notes box");
      check(await page.getByRole("textbox", { name: "Notes to forge" }).locator("visible=true").isVisible(), "the notes box is there");
      await ways.getByRole("radio", { name: "Be interviewed" }).click();
      const topic = page.getByRole("textbox", { name: "What to work out (optional)" }).locator("visible=true");
      await topic.waitFor();
      check((await page.getByRole("textbox", { name: "Notes to forge" }).count()) === 0, "the notes box makes way for the interview");
      await topic.fill("the smugglers of the salt coast");
      const interviewer = page.getByRole("button", { name: "Interviewer", exact: true }).locator("visible=true");
      const pick = async (name) => {
        await interviewer.click();
        const choice = page.getByRole("menu").getByText(name, { exact: true });
        await choice.waitFor();
        await untilStill(page);
        if (name === "Critic") {
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          check(wide <= 1, `the open list scrolls the page sideways by ${wide}px`);
          await t.shot("styles");
        }
        await choice.click();
        await eventually(async () => ((await interviewer.textContent()) ?? "").includes(name), { label: `the interviewer set to ${name}` });
      };
      check(((await interviewer.textContent()) ?? "").includes("Neutral"), "the interviewer starts Neutral");
      if (t.viewport === "phone") {
        const box = await interviewer.boundingBox();
        check(box && box.height >= 40, `the interviewer picker is ${box?.height}px tall on a phone`);
      }
      await page.getByRole("button", { name: "Ask me a question" }).locator("visible=true").click();

      const talk = page.getByRole("log", { name: "The interview so far" }).locator("visible=true");
      await eventually(async () => ((await talk.textContent()) ?? "").includes(FIRST), { timeoutMs: 30_000, label: "the first question" });
      const answer = page.getByRole("textbox", { name: "Your answer" }).locator("visible=true");
      await eventually(async () => answer.evaluate((element) => element === document.activeElement), { label: "the question handing the focus to its answer" });
      const forgeIt = page.getByRole("button", { name: "Forge what I said" }).locator("visible=true");
      check(await forgeIt.isDisabled(), "nothing to forge before an answer");
      check(!model.seen.at(-1).system.includes("wants to be asked"), "a Neutral interviewer is told no style");
      await pick("Critic");
      await answer.fill(`A crew called the Tallow Crew, out of ${town}.`);
      await answer.press("Enter");
      await eventually(async () => ((await talk.textContent()) ?? "").includes(SECOND), { timeoutMs: 30_000, label: "the next question" });
      check((await talk.locator("ol > li").count()) === 3, "the talk shows the question, the answer and the next question");
      const asked = model.seen.at(-1);
      check(asked.system.includes("wants to be asked: Be a skeptic."), "the style picked mid-talk reached the next question");
      await pick("Custom");
      const manner = page.getByRole("textbox", { name: "How the interviewer asks" }).locator("visible=true");
      await manner.fill("Like a suspicious old sailor.");
      check(asked.sent.includes(`${town} (Location): A fishing town behind a sea wall.`), "the interviewer read the town the answer named");
      check(asked.sent.includes("# What the game master set out to work on\nthe smugglers of the salt coast"), "the interviewer was told what to work on");
      for (const theme of ["dark", "light"]) {
        await inTheme(page, theme);
        const found = await axeViolations(page, `${root}[data-testid="forge"]`);
        check(!found.length, `axe on the interview by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
        await t.shot(`talk-${theme}`);
      }
      await inTheme(page, "dark");
      if (t.viewport === "phone") {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(overflow <= 1, `the interview scrolls sideways on a phone by ${overflow}px`);
        const box = await forgeIt.boundingBox();
        check(box && box.height >= 40, `"Forge what I said" is ${box?.height}px tall on a phone`);
      }

      // The talk is kept for the tab: the page loaded again opens on it.
      await t.open(`/workshop/${id}?system=world&view=forge`);
      await eventually(async () => ((await talk.textContent().catch(() => "")) ?? "").includes(SECOND), { timeoutMs: 30_000, label: "the talk kept across a reload" });
      check(await ways.getByRole("radio", { name: "Be interviewed" }).isChecked(), "the forge opens on the talk it was left in");
      check(((await interviewer.textContent()) ?? "").includes("Custom") && (await manner.inputValue()) === "Like a suspicious old sailor.", "the style is kept across a reload");

      // The forge reads the talk into its own list. Enter while it reads
      // sends no answer: the forge would not have read it.
      let release;
      model.gate.held = new Promise((resolve) => (release = resolve));
      await answer.fill("They want the sluice codes.");
      await forgeIt.click();
      await eventually(() => forgeIt.isDisabled(), { label: "the forge reading" });
      await answer.press("Enter");
      check((await answer.inputValue()) === "They want the sluice codes.", "an answer typed while the forge reads stays in its box");
      check((await talk.locator("ol > li").count()) === 3, "Enter while the forge reads adds nothing to the talk");
      release();
      const found = page.getByRole("region", { name: "What the forge found" }).locator("visible=true");
      await found.waitFor({ timeout: 30_000 });
      const forged = model.seen.at(-1);
      check(!/sailor|skeptic|wants to be asked/.test(forged.system + forged.sent), "the forge was told how the interviewer asked");
      check(forged.system.includes("Only what the game master answers is the world"), "the forge was told the notes are an interview");
      check(forged.sent.includes(`The game master's answer: A crew called the Tallow Crew, out of ${town}.`), "the forge read the answer");
      check(await found.getByRole("checkbox", { name: "Keep The Tallow Crew", exact: true }).isChecked(), "the new crew is ticked to keep");
      check(await found.getByRole("button", { name: "already in the world" }).isVisible(), "the town shows as already in the world");
      await found.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("found");
      await found.getByRole("button", { name: "Add the ticked" }).click();
      const report = page.getByTestId("forge-report").locator("visible=true");
      await report.waitFor({ timeout: 30_000 });
      check(/Added 1 entry and 1 link\./.test((await report.textContent()) ?? ""), `the report says what was added: ${await report.textContent()}`);
      await topic.waitFor();
      check((await topic.inputValue()) === "", "the forged talk is cleared for the next one");
      check(((await interviewer.textContent()) ?? "").includes("Custom"), "the style outlasts the talk");
      await page.getByRole("button", { name: "Ask me a question" }).locator("visible=true").click();
      await eventually(async () => ((await talk.textContent().catch(() => "")) ?? "").includes(FIRST), { timeoutMs: 30_000, label: "a second talk's first question" });
      check(model.seen.at(-1).system.includes("wants to be asked: Like a suspicious old sailor."), "the author's own words reach the question");
      const world = await (await api.get(`${campaign}/world`)).json();
      check(world.entities.some((entity) => entity.name === "The Tallow Crew"), "the crew is in the world");
    } finally {
      await page.unroute(/\/api\/capabilities(\?|$)/).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
      model.server.close();
    }
  },
};

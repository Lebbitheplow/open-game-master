// Ask helps with building (src/lib/worldforge/ask-build.ts). In a workshop
// with one harbour town, the author picks "Help me build" and asks for a
// rival harbour. A stand-in model says what the world holds, cited, and
// then suggests a town and its harbourmaster under a "Suggestions:" line,
// with a citation it was told not to write. The screen shows the answer
// with its source, and the suggestions apart, marked as not in the world
// and with no citation. Nothing is in the world yet. "Take to the forge"
// puts them in the forge's notes and opens the forge; there the author
// forges, ticks and adds, and only then does the town exist. The box passes
// axe by night and by day, and on a phone the view does not scroll sideways.
import http from "node:http";
import { axeViolations, check, eventually, freePort, untilStill } from "../lib.mjs";

async function inTheme(page, theme) {
  await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
  await untilStill(page);
}

function buildingModel(port) {
  const passageWith = (content, words) => {
    for (const block of content.split("\n\n")) {
      const number = /(?:^|\n)\[(\d+)\] /.exec(block);
      if (number && block.includes(words)) return number[1];
    }
    return "";
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const system = String(body.messages?.[0]?.content ?? "");
      const sent = String(body.messages?.at(-1)?.content ?? "");
      const town = passageWith(sent, "fishing town");
      const content = system.includes("deserves an encyclopedia entry")
        ? JSON.stringify({
            entities: [
              { name: "Corwick", type: "Location", summary: "A rival harbour across the fen that undercuts Gullhaven's tolls." },
              { name: "Hesper Vane", type: "Character", summary: "Harbourmaster of Corwick." },
            ],
            links: [{ from: "Hesper Vane", to: "Corwick", label: "rules" }],
          })
        : system.includes("help its game master build it")
          ? `The world has one harbour, a fishing town behind a sea wall [${town}], and names no rival.\n\nSuggestions:\n- Corwick, a rival harbour across the fen that undercuts the tolls [${town}].\n- Hesper Vane, harbourmaster of Corwick, who wants the sea wall's trade.`
          : `It is a fishing town behind a sea wall [${town}].`;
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
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

export default {
  name: "world-ask-build",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api } = t;
    const stamp = Date.now().toString(36);
    await api.post(`${base}/api/profile/tours`, { data: { finished: [{ id: "workshop-world", version: 1, how: "ended" }] } });
    // The server has no model, so the World hides Ask; this page is told it
    // has one, and the workshop's own settings point at the stand-in.
    await page.route(/\/api\/capabilities(\?|$)/, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.story = { ...body.story, configured: true };
      await route.fulfill({ response, json: body });
    });
    const port = await freePort();
    const model = await buildingModel(port);
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Harbour build ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const campaign = `${base}/api/campaigns/${id}`;
    const names = async () => (await (await api.get(`${campaign}/world`)).json()).entities.map((entity) => entity.name);
    try {
      const pointed = await api.patch(`${campaign}/story-settings`, { data: { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${port}/v1`, customModel: "building-test-model" } });
      check(pointed.ok(), `pointing the workshop at the stand-in answered ${pointed.status()}`);
      const types = (await (await api.get(`${campaign}/world`)).json()).doc.types;
      const harbour = await api.post(`${campaign}/world/entities`, { data: { typeId: types.find((type) => type.shelf === "location").id, name: "Gullhaven", text: "A fishing town behind a sea wall." } });
      check(harbour.ok(), `the town was made (${harbour.status()})`);

      // The app shell reads the host's capabilities once, when it signs in,
      // so the stand-in model never reaches it and the Ask tab stays gated.
      if (t.app) return;
      await t.open(`/workshop/${id}?system=world&view=ask`);
      const ways = page.getByRole("radiogroup", { name: "What to ask for" }).locator("visible=true");
      await ways.waitFor({ timeout: 30_000 });
      // Plain Ask is as it was until the author chooses otherwise.
      check((await page.getByRole("textbox", { name: "A question about the world" }).locator("visible=true").count()) === 1, "Ask opens on a question about the world");
      await ways.getByRole("radio", { name: "Help me build" }).click();
      const input = page.getByRole("textbox", { name: "What you want to add to the world" }).locator("visible=true");
      await input.waitFor({ timeout: 10_000 });
      await input.fill("Gullhaven needs a rival harbour. Who runs it?");
      await page.locator("form").filter({ has: input }).getByRole("button", { name: "Suggest" }).click();

      const card = page.locator("li.panel").filter({ hasText: "Gullhaven needs a rival harbour" }).first();
      const suggestions = card.getByRole("region", { name: "Suggestions" });
      await suggestions.waitFor({ timeout: 30_000 });
      const suggested = (await suggestions.textContent()) ?? "";
      check(suggested.includes("Corwick, a rival harbour") && suggested.includes("Hesper Vane"), `the suggestions are shown: ${suggested}`);
      check(/Not in the world/i.test(suggested), "the suggestions are marked as not in the world");
      check(!/\[\d+\]/.test(suggested) && (await suggestions.getByRole("button", { name: /^Source \d+$/ }).count()) === 0, "a suggestion carries no citation");
      check(/Nothing is added to the world until you tick it in the forge\./.test(suggested), "the screen says nothing is added yet");
      // What the world holds is the answer, with its one source.
      check((await card.getByRole("button", { name: /^Source \d+$/ }).count()) === 1, "the answer cites its passage once");
      const sources = card.getByRole("region", { name: "Sources" });
      check((await sources.locator(":scope > ol > li").count()) === 1, "the one source is the passage the answer cites");
      check(!(await names()).includes("Corwick"), "a suggestion was written to the world");
      // The box reads in the night and day themes.
      await suggestions.scrollIntoViewIfNeeded();
      for (const theme of ["dark", "light"]) {
        await inTheme(page, theme);
        const found = await axeViolations(page, "[data-testid=\"ask-suggestions\"]");
        check(!found.length, `axe on the suggestions by ${theme === "dark" ? "night" : "day"}: ${found.map((violation) => `${violation.id}: ${violation.help}`).join("; ").slice(0, 400)}`);
        await t.shot(`suggestions-${theme}`);
      }
      await inTheme(page, "dark");
      if (t.viewport === "phone") {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(overflow <= 1, `the Ask view scrolls sideways on a phone by ${overflow}px`);
      }

      // To the forge: its notes hold the suggestions, and still nothing is written.
      await suggestions.getByRole("button", { name: "Take to the forge" }).click();
      await eventually(async () => (await t.url()).searchParams.get("view") === "forge", { label: "the forge opening" });
      const notes = page.getByRole("textbox", { name: "Notes to forge" }).locator("visible=true");
      await notes.waitFor({ timeout: 10_000 });
      const held = await notes.inputValue();
      check(held.includes("Corwick, a rival harbour across the fen that undercuts the tolls.") && held.includes("Hesper Vane"), `the forge's notes hold the suggestions: ${held}`);
      check(!/\[\d+\]/.test(held), "a citation went to the forge with a suggestion");
      check(!(await names()).includes("Corwick"), "taking suggestions to the forge wrote to the world");

      // The forge's own list, ticked by the author, is what writes.
      await page.locator("[data-tour=\"world-forge\"]").locator("visible=true").click();
      const found = page.getByRole("region", { name: "What the forge found" });
      await found.waitFor({ timeout: 30_000 });
      await found.getByRole("checkbox", { name: "Keep Hesper Vane", exact: true }).uncheck();
      check(!(await names()).includes("Corwick"), "the forge's list wrote before it was added");
      await t.shot("forge-list");
      await found.getByRole("button", { name: "Add the ticked" }).click();
      await page.getByTestId("forge-report").locator("visible=true").waitFor({ timeout: 30_000 });
      const after = await names();
      check(after.includes("Corwick"), "the ticked suggestion was not added");
      check(!after.includes("Hesper Vane"), "an unticked suggestion was added");

      // Back in Ask, the forge is free again and the card still offers its suggestions.
      await t.open(`/workshop/${id}?system=world&view=ask`);
      check((await page.getByRole("textbox", { name: "A question about the world" }).locator("visible=true").count()) === 1, "Ask opens on a question again");
    } finally {
      await page.unroute(/\/api\/capabilities(\?|$)/).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
      model.close();
    }
  },
};

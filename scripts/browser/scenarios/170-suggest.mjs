// Issue 1410: Suggest, hints for a player who does not know what to do.
// In a fight one button sits beside the Hand's own words on the player's
// turn. Its picks are cards already in the hand, each with a creature it
// reaches, and they are shown on the cards themselves: a gold rim and the
// pick's place on the card, no rows beside the fan. A marked card pressed
// comes up aimed at the creature it was picked for with the reason in its
// aim bar, and once the marks are up the button plays the first ("Do it for
// me") through the card's own POST. The marks hold for the turn: a bonus
// action picked beside the sword is still marked once the sword is played,
// and the button plays it next. With nothing left worth playing the pick is
// End turn, which the button shows and never presses. Out of a fight the
// button sits beside the composer's kinds, and a draft goes into the message
// box and nowhere else. A Hints switch at the table turns both off: a button
// on the header's plate, and on a phone a row of the table menu. What only a
// browser shows: that the marks land on the right cards and add no rows,
// that a pick becomes the same intent a tapped card sends, that a draft
// keeps what the player had typed, that the switch takes the buttons away
// and brings them back, and that all of it has names, focus and contrast in
// both themes at both sizes.
//
// The helper model is stood in for (the harness runs none): the answer is
// built from what the Hand asked about, so a pick always names a real card.
import { axeViolations, check, eventually, sleep, untilStill } from "../lib.mjs";

const serious = (violations) => violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
const named = (violations) => violations.map((violation) => `${violation.id}: ${violation.nodes?.[0]?.html ?? violation.nodes?.[0] ?? ""}`).join(" | ");
const IDEAS = [
  { label: "Ask about the cot", text: "I ask Nenna who used to sleep in the cot by the hearth." },
  { label: "Look the room over", text: "I take a slow look around the common room for anything out of place." },
  { label: "Buy her a drink", text: "I put a coin on the bar and ask Nenna to pour one for herself." },
];

export default {
  name: "suggest",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.suggestTables[viewport];
    const asked = [];
    const posts = [];
    const ended = [];
    page.on("request", (request) => {
      if (request.method() !== "POST") return;
      const path = new URL(request.url()).pathname;
      if (/\/api\/campaigns\/[^/]+\/actions$/.test(path)) posts.push(request);
      if (/\/api\/campaigns\/[^/]+\/encounter\/end-turn$/.test(path)) ended.push(request);
    });
    // A host with a model to ask: the harness names none, and the button
    // shows only where a suggestion could come back.
    await page.route("**/api/capabilities**", async (route) => {
      const response = await route.fetch();
      const body = await response.json().catch(() => ({}));
      if (body.story) body.story = { ...body.story, configured: true, reachable: true };
      await route.fulfill({ response, json: body });
    });
    await page.route("**/api/campaigns/*/suggest", async (route) => {
      const body = route.request().postDataJSON();
      asked.push(body);
      if (body.mode === "scene") {
        await route.fulfill({ json: { mode: "scene", ideas: IDEAS } });
        return;
      }
      const swing = body.moves.find((move) => move.intent?.card === "attack" && move.targets.includes(table.near));
      const dodge = body.moves.find((move) => move.intent?.card === "basic" && move.intent.action === "dodge");
      const wind = body.moves.find((move) => /second wind/i.test(move.name));
      const end = body.moves.find((move) => move.intent?.action === "end-turn");
      // With the action spent the coach's answer is End turn.
      if (!swing) {
        await route.fulfill({ json: { mode: "fight", picks: [{ cardId: end?.id ?? "", targetId: null, why: "You have done what you can. Step back from the goblin, then end your turn." }] } });
        return;
      }
      await route.fulfill({
        json: {
          mode: "fight",
          picks: [
            { cardId: swing.id, targetId: table.near, why: "It is right beside you, so your sword reaches it this turn." },
            { cardId: dodge?.id ?? "", targetId: null, why: "If you would rather stay safe, this makes you harder to hit." },
            { cardId: wind?.id ?? "", targetId: null, why: "You are hurt, and this gets some of it back without costing your action." },
          ],
        },
      });
    });
    const toTable = async () => {
      if (viewport === "phone") {
        const tab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true });
        if (await tab.count()) await t.tap(tab);
      }
    };
    // The apps keep a host's answer for half a minute, and this one was read
    // before the stand-in above was in place: waited out once, then reopened.
    const withFreshHost = async (route, ready) => {
      await t.open(route);
      await toTable();
      if (await eventually(ready, { timeoutMs: t.app ? 6_000 : 30_000 }).catch(() => false)) return;
      await sleep(31_000);
      await t.open("/");
      await t.open(route);
      await toTable();
      await eventually(ready, { timeoutMs: 30_000, label: `Suggest on ${route}` });
    };
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    const bothThemes = async (scope, what, shot) => {
      const night = serious(await axeViolations(page, scope));
      check(!night.length, `${what} passes axe (${named(night)})`);
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      const day = serious(await axeViolations(page, scope));
      check(!day.length, `${what} passes axe in the day theme (${named(day)})`);
      await t.shot(`${shot}-day`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
      await untilStill(page);
    };

    // ---- a fight ----
    const handScope = `${root}section[aria-label="Your hand"]`;
    const hand = page.locator(handScope).locator("visible=true").first();
    const ask = hand.locator("[data-suggest-ask]");
    await withFreshHost(`/campaigns/${table.id}`, async () => (await hand.isVisible()) && (await ask.isVisible()));
    check((await ask.innerText()).trim().toLowerCase() === "suggest", `the button is named in plain words (${await ask.innerText()})`);
    const reach = await ask.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const after = getComputedStyle(button, "::after");
      // The kit's tap-reach widens a small control's target on a touch screen.
      const grown = after.content !== "none" ? Math.max(box.height, parseFloat(after.height) || 0) : box.height;
      return { height: box.height, target: grown };
    });
    check(reach.target >= (viewport === "phone" ? 36 : 28), `the button is a finger's size (${JSON.stringify(reach)})`);
    const heightBefore = await hand.evaluate((section) => section.scrollHeight);
    await untilStill(page);
    await t.shot("suggest-hand-button");

    // From the keyboard, as a player who tabs to it would.
    await ask.focus();
    await page.keyboard.press("Enter");
    const sword = hand.locator('.hand-card[data-card-id="attack:longsword"]').locator("visible=true").first();
    await eventually(async () => (await sword.getAttribute("data-suggested")) === "1", { timeoutMs: 15_000, label: "the first pick marked on its card" });
    check((await sword.locator(".hand-suggest-badge").innerText()).trim() === "1", "the first pick's card wears a 1");
    const describedBy = (await sword.getAttribute("aria-describedby")) ?? "";
    const description = describedBy ? ((await page.locator(`[id="${describedBy}"]`).textContent()) ?? "") : "";
    check(/Suggested move 1: .*right beside you/.test(description), `the card says it was suggested, and why (${description})`);
    // The second pick is a basic action, kept in a stack: the stack wears it.
    const marked = hand.locator('.hand-card[data-suggested]').locator("visible=true");
    check((await marked.count()) >= 2, `the picks are marked: the sword, and the stack that holds a basic action (${await marked.count()})`);
    check((await hand.locator('.hand-card[data-suggested="2"]').locator("visible=true").count()) === 1, "the second pick's place is on its card or its stack");
    check((await hand.locator("[data-suggest-pick], [data-suggestions]").count()) === 0, "no rows are added beside the cards");
    const heightAfter = await hand.evaluate((section) => section.scrollHeight);
    check(heightAfter <= heightBefore + 1, `the Hand is no taller for the suggestions (${heightBefore} then ${heightAfter})`);
    const said = (await hand.locator('[role="status"].sr-only').first().textContent()) ?? "";
    check(/Suggested for this turn: Longsword on .*Goblin/.test(said), `a screen reader is told what was picked (${said})`);
    const request = asked[0];
    check(request?.mode === "fight" && request.characterId === table.hero, `the Hand asked for its own hero (${JSON.stringify(request).slice(0, 200)})`);
    const swing = request.moves.find((move) => move.intent?.card === "attack" && move.name === "Longsword");
    check(Boolean(swing) && swing.targets.includes(table.near) && swing.targets.includes(table.far), `the sword's card goes with both goblins for the server to judge (${JSON.stringify(swing)})`);
    check(!request.moves.some((move) => move.intent?.card === "reaction"), "no reaction is asked about");
    check(request.moves.at(-1)?.intent?.action === "end-turn", `End turn is asked about, last (${JSON.stringify(request.moves.at(-1))})`);
    check(swing?.effect === "damage" && Array.isArray(swing.hard) && !swing.hard.includes(table.near), `the sword's card says what it does and where its roll is at a disadvantage (${JSON.stringify(swing)})`);
    const bow = request.moves.find((move) => move.intent?.card === "attack" && move.name === "Shortbow");
    check(!bow || bow.hard.includes(table.far), `a bow with a goblin at the elbow is at a disadvantage, and the coach is told (${JSON.stringify(bow)})`);
    const motion = await sword.evaluate((card) => ({
      rim: getComputedStyle(card.querySelector(".hand-card-frame")).animationName,
      badge: getComputedStyle(card.querySelector(".hand-suggest-badge")).animationName,
    }));
    check(motion.rim !== "none" && motion.badge !== "none", `the rim and the badge arrive with motion (${JSON.stringify(motion)})`);
    // The button is now the way to play the first pick.
    const first = hand.locator("[data-suggest-first]");
    await eventually(() => first.isVisible(), { timeoutMs: 5_000, label: "the button offering the first pick" });
    check((await first.innerText()).trim().toLowerCase() === "do it for me", `the button now plays the first pick (${await first.innerText()})`);
    const fits = await hand.evaluate((section) =>
      [...section.firstElementChild.querySelectorAll("button")].map((button) => {
        const box = button.getBoundingClientRect();
        return box.width > 0 && box.right <= window.innerWidth + 0.5 && box.left >= -0.5;
      }),
    );
    check(fits.length >= 4 && fits.every(Boolean), `the button and the hand's own header buttons all fit the screen's width (${JSON.stringify(fits)})`);
    await untilStill(page);
    await t.shot("suggest-hand-marks");
    await bothThemes(handScope, "the Hand with its marks", "suggest-hand-marks");

    // A marked card pressed: raised, aimed where it was picked for, the
    // reason in its aim bar. Nothing is sent.
    await sword.focus();
    await page.keyboard.press("Enter");
    const aimed = hand.locator('.hand-target[aria-pressed="true"]');
    const why = hand.locator("[data-suggest-why]");
    await eventually(async () => (await aimed.count()) === 1 && (await why.isVisible()), { timeoutMs: 10_000, label: "the card raised, aimed, with its reason" });
    check(/Goblin/i.test(await aimed.innerText()), `the goblin beside the hero is the one aimed at (${await aimed.innerText()})`);
    check(/Suggested: It is right beside you/.test(await why.innerText()), `the aim bar says why (${await why.innerText()})`);
    check(!posts.length, "raising a card sends nothing");
    await untilStill(page);
    await t.shot("suggest-hand-aimed");
    await bothThemes(handScope, "the aim bar with its reason", "suggest-hand-aimed");
    // Aimed at the other goblin, the reason no longer applies and goes.
    const other = hand.locator('.hand-target[aria-pressed="false"]').first();
    if (await other.count()) {
      await t.tap(other);
      await eventually(async () => !(await why.isVisible()), { timeoutMs: 5_000, label: "the reason gone once the card is aimed elsewhere" });
    }
    // Let go, and the marks still hold for this turn.
    await page.keyboard.press("Escape");
    await eventually(async () => (await aimed.count()) === 0 && (await sword.getAttribute("data-suggested")) === "1", { timeoutMs: 10_000, label: "the marks still up once the card is let go" });
    check(asked.length === 1, `the picks were kept, not asked for again (${asked.length})`);

    // "Do it for me": the first pick goes as the card's own POST.
    await t.tap(first);
    await eventually(() => posts.length === 1, { timeoutMs: 15_000, label: "the card's POST" });
    const action = posts[0].postDataJSON();
    check(action.kind === "do" && action.characterId === table.hero, `the action is the hero's (${JSON.stringify(action).slice(0, 200)})`);
    check(action.intent?.card === "attack" && action.intent.weapon === "Longsword" && action.intent.targetId === table.near, `it carries the card and its creature, as a tapped card does (${JSON.stringify(action.intent)})`);
    const answer = await posts[0].response();
    check(Boolean(answer) && answer.status() < 400, `the engine took the card (${answer?.status()})`);
    // The marks hold for the turn: the sword's goes with its action, the
    // bonus action picked beside it is still marked and is now the first.
    await eventually(async () => (await sword.getAttribute("data-suggested")) === null, { timeoutMs: 15_000, label: "the sword's mark gone once it is played" });
    await eventually(async () => (await hand.locator('[data-suggested="1"]').locator("visible=true").count()) === 1 && (await first.isVisible()), { timeoutMs: 15_000, label: "the bonus action still marked, now first" });
    check(asked.length === 1, `the rest of the picks were kept, not asked for again (${asked.length})`);
    await untilStill(page);
    await t.shot("suggest-hand-played");
    await eventually(async () => !(await first.isDisabled()), { timeoutMs: 15_000, label: "the button ready for the next pick" });
    await t.tap(first);
    await eventually(() => posts.length === 2, { timeoutMs: 15_000, label: "the second pick's POST" });
    const second = posts[1].postDataJSON();
    check(second.intent?.card === "feature" && /second.wind/i.test(JSON.stringify(second.intent)), `the next pick goes as its own card (${JSON.stringify(second.intent)})`);
    const took = await posts[1].response();
    check(Boolean(took) && took.status() < 400, `the engine took the second card (${took?.status()})`);

    // Nothing left worth playing: asked again, the pick is End turn. Its card
    // wears the mark, and the button shows it and why without pressing it.
    await eventually(async () => (await ask.isVisible()) && !(await ask.isDisabled()), { timeoutMs: 15_000, label: "Suggest again once the picks are played" });
    await ask.focus();
    await page.keyboard.press("Enter");
    const endCard = hand.locator('.hand-card[data-card-id="basic:end-turn"]').locator("visible=true").first();
    await eventually(async () => (await endCard.getAttribute("data-suggested")) === "1", { timeoutMs: 15_000, label: "End turn marked as the pick" });
    check(asked.filter((body) => body.mode === "fight").length === 2, "the new state was asked about");
    check(!asked.at(-1).moves.some((move) => move.intent?.card === "attack" && move.targets.includes(table.near)), "the spent sword is not asked about again");
    check((await first.innerText()).trim().toLowerCase() === "show me", `the button shows End turn, it does not press it (${await first.innerText()})`);
    await untilStill(page);
    await t.shot("suggest-hand-end-turn");
    await t.tap(first);
    await eventually(async () => (await why.isVisible()) && /Step back from the goblin/.test(await why.innerText()), { timeoutMs: 10_000, label: "End turn raised with its reason" });
    check(!ended.length, "showing End turn does not end the turn");
    await untilStill(page);
    await t.shot("suggest-hand-end-turn-why");
    await bothThemes(handScope, "End turn with its reason", "suggest-hand-end-turn-why");
    await page.keyboard.press("Escape");

    // ---- out of a fight ----
    const composer = page.locator(`${root}[data-tour="composer-modes"]`).locator("visible=true").first();
    const sceneAsk = composer.locator("[data-suggest-ask]");
    await withFreshHost(`/campaigns/${table.scene}`, async () => (await composer.isVisible()) && (await sceneAsk.isVisible()));
    const box = page.locator(`${root}[data-tour="composer-input"] textarea`).locator("visible=true").first();
    await box.fill("I nod to Nenna.");
    const before = posts.length;
    await sceneAsk.focus();
    await page.keyboard.press("Enter");
    const ideas = page.locator(`${root}[role="group"][aria-label="Ideas for your character"]`).locator("visible=true").first();
    await eventually(() => ideas.isVisible(), { timeoutMs: 15_000, label: "the scene ideas" });
    check((await ideas.locator("[data-suggest-idea]").count()) === IDEAS.length, "three drafts are offered");
    check(asked.at(-1)?.mode === "scene", `the composer asked for the scene (${JSON.stringify(asked.at(-1))})`);
    const ideaMotion = await ideas.evaluate((element) => getComputedStyle(element.querySelector(".session-idea-row")).animationName);
    check(ideaMotion !== "none", `the drafts arrive with motion (${ideaMotion})`);
    await untilStill(page);
    await t.shot("suggest-scene-ideas");
    await bothThemes(`${root}form:has([data-tour="composer-input"])`, "the composer with its ideas", "suggest-scene-ideas");

    // A draft goes into the box, after what was typed, and nothing is sent.
    await t.tap(ideas.locator("[data-suggest-idea]").first());
    await eventually(async () => (await box.inputValue()) === `I nod to Nenna. ${IDEAS[0].text}`, { timeoutMs: 10_000, label: `the draft in the box after the player's own words (${await box.inputValue()})` });
    await eventually(async () => !(await ideas.isVisible()), { timeoutMs: 10_000, label: "the ideas put away once one is taken" });
    check(posts.length === before, "taking a draft sends nothing");
    await eventually(() => box.evaluate((area) => document.activeElement === area), { timeoutMs: 5_000, label: "the keyboard in the message box, ready to edit" });
    await untilStill(page);
    await t.shot("suggest-scene-draft");
    await box.fill("");

    // ---- the Hints switch, at the table ----
    // On the header's plate from a tablet up, one press; a row of the table
    // menu on a phone.
    await eventually(() => sceneAsk.isVisible(), { timeoutMs: 10_000, label: "Suggest back beside the kinds" });
    const noSuggest = () => eventually(async () => (await page.locator(`${root}[data-suggest-ask]`).count()) === 0, { timeoutMs: 10_000, label: "no Suggest button once hints are off" });
    const tableMenu = page.locator(`${root}button[data-tour="header-menu"]`).locator("visible=true").first();
    if (viewport === "phone") {
      await tableMenu.focus();
      await page.keyboard.press("Enter");
      const hints = page.getByRole("menuitemcheckbox", { name: /Hints/ });
      await eventually(() => hints.isVisible(), { timeoutMs: 10_000, label: "Hints in the table menu" });
      check((await hints.getAttribute("aria-checked")) === "true", "hints are on unless switched off");
      const row = await hints.boundingBox();
      check(Boolean(row) && row.height >= 40, `the switch's row is a finger's size (${row?.height})`);
      await untilStill(page);
      await t.shot("suggest-hints-switch");
      const menu = serious(await axeViolations(page, '[role="menu"]'));
      check(!menu.length, `the table menu with its switch passes axe (${named(menu)})`);
      await hints.focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await hints.getAttribute("aria-checked")) === "false", { timeoutMs: 5_000, label: "the switch off, with the menu still open to show it" });
      await page.keyboard.press("Escape");
      await noSuggest();
      await untilStill(page);
      await t.shot("suggest-hints-off");
      // And on again, so the device is left as it was found.
      await tableMenu.focus();
      await page.keyboard.press("Enter");
      await eventually(() => hints.isVisible(), { timeoutMs: 10_000, label: "the table menu again" });
      await hints.focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await hints.getAttribute("aria-checked")) === "true", { timeoutMs: 5_000, label: "the switch back on" });
      await page.keyboard.press("Escape");
    } else {
      const hints = page.locator(`${root}header button[data-hints-switch]`).locator("visible=true").first();
      await eventually(() => hints.isVisible(), { timeoutMs: 10_000, label: "Hints on the table's header" });
      check((await hints.getAttribute("aria-pressed")) === "true", "hints are on unless switched off");
      check((await hints.getAttribute("aria-label")) === "Hints", "the switch is named for a screen reader");
      const size = await hints.boundingBox();
      check(Boolean(size) && size.height >= 36 && size.width >= 36, `the switch is the size of the header's other buttons (${JSON.stringify(size)})`);
      await untilStill(page);
      await t.shot("suggest-hints-switch");
      await bothThemes(`${root}header.session-header`, "the header with its Hints switch", "suggest-hints-switch");
      // One press, from the keyboard.
      await hints.focus();
      await page.keyboard.press("Enter");
      await eventually(async () => (await hints.getAttribute("aria-pressed")) === "false", { timeoutMs: 5_000, label: "the switch off" });
      await noSuggest();
      await untilStill(page);
      await t.shot("suggest-hints-off");
      // And on again, so the device is left as it was found.
      await page.keyboard.press("Enter");
      await eventually(async () => (await hints.getAttribute("aria-pressed")) === "true", { timeoutMs: 5_000, label: "the switch back on" });
    }
    await eventually(() => sceneAsk.isVisible(), { timeoutMs: 10_000, label: "Suggest back once hints are on" });

    // An older host: no route, so no button and no switch.
    if (t.app) return;
    await page.unroute("**/api/capabilities**");
    await page.route("**/api/capabilities**", async (route) => {
      const response = await route.fetch();
      const body = await response.json().catch(() => ({}));
      if (body.story) body.story = { ...body.story, configured: true, reachable: true };
      if (body.features) delete body.features.playerSuggest;
      await route.fulfill({ response, json: body });
    });
    await t.open(`/campaigns/${table.scene}`);
    await toTable();
    await eventually(() => composer.isVisible(), { timeoutMs: 30_000, label: "the composer on an older host" });
    await sleep(600);
    check((await page.locator(`${root}[data-suggest-ask]`).count()) === 0, "an older host's composer offers no Suggest");
    if (viewport === "phone") {
      await tableMenu.focus();
      await page.keyboard.press("Enter");
      await eventually(() => page.getByRole("menu").isVisible(), { timeoutMs: 10_000, label: "the table menu on an older host" });
      check((await page.getByRole("menuitemcheckbox", { name: /Hints/ }).count()) === 0, "an older host's table menu offers no Hints switch");
      await page.keyboard.press("Escape");
    } else {
      check((await page.locator(`${root}[data-hints-switch]`).count()) === 0, "an older host's header offers no Hints switch");
    }
    await page.unroute("**/api/capabilities**");
  },
};

// The WorldForge link editor and an entry's Links on a phone: every control
// a finger presses is 40 px or more each way (AGENTS.md, "a finger-sized
// target on phones"), and no two lie over each other. Before this, the
// who-knows-it buttons were 26 px tall, the One way row 16, each link's
// pencil and cross 12 by 12 and 4 px apart, the rows of the entry picker 32,
// and 201-world-cultures-past read only the labels and fields step 5 added.
// Read with a link open in each of its shapes (an ended membership with its
// rank, years and note, the author's own words, a second culture), with the
// other end still to pick, and at the largest Text size.
// Then every other view of WorldForge is walked with its forms open: the
// wiki's folders and new entry, an entry's editor, the web, the timeline
// with its calendars, the atlas with a pin, a region and the map's settings,
// secrets, stubs, types and health, at the usual and the largest Text size. Before this, a calendar's pencil and
// cross were 12 by 12 and a region's colours 20 by 20.
import { check, eventually, untilStill } from "../lib.mjs";

const FINGER = 39.5;

const scenario = {
  name: "world-link-phone",
  viewports: ["phone"],
  async run(t) {
    const { page, base, root, api } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: [1, 2].map((version) => ({ id: "workshop-world", version, how: "ended" })) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Links ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${id}`;
    const editor = page.locator(`${root}[data-tour="world-link-editor"]`).locator("visible=true").last();
    const linksSection = page.locator(`${root}section[aria-label="Links"]`).locator("visible=true").last();

    // Every control of the parts named that a finger can press, with its
    // box. A tick box is pressed through its label, so the label is read in
    // its place; a control that reaches past its face (.tap-reach, kit.css)
    // is read at its reach.
    const targets = (selector) =>
      page.evaluate((selector) => {
        const found = [];
        const seen = new Set();
        for (const scope of document.querySelectorAll(selector)) {
          if (scope.getBoundingClientRect().height === 0) continue;
          for (const node of scope.querySelectorAll("button, a[href], summary, input, select, textarea, [role=radio], [role=option], [role=combobox], [role=menuitem], [role=menuitemradio]")) {
            const pressed = node.matches("input[type=checkbox], input[type=radio]") ? node.closest("label") ?? node : node;
            // A pin marks one spot of a map: a wider reach would take the
            // tap meant for the pin or the ground beside it.
            if (seen.has(pressed) || pressed.matches(".wf-pin")) continue;
            seen.add(pressed);
            const box = pressed.getBoundingClientRect();
            // A folded <details> keeps its rows' boxes, unseen.
            if (box.width === 0 || box.height === 0 || !pressed.checkVisibility()) continue;
            // In a list that scrolls on its own, a row out of sight is not
            // over what lies below the list.
            const list = pressed.closest('[data-testid="world-folders"]')?.getBoundingClientRect();
            if (list && (box.top < list.top - 1 || box.bottom > list.bottom + 1)) continue;
            const reach = getComputedStyle(pressed, "::after");
            const reaches = pressed.classList.contains("tap-reach") && reach.content !== "none";
            const name = pressed.getAttribute("aria-label") || pressed.getAttribute("placeholder") || (pressed.textContent || "").trim().replace(/\s+/g, " ").slice(0, 50) || pressed.tagName;
            found.push({
              name,
              w: reaches ? Math.max(box.width, parseFloat(reach.width) || 0) : box.width,
              h: reaches ? Math.max(box.height, parseFloat(reach.height) || 0) : box.height,
              left: box.left,
              top: box.top,
              right: box.right,
              bottom: box.bottom,
              inside: [...seen].some((other) => other !== pressed && (other.contains(pressed) || pressed.contains(other))),
            });
          }
        }
        return found;
      }, selector);
    const fingerSized = async (selector, where) => {
      await untilStill(page).catch(() => undefined);
      const found = await targets(selector);
      check(found.length > 0, `${where}: something to press`);
      const small = found.filter((part) => part.w < FINGER || part.h < FINGER).map((part) => `${part.name} ${Math.round(part.w * 10) / 10}x${Math.round(part.h * 10) / 10}`);
      check(small.length === 0, `${where}: every control is finger-sized (${small.join("; ")})`);
      const lying = [];
      for (const [index, one] of found.entries()) {
        for (const other of found.slice(index + 1)) {
          if (one.inside || other.inside) continue;
          const over = Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1 && Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 1;
          if (over) lying.push(`${one.name} over ${other.name}`);
        }
      }
      check(lying.length === 0, `${where}: no control lies over another (${lying.join("; ")})`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(wide <= 1, `${where}: the page does not scroll sideways (${wide}px)`);
    };
    const shots = async (name) => {
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
          document.documentElement.style.colorScheme = value;
        }, theme);
        await untilStill(page).catch(() => undefined);
        await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
      }
      await page.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
        document.documentElement.style.colorScheme = "dark";
      });
    };
    const open = async (name) => {
      const button = page.getByRole("button", { name }).locator("visible=true").first();
      await button.scrollIntoViewIfNeeded();
      await t.tap(button);
      await eventually(() => editor.isVisible(), { label: `the editor behind "${name}"` });
      await untilStill(page).catch(() => undefined);
      await editor.scrollIntoViewIfNeeded();
    };
    const cancel = async () => {
      await t.tap(editor.getByRole("button", { name: "Cancel" }));
      await eventually(async () => (await page.locator(`${root}[data-tour="world-link-editor"]`).count()) === 0, { label: "the editor closed" });
    };
    try {
      const entities = `${shop}/world/entities`;
      const entity = async (typeId, name, extra = {}) => (await (await api.post(entities, { data: { typeId, name, ...extra } })).json()).entity;
      const mira = await entity("t_character", "Mira", { tagline: "A ferrywoman." });
      const folk = await entity("t_culture", "River Folk", { text: "They live by the water." });
      const hill = await entity("t_culture", "Hill Clans", { text: "They keep the high passes." });
      const crown = await entity("t_faction", "The River Crown", { tagline: "It rules the river." });
      const link = (lid, from, to, label, extra = {}) => ({ id: lid, from: from.ref, to: to.ref, label, veracity: "known", oneway: false, rank: "", ...extra });
      const kept = await api.patch(`${shop}/world`, {
        data: {
          links: [
            link("l_folk", mira, folk, "culture is", { first: true }),
            link("l_hill", mira, hill, "culture is"),
            link("l_was", mira, crown, "formerly member of", { rank: "Second Oar", past: { since: "1203", until: "1210", note: "Left after the purge" } }),
            link("l_spy", mira, crown, "spies on", { veracity: "hidden", oneway: true }),
            link("l_ally", mira, crown, "allied with"),
          ],
        },
      });
      check(kept.ok(), `five links, three of them to one entry (${kept.status()})`);
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(mira.ref)}`);
      await eventually(() => page.locator(`${root}[data-tour="world-entry"]`).locator("h3", { hasText: "Mira" }).count(), { timeoutMs: 30_000, label: "Mira's entry" });
      await eventually(() => linksSection.isVisible(), { timeoutMs: 30_000, label: "the entry's Links" });
      await linksSection.scrollIntoViewIfNeeded();

      // ---- the entry's links: each name, pencil and cross ----
      await fingerSized('section[aria-label="Links"]', "the entry's links");
      await shots("links");

      // ---- a new link, the other end still to pick ----
      await t.tap(page.getByRole("button", { name: "Add a link" }).locator("visible=true").last());
      await eventually(() => editor.isVisible(), { label: "the editor" });
      await editor.scrollIntoViewIfNeeded();
      await fingerSized('[data-tour="world-link-editor"]', "picking the other end");
      await shots("picker");
      await cancel();

      // ---- an ended membership: rank, years, note ----
      await open("Edit the link to The River Crown");
      await fingerSized('[data-tour="world-link-editor"]', "an ended membership");
      await shots("ended");
      // The pencil opened the link it belongs to, not its neighbour's cross.
      check((await links(api, shop)).length === 5, "the pencil removed nothing");

      // ---- the author's own words ----
      const words = editor.getByRole("combobox", { name: "The link's words" }).or(editor.getByRole("button", { name: "The link's words" })).locator("visible=true").last();
      await t.tap(words);
      const own = page.getByRole("option", { name: /Other words/ }).or(page.getByRole("menuitemradio", { name: /Other words/ })).or(page.getByRole("menuitem", { name: /Other words/ })).locator("visible=true").first();
      await eventually(() => own.isVisible(), { label: "the words on offer" });
      await fingerSized("[role=listbox], [role=menu]", "the words on offer");
      await own.scrollIntoViewIfNeeded();
      await t.tap(own);
      await eventually(() => editor.getByRole("textbox", { name: "Your own words" }).isVisible(), { label: "the box for the author's own words" });
      await fingerSized('[data-tour="world-link-editor"]', "the author's own words");
      await shots("own-words");
      await cancel();

      // ---- a second culture, which asks which comes first ----
      await open("Edit the link to Hill Clans");
      await eventually(() => editor.locator('[data-testid="world-link-first-culture"]').isVisible(), { label: "which culture comes first" });
      await fingerSized('[data-tour="world-link-editor"]', "a second culture");
      await shots("culture");

      // ---- the largest Text size ----
      await textSize(page, 1.5);
      await untilStill(page).catch(() => undefined);
      await editor.scrollIntoViewIfNeeded();
      await fingerSized('[data-tour="world-link-editor"]', "a second culture at the largest text");
      await shots("culture-large-text");
      await cancel();
      await linksSection.scrollIntoViewIfNeeded();
      await fingerSized('section[aria-label="Links"]', "the entry's links at the largest text");
      await shots("links-large-text");

      const world = { t, shop, id, fingerSized, shots, mira, folk, crown };
      await everyView({ ...world, scale: 1 });
      await everyView({ ...world, scale: 1.5 });
    } finally {
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};

// The reader's Text size, as src/lib/theme-mode.ts settles it.
async function textSize(page, scale) {
  await page.evaluate((scale) => {
    const top = document.documentElement;
    top.style.setProperty("--ui-scale", String(scale));
    top.style.fontSize = scale === 1 ? "" : `${scale * 100}%`;
    if (scale === 1) delete top.dataset.textSize;
    else top.dataset.textSize = "large";
  }, scale);
}

// The rest of the editor, view by view, each with the forms it opens.
async function everyView({ t, shop, id, fingerSized, shots, mira, folk, crown, scale }) {
  const { page, api, root } = t;
  const seeded = await api.patch(`${shop}/world`, {
    data: {
      folders: [{ id: "cat_river", name: "The river", parentId: "" }, { id: "cat_ford", name: "The fords", parentId: "cat_river" }],
      calendars: [
        { id: "cal_river", name: "River Reckoning", abbrev: "RR", epochOffset: 0, notes: "" },
        { id: "cal_hill", name: "Hill Count", abbrev: "HC", epochOffset: 300, notes: "" },
      ],
      events: [{ id: "e_flood", title: "The long flood", body: "The river took the lower town.", era: "The wet years", when: { calendarId: "cal_river", yearNum: 1203, year: "" }, refs: [mira.ref, crown.ref], canon: "canon" }],
      secrets: [{ id: "s_oar", title: "Mira still holds the oar", subject: mira.ref, notes: "She never gave it back.", knownBy: [crown.ref], partyKnows: false }],
      stubs: [{ id: "stub_kes", name: "Kes the Tollkeeper", note: "", source: "manual", status: "open" }],
      maps: [
        { id: "m_river", name: "The river", image: "", parentPinId: "", regions: [{ id: "r_low", name: "The lowlands", points: [{ x: 0.5, y: 0.5 }, { x: 0.9, y: 0.5 }, { x: 0.9, y: 0.9 }, { x: 0.5, y: 0.9 }], color: "#d4ab3a", ref: "", notes: "" }] },
        { id: "m_town", name: "The lower town", image: "", parentPinId: "", regions: [] },
      ],
      pins: [{ id: "p_ferry", mapId: "m_river", x: 0.25, y: 0.3, name: "The ferry", ref: mira.ref, linkedMapId: "", notes: "" }],
    },
  });
  check(seeded.ok(), `a world with something in every view (${seeded.status()})`);

  const panel = page.locator(`${root}[data-world-at]`).locator("visible=true").first();
  const at = async (view, ready, where = "") => {
    await t.open(`/workshop/${id}?system=world&view=${view}${where}`);
    await textSize(page, scale);
    await eventually(() => ready().isVisible(), { timeoutMs: 30_000, label: `the ${view} view` });
  };
  const press = async (button, opened, label) => {
    await button.scrollIntoViewIfNeeded();
    await t.tap(button);
    await eventually(() => opened().isVisible(), { label });
  };
  const button = (name, scope = panel) => scope.getByRole("button", { name }).locator("visible=true").first();
  const read = async (where, picture = false) => {
    await fingerSized("[data-world-at]", scale === 1 ? where : `${where} at the largest text`);
    if (picture && scale === 1) await shots(where.replace(/[^a-z]+/gi, "-"));
  };

  // ---- the wiki: type filters, folders, a new entry ----
  const fords = () => panel.getByRole("button", { name: "The fords", exact: true }).first();
  await at("wiki", fords);
  await press(button("New folder"), () => panel.getByRole("textbox", { name: "Folder name" }), "the new folder's box");
  await press(button("New entry"), () => panel.getByRole("button", { name: "Cancel" }).or(panel.getByRole("button", { name: "Create" })).first(), "the new entry's form");
  await read("the wiki with a new entry", true);

  // ---- an entry, then its editor ----
  await at("wiki", () => panel.locator('[data-tour="world-entry"]'), `&entry=${encodeURIComponent(folk.ref)}`);
  await read("an entry");
  await press(panel.locator('[data-tour="world-edit"]'), () => button("Cancel"), "the entry's editor");
  await read("the entry editor", true);

  // ---- the web, around one entry ----
  await at("web", () => panel.locator('[data-tour="world-web"]'));
  await read("the web", true);

  // ---- the timeline: calendars, a calendar's form, an event's form ----
  await at("timeline", () => button("Edit River Reckoning"));
  await read("the timeline", true);
  await press(button("Edit River Reckoning"), () => button("Cancel"), "the calendar's form");
  check((await (await api.get(`${shop}/world`)).json()).doc.calendars.length === 2, "the pencil removed no calendar");
  await read("a calendar's form");
  await t.tap(button("Cancel"));
  await press(button("Edit The long flood"), () => button("Cancel"), "the event's form");
  await read("an event's form", true);

  // ---- the atlas: a map, its settings, a pin, a region, a region by hand ----
  const surface = () => panel.locator('[data-testid="atlas-surface"]');
  const card = () => panel.locator('[data-tour="world-atlas-card"]');
  await at("atlas", surface);
  if (!(await panel.locator(".wf-pin").count())) await t.tap(button("The river"));
  await eventually(() => panel.locator(".wf-pin").count(), { label: "the map's pin" });
  await read("the atlas");
  await press(panel.locator('[data-testid="atlas-settings-button"]'), () => button("Cancel").or(button("Save")).first(), "the map's settings");
  await read("the map's settings", true);
  await t.tap(panel.locator('[data-testid="atlas-settings-button"]'));
  await press(panel.locator(".wf-pin").first(), card, "the pin's card");
  await read("a pin's card", true);
  await t.tap(button("Close", card()));
  await eventually(async () => (await card().count()) === 0, { label: "the card closed" });
  const box = await surface().boundingBox();
  await page.touchscreen.tap(box.x + box.width * 0.62, box.y + box.height * 0.82);
  await eventually(() => card().getByRole("radiogroup", { name: "Colour" }).isVisible(), { label: "the region's card" });
  await press(card().getByText(/^Corners/), () => card().getByRole("button", { name: "Add a corner" }), "the region's corners");
  await read("a region's card", true);
  await t.tap(panel.getByRole("radio", { name: "Draw a region" }));
  await eventually(() => panel.locator('[data-testid="atlas-region-by-numbers"]').isVisible(), { label: "a region by hand" });
  await read("drawing a region");

  // ---- secrets, stubs, types, health ----
  await at("secrets", () => panel.locator('[data-testid="secret-edit"]').first());
  await read("the secrets");
  await press(panel.locator('[data-testid="secret-edit"]').first(), () => button("Cancel"), "the secret's form");
  await read("a secret's form", true);
  await at("stubs", () => panel.getByText("Kes the Tollkeeper").first());
  await press(button("Write it"), () => panel.getByText("Write Kes the Tollkeeper as"), "what to write it as");
  await read("the stubs", true);
  await at("types", () => button("New type"));
  await read("the types");
  await press(button("New type"), () => button("Cancel"), "the type's form");
  await read("a type's form", true);
  // The floating QR button's corner is clear once the page is at its end.
  check(
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const dock = document.querySelector(".server-address-dock button")?.getBoundingClientRect();
      const ends = [...document.querySelectorAll("main button, main input, main textarea")].filter((node) => node.checkVisibility()).map((node) => node.getBoundingClientRect().bottom);
      return !dock || Math.max(...ends) <= dock.top;
    }),
    "the last control of the page scrolls clear of the floating QR button",
  );
  await at("health", () => panel.locator('[data-tour="world-view-health"]'));
  await read("the world's health");
}

async function links(api, shop) {
  return (await (await api.get(`${shop}/world`)).json()).doc?.links ?? [];
}

export default scenario;

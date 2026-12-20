// Issue 1480: a level 1 druid with the Entertainer background, built from
// the recommended kit, carried a "Druidic Focus" and a "Favor of an admirer"
// that nothing recognised. The ⓘ card asked the content pack by the name on
// the sheet, and the pack files the druid's focus as "Sprig of mistletoe"
// and has no keepsakes at all, so both cards (and 131 other kit items' cards,
// with the pack and without it: the cleric's holy symbol, the wizard's arcane
// focus, the bard's oil) read "No details available". The keepsake was in no
// table either, so use_item spent it like a potion, and the storyteller saw
// a bare "Favor of an admirer" in the inventory.
//
// The card now falls back to the book's gear row with the SRD's own
// paragraph, or to the kit's card (where the item came from, and what a
// keepsake is); use_item keeps a keepsake, and the inventory line names it
// one.
// `card` below asks the content routes the way the ⓘ card does
// (src/components/ui/InfoDialog.tsx ItemBody), so it holds with the pack and
// without it (CI has none).
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { hasPack, openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-kit-gear-cards");
const { buildItemSheet } = await import("../src/lib/help/item-sheet.ts");
const { contentSlug } = await import("../src/lib/help/index.ts");
const { contentReadingData } = await import("../src/lib/content/published-reading-logic.ts");
const { textKey } = await import("../src/lib/language/text-logic.ts");
const { srdBackgroundOptions, srdClassOptions } = await import("../src/lib/characters/options.ts");
const { expandBackgroundGear } = await import("../src/lib/srd/gear-choices.ts");
const { startingKitFor, kitNames, slotChoices } = await import("../src/lib/srd/starting-kit.ts");
const { CLASS_KITS } = await import("../src/lib/srd/starting-kit-data.ts");
const { GENRE_KITS } = await import("../src/lib/srd/genre-kits.ts");
const { KEEPSAKE_NAMES } = await import("../src/lib/srd/keepsakes.ts");
const { itemUseProblem } = await import("../src/lib/dm/item-logic.ts");
const { describeEquipmentItem } = await import("../src/lib/dm/equipment-line.ts");

const world = await openWorld();
const detail = await world.route("content/[kind]/[slug]");
const content = await world.route("content/[kind]");

// The card for a carried item, read as ItemBody reads it: the chip's slug,
// a search by name kept to exact names, and a fallback after the pack's rows.
async function card(name) {
  world.signIn(world.owner);
  const slug = contentSlug(name);
  const direct = await call(detail, "GET", undefined, { kind: "items", slug }, `http://test/api/content/items/${encodeURIComponent(slug)}`);
  const query = new URLSearchParams({ q: textKey(name), limit: "20" });
  const search = await call(content, "GET", undefined, { kind: "items" }, `http://test/api/content/items?${query}`);
  const hits = (search.json?.results ?? []).filter((entry) => textKey(entry.name) === textKey(name)).map((entry) => contentReadingData(entry));
  const own = direct.status === 200 ? contentReadingData(direct.json.entry) : undefined;
  return { sheet: buildItemSheet(name, direct.json?.fallback ? [...hits, own] : [own, ...hits]), direct };
}

function backgroundNamed(id) {
  const background = srdBackgroundOptions().find((entry) => entry.id === id);
  assert.ok(background, `no bundled ${id} background`);
  return background;
}

function backgroundKit(background) {
  return expandBackgroundGear(background.equipment, { tools: [], backgroundTools: background.tools ?? [], picks: [] }).names.filter((name) => !/^\d[\d,]*\s*gp$/i.test(name));
}

await test("the issue's druid: the recommended kit and the Entertainer's carry a Druidic Focus and a Favor of an admirer", () => {
  const druid = srdClassOptions().find((entry) => entry.id === "druid");
  const kit = kitNames(startingKitFor(druid, null).items);
  assert.ok(kit.includes("Druidic Focus"), kit.join(", "));
  assert.ok(backgroundKit(backgroundNamed("entertainer")).includes("Favor of an admirer"));
});

await test("the Druidic Focus card is the SRD's druidic focus, at its price", async () => {
  const { sheet, direct } = await card("Druidic Focus");
  assert.ok(sheet, "no card");
  assert.match(sheet.description ?? "", /A druidic focus might be a sprig of mistletoe or holly/);
  assert.equal(sheet.cost, "1 gp");
  assert.equal(direct.json?.fallback, true, "the stand-in is not marked as one");
});

await test("the Favor of an admirer card says it is a keepsake, from which background, with no rules", async () => {
  const { sheet } = await card("Favor of an admirer");
  assert.ok(sheet, "no card");
  assert.equal(sheet.type, "Keepsake");
  assert.match(sheet.description ?? "", /love letter/);
  assert.match(sheet.description ?? "", /Entertainer/);
  assert.match(sheet.description ?? "", /no rules of its own/);
});

await test("the other classes' foci and kit gear read the book too", async () => {
  for (const [name, words] of [
    ["Holy Symbol", /representation of a god or pantheon/],
    ["Arcane Focus", /designed to channel the power of arcane spells/],
    ["Oil (flask)", /Oil usually comes in a clay flask/],
    ["Climber's Kit", /pitons, boot tips, gloves, and a harness/],
    ["Explorer's Pack", /Includes a backpack, a bedroll/],
  ]) {
    const { sheet } = await card(name);
    assert.match(sheet?.description ?? "", words, `${name}: ${JSON.stringify(sheet)}`);
  }
});

await test("every item a bundled class or background kit hands out has a card", async () => {
  const names = new Set();
  for (const kit of Object.values({ ...CLASS_KITS, ...GENRE_KITS })) {
    for (const option of kit.lines.flatMap((line) => line.options)) {
      for (const item of option.items) {
        names.add(item.name);
      }
      // Every form a focus or an instrument line may come to, and every
      // weapon a slot offers.
      for (const slot of option.slots ?? []) {
        for (const name of slotChoices(slot)) {
          names.add(name);
        }
      }
    }
  }
  for (const background of srdBackgroundOptions()) {
    for (const name of backgroundKit(background)) {
      names.add(name);
    }
  }
  const missing = [];
  for (const name of names) {
    if (!(await card(name)).sheet) {
      missing.push(name);
    }
  }
  assert.deepEqual(missing, [], `no card for ${missing.join(", ")}${hasPack ? "" : " (no content pack)"}`);
});

await test("a name no kit or table knows still has no card", async () => {
  const { sheet, direct } = await card("Glowing pebble of Zarn");
  assert.equal(sheet, null);
  assert.equal(direct.status, 404);
});

await test("every keepsake is a line a bundled background hands out, as the sheet spells it", () => {
  const handed = new Set(srdBackgroundOptions().flatMap((background) => backgroundKit(background)));
  for (const name of KEEPSAKE_NAMES) {
    assert.ok(handed.has(name), `${name} is no background's line`);
  }
});

await test("a keepsake is kept: use_item refuses it, and the inventory line names it one", async () => {
  const hero = world.addHero({ class: "bard", level: 1, equipment: [{ name: "Favor of an admirer", qty: 1 }, { name: "Lute", qty: 1 }] });
  assert.ok(itemUseProblem({ name: "Favor of an admirer" }), "use_item would spend the keepsake");
  // A lucky charm the model buys with tags of its own is what they say.
  assert.equal(itemUseProblem({ name: "Lucky charm", tags: ["consumable"] }), null);
  const used = await world.invoke("use_item", { characterId: hero.id, item: "Favor of an admirer" });
  assert.notEqual(used.ok, true, JSON.stringify(used));
  assert.match(used.error ?? "", /keepsake, kept and never used up/);
  assert.ok(world.sheet(hero.id).equipment.some((item) => item.name === "Favor of an admirer"), "the keepsake was spent");
  const line = describeEquipmentItem({ name: "Favor of an admirer", qty: 1 }, []);
  assert.equal(line, "Favor of an admirer (keepsake)");
  assert.equal(describeEquipmentItem({ name: "Lute", qty: 1 }, []), "Lute");
});

await finish();

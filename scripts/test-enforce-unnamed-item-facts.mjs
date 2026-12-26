// What a granted item is (src/lib/dm/ai-gate.ts itemFacts): the engines read
// an item by its row or its tags, never the words of its name. A thing no
// table knows by name, granted with nothing said of what it is, is a plain
// story item on the first call, and the answer says so and names the call
// that says more (reveal_item); asked for instead, a small model sent the
// same grant back until the turn ran out, and the story's own papers reached
// no pack (arc run 2026-12-26). What rules cannot do without is still asked:
// a healing potion's kind, a scroll's spell, the price of goods no list
// prices. The same at every table language; the console is never asked. What
// an item is stays with it: through the shared pack and in its price.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-unnamed-item-facts");
const world = await openWorld({ campaign: { maxPlayers: 10 } });
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets, getSheetById } = await import("../src/lib/db/sheets.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { getParty } = await import("../src/lib/db/party.ts");
const { listPriceCp } = await import("../src/lib/dm/trade-value.ts");
const { grantItemMath } = await import("../src/lib/dm/mutation-math.ts");

// The model's call, through the turn loop's dispatch.
async function ai(name, args, actor) {
  world.say("player", "I take it.", actor);
  const turn = createDmTurn(world.campaignId, []);
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() });
}

const hero = world.addHero({ class: "fighter", level: 3 });
const carried = (name) => getSheetById(hero.id).equipment.find((item) => item.name === name);

await test("A thing no table knows by name, sent with no tags, is a plain story item on the first call, at every table; the answer says so, and reveal_item says later what it is.", async () => {
  // The run's own lost items, and a potion in the table's own words.
  for (const name of ["brass tide-anchor", "Maerin's journal", "a tarnished silver signet ring", "Potion de soins du marais", "Heiltrank", "Glowing vial"]) {
    const out = await ai("grant_item", { characterId: hero.id, item: name, reason: "the chest" }, hero);
    assert.equal(out.ok, true, `${name}: ${out.error}`);
    assert.match(out.as, /story item with no rules of its own/, name);
    assert.match(out.as, /reveal_item/, name);
    assert.equal(carried(name)?.tags, undefined, `${name} was given tags nobody sent`);
  }
  // Said with the call, nothing is added to the answer.
  const said = await ai("grant_item", { characterId: hero.id, item: "Lettera del capitano", tags: [], reason: "the courier" }, hero);
  assert.equal(said.ok, true, said.error);
  assert.equal(said.as, undefined);
  // What it turns out to be, with the tool that says so of any carried thing.
  const revealed = await ai("reveal_item", { characterId: hero.id, item: "Heiltrank", srdName: "Potion of Healing", reason: "Tobin knows the smell" }, hero);
  assert.equal(revealed.ok, true, revealed.error);
  assert.equal(carried("Heiltrank").srdName, "Potion of Healing");
  // An item that already says what it is cannot be said again that way.
  const again = await ai("reveal_item", { characterId: hero.id, item: "Heiltrank", srdName: "Potion of Greater Healing", reason: "a second guess" }, hero);
  assert.equal(again.retry, true);
  assert.match(again.error, /or a story item nothing was said of yet/);
});

await test("A tag that contradicts the thing its name says it is is left off, and the answer says so (the run's rope granted as a rod); a tag the lists bear out, or cannot speak to, stays.", async () => {
  const { misfitTags } = await import("../src/lib/srd/item-tag-fit.ts");
  assert.deepEqual(misfitTags(["Coil of tarred rope"], ["rod"]), ["rod"]);
  assert.deepEqual(misfitTags(["Silver ring"], ["rod", "kept"]), ["rod"], "how it is used fits anything");
  assert.deepEqual(misfitTags(["Suit of old armor"], ["arrows"]), ["arrows"]);
  // Must not trip: the lists' own kinds, words no list knows, the tag's own
  // word in the name, and another language.
  assert.deepEqual(misfitTags(["Wand of sparks"], ["wand", "arcane_focus"]), []);
  assert.deepEqual(misfitTags(["Pitch brand"], ["torch"]), []);
  assert.deepEqual(misfitTags(["Fackel"], ["torch"]), []);
  assert.deepEqual(misfitTags(["Ritual dagger (holy symbol)"], ["holy_symbol"]), []);
  assert.deepEqual(misfitTags(["ward sigil-stones"], ["gem"]), []);
  assert.deepEqual(misfitTags(["Waterskin"], ["water", "carried"]), []);
  assert.deepEqual(misfitTags(["tide-relic"], ["kept"]), []);
  const out = await ai("grant_item", { characterId: hero.id, item: "Coil of tarred rope", tags: ["rod"], reason: "the boat bay" }, hero);
  assert.equal(out.ok, true, out.error);
  assert.match(out.tags, /Stored without the tag "rod"/);
  assert.deepEqual(carried("Coil of tarred rope").tags ?? [], []);
  // A person at the console picked the tag on purpose.
  const byHand = await world.invoke("grant_item", { characterId: hero.id, item: "Length of tarred rope", tags: ["rod"], reason: "the console" });
  assert.equal(byHand.ok, true, byHand.error);
  assert.deepEqual(carried("Length of tarred rope").tags, ["rod"]);
});

await test("Goods no list prices are bought with their price alone: no tags are asked for, and with no price only the price is.", async () => {
  world.patch(hero.id, { gold: 10 });
  const unpriced = await ai("purchase", { characterId: hero.id, action: "buy", item: "page of paper from the counter", reason: "a loose page" }, hero);
  assert.equal(unpriced.retry, true);
  assert.match(unpriced.error, /send it again with price/);
  assert.ok(!/tags/.test(unpriced.error), unpriced.error);
  const bought = await ai("purchase", { characterId: hero.id, action: "buy", item: "page of paper from the counter", price: 0.02, reason: "a loose page" }, hero);
  assert.equal(bought.ok, true, bought.error);
  assert.ok(carried("page of paper from the counter"));
});

await test("Told it heals, the potion is asked which healing potion it is, and granted once srdName names it; tags [] grants a thing that is none of them.", async () => {
  const asked = await ai("grant_item", { characterId: hero.id, item: "Pozione di guarigione", tags: ["consumable", "potion", "healing_potion"], reason: "the chest" }, hero);
  assert.equal(asked.retry, true, "a healing potion of no kind was granted");
  assert.match(asked.error, /srdName naming the potion's kind/);
  const granted = await ai("grant_item", { characterId: hero.id, item: "Pozione di guarigione", srdName: "Potion of Healing", tags: ["consumable", "potion", "healing_potion"], reason: "the chest" }, hero);
  assert.equal(granted.ok, true, granted.error);
  assert.deepEqual(carried("Pozione di guarigione").tags, ["consumable", "potion", "healing_potion"]);
  const letter = await ai("grant_item", { characterId: hero.id, item: "Lettera sigillata", tags: [], reason: "the courier" }, hero);
  assert.equal(letter.ok, true, letter.error);
});

await test("A spell scroll that names no spell is asked for it, whatever it is called; named, it is granted.", async () => {
  const english = await ai("grant_item", { characterId: hero.id, item: "Spell Scroll of Cure Wounds", reason: "the chest" }, hero);
  assert.equal(english.retry, true, "the English scroll was granted without its spell");
  assert.match(english.error, /send it again with the spell/);
  const tagged = await ai("grant_item", { characterId: hero.id, item: "Pergamena di Cura ferite", tags: ["consumable", "scroll"], reason: "the chest" }, hero);
  assert.equal(tagged.retry, true, "the tagged scroll was granted without its spell");
  assert.match(tagged.error, /send it again with the spell/);
  const named = await ai("grant_item", { characterId: hero.id, item: "Spell Scroll of Cure Wounds", tags: ["consumable", "scroll"], spell: "Cure Wounds", reason: "the chest" }, hero);
  assert.equal(named.ok, true, named.error);
  assert.equal(carried("Spell Scroll of Cure Wounds").spell, "Cure Wounds");
  const unread = await ai("grant_item", { characterId: hero.id, item: "Rotolo sigillato", unidentified: true, reason: "the chest" }, hero);
  assert.equal(unread.ok, true, unread.error);
});

await test("An SRD item by its English name is never asked, and the console is never asked.", async () => {
  for (const name of ["Potion of Healing", "Longsword", "Rope, hempen (50 feet)"]) {
    const out = await ai("grant_item", { characterId: hero.id, item: name, reason: "the chest" }, hero);
    assert.equal(out.ok, true, `${name}: ${out.error}`);
  }
  const console = await world.invoke("grant_item", { characterId: hero.id, item: "Strano amuleto", reason: "the console" });
  assert.equal(console.ok, true, console.error);
});

await test("Named as the SRD item it is, a potion in the table's language works as that item: the Elixir of Health cures the poisoned.", async () => {
  world.patch(hero.id, { equipment: [], conditions: ["poisoned"], conditionMeta: {} });
  const granted = await ai("grant_item", { characterId: hero.id, item: "Elisir di salute", srdName: "elixir of health", reason: "the chest" }, hero);
  assert.equal(granted.ok, true, granted.error);
  assert.equal(carried("Elisir di salute").srdName, "Elixir of Health", "the row's own spelling is stored");
  const used = await world.invoke("use_item", { characterId: hero.id, item: "Elisir di salute" });
  assert.equal(used.ok, true, used.error);
  assert.equal(getSheetById(hero.id).conditions.includes("poisoned"), false);
});

await test("An srdName no list holds is asked again, from the model and the console alike, and nothing is granted.", async () => {
  for (const out of [
    await ai("grant_item", { characterId: hero.id, item: "Elisir strano", srdName: "Elixir of Nowhere", reason: "the chest" }, hero),
    await world.invoke("grant_item", { characterId: hero.id, item: "Elisir strano", srdName: "Elixir of Nowhere", reason: "the console" }),
  ]) {
    assert.equal(out.retry, true, "an unknown srdName was stored");
    assert.match(out.error, /no SRD or pack item is called "Elixir of Nowhere"/);
  }
  assert.equal(carried("Elisir strano"), undefined);
});

await test("An srdName that carries a bonus is asked again, with the bonus kept in the name, and nothing is granted.", async () => {
  for (const srdName of ["Longsword +1", "+2 Plate", "Weapon, +1", "Shield +3"]) {
    const out = await ai("grant_item", { characterId: hero.id, item: "Lama del destino", srdName, reason: "the chest" }, hero);
    assert.equal(out.retry, true, `${srdName} was stored`);
    assert.match(out.error, /carries a bonus, which belongs in name/, srdName);
  }
  assert.equal(carried("Lama del destino"), undefined);
  const granted = await ai("grant_item", { characterId: hero.id, item: "Lama del destino +1", srdName: "Longsword", reason: "the chest" }, hero);
  assert.equal(granted.ok, true, granted.error);
  assert.equal(carried("Lama del destino +1").srdName, "Longsword");
});

await test("A spell named for a thing no row knows makes it a spell scroll, with no question asked.", async () => {
  const out = await ai("grant_item", { characterId: hero.id, item: "Rotolo di Dardo incantato", spell: "Magic Missile", reason: "the chest" }, hero);
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(carried("Rotolo di Dardo incantato").tags, ["consumable", "scroll"]);
  assert.equal(carried("Rotolo di Dardo incantato").spell, "Magic Missile");
});

await test("What an item is goes into the shared pack and comes back out with it, and an unidentified one stays unidentified.", async () => {
  world.patch(hero.id, { equipment: [
    { name: "Pozione di guarigione", qty: 1, tags: ["consumable", "potion", "healing_potion"] },
    { name: "Elisir di salute", qty: 1, srdName: "Elixir of Health" },
    { name: "Rubino", qty: 1, tags: ["gem"], worth: 1000 },
    { name: "a sealed vial", qty: 1, identified: false },
  ] });
  for (const name of ["Pozione di guarigione", "Elisir di salute", "Rubino", "a sealed vial"]) {
    const stowed = await world.invoke("party_stash", { do: "stow", characterId: hero.id, item: name });
    assert.equal(stowed.ok, true, `${name}: ${stowed.error}`);
  }
  const pack = Object.fromEntries(getParty(world.campaignId).inventory.map((item) => [item.name, item]));
  assert.deepEqual(pack["Pozione di guarigione"].tags, ["consumable", "potion", "healing_potion"]);
  assert.equal(pack["Elisir di salute"].srdName, "Elixir of Health");
  assert.equal(pack["Rubino"].worth, 1000);
  assert.equal(pack["a sealed vial"].identified, false);
  for (const name of ["Pozione di guarigione", "Elisir di salute", "Rubino", "a sealed vial"]) {
    const taken = await world.invoke("party_stash", { do: "take", characterId: hero.id, item: name });
    assert.equal(taken.ok, true, `${name}: ${taken.error}`);
  }
  assert.deepEqual(carried("Pozione di guarigione").tags, ["consumable", "potion", "healing_potion"]);
  assert.equal(carried("Elisir di salute").srdName, "Elixir of Health");
  assert.equal(carried("Rubino").worth, 1000);
  assert.equal(carried("a sealed vial").identified, false);
});

await test("A published item tagged a healing potion is asked which potion it is, as a thing no table knows is; a workshop scroll that holds its own spell is granted without naming it.", async () => {
  const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
  const { scrollSpell } = await import("../src/lib/srd/scrolls.ts");
  // A published name is no workshop entry: tagged a healing potion, a Healer's Kit would heal by no row.
  const kit = await ai("grant_item", { characterId: hero.id, item: "Healer's Kit", tags: ["healing_potion"], reason: "the chest" }, hero);
  assert.equal(kit.retry, true, "a published item tagged a healing potion was granted with no kind named");
  assert.match(kit.error, /srdName naming the potion's kind/);
  createHomebrew(world.owner.id, { kind: "item", name: "Scroll of Sparks", data: { desc: "Crackling script.", itemKind: "gear", tags: ["consumable", "scroll"], scrollSpell: "Magic Missile" } });
  const given = await ai("grant_item", { characterId: hero.id, item: "Scroll of Sparks", tags: ["scroll"], reason: "the tower" }, hero);
  assert.equal(given.ok, true, given.error);
  assert.equal(scrollSpell(carried("Scroll of Sparks")), "Magic Missile", "the granted workshop scroll holds no spell");
});

test("An item named as an SRD item is priced as that item, and two of different rows never merge.", () => {
  // A list price is the pack's, and CI has no pack.
  if (world.hasPack) {
    assert.equal(listPriceCp({ name: "Spada lunga", srdName: "Longsword" }), 1500);
  }
  const two = grantItemMath([{ name: "Pozione", qty: 1, srdName: "Potion of Healing" }], "Pozione", 1, { srdName: "Potion of Heroism" });
  assert.equal(two.equipment.length, 2);
});

world.close();
finish();

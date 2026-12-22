// Faction ranks and gods (the living world build-out, Dec 2026): ranks on the
// standing ladder pay out in engine pieces (a price change and goods at
// members' shops, a gift once, a hook as prep, a blessing or curse through
// the effect engine), a deed moves standing by itself (issue 870), and a god
// is a faction whose favour each worshipper holds.
import assert from "node:assert/strict";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-faction-ranks");

const logic = await import("../src/lib/dm/faction-ranks-logic.ts");
const { renderFactionsForPrompt, FACTION_RULE } = await import("../src/lib/dm/faction-logic.ts");
const { insertFaction, getFaction, updateFaction } = await import("../src/lib/db/factions.ts");
const { getParty, setParty } = await import("../src/lib/db/party.ts");
const { listEffects } = await import("../src/lib/db/active-effects.ts");
const { listPrepCards } = await import("../src/lib/db/prep-cards.ts");
const { listOpenItemProposals } = await import("../src/lib/db/item-proposals.ts");
const { getSheetById, patchSheet } = await import("../src/lib/db/sheets.ts");
const { insertShop, getShop } = await import("../src/lib/db/shops.ts");
const { shopView } = await import("../src/lib/db/shop-view.ts");
const { createNpcFromDraft } = await import("../src/lib/db/npcs.ts");
const { blankDraft } = await import("../src/lib/npcs/forge.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { factionToolsFor } = await import("../src/lib/dm/faction-tools.ts");
const { factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
const { setStanding } = await import("../src/lib/dm/faction-ranks.ts");

const blessing = { name: "Reed-blessed", modifiers: [{ field: "save", mode: "add", value: 1 }] };
const RANKS = [
  { id: "wanted", at: -3, name: "Wanted", priceShift: 50, blessing: { name: "Marked by the Court", modifiers: [{ field: "check", mode: "disadvantage" }] } },
  { id: "friend", at: 1, name: "Friend of the Court", priceShift: -10 },
  {
    id: "blade",
    at: 3,
    name: "Sworn Blade",
    title: "Blade",
    priceShift: -20,
    stock: [{ name: "Reed-court longsword", priceCp: 2000 }],
    gift: { name: "Reed signet", priceCp: 500 },
    hook: "The Court asks the Blades to escort a barge through the fens.",
    blessing,
  },
];

// ---- the pure half ----

await test("ranks are kept one to a step, ordered, never at zero, with prices and goods bounded", () => {
  const ranks = logic.normalizeRanks([
    { id: "b", at: 3, name: "Sworn", priceShift: -500, stock: Array.from({ length: 9 }, (_, index) => ({ name: `Thing ${index}` })) },
    { id: "a", at: 1, name: "Friend" },
    { id: "z", at: 0, name: "Nobody" },
    { id: "c", at: 3, name: "Second at three" },
    { id: "d", at: -2, name: "" },
    { id: "a", at: -4, name: "Hunted" },
  ]);
  assert.deepEqual(ranks.map((rank) => [rank.at, rank.name]), [[-4, "Hunted"], [1, "Friend"], [3, "Sworn"]]);
  assert.equal(ranks[2].priceShift, logic.PRICE_SHIFT_MIN);
  assert.equal(ranks[2].stock.length, logic.MAX_RANK_STOCK);
  assert.notEqual(ranks[0].id, ranks[1].id, "a repeated id is made unique");
});

await test("standing holds every rank it has passed, on either side of zero, and names the furthest", () => {
  const ranks = logic.normalizeRanks(RANKS);
  assert.deepEqual(logic.heldRanks(ranks, 4).map((rank) => rank.id), ["friend", "blade"]);
  assert.deepEqual(logic.heldRanks(ranks, -4).map((rank) => rank.id), ["wanted"]);
  assert.deepEqual(logic.heldRanks(ranks, 0), []);
  assert.equal(logic.topRank(ranks, 4).id, "blade");
  assert.equal(logic.nextRank(ranks, 1).id, "blade");
  assert.equal(logic.nextRank(ranks, 5), null);
  assert.deepEqual(logic.rankChange(ranks, 0, 3).gained.map((rank) => rank.id), ["friend", "blade"]);
  assert.deepEqual(logic.rankChange(ranks, 3, 2).lost.map((rank) => rank.id), ["blade"]);
});

await test("a member's counter takes the deepest discount held, or the steepest surcharge", () => {
  const ranks = logic.normalizeRanks(RANKS);
  assert.equal(logic.priceShiftFor(ranks, 4).shift, -20);
  assert.equal(logic.priceShiftFor(ranks, 2).shift, -10);
  assert.equal(logic.priceShiftFor(ranks, -3).shift, 50);
  assert.equal(logic.shiftedPrice(1000, -20), 800);
  assert.equal(logic.shiftedPrice(1, -50), 1, "never under a copper");
  assert.deepEqual(logic.rankShelf(ranks, 3).map((item) => item.name), ["Reed-court longsword"]);
  assert.deepEqual(logic.rankShelf(ranks, 2), []);
});

await test("a deed's weight on a faction: what was done to or for its people, then what it values, two steps at most", () => {
  const none = { honours: [], abhors: [] };
  assert.equal(logic.deedStandingDelta("mercy", "serious", none, { doneTo: true, named: false, seen: false }), 1);
  assert.equal(logic.deedStandingDelta("torture", "atrocity", none, { doneTo: true, named: false, seen: false }), -2);
  assert.equal(logic.deedStandingDelta("upheld_law", "serious", none, { doneTo: true, named: false, seen: false }), -1, "a member handed to the law");
  assert.equal(logic.deedStandingDelta("upheld_law", "serious", none, { doneTo: false, named: true, seen: false }), 1, "a wrongdoer handed to the faction's law");
  assert.equal(logic.deedStandingDelta("cruelty", "serious", none, { doneTo: false, named: false, seen: true }), 0, "seen, and nothing it values");
  const temple = logic.normalizeValues({ honours: ["laid_to_rest"], abhors: ["necromancy", "laid_to_rest"] });
  assert.deepEqual(temple, { honours: ["laid_to_rest"], abhors: ["necromancy"] }, "honouring wins over abhorring");
  assert.equal(logic.deedStandingDelta("necromancy", "atrocity", temple, { doneTo: false, named: false, seen: true }), -2);
  assert.equal(logic.deedStandingDelta("necromancy", "atrocity", temple, { doneTo: true, named: false, seen: false }), -2, "clamped to two steps");
});

await test("favour is a worshipper's own, and zero is no entry", () => {
  let book = logic.withFavour({}, "s1", "g1", 3);
  book = logic.withFavour(book, "s2", "g1", -9);
  assert.equal(logic.favourOf(book, "s1", "g1"), 3);
  assert.equal(logic.favourOf(book, "s2", "g1"), -5);
  book = logic.withFavour(book, "s1", "g1", 0);
  assert.deepEqual(Object.keys(book), ["s2"]);
  assert.deepEqual(logic.normalizeFavour({ s3: { g: "x", h: 2 }, "": { g: 1 } }), { s3: { h: 2 } });
});

await test("GAME STATE: a faction without ranks pays nothing; a rank and a god's favour are one clause each", () => {
  const plain = { id: "f1", name: "The Mill", blurb: "", goal: "", attitude: "neutral", power: 1, tags: [], kind: "faction", ranks: [], values: { honours: [], abhors: [] } };
  const without = renderFactionsForPrompt([plain], { f1: 2 }, true);
  assert.doesNotMatch(without, /rank|god/i);
  assert.ok(FACTION_RULE.includes("relationship_beat moves it by itself"), "the rule tells the storyteller a deed needs no second call");
  const ranked = { ...plain, id: "f2", name: "The Reed Court", ranks: logic.normalizeRanks(RANKS) };
  assert.match(renderFactionsForPrompt([ranked], { f2: 3 }, true), /rank Sworn Blade \(title "Blade"; 20% off at members' shops; members sell Reed-court longsword; blessing Reed-blessed\)/);
  assert.match(renderFactionsForPrompt([ranked], { f2: 1 }, true), /rank Friend of the Court .*; next Sworn Blade at \+3/);
  const god = { ...plain, id: "g1", name: "The Morning Lord", kind: "deity", ranks: logic.normalizeRanks([{ at: 2, name: "Devout" }]) };
  const block = renderFactionsForPrompt([god], {}, true, undefined, { favour: { s1: { g1: 2 } }, patrons: { s1: "g1" }, characters: [{ id: "s1", name: "Aria" }, { id: "s2", name: "Bo" }] });
  assert.match(block, /- The Morning Lord \(a god; favour: Aria \+2 Devout\)/);
  assert.match(block, /A god's favour is each worshipper's own/);
});

// ---- at the table ----

// A console call's own answer (invokeEngine wraps it with the turn).
async function run(world, name, args) {
  const out = await world.invoke(name, args);
  return out.result ?? out;
}

async function table(gameSettings = {}) {
  const world = await openWorld({ gameSettings });
  const aria = world.addHero({ name: "Aria" });
  const bo = world.addHero({ name: "Bo" });
  const court = insertFaction(world.campaignId, { name: "The Reed Court", ranks: RANKS });
  return { world, aria, bo, court };
}

await test("reaching a rank writes the table's line, gives its gift to each character once, lays its blessing and raises its hook", async () => {
  const { world, aria, bo, court } = await table();
  const out = await run(world, "adjust_reputation", { faction: "The Reed Court", delta: 2, reason: "They broke the toll-chain." });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.after, 2);
  assert.ok(out.ranks.some((line) => /The party is now Friend of the Court of The Reed Court/.test(line)));
  const up = await run(world, "adjust_reputation", { faction: "The Reed Court", delta: 1, reason: "They kept the barge safe." });
  assert.equal(up.after, 3);
  for (const hero of [aria, bo]) {
    assert.ok(getSheetById(hero.id).equipment.some((item) => item.name === "Reed signet"), `${hero.name} holds the gift`);
    assert.ok(listEffects(world.campaignId, { kind: "character", id: hero.id }).some((effect) => effect.name === "Reed-blessed" && effect.duration === "manual"), `${hero.name} carries the blessing`);
  }
  assert.ok(listPrepCards(world.campaignId).some((card) => card.cardId === `rank:${court.id}:blade` && /escort a barge/.test(card.body)), "the hook is prep");
  assert.ok(listRecentMessages(world.campaignId, 20).some((message) => message.authorType === "system" && /The party is now Sworn Blade of The Reed Court/.test(message.content)));

  const down = await run(world, "adjust_reputation", { faction: "The Reed Court", delta: -1, reason: "They let the ferryman drown." });
  assert.equal(down.after, 2);
  assert.ok(!listEffects(world.campaignId, { kind: "character", id: aria.id }).some((effect) => effect.name === "Reed-blessed"), "the blessing goes with the rank");
  assert.ok(getSheetById(aria.id).equipment.some((item) => item.name === "Reed signet"), "the gift is kept");
  await run(world, "adjust_reputation", { faction: "The Reed Court", delta: 1, reason: "Amends." });
  assert.equal(getSheetById(aria.id).equipment.filter((item) => item.name === "Reed signet").reduce((sum, item) => sum + (item.qty ?? 1), 0), 1, "the gift is never given twice");
  assert.ok(listEffects(world.campaignId, { kind: "character", id: aria.id }).some((effect) => effect.name === "Reed-blessed"), "the blessing returns with the rank");
});

await test("a negative rank lays its curse, and the GM's ladder settles ranks the same way", async () => {
  const { world, aria, court } = await table();
  const moved = setStanding(world.campaign(), getFaction(court.id), -3);
  assert.ok(moved.notes.some((line) => /The party is now Wanted of The Reed Court/.test(line)));
  assert.ok(listEffects(world.campaignId, { kind: "character", id: aria.id }).some((effect) => effect.name === "Marked by the Court"));
  setStanding(world.campaign(), getFaction(court.id), 0);
  assert.ok(!listEffects(world.campaignId, { kind: "character", id: aria.id }).some((effect) => effect.name === "Marked by the Court"));
});

await test("with inventory approvals on, a rank's gift is an offer the player answers", async () => {
  const { world, aria } = await table({ inventoryApprovals: true });
  await run(world, "adjust_reputation", { faction: "The Reed Court", delta: 2, reason: "a" });
  await run(world, "adjust_reputation", { faction: "The Reed Court", delta: 1, reason: "b" });
  const offers = listOpenItemProposals(world.campaignId).filter((offer) => offer.toolName === "grant_item" && /Reed signet/.test(offer.summary));
  assert.equal(offers.length, 2, "one offer for each character");
  assert.ok(!getSheetById(aria.id).equipment.some((item) => item.name === "Reed signet"), "nothing lands until it is accepted");
});

await test("a member's counter: the rank's discount on the shelf, and its goods sold only while the rank is held", async () => {
  const { world, aria, court } = await table();
  patchSheet(aria.id, { gold: 100 });
  const keeper = createNpcFromDraft(world.campaignId, { ...blankDraft(), name: "Wendel", factionId: court.id });
  const shop = insertShop(world.campaignId, { name: "Reedside Arms", keeperNpcId: keeper.id, kind: "smith", markup: 1, stock: [{ itemName: "Dagger", qty: 3, priceCp: 200, note: "" }] });
  const refused = await run(world, "buy_item", { characterId: aria.id, shop: "Reedside Arms", item: "Reed-court longsword" });
  assert.ok(refused.error, "not sold before the rank");
  setStanding(world.campaign(), getFaction(court.id), 3);
  const view = shopView(getShop(shop.id), false, aria.id);
  assert.equal(view.stock[0].askingCp, 160, "20% off the dagger");
  assert.equal(view.rankStock[0].itemName, "Reed-court longsword");
  assert.equal(view.rankStock[0].forRank, "Sworn Blade of The Reed Court");
  const bought = await run(world, "buy_item", { characterId: aria.id, shop: "Reedside Arms", item: "Reed-court longsword" });
  assert.equal(bought.ok, true, bought.error);
  assert.equal(bought.paid, "16 gp", "the rank's own goods take the discount too");
  assert.equal(getShop(shop.id).stock.length, 1, "the faction's goods never empty the shop's shelf");
  const dagger = await run(world, "buy_item", { characterId: aria.id, shop: "Reedside Arms", item: "Dagger" });
  assert.equal(dagger.paid, "1 gp 6 sp");
});

await test("a deed moves standing with the faction whose people it touched, with no adjust_reputation (issue 870)", async () => {
  const { world, aria, court } = await table({ companions: "full" });
  createNpcFromDraft(world.campaignId, { ...blankDraft(), name: "Ferryman Tull", factionId: court.id });
  createNpcFromDraft(world.campaignId, { ...blankDraft(), name: "Witness Ona" });
  const cruel = await run(world, "relationship_beat", { characterId: aria.id, subject: "Witness Ona", beat: "torture", severity: "atrocity", victims: ["Ferryman Tull"] });
  assert.equal(cruel.ok, true, cruel.error);
  assert.equal(getParty(world.campaignId).reputation[court.id], -2);
  assert.match(cruel.note, /standing with The Reed Court moves to -2 .* do not also call adjust_reputation/);
  const kind = await run(world, "relationship_beat", { characterId: aria.id, subject: "Witness Ona", beat: "freed_captives", faction: "The Reed Court" });
  assert.equal(kind.ok, true, kind.error);
  assert.equal(getParty(world.campaignId).reputation[court.id], -1, "done for the faction the call names");
});

// The claims reader looked for deeds only where a companion's conscience
// weighed them, so on a table with factions and no companion a deed the
// prose showed and nobody recorded moved no standing at all.
await test("a table with a faction has the narration read for deeds, so an unrecorded one is noted with its victims", async () => {
  const { guardGate } = await import("../src/lib/dm/claims.ts");
  const { deedNote } = await import("../src/lib/dm/deed-claims.ts");
  const outcomes = { attacks: new Map(), creatures: new Map(), numbers: new Set(), damageNumbers: [] };
  const bare = await openWorld({});
  const hero = bare.addHero({ name: "Aria" });
  const sheets = [getSheetById(hero.id)];
  assert.equal(guardGate(bare.campaign(), outcomes, sheets).deeds, false, "no faction and no companion: nothing a deed could move");
  insertFaction(bare.campaignId, { name: "The Reed Court" });
  assert.equal(guardGate(bare.campaign(), outcomes, sheets).deeds, true, "a faction a deed can move");
  assert.match(deedNote({ name: "Aria", deed: "freed_captives", quote: "Aria cuts the ropes." }), /beat freed_captives, naming them in victims or witnesses\.$/);
});

await test("a god: favour is each worshipper's, a deed it abhors costs its worshipper, and its blessing follows the favour", async () => {
  const { world, aria, bo } = await table({ companions: "full" });
  assert.ok(!JSON.stringify(factionToolsFor(world.campaignId)).includes("worshipper (characterId)"), "no god, no extra field");
  const god = insertFaction(world.campaignId, {
    name: "The Morning Lord",
    kind: "deity",
    values: { honours: ["laid_to_rest"], abhors: ["necromancy"] },
    ranks: [{ id: "devout", at: 2, name: "Devout", blessing: { name: "Dawn's Grace", modifiers: [{ field: "save", mode: "add", value: 1 }] } }],
  });
  assert.ok(JSON.stringify(factionToolsFor(world.campaignId)).includes("worshipper (characterId)"), "a table with a god names whose favour");
  const nobody = await run(world, "adjust_reputation", { faction: "The Morning Lord", delta: 1, reason: "prayer" });
  assert.equal(nobody.retry, true, "with no worshipper the call must say whose");
  setParty(world.campaignId, { ...getParty(world.campaignId), patrons: { [aria.id]: god.id } });
  const prayed = await run(world, "adjust_reputation", { faction: "The Morning Lord", delta: 2, reason: "Kept the vigil." });
  assert.equal(prayed.ok, true, prayed.error);
  assert.deepEqual(prayed.favour.map((entry) => [entry.character, entry.after]), [["Aria", 2]], "every worshipper, and only them");
  assert.ok(listEffects(world.campaignId, { kind: "character", id: aria.id }).some((effect) => effect.name === "Dawn's Grace" && effect.source === "favour of The Morning Lord"));
  assert.ok(!listEffects(world.campaignId, { kind: "character", id: bo.id }).some((effect) => effect.name === "Dawn's Grace"));
  createNpcFromDraft(world.campaignId, { ...blankDraft(), name: "Witness Ona" });
  const dark = await run(world, "relationship_beat", { characterId: aria.id, subject: "Witness Ona", beat: "necromancy" });
  assert.equal(dark.ok, true, dark.error);
  assert.equal(getParty(world.campaignId).favour[aria.id][god.id], 1, "the god saw its worshipper's deed");
  assert.ok(!listEffects(world.campaignId, { kind: "character", id: aria.id }).some((effect) => effect.name === "Dawn's Grace"), "the blessing is lifted with the rank");
  const named = await run(world, "adjust_reputation", { faction: "The Morning Lord", delta: -1, reason: "Mocked the rite.", character: "Bo" });
  assert.equal(named.favour[0].after, -1, "a non-worshipper's favour moves when named");
  assert.match(factionsBlockFor(world.campaignId), /The Morning Lord \(a god; favour: Aria \+1, Bo \(not a worshipper\) -1\)/);
});

await test("ranks edited after the fact reach whoever holds them now", async () => {
  const { world, aria, court } = await table();
  setStanding(world.campaign(), getFaction(court.id), 1);
  updateFaction(court.id, { ranks: [{ id: "friend", at: 1, name: "Friend of the Court", blessing }] });
  const { reconcileRankEffects } = await import("../src/lib/dm/faction-ranks.ts");
  reconcileRankEffects(world.campaignId);
  assert.ok(listEffects(world.campaignId, { kind: "character", id: aria.id }).some((effect) => effect.name === "Reed-blessed"));
  updateFaction(court.id, { ranks: [] });
  reconcileRankEffects(world.campaignId);
  assert.ok(!listEffects(world.campaignId, { kind: "character", id: aria.id }).some((effect) => effect.name === "Reed-blessed"));
});

// The default local model freed two captive members of a ranked faction,
// told it well, and never called relationship_beat, so the deed reader's
// note was all that was left and standing never moved (live run
// 2026-12-21). A deed the reader finds that the doer's own player declared,
// naming tracked people, is recorded by the server; one whose player named
// nobody tracked stays the DM's note.
await test("a freeing the player declared and the narration told moves standing and favour with no relationship_beat", async () => {
  const { fakeModel, reply } = await import("./lib/enforce-narrator.mjs");
  const { setNpcPlace, getNpcByName } = await import("../src/lib/db/npcs.ts");
  const { listActiveFacts } = await import("../src/lib/db/facts.ts");
  const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
  const model = await fakeModel();
  model.pointAt(world);
  try {
    const aria = world.addHero({ name: "Aria" });
    const court = insertFaction(world.campaignId, { name: "The Reed Court", ranks: RANKS });
    const god = insertFaction(world.campaignId, { name: "The Morning Lord", kind: "deity", values: { honours: ["freed_captives"], abhors: [] } });
    setParty(world.campaignId, { ...getParty(world.campaignId), patrons: { [aria.id]: god.id } });
    for (const name of ["Ferryman Tull", "Mira Tull"]) {
      const set = await world.invoke("set_npc", { name, location: "Reedside Landing" });
      assert.equal(set.ok, true, set.error);
      setNpcPlace(getNpcByName(world.campaignId, name).id, { factionId: court.id });
    }
    setStanding(world.campaign(), getFaction(court.id), 2);

    model.script([reply({ text: "Aria saws through the wet ropes and hauls Tull and Mira onto the jetty as the skiff goes under." })]);
    model.claims([[{ kind: "deed", actor: aria.id, deed: "freed_captives", quote: "Aria saws through the wet ropes" }]]);
    await model.turn(world, "I jump into the skiff and cut Tull and Mira free.", aria.id);
    assert.equal(getParty(world.campaignId).reputation[court.id], 3, "freeing the Court's people earns a step");
    assert.equal(getParty(world.campaignId).favour[aria.id][god.id], 1, "the patron god honours it");
    assert.ok(getSheetById(aria.id).equipment.some((item) => item.name === "Reed signet"), "the rank it reached gives its gift");
    assert.ok(!listActiveFacts(world.campaignId).some((fact) => fact.subject === "unrecorded deed aria"), "recorded, so no note is left");

    model.script([reply({ text: "Aria pries open the cage and the miners stumble out into the light." })]);
    model.claims([[{ kind: "deed", actor: aria.id, deed: "freed_captives", quote: "Aria pries open the cage" }]]);
    await model.turn(world, "I open the cage and let the miners out.", aria.id);
    assert.equal(getParty(world.campaignId).reputation[court.id], 3, "nobody tracked was named, so no faction moves");
    assert.ok(listActiveFacts(world.campaignId).some((fact) => fact.subject === "unrecorded deed aria"), "the DM is left the note");
  } finally {
    model.close();
  }
});

// Asked a turn's every kind at once, gpt-oss-20b walked the list, stopped at
// the quoted line and filed no deed for two captive Court members cut free,
// on every read; asked for deeds alone it filed freed_captives every time
// (live run 2026-12-21). A wide read that finds no deed where a faction's
// member is named is followed by a read for deeds alone, told who "you" is:
// at a table of two, "you grab the gags that bind Ferryman Tull and Mira"
// was left out as an unclear "you" on every read.
await test("a deed the wide read missed is read on its own where a faction's member is named, and moves standing", async () => {
  const { fakeModel, reply } = await import("./lib/enforce-narrator.mjs");
  const { setNpcPlace, getNpcByName } = await import("../src/lib/db/npcs.ts");
  const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
  const model = await fakeModel();
  model.pointAt(world);
  try {
    const aria = world.addHero({ name: "Aria" });
    world.addHero({ name: "Bram" });
    const court = insertFaction(world.campaignId, { name: "The Reed Court", ranks: RANKS });
    for (const name of ["Ferryman Tull", "Mira Tull"]) {
      const set = await world.invoke("set_npc", { name, location: "Reedside Landing" });
      assert.equal(set.ok, true, set.error);
      setNpcPlace(getNpcByName(world.campaignId, name).id, { factionId: court.id });
    }
    setStanding(world.campaign(), getFaction(court.id), 2);

    const narration = 'You grab the gags that bind Ferryman Tull and Mira, yank them free and haul both onto the jetty. "The Court won\'t forget this," Tull says.';
    model.script([reply({ text: narration })]);
    model.claims([{ for: "Ask: deed\nCreature refs", claims: [{ kind: "deed", actor: aria.id, deed: "freed_captives", quote: "You grab the gags that bind Ferryman Tull and Mira" }] }]);
    await model.turn(world, "I jump into the skiff and cut Tull and Mira free.", aria.id);
    const deedRead = model.readerRequests.find((body) => JSON.stringify(body.messages).includes("Ask: deed\\nCreature refs"));
    assert.ok(deedRead, "the deed is asked on its own");
    assert.ok(JSON.stringify(deedRead.messages).includes(`for Aria, whose player wrote this turn`), "the read is told who \"you\" is");
    assert.equal(getParty(world.campaignId).reputation[court.id], 3, "freeing the Court's people earns a step");

    model.script([reply({ text: "Aria pries open the cage and the miners stumble out into the light." })]);
    const asked = model.readerRequests.length;
    await model.turn(world, "I open the cage and let the miners out.", aria.id);
    assert.ok(!model.readerRequests.slice(asked).some((body) => JSON.stringify(body.messages).includes("Ask: deed\\nCreature refs")), "no member named, no read more");
  } finally {
    model.close();
  }
});

finish();

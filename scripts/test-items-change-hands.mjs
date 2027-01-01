// A thing or money the story moves with no tool behind it (issue 1097). A
// player handed an NPC one of their ten rations, the narrator wrote her taking
// it and called no tool, and the sheet still showed ten. Nothing read the
// prose for it: a spell, a blow and a fight told in prose alone were each
// caught, a hand-off was not.
//
// One read of the exchange now finds it (src/lib/dm/item-claims.ts
// readItemMoves, its words in item-read-logic.ts), and the rulings on what it
// read are src/lib/dm/item-claims-logic.ts: what a player's own words declared and the
// narration showed is carried out by the server; anything else sends the
// narrator back to its tools once, and what is still open when the turn ends
// is a note it reads next turn.
//
// Pure checks of the read and the rulings, then whole DM turns against the
// scripted fake model (scripts/lib/enforce-narrator.mjs), the read answering
// what a reader would read in the prose (model.items).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED, combatKit } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-items-change-hands");
const logic = { ...(await import("../src/lib/dm/item-read-logic.ts")), ...(await import("../src/lib/dm/item-claims-logic.ts")) };
const { readerSystem } = await import("../src/lib/dm/claims-logic.ts");

// ---- the read ----

const CONTEXT = {
  party: new Map([
    ["j", "Jason"],
    ["b", "Bram"],
  ]),
  carried: new Map([
    ["i1", { characterId: "j", name: "Rations (1 day)" }],
    ["i2", { characterId: "j", name: "Longsword" }],
    ["i3", { characterId: "b", name: "Rope, hempen (50 feet)" }],
    ["i4", { characterId: "j", name: "Potion of Healing" }],
    ["i5", { characterId: "j", name: "Potion of Climbing" }],
  ]),
  language: "english",
};
const read = (text, claims) => logic.checkItemMoves(JSON.stringify({ claims }), { ...CONTEXT, text });

await test("The read's message names its one kind, the packs by ref, the players' words and the narration, after the claims reader's own system prompt.", () => {
  const refs = { party: [{ ref: "j", name: "Jason" }], carried: [{ ref: "i1", name: "Rations (1 day)", qty: 10, by: "Jason" }] };
  const asked = logic.itemRequest(refs, "Jason: I hand her one of my rations.", "Mira takes the ration.");
  assert.ok(asked.startsWith(logic.ITEM_ASK_START), "the harness and the reader both know it by its first line");
  assert.match(asked, /Item refs: "i1" for Rations \(1 day\) x10 \(Jason\)/);
  assert.match(asked, /Player's words:\n<<<\nJason: I hand her one of my rations\.\n>>>\n\nNarration:\n<<<\nMira takes the ration\.\n>>>$/);
  assert.match(logic.itemRequest(refs, "", "The wind howls."), /Player's words:\n<<<\n\(none\)\n>>>/);
  // What changes least comes first, so a server that keeps what it read keeps the ask and the packs.
  assert.ok(asked.indexOf("One item claim:") < asked.indexOf("Item refs:") && asked.indexOf("Item refs:") < asked.indexOf("Player's words:"));
  // The claims reader's prompt is untouched: the kind lives in the message alone.
  assert.ok(!readerSystem(["stealth"], false).includes('"kind":"item"'));
});

// The live table of 2026-12-12: a relic only promised, a key set on a counter
// and a lantern held out at a price were each read as the hero's gain, and
// each sent the narrator back to grant what nobody had taken.
await test("A gain and an amount of money are asked about once more, each on its own: has the character got it, have they parted with it.", () => {
  const gain = { kind: "item", character: "j", name: "Jason", change: "gains", item: "lantern", quote: "holds the lantern out" };
  const coin = { kind: "item", character: "j", name: "Jason", change: "loses", item: "2 sp", copper: 20, quote: "Two silver" };
  assert.equal(logic.needsSecondLook(gain), true);
  assert.equal(logic.needsSecondLook(coin), true);
  assert.equal(logic.needsSecondLook({ ...coin, change: "gains" }), true);
  assert.equal(logic.needsSecondLook({ ...gain, change: "gives", item: "Rations (1 day)", carried: true }), true, "a carried thing handed on is asked about too");
  assert.equal(logic.needsSecondLook({ ...gain, change: "loses", item: "Rope, hempen (50 feet)", carried: true }), true);
  assert.equal(logic.needsSecondLook({ ...gain, change: "uses", item: "Potion of Healing", carried: true }), false, "a thing used up is held to the pack that holds it");
  // The third question, for a carried thing: has the hero parted with it.
  const parted = logic.secondLookRequest({ ...gain, change: "gives", item: "Waterskin", carried: true }, "Pip: I offer her a bit of dried fish and my waterskin.", "She takes the fish, does not drink, and sets both down.");
  assert.ok(parted.startsWith(logic.ITEM_LOOK_STARTS[2]));
  assert.match(parted, /Say whether Jason has parted with that thing when the narration ends\./);
  assert.match(parted, /\{"parted":"yes"\|"no"\}/);
  assert.match(parted, /set it down or left it lying where they can take it up again/);
  assert.match(parted, /Thing: Waterskin\nCharacter: Jason/);
  assert.equal(logic.secondLookAnswer('{"parted":"no"}'), false);
  assert.equal(logic.secondLookAnswer('{"parted":"yes"}'), true);
  const taken = logic.secondLookRequest({ ...gain, qty: 2 }, "Jason: What does he want for it?", "The pedlar holds the lantern out.");
  assert.ok(taken.startsWith(logic.ITEM_LOOK_STARTS[0]), "the harness and the reader both know it by its first line");
  assert.match(taken, /Say whether Jason has that thing in their keeping when the narration ends\./);
  assert.match(taken, /\{"has":"yes"\|"no"\}/);
  assert.match(taken, /Thing: 2 lantern\nCharacter: Jason\n\nPlayer's words:\n<<<\nJason: What does he want for it\?\n>>>\n\nNarration:\n<<<\nThe pedlar holds the lantern out\.\n>>>$/);
  const paid = logic.secondLookRequest(coin, "", "\"Two silver, and it is yours.\"");
  assert.ok(paid.startsWith(logic.ITEM_LOOK_STARTS[1]));
  assert.match(paid, /Say whether Jason has parted with that money when the narration ends\./);
  assert.match(paid, /\{"paid":"yes"\|"no"\}/);
  assert.match(paid, /Money: 2 sp\nCharacter: Jason\n\nPlayer's words:\n<<<\n\(none\)\n>>>/);
  // It rides the claims reader's prompt as the read does, so neither is a prompt of its own.
  assert.ok(!readerSystem(["stealth"], false).includes("Ask: taken"));
  assert.equal(logic.secondLookAnswer('{"has":"no"}'), false);
  assert.equal(logic.secondLookAnswer('Here: {"has":"Yes"}'), true);
  assert.equal(logic.secondLookAnswer('{"paid":"no"}'), false);
  assert.equal(logic.secondLookAnswer('{"paid":true}'), true);
  assert.equal(logic.secondLookAnswer('{"has":"maybe"}'), null, "an answer that is neither leaves the claim as it was read");
  assert.equal(logic.secondLookAnswer('{"claims":[]}'), null);
  assert.equal(logic.secondLookAnswer("not json"), null);
});

await test("A thing leaves only the pack that holds it, by its ref or its own name; a thing nobody carries is no claim, and money is read by its codes.", () => {
  const text = "Mira takes the ration and the three silver, and presses a soot-stained ledger into your hands.";
  const gives = read(text, [{ kind: "item", who: "j", change: "gives", item: "i1", said: true, quote: "Mira takes the ration" }]);
  assert.deepEqual(gives, [{ kind: "item", character: "j", name: "Jason", quote: "Mira takes the ration", said: true, change: "gives", item: "Rations (1 day)", carried: true }]);
  // The line's own name, its name without the note, or one of it, where the reader wrote it out.
  for (const written of ["Rations (1 day)", "Rations", "ration", "Ration"]) {
    assert.equal(read(text, [{ kind: "item", who: "j", change: "gives", item: written, qty: 2, quote: "Mira takes the ration" }])?.[0]?.item, "Rations (1 day)", written);
  }
  assert.equal(read(text, [{ kind: "item", who: "j", change: "gives", item: "Rations", qty: 2, quote: "Mira takes the ration" }])[0].qty, 2);
  // A word of a name picks out nothing: "potion" is two lines, and neither.
  assert.deepEqual(read(text, [{ kind: "item", who: "j", change: "gives", item: "potion", quote: "Mira takes the ration" }]), []);
  // Dried meat is on no sheet: flavour, never a claim. Nor is another's line theirs to give.
  assert.deepEqual(read(text, [{ kind: "item", who: "j", change: "uses", item: "dried meat", quote: "Mira takes the ration" }]), []);
  assert.deepEqual(read(text, [{ kind: "item", who: "j", change: "gives", item: "i3", quote: "Mira takes the ration" }]), []);
  // A gain is named in the narration's words.
  assert.deepEqual(read(text, [{ kind: "item", who: "j", change: "gains", item: "soot-stained ledger", quote: "presses a soot-stained ledger into your hands" }]).map((claim) => claim.item), ["soot-stained ledger"]);
  // One like a thing they already carry is marked so (issue 1690): the second look decides whether it is another.
  for (const written of ["i2", "longsword"]) {
    assert.deepEqual(read(text, [{ kind: "item", who: "j", change: "gains", item: written, quote: "presses a soot-stained ledger into your hands" }]).map((claim) => [claim.item, claim.again]), [["Longsword", true]], written);
  }
  // Another's line gained is named by its name.
  assert.equal(read(text, [{ kind: "item", who: "j", change: "gains", item: "i3", quote: "presses a soot-stained ledger into your hands" }])[0]?.item, "Rope, hempen (50 feet)");
  assert.equal(read(text, [{ kind: "item", who: "j", change: "gives", item: "3 sp", quote: "the three silver" }])[0]?.copper, 30);
  // The quote must be the narration's, the character one of the party, and a null count is one.
  assert.deepEqual(read(text, [{ kind: "item", who: "j", change: "gives", item: "i1", quote: "I hand her one of my rations" }]), []);
  assert.deepEqual(read(text, [{ kind: "item", who: "mira", change: "gains", item: "ration", quote: "Mira takes the ration" }]), []);
  assert.equal(read(text, [{ kind: "item", who: "j", change: "gives", item: "i1", qty: null, to: null, said: null, quote: "Mira takes the ration" }]).length, 1);
  // Only another of the party is a receiver, and only a thing given has one.
  assert.equal(read(text, [{ kind: "item", who: "j", change: "gives", item: "i1", to: "b", quote: "Mira takes the ration" }])[0].to, "b");
  assert.equal(read(text, [{ kind: "item", who: "j", change: "gives", item: "i1", to: "mira", quote: "Mira takes the ration" }])[0].to, undefined);
  // A thing the world takes was never the player's word, whatever the reader ticked.
  assert.equal(read(text, [{ kind: "item", who: "j", change: "loses", item: "i1", said: true, quote: "Mira takes the ration" }])[0].said, undefined);
  // A quote copied with a word changed still stands when most of it is the
  // narration's, in a row: the claim keeps the narration's own sentence. A
  // quote of a few stray words, or of words the narration never wrote, does not.
  const relic = "\"The relic I mentioned is that little iron disk you just pulled out of that hidden panel. It is an old family heirloom.\"";
  const disk = read(relic, [{ kind: "item", who: "j", change: "gains", item: "little iron disk", quote: "the little iron disk you just pulled out of that hidden panel" }]);
  assert.deepEqual(disk.map((claim) => [claim.item, claim.quote]), [["little iron disk", "\"The relic I mentioned is that little iron disk you just pulled out of that hidden panel."]]);
  assert.deepEqual(read(relic, [{ kind: "item", who: "j", change: "gains", item: "disk", quote: "you take the iron disk and pocket it" }]), []);
  assert.deepEqual(read(relic, [{ kind: "item", who: "j", change: "gains", item: "disk", quote: "the iron disk" }]), []);
  assert.equal(logic.standingQuote(relic, "that little iron disk"), "that little iron disk", "a quote that is there whole is kept as written");
  // A reply that is no reading at all is told apart from one that found nothing.
  assert.equal(logic.checkItemMoves("I could not say.", { ...CONTEXT, text }), null);
  assert.deepEqual(logic.checkItemMoves('{"claims":[]}', { ...CONTEXT, text }), []);
  assert.equal(logic.copperOf("5 gp"), 500);
  assert.equal(logic.copperOf("2 rations"), null);
  assert.equal(logic.copperOf("5"), null, "a bare number is five of anything");
});

// ---- the rulings ----

const claim = (fields) => ({ kind: "item", character: "j", name: "Jason", change: "gives", item: "Rations (1 day)", carried: true, quote: "Mira takes the ration", ...fields });
const ok = (name, args) => ({ name, args, result: { ok: true } });

await test("A claim is recorded by a call of the turn that moved that thing that way for that character, and by no other.", () => {
  const given = claim({});
  assert.deepEqual(logic.unrecordedItems([given], []), [given]);
  assert.deepEqual(logic.unrecordedItems([given], [ok("remove_item", { characterId: "j", item: "Rations" })]), []);
  assert.deepEqual(logic.unrecordedItems([given], [ok("handle_item", { characterId: "j", action: "hand", item: "Rations (1 day)", toCharacterId: "b" })]), []);
  assert.deepEqual(logic.unrecordedItems([claim({ change: "uses" })], [ok("use_item", { characterId: "j", item: "Rations (1 day)" })]), []);
  // A night's rest eats what it eats.
  assert.deepEqual(logic.unrecordedItems([claim({ change: "uses" })], [ok("take_rest", { type: "long" })]), []);
  // Another character's call, another line, a call the rules refused, a line only put on: none of them recorded it.
  assert.equal(logic.unrecordedItems([given], [ok("remove_item", { characterId: "b", item: "Rations" })]).length, 1);
  assert.equal(logic.unrecordedItems([given], [ok("remove_item", { characterId: "j", item: "Waterskin" })]).length, 1);
  assert.equal(logic.unrecordedItems([given], [{ name: "remove_item", args: { characterId: "j", item: "Rations" }, result: { error: "no", refused: "rules" } }]).length, 1);
  assert.equal(logic.unrecordedItems([given], [ok("handle_item", { characterId: "j", action: "equip", item: "Rations (1 day)" })]).length, 1);
  // The same hand-off read in two parts of the narration is one.
  assert.equal(logic.unrecordedItems([given, claim({ quote: "the ration is hers" })], []).length, 1);
});

// The arc run of 2026-12-26 (F113): the narration counted out thirty-eight
// gold where modify_gold had paid 28, and the read's "38 gp" was called
// recorded because coin had moved the same way.
await test("Coin told as gained above what the turn's calls moved is open, with what did move; an amount the narration also tells, a sale, a hoard and coin told in full are not.", () => {
  const PURSE = "Inside it: a purse of coins, thirty-eight gold pieces, still dry. He does not count it aloud. He just pockets it.";
  const told = (text) => ({ text, language: "english" });
  const gain = (item, copper) => ({ kind: "item", character: "j", name: "Jason", change: "gains", item, copper, quote: "He just pockets it" });
  const paid = (delta) => ok("modify_gold", { characterId: "j", delta });
  const [open] = logic.unrecordedItems([gain("38 gp", 3800)], [paid(28)], undefined, told(PURSE));
  assert.equal(open?.moved, 2800, "the run's own slip");
  assert.match(logic.unrecordedItemsPrompt([open]), /Jason gains 38 gp, and the calls of this turn moved 28 gp/);
  assert.match(logic.unrecordedItemsPrompt([open]), /the purse holds what the calls moved: tell that amount, or, if the amount told is the right one, move the rest with modify_gold/);
  assert.match(logic.itemNote([open]), /Jason gains 38 gp, and the calls of this turn moved 28 gp/);
  // The engine never credits such a claim by itself: the purse would hold both.
  assert.equal(logic.foundCoin({ ...open, confirmed: true }, { told: PURSE, language: "english", purse: 0 }), null);
  // Must not trip.
  assert.deepEqual(logic.unrecordedItems([gain("38 gp", 3800)], [paid(38)], undefined, told(PURSE)), [], "told as moved");
  assert.deepEqual(logic.unrecordedItems([gain("38 gp", 3800)], [paid(28)], undefined, told(PURSE.replace("thirty-eight gold pieces", "twenty-eight gold of the thirty-eight owed"))), [], "the amount moved is told too");
  const HALF = "Fifty gold a head for the job, half now. Four purses grow heavier on the table: twenty-five gold each, counted out.";
  assert.deepEqual(logic.unrecordedItems([gain("50 gp", 5000)], [paid(25)], undefined, told(HALF)), [], "a price named beside the half that was paid");
  assert.deepEqual(logic.unrecordedItems([gain("6 pp", 6000)], [ok("modify_gold", { characterId: "j", coins: "+60 gp" })], undefined, told("Six platinum, by weight.")), [], "the same worth in another coin");
  assert.deepEqual(logic.unrecordedItems([gain("38 gp", 3800)], [ok("roll_treasure", { cr: 2 })], undefined, told(PURSE)), [], "a hoard rolled names no amount to hold it to");
  assert.deepEqual(logic.unrecordedItems([gain("38 gp", 3800)], [ok("purchase", { characterId: "j", action: "sell", item: "Longsword" })], undefined, told(PURSE)), [], "nor a sale");
  assert.deepEqual(logic.unrecordedItems([gain("38 gp", 3800)], [paid(28)]), [], "and with no narration to hold it to, as before");
  // Written in digits or in words, in the table's language or English.
  for (const [text, value] of [["thirty-eight gold", 38], ["thirty eight gold", 38], ["38 gold", 38], ["a hundred and five", 105], ["six platinum", 6], ["twenty gold", 20]]) {
    assert.equal(logic.writesNumber(text, value, "english"), true, text);
  }
  assert.equal(logic.writesNumber("fünfzig Gold", 50, "german"), true);
  assert.equal(logic.writesNumber("thirty-eight gold", 28, "english"), false);
  assert.equal(logic.writesNumber("eight gold", 38, "english"), false);
});

// Audit of 2026-12-06, A8: a turn that called take_rest, travel, pass_time or
// downtime counted every hand-off as recorded, so a letter given, a ring
// gained and a potion drunk in the same telling were never asked about.
await test("A rest, the road, hours passing and downtime answer only food or drink used; downtime also answers what it finished.", () => {
  const letter = claim({ item: "Sealed letter", said: true, quote: "The captain takes the sealed letter" });
  const ring = claim({ change: "gains", item: "silver signet ring", carried: undefined, quote: "presses a silver signet ring into your palm" });
  const potion = claim({ change: "uses", item: "Potion of Healing", said: true, quote: "Jason drains the potion" });
  const coin = claim({ item: "5 gp", copper: 500, carried: undefined, said: true, quote: "counts five gold into her hand" });
  const ration = claim({ change: "uses", quote: "Jason eats by the fire" });
  const water = claim({ change: "uses", item: "Waterskin", quote: "Jason drinks deep" });
  const told = [letter, ring, potion, coin, ration, water];
  for (const name of ["take_rest", "travel", "pass_time"]) {
    assert.deepEqual(logic.unrecordedItems(told, [ok(name, {})]), [letter, ring, potion, coin], name);
  }
  assert.deepEqual(logic.unrecordedItems(told, [ok("downtime", {})]), [letter, potion, coin], "downtime hands over what it finished");
  // A ration given away at a rest is a hand-off, not the night's meal.
  assert.deepEqual(logic.unrecordedItems([claim({})], [ok("take_rest", {})]), [claim({})]);
  // The sheet's own line says what is food, where its name does not: a caller with the sheets says so.
  const stew = claim({ change: "uses", item: "Ragoût de voyage" });
  assert.deepEqual(logic.unrecordedItems([stew], [ok("take_rest", {})]), [stew]);
  assert.deepEqual(logic.unrecordedItems([stew], [ok("take_rest", {})], () => true), []);
  assert.deepEqual(logic.unrecordedItems(told, [{ name: "travel", args: {}, result: { error: "x", retry: true } }]), told, "a refused call eats nothing");
});

// Left out of the moves, coin drawn from the party's purse and told was a
// gain no call had recorded: on a turn's last call the server would credit
// it a second time (settleItemClaims foundCoin).
await test("The party's shared pack and purse record what a character takes from them and puts in them.", () => {
  const coin = claim({ change: "gains", item: "20 gp", copper: 2000, carried: undefined });
  assert.deepEqual(logic.unrecordedItems([coin], [ok("party_stash", { do: "withdraw", characterId: "j", coins: "20 gp" })]), []);
  assert.deepEqual(logic.unrecordedItems([coin], [ok("party_stash", { do: "deposit", characterId: "j", coins: "20 gp" })]), [coin], "coin put in is no coin gained");
  assert.deepEqual(logic.unrecordedItems([claim({ item: "5 gp", copper: 500, carried: undefined })], [ok("party_stash", { do: "deposit", characterId: "j", gold: 5 })]), []);
  const rope = claim({ change: "gains", item: "Rope, hempen (50 feet)", carried: undefined });
  assert.deepEqual(logic.unrecordedItems([rope], [ok("party_stash", { do: "take", characterId: "j", item: "Rope, hempen (50 feet)" })]), []);
  assert.deepEqual(logic.unrecordedItems([claim({})], [ok("party_stash", { do: "stow", characterId: "j", item: "Rations" })]), []);
  assert.deepEqual(logic.unrecordedItems([rope], [ok("party_stash", { do: "take", characterId: "b", item: "Rope, hempen (50 feet)" })]), [rope], "another's take is not this one's");
});

await test("A gain is recorded by a grant under any name, one grant a gain, and money by coin moved the same way.", () => {
  const ledger = claim({ change: "gains", item: "soot-stained ledger", carried: undefined, quote: "presses a ledger into your hands" });
  const key = claim({ change: "gains", item: "iron key", carried: undefined, quote: "and an iron key" });
  assert.deepEqual(logic.unrecordedItems([ledger], [ok("grant_item", { characterId: "j", items: [{ item: "Charred Ledger" }] })]), []);
  // Two things gained and one granted: the one of the same name is recorded, the other is not.
  assert.deepEqual(logic.unrecordedItems([ledger, key], [ok("grant_item", { characterId: "j", items: [{ item: "Iron Key" }] })]), [ledger]);
  assert.deepEqual(logic.unrecordedItems([ledger], [ok("handle_item", { characterId: "j", action: "pick_up", item: "Ledger" })]), []);
  assert.deepEqual(logic.unrecordedItems([ledger], [ok("party_award", { characterIds: ["j"], xp: 50, item: "Ledger" })]), []);
  const paid = claim({ item: "5 gp", copper: 500, carried: undefined, quote: "you count out five gold" });
  assert.equal(logic.unrecordedItems([paid], []).length, 1);
  assert.deepEqual(logic.unrecordedItems([paid], [ok("modify_gold", { characterId: "j", coins: "-5 gp" })]), []);
  assert.deepEqual(logic.unrecordedItems([paid], [ok("purchase", { characterId: "j", action: "buy", items: [{ item: "Rope" }] })]), []);
  assert.equal(logic.unrecordedItems([paid], [ok("modify_gold", { characterId: "j", coins: "+5 gp" })]).length, 1, "coin gained is not coin paid");
  assert.deepEqual(logic.unrecordedItems([claim({ change: "gains", item: "40 gp", copper: 4000, carried: undefined })], [ok("roll_treasure", { cr: 2 })]), []);
});

await test("The engine carries out only what the player's own words declared: a thing handed over or used from their pack, or coin they counted out.", () => {
  const input = { said: "I reach in my pack and hand her one of my rations.", language: "english", others: [{ id: "b", name: "Bram" }], receiverId: null, purse: 1200 };
  assert.deepEqual(logic.engineItemCall(claim({}), input), { name: "remove_item", args: { characterId: "j", item: "Rations (1 day)", reason: "Given away in the story" } });
  assert.equal(logic.engineItemCall(claim({ qty: 3 }), input).args.qty, 3);
  assert.deepEqual(logic.engineItemCall(claim({ change: "uses", item: "Potion of Healing" }), { ...input, said: "I drink my healing potion." }), { name: "use_item", args: { characterId: "j", item: "Potion of Healing" } });
  assert.equal(logic.engineItemCall(claim({ change: "gives", item: "Potion of Healing" }), { ...input, said: "I give the guard my healing potion." }).name, "remove_item");
  // Their player said nothing of it, or nothing at all: the narrator's to settle, never the engine's to invent.
  assert.equal(logic.engineItemCall(claim({}), { ...input, said: "I thank her and ask about Kethan." }), null);
  assert.equal(logic.engineItemCall(claim({}), { ...input, said: "" }), null);
  // Words in another language name no English line; the reader's reading of them does.
  const italian = { ...input, language: "italian", said: "Prendo una delle mie razioni e la do alla donna." };
  assert.equal(logic.engineItemCall(claim({}), italian), null);
  assert.equal(logic.engineItemCall(claim({ said: true }), italian).name, "remove_item");
  // A thing the world takes or gives is the narrator's.
  assert.equal(logic.engineItemCall(claim({ change: "loses" }), input), null);
  assert.equal(logic.engineItemCall(claim({ change: "gains", carried: undefined }), input), null);
  // Passed to a party member it is handed, never destroyed, and only when the reader read them receiving it.
  const toBram = { ...input, said: "I hand Bram one of my rations." };
  assert.equal(logic.engineItemCall(claim({}), toBram), null);
  const handed = { characterId: "j", action: "hand", item: "Rations (1 day)", toCharacterId: "b", reason: "Handed over in the story" };
  assert.deepEqual(logic.engineItemCall(claim({}), { ...toBram, receiverId: "b" }).args, handed);
  assert.deepEqual(logic.engineItemCall(claim({ to: "b" }), toBram).args, handed);
  assert.deepEqual(logic.engineItemCall(claim({ to: "b" }), { ...input, said: "I hand him one of my rations." }).args, handed, "named by the reader alone");
  assert.equal(logic.engineItemCall(claim({ to: "b" }), { ...input, others: [...input.others, { id: "k", name: "Kara" }], said: "I hand Kara one of my rations." }), null, "their words name someone else");
  // Coin: the amount their words wrote, from a purse that holds it, however the reader filed it leaving.
  const paid = claim({ item: "5 gp", copper: 500, carried: undefined });
  const fare = { name: "modify_gold", args: { characterId: "j", coins: "-5 gp", reason: "Paid in the story" } };
  assert.deepEqual(logic.engineItemCall(paid, { ...input, said: "I pay the ferryman 5 gold." }), fare);
  assert.deepEqual(logic.engineItemCall({ ...paid, change: "loses" }, { ...input, said: "I pay the ferryman 5 gold." }), fare);
  assert.deepEqual(logic.engineItemCall({ ...paid, said: true }, { ...input, said: "I pay the ferryman five gold." }), fare, "an amount in words, as the reader read it");
  assert.equal(logic.engineItemCall(paid, { ...input, said: "I pay the ferryman." }), null, "no amount of theirs");
  assert.equal(logic.engineItemCall({ ...paid, change: "loses" }, { ...input, said: "I walk on." }), null, "coin the world takes is the narrator's");
  assert.equal(logic.engineItemCall(paid, { ...input, said: "I pay the ferryman 5 gold.", purse: 300 }), null, "more than the purse holds");
  // Play-test 2026-12-18 (Qwen3.6-35B, German table): "Sera hält Grom eine
  // Goldmünze hin" was read as "5 gp", the ask's own example, and five gold
  // left the purse. Digits the player wrote are the amount: a reading that
  // names others is not carried out, however the reader filed it.
  assert.equal(logic.engineItemCall({ ...paid, said: true }, { ...input, said: "I give the beggar 1 gold." }), null, "the player wrote 1, the reader 5");
  assert.equal(logic.engineItemCall({ ...paid, said: true }, { ...input, said: "Sera gibt Grom 2 Goldmünzen." }), null);
  const one = claim({ item: "1 gp", copper: 100, carried: undefined, said: true });
  assert.deepEqual(logic.engineItemCall(one, { ...input, said: "I give the beggar 1 gold." })?.args.coins, "-1 gp");
  // The reported reading itself: no digits in the player's words, and the
  // reader's 5 gp named by nothing the player or the narration wrote.
  const german = { ...input, language: "german", said: "Sera hält Grom eine Goldmünze hin." };
  assert.equal(logic.engineItemCall({ ...paid, said: true, quote: "Grom nimmt die Münze." }, german), null, "eine Goldmünze is not 5 gp");
  assert.deepEqual(logic.engineItemCall({ ...one, quote: "Grom nimmt die Münze." }, german)?.args.coins, "-1 gp", "one coin named alone is one coin");
  // An amount written in words, in the table's language or English, or in
  // the narration's quote as digits, is the amount.
  assert.deepEqual(logic.engineItemCall({ ...paid, said: true, quote: "Grom nimmt das Gold." }, { ...german, said: "Sera gibt Grom fünf Goldmünzen." })?.args.coins, "-5 gp");
  assert.deepEqual(logic.engineItemCall({ ...paid, said: true }, { ...input, said: "I pay the ferryman five gold." })?.args.coins, "-5 gp");
  assert.deepEqual(logic.engineItemCall({ ...paid, said: true, quote: "He pockets the 5 gold." }, { ...input, said: "I pay the ferryman." })?.args.coins, "-5 gp");
});

test("the read asks for a coin counted from the words, never the example's amount", () => {
  const asked = logic.itemRequest({ party: [{ ref: "j", name: "Jason" }], carried: [] }, "Sera hält Grom eine Goldmünze hin.", "Grom nimmt sie.");
  assert.match(asked, /"a gold coin" is "1 gp"/, "a single coin has an amount of its own");
  assert.match(asked, /do not say how much[^.]*leave the money out/i, "an amount the words never give is not guessed");
});

await test("Words that name a carried thing only to ask about it, or to keep it, declare nothing (audit 2026-12-06, B2).", () => {
  const input = { said: "", language: "english", others: [{ id: "b", name: "Bram" }], receiverId: null, purse: 1200 };
  const potion = claim({ change: "uses", item: "Potion of Healing" });
  const dagger = claim({ item: "Dagger" });
  // A question, as typed and as the Say box sends it, at any table.
  assert.equal(logic.engineItemCall(potion, { ...input, said: "What does this healing potion do?" }), null);
  assert.equal(logic.engineItemCall(dagger, { ...input, said: '"Tamsin, would you want my dagger?"' }), null);
  assert.equal(logic.engineItemCall(claim({}), { ...input, said: "Does she want one of my rations?" }), null);
  assert.equal(logic.engineItemCall(dagger, { ...input, language: "german", said: "„Tamsin, willst du meinen Dagger?“" }), null);
  // Turned down, in English.
  assert.equal(logic.engineItemCall(potion, { ...input, said: "I don't want to drink my healing potion yet." }), null);
  assert.equal(logic.engineItemCall(dagger, { ...input, said: "I won't give her my dagger. I keep walking." }), null);
  // Declared: the words still settle it, and so does the reader's reading of a question.
  assert.equal(logic.engineItemCall(potion, { ...input, said: "I drink my healing potion." })?.name, "use_item");
  assert.equal(logic.engineItemCall(claim({}), { ...input, said: "I hand her a ration." })?.name, "remove_item");
  assert.equal(logic.engineItemCall(dagger, { ...input, said: "Do you want it?\nI hand her my dagger." })?.name, "remove_item", "a later line gives it");
  assert.equal(logic.engineItemCall(potion, { ...input, said: "I can't wait any longer, so I drink my healing potion." })?.name, "use_item");
  assert.equal(logic.engineItemCall({ ...dagger, said: true }, { ...input, said: "Want my dagger? Here." })?.name, "remove_item", "the reader read them giving it");
});

await test("The narrator is told what moved, which tool makes each real, and that it may answer nothing changed hands.", () => {
  const prompt = logic.unrecordedItemsPrompt([claim({ change: "gains", item: "soot-stained ledger", carried: undefined, quote: "presses a ledger into your hands" }), claim({ change: "loses", qty: 2 })]);
  assert.match(prompt, /Jason gains soot-stained ledger \("presses a ledger into your hands"\)/);
  assert.match(prompt, /Jason loses 2 Rations \(1 day\)/);
  assert.match(prompt, /grant_item for a thing gained/);
  assert.match(prompt, /If nothing changed hands .* call no tool and tell the moment again so that it says so/);
  assert.match(logic.itemNote([claim({ change: "gains", item: "soot-stained ledger", carried: undefined })]), /make it real now with grant_item; if it did not/);
});

// Play-test 2026-12-19: three gains under a plinth made a note past the
// stored fact's 300 characters, cut at "...; Ve" before the GM was told what
// to do, and the loot was never granted.
await test("A GM note always fits its fact whole, the tool to use included, however many things it names.", () => {
  const plinth = [
    claim({ change: "gains", name: "Vex", item: "a small, dusty bag", carried: undefined, quote: "Unter einer losen Steinplatte im Sockel liegt ein kleiner, staubiger Beutel, kaum größer als eine Faust, mit einem ausgefransten Lederband verschnürt." }),
    claim({ change: "gains", name: "Vex", item: "a small, rusty key", carried: undefined, quote: "Darin liegen ein paar alte Münzen, deren Prägung kaum noch zu erkennen ist, und ein kleiner, rostiger Schlüssel mit einem Ring aus Messing." }),
    claim({ change: "gains", name: "Vex", item: "old coins", carried: undefined, quote: "Du steckst die Beute ein, während der Staub sich langsam wieder auf den Boden senkt und die Kammer still wird." }),
  ];
  for (const claims of [plinth, plinth.slice(0, 2)]) {
    const note = logic.itemNote(claims);
    assert.ok(note.length <= 300, `${note.length} characters: ${note}`);
    assert.match(note, /make it real now with grant_item; if it did not \(the thing was only offered or shown\), leave it\.$/);
    assert.match(note, /^Your last narration had Vex gains a small, dusty bag/);
  }
  assert.match(logic.itemNote(plinth), /Vex gains old coins/, "three things are all named");
  const short = logic.itemNote([claim({ change: "gains", item: "soot-stained ledger", carried: undefined, quote: "presses a ledger into your hands" })]);
  assert.match(short, /Jason gains soot-stained ledger \("presses a ledger into your hands"\)/, "a short note keeps its quote");
});

// The note fitted by dropping names told the GM "1 thing moved ... make it
// real now with remove_item" for one scroll handed over by a hero with a
// long name: nothing said whose, or what.
await test("A GM note with little room keeps who and what: the ask takes its short form before any name is dropped, and a name too long loses only its end.", () => {
  const fits = (note) => {
    assert.ok(note.length <= 300, `${note.length} characters: ${note}`);
    assert.match(note, /^Your last narration had .*make it real now with .*leave it\.$/);
  };
  const scroll = logic.itemNote([claim({ name: "Bartholomew Thistlewick", item: "Scroll of Protection from Fiends and Undead" })]);
  fits(scroll);
  assert.match(scroll, /Bartholomew Thistlewick hands over Scroll of Protection from Fiends and Undead, and no tool recorded it\. If it happened, make it real now with remove_item \(handle_item hand in the party\); if it did not, leave it\.$/);
  // Six finds: every one named, where the long ask named two and counted four.
  const finds = ["a small, dusty bag", "a small, rusty key", "old coins", "a cracked hand mirror", "a bundle of letters", "a brass spyglass"].map((item) => claim({ change: "gains", name: "Vex", item, carried: undefined, quote: "Du steckst die Beute ein, während der Staub sich langsam wieder auf den Boden senkt." }));
  const six = logic.itemNote(finds);
  fits(six);
  for (const find of finds) {
    assert.ok(six.includes(`Vex gains ${find.item}`), `${find.item} is named: ${six}`);
  }
  // Every kind of move at once, a trade among them: each tool is still named, and the note is whole.
  const mixed = logic.itemNote([
    claim({ item: "2 gp", copper: 200, carried: undefined }),
    claim({ change: "gains", item: "silverleaf wrap", carried: undefined }),
    claim({ change: "uses", item: "Potion of Healing" }),
    claim({}),
    claim({ change: "loses", item: "Waterskin" }),
  ]);
  fits(mixed);
  assert.match(mixed, /^Your last narration had Jason hands over 2 gp; /);
  assert.match(mixed, /make it real now with purchase, use_item, remove_item \(handle_item hand in the party\), remove_item; if it did not, leave it\.$/);
  assert.match(mixed, /and \d more/, "past the room the rest are counted");
  // One name longer than any room loses its end, never who or what it starts with.
  const locket = logic.itemNote([claim({ change: "gains", name: "Bartholomew Thistlewick", carried: undefined, item: "a small tarnished silver locket on a broken chain with a faded portrait of a woman inside it and an inscription on the back that reads for my dearest" })]);
  fits(locket);
  assert.match(locket, /^Your last narration had Bartholomew Thistlewick gains a small tarnished silver locket on a broken chain/);
  assert.match(locket, /\.\.\., and no tool recorded it\. If it happened, make it real now with grant_item; if it did not, leave it\.$/);
});

// Issue 1317: a buy at a stall, told with no call, had its coin settled alone
// ("Paid in the story") and its goods left to the narrator: the purse paid for
// nothing, and under inventory approvals "Take 5 gp" was the only offer.
await test("Coin paid beside goods gained, or goods handed over beside coin gained, is a trade: neither half is the engine's alone, and the GM is told purchase.", () => {
  const paid = claim({ item: "5 gp", copper: 500, carried: undefined, said: true });
  const wraps = claim({ change: "gains", item: "silverleaf wrap", qty: 2, carried: undefined });
  const ration = claim({});
  const earned = claim({ change: "gains", item: "3 sp", copper: 30, carried: undefined });
  const bram = (entry) => ({ ...entry, character: "b", name: "Bram" });
  assert.deepEqual([...logic.tradeHalves([paid, wraps])], [paid, wraps], "a buy");
  assert.deepEqual([...logic.tradeHalves([ration, earned])], [ration, earned], "a sale");
  assert.equal(logic.tradeHalves([{ ...paid, change: "loses" }, wraps]).size, 2, "coin the reader filed as lost is still the price");
  // Coin alone, goods alone, or the halves on two characters: no trade.
  assert.equal(logic.tradeHalves([paid]).size, 0);
  assert.equal(logic.tradeHalves([wraps, ration]).size, 0);
  assert.equal(logic.tradeHalves([paid, bram(wraps)]).size, 0);
  assert.equal(logic.tradeHalves([bram(paid), bram(wraps), ration]).size, 2);
  assert.match(logic.itemNote([paid, wraps]), /make it real now with purchase \(the goods and the coin in one call\); if it did not/);
  assert.doesNotMatch(logic.itemNote([paid, wraps]), /modify_gold|grant_item/);
  assert.match(logic.unrecordedItemsPrompt([paid, wraps]), /purchase for a sale or a buy, the goods and the coin in one call \(never grant_item or remove_item beside modify_gold\)/);
});

// ---- whole turns ----

const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const model = await fakeModel();
model.pointAt(world);
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const jason = world.addHero({
  name: "Jason",
  class: "fighter",
  level: 3,
  maxHp: 30,
  abilities: { str: 16 },
  proficiencies: TRAINED,
  gold: 12,
  equipment: [
    { name: "Longsword", qty: 1, equipped: true },
    { name: "Rations (1 day)", qty: 10 },
    { name: "Waterskin", qty: 1 },
  ],
});

const LONG = " The wind howls through the ruined courtyard, carrying the smell of ash and old snow down from the pines.";
const asked = () => model.requests.flatMap((request) => request.messages).filter((message) => message.role === "user").map((message) => String(message.content));
const pack = (name) => world.sheet(jason.id).equipment.find((item) => item.name === name)?.qty ?? 0;
const notes = () => listActiveFacts(world.campaignId).filter((fact) => fact.subject.startsWith("unrecorded item"));
const fresh = () =>
  world.patch(jason.id, {
    gold: 12,
    copper: 0,
    equipment: [
      { name: "Longsword", qty: 1, equipped: true },
      { name: "Rations (1 day)", qty: 10 },
      { name: "Waterskin", qty: 1 },
    ],
  });
const GIVEN = "Mira takes the ration";
const given = (quote = GIVEN) => ({ kind: "item", who: jason.id, change: "gives", item: "i2", said: true, quote });
const takes = (n) => `Mira takes the ration, her fingers brushing your glove${"!".repeat(n)} "You're a good man, Jason," she says quietly.${LONG}`;

await test("Issue 1097: a ration a player hands an NPC, told with no tool, leaves the pack, with no call back to the narrator and the story as it was told.", async () => {
  fresh();
  model.script([reply({ text: takes(0) })]);
  model.items([[given()], [given()]]);
  const message = await model.turn(world, '"I\'m sorry..." I reach in my pack and hand her one of my rations.', jason.id, jason.userId);
  assert.equal(pack("Rations (1 day)"), 9, "ten rations are nine");
  assert.match(message?.content ?? "", /Mira takes the ration/);
  assert.ok(!asked().some((text) => /no tool moved this turn/.test(text)), "the narrator was not sent back: the player's words settled it");
  assert.equal(model.requests.length, 1, "one narrator call");
  assert.equal(notes().length, 0);
});

await test("A hand-off the narrator recorded itself is not carried out twice.", async () => {
  fresh();
  model.script([reply({ calls: [call("remove_item", { characterId: jason.id, item: "Rations", qty: 1 })] }), reply({ text: takes(1) })]);
  model.items([[given()], [given()]]);
  await model.turn(world, "I hand her one of my rations.", jason.id, jason.userId);
  assert.equal(pack("Rations (1 day)"), 9);
  assert.ok(!asked().some((text) => /no tool moved this turn/.test(text)));
});

await test("A thing the world hands a hero in prose alone sends the narrator back once to grant it, and the pack holds it.", async () => {
  fresh();
  const pressed = `Mira presses a soot-stained ledger into your hands, charred at the edges but legible.${LONG}`;
  const gains = { kind: "item", who: jason.id, change: "gains", item: "soot-stained ledger", quote: "presses a soot-stained ledger into your hands" };
  model.script([
    reply({ text: pressed }),
    reply({ calls: [call("grant_item", { characterId: jason.id, items: [{ item: "Soot-stained Ledger", tags: [] }] })] }),
  ]);
  model.items([[gains], [gains], [gains]]);
  const message = await model.turn(world, "Are you alright here by yourself?", jason.id, jason.userId);
  assert.ok(asked().some((text) => /no tool moved this turn/.test(text) && /Jason gains soot-stained ledger/.test(text)), asked().join("\n---\n").slice(0, 800));
  assert.equal(pack("Soot-stained Ledger"), 1, "the ledger is in the pack");
  assert.match(message?.content ?? "", /charred at the edges/, "the first telling stands");
  assert.equal(model.requests.length, 2, "booked, it is not told a second time");
  assert.equal(notes().length, 0);
});

// The best scene of the full epic run of 2027-01-01 (#9): sent back for one
// strand of sea-rope nobody had granted, the narrator booked it and told only
// the scene's last paragraph again.
const RITE = [
  "Fen does it quickly, as he said he would: the bowl's rim is swept clean, the spring water runs over his own hands, and the hook goes into the shallow water with Pim and Dorrit written on the rope above his fist.",
  "The spring's flow stops for one breath, as if the shelf had inhaled, and comes back warmer, and up out of the channel's east end a single strand of old sea-rope drifts to his fingers.",
  "Hedda's count says half an hour and she does not argue twice: she hauls Fen in on the rope, counts heads at the ledge, and they go back west along the run. Fen keeps the sea-rope strand in his pocket with his own name written beside it.",
];
const strand = { kind: "item", who: jason.id, change: "gains", item: "sea-rope strand", quote: "Fen keeps the sea-rope strand in his pocket" };
const grantStrand = (more = {}) => call("grant_item", { characterId: jason.id, items: [{ item: "a strand of sea-rope fibre", tags: [], ...more }] });

await test("A scene sent back only for a grant stands whole once it is made: what is written beside the call is not told after it, and no call tells it again.", async () => {
  fresh();
  model.script([reply({ text: RITE.join("\n\n") }), reply({ text: `Done. ${RITE[2]}`, calls: [grantStrand()] }), reply({ text: RITE[2] })]);
  model.items([[strand], [strand], [strand]]);
  const message = await model.turn(world, "I wash the bowl, and ask the water after my sisters.", jason.id, jason.userId);
  assert.equal(model.requests.length, 2);
  assert.match(asked().find((text) => /no tool moved this turn/.test(text)) ?? "", /table keeps your narration as it is.*write nothing beside the calls/);
  for (const paragraph of RITE) {
    assert.equal((message?.content ?? "").split(paragraph).length, 2, `told once: ${paragraph.slice(0, 50)}`);
  }
  assert.doesNotMatch(message?.content ?? "", /Done\./);
  assert.equal(pack("a strand of sea-rope fibre"), 1);
});

await test("A grant refused for a slip in the call is sent again while the scene stands; one the rules refuse takes the scene back, to be told without it.", async () => {
  fresh();
  const scene = "The bowl fills a second time, slower, and gives up one more thread of the rope. Jason winds it round his thumb and keeps it there.";
  const thread = { ...strand, item: "thread of rope", quote: "Jason winds it round his thumb and keeps it there" };
  model.script([reply({ text: scene }), reply({ calls: [call("grant_item", { characterId: "nobody-here", items: [{ item: "a strand of sea-rope fibre", tags: [] }] })] }), reply({ calls: [grantStrand()] })]);
  model.items([[thread], [thread], [thread]]);
  const message = await model.turn(world, "I wash the bowl once more.", jason.id, jason.userId);
  assert.equal(model.requests.length, 3, "sent again, and told no second time");
  assert.match(message?.content ?? "", /gives up one more thread of the rope/);
  assert.equal(pack("a strand of sea-rope fibre"), 1);
  fresh();
  const pays = { kind: "item", who: jason.id, change: "gives", item: "500 gp", quote: "Jason counts out five hundred gold for the boat" };
  model.script([
    reply({ text: `Jason counts out five hundred gold for the boat.${LONG}` }),
    reply({ calls: [call("modify_gold", { characterId: jason.id, delta: -500, reason: "the boat" })] }),
    reply({ text: `The boatwright names five hundred, and Jason's purse is nowhere near it.${LONG}` }),
  ]);
  model.items([[pays], [], []]);
  const short = await model.turn(world, "I pay the boatwright five hundred gold for the boat.", jason.id, jason.userId);
  assert.match(short?.content ?? "", /nowhere near it/);
  assert.doesNotMatch(short?.content ?? "", /counts out five hundred/);
  const told = model.requests.at(-1).messages.at(-1);
  assert.match(JSON.stringify(model.requests.at(-1).messages.slice(-2)), /Your last telling is withdrawn/, JSON.stringify(told).slice(0, 200));
});

await test("A narrator that answers nothing changed hands keeps its story, nothing moves, and it reads a note next turn that the turn after clears.", async () => {
  fresh();
  const held = `Mira holds a soot-stained ledger out across the fire, waiting to see whether you will take it.${LONG}`;
  const gains = { kind: "item", who: jason.id, change: "gains", item: "soot-stained ledger", quote: "holds a soot-stained ledger out across the fire" };
  model.script([reply({ text: held }), reply({ text: held })]);
  model.items([[gains], [gains], [gains]]);
  const message = await model.turn(world, "What is that she carries?", jason.id, jason.userId);
  assert.equal(asked().filter((text) => /no tool moved this turn/.test(text)).length, 1, "sent back once, never twice");
  assert.equal(pack("soot-stained ledger"), 0);
  assert.match(message?.content ?? "", /holds a soot-stained ledger out/);
  assert.equal(notes().length, 1);
  assert.match(notes()[0].fact, /Jason gains soot-stained ledger .* make it real now with grant_item; if it did not/);
  // The next exchange moves nothing in prose: the note has had its turn.
  model.script([reply({ text: `Mira shrugs and tucks it back beneath her furs.${LONG}` })]);
  model.items([[]]);
  await model.turn(world, "I leave it with her.", jason.id, jason.userId);
  assert.equal(notes().length, 0, "a note lasts one exchange");
});

await test("A thing only held out, which the second look says nobody took, sends the narrator nowhere and leaves no note; one it says was taken is granted as before.", async () => {
  fresh();
  const held = `The pedlar holds a brass lantern out across his tray. "Two silver, and it is yours," he says.${LONG}`;
  const gains = { kind: "item", who: jason.id, change: "gains", item: "brass lantern", quote: "holds a brass lantern out across his tray" };
  const price = { kind: "item", who: jason.id, change: "loses", item: "2 sp", quote: "Two silver, and it is yours" };
  model.script([reply({ text: held })]);
  model.items([[gains, price], [gains, price]]);
  model.looks([false, false]);
  const message = await model.turn(world, "What does he want for the lantern?", jason.id, jason.userId);
  assert.equal(model.requests.length, 1, "one narrator call: nothing was sent back");
  assert.ok(!asked().some((text) => /no tool moved this turn/.test(text)));
  assert.match(message?.content ?? "", /holds a brass lantern out/);
  assert.equal(pack("brass lantern"), 0);
  assert.equal(world.sheet(jason.id).gold, 12, "and no price was paid");
  assert.equal(notes().length, 0, "nothing is left for the GM to settle");
  // Each was asked about once, alone, and the end of the turn asked nothing again.
  const looks = model.lookRequests.map((body) => String(body.messages[1].content));
  assert.equal(looks.length, 2);
  assert.match(looks[0], /^Ask: taken\n[\s\S]*Thing: brass lantern\nCharacter: Jason\n\nPlayer's words:\n<<<\nJason: What does he want for the lantern\?\n>>>/);
  assert.match(looks[1], /^Ask: paid\n[\s\S]*Money: 2 sp\nCharacter: Jason/);
  // Both ride the claims reader's own system prompt, as the read of this very
  // passage sent it: a server that keeps a prompt by its opening words has
  // read it already. The shortest one is not it at every table (2026-12-22).
  const opening = (body) => String(body.messages[0].content);
  const claimsRead = opening(model.readerRequests.at(-1));
  assert.ok(claimsRead.length > readerSystem((await import("../src/lib/srd/index.ts")).SRD_SKILLS.map((skill) => skill.id), false).length, "this passage's claims read is one of the longer ones");
  assert.equal(opening(model.itemRequests[0]), claimsRead);
  assert.equal(opening(model.lookRequests[0]), claimsRead);
  // The same passage with a look that says he took it: sent back, as ever.
  fresh();
  // (Told in words of its own: a passage that repeats an earlier one is sent
  // back for that alone.)
  const took = `A tinker on the road puts a dented brass lantern into your hands and waves your thanks away.${LONG}`;
  const taken = { ...gains, quote: "puts a dented brass lantern into your hands" };
  model.script([reply({ text: took }), reply({ calls: [call("grant_item", { characterId: jason.id, items: [{ item: "Brass Lantern", tags: [] }] })] }), reply({ text: took.replace("dented", "battered") })]);
  model.items([[taken], [taken], [taken]]);
  model.looks([true]);
  await model.turn(world, "I hold out my hands.", jason.id, jason.userId);
  assert.ok(asked().some((text) => /no tool moved this turn/.test(text) && /Jason gains brass lantern/.test(text)));
  assert.equal(pack("Brass Lantern"), 1);
  assert.equal(model.lookRequests.length, 1, "what a tool then recorded is not asked about again");
});

// Issue 1690: a fighter who carried a longsword looted another off the fallen,
// the claim was dropped as a thing already carried, and the pack never counted it.
await test("One more of a thing a hero already carries is granted when the second look says it is another; their own drawn, or a look that cannot be read, moves nothing.", async () => {
  fresh();
  const had = pack("Longsword");
  const looted = `You tug the longsword from the dead man's belt and lay it beside your own.${LONG}`;
  const gains = { kind: "item", who: jason.id, change: "gains", item: "longsword", quote: "tug the longsword from the dead man's belt" };
  model.script([
    reply({ text: looted }),
    reply({ calls: [call("grant_item", { characterId: jason.id, items: [{ item: "Longsword" }] })] }),
    reply({ text: looted.replace("tug", "work") }),
  ]);
  model.items([[gains], [{ ...gains, quote: "work the longsword from the dead man's belt" }]]);
  model.looks([true]);
  await model.turn(world, "I loot the body.", jason.id, jason.userId);
  assert.match(String(model.lookRequests[0]?.messages[1].content), /Jason already carried one like it before this narration\. Say whether Jason comes by another/);
  assert.ok(asked().some((text) => /no tool moved this turn/.test(text) && /Jason gains another Longsword/.test(text)));
  assert.equal(pack("Longsword"), had + 1);
  assert.equal(model.lookRequests.length, 1, "what the grant then recorded is not asked about again");
  assert.equal(notes().length, 0);
  for (const [answer, told] of [[false, "You draw your longsword, and the whole room goes quiet around the sound of it."], ["perhaps", "Your longsword comes up off the table and into your hand before the lamp stops swinging."]]) {
    fresh();
    model.script([reply({ text: `${told}${LONG}` })]);
    const drawn = { ...gains, quote: told.split(",")[0].replace(/\.$/, "") };
    model.items([[drawn], [drawn]]);
    // An answer that is neither is asked for twice, now and at the end of the turn.
    model.looks([answer, answer, answer, answer]);
    await model.turn(world, "I ready my sword.", jason.id, jason.userId);
    assert.equal(model.requests.length, 1, `one narrator call: ${told}`);
    assert.equal(notes().length, 0);
    assert.equal(pack("Longsword"), had);
  }
});

await test("The second look is asked only of what would send the narrator back: not of a thing a player's own words handed over, and a look that cannot be read leaves the claim standing.", async () => {
  fresh();
  const folded = `Mira folds the ration into her shawl with a nod, and for a moment the fire seems warmer.${LONG}`;
  model.script([reply({ text: folded })]);
  model.items([[given("Mira folds the ration into her shawl")], [given("Mira folds the ration into her shawl")]]);
  model.looks([]);
  await model.turn(world, "I hand her another of my rations.", jason.id, jason.userId);
  assert.equal(pack("Rations (1 day)"), 9);
  assert.equal(model.lookRequests.length, 0, "the pack and the player's words settled it");
  fresh();
  const held = `Mira holds a tarnished locket out over the embers, saying nothing at all.${LONG}`;
  const gains = { kind: "item", who: jason.id, change: "gains", item: "tarnished locket", quote: "holds a tarnished locket out over the embers" };
  model.script([reply({ text: held }), reply({ text: held })]);
  model.items([[gains], [gains], [gains]]);
  model.looks(["perhaps", "perhaps"]);
  await model.turn(world, "What is that in her hand?", jason.id, jason.userId);
  assert.equal(asked().filter((text) => /no tool moved this turn/.test(text)).length, 1, "the narrator is asked, as it was before there was a second look");
  assert.equal(notes().length, 1);
});

await test("A reply held back for a thing it moved stands when the narrator then tells nothing, and the move is left as a note (issues 1097 and 1100 together).", async () => {
  fresh();
  const pressed = `Mira presses a sealed letter into your hands, its wax stamped with a heron.${LONG}`;
  const gains = { kind: "item", who: jason.id, change: "gains", item: "sealed letter", quote: "presses a sealed letter into your hands" };
  model.script([reply({ text: pressed }), ...Array.from({ length: 8 }, () => reply({ text: "" }))]);
  model.items([[gains], [gains], [gains]]);
  const message = await model.turn(world, "Is there word from the village?", jason.id, jason.userId);
  assert.ok(asked().some((text) => /no tool moved this turn/.test(text)), "the reply was never sent back for the letter");
  assert.match(message?.content ?? "", /presses a sealed letter into your hands/, `the story the turn was told is gone: ${message?.content}`);
  assert.equal(pack("sealed letter"), 0, "nothing the narrator did not grant");
  assert.equal(notes().length, 1, "the letter nobody granted is a note for the GM");
});

await test("A thing the world takes in prose alone is the narrator's to record: the engine never takes what no player gave.", async () => {
  fresh();
  const stolen = `A small hand darts from the crowd and your waterskin is gone before you can turn.${LONG}`;
  const loses = { kind: "item", who: jason.id, change: "loses", item: "i3", quote: "your waterskin is gone" };
  model.script([reply({ text: stolen }), reply({ calls: [call("remove_item", { characterId: jason.id, item: "Waterskin" })] }), reply({ text: stolen.replace("small", "quick") })]);
  model.items([[loses], [loses], [loses]]);
  await model.turn(world, "I push through the market crowd.", jason.id, jason.userId);
  assert.ok(asked().some((text) => /Jason loses Waterskin/.test(text)));
  assert.equal(pack("Waterskin"), 0);
});

await test("Coin a player counts out and the story takes is paid from the purse; a gift the player never made is not.", async () => {
  fresh();
  const paid = { kind: "item", who: jason.id, change: "gives", item: "5 gp", quote: "The ferryman pockets the coins" };
  model.script([reply({ text: `The ferryman pockets the coins and waves you aboard.${LONG}` })]);
  model.items([[paid], [paid]]);
  await model.turn(world, "I pay the ferryman 5 gold for the crossing.", jason.id, jason.userId);
  assert.equal(world.sheet(jason.id).gold, 7, "twelve gold are seven");
  // The narrator has Jason hand a ration over that his player never offered:
  // sent back, it tells the moment again without it, and nothing leaves.
  fresh();
  // (Told in words of its own: a passage that repeats an earlier one is sent
  // back for that alone.)
  const uninvited = `Jason digs a ration from his pack and Mira accepts it without a word, turning it over in her soot-black hands.${LONG}`;
  model.script([reply({ text: uninvited }), reply({ text: `Mira only nods, her eyes on the fire.${LONG}` })]);
  model.items([[{ ...given("Mira accepts it without a word"), said: false }], []]);
  await model.turn(world, "I ask her where Kethan went.", jason.id, jason.userId);
  assert.equal(pack("Rations (1 day)"), 10, "nothing the player did not give");
  assert.ok(asked().some((text) => /Jason hands over Rations \(1 day\)/.test(text)));
});

// Play-test 2026-12-19: a captain's 20 gp reward and a purse found under a
// plinth were told on a turn's last call, where no tool can be called, and
// the next turn's note went unread: the purse never held them.
await test("Coin the story puts in a purse with its amount, confirmed by the second look, is credited when the narrator had no call left to book it; never once it was asked and booked nothing.", async () => {
  fresh();
  const reward = `The captain slaps a pouch into your palm. "Twenty gold, as agreed."${LONG}`;
  const gains = { kind: "item", who: jason.id, change: "gains", item: "20 gp", quote: "The captain slaps a pouch into your palm" };
  const waits = Array.from({ length: 3 }, (_, n) => reply({ calls: [call("pass_time", { amount: n + 1, unit: "minutes", reason: "the walk" })] }));
  model.script([...waits, reply({ text: reward })]);
  model.items([[gains], [gains]]);
  model.looks([true]);
  await model.turn(world, "I report to the captain and ask for my pay.", jason.id, jason.userId);
  assert.ok(!asked().some((text) => /no tool moved this turn/.test(text)), "no call was left to send the narrator back");
  assert.equal(world.sheet(jason.id).gold, 32, "twelve gold and the twenty");
  assert.equal(notes().length, 0, "nothing is left for the GM");
  // Only held out, the look says no: nothing is credited.
  fresh();
  const offered = `The captain sets a pouch on the table between you. "Twenty gold, if you take the next job."${LONG}`;
  const held = { ...gains, quote: "The captain sets a pouch on the table between you" };
  model.script([...waits, reply({ text: offered })]);
  model.items([[held], [held]]);
  model.looks([false]);
  await model.turn(world, "What is in the pouch?", jason.id, jason.userId);
  assert.equal(world.sheet(jason.id).gold, 12, "an offer is no pay");
  // Asked, the narrator answers nothing changed hands: its word stands.
  fresh();
  const given = `A merchant presses twenty gold into your hand for the warning.${LONG}`;
  const paid = { ...gains, quote: "A merchant presses twenty gold into your hand" };
  model.script([reply({ text: given }), reply({ text: given.replace("presses", "tries to press") })]);
  model.items([[paid], [paid], [paid]]);
  model.looks([true]);
  await model.turn(world, "I warn the merchant about the bandits.", jason.id, jason.userId);
  assert.ok(asked().some((text) => /no tool moved this turn/.test(text)), "the narrator was sent back");
  assert.equal(world.sheet(jason.id).gold, 12, "the narrator's answer that nothing moved stands");
  // An amount with no coins' codes is no amount: left to the narrator.
  fresh();
  const few = `You scoop a few old coins from the dust and pocket them.${LONG}`;
  const coins = { ...gains, item: "old coins", quote: "You scoop a few old coins from the dust" };
  model.script([...waits, reply({ text: few })]);
  model.items([[coins], [coins]]);
  model.looks([true]);
  await model.turn(world, "I search the dust.", jason.id, jason.userId);
  assert.equal(world.sheet(jason.id).gold, 12);
  assert.equal(notes().length, 1, "the GM is told instead");
});

// The engine books this coin with no call of the narrator's behind it, so
// the amount is held to the page as a payment's is (play-test 2026-12-18: a
// reader wrote "5 gp" for "eine Goldmünze"), and a purse only counted is not
// a purse filled.
await test("Coin is credited only in an amount the narration itself writes out: never a number of the reader's own or one only the player wrote, and never the purse they already hold.", async () => {
  const waits = Array.from({ length: 3 }, (_, n) => reply({ calls: [call("pass_time", { amount: n + 1, unit: "minutes", reason: "the walk" })] }));
  const last = async (text, item, quote, said) => {
    fresh();
    const gains = { kind: "item", who: jason.id, change: "gains", item, quote };
    model.script([...waits, reply({ text: `${text}${LONG}` })]);
    model.items([[gains], [gains]]);
    model.looks([true]);
    await model.turn(world, said, jason.id, jason.userId);
    return world.sheet(jason.id).gold;
  };
  assert.equal(await last("The captain slaps a heavy pouch into your palm and waves you off.", "50 gp", "The captain slaps a heavy pouch into your palm", "I hold out my hand for the pay."), 12, "no amount on the page, no coin");
  assert.equal(notes().length, 1, "the GM is told instead");
  assert.equal(await last("You sweep the chest's coins into your pack while the lid still swings.", "500 gp", "You sweep the chest's coins into your pack", "I take the 500 gold from the chest."), 12, "the player's number is a wish");
  assert.equal(await last("You tip your purse out on the bar and count it twice: twelve gold, no more.", "12 gp", "You tip your purse out on the bar", "I count my coin."), 12, "a purse counted is not a purse filled");
  // Written out in the narration, in digits or in the table's number words, it is credited.
  assert.equal(await last("The quartermaster counts 30 gp into your hand without looking up.", "30 gp", "The quartermaster counts 30 gp into your hand", "I collect the bounty."), 42);
  assert.equal(await last("A single gold coin gleams in the gutter, and you pocket it.", "1 gp", "A single gold coin gleams in the gutter", "I look down."), 13, "one coin named alone is one coin");
  // The pure ruling, at a German table: the table's own number words count.
  const found = (fields, input) => logic.foundCoin({ kind: "item", character: "j", name: "Jason", change: "gains", item: "20 gp", copper: 2000, confirmed: true, quote: "q", ...fields }, { told: "", language: "english", purse: 1200, ...input });
  assert.deepEqual(found({}, { told: "Der Hauptmann zählt dir zwanzig Goldmünzen in die Hand.", language: "german" }), { name: "modify_gold", args: { characterId: "j", coins: "+20 gp", reason: "Gained in the story" } });
  assert.equal(found({}, { told: "Der Hauptmann drückt dir einen Beutel in die Hand.", language: "german" }), null);
  assert.equal(found({ confirmed: undefined }, { told: "He counts out 20 gp." }), null, "only what the second look confirmed");
  assert.equal(found({ change: "gives" }, { told: "He counts out 20 gp." }), null, "coin paid out is never credited");
  assert.equal(found({}, { told: "He counts out 20 gp.", purse: 2000 }), null);
});

// "Arin hands Bela ten gold" is read as a payment of Arin's and a gain of
// Bela's. Credited alone, the gain made ten gold out of nothing.
await test("Coin one hero hands another is credited only once it has left the giver's purse.", async () => {
  const two = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
  const { settleItemClaims } = await import("../src/lib/dm/item-claims.ts");
  const campaigns = await import("../src/lib/db/campaigns.ts");
  const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
  const arin = two.addHero({ name: "Arin", class: "fighter", level: 3, maxHp: 30, gold: 15 });
  const bela = two.addHero({ name: "Bela", class: "rogue", level: 3, maxHp: 24, gold: 2 });
  const told = "Arin counts ten gold into Bela's palm, and she tucks it away.";
  const claims = [
    { kind: "item", character: arin.id, name: "Arin", change: "gives", item: "10 gp", copper: 1000, said: true, quote: "Arin counts ten gold into Bela's palm" },
    { kind: "item", character: bela.id, name: "Bela", change: "gains", item: "10 gp", copper: 1000, quote: "she tucks it away" },
  ];
  const settle = async () => {
    const ran = [];
    const settled = await settleItemClaims(campaigns.getCampaignById(two.campaignId), {
      turn: null,
      sheets: two.sheets(),
      claims,
      run: async (made) => {
        ran.push(made);
        return { ok: true };
      },
      look: async (owed) => owed.map((entry) => ({ ...entry, confirmed: true })),
      unasked: true,
      told,
    });
    return { ran, settled };
  };
  // Arin's player wrote nothing of it: both halves are the narrator's, and no coin is made.
  const alone = await settle();
  assert.deepEqual(alone.ran, [], "nothing is credited while the ten gold is still in Arin's purse");
  assert.equal(alone.settled.noted, 2, "a note for each of them");
  // Arin's player counted it out: the engine pays it, and then Bela has it.
  insertCampaignMessage({ campaignId: two.campaignId, seq: campaigns.allocateSeq(two.campaignId), authorType: "player", userId: arin.userId, characterId: arin.id, content: "I give Bela 10 gold for the rope." });
  const paid = await settle();
  assert.deepEqual(
    paid.ran.map((made) => [made.name, made.args.characterId, made.args.coins]),
    [
      ["modify_gold", arin.id, "-10 gp"],
      ["modify_gold", bela.id, "+10 gp"],
    ],
  );
  assert.equal(paid.settled.noted, 0);
  two.close();
});

// Three doors guard the same coin: a gold delta counted in copper is sent
// back (mutations.ts modify_gold), coins sent to grant_item are sent to
// modify_gold (item-logic.ts coinGrantProblem), and coin told with no call
// left is credited by the server (settleItemClaims). One find passes through
// them once.
await test("Three copper found reach the purse once, by whichever door: the narrator's second call when the first was sent back, or the server when every call was.", async () => {
  const found = `Three copper coins lie in the dust under the bench, and you pocket them.${LONG}`;
  const gains = { kind: "item", who: jason.id, change: "gains", item: "3 cp", quote: "Three copper coins lie in the dust under the bench" };
  const purse = () => [world.sheet(jason.id).gold, world.sheet(jason.id).copper];
  // Sent back for the coin, the narrator books it in the codes: the story's telling of it adds nothing.
  fresh();
  model.script([
    reply({ calls: [call("modify_gold", { characterId: jason.id, delta: 3, reason: "Jason findet 3 Kupfermünzen" })] }),
    reply({ calls: [call("modify_gold", { characterId: jason.id, coins: "+3 cp", reason: "Jason findet 3 Kupfermünzen" })] }),
    reply({ text: found }),
  ]);
  model.items([[gains], [gains]]);
  model.looks([true]);
  await model.turn(world, "I look under the bench.", jason.id, jason.userId);
  assert.deepEqual(purse(), [12, 3], "three copper, once, and no gold");
  assert.ok(!asked().some((text) => /no tool moved this turn/.test(text)), "the booked coin sends nobody back");
  assert.equal(notes().length, 0);
  // Every call sent back, and none left: the server credits what the story told, once, and nothing is in the pack.
  fresh();
  model.script([
    reply({ calls: [call("modify_gold", { characterId: jason.id, delta: 3, reason: "Jason findet 3 Kupfermünzen" })] }),
    reply({ calls: [call("grant_item", { characterId: jason.id, item: "3 Kupfermünzen", qty: 3 })] }),
    reply({ calls: [call("grant_item", { characterId: jason.id, item: "Kupfermünzen", qty: 3, tags: [] })] }),
    reply({ text: found.replace("pocket them", "sweep them into your purse") }),
  ]);
  const swept = { ...gains };
  model.items([[swept], [swept]]);
  model.looks([true]);
  await model.turn(world, "I look under the bench again.", jason.id, jason.userId);
  assert.deepEqual(purse(), [12, 3], "three copper, once, and no gold");
  assert.equal(world.sheet(jason.id).equipment.some((line) => /münz|coin/i.test(line.name)), false, "no coin is in the pack");
  assert.equal(notes().length, 0, "nothing is left for the GM to book again");
});

// Issue 1317, as it was played: two wraps from a stall no list prices, five
// gold for both. The engine paid the five gold itself and left the wraps;
// the purchase the narrator tried was refused toward grant_item and
// modify_gold. Now the narrator is sent back for the trade whole, and the
// purchase that names what the wraps are and their price moves both.
await test("Issue 1317: a stall's goods bought in prose alone are one purchase, coin and goods together, and the engine never pays for them alone.", async () => {
  fresh();
  const sold = `Bea takes your five gold and folds both silverleaf wraps into a scrap of linen for you.${LONG}`;
  const paid = { kind: "item", who: jason.id, change: "gives", item: "5 gp", said: true, quote: "Bea takes your five gold" };
  const wraps = { kind: "item", who: jason.id, change: "gains", item: "silverleaf wrap", qty: 2, quote: "folds both silverleaf wraps" };
  const buy = (entry) => call("purchase", { characterId: jason.id, action: "buy", items: [{ item: "Silverleaf wrap", qty: 2, price: 2.5, ...entry }] });
  // The goods are on no list: their price is all the purchase needs, and it
  // goes through on the first call (it was once asked for tags first).
  model.script([reply({ text: sold }), reply({ calls: [buy({})] }), reply({ text: sold.replace("scrap", "square") })]);
  model.items([[paid, wraps], [paid, wraps], [paid, wraps]]);
  await model.turn(world, "I buy both fresh silverleaf wraps from Bea for five gold in all, as agreed.", jason.id, jason.userId);
  const sentBack = asked().find((text) => /no tool moved this turn/.test(text)) ?? "";
  assert.match(sentBack, /Jason hands over 5 gp/, "the coin is the narrator's to settle, not paid by the engine alone");
  assert.match(sentBack, /purchase for a sale or a buy, the goods and the coin in one call/);
  const answers = model.requests.flatMap((request) => request.messages).filter((message) => message.role === "tool").map((message) => String(message.content));
  assert.ok(!answers.some((text) => /"error"/.test(text)), `the purchase was sent back: ${answers.join(" | ").slice(0, 300)}`);
  assert.equal(world.sheet(jason.id).gold, 7, "five gold paid, once");
  assert.equal(pack("Silverleaf wrap"), 2, "and both wraps in the pack");
  assert.equal(notes().length, 0);
});

await test("A thing a player only asked about stays in the pack: the narrator is sent back for it, and the engine uses nothing up (audit 2026-12-06, B2).", async () => {
  fresh();
  const offered = `Mira takes the ration from your open hand and tucks it away beneath her furs.${LONG}`;
  const claimed = { ...given("Mira takes the ration from your open hand"), said: false };
  model.script([reply({ text: offered }), reply({ text: `Mira looks at the ration and shakes her head.${LONG}` })]);
  model.items([[claimed], []]);
  await model.turn(world, '"Mira, would you want one of my rations?"', jason.id, jason.userId);
  assert.equal(pack("Rations (1 day)"), 10, "a ration left the pack on a question");
  assert.ok(asked().some((text) => /Jason hands over Rations \(1 day\)/.test(text)), "the narrator was not asked whether it changed hands");
});

// The arc run of 2026-12-26. F63: a waterskin offered with a bit of fish and
// set down again was read as given, and the server took it from the pack by
// itself. F95: a rope and a hammer set down by a door were read as lost, and
// the narrator was sent back for a round.
await test("A kept thing leaves a pack by the server's own hand only when a second look says the hero has parted with it; a ration handed over is still taken with no call more.", async () => {
  fresh();
  const offered = `She takes the fish, does not drink, and sets both down. "I have no map. I have a route, and I will trade it."${LONG}`;
  const skin = { kind: "item", who: jason.id, change: "gives", item: "i3", said: true, quote: "She takes the fish, does not drink, and sets both down" };
  model.script([reply({ text: offered })]);
  model.items([[skin], [skin]]);
  model.looks([false]);
  await model.turn(world, "I offer her a bit of dried fish and my waterskin.", jason.id, jason.userId);
  assert.equal(pack("Waterskin"), 1, "an offer set down again is no gift");
  assert.equal(model.lookRequests.length, 1);
  assert.match(String(model.lookRequests[0].messages[1].content), /^Ask: parted\n[\s\S]*Thing: Waterskin\nCharacter: Jason/);
  assert.equal(model.requests.length, 1, "and the narrator was not sent back");
  assert.equal(notes().length, 0);
  // Kept by the other, it leaves the pack as before.
  fresh();
  const kept = `She drinks deep, wipes her mouth, and slings your waterskin over her own shoulder without a word of thanks.${LONG}`;
  const gone = { ...skin, quote: "slings your waterskin over her own shoulder" };
  model.script([reply({ text: kept })]);
  model.items([[gone], [gone]]);
  model.looks([true]);
  await model.turn(world, "I hand her my waterskin and tell her to keep it.", jason.id, jason.userId);
  assert.equal(pack("Waterskin"), 0);
});

await test("Gear set down and kept, read as lost, sends the narrator nowhere once the second look says it is still theirs.", async () => {
  fresh();
  const laid = `The fighter's sword and his waterskin go across the threshold, laid by the door where the lamp can see them.${LONG}`;
  const lost = (item) => ({ kind: "item", who: jason.id, change: "loses", item, said: false, quote: "The fighter's sword and his waterskin go across the threshold" });
  model.script([reply({ text: laid })]);
  model.items([[lost("i1"), lost("i3")], [lost("i1"), lost("i3")]]);
  model.looks([false, false]);
  const message = await model.turn(world, "I set my things down by the door and sit.", jason.id, jason.userId);
  assert.equal(model.requests.length, 1, "one narrator call: no correction round");
  assert.ok(!asked().some((text) => /no tool moved this turn/.test(text)));
  assert.match(message?.content ?? "", /go across the threshold/);
  assert.equal(pack("Longsword"), 1);
  assert.equal(pack("Waterskin"), 1);
  assert.equal(notes().length, 0);
});

await test("Coin told above what the call paid sends the narrator back with both amounts (the run's thirty-eight gold for 28), and the moment is told again with the amount that moved.", async () => {
  fresh();
  const purse = (amount) => `Behind one of the drowned shelves Jason finds a hidden compartment. Inside it: a purse of coins, ${amount} gold pieces, still dry. He just pockets it.${LONG}`;
  const gain = (item) => ({ kind: "item", who: jason.id, change: "gains", item, said: false, quote: "He just pockets it" });
  model.script([
    reply({ calls: [call("modify_gold", { characterId: jason.id, delta: 28, reason: "A purse wedged behind the pulped ledgers" })] }),
    reply({ text: purse("thirty-eight") }),
    reply({ text: purse("twenty-eight") }),
  ]);
  model.items([[gain("38 gp")], [gain("28 gp")], [gain("28 gp")]]);
  const message = await model.turn(world, "I feel along the drowned shelves for hidden compartments.", jason.id, jason.userId);
  const sentBack = asked().find((text) => /no tool moved this turn/.test(text)) ?? "";
  assert.match(sentBack, /Jason gains 38 gp, and the calls of this turn moved 28 gp/);
  assert.match(message?.content ?? "", /twenty-eight gold pieces/);
  assert.equal(world.sheet(jason.id).gold, 40, "paid once: twelve and the twenty-eight");
  assert.equal(notes().length, 0);
  // The call's answer says what moved, in the words to tell it by.
  const answers = model.requests.flatMap((request) => request.messages).filter((entry) => entry.role === "tool").map((entry) => String(entry.content));
  assert.ok(answers.some((text) => /"moved":"\+28 gp"/.test(text)), answers.join(" | ").slice(0, 300));
});

await test("The same find is not paid twice: a second gain that names what the last one named is asked about once, and another sum from another source goes through with additional (the run's purse counted and paid again).", async () => {
  fresh();
  const pay = (args) => call("modify_gold", { characterId: jason.id, ...args });
  model.script([reply({ calls: [pay({ delta: 28, reason: "Coins from a hidden compartment behind the drowned shelves" })] }), reply({ text: `A shallow slot behind the shelf gives up a dry purse.${LONG}` })]);
  model.items([[], []]);
  await model.turn(world, "I feel along the drowned shelves for hidden compartments.", jason.id, jason.userId);
  assert.equal(world.sheet(jason.id).gold, 40);
  const again = pay({ coins: "+6 pp", reason: "The hidden compartment behind the drowned shelves: six platinum pieces, somebody's savings for a way out" });
  model.script([reply({ calls: [again] }), reply({ text: `Jason counts the coins properly this time and keeps an eye on the stairs.${LONG}` })]);
  model.items([[], []]);
  await model.turn(world, "\"Six platinum. Somebody down here was saving up to leave.\" I count it properly this time and keep an eye on the stairs.", jason.id, jason.userId);
  assert.equal(world.sheet(jason.id).gold, 40, "counting a purse pays nothing");
  const refusal = model.requests.flatMap((request) => request.messages).filter((entry) => entry.role === "tool").map((entry) => String(entry.content)).find((text) => /already paid for this/.test(text)) ?? "";
  assert.match(refusal, /28 gp/);
  assert.match(refusal, /additional true/);
  // Must not trip: another find, and a second sum the GM says is one.
  model.script([reply({ calls: [pay({ delta: 5, reason: "The ferryman pays for the crossing guard duty" })] }), reply({ text: `The ferryman counts five gold into Jason's palm at the far bank.${LONG}` })]);
  model.items([[], []]);
  await model.turn(world, "I hold out my hand for the fare we agreed.", jason.id, jason.userId);
  assert.equal(world.sheet(jason.id).gold, 45);
  model.script([reply({ calls: [pay({ delta: 3, reason: "More coins loose in the hidden compartment behind the drowned shelves", additional: true })] }), reply({ text: `Three more coins had slipped behind the slot's back board, and Jason works them free.${LONG}` })]);
  model.items([[], []]);
  await model.turn(world, "I reach right to the back of the compartment in case anything slid down.", jason.id, jason.userId);
  assert.equal(world.sheet(jason.id).gold, 48);
});

await test("With the table's outcome check off nothing is read, and nothing moves.", async () => {
  fresh();
  const off = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
  model.pointAt(off);
  const hero = off.addHero({ name: "Jason", class: "fighter", level: 3, maxHp: 30, equipment: [{ name: "Rations (1 day)", qty: 10 }] });
  model.script([reply({ text: takes(3) })]);
  model.items([[{ kind: "item", who: hero.id, change: "gives", item: "Rations (1 day)", said: true, quote: GIVEN }]]);
  await model.turn(off, "I hand her one of my rations.", hero.id, hero.userId);
  assert.equal(off.sheet(hero.id).equipment.find((item) => item.name === "Rations (1 day)")?.qty, 10);
  assert.equal(model.itemRequests.length, 0, "no read is made");
  model.pointAt(world);
});

await test("In a fight the exchange is read only when a player's own words name something they carry that is no weapon; a potion they drink in prose alone is drunk.", async () => {
  fresh();
  world.patch(jason.id, { currentHp: 12, equipment: [...world.sheet(jason.id).equipment, { name: "Potion of Healing", qty: 2 }] });
  const kit = await combatKit(world);
  await kit.fight(1);
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { maxHp: 200, currentHp: 200 });
  kit.place(jason.id, 2, 2);
  kit.place(goblin.id, 6, 2);
  kit.giveTurn(jason.id);
  // A swing names a weapon: nothing is read, whatever the prose says.
  model.script([reply({ text: `Jason sets his feet and watches the goblin circle, blade low.${LONG}` })]);
  model.items([[{ kind: "item", who: jason.id, change: "gives", item: "Longsword", said: true, quote: "blade low" }]]);
  await model.turn(world, "I ready my longsword and wait for it to come to me.", jason.id, jason.userId);
  assert.equal(model.itemRequests.length, 0, "no read for a line about a weapon");
  assert.equal(pack("Longsword"), 1);
  // A potion named in their words is read, and drunk through use_item: the pack and the hit points both show it.
  const drunk = { kind: "item", who: jason.id, change: "uses", item: "Potion of Healing", said: true, quote: "drains the vial in one swallow" };
  model.script([reply({ text: `Jason pulls the cork with his teeth and drains the vial in one swallow, warmth spreading through his chest.${LONG}` })]);
  model.items([[drunk], [drunk]]);
  await model.turn(world, "I drink one of my Potions of Healing.", jason.id, jason.userId);
  assert.ok(model.itemRequests.length >= 1, "the exchange was read");
  assert.equal(pack("Potion of Healing"), 1, "one potion drunk");
  assert.ok(world.sheet(jason.id).currentHp > 12, `healed (${world.sheet(jason.id).currentHp})`);
  // A story item the narration names is read too, whatever the player wrote
  // (the run's relic that sank into an altar and stayed in the pack); told
  // as used up, it is the narrator's to take.
  world.patch(jason.id, { equipment: [...world.sheet(jason.id).equipment, { name: "tide-relic", qty: 1 }] });
  kit.giveTurn(jason.id);
  const sunk = { kind: "item", who: jason.id, change: "loses", item: "tide-relic", said: false, quote: "the tide-relic sinks into the mark like a key into a lock, and the mark drinks it" };
  const sinks = `The word lands, and the tide-relic sinks into the mark like a key into a lock, and the mark drinks it.${LONG}`;
  model.script([reply({ text: sinks }), reply({ calls: [call("remove_item", { characterId: jason.id, item: "tide-relic", reason: "the mark drinks it" })] }), reply({ text: sinks.replace("drinks", "swallows") })]);
  model.items([[sunk], [sunk], [sunk]]);
  model.looks([true]);
  await model.turn(world, "I hold my ground beside the altar and shout the last line.", jason.id, jason.userId);
  assert.ok(model.itemRequests.some((request) => JSON.stringify(request).includes("the tide-relic sinks into the mark")), "a fight's narration that names a carried story item is read");
  assert.equal(pack("tide-relic"), 0, "and the relic is out of the pack");
  await kit.endFight();
});

// Audit of 2026-12-06, A9: in a fight the read ran only when the player's
// words held every stem of the line's name, so "I drink my potion" beside a
// Potion of Healing was never read, and the potion told as drunk stayed in
// the pack.
await test("In a fight a potion, a scroll or food is read on the head word of its name alone, and in the table's own name for it; a weapon or a rope still needs its whole name.", async () => {
  for (const said of ["I drink my potion.", "I quaff the potion and keep fighting.", "I drink a health potion.", "I drink my healing potion."]) {
    assert.equal(logic.wordsNameHead(said, "Potion of Healing", "english"), true, said);
  }
  assert.equal(logic.wordsNameHead("I read the scroll at the ogre.", "Spell Scroll (Identify)", "english"), true);
  assert.equal(logic.wordsNameHead("I cast a spell at the ogre.", "Spell Scroll (Identify)", "english"), false, "the kind is the head word, not the word before it");
  assert.equal(logic.wordsNameHead("I wolf down a ration.", "Rations (1 day)", "english"), true);
  assert.equal(logic.wordsNameHead("Je bois ma potion.", "Potion de guérison", "french"), true);
  assert.equal(logic.wordsNameHead("I heal myself.", "Potion of Healing", "english"), false);
  assert.equal(logic.isUsedUp({ name: "Potion of Healing" }) && logic.isUsedUp({ name: "Spell Scroll" }) && logic.isUsedUp({ name: "Rations (1 day)" }), true);
  assert.equal(logic.isUsedUp({ name: "Rope, hempen (50 feet)" }) || logic.isUsedUp({ name: "Longsword" }), false);

  fresh();
  await import("../src/lib/i18n/fr-catalog.ts");
  const { itemsReadable } = await import("../src/lib/dm/item-claims.ts");
  world.patch(jason.id, { currentHp: 12, equipment: [...world.sheet(jason.id).equipment, { name: "Potion of Healing", qty: 2 }, { name: "Rope, hempen (50 feet)", qty: 1 }] });
  const kit = await combatKit(world);
  await kit.fight(1);
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { maxHp: 200, currentHp: 200 });
  kit.place(jason.id, 2, 2);
  kit.place(goblin.id, 6, 2);
  kit.giveTurn(jason.id);
  const opens = (text, tableLanguage = "english") => {
    const campaign = world.campaign();
    return itemsReadable({ ...campaign, gameSettings: { ...campaign.gameSettings, tableLanguage } }, [world.sheet(jason.id)], [{ characterId: jason.id, name: "Jason", text }]);
  };
  assert.equal(opens("I grab the rope and hold on."), false, "a rope is no consumable: its whole name, as before");
  assert.equal(opens("I swing my sword at it."), false);
  assert.equal(opens("I drink my potion."), true);
  assert.equal(opens("Je bois ma potion de guérison.", "french"), true, "the catalog's own name for the line");
  assert.equal(opens("Je bois ma potion.", "french"), true);
  assert.equal(opens("J'attaque le gobelin.", "french"), false);
  // The whole turn: read, and drunk through use_item.
  const drunk = { kind: "item", who: jason.id, change: "uses", item: "Potion of Healing", said: true, quote: "tips the red draught back" };
  model.script([reply({ text: `Jason thumbs the stopper loose and tips the red draught back, and the cut along his ribs knits shut as the goblin circles.${LONG}` })]);
  model.items([[drunk], [drunk]]);
  await model.turn(world, "I drink my potion.", jason.id, jason.userId);
  assert.ok(model.itemRequests.length >= 1, "the exchange was read");
  assert.equal(pack("Potion of Healing"), 1, "one potion drunk");
  assert.ok(world.sheet(jason.id).currentHp > 12, `healed (${world.sheet(jason.id).currentHp})`);
  await kit.endFight();
});

await test("A connected agent program's narration is read the same way and told what it moved, never done for it.", async () => {
  fresh();
  const { readAgentNarration } = await import("../src/lib/dm/agent-turn.ts");
  const campaigns = await import("../src/lib/db/campaigns.ts");
  const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
  insertCampaignMessage({ campaignId: world.campaignId, seq: campaigns.allocateSeq(world.campaignId), authorType: "player", userId: jason.userId, characterId: jason.id, content: "I hand her one of my rations." });
  model.items([[given("Mira takes the ration")]]);
  const told = await readAgentNarration(campaigns.getCampaignById(world.campaignId), `Mira takes the ration and tucks it beneath her furs.${LONG}`);
  assert.equal(told.problem, null, "the narration stands");
  assert.equal(pack("Rations (1 day)"), 10, "the program is the GM: nothing is taken for it");
  assert.equal(notes().length, 1);
  // The note is stored whole: its quote gives way first when the tool's
  // name leaves no room (play-test 2026-12-19, a note cut mid-list).
  assert.match(notes()[0].fact, /Jason hands over Rations \(1 day\).* make it real now with remove_item .*leave it\.$/);
});

// ---- a hand-off sent beside the roll that decides it (issue 1165) ----

const rolls = await import("../src/lib/dm/roll-decides-logic.ts");
const { stems } = await import("../src/lib/language/language.ts");

await test("A thing or coin sent in the same reply as a check, a social roll or a charming beat is held; beside a deed, an attack or nothing it runs.", () => {
  const held = (calls) => [...rolls.handOffsBesideRolls(calls).keys()];
  const remove = { name: "remove_item", args: { item: "roher Stahlblock" } };
  const gift = { name: "relationship_beat", args: { beat: "gift", subject: "Bram Quill" } };
  assert.deepEqual(held([gift, remove]), [1], "the issue's reply: the gift's Persuasion roll decides it");
  assert.deepEqual(held([remove, gift]), [0], "sent first, it is still sent before the result");
  const roll = { name: "request_roll", args: { kind: "skill_check", skill: "sleight_of_hand" } };
  assert.deepEqual(
    held([roll, { name: "grant_item", args: { items: [{ item: "Silver key" }] } }, { name: "modify_gold", args: { coins: "-5 gp" } }, { name: "handle_item", args: { action: "hand", item: "Rope" } }, { name: "purchase", args: { action: "buy", item: "Rope" } }]),
    [1, 2, 3, 4],
  );
  // What no roll turns down runs: a dagger thrown, a potion drunk, a deed that simply counts.
  assert.deepEqual(held([roll, { name: "handle_item", args: { action: "drop", item: "Dagger" } }, { name: "use_item", args: { item: "Potion of Healing" } }]), []);
  assert.deepEqual(held([{ name: "relationship_beat", args: { beat: "helped" } }, remove]), [], "a deed rolls nothing");
  assert.deepEqual(held([{ name: "pc_attack", args: {} }, remove]), []);
  assert.deepEqual(held([remove]), []);
  const [{ answer: error }] = rolls.handOffsBesideRolls([gift, remove]).values();
  assert.equal(error.retry, true);
  assert.match(error.error, /^Nothing changed: remove_item was sent in the same reply as relationship_beat, whose result decides whether this happens/);
});

await test("A hand-off waits for its own hero's roll, and for a social roll with the person it names; another hero's shopping does not wait.", () => {
  const held = (calls) => [...rolls.handOffsBesideRolls(calls).entries()].map(([at, entry]) => [at, entry.rolls]);
  const asks = { name: "request_roll", args: { kind: "skill_check", skill: "persuasion", characterId: "sarnivax" } };
  const buys = (characterId) => ({ name: "purchase", args: { characterId, action: "buy", items: [{ item: "Potion of Healing" }], shop: "The Salt-Market Apothecary" } });
  assert.deepEqual(held([asks, buys("wren")]), [], "the run's reply: Wren's potion");
  assert.deepEqual(held([asks, buys("sarnivax")]), [[1, [0]]]);
  assert.deepEqual(held([asks, { name: "handle_item", args: { action: "hand", characterId: "wren", to: "Sarnivax", item: "Rope" } }]), [[1, [0]]], "handed to the one who rolls");
  // Ode wins the quartermaster round, and he hands the key to Wren.
  const talks = { name: "social_check", args: { characterId: "ode", npc: "Bram Quill", approach: "persuade" } };
  const key = (reason) => ({ name: "grant_item", args: { characterId: "wren", items: [{ item: "Iron key" }], reason } });
  assert.deepEqual(held([talks, key("Bram Quill hands Wren the gate key")]), [[1, [0]]]);
  assert.deepEqual(held([talks, key("found under the mat")]), []);
});

// The epic run of 2027-01-01, #41: the calls as they were sent.
await test("A thing or coin waits only for a roll about it: not for Insight on the man who held it, a search of something else, or a stranger's first greeting.", () => {
  // Read as the turn reads them: a hero's own name is no word in common.
  const about = (text) => stems(text, "english").filter((stem) => stem !== "vesper");
  const held = (calls) => [...rolls.handOffsBesideRolls(calls, { about }).entries()].map(([at, entry]) => [at, entry.rolls]);
  const key = { name: "handle_item", args: { action: "pick_up", item: "blackened key", characterId: "vesper", reason: "Vesper takes the old key off the surrendered man's palm." } };
  const check = (skill, reason) => ({ name: "request_roll", args: { kind: "skill_check", skill, characterId: "vesper", difficulty: "moderate", reason } });
  assert.deepEqual(held([check("insight", "Vesper reads whether Mattis is telling the truth about the sealed channel"), key]), [], "what she reads in him moves no key");
  assert.deepEqual(held([check("sleight_of_hand", "Vesper palms something while he talks"), key]), [[1, [0]]], "lifted by sleight of hand, it turns on the roll");
  const share = (characterId) => ({ name: "modify_gold", args: { characterId, delta: 3, reason: "Vesper's share of the coin found on the fallen" } });
  const coat = check("investigation", "Vesper searches the oilskin agent's coat, the captain's cabin, and opens locked and sealed things aboard the Grey Passage");
  assert.deepEqual(held([coat, share("vesper")]), [], "coin already counted out does not hang on the coat");
  assert.deepEqual(held([coat, { name: "grant_item", args: { characterId: "vesper", items: [{ item: "sealed orders" }], reason: "sewn into the agent's coat" } }]), [[1, [0]]], "what the coat hides does");
  const greets = { name: "npc_reaction", args: { name: "The ferryman" } };
  assert.deepEqual(held([greets, share("hedda"), share("fen"), share("vesper"), share("jory")]), []);
  assert.deepEqual(held([{ name: "request_roll", args: { kind: "custom", expression: "1d100", reason: "which ship is in", characterId: "vesper" } }, share("vesper")]), [], "a bare die decides nothing on record");
});

// ---- a coin move sent beside a purchase (issue 1317) ----

await test("A coin move sent in the same reply as a purchase for the same character is refused; for someone else it runs.", () => {
  const held = (calls) => [...logic.coinBesidePurchases(calls).keys()];
  // The live run's reply: the coin first, the purchase the forge refused after.
  const pay = { name: "modify_gold", args: { characterId: "kara-id", delta: -5, coins: "5 gp" } };
  const buy = { name: "purchase", args: { characterId: "kara-id", action: "buy", items: [{ item: "Silverleaf wrap", qty: 2 }], shop: "Hilda's Forge" } };
  assert.deepEqual(held([pay, buy]), [0]);
  assert.deepEqual(held([buy, pay]), [1], "sent after, it would pay twice");
  assert.deepEqual(held([{ ...pay, args: { ...pay.args, characterId: "Kara" } }, { ...buy, args: { ...buy.args, characterId: " kara" } }]), [0], "by name as by id");
  assert.deepEqual(held([{ ...pay, args: { ...pay.args, characterId: "brom-id" } }, buy]), [], "another character's coin");
  assert.deepEqual(held([pay]), []);
  assert.deepEqual(held([pay, { name: "grant_item", args: { characterId: "kara-id", item: "Rope" } }]), [], "a grant is not a purchase");
  const [error] = logic.coinBesidePurchases([pay, buy]).values();
  assert.equal(error.refused, "rules");
  assert.match(error.error, /^Nothing changed: the purchase in this same reply moves this character's coin itself/);
  assert.match(error.error, /never pay with modify_gold/);
});

{
  const npcs = await import("../src/lib/db/npcs.ts");
  await world.invoke("set_npc", { name: "Bram Quill", gender: "Male", location: "the forge" });
  const BLOCK = "roher Stahlblock";
  const withBlock = () => {
    fresh();
    world.patch(jason.id, { equipment: [...world.sheet(jason.id).equipment, { name: BLOCK, qty: 1 }] });
  };
  const offer = [call("relationship_beat", { characterId: jason.id, subject: "Bram Quill", beat: "gift", note: "Jason gives Bram a block of raw steel." }), call("remove_item", { characterId: jason.id, item: BLOCK })];
  const results = () =>
    model.requests
      .flatMap((request) => request.messages)
      .filter((message) => message.role === "tool")
      .map((message) => String(message.content));

  await test("Issue 1165: a gift sent beside its failed Persuasion roll stays in the pack, and the prose written before the dice never reaches the table.", async () => {
    withBlock();
    assert.ok(npcs.getNpcByName(world.campaignId, "Bram Quill"));
    world.dice(1);
    model.script([
      reply({ text: `Bram beams and takes the block gladly.${LONG}`, calls: offer }),
      reply({ text: `Bram turns the block over once and pushes it back across the anvil. "I've no need of it."${LONG}` }),
    ]);
    model.items([[], []]);
    const message = await model.turn(world, "I give Bram my raw steel block as a token of respect.", jason.id, jason.userId);
    world.clearDice();
    assert.equal(pack(BLOCK), 1, "the block is still carried");
    assert.ok(results().some((text) => /Nothing changed: remove_item was sent in the same reply as relationship_beat/.test(text)), results().join("\n").slice(0, 1200));
    assert.match(message?.content ?? "", /pushes it back across the anvil/);
    assert.doesNotMatch(message?.content ?? "", /takes the block gladly/, "the guess beside the roll was withheld");
  });

  await test("A gift the roll lands is taken once the narrator sends remove_item after the result, or, told without it, from the player's own words.", async () => {
    withBlock();
    world.dice(20);
    model.script([reply({ calls: offer }), reply({ calls: [call("remove_item", { characterId: jason.id, item: BLOCK })] }), reply({ text: `Bram weighs the block in one hand and nods, setting it by the forge.${LONG}` })]);
    model.items([[], []]);
    await model.turn(world, "I give Bram my raw steel block as a token of respect.", jason.id, jason.userId);
    world.clearDice();
    assert.equal(pack(BLOCK), 0, "taken after the result");

    withBlock();
    world.dice(20);
    const taken = { kind: "item", who: jason.id, change: "gives", item: BLOCK, said: true, quote: "slides it onto the shelf above his bellows" };
    // (Told in words of its own: a passage that repeats an earlier one is sent back for that alone.)
    model.script([reply({ calls: offer }), reply({ text: `Bram grunts his thanks and slides it onto the shelf above his bellows.${LONG}` })]);
    model.items([[taken], [taken]]);
    await model.turn(world, "I give Bram my raw steel block as a token of respect.", jason.id, jason.userId);
    world.clearDice();
    assert.equal(pack(BLOCK), 0, "the player gave it and the story took it: the engine records it");
  });
}

model.close();
await finish();

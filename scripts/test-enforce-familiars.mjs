// A familiar is what its caster made it, by the name its caster gave it
// (arc run 2026-12-28: G16, G20, G23, G25, G71, G162).
//
// SRD 5.1, Find Familiar: "a celestial, fey, or fiend (your choice)", "A
// familiar can't attack"; Pact of the Chain: "when you take the Attack
// action, you can forgo one of your own attacks to allow your familiar to
// make one attack of its own with its reaction."
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-familiars");
const { buildPet } = await import("../src/lib/dm/pet-build.ts");
const { familiarCatalogue, repairedPets } = await import("../src/lib/srd/familiar-forms.ts");
const { summonPick, summonIntent } = await import("../src/lib/battlemap/hand-summon.ts");

const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { getMounts, setMount } = await import("../src/lib/db/mounts.ts");
const { board, holdTurn, tokenOf } = await import("./lib/enforce-zones.mjs");
const nameRoute = await import("../src/app/api/campaigns/[campaignId]/sheet/pet/route.ts");
const { mintSession } = await import("../src/lib/auth.ts");

const ODE = {
  name: "Ode", class: "warlock", level: 5, maxHp: 30, gold: 100,
  spellcasting: { ability: "cha", slots: { 3: { max: 2, used: 0 } }, known: ["Find Familiar"], prepared: [], cantrips: [] },
};
// The boon is a feature of the class, which a hero is not made with.
const chained = (world, id) => { world.patch(id, { features: [{ name: "Pact Boon: Pact of the Chain", source: "class" }] }); return world.sheet(id); };
const warlock = async () => { const world = await openWorld(); return { world, ode: chained(world, world.addHero(ODE).id) }; };

await test("With no kind named a familiar is what its form is: an imp or a quasit a fiend, a sprite fey, any other a celestial; the caster's word still decides.", async () => {
  const { world, ode } = await warlock();
  const kindOf = (form, creatureType) => buildPet(ode, { kind: "familiar", form, creatureType }).creatureType;
  assert.deepEqual(["Imp", "Quasit", "Sprite", "Pseudodragon", "Owl"].map((form) => kindOf(form)), ["fiend", "fiend", "fey", "celestial", "celestial"]);
  assert.equal(kindOf("Imp", "celestial"), "celestial");
  world.close();
});

await test("The Hand's card starts an imp on fiend and an owl on celestial, and sends the kind picked.", () => {
  const { choice, summon } = summonPick(familiarCatalogue(), 1);
  const card = { summon, choice };
  assert.equal(summonIntent(card, { form: "Imp" }).variant, "fiend Imp");
  assert.equal(summonIntent(card, { form: "Owl" }).variant, "celestial Owl");
  assert.equal(summonIntent(card, { form: "Imp", kind: "fey" }).variant, "fey Imp");
});

await test("Cast through cast_buff the imp is a fiend, and nothing the GM reads says it cannot attack.", async () => {
  const { world, ode } = await warlock();
  const out = await world.invoke("cast_buff", { characterId: ode.id, spell: "Find Familiar", variant: "imp", ritual: true });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.pet, /a fiend/);
  assert.doesNotMatch(JSON.stringify(out.result), /cannot attack/);
  assert.match(world.sheet(ode.id).pets[0].notes, /attacks with its reaction, for one attack its owner's Attack action forgoes/);
  world.close();
});

await test("An owl still cannot attack, and an imp bound before this reads its note right.", async () => {
  const { world, ode } = await warlock();
  const owl = buildPet(ode, { kind: "familiar", form: "Owl" });
  assert.match(owl.notes, /cannot attack/);
  const imp = buildPet(ode, { kind: "familiar", form: "Imp" });
  const old = { ...imp, notes: imp.notes.replace(/It acts on its own.*$/, "A familiar acts on its own but cannot attack; the owner can see through its senses as an action.") };
  assert.notEqual(old.notes, imp.notes);
  assert.equal(repairedPets([old])[0].notes, imp.notes);
  assert.ok(imp.notes.length <= 300, `${imp.notes.length} characters`);
  world.close();
});

const says = (world, sheet, content) => insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "player", userId: sheet.userId, characterId: sheet.id, content });
const withImp = (world, ode, name) => { world.patch(ode.id, { pets: [buildPet(ode, { kind: "familiar", form: "Imp", name })] }); return world.sheet(ode.id).pets[0]; };
const rename = async (world, as, body) => {
  globalThis.__odmTestToken = mintSession(as.userId).token;
  const response = await nameRoute.PATCH(new Request("http://odm.test/", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, ...(await response.json()) };
};

await test("The run's refused call goes through: the table calls Ode's one imp Ledger, so a check asked of Ledger is the imp's, and the sheet has the name from then on.", async () => {
  const { world, ode } = await warlock();
  withImp(world, ode);
  says(world, ode, "I send Ledger up over the wall to see what is on the other side.");
  const out = await world.invoke("request_roll", { kind: "skill_check", skill: "perception", petName: "Ledger", characterId: ode.id, dc: 12 });
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(ode.id).pets[0].name, "Ledger");
  world.close();
});

await test("A name nobody has said, a named pet's other name and a word for its kind rename nothing.", async () => {
  const { world, ode } = await warlock();
  withImp(world, ode);
  const ask = (petName) => world.invoke("request_roll", { kind: "skill_check", skill: "perception", petName, characterId: ode.id, dc: 12 });
  const typo = await ask("Inp");
  assert.match(typo.error, /update_sheet with petName and name/);
  says(world, ode, "My familiar flies up. Bartholomew the innkeeper waves.");
  await ask("familiar");
  assert.equal(world.sheet(ode.id).pets[0].name, "Imp");
  withImp(world, ode, "Ledger");
  assert.equal((await ask("Bartholomew")).ok, false);
  assert.equal(world.sheet(ode.id).pets[0].name, "Ledger");
  world.close();
});

await test("Named at the casting, by cast_buff and by summon_pet, and by the GM later; cast again the same spirit keeps its name.", async () => {
  const { world, ode } = await warlock();
  const cast = await world.invoke("cast_buff", { characterId: ode.id, spell: "Find Familiar", variant: "imp", name: "Ledger", ritual: true });
  assert.equal(cast.ok, true, cast.error);
  assert.equal(world.sheet(ode.id).pets[0].name, "Ledger");
  const gm = await world.invoke("update_sheet", { characterId: ode.id, petName: "Ledger", name: "Tally", reason: "Ode renames it." });
  assert.equal(gm.ok, true, gm.error);
  assert.equal(world.sheet(ode.id).pets[0].name, "Tally");
  assert.equal(world.sheet(ode.id).name, "Ode");
  const gold = world.sheet(ode.id).gold;
  const again = await world.invoke("summon_pet", { characterId: ode.id, kind: "familiar", form: "imp", name: "Ledger" });
  assert.equal(again.ok, true, again.error);
  assert.equal(world.sheet(ode.id).pets[0].name, "Ledger");
  assert.equal(world.sheet(ode.id).gold, gold, "naming it burned incense");
  const reshaped = await world.invoke("cast_buff", { characterId: ode.id, spell: "Find Familiar", variant: "quasit", ritual: true });
  assert.equal(reshaped.ok, true, reshaped.error);
  assert.deepEqual(world.sheet(ode.id).pets.map((pet) => [pet.name, pet.form]), [["Ledger", "Quasit"]]);
  world.close();
});

await test("A player names their own pet from the sheet; nobody else's, and never by a name another at the table has.", async () => {
  const { world, ode } = await warlock();
  const wren = world.addHero({ name: "Wren", class: "druid", level: 5 });
  withImp(world, ode);
  assert.deepEqual(await rename(world, ode, { creature: "Imp", name: "  Ledger " }), { status: 200, ok: true, was: "Imp", name: "Ledger" });
  assert.equal(world.sheet(ode.id).pets[0].name, "Ledger");
  assert.equal((await rename(world, wren, { characterId: ode.id, creature: "Ledger", name: "Mine" })).status, 404);
  const taken = await rename(world, ode, { creature: "Ledger", name: "Wren" });
  assert.equal(taken.status, 409);
  assert.match(taken.error, /already Wren's name/);
  world.close();
});

await test("Renamed in the middle of a turn it has struck in, the imp has still struck; a ridden drake is still ridden.", async () => {
  const { world, sheets: [ode], enemies: [foe] } = await board([ODE], { 0: { x: 5, y: 5 }, e0: { x: 6, y: 5 } }, { stats: { ac: 1, maxHp: 200 } });
  withImp(world, chained(world, ode.id));
  holdTurn(world, ode.id);
  const sting = () => world.invoke("pet_attack", { characterId: ode.id, targetEnemyId: foe.id });
  const first = await sting();
  assert.equal(first.ok, true, first.error);
  assert.equal((await rename(world, ode, { creature: "Imp", name: "Ledger" })).status, 200);
  assert.match((await sting()).error, /already attacked/);
  setMount(world.campaignId, ode.id, { ref: "pet:ledger", name: "Ledger", speed: 40, controlled: true, size: "medium" });
  await rename(world, ode, { creature: "Ledger", name: "Tally" });
  assert.equal(getMounts(world.campaignId)[ode.id].ref, "pet:tally");
  world.close();
});

const STEEDED = { name: "Sarnivax", class: "paladin", level: 6, maxHp: 60, spellcasting: { ability: "cha", slots: { 2: { max: 2, used: 0 } }, known: [], prepared: ["Find Steed"], cantrips: [] } };
async function steeded() {
  const { world, sheets: [sarn], enemies: [foe] } = await board([STEEDED], { 0: { x: 5, y: 5 }, e0: { x: 7, y: 5 } });
  const { spawnSummons } = await import("../src/lib/dm/summon-store.ts");
  const { findSummonForm } = await import("../src/lib/srd/summon-forms.ts");
  const { summonRecord } = await import("../src/lib/dm/summon-rules.ts");
  const form = findSummonForm("Warhorse");
  const [steed] = spawnSummons(world.campaign(), world.sheet(sarn.id), { form, count: 1, rounds: null, slotLevel: 2, initiative: "caster", name: "Vigil", record: summonRecord(form, { spell: "Find Steed", casterId: sarn.id, casterName: "Sarnivax", concentration: false, castId: "a" }) });
  return { world, sarn, foe, steed };
}

await test("A steed is named as it is called, and renamed in a fight its token and its place in the order go by the new name.", async () => {
  const { world, sarn, steed } = await steeded();
  assert.equal(steed.name, "Vigil");
  assert.equal((await rename(world, sarn, { creature: steed.id, name: "Vesper" })).status, 200);
  assert.equal(tokenOf(world, steed.id).name, "Vesper");
  assert.equal(world.encounter().order.find((entry) => entry.characterId === steed.id).name, "Vesper");
  const gm = await world.invoke("update_sheet", { characterId: steed.id, name: "Vigil", reason: "its name" });
  assert.equal(gm.ok, true, gm.error);
  assert.equal(tokenOf(world, steed.id).name, "Vigil");
  world.close();
});

await test("A steed that fell and vanished is told as gone: the foe's next blow is offered who still stands, and its dismissal is already done.", async () => {
  const { handleEnemyAttack } = await import("../src/lib/dm/enemy-attack.ts");
  const { dismissCompanion } = await import("../src/lib/dm/companion-dismissal.ts");
  const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
  const { listSheets } = await import("../src/lib/db/sheets.ts");
  const { saveEncounter } = await import("../src/lib/db/encounters.ts");
  const { world, foe, steed } = await steeded();
  const order = world.encounter().order;
  saveEncounter({ ...world.encounter(), turnIndex: order.findIndex((entry) => entry.enemyId === foe.id), turnBudget: null });
  // The turn's own list of characters, from before the blow that felled it.
  const sheets = listSheets(world.campaignId);
  const felled = await world.invoke("apply_damage", { characterId: steed.id, amount: 200, type: "slashing", reason: "the soldier's blade" });
  assert.equal(felled.ok, true, felled.error);
  assert.equal(world.sheet(steed.id), null);
  for (const ref of [steed.id, "Vigil"]) {
    const args = JSON.stringify({ enemyId: foe.id, targetCharacterId: ref });
    const blow = await handleEnemyAttack(world.campaign(), createDmTurn(world.campaignId, [], "human_dm"), args, sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
    assert.equal(blow.retry, true);
    assert.match(blow.error, /disappears at 0 hit points.*Vigil went/);
    assert.match(blow.error, /Use one of: Sarnivax \([^)]*\)\.$/, "the steed that is gone is offered again");
    const left = dismissCompanion(world.campaign(), JSON.stringify({ characterId: ref, reason: "Vigil fell to 0 HP" }), sheets, "ai");
    assert.equal(left.ok, true, left.error);
    assert.match(left.note, /already disappeared/);
  }
  assert.match(dismissCompanion(world.campaign(), JSON.stringify({ characterId: "Nobody" }), sheets, "ai").error, /^Unknown characterId/);
  world.close();
});

await test("A steed dismissed goes as its spell ends: its rider is set down.", async () => {
  const { world, sarn, steed } = await steeded();
  setMount(world.campaignId, sarn.id, { ref: "Warhorse", sheetId: steed.id, name: "Vigil", speed: 60, controlled: true, size: "large" });
  const out = await world.invoke("dismiss_companion", { characterId: "Vigil", reason: "sent home" });
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(steed.id), null);
  assert.equal(getMounts(world.campaignId)[sarn.id], undefined, "he still rides a steed that is gone");
  world.close();
});

finish();

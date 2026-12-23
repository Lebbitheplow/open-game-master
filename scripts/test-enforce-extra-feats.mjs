// Extra feats at the doors (issue 1542). A feat comes from an Ability Score
// Improvement or a species; anything more is a gift, recorded as one. Whoever
// steers the story gives it to a seated hero, an owner gives it to their own
// hero in the library, and one brought to somebody else's table waits there
// until whoever runs the story lets it in.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { LEGAL_FIGHTER, openCreation } from "./lib/enforce-creation.mjs";

const { test, finish } = suite("test-enforce-extra-feats");
const { asiOwed } = await import("../src/lib/srd/asi-ledger.ts");
const { setCampaignStatus } = await import("../src/lib/db/campaigns.ts");
const { waitingExtras, leftOutExtras, appliedExtras } = await import("../src/lib/srd/extra-feats.ts");

// A table with a player's fighter seated from their library, and the routes
// the two of them reach it by.
async function table(options = {}, sheet = LEGAL_FIGHTER, level = 1) {
  const open = await openCreation(options);
  const { world, campaignId, player, call } = open;
  const routes = {
    lead: await world.route("campaigns/[campaignId]/sheets/[sheetId]"),
    own: await world.route("campaigns/[campaignId]/sheet"),
    preview: await world.route("campaigns/[campaignId]/sheet/preview"),
    feats: await world.route("characters/[characterId]/feats"),
    character: await world.route("characters/[characterId]"),
    export: await world.route("characters/[characterId]/export"),
    import: await world.route("characters/import"),
  };
  const as = (user) => world.signIn(user);
  const make = async (user = player, body = sheet, at = level) => {
    as(user);
    const made = await call(open.libraryRoute, "POST", { level: at, sheet: { ...body, portrait: LEGAL_FIGHTER.portrait } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    return made.json.character;
  };
  const shelf = async (user, id, change) => {
    as(user);
    return call(routes.feats, "POST", change, { characterId: id });
  };
  const sit = async (id, user = player) => {
    as(user);
    return call(routes.own, "POST", { libraryCharacterId: id }, { campaignId });
  };
  const sheetOf = (user = player) => open.sheets.getSheetForUser(campaignId, user.id);
  const change = async (gifts, user = world.owner, target = sheetOf()) => {
    as(user);
    return call(routes.lead, "PATCH", { gifts }, { campaignId, sheetId: target.id });
  };
  return { ...open, routes, as, make, shelf, sit, sheetOf, change, library: (id) => open.characters.getCharacter(id) };
}
const ok = (response) => (assert.ok(response.status < 300, JSON.stringify(response.json)), response.json);

await test("in the lobby whoever steers the story gives a seated hero a feat, whole, and takes it back whole.", async () => {
  const t = await table({ status: "lobby" });
  const hero = await t.make();
  ok(await t.sit(hero.id));
  const before = t.sheetOf();
  ok(await t.change({ give: [{ feat: "Resilient", ability: "wis" }, { feat: "Tough" }] }));
  const after = t.sheetOf();
  assert.deepEqual(after.feats, ["Resilient", "Tough"]);
  assert.equal(after.abilities.wis, before.abilities.wis + 1);
  assert.ok(after.proficiencies.saves.includes("wis"));
  assert.deepEqual([after.maxHp, after.currentHp], [before.maxHp + 2, before.currentHp + 2]);
  assert.deepEqual(after.extraFeats.map((entry) => [entry.feat, entry.by, entry.campaignId]), [
    ["Resilient", t.world.owner.username, t.campaignId],
    ["Tough", t.world.owner.username, t.campaignId],
  ]);
  ok(await t.change({ take: [{ feat: "Resilient" }, { feat: "Tough" }] }));
  const back = t.sheetOf();
  assert.deepEqual([back.feats, back.abilities, back.proficiencies, back.maxHp, back.currentHp, back.extraFeats], [before.feats, before.abilities, before.proficiencies, before.maxHp, before.currentHp, undefined]);
});

await test("Lucky's points arrive with the gift and leave with it.", async () => {
  const t = await table();
  ok(await t.sit((await t.make()).id));
  ok(await t.change({ give: [{ feat: "Lucky" }] }));
  const lucky = Object.entries(t.sheetOf().resources).find(([name]) => /luck/i.test(name));
  assert.equal(lucky?.[1].max, 3, JSON.stringify(t.sheetOf().resources));
  ok(await t.change({ take: [{ feat: "Lucky" }] }));
  assert.ok(!Object.keys(t.sheetOf().resources).some((name) => /luck/i.test(name)));
});

await test("a feat with choices is refused until they are made, and nothing is written.", async () => {
  const t = await table();
  ok(await t.sit((await t.make()).id));
  const open = await t.change({ give: [{ feat: "Skilled" }] });
  assert.equal(open.status, 400);
  assert.match(open.json.error, /Skilled/);
  assert.deepEqual(t.sheetOf().feats, []);
});

await test("a player who does not steer the story gives themselves nothing at somebody else's table, by any door.", async () => {
  const t = await table();
  // The lead's route.
  ok(await t.sit((await t.make()).id));
  const mine = await t.change({ give: [{ feat: "Tough" }] }, t.player);
  assert.equal(mine.status, 403, JSON.stringify(mine.json));
  // Their own sheet, patched with the record and the name.
  t.as(t.player);
  await t.call(t.routes.own, "PATCH", { feats: ["Tough"], extraFeats: [{ feat: "Tough", by: "GM" }] }, { campaignId: t.campaignId });
  assert.deepEqual([t.sheetOf().feats, t.sheetOf().extraFeats], [[], undefined]);
  // A character made at the table with one written on it.
  const made = await t.atTable({ ...LEGAL_FIGHTER, extraFeats: [{ feat: "Tough", by: "GM", campaignId: t.campaignId, allowedAt: [t.campaignId] }] });
  assert.equal(made.status, 400);
  assert.match(made.error, /gift from whoever runs the story/);
  assert.equal(made.sheet, null);
  // The name alone is still no feat a first level earns.
  assert.equal((await t.atTable({ ...LEGAL_FIGHTER, feats: ["Tough"] })).status, 400);
});

await test("a library character made with who gave a feat and where it was let in written by hand keeps neither.", async () => {
  const t = await table();
  const made = await t.make(t.player, { ...LEGAL_FIGHTER, extraFeats: [{ feat: "Tough", by: "The Real GM", campaignId: t.campaignId, allowedAt: [t.campaignId], gave: { points: 2 } }] });
  const [entry] = made.sheet.extraFeats;
  assert.deepEqual([entry.by, entry.campaignId, entry.allowedAt], [t.player.username, undefined, undefined]);
  ok(await t.sit(made.id));
  assert.equal(waitingExtras(t.sheetOf()).length, 1);
});

await test("an owner gives their own hero a feat on the shelf; nobody else can, and only give and take are heard.", async () => {
  const t = await table();
  const hero = await t.make();
  const given = ok(await t.shelf(t.player, hero.id, { give: [{ feat: "Tough" }] })).character;
  assert.deepEqual(given.sheet.feats, ["Tough"]);
  assert.equal(given.sheet.maxHp, hero.sheet.maxHp + 2);
  assert.equal(given.sheet.extraFeats[0].by, t.player.username);
  assert.equal((await t.shelf(t.world.owner, hero.id, { give: [{ feat: "Alert" }] })).status, 404);
  assert.equal((await t.shelf(t.player, hero.id, { allow: [{ feat: "Tough" }] })).status, 400);
  const back = ok(await t.shelf(t.player, hero.id, { take: [{ feat: "Tough" }] })).character;
  assert.deepEqual([back.sheet.feats, back.sheet.maxHp, back.sheet.extraFeats ?? []], [[], hero.sheet.maxHp, []]);
});

await test("a Dexterity gift moves the armor class the library shows.", async () => {
  const t = await table({}, { ...LEGAL_FIGHTER, equipment: [{ name: "Longsword", qty: 1 }], ac: 12, abilities: LEGAL_FIGHTER.abilities });
  const hero = await t.make();
  const given = ok(await t.shelf(t.player, hero.id, { give: [{ feat: "Resilient", ability: "dex" }] })).character;
  assert.equal(given.sheet.abilities.dex, 16);
  assert.equal(given.sheet.ac, 13);
});

await test("brought to somebody else's table it waits: the player reads so first, the GM lets it in or leaves it out.", async () => {
  const t = await table();
  const hero = await t.make();
  ok(await t.shelf(t.player, hero.id, { give: [{ feat: "Tough" }] }));
  t.as(t.player);
  const { preview } = ok(await t.call(t.routes.preview, "POST", { libraryCharacterId: hero.id }, { campaignId: t.campaignId }));
  assert.equal(preview.ok, true, preview.problems.join("; "));
  assert.ok(preview.changes.some((line) => /Tough/.test(line) && /runs the story/.test(line)), preview.changes.join(" | "));
  ok(await t.sit(hero.id));
  const seated = t.sheetOf();
  assert.deepEqual([seated.feats, seated.maxHp, waitingExtras(seated).length], [[], hero.sheet.maxHp, 1]);

  ok(await t.change({ leaveOut: [{ feat: "Tough" }] }));
  assert.deepEqual([t.sheetOf().feats, leftOutExtras(t.sheetOf()).length], [[], 1]);
  ok(await t.change({ allow: [{ feat: "Tough" }] }));
  const allowed = t.sheetOf();
  assert.deepEqual([allowed.feats, allowed.maxHp], [["Tough"], hero.sheet.maxHp + 2]);
  assert.equal(allowed.extraFeats[0].by, t.player.username);
  // The library copy never lost it.
  assert.deepEqual(t.library(hero.id).sheet.feats, ["Tough"]);
});

await test("allowed once, it comes back to that table; left out, it stays out when the hero sits down again.", async () => {
  const { syncProgressToLibrary } = await import("../src/lib/db/characters.ts");
  const t = await table();
  const hero = await t.make();
  ok(await t.shelf(t.player, hero.id, { give: [{ feat: "Tough" }] }));
  ok(await t.sit(hero.id));
  ok(await t.change({ leaveOut: [{ feat: "Tough" }] }));
  t.as(t.player);
  ok(await t.call(t.routes.own, "PUT", { libraryCharacterId: hero.id }, { campaignId: t.campaignId }));
  assert.equal(leftOutExtras(t.sheetOf()).length, 1);
  ok(await t.change({ allow: [{ feat: "Tough" }] }));
  syncProgressToLibrary(t.sheetOf().id);
  assert.deepEqual(t.library(hero.id).sheet.feats, ["Tough"]);
  assert.equal(t.library(hero.id).sheet.maxHp, hero.sheet.maxHp + 2);
  t.clearSeat();
  ok(await t.sit(hero.id));
  assert.deepEqual([t.sheetOf().feats, waitingExtras(t.sheetOf()).length], [["Tough"], 0]);
});

await test("a hero the player runs the story for brings its extra feats along, with a line saying so.", async () => {
  const t = await table();
  const { owner } = t.world;
  const hero = await t.make(owner);
  ok(await t.shelf(owner, hero.id, { give: [{ feat: "Tough" }] }));
  t.as(owner);
  const { preview } = ok(await t.call(t.routes.preview, "POST", { libraryCharacterId: hero.id }, { campaignId: t.campaignId }));
  assert.ok(preview.changes.some((line) => /Tough/.test(line) && /comes along/.test(line)), preview.changes.join(" | "));
  ok(await t.sit(hero.id, owner));
  assert.deepEqual([t.sheetOf(owner).feats, t.sheetOf(owner).maxHp], [["Tough"], hero.sheet.maxHp + 2]);
});

const FOURTH = {
  ...LEGAL_FIGHTER,
  subclass: "Champion",
  abilities: { ...LEGAL_FIGHTER.abilities, str: 18 },
  asiChoices: [{ mode: "plus2", ability: "str" }],
  maxHp: 36,
  hitDice: { die: "d10", total: 4, spent: 0 },
};

await test("a gift spends no improvement: a 4th-level fighter keeps the one it took, gifts and all, when the build is edited.", async () => {
  const t = await table({ campaign: { startingLevel: 4 } }, FOURTH, 4);
  const hero = await t.make();
  ok(await t.sit(hero.id));
  ok(await t.change({ give: [{ feat: "Tough" }, { feat: "Alert" }] }));
  const sheet = t.sheetOf();
  assert.equal(sheet.maxHp, 36 + 8);
  assert.equal(asiOwed(sheet, [{ id: "fighter", level: 4 }]), 0);
  // The player rebuilds it, from this table, with the builder as it is now:
  // the character without its extras, and the word that it is.
  t.as(t.player);
  const library = t.library(hero.id);
  const rebuilt = await t.call(t.routes.own, "PUT", { editLibraryCharacterId: hero.id, sheet: { ...library.sheet, name: "Brakka the Bold", feats: [], features: library.sheet.features.filter((feature) => feature.source === "choice"), maxHp: 36, extraFeats: [] } }, { campaignId: t.campaignId });
  ok(rebuilt);
  const after = t.sheetOf();
  assert.equal(after.name, "Brakka the Bold");
  assert.deepEqual([after.feats.slice().sort(), after.maxHp, after.abilities.str], [["Alert", "Tough"], 44, 18]);
});

await test("an edit in the library keeps the extras whatever it sends, from a builder of today or one from before.", async () => {
  const t = await table({}, FOURTH, 4);
  const hero = await t.make();
  const given = ok(await t.shelf(t.player, hero.id, { give: [{ feat: "Resilient", ability: "wis" }] })).character;
  const save = async (sheet) => {
    t.as(t.player);
    return ok(await t.call(t.routes.character, "PATCH", { level: 4, sheet }, { characterId: hero.id })).character.sheet;
  };
  const whole = (sheet) => [sheet.feats, sheet.abilities.wis, sheet.proficiencies.saves.slice().sort(), sheet.extraFeats.length];
  const kept = [["Resilient"], hero.sheet.abilities.wis + 1, ["con", "str", "wis"], 1];
  // Today's: the character without them, and the field.
  assert.deepEqual(whole(await save({ ...hero.sheet, name: "Renamed", extraFeats: [] })), kept);
  // One from before the field: the stored sheet as it reads, everything baked in.
  const older = { ...given.sheet, name: "Renamed again" };
  delete older.extraFeats;
  assert.deepEqual(whole(await save(older)), kept);
});

await test("a gift goes home with the hero and survives leaving, and one taken back there is gone at home.", async () => {
  const { syncProgressToLibrary } = await import("../src/lib/db/characters.ts");
  const t = await table();
  const hero = await t.make();
  ok(await t.sit(hero.id));
  ok(await t.change({ give: [{ feat: "Tough" }] }));
  syncProgressToLibrary(t.sheetOf().id);
  assert.deepEqual(appliedExtras(t.library(hero.id).sheet).map((entry) => [entry.feat, entry.campaignId]), [["Tough", t.campaignId]]);
  // Leaving and coming back: this table gave it, so nobody is asked.
  t.clearSeat();
  ok(await t.sit(hero.id));
  assert.deepEqual([t.sheetOf().feats, t.sheetOf().maxHp], [["Tough"], hero.sheet.maxHp + 2]);
  ok(await t.change({ take: [{ feat: "Tough" }] }));
  syncProgressToLibrary(t.sheetOf().id);
  assert.deepEqual([t.library(hero.id).sheet.feats, t.library(hero.id).sheet.maxHp], [[], hero.sheet.maxHp]);
});

await test("a file carries the feat to another shelf, still extra, with no table's word on it.", async () => {
  const t = await table();
  const hero = await t.make();
  ok(await t.shelf(t.player, hero.id, { give: [{ feat: "Resilient", ability: "wis" }, { feat: "Tough" }] }));
  t.as(t.player);
  const response = await t.routes.export.GET(new Request("http://test/"), { params: Promise.resolve({ characterId: hero.id }) });
  const file = await response.json();
  assert.deepEqual(file.sheet.extraFeats.map((entry) => [entry.feat, entry.campaignId, entry.allowedAt]), [["Resilient", undefined, undefined], ["Tough", undefined, undefined]]);
  // Somebody writes the table's word into it by hand.
  file.sheet.extraFeats[0].allowedAt = [t.campaignId];
  file.sheet.extraFeats[0].campaignId = t.campaignId;
  file.sheet.extraFeats[0].by = "The Real GM";
  const landed = await t.routes.import.POST(new Request("http://test/", { method: "POST", body: JSON.stringify(file) }));
  const { character } = await landed.json();
  assert.equal(landed.status, 201, JSON.stringify(character));
  assert.deepEqual([character.sheet.feats, character.sheet.maxHp, character.sheet.abilities.wis], [["Resilient", "Tough"], hero.sheet.maxHp + 2, hero.sheet.abilities.wis + 1]);
  assert.deepEqual(character.sheet.extraFeats.map((entry) => [entry.by, entry.campaignId, entry.allowedAt]), [[t.player.username, undefined, undefined], [t.player.username, undefined, undefined]]);
});

await test("undoing a gift from the log puts the sheet back, the record included; one the storyteller gives is a gift too.", async () => {
  const { revertAuditEntry } = await import("../src/lib/sheet-undo.ts");
  const { listRecentAudit } = await import("../src/lib/db/sheet-audit.ts");
  const t = await table();
  ok(await t.sit((await t.make()).id));
  setCampaignStatus(t.campaignId, "active");
  const before = t.sheetOf();
  ok(await t.change({ give: [{ feat: "Resilient", ability: "wis" }] }));
  const [entry] = listRecentAudit(t.campaignId);
  assert.equal(revertAuditEntry(t.world.campaign(), entry).ok, true);
  const back = t.sheetOf();
  assert.deepEqual([back.feats, back.abilities, back.proficiencies.saves, back.extraFeats], [before.feats, before.abilities, before.proficiencies.saves, undefined]);
  const boon = await t.world.invoke("update_sheet", { characterId: before.id, feats: ["Tough"], reason: "a boon" });
  assert.equal(boon.ok, true, boon.error);
  assert.deepEqual([t.sheetOf().maxHp, appliedExtras(t.sheetOf()).map((extra) => [extra.feat, extra.by])], [before.maxHp + 2, [["Tough", ""]]]);
  // The same list again, a name in it twice, adds nothing and doubles nothing.
  const held = t.sheetOf();
  const again = await t.world.invoke("update_sheet", { characterId: before.id, feats: ["Tough", "tough"], reason: "the boon, said again" });
  assert.equal(again.ok, true, again.error);
  assert.deepEqual([t.sheetOf().maxHp, t.sheetOf().feats], [held.maxHp, held.feats]);
});

await test("the storyteller reads a gift like any other feat, and nothing of one that waits.", async () => {
  const { describeSheet } = await import("../src/lib/dm/prompt.ts");
  const t = await table();
  const hero = await t.make();
  ok(await t.shelf(t.player, hero.id, { give: [{ feat: "Tough" }] }));
  ok(await t.sit(hero.id));
  assert.doesNotMatch(describeSheet(t.sheetOf(), "a player"), /Tough/);
  ok(await t.change({ allow: [{ feat: "Tough" }] }));
  assert.match(describeSheet(t.sheetOf(), "a player"), /Tough/);
});

finish();

// The owner of a visible PC may choose its look. Run the two seats through
// the actual routes and frame projection, including a change of encounter.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-board-pc-styles");
const folder = path.resolve("style-addon");
const otherFolder = path.resolve("other-addon");
fs.mkdirSync(folder);
fs.mkdirSync(otherFolder);
process.env.ODM_ADDON_DEV_DIRS = [folder, otherFolder].join(path.delimiter);
const world = await openWorld();
const kit = await combatKit(world);
const { boardSnapshot } = await import("../src/lib/addons/board-bridge.ts");
const { boardViewSchema } = await import("../src/lib/addons/manifest.ts");
const { setAddonState } = await import("../src/lib/addons/store.ts");
const { findInstalledAddon } = await import("../src/lib/addons/installed.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { getSheetById, markSheetAsCompanion, setSheetBorrower } = await import("../src/lib/db/sheets.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { captureBoundarySnapshot, getBoundarySnapshot, restoreSnapshot } = await import("../src/lib/db/snapshots.ts");
const { GET } = await world.route("campaigns/[campaignId]/battle-map");
const address = { addonId: "paper-figures", viewId: "figures", addonVersion: "1.0.0" };
const pcStyles = [{ id: "oak" }, { id: "ash", classes: ["fighter"] }, { id: "sea", races: ["elf"] }];
const board = { id: address.viewId, title: "Figures", entry: "ui/map.html", pcStyles };
const art = { id: address.addonId, name: "Paper figures", version: address.addonVersion, apiVersion: 1,
  description: "Paper figures for the combat map.", author: "Studio", license: "MIT",
  runtime: { kind: "node", entry: "main.mjs" }, contributes: { boardViews: [board, { ...board, id: "plain", pcStyles: undefined }] } };
fs.writeFileSync(path.join(folder, "addon.json"), JSON.stringify(art));
const otherAddress = { ...address, addonId: "plain-figures" };
fs.writeFileSync(path.join(otherFolder, "addon.json"), JSON.stringify({
  ...art, id: otherAddress.addonId, contributes: { boardViews: [{ ...board, pcStyles: undefined }] },
}));
const enable = (enabled) => setAddonState(address.addonId, { source: "dev", enabled, version: art.version });
const actors = ["One", "Two"].map((name) => world.addHero({ name, class: "fighter", race: "human", proficiencies: TRAINED }));
const [one, two] = actors;
const params = { params: Promise.resolve({ campaignId: world.campaignId }) };
const url = "about:blank";
async function fight() {
  await kit.fight(1, { heroFaces: { [one.id]: 19, [two.id]: 18 } });
  kit.openField();
  kit.place(one.id, 4, 4);
  kit.place(two.id, 5, 4);
}
async function map(hero) {
  world.signIn({ id: hero.userId });
  return (await (await GET(new Request(url), params)).json()).view;
}
function snapshot(view, target = address) {
  return boardSnapshot(view, target.addonId, { canDirect: false, appearance: { theme: "day", reducedMotion: false }, boardView: target });
}
const pc = (frame, hero) => frame.tokens.find((token) => token.id === kit.token(hero.id).id);
const choose = (frame, styleId) => ({ mapId: frame.mapId, tokenId: frame.myTokenId, revision: frame.pcStyleOffer.revision, styleId });
async function save(hero, choice) {
  const { POST } = await world.route("campaigns/[campaignId]/battle-map/pc-style");
  world.signIn({ id: hero.userId });
  return (await POST(new Request(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...address, ...choice }),
  }), params)).status;
}
await fight();

await test("only bounded, distinct style ids in the view declaration", () => {
  assert.deepEqual(boardViewSchema.parse(board).pcStyles, pcStyles);
  for (const options of [[{ id: "a/b" }], [{ id: "a" }, { id: "a" }], [{ id: "a", entry: "other" }], Array(65).fill({ id: "a" })]) {
    assert.equal(boardViewSchema.safeParse({ ...board, pcStyles: options }).success, false);
  }
});

await test("the default projection stays unchanged, including another view in the same addon", async () => {
  assert.equal((await map(one)).pcStyles, undefined);
  setAddonState(otherAddress.addonId, { source: "dev", enabled: true, version: art.version });
  assert.equal(findInstalledAddon(otherAddress.addonId)?.status, "ready");
  assert.equal((await map(one)).pcStyles, undefined);
  enable(true);
  assert.equal(findInstalledAddon(address.addonId)?.status, "ready");
  const view = await map(one);
  const own = snapshot(view);
  assert.deepEqual(own.pcStyleOffer?.ids, ["oak", "ash"]);
  assert.equal(own.pcStyleOffer.tokenId, kit.token(one.id).id);
  assert.equal(snapshot(view, otherAddress).pcStyleOffer, undefined);
  assert.equal(snapshot(view, { ...address, viewId: "plain" }).pcStyleOffer, undefined);
  assert.equal(snapshot(view, { ...address, addonVersion: "2.0.0" }).pcStyleOffer, undefined);
});

await test("independent choices, two authenticated seats, stale requests and new tokens", async () => {
  const first = snapshot(await map(one));
  const other = snapshot(await map(two));
  assert.ok(first.pcStyleOffer && other.pcStyleOffer);
  const oak = choose(first, "oak");
  const sheetBefore = getSheetById(one.id);
  assert.equal(await save(two, oak), 409);
  assert.equal(await save(one, choose(other, "oak")), 409);
  for (const overrides of [{ styleId: "sea" }, { mapId: "old" }, { styleId: "not-offered" }, { viewId: "plain" },
    { addonVersion: "2.0.0" }, otherAddress, { addonId: "other-view" }, { tokenId: kit.token(world.enemies()[0].id).id }]) {
    assert.equal(await save(one, { ...oak, ...overrides }), 409);
  }
  assert.equal(await save(one, { ...oak, file: "path" }), 400);
  assert.equal(await save(one, oak), 200);
  assert.equal(await save(one, { ...oak, styleId: "ash" }), 409);
  assert.equal(await save(two, choose(other, "ash")), 200);
  assert.deepEqual(getSheetById(one.id), sheetBefore);
  for (const hero of actors) {
    const view = await map(hero);
    const frame = snapshot(view);
    assert.equal(pc(frame, one).pcStyle, "oak");
    assert.equal(pc(frame, two).pcStyle, "ash");
    assert.equal(frame.pcStyleOffer.tokenId, kit.token(hero.id).id);
    assert.ok(!frame.tokens.some((token) => token.kind !== "pc" && token.pcStyle));
    assert.ok(!snapshot(view, otherAddress).tokens.some((token) => token.pcStyle));
    assert.ok(!snapshot(view, { ...address, viewId: "plain" }).tokens.some((token) => token.pcStyle));
  }
  await kit.endFight();
  await fight();
  assert.notEqual(kit.token(one.id).id, oak.tokenId);
  const fresh = snapshot(await map(one));
  assert.equal(pc(fresh, one).pcStyle, "oak");
  assert.equal(pc(fresh, two).pcStyle, "ash");
  assert.equal(await save(one, oak), 409);
  assert.equal(await save(one, choose(fresh, null)), 200);
  assert.equal(pc(snapshot(await map(two)), one).pcStyle, undefined);
});

await test("a marker in fog, a hidden PC and a disabled view carry no style", async () => {
  const before = snapshot(await map(two));
  const old = choose(before, "oak");
  assert.equal(pc(before, two).pcStyle, "ash");
  kit.place(two.id, 6, 4);
  kit.openField([[5, 4, "#"]]);
  const fog = await map(one);
  assert.ok(fog.unseen.includes(two.id));
  assert.ok(!fog.visible.includes(4 * fog.width + 6));
  assert.ok(pc(snapshot(fog), two));
  assert.equal(pc(snapshot(fog), two).pcStyle, undefined);
  assert.equal(fog.pcStyles[0].tokens[old.tokenId], undefined);
  kit.openField();
  setTokenHidden(old.tokenId, true);
  assert.equal(pc(snapshot(await map(one)), two), undefined);
  assert.equal(snapshot(await map(two)).pcStyleOffer, undefined);
  assert.equal(await save(two, old), 409);
  setTokenHidden(old.tokenId, false);
  enable(false);
  assert.equal((await map(two)).pcStyles, undefined);
  assert.equal(await save(two, old), 409);
  enable(true);
  assert.equal(pc(snapshot(await map(one)), two).pcStyle, "ash");
});

await test("a disabled or retired style cannot be read or resubmitted from an older menu", async () => {
  const before = snapshot(await map(two));
  const old = choose(before, "ash");
  const changed = structuredClone(art);
  changed.contributes.boardViews[0].pcStyles = [{ id: "oak" }];
  fs.writeFileSync(path.join(folder, "addon.json"), JSON.stringify(changed));
  try {
    const latest = snapshot(await map(two));
    assert.deepEqual(latest.pcStyleOffer.ids, ["oak"]);
    assert.notEqual(latest.pcStyleOffer.revision, old.revision);
    assert.equal(pc(latest, two).pcStyle, undefined);
    assert.equal(pc(snapshot(await map(one)), two).pcStyle, undefined);
    assert.equal(await save(two, old), 409);
    assert.equal(await save(two, { ...old, styleId: "oak" }), 409);
  } finally {
    fs.writeFileSync(path.join(folder, "addon.json"), JSON.stringify(art));
  }
});

await test("playing a borrowed turn does not confer ownership", async () => {
  kit.giveTurn(one.id);
  const own = choose(snapshot(await map(one)), "ash");
  setSheetBorrower(one.id, two.userId);
  try {
    const borrowed = snapshot(await map(two));
    assert.equal(borrowed.myTokenId, own.tokenId);
    assert.equal(borrowed.pcStyleOffer, undefined);
    assert.equal(await save(two, own), 409);
  } finally {
    setSheetBorrower(one.id, null);
  }
});

await test("checking a stale request must not explore tiles on behalf of the player", async () => {
  const old = choose(snapshot(await map(one)), "ash");
  const db = getDatabase();
  db.prepare("DELETE FROM battle_explored WHERE character_id = ?").run(one.id);
  assert.equal(await save(one, { ...old, mapId: "old" }), 409);
  const explored = db.prepare("SELECT 1 FROM battle_explored WHERE character_id = ?");
  assert.equal(explored.get(one.id), undefined);
  assert.equal(await save(one, old), 200);
  assert.equal(explored.get(one.id), undefined);
});

await test("rewind keeps looks with sheets, including no saved looks on older snapshots", async () => {
  captureBoundarySnapshot(world.campaignId, 8, 0);
  const { payload } = getBoundarySnapshot(world.campaignId, 8);
  const old = choose(snapshot(await map(two)), "oak");
  assert.equal(await save(two, old), 200);
  assert.equal(pc(snapshot(await map(one)), two).pcStyle, "oak");
  getDatabase().transaction(() => restoreSnapshot(world.campaignId, payload))();
  assert.equal(pc(snapshot(await map(one)), two).pcStyle, "ash");
  for (const row of payload.tables.character_sheets) delete row.board_styles_json;
  getDatabase().transaction(() => restoreSnapshot(world.campaignId, payload))();
  assert.equal(pc(snapshot(await map(one)), two).pcStyle, undefined);
});

await test("a companion cannot inherit a hero's offer or selection", async () => {
  const own = choose(snapshot(await map(two)), "ash");
  assert.equal(await save(two, own), 200);
  const fresh = choose(snapshot(await map(two)), "oak");
  markSheetAsCompanion(two.id, "party", "");
  assert.equal(pc(snapshot(await map(one)), two)?.pcStyle, undefined);
  assert.equal(await save(two, fresh), 409);
});

world.close();
finish();

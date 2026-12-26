// A world pack of several lands (issue 1352): an optional climate, an
// optional list of realms, and a realm on its places and factions. A campaign
// made in such a world starts in the first realm and has the rest waiting,
// undiscovered, with the pack's places filed in each. The creator's checks
// and the bundled-pack validator catch a place filed in a realm the pack
// does not name, and a pack of one land reads exactly as before.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const packsDir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-pack-realms-"));
process.env.WORLD_PACKS_DIR = packsDir;
process.on("exit", () => fs.rmSync(packsDir, { recursive: true, force: true }));

const { test, finish } = suite("test-pack-realms");
const world = await openWorld();
const { worldPackSchema } = await import("../src/lib/worlds/types.ts");
const { packRealmProblems } = await import("../src/lib/worlds/pack-realms.ts");
const { draftFromPack, finishDraft, mergePulled, blankDraft } = await import("../src/lib/worlds/draft.ts");
const { checkDraft } = await import("../src/lib/worlds/draft-check.ts");
const { installWorldPack } = await import("../src/lib/worlds/install.ts");
const { resetWorldPackCache } = await import("../src/lib/worlds/index.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { listRealms } = await import("../src/lib/db/realms.ts");
const { listLocations } = await import("../src/lib/db/locations.ts");
const { compileToPack } = await import("../src/lib/workshop/to-pack.ts");
const { workshopBundleSchema } = await import("../src/lib/workshop/bundle.ts");

const base = {
  id: "twin_shores",
  name: "Twin Shores",
  blurb: "A mainland and the burning isles across the strait.",
  inspiredBy: "Original work",
  franchise: "Twin Shores",
  baseGenre: "high_fantasy",
  theme: "Two shores, one tide",
};
const lands = {
  ...base,
  climate: "temperate",
  realms: [
    { name: "The Mainland", kind: "continent", blurb: "Green hills and old roads." },
    { name: "The Ember Isles", kind: "island", blurb: "Black sand, warm rain.", climate: "tropical" },
  ],
  locations: [
    { name: "Port Vael", blurb: "The mainland's harbour.", realm: "The Mainland" },
    { name: "Cinder Quay", blurb: "Where the ferries land.", realm: "The Ember Isles" },
    { name: "The Old Road", blurb: "Runs everywhere and nowhere." },
  ],
  factions: [{ name: "Ash Wardens", blurb: "They keep the vents.", realm: "The Ember Isles" }],
};

await test("The pack schema reads a climate, realms and a realm on places and factions; a pack of one land reads as before.", () => {
  const parsed = worldPackSchema.safeParse(lands);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  assert.equal(parsed.data.climate, "temperate");
  assert.equal(parsed.data.realms[1].kind, "island");
  assert.equal(parsed.data.locations[1].realm, "The Ember Isles");
  assert.equal(parsed.data.factions[0].realm, "The Ember Isles");
  const plain = worldPackSchema.parse(base);
  assert.deepEqual(plain.realms, []);
  assert.equal(plain.climate, undefined);
  assert.ok(!worldPackSchema.safeParse({ ...lands, climate: "volcanic" }).success, "a climate the sky does not know is refused");
});

await test("A place or faction filed in a realm the pack does not name is a problem, in the checks and the validator.", () => {
  const stray = { ...lands, locations: [...lands.locations, { name: "Lost Keep", blurb: "", realm: "Nowhere" }] };
  assert.deepEqual(packRealmProblems(lands), []);
  assert.ok(packRealmProblems(stray).some((line) => /Lost Keep.*"Nowhere"/.test(line)));
  assert.ok(packRealmProblems({ realms: [{ name: "A" }, { name: "a" }] }).some((line) => /Two realms/.test(line)));
  const draft = draftFromPack(stray);
  assert.ok(!("error" in draft), draft.error);
  assert.ok(checkDraft(draft).problems.some((line) => /Lost Keep/.test(line)), "the creator's check names it");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-pack-validate-"));
  fs.writeFileSync(path.join(dir, "twin_shores.json"), JSON.stringify({ ...stray }));
  const run = spawnSync(process.execPath, [path.join(scriptsDir, "validate-world-packs.mjs"), dir], { encoding: "utf8" });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.match(`${run.stdout}${run.stderr}`, /Lost Keep" is filed in "Nowhere"/);
});

await test("A draft keeps the lands through the creator, and a draft of one land finishes without them.", () => {
  const draft = draftFromPack(lands);
  assert.ok(!("error" in draft), draft.error);
  const finished = finishDraft(draft);
  assert.equal(finished.climate, "temperate");
  assert.deepEqual(finished.realms.map((realm) => realm.name), ["The Mainland", "The Ember Isles"]);
  assert.equal(finished.realms[1].climate, "tropical");
  assert.equal(finished.realms[0].climate, undefined, "an empty climate is no key");
  assert.equal(finished.locations.find((place) => place.name === "Cinder Quay").realm, "The Ember Isles");
  assert.ok(!("realm" in finished.locations.find((place) => place.name === "The Old Road")), "a place in no realm carries no key");
  assert.ok(worldPackSchema.safeParse(finished).success);
  const plain = finishDraft(blankDraft());
  assert.ok(!("realms" in plain) && !("climate" in plain), "a pack of one land names no realm");
  const merged = mergePulled(blankDraft(), { realms: lands.realms, locations: lands.locations });
  assert.equal(merged.draft.realms.length, 2, "Pull from this workshop brings the lands");
  assert.equal(merged.draft.locations[1].realm, "The Ember Isles");
});

await test("A campaign made in the world starts in its first realm, with the rest undiscovered and the places filed in each.", async () => {
  const installed = await installWorldPack(lands);
  assert.ok(installed.ok, installed.error);
  resetWorldPackCache();
  const campaign = createCampaign(world.owner.id, {
    title: "Over the strait",
    description: "",
    theme: "",
    maxPlayers: 4,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { genre: "high_fantasy", worldPack: "twin_shores" },
  });
  const realms = listRealms(campaign.id);
  assert.equal(realms[0].id, "", "the first realm is the home realm");
  assert.equal(realms[0].name, "The Mainland");
  assert.equal(realms[0].kind, "continent");
  assert.equal(realms[0].climate, "temperate", "the home realm lives under the world's climate");
  const isles = realms.find((realm) => realm.name === "The Ember Isles");
  assert.ok(isles && !isles.discovered, "the isles wait undiscovered");
  assert.equal(isles.climate, "tropical");
  const places = listLocations(campaign.id);
  assert.equal(places.find((place) => place.name === "Port Vael")?.realmId, "");
  assert.equal(places.find((place) => place.name === "Cinder Quay")?.realmId, isles.id);
  assert.ok(places.every((place) => !place.visited && !place.isCurrent), "nobody has been anywhere yet");
  assert.ok(!places.some((place) => place.name === "The Old Road"), "a place in no realm stays a world hint");
  const plain = createCampaign(world.owner.id, { title: "Plain", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  assert.equal(listRealms(plain.id).length, 1);
  assert.equal(listRealms(plain.id)[0].name, "", "a table with no pack writes no realm");
});

await test("A world built on Level Up starts its campaigns with the add-on on, and an edited pack still says so.", async () => {
  const installed = await installWorldPack({ ...base, id: "twin_levels", levelUp: true });
  assert.ok(installed.ok, installed.error);
  resetWorldPackCache();
  const make = (worldPack) =>
    createCampaign(world.owner.id, { title: "x", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { genre: "high_fantasy", worldPack } });
  assert.equal(make("twin_levels").gameSettings.levelUp, true);
  assert.equal(make("twin_shores").gameSettings.levelUp, false, "a world that says nothing leaves it off");
  const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
  const { updateGameSettings, getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const off = make("twin_levels");
  updateGameSettings(off.id, { levelUp: false });
  const copy = cloneCampaign(world.owner.id, off.id);
  assert.equal(getCampaignById(copy.campaign.id).gameSettings.levelUp, false, "a copy keeps the add-on off, as its table had it");
  assert.equal(finishDraft(draftFromPack(worldPackSchema.parse({ ...base, levelUp: true }))).levelUp, true);
  assert.equal("levelUp" in finishDraft(draftFromPack(worldPackSchema.parse(base))), false);
});

await test("A workshop of several lands compiles into a pack draft that names them, home first.", () => {
  const bundle = workshopBundleSchema.parse({
    kind: "odm.workshop",
    version: 1,
    manifest: { name: "Twin Shores", blurb: "Two lands.", inspiredBy: "Original work" },
    locations: [
      { name: "Port Vael", realm: "" },
      { name: "Cinder Quay", realm: "r_isles01" },
    ],
    factions: [{ name: "Ash Wardens", realms: ["r_isles01"] }],
    realms: [
      { ref: "", name: "The Mainland", kind: "continent" },
      { ref: "r_isles01", name: "The Ember Isles", kind: "island", climate: "tropical", flavor: "Black sand." },
    ],
  });
  const { draft } = compileToPack(bundle);
  assert.deepEqual(draft.realms.map((realm) => [realm.name, realm.kind]), [["The Mainland", "continent"], ["The Ember Isles", "island"]]);
  assert.equal(draft.realms[1].climate, "tropical");
  assert.equal(draft.locations.find((place) => place.name === "Cinder Quay").realm, "The Ember Isles");
  assert.equal(draft.locations.find((place) => place.name === "Port Vael").realm, "The Mainland");
  assert.equal(draft.factions[0].realm, "The Ember Isles");
  const single = compileToPack(workshopBundleSchema.parse({ ...bundle, realms: [] })).draft;
  assert.ok(!("realms" in single), "a workshop of one land names no realm");
  assert.ok(!("realm" in single.locations[0]));
});

finish();

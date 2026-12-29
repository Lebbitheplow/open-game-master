// A faction's usual company, kept and used (issue 1500, part 2): a faction
// or a culture lists whom it brings to a fight, by the creature's own ref;
// a god and every other entry keep none; a creature this table cannot field
// is refused; a prepared fight is filled from the list, sized to the party,
// with its leader named; and the list travels in a workshop bundle and
// lands on the creatures that arrived with it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-world-company");
const { createWorldEntity, updateWorldEntity, worldView, getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
const { GOD_TYPE_ID } = await import("../src/lib/worldforge/model.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");
const { jobFromStats } = await import("../src/lib/workshop/company-logic.ts");
const { expandRoster, parseRoster, checkRoster, normalizeTemplateExtras, jobFor } = await import("../src/lib/dm/encounter-template-logic.ts");
const { COMPANY_JOBS } = await import("../src/lib/worldforge/company.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { partyLevelsFor } = await import("../src/lib/dm/party-budget.ts");

const world = await openWorld();
const author = world.addUser("quartermaster");
const stranger = world.addUser("stranger");
const shop = createWorkshop(author.id, { title: "Marching world" }).id;
const spear = createHomebrewMonster(author.id, draftFromCr("Reed Spear", 0.25), "Holds the ford.");
const slinger = createHomebrewMonster(author.id, draftFromCr("Reed Slinger", 0.25), "Stays on the far bank.");
const warden = createHomebrewMonster(author.id, draftFromCr("Ford Warden", 2), "Gives the orders.");
const strangers = createHomebrewMonster(stranger.id, draftFromCr("Someone Else's Ooze", 1), "");
const ref = (monster) => `homebrew:${monster.id}`;
const entity = (entryRef, at = shop) => worldView(at).entities.find((entry) => entry.ref === entryRef);
const made = (input) => {
  const out = createWorldEntity(shop, input);
  assert.ok(out.entity, out.error);
  return out.entity;
};
const clan = made({ typeId: "t_faction", name: "The Reed Clan", tagline: "They hold the river crossings." });
const company = [
  { ref: ref(spear), size: "many" },
  { ref: ref(slinger), job: "ranged", size: "few" },
  { ref: ref(warden), job: "leader", size: "one" },
];

const route = await world.route("campaigns/[campaignId]/dm/encounter-templates/company");
const call = async (method, body, as = author) => {
  world.signIn({ id: as.id });
  const response = await route[method](new Request("http://test/", { method, ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ campaignId: shop }) });
  return { status: response.status, json: await response.json().catch(() => ({})) };
};

await test("An entry with no company keeps no such key, and no table is offered a faction to fill from.", async () => {
  assert.ok(!("company" in entity(clan.ref).entry), "a faction nobody gave a company gained one");
  assert.deepEqual(entity(clan.ref).company, []);
  const listed = await call("GET");
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.sources, []);
});

await test("A faction lists whom it brings: each creature found, with the job its author gave it or its stat block's.", () => {
  const saved = updateWorldEntity(shop, clan.ref, { company });
  assert.ok(saved.entity, saved.error);
  assert.deepEqual(entity(clan.ref).entry.company, company);
  const setting = getCampaignById(shop).gameSettings;
  const guess = jobFromStats(resolveMonster(ref(spear), setting, { userIds: [author.id] }).stats);
  assert.deepEqual(
    entity(clan.ref).company.map((row) => [row.name, row.found, row.job, row.authored, row.size]),
    [
      ["Reed Spear", true, guess, false, "many"],
      ["Reed Slinger", true, "ranged", true, "few"],
      ["Ford Warden", true, "leader", true, "one"],
    ],
  );
  assert.equal(entity(clan.ref).company[1].guess, jobFromStats(resolveMonster(ref(slinger), setting, { userIds: [author.id] }).stats), "the picker lost what the stat block says");
  assert.equal(entity(clan.ref).company[0].cr, "1/4");
});

await test("A creature this table cannot field is refused, and nothing else is written.", () => {
  const refused = updateWorldEntity(shop, clan.ref, { notes: "changed", company: [...company, { ref: ref(strangers), size: "few" }] });
  assert.equal(refused.status, 400);
  assert.match(refused.error, /stat block is not one this table can use/);
  assert.deepEqual(entity(clan.ref).entry.company, company);
  assert.notEqual(entity(clan.ref).entry.notes, "changed");
});

await test("A culture keeps one; a god, a person, a place and any other lore entry keep none.", () => {
  const rows = [{ ref: ref(spear), size: "few" }];
  const culture = made({ typeId: "t_culture", name: "River Folk", text: "They live by the water.", company: rows });
  assert.deepEqual(entity(culture.ref).entry.company, rows);
  for (const input of [
    { typeId: GOD_TYPE_ID, name: "The Drowned Mother" },
    { typeId: "t_character", name: "Wenna" },
    { typeId: "t_location", name: "The Ford" },
    { typeId: "t_other", name: "The Flood Year", text: "It rained for a year." },
  ]) {
    const other = made({ ...input, company: rows });
    assert.ok(!("company" in entity(other.ref).entry), `${input.name} kept a company`);
    updateWorldEntity(shop, other.ref, { company: rows });
    assert.ok(!("company" in entity(other.ref).entry), `${input.name} kept a company on an edit`);
  }
});

await test("Rows that are not rows are dropped when read, and an edit of something else leaves the company alone.", () => {
  // Written straight into the stored document, past every route.
  const doc = getWorldDoc(shop);
  doc.entries[clan.ref].company.push({ ref: "<script>", size: "few" }, { ref: ref(spear), size: "one" }, "goblin");
  saveWorldDoc(shop, doc);
  assert.deepEqual(entity(clan.ref).entry.company, company, "a stored row that is not one was read back");
  const edited = updateWorldEntity(shop, clan.ref, { notes: "They never cross at night." });
  assert.ok(edited.entity, edited.error);
  assert.deepEqual(entity(clan.ref).entry.company, company);
});

await test("Two authors changing the company differently are told, and nothing is written.", () => {
  const mine = [company[0], company[2]];
  const theirs = [company[1]];
  assert.ok(updateWorldEntity(shop, clan.ref, { company: theirs }).entity);
  const clash = updateWorldEntity(shop, clan.ref, { company: mine, base: { company } });
  assert.equal(clash.status, 409);
  assert.deepEqual(clash.conflicts.map((conflict) => conflict.label), ["Usual company"]);
  assert.deepEqual(entity(clan.ref).entry.company, theirs);
  assert.ok(updateWorldEntity(shop, clan.ref, { company, base: { company: theirs } }).entity);
  assert.deepEqual(entity(clan.ref).entry.company, company);
});

await test("A prepared fight is filled from the faction: a roster the fight takes, sized to the party, its leader named.", async () => {
  const listed = await call("GET");
  assert.deepEqual(listed.json.sources.map((source) => [source.name, source.kind]), [["River Folk", "culture"], ["The Reed Clan", "faction"]]);
  const filled = await call("POST", { ref: clan.ref });
  assert.equal(filled.status, 200, JSON.stringify(filled.json));
  const { roster } = filled.json;
  assert.equal(roster.name, "The Reed Clan");
  assert.equal(roster.party, partyLevelsFor(getCampaignById(shop)).length);
  assert.equal(roster.missing, 0);
  const checked = checkRoster(parseRoster(roster.enemies));
  assert.ok("rows" in checked, checked.error);
  // Every line is the creature it was listed as, in the author's order.
  const setting = getCampaignById(shop).gameSettings;
  const slugs = roster.enemies.map((row) => resolveMonster(row.monster, setting, { userIds: [author.id] })?.slug);
  assert.deepEqual(slugs, company.slice(0, slugs.length).map((row) => row.ref));
  assert.deepEqual(roster.left.length, company.length - slugs.length);
  const slots = expandRoster(roster.enemies);
  if (slugs.includes(ref(warden))) {
    assert.equal(roster.enemies.at(-1).count, 1, "the one became several");
    assert.equal(slots[roster.leaderSlot].monster, roster.enemies.at(-1).monster, "the leader named is not the leader listed");
  } else {
    assert.equal(roster.leaderSlot, null);
  }
  // Each line's job goes with the roster (issue 1500, the jobs in the
  // fight): the author's where they gave one, the stat block's where they
  // did not, and the plan keeps it for every copy of the line.
  assert.deepEqual(roster.jobs.map((entry) => entry.monster), roster.enemies.map((row) => row.monster));
  assert.ok(roster.jobs.every((entry) => COMPANY_JOBS.includes(entry.job)), JSON.stringify(roster.jobs));
  if (slugs.includes(ref(warden))) {
    assert.equal(roster.jobs.at(-1).job, "leader");
  }
  const plan = normalizeTemplateExtras({ jobs: roster.jobs }, slots.length);
  assert.deepEqual(slots.map((slot) => jobFor(plan, slot.monster)), roster.enemies.flatMap((row, at) => new Array(row.count).fill(roster.jobs[at].job)));
});

await test("The fill answers only who may prepare here, and says what it cannot fill from.", async () => {
  assert.notEqual((await call("POST", { ref: clan.ref }, stranger)).status, 200);
  assert.notEqual((await call("GET", null, stranger)).status, 200);
  assert.equal((await call("POST", {})).status, 400);
  const lonely = made({ typeId: "t_faction", name: "The Hermits" });
  assert.equal((await call("POST", { ref: lonely.ref })).status, 404);
  assert.equal((await call("POST", { ref: "faction:nobody" })).status, 404);
});

await test("A company whose creatures are gone says so, and one missing creature is left out and counted.", async () => {
  const doc = getWorldDoc(shop);
  const ghosts = made({ typeId: "t_faction", name: "The Vanished" });
  doc.entries[ghosts.ref] = { ...getWorldDoc(shop).entries[ghosts.ref], company: [{ ref: "homebrew:gone-1", size: "few" }] };
  saveWorldDoc(shop, doc);
  assert.equal(entity(ghosts.ref).company[0].found, false);
  assert.equal((await call("POST", { ref: ghosts.ref })).status, 409);
  const mixed = getWorldDoc(shop);
  mixed.entries[ghosts.ref].company = [{ ref: "homebrew:gone-1", size: "few" }, { ref: ref(spear), size: "few" }];
  saveWorldDoc(shop, mixed);
  const filled = await call("POST", { ref: ghosts.ref });
  assert.equal(filled.status, 200, JSON.stringify(filled.json));
  assert.equal(filled.json.roster.missing, 1);
  assert.equal(filled.json.roster.enemies.length, 1);
});

await test("A company travels in a workshop bundle by its creatures' names and lands on the copies that arrive with it.", () => {
  const out = exportWorkshopBundle(shop, { name: "Marching world", blurb: "A world with its troops.", inspiredBy: "Original work", shelf: "used" });
  assert.ok(out.bundle, out.error);
  for (const name of ["Reed Spear", "Reed Slinger", "Ford Warden"]) {
    assert.ok(out.bundle.monsters.some((monster) => monster.name === name), `${name} was left off the shelf`);
  }
  for (const monster of [spear, slinger, warden]) {
    assert.ok(!JSON.stringify(out.bundle.world).includes(monster.id), "the bundle names this server's ids");
  }
  const read = readBundle(JSON.stringify(out.bundle));
  assert.ok(!("error" in read), read.error);
  const { workshopId } = importWorkshopBundle(stranger.id, read.bundle);
  const landed = worldView(workshopId).entities.find((entry) => entry.name === "The Reed Clan");
  assert.deepEqual(landed.company.map((row) => [row.name, row.found, row.job, row.authored, row.size]).slice(1), [
    ["Reed Slinger", true, "ranged", true, "few"],
    ["Ford Warden", true, "leader", true, "one"],
  ]);
  assert.equal(landed.company[0].name, "Reed Spear");
  assert.ok(landed.company.every((row) => row.ref.startsWith("homebrew:") && ![spear, slinger, warden].some((monster) => row.ref.includes(monster.id))), "a row still points at the other server's creature");
});

await test("A prepared fight's jobs and its reinforcements travel in a bundle with the creatures they are for.", async () => {
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const enemies = [{ monster: ref(spear), count: 3 }, { monster: ref(slinger), count: 2 }];
  const extras = {
    jobs: [{ monster: ref(slinger), job: "ranged" }],
    events: [{ trigger: { kind: "round", round: 2 }, actions: [{ kind: "reinforce", enemies: [{ monster: ref(warden), count: 1 }], at: "any" }] }],
  };
  const now = new Date().toISOString();
  getDatabase().prepare(`INSERT INTO encounter_templates (id, campaign_id, name, enemies_json, battlefield, map_json, notes, extras_json, created_by_user_id, created_at, updated_at) VALUES ('ford-fight', ?, 'At the ford', ?, '', '{}', '', ?, ?, ?, ?)`).run(shop, JSON.stringify(enemies), JSON.stringify(extras), author.id, now, now);
  const out = exportWorkshopBundle(shop, { name: "Marching world", blurb: "A world with its troops.", inspiredBy: "Original work", shelf: "used" });
  assert.ok(out.bundle, out.error);
  const read = readBundle(JSON.stringify(out.bundle));
  assert.ok(!("error" in read), read.error);
  const { workshopId } = importWorkshopBundle(stranger.id, read.bundle);
  const landed = getDatabase().prepare(`SELECT enemies_json, extras_json FROM encounter_templates WHERE campaign_id = ? AND name = 'At the ford'`).get(workshopId);
  const line = JSON.parse(landed.enemies_json)[1].monster;
  const plan = JSON.parse(landed.extras_json);
  assert.equal(jobFor(plan, line), "ranged", `${line} lost its job: ${landed.extras_json}`);
  assert.ok(!landed.extras_json.includes("homebrew:"), "the reinforcements name the other server's creature");
});

world.close();
finish();

// [[dice]] written into lore, at a table: the engine rolls them the first
// time the entry is shown, keeps the totals with the wording, puts each roll
// on record for the GM, and every reader after (the storyteller, a player,
// the GM) gets the same number; a workshop keeps nothing (src/lib/db/inline-rolls.ts).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-lore-dice-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const { getDatabase } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const { createCampaign, joinByInviteCode, setCampaignStatus } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { insertLoreEntry, updateLoreEntry, getLoreEntry } = await import("../src/lib/db/lore.ts");
const { keptInlineTotals, loreAsRolled, loreSubject, rerollInline } = await import("../src/lib/db/inline-rolls.ts");
const { renderLoreForPrompt } = await import("../src/lib/dm/world-lore-logic.ts");
const loreRoute = await import("../src/app/api/campaigns/[campaignId]/lore/route.ts");
const rollRoute = await import("../src/app/api/campaigns/[campaignId]/lore/[entryId]/roll/route.ts");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const lead = createUser("dice-lead", "x");
const player = createUser("dice-player", "x");
const campaign = createCampaign(lead.id, { title: "Dice Table", description: "", theme: "", maxPlayers: 2, startingLevel: 1, difficulty: "normal" });
joinByInviteCode(player.id, campaign.inviteCode);
setCampaignStatus(campaign.id, "active");

const lore = (campaignId, body) =>
  insertLoreEntry({ campaignId, category: "history", title: "The Toll Bridge", body, tags: [], visibility: "party" });

const rollsOnRecord = () => getDatabase().prepare(`SELECT COUNT(*) AS n FROM rolls WHERE campaign_id = ? AND visibility = 'dm'`).get(campaign.id).n;

try {
  const entry = lore(campaign.id, "[[2d6]] trolls guard it and ask [[1d4+1]] silver each.");

  await test("the first reading rolls and keeps; the next reads the same numbers", () => {
    const before = rollsOnRecord();
    const first = loreAsRolled(campaign.id, entry);
    assert.match(first.body, /^\d+ trolls guard it and ask \d+ silver each\.$/);
    assert.equal(rollsOnRecord(), before + 2, "each die went on record for the GM");
    const again = loreAsRolled(campaign.id, getLoreEntry(entry.id));
    assert.equal(again.body, first.body);
    assert.equal(rollsOnRecord(), before + 2, "a second reading rolls nothing");
  });

  await test("the storyteller's lore block carries numbers, never an expression", () => {
    const block = renderLoreForPrompt([loreAsRolled(campaign.id, getLoreEntry(entry.id))], []);
    assert.ok(block.includes("trolls guard it"));
    assert.ok(!block.includes("[["), block);
    assert.ok(!/\d+d\d+/.test(block), block);
  });

  await test("the GM rerolls one die on purpose and every reader follows", () => {
    const kept = keptInlineTotals(campaign.id, loreSubject(entry.id), entry.body);
    let next = kept[1];
    for (let tries = 0; tries < 30 && next === kept[1]; tries += 1) {
      next = rerollInline(campaign.id, loreSubject(entry.id), entry.title, entry.body, 1);
    }
    assert.ok(next >= 2 && next <= 5);
    assert.equal(keptInlineTotals(campaign.id, loreSubject(entry.id), entry.body)[1], next);
    assert.ok(loreAsRolled(campaign.id, entry).body.endsWith(`ask ${next} silver each.`));
    assert.equal(rerollInline(campaign.id, loreSubject(entry.id), entry.title, entry.body, 9), null, "no die there");
  });

  await test("an edit to the words rolls afresh", () => {
    updateLoreEntry(entry.id, { body: "[[1d8]] trolls now." });
    const edited = getLoreEntry(entry.id);
    assert.deepEqual(keptInlineTotals(campaign.id, loreSubject(entry.id), edited.body), {}, "old totals are not shown against new words");
    assert.match(loreAsRolled(campaign.id, edited).body, /^\d trolls now\.$/);
  });

  await test("the lore route: the GM gets the kept totals, a player the number, a workshop the words", async () => {
    const as = async (user) => {
      globalThis.__odmTestToken = mintSession(user.id).token;
    };
    const get = async (campaignId) => {
      const response = await loreRoute.GET(new Request(`http://local/api/campaigns/${campaignId}/lore`), { params: Promise.resolve({ campaignId }) });
      return response.json();
    };
    await as(lead);
    const gm = (await get(campaign.id)).entries.find((candidate) => candidate.id === entry.id);
    assert.ok(gm.body.includes("[[1d8]]"), "the GM reads the die");
    assert.equal(typeof gm.rolled[0], "number", "with its kept total");
    const roll = await rollRoute.POST(
      new Request(`http://local/api/campaigns/${campaign.id}/lore/${entry.id}/roll`, { method: "POST", body: JSON.stringify({ index: 0 }) }),
      { params: Promise.resolve({ campaignId: campaign.id, entryId: entry.id }) },
    );
    assert.equal(roll.status, 200);
    const { total } = await roll.json();
    await as(player);
    const seen = (await get(campaign.id)).entries.find((candidate) => candidate.id === entry.id);
    assert.equal(seen.body, `${total} trolls now.`, "the player reads the number the GM kept");
    assert.equal(seen.rolled, undefined);
    // An entry with a GM's secret in it: the player reads the numbers the
    // storyteller and the GM read, without the secret, and no reading
    // rolls them again.
    await as(lead);
    const hidden = lore(campaign.id, "[[1d20]] sailors drowned here.\n\n:::secret\nThe captain sank it for [[1d100]] gold.\n:::\n\nTheir bell still rings.");
    const told = loreAsRolled(campaign.id, hidden).body;
    const recorded = rollsOnRecord();
    await as(player);
    const read = (await get(campaign.id)).entries.find((candidate) => candidate.id === hidden.id);
    assert.ok(!read.body.includes("captain") && !read.body.includes("[["), read.body);
    assert.equal(read.body.split("\n")[0], told.split("\n")[0], "the player reads the storyteller's number");
    assert.equal(loreAsRolled(campaign.id, getLoreEntry(hidden.id)).body, told, "the storyteller's numbers stand after a player read");
    assert.equal(rollsOnRecord(), recorded, "a player's reading rolls nothing kept already");
    await as(player);
    // A player cannot roll the GM's lore.
    const refused = await rollRoute.POST(
      new Request(`http://local/api/campaigns/${campaign.id}/lore/${entry.id}/roll`, { method: "POST", body: JSON.stringify({ index: 0 }) }),
      { params: Promise.resolve({ campaignId: campaign.id, entryId: entry.id }) },
    );
    assert.equal(refused.status, 403);
    // A workshop is prep: its entries come back as written, nothing kept.
    const workshop = createWorkshop(lead.id, { title: "Prep" });
    const prep = lore(workshop.id, "[[1d6]] bandits");
    await as(lead);
    const prepRead = (await get(workshop.id)).entries.find((candidate) => candidate.id === prep.id);
    assert.equal(prepRead.body, "[[1d6]] bandits");
    assert.equal(prepRead.rolled, undefined);
  });

  console.log(`test-lore-inline-dice: ${passed} passed`);
} finally {
  getDatabase().close();
  globalThis.__localRoleplayDb = undefined;
  removeTempDir(dir);
}

// A throwaway table for the enforcement suites: a real database, a real
// campaign, real sheets, and the engine reached the way a DM reaches it
// (src/lib/dm/invoke.ts), with the dice under the test's control.
//
// Import this BEFORE anything from src/: it points the database at a scratch
// directory and registers the route loader as it loads.
//
//   const world = await openWorld();
//   const hero = world.addHero({ class: "fighter", level: 5 });
//   world.dice(20, 6);                      // the next two dice rolled
//   const out = await world.invoke("pc_attack", { ... });
//   world.sheet(hero.id)                    // the sheet as stored now
//   await world.beginFight([{ monster: "goblin", count: 2 }]);
//   world.close();
import { randomBytes } from "node:crypto";
import crypto from "node:crypto";
import fs from "node:fs";
import { register, syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { removeTempDir } from "./remove-temp-dir.mjs";
import { standInStoryteller } from "./stand-in-storyteller.mjs";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const packPath = path.join(repoRoot, "data", "content", "open5e.sqlite");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-enforce-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
// The content pack is read-only, so the real one is safe to share. CI has
// none: suites that need a pack row ask world.hasPack first. A
// CONTENT_DB_PATH already set wins, so pointing it at nothing runs a suite
// the way CI does.
if (!process.env.CONTENT_DB_PATH && fs.existsSync(packPath)) {
  process.env.CONTENT_DB_PATH = packPath;
}
export const hasPack = fs.existsSync(process.env.CONTENT_DB_PATH ?? "");
process.chdir(dir);
// A plain node run. Under Vitest this never fires and the run's scratch
// root takes the directory with it (scripts/lib/test-temp-root.mjs).
process.on("exit", () => removeTempDir(dir));

register("./register-routes.mjs", import.meta.url);

// House rules and lore re-embed; a fixed vector keeps the model off disk.
globalThis.__odmEmbedderPromise = Promise.resolve((texts) =>
  Promise.resolve({ tolist: () => texts.map(() => new Array(384).fill(0.1)) }),
);
// And no speech server: a world's campaign reads its narration aloud unless
// told otherwise, so every DM turn a suite finished sent it to Kokoro's
// default address (127.0.0.1:8880), failing loudly here and making real
// audio on a machine that runs one. A provider set in the environment, or
// saved in the admin settings by a suite, still wins.
process.env.TTS_PROVIDER ??= "off";
// Nor the next turn's prompt sent ahead after a fight starts or ends
// (src/lib/dm/turn-warmup.ts): a scripted model answers in request order,
// and the warm-up would take the reply written for the next turn.
process.env.DM_TURN_WARMUP ??= "0";
// Nor hit points rolled for each enemy as it enters a fight
// (src/lib/dm/encounter-spawn.ts fieldedStats): the suites queue their dice
// in the order the engine throws them and count a block's own hit points
// down. A suite about the roll sets ENEMY_HIT_POINTS to "rolled".
process.env.ENEMY_HIT_POINTS ??= "average";
// Nor a save for their nerve whenever a leader falls or half a side is down
// (src/lib/dm/morale.ts): it would take dice queued for other rolls, and a
// creature that broke would run from the attack a suite scripted for it. A
// suite about morale sets ENEMY_MORALE to "rolled".
process.env.ENEMY_MORALE ??= "steady";
// Nor is any enemy found with a magic item nobody placed on it
// (src/lib/dm/rolled-items.ts): its lots would take dice queued for other
// rolls, and a goblin that drew a +1 blade hits for more than a suite
// counted. A suite about the roll sets ENEMY_ITEMS to "rolled".
process.env.ENEMY_ITEMS ??= "none";
// Nor does anything find the party while it rests, waits or walks
// (src/lib/dm/world-tick.ts rollDisturbance), which breaks the hours off
// there. The suite about it sets TIMESKIP_ENCOUNTERS to "rolled".
process.env.TIMESKIP_ENCOUNTERS ??= "none";
// Nor a storyteller dialled by accident (issue 414): with nothing named, a
// campaign copies the shipped default backend, the llama-server address
// 127.0.0.1:8001, so a suite that queued a DM turn without a fake model of
// its own (enforce-narrator.mjs fakeModel) sent it to whatever this machine
// runs there. The stand-in is set up but never answers. A provider set in
// the environment, enforce-campaign.mjs's "none", or a fake model pointed at
// the world still wins.
if (!process.env.DEFAULT_TEXT_PROVIDER) {
  standInStoryteller();
}

// ---- dice ----
//
// src/lib/dice.ts rolls with crypto.randomInt(1, sides + 1). Named imports of
// a builtin are live bindings, so replacing the function and syncing makes
// every die in the engine come from this queue. A call that is not shaped
// like a die (a minimum other than 1) is passed through untouched. An empty
// queue rolls for real, and so does a null in it: a die the test does not
// care about, ahead of ones it does.
const realRandomInt = crypto.randomInt;
const queue = [];
const rolled = [];
// A seeded generator for every die the queue does not name (seedDice), so a
// scenario run twice rolls the same faces; null rolls for real.
let seeded = null;

// mulberry32: small, fast, and the same sequence on every machine, which is
// all a seeded scenario needs. Returns a function giving [0, 1).
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Math.random decides what the dice queue does not hold: the sky a long leg
// rolls (src/lib/srd/weather.ts rollWeather), a world tick's choices. Seeded,
// every run of a suite reads the same sky; left real, about one road in forty
// turned bitterly cold, and the cold's hourly saves took the dice a test had
// queued for something else (test-enforce-death's march, a full run's flake).
Math.random = mulberry32(0x0d1ce);

crypto.randomInt = function forcedRandomInt(min, max, callback) {
  const die = min === 1 && typeof max === "number" && typeof callback !== "function";
  if (die && queue.length && queue[0] === null) {
    queue.shift();
  } else if (die && queue.length) {
    const sides = max - 1;
    const face = Math.max(1, Math.min(sides, queue.shift()));
    rolled.push({ sides, face, forced: true });
    return face;
  } else if (die && seeded) {
    const sides = max - 1;
    const face = 1 + Math.floor(seeded() * sides);
    rolled.push({ sides, face, forced: false, seeded: true });
    return face;
  }
  const face = realRandomInt(min, max, callback);
  if (min === 1 && typeof face === "number") {
    rolled.push({ sides: max - 1, face, forced: false });
  }
  return face;
};
syncBuiltinESMExports();

// Queue the next dice, in the order the engine will roll them.
export function dice(...faces) {
  queue.push(...faces.flat());
}

// Every die the queue does not name comes from this seed from now on (the
// card scorer's fixed scenarios, scripts/lib/card-score.mjs); null goes back
// to real dice. Queued faces still win.
export function seedDice(seed) {
  seeded = seed === null || seed === undefined ? null : mulberry32(Number(seed));
}

// Forget queued dice a call did not use, and say how many there were: a test
// that queued five dice for a roll that took two has misread the engine.
export function clearDice() {
  const left = queue.length;
  queue.length = 0;
  return left;
}

// Every die rolled since the last call, forced or not.
export function diceLog() {
  return rolled.splice(0, rolled.length);
}

// ---- the table ----

const scoresOf = (overrides = {}) => ({
  str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...overrides,
});

const HIT_DIE = {
  barbarian: "d12", fighter: "d10", paladin: "d10", ranger: "d10",
  bard: "d8", cleric: "d8", druid: "d8", monk: "d8", rogue: "d8", warlock: "d8",
  artificer: "d8", sorcerer: "d6", wizard: "d6",
};

// A sheet payload with every required field, so a test states only what its
// rule is about. Nothing here is derived: a test that needs a real AC or a
// real slot table asks the engine for one.
export function heroInput(overrides = {}) {
  const level = overrides.level ?? 1;
  const classId = overrides.class ?? "fighter";
  const rest = Object.fromEntries(Object.entries(overrides).filter(([key]) => key !== "level"));
  return {
    name: "Test Hero",
    race: "human",
    class: classId,
    subclass: "",
    background: "",
    alignment: "",
    gender: "",
    appearance: "",
    abilities: scoresOf(overrides.abilities),
    maxHp: 30,
    ac: 12,
    acOverride: true,
    speed: 30,
    hitDice: { die: HIT_DIE[classId] ?? "d8", total: level, spent: 0 },
    classes: [],
    hitDicePools: null,
    proficiencies: {
      saves: [], skills: [], expertise: [], languages: ["Common"],
      tools: [], armor: [], weapons: [],
    },
    equipment: [],
    gold: 0,
    copper: 0,
    feats: [],
    features: [],
    asiChoices: [],
    spellcasting: null,
    portrait: null,
    notes: "",
    backstory: "",
    ...rest,
    abilities: scoresOf(overrides.abilities),
  };
}

// Every world a suite opens shares the one database, and usernames are
// unique in it. The count runs across worlds: one kept per world restarted at
// 1, so each world's "owner-1-" and "player-2-" met the last world's, told
// apart only by 24 random bits, and a suite opening many worlds drew a
// UNIQUE failure now and then (test-enforce-long-rest on CI).
let usersMade = 0;

export async function openWorld(options = {}) {
  const { createUser } = await import("../../src/lib/db/users.ts");
  const campaigns = await import("../../src/lib/db/campaigns.ts");
  const sheets = await import("../../src/lib/db/sheets.ts");
  const { getDatabase } = await import("../../src/lib/db/core.ts");
  const encounters = await import("../../src/lib/db/encounters.ts");
  const messages = await import("../../src/lib/db/messages.ts");
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { fieldedSheets } = await import("../../src/lib/dm/roster.ts");
  const { resolveRollExpression } = await import("../../src/lib/dm/rolls.ts");
  const { rollExtrasFor } = await import("../../src/lib/dm/forced-save.ts");
  const { mintSession } = await import("../../src/lib/auth.ts");

  function addUser(label = "player") {
    usersMade += 1;
    return createUser(`${label}-${usersMade}-${randomBytes(3).toString("hex")}`, "x");
  }

  const owner = addUser("owner");
  const created = campaigns.createCampaign(owner.id, {
    title: "Enforcement",
    description: "",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 1,
    difficulty: "normal",
    ...(options.campaign ?? {}),
    gameSettings: options.gameSettings ?? {},
  });
  if ((options.status ?? "active") === "active") {
    campaigns.setCampaignStatus(created.id, "active");
  }
  const campaignId = created.id;
  const campaign = () => campaigns.getCampaignById(campaignId);

  // A hero and the player who owns it. The first hero belongs to the owner;
  // each one after joins as a new member, since a player fields one sheet.
  let heroes = 0;
  function addHero(overrides = {}) {
    heroes += 1;
    let user = owner;
    if (heroes > 1 || overrides.user) {
      user = overrides.user ?? addUser();
      if (!campaigns.isCampaignMember(campaignId, user.id)) {
        // A table in play may refuse a newcomer; the seat is what the test
        // needs, not the lobby rule, so the door is opened for the join.
        const status = campaign().status;
        campaigns.setCampaignStatus(campaignId, "lobby");
        const joined = campaigns.joinByInviteCode(user.id, campaign().inviteCode);
        campaigns.setCampaignStatus(campaignId, status);
        if ("error" in joined) {
          throw new Error(`could not seat a player: ${joined.error}`);
        }
      }
    }
    const rest = Object.fromEntries(Object.entries(overrides).filter(([key]) => key !== "user"));
    const input = heroInput({ name: `Hero ${heroes}`, ...rest });
    // A caster at the table carries a component pouch, as the class's
    // starting gear gives one, so a material with no price is to hand
    // (src/lib/dm/cast-materials.ts focusProblem). A test about the pouch
    // removes it.
    if (input.spellcasting && !input.equipment.some((item) => /component pouch/i.test(item.name ?? ""))) {
      input.equipment = [...input.equipment, { name: "Component pouch", qty: 1 }];
    }
    const made = sheets.createSheet(campaignId, user.id, overrides.level ?? 1, input);
    // A hero whose test never said what it holds keeps the reading every
    // sheet had before sheets said (src/lib/dm/held-default.ts): all it
    // carries is to hand. A test about hands gives its rows `equipped`, or
    // opens its world with `heldDefault: true` to get the default.
    if (!options.heldDefault && !input.equipment.some((item) => item.equipped !== undefined)) {
      forgetHeld([made.id]);
      return sheets.getSheetById(made.id);
    }
    return made;
  }

  // The rows' worn marks taken off again, as they were stored before.
  function forgetHeld(ids) {
    const db = getDatabase();
    for (const id of ids) {
      const row = db.prepare(`SELECT equipment_json FROM character_sheets WHERE id = ?`).get(id);
      const rows = row ? JSON.parse(row.equipment_json) : [];
      if (rows.some((item) => item.equipped !== undefined)) {
        // The guess's flag goes with the marks it was on (held-default.ts).
        db.prepare(`UPDATE character_sheets SET equipment_json = ? WHERE id = ?`).run(JSON.stringify(rows.map((item) => { const next = { ...item }; delete next.equipped; delete next.heldGuess; return next; })), id);
      }
    }
  }
  // A fight gives every sheet that has not said the default as it begins;
  // the ones the test left unsaid stay so.
  const unsaid = () => (options.heldDefault ? [] : sheets.listSheets(campaignId).filter((sheet) => !sheet.equipment.some((item) => item.equipped !== undefined)).map((sheet) => sheet.id));

  const invoke = (name, args = {}) => {
    const keep = name === "start_encounter" ? unsaid() : [];
    const out = invokeEngine(campaign(), { kind: "human", userId: owner.id }, { name, args });
    return keep.length ? Promise.resolve(out).then((result) => (forgetHeld(keep), result)) : out;
  };

  // A fight with the initiative already in, so a test starts on a known
  // turn. Enemies roll `enemyFace` on their d20; each hero rolls the face
  // given for its id in `heroFaces`, or 15. With the defaults the heroes act
  // first, in the order they were added when their modifiers match.
  // How many d20s a hero's initiative throws, resolved the way the opening
  // resolves it (src/lib/dm/encounter-open.ts).
  function initiativeD20s(sheet) {
    const resolved = resolveRollExpression(
      { kind: "initiative", characterId: sheet.id },
      sheet,
      rollExtrasFor(campaign(), sheet, "initiative"),
    );
    const match = resolved.expression ? /(\d*)d20/.exec(resolved.expression) : null;
    return match ? Number(match[1] || 1) : 1;
  }

  async function beginFight(enemies,{ heroFaces = {}, enemyFace = 1, ...args } = {}) {
    clearDice();
    const count = enemies.reduce((sum, enemy) => sum + (enemy.count ?? 1), 0);
    // The console asks the table for initiative as the fight opens
    // (src/lib/dm/initiative-ask.ts): the enemies' dice, then any ambush
    // Stealth (rolled for real), then each fielded hero's, in roster order.
    const heroes = fieldedSheets(campaign()).filter((sheet) => !sheet.deathSaves?.dead);
    const stealth = args.ambush === "enemies" ? count : args.ambush === "party" ? heroes.length : 0;
    // One initiative die for each group of identical creatures, an entry
    // and its count (SRD 5.1, Initiative: src/lib/dm/encounter-spawn.ts); the
    // mounts an entry rides are a group of their own, unless their riders
    // control them and they share the riders' count.
    dice(new Array(enemies.length + enemies.filter((enemy) => enemy.mount && !enemy.controlled).length).fill(enemyFace));
    dice(new Array(stealth).fill(null));
    // A hero rolling with advantage (Feral Instinct) throws two d20s, so the
    // face goes in once per die, or the next hero rolls for real.
    dice(heroes.flatMap((sheet) => new Array(initiativeD20s(sheet)).fill(heroFaces[sheet.id] ?? 15)));
    const started = await invoke("start_encounter", { enemies, ...args });
    clearDice();
    if (!started.ok) {
      throw new Error(`start_encounter refused: ${started.error}`);
    }
    // A hero holding Lucky or a Bardic die has an initiative card waiting on
    // what they do with the dice (WAVE1 R4, src/lib/dm/after-roll-logic.ts):
    // the kit keeps them as they lie, as a player who lets the roll stand.
    await keepThrownRolls();
    // Anyone the opening did not roll for (a held roll) is asked by hand.
    const placed = new Set(
      (encounters.getActiveEncounter(campaignId)?.order ?? []).map((entry) => entry.characterId),
    );
    for (const sheet of heroes.filter((entry) => !placed.has(entry.id))) {
      dice(heroFaces[sheet.id] ?? 15);
      const rolled = await invoke("request_roll", {
        characterId: sheet.id,
        kind: "initiative",
        reason: "initiative",
      });
      clearDice();
      if (!rolled.ok) {
        throw new Error(`initiative refused for ${sheet.name}: ${rolled.error}`);
      }
      await keepThrownRolls();
    }
    diceLog();
    return encounters.getActiveEncounter(campaignId);
  }

  // Lands every roll whose dice are thrown and wait on their player's
  // choice, the dice kept as they lie.
  async function keepThrownRolls() {
    const { listOpenPendingRolls } = await import("../../src/lib/db/dm-turns.ts");
    const { landPendingRoll } = await import("../../src/lib/dm/pending-roll-land.ts");
    for (const pending of listOpenPendingRolls(campaignId).filter((entry) => entry.thrown)) {
      landPendingRoll(campaign(), pending, pending.thrown.outcome, pending.thrown.landing);
    }
  }

  return {
    dir,
    hasPack,
    beginFight,
    owner,
    campaignId,
    campaign,
    addUser,
    addHero,
    dice,
    clearDice,
    diceLog,
    sheet: (id) => sheets.getSheetById(id),
    sheets: () => sheets.listSheets(campaignId),
    patch: (id, patch) => sheets.patchSheet(id, patch),
    encounter: () => encounters.getActiveEncounter(campaignId),
    enemies: () => {
      const active = encounters.getActiveEncounter(campaignId);
      return active ? encounters.listEnemies(active.id) : [];
    },
    // The engine, as the DM console calls it. Returns the InvokeOutcome:
    // { ok: true, result } or { ok: false, error }.
    invoke,
    // A line in the transcript, as the actions route or the server writes
    // it: the AI acts on a character's own turn only on their player's word
    // (src/lib/dm/player-word.ts).
    say: (authorType, content, sheet) =>
      messages.insertCampaignMessage({
        campaignId,
        seq: campaigns.allocateSeq(campaignId),
        authorType,
        content,
        ...(sheet ? { userId: sheet.userId, characterId: sheet.id } : {}),
      }),
    // A hit the server has just recorded on a character (last-hit.ts), the
    // trigger a reaction such as Shield or Absorb Elements answers: one swing
    // of `total` against `vsAc` that dealt `raw` of `type`.
    hitBy: async (sheetId, { enemyId = null, name = "Goblin", total = 15, vsAc = 12, raw = 0, type = "slashing", attack = "Scimitar" } = {}) => {
      const lastHit = await import("../../src/lib/dm/last-hit.ts");
      const active = encounters.getActiveEncounter(campaignId);
      const sheet = sheets.getSheetById(sheetId);
      const at = new Date().toISOString();
      lastHit.writeLastHit(campaignId, {
        characterId: sheetId,
        encounterId: active?.id ?? null,
        turn: active ? encounters.turnKey(active) : "",
        attacker: { kind: "enemy", id: enemyId, name },
        attack,
        type,
        ranged: false,
        source: "attack",
        swings: [{ total, faces: [total], natural: total, advantage: "none", vsAc, hit: total >= vsAc, crit: false, raw, type }],
        before: lastHit.snapshotVitals(campaignId, sheet),
        after: { currentHp: sheet.currentHp, tempHp: sheet.tempHp, beastHp: null },
        answered: [],
        startedAt: at,
        at,
      });
    },
    // Sign a user in for a route handler called directly.
    signIn: (user) => {
      globalThis.__odmTestToken = mintSession(user.id).token;
    },
    route: (name) => import(new URL(`../../src/app/api/${name}/route.ts`, import.meta.url).href),
    // The scratch directory is shared by every world this process opens, so
    // it goes when the process does (or the Vitest run sweeps it), not when
    // one world is done.
    close: () => {
      clearDice();
    },
  };
}

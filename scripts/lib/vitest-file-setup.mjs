// Vitest setup file: runs in each test file's worker before the file loads.
// Gives the file a scratch directory of its own inside the run's root and
// clears the ones finished files left. The rules are in test-temp-root.mjs.
import { makeFileDir, pointTempAt, sweepDeadFileDirs } from "./test-temp-root.mjs";

// No warm-up of the next turn's prompt (src/lib/dm/turn-warmup.ts) unless a
// suite asks for one: scripted models answer requests in order.
process.env.DM_TURN_WARMUP ??= "0";
// Enemies at their block's own hit points unless a suite asks for the dice
// (src/lib/dm/encounter-spawn.ts fieldedStats), for the same reason.
process.env.ENEMY_HIT_POINTS ??= "average";
// Nor a morale save when a side is losing (src/lib/dm/morale.ts), for the
// same reason: its dice, and the attack a creature that ran no longer makes.
process.env.ENEMY_MORALE ??= "steady";
// Nor an enemy found with a magic item nobody placed on it
// (src/lib/dm/rolled-items.ts), for the same reason: its lots, and the
// blade a creature that drew one swings.
process.env.ENEMY_ITEMS ??= "none";
// Nor something finding the party in the hours of a rest, a wait or a road
// (src/lib/dm/world-tick.ts rollDisturbance): it breaks them off there.
process.env.TIMESKIP_ENCOUNTERS ??= "none";
// Nor the embedding model: the first lore entry saved began a download into
// the suite's scratch directory, and one still running when the suite removed
// that directory failed the whole run. Keyword search stands in, as it does
// on a server that cannot run the model. The suites about the embedder put
// their own here.
globalThis.__odmEmbedderPromise ??= Promise.reject(new Error("No embedding model in the test run."));
globalThis.__odmEmbedderPromise.catch(() => undefined);

const root = process.env.ODM_TEST_RUN_ROOT;
if (root) {
  sweepDeadFileDirs(root);
  pointTempAt(makeFileDir(root));
}

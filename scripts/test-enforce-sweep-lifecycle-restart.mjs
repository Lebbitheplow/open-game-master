// Lifecycle sweep, part 3: what a restart forgets.
//
// A server restart keeps the database and nothing else. State a module keeps
// in its own scope (a module-level Map or Set it writes to while the game
// runs, or a map it hangs on globalThis) is gone, so anything of the GAME
// kept there, and not only of the plumbing, changes what the table may do
// after a restart (pull request #886: an item's cast credit; #736: the cast
// last sent).
//
// The table is found, not listed: every module under src/lib/dm that declares
// a Map, Set, WeakMap or WeakSet at module level and writes to it, and every
// `globalThis.__odm... ??=` there. Each must have a line in REGISTRY saying
// what it is:
//
//   plumbing  queues, locks, caches, one call's own scratch: a restart costs
//             a recomputation or a retry, and restart recovery owns it;
//   ruling    game state, with a written reason in the file for losing it;
//   state     game state with no such reason: a gap(), shown by running the
//             module's own function in the running copy and in a fresh copy
//             of the module beside the same database (scripts/lib/
//             sweep-lifecycle.mjs restarted).
//
// A new one with no line fails the suite the day it lands.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";
import { restarted } from "./lib/sweep-lifecycle.mjs";
import { stage } from "./lib/sweep-lifecycle-stage.mjs";

const { test, finish } = suite("test-enforce-sweep-lifecycle-restart");

const root = path.resolve(import.meta.dirname, "../src/lib/dm");

function scan() {
  const found = [];
  for (const file of fs.readdirSync(root).filter((name) => name.endsWith(".ts")).sort()) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    for (const match of source.matchAll(/^(?:export )?(?:const|let) (\w+)(?::[^=\n]+)? = new (?:Map|Set|WeakMap|WeakSet)\b/gm)) {
      if (new RegExp(`\\b${match[1]}\\.(?:set|add|delete|clear)\\(`).test(source)) {
        found.push(`${file}:${match[1]}`);
      }
    }
    for (const match of source.matchAll(/globalThis\.(__odm\w+)\s*\?\?=/g)) {
      found.push(`${file}:${match[1]}`);
    }
  }
  return [...new Set(found)];
}

const PLUMBING = "plumbing";
const REGISTRY = {
  // ---- game state with no written reason: none today. Grim Harvest, Keeper
  // of Souls, Form of the Beast's bite and the hoards a turn paid were here;
  // the database keeps their marks now (src/lib/dm/turn-marks.ts). ----
  // ---- game state, the loss written down in the file ----
  "ai-gate.ts:sharesAsked": { kind: "ruling", what: "\"A restart forgets them, and the question is asked once more, which costs the turn one call.\"" },
  "feature-teleport.ts:credits": { kind: "ruling", what: "\"A restart forgets them; the move is then refused as an unpaid teleport, and nothing was moved for free.\"" },
  "hands-full-ask.ts:asked": { kind: "ruling", what: "\"A restart forgets which characters' full hands wait on their player; the storyteller turn it was noted in ends with the restart, so nothing waits on it.\"" },
  "manual-ticks.ts:ticks": { kind: "ruling", what: "\"A restart forgets them, which costs only the old behaviour (the cast spends).\"" },
  "ways.ts:asked": { kind: "ruling", what: "\"A restart forgets the question, and it is asked once more, which costs the turn one call.\"" },
  "stopped-journey.ts:asked": { kind: "ruling", what: "\"A restart forgets the question, and it is asked once more.\" What is left of the journey is on the clock." },
  "march-place.ts:marchedThisTurn": { kind: "plumbing", what: "whom the running turn's travel took; a restart gives the turn up, and the clock keeps the march itself" },
  "presence.ts:turns": { kind: "plumbing", what: "who was elsewhere as a running turn began, and whom its storyteller was told of; a restart gives the turn up, and the next one reads the record anew" },
  "march-place.ts:cameThisTurn": { kind: "plumbing", what: "where the running turn's own move came from; a restart gives the turn up" },
  "party-split.ts:leftThisTurn": { kind: "plumbing", what: "who the running turn's own move left behind; a restart gives the turn up" },
  "party-split.ts:unread": { kind: "plumbing", what: "the running turn's posts whose parting is not read yet; a restart gives the turn up" },
  "posted-light.ts:litFromPosts": { kind: "plumbing", what: "the lights the running turn's posts lit; the light itself is on the sheet" },
  "world-tools.ts:marchesAsked": { kind: "ruling", what: "\"A restart forgets the question, and it is asked once more.\"" },
  "journey-casts.ts:heldIn": { kind: "ruling", what: "\"A restart forgets it, and a casting is held once more, which costs the turn one call.\"" },
  "provoking-move-logic.ts:asked": { kind: "ruling", what: "\"A restart forgets them, and the move is asked about once more.\"" },
  "encounter-tools.ts:turnEndReasons": { kind: "ruling", what: "\"In memory only: a restart between the narration and the pass costs the reason and nothing else.\"" },
  "invoke-roll.ts:heldAutoFails": { kind: "ruling", what: "\"In memory only: a turn that never ends posts nothing, and its narration says what happened either way.\"" },
  "scene-time.ts:walkedByTurn": { kind: "ruling", what: "\"In memory: a turn lost to a restart loses a few minutes of walking and nothing else.\"" },
  // ---- plumbing ----
  "arc.ts:schemaFailed": { kind: PLUMBING, what: "the storytellers that failed a planner call sent with a reply schema: empty, the next plan is asked with one once more and falls back the same way" },
  "arc.ts:unanswered": { kind: PLUMBING, what: "one planning pass's scratch: whether its last call was answered at all, read by the failure note that follows it" },
  "arc-planning.ts:__odmArcPlanningFailures": { kind: PLUMBING, what: "the notice that a story plan could not be written: empty, the next chapter close plans again and says so again if it fails" },
  "table-sounds.ts:__odmSoundsHeard": { kind: PLUMBING, what: "the sounds a table heard in the last quarter of an hour: empty, one may be heard a second time" },
  "call-tracker.ts:__odmUtilityCalls": { kind: PLUMBING, what: "model calls in flight" },
  "cast.ts:__odmCastSent": { kind: PLUMBING, what: "digests of the cast last sent: empty, the next write sends it again" },
  "cast.ts:__odmCastPending": { kind: PLUMBING, what: "a send already queued this tick" },
  "cast.ts:__odmCastNames": { kind: PLUMBING, what: "the cast's names as last seen: empty, the next table open records them and the backfill reads the transcript again" },
  "fight-placement.ts:readings": { kind: PLUMBING, what: "who the story has away from a fight that is opening, kept for a call sent again after a refusal: empty, the story is read again" },
  "fight-portraits.ts:__odmFightPortraits": { kind: PLUMBING, what: "Cast members sent to the painter at a fight: empty, one still without a face is asked for again at their next fight" },
  "speech-reread.ts:__odmSpeechBackfilled": { kind: PLUMBING, what: "campaigns whose transcript was read again this start: empty, the next table open reads it again, and a line already given keeps its speaker" },
  "session-recap.ts:__odmSessionRecaps": { kind: PLUMBING, what: "the recap jobs queued and running: each one's row is stored, and a restart takes up every recap left queued or half written (resumeSessionRecaps)" },
  "chapter-close.ts:__odmChapterPacing": { kind: PLUMBING, what: "chapter pacing counters, rebuilt from the transcript" },
  "chapter-upkeep.ts:__odmChapterUpkeep": { kind: PLUMBING, what: "the chapter upkeep in flight: what is owed is on the chapter row, and the next turn's end takes it up again" },
  "chapter-upkeep.ts:__odmChapterSeals": { kind: PLUMBING, what: "whether the table was already shown an act's end when its chapter was sealed: empty, the End of Act card may show a second time" },
  "arc.ts:__odmBeatClaims": { kind: PLUMBING, what: "the last complete_beat claim the act's record answered at each table: empty, the same claim is read against the record once more" },
  "chronal-shift.ts:__odmArmedShifts": { kind: PLUMBING, what: "armed only while one call runs" },
  "after-roll-settle.ts:saidIn": { kind: PLUMBING, what: "the lines saying what the server applied at a roll, kept only until the call that rolled answers: the spend and the roll are stored, and empty, only the line to the GM is lost" },
  "claims.ts:__odmReaderReplies": { kind: PLUMBING, what: "a cache of reader replies" },
  "reader-call.ts:__odmReaderOpenings": { kind: PLUMBING, what: "which instructions a table's last read opened with, for the server's prompt cache" },
  "item-claims.ts:__odmItemReadings": { kind: PLUMBING, what: "a cache of the hand-off read's replies: empty, a passage is read again" },
  "item-claims.ts:__odmItemLooks": { kind: PLUMBING, what: "a cache of the second look's answers: empty, a gain or a payment is asked about again" },
  "compaction.ts:__odmCompaction": { kind: PLUMBING, what: "compaction in flight" },
  "context-retrieval.ts:__odmIdfCache": { kind: PLUMBING, what: "a cache" },
  "embedding-reindex.ts:__odmEmbeddingCatchUp": { kind: PLUMBING, what: "a catch-up in flight" },
  "fight-events.ts:firing": { kind: PLUMBING, what: "a lock while events fire" },
  "moving-parts.ts:running": { kind: PLUMBING, what: "a lock while a map's moving part goes off" },
  "fusion-logic.ts:tokenMemo": { kind: PLUMBING, what: "a memo" },
  "inference-gate.ts:__odmInferenceGate": { kind: PLUMBING, what: "a gate on model calls" },
  "job-control.ts:__odmDmJobStorage": { kind: PLUMBING, what: "async context" },
  "job-control.ts:__odmTurnScopeStorage": { kind: PLUMBING, what: "async context" },
  "job-control.ts:__odmTurnDoneHooks": { kind: PLUMBING, what: "hooks registered at load" },
  "job-control.ts:__odmOpenTurnScopes": { kind: PLUMBING, what: "turns in flight" },
  "job-control.ts:__odmStandInTurns": { kind: PLUMBING, what: "stand-in turns in flight" },
  "turn-requested.ts:__odmTurnRequested": { kind: PLUMBING, what: "turn requests, recovered at boot (test-real-dice-restart)" },
  "loop.ts:__odmTurnOwedAfterDice": { kind: PLUMBING, what: "a turn owed once the narration parked on dice is told, owed again at boot when the parked turn's row says a person posted while it waited (test-real-dice-restart)" },
  "model.ts:__odmUtilityBreakers": { kind: PLUMBING, what: "circuit breakers" },
  "narration-slot.ts:__odmNarrationSlots": { kind: PLUMBING, what: "narration in flight; the place a parked turn's narration holds is kept on its row and its slot opened again at boot (test-real-dice-restart)" },
  "cast-asked.ts:readings": { kind: PLUMBING, what: "a cache of a model's reading of whether a player asked for a cast; read again when empty" },
  "story-words.ts:fellingStems": { kind: PLUMBING, what: "the stems of each language's verbs for a killing blow, built again from the word list when empty" },
  "turned-down-logic.ts:patterns": { kind: PLUMBING, what: "a cache of each language's refusal patterns, built again from the word lists when empty" },
  "player-word.ts:lossesHeld": { kind: PLUMBING, what: "the losses refused once in a turn for a player who only looked; after a restart the GM is asked once more" },
  "player-word-read.ts:readings": { kind: PLUMBING, what: "a cache of a model's reading of a player's words; read again when empty" },
  "narration-tidy-logic.ts:foreignScriptCache": { kind: PLUMBING, what: "two compiled patterns by table script (Cyrillic or not); rebuilt when empty" },
  "prompt-snapshot.ts:__odmSnapshotNarrators": { kind: PLUMBING, what: "prompt snapshots: what each narrator's slots hold, restored from the saved files when forgotten" },
  "prompt-snapshot.ts:__odmSnapshotProbes": { kind: PLUMBING, what: "prompt snapshots: a narrator being asked whether it keeps them" },
  "scare.ts:agentPictures": { kind: PLUMBING, what: "the picture a connected agent program asked for this turn, for its sting to find: empty, a scream after a restart plays as a sting and the picture lands as an ordinary one" },
  "scare.ts:lastScareAt": { kind: PLUMBING, what: "when each table last had a pop scare: empty, an AI Game Master's next scare is not held back by one from before the restart" },
  "queue.ts:releases": { kind: PLUMBING, what: "the queue" },
  "queue.ts:__odmDmQueues": { kind: PLUMBING, what: "the queue, recovered at boot" },
  "queue.ts:__odmDmPauses": { kind: PLUMBING, what: "the queue" },
  "queue.ts:__odmDmRunning": { kind: PLUMBING, what: "the queue" },
  "queue.ts:__odmDmWatchdog": { kind: PLUMBING, what: "the queue" },
  "queue.ts:__odmDmRunningDone": { kind: PLUMBING, what: "the queue" },
  "queue.ts:__odmDmFirst": { kind: PLUMBING, what: "the queue" },
  "queue.ts:__odmDmDropped": { kind: PLUMBING, what: "the queue" },
  "queue.ts:__odmDmDepths": { kind: PLUMBING, what: "the queue" },
  "status.ts:__odmDmStatus": { kind: PLUMBING, what: "the status line" },
  "enemy-rider-falls.ts:moved": { kind: PLUMBING, what: "the enemy mounts a call moved against their will, marked as it moves them, their riders asked the save as it finishes" },
  "enemy-rider-falls.ts:told": { kind: PLUMBING, what: "what a call did to an enemy rider, said in the same call's result as it finishes" },
  "mount-moved.ts:moved": { kind: PLUMBING, what: "the riders a call moved against their will, marked as it moves them and asked their save as it finishes" },
  "mount-moved.ts:told": { kind: PLUMBING, what: "what a call did to a rider it took out of the saddle, said in the same call's result as it finishes" },
  "steed-fall.ts:decided": { kind: PLUMBING, what: "a rider's fall, decided as the steed went and read by the same call" },
  "table-wait.ts:__odmTableWait": { kind: PLUMBING, what: "timers for a waiting table" },
  "token-calibration.ts:__odmTokenCalibration": { kind: PLUMBING, what: "a learned ratio" },
  "tool-cost.ts:__odmToolCosts": { kind: PLUMBING, what: "what a llama-server counted for a tool list: empty, it is asked again, and the estimate packs the prompt until it answers" },
  "tool-cost.ts:__odmToolCostProbes": { kind: PLUMBING, what: "the counts being asked for right now, so two turns ask once" },
  "tool-cost.ts:__odmToolBaselines": { kind: PLUMBING, what: "what a llama-server counts for a request with no tools, taken off each count: empty, it is counted again" },
  "tool-profiles.ts:GROUPED": { kind: PLUMBING, what: "built at load" },
  "story-translation.ts:__odmTranslationLanes": { kind: PLUMBING, what: "translations waiting their turn: empty, the next page load asks for the newest again and an older one has its Translate button" },
  "story-translation.ts:__odmTranslationsSent": { kind: PLUMBING, what: "the words each message was last sent in: empty, a stored translation is sent once more" },
  "story-translation.ts:__odmTranslationsMaking": { kind: PLUMBING, what: "translations under way right now, so two askers wait for one call" },
  "story-translation.ts:__odmTranslationsFailed": { kind: PLUMBING, what: "when a message last failed to translate, so it is let rest: empty, it is tried once more" },
  "story-translation.ts:__odmTranslatedLines": { kind: PLUMBING, what: "lines just translated: empty, a post sent again is translated once more" },
  "scene-notes.ts:__odmSceneNotesWriting": { kind: PLUMBING, what: "the tables whose scene notes are being made right now: empty, the next turn's end asks for what is still missing" },
  "suggest.ts:__odmSuggestSeats": { kind: PLUMBING, what: "Suggest: each player's last answer, the ask under way and their recent asks; a restart costs one repeated ask" },
  "turn-warmup.ts:__odmTurnHeads": { kind: PLUMBING, what: "prompt warm-ups" },
  "turn-warmup.ts:__odmTurnWarmups": { kind: PLUMBING, what: "prompt warm-ups" },
  "turn-warmup.ts:__odmTurnHeadChecks": { kind: PLUMBING, what: "prompt warm-ups: the check waiting after a change between turns" },
  "turn-ahead.ts:__odmStoriesSaved": { kind: PLUMBING, what: "prompt warm-ups: the marks of what each table's story snapshot holds; empty, the rules' snapshot is put back and the story's written again" },
  "turn-ahead.ts:__odmSlotsAhead": { kind: PLUMBING, what: "prompt warm-ups: the marks of what each table's slot was last read ahead with; empty, a snapshot is put back before the next read-ahead" },
  "turn-ahead.ts:__odmTurnsRead": { kind: PLUMBING, what: "prompt warm-ups: what was read ahead after each table's last turn; empty, it is read ahead once more" },
  "kept-state.ts:__odmKeptStates": { kind: PLUMBING, what: "prompt warm-ups: the state each table's narrator last read whole; empty, the next prompt tells the state as it stands and that is kept" },
  "kept-state.ts:__odmStatesBuiltAhead": { kind: PLUMBING, what: "prompt warm-ups: the state a read-ahead was built on, until it is sent" },
  "turn-warmup.ts:__odmAheadPreparing": { kind: PLUMBING, what: "prompt warm-ups: a read-ahead being built from the table as it stands" },
  "turn-ahead.ts:__odmTurnsAheadable": { kind: PLUMBING, what: "prompt warm-ups: whether each table's last turn was built in a way that can be read ahead; empty, only the rules are read ahead until a turn has run" },
  "turn-ahead.ts:__odmTurnsAhead": { kind: PLUMBING, what: "prompt warm-ups: what was last sent ahead, until the turn's prompt has been compared with it" },
  "turn-ahead.ts:__odmTurnsParted": { kind: PLUMBING, what: "prompt warm-ups: where the opening turn's prompt left what was sent ahead, until its first call has asked; empty, the call goes on the slot as it stands" },
  "gear-ground.ts:storyLaid": { kind: PLUMBING, what: "one call's scratch: the grant a refused pick-up stands for, read by the caller at once" },
  "turn-resolve.ts:CARDS_OUT": { kind: PLUMBING, what: "one call's scratch" },
  "held-call.ts:PARKED": { kind: PLUMBING, what: "one call's scratch: which answers are a held call's park" },
  "held-call.ts:WATCHED": { kind: PLUMBING, what: "one call's scratch: the watch stop a held call's answer opened" },
  "held-call.ts:__odmNamedHeldRunners": { kind: PLUMBING, what: "the runners of calls the server makes itself (the backstop's creature turns), registered at load: a restart registers them again" },
  "held-call.ts:__odmWatchAnswered": { kind: PLUMBING, what: "the next held call is a stop's own, already answered; a restart's taken flag answers the calls a stop held (turn.ts resumeDmTurn)" },
  "ar-ws-after-call.ts:waiting": { kind: PLUMBING, what: "one call's scratch: what a held call left for its own end, landed or dropped inside that call's transaction, never across calls" },
  "ar-ws-after-call.ts:stood": { kind: PLUMBING, what: "one call's scratch: how the table stood as a held call began, read once as the same call ends" },
  "turn-context.ts:toolsSentByTurn": { kind: PLUMBING, what: "the tools a running turn was sent" },
  "turn-tools.ts:toolFieldsByName": { kind: PLUMBING, what: "a cache of each tool's parameter shapes for the argument door, built again from the tool catalogue when empty" },
  "feature-action-answering.ts:answering": { kind: PLUMBING, what: "one call's scratch: the workshop reaction use_reaction is answering, marked and cleared inside that call, so the cast guard lets only it through" },
  "turn-resolve.ts:refusedCalls": { kind: PLUMBING, what: "the calls one run of a turn answered with an error, so the same call sent again is not run again: after a restart the copy runs once more and is refused as before" },
};

const found = scan();
await test("every module-level store under src/lib/dm has a line in the registry", () => {
  const missing = found.filter((key) => !REGISTRY[key]);
  assert.deepEqual(missing, [], "a module keeps state in memory that this sweep has not classed: say whether a restart may forget it");
});
await test("the registry names nothing that is gone", () => {
  assert.deepEqual(Object.keys(REGISTRY).filter((key) => !found.includes(key)), []);
});

// ---- shown by running: Grim Harvest's once a turn ----
const RULE = "src/lib/srd/subclasses.json, School of Necromancy, Grim Harvest: \"Once per turn, killing a creature with a spell of 1st level or higher restores twice the spell's level in hit points, three times for necromancy spells.\"";
await test(
  `Grim Harvest's once a turn holds across a restart (${RULE})`,
  async () => {
    const ctx = await stage("fight", {
      heroes: [
        { name: "Kara", class: "fighter", level: 5, maxHp: 44 },
        { name: "Mira", maxHp: 60, ...caster("wizard", "int", ["Ray of Sickness"], [], 9), subclass: "School of Necromancy" },
      ],
    });
    const { world, mage, e1 } = ctx;
    const hooks = await import("../src/lib/dm/ar-ws-harvest.ts");
    world.patch(mage.id, { currentHp: 10 });
    const kill = (module) => module.grimHarvest(world.campaign(), world.encounter(), e1, mage.id, { level: 1, school: "necromancy" });
    const first = kill(hooks);
    // Staging that fails is the suite breaking, not the gap: plain errors.
    if (!first.some((line) => /regains/.test(line))) {
      throw new Error(`setup: the first kill of the turn did not heal (${JSON.stringify(first)}); is the subclass's row held?`);
    }
    world.patch(mage.id, { currentHp: 10 });
    if (kill(hooks).some((line) => /regains/.test(line))) {
      throw new Error("setup: a second kill in the same turn heals again in the running server");
    }
    world.patch(mage.id, { currentHp: 10 });
    const fresh = await restarted("lib/dm/ar-ws-harvest.ts");
    assert.deepEqual(kill(fresh).filter((line) => /regains/.test(line)), [], "after a restart, a second kill in the same turn heals again: the once-a-turn mark was in memory only");
  },
);

const counts = Object.values(REGISTRY).reduce((sum, entry) => ({ ...sum, [entry.kind]: (sum[entry.kind] ?? 0) + 1 }), {});
console.log(`sweep-lifecycle-restart: ${found.length} module-level stores under src/lib/dm classed: ${JSON.stringify(counts)}; Grim Harvest's mark is shown by running across a restart`);
finish();

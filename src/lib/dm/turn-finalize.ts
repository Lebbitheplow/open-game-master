// A turn's end: its narration stored and told, its bookkeeping written, and
// the next turn's prompt warmed.
import { questLogReadback } from "@/lib/dm/quest-logic";
import { saidAloud } from "@/lib/dm/ooc-question";
import { withoutUnconfirmedArrival } from "@/lib/dm/confirmed-travel-arrival";
import { tableT } from "@/lib/dm/lend-character";
import { sharedRitualOutcomes } from "@/lib/dm/ritual-outcome";
import { emptyTurnLine, type EmptyTurnPlayer } from "@/lib/dm/empty-turn";
import { findSpellByName } from "@/lib/content";
import { allSpellNames, spellLevelOf } from "@/lib/srd/spell-lists";
import { notReadyReason } from "@/lib/srd/spell-prep";
import {
  allocateSeq,
  campaignLanguage,
  getCampaignById,
  getFloor,
  setFloor,
  type Campaign,
} from "@/lib/db/campaigns";
import { saveDmTurn, type DmTurn } from "@/lib/db/dm-turns";
import { haltDmTurn } from "@/lib/dm/turn-halt";
import { listQuests } from "@/lib/db/quests";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { takeNarrationSlot } from "@/lib/dm/narration-slot";
import { getRoll } from "@/lib/db/rolls";
import { listSheets } from "@/lib/db/sheets";
import { publishEphemeral, publishPersisted, publishWithSeq } from "@/lib/events";
import { playHeldSting, scareCouldLand, scareForRequest } from "@/lib/dm/scare";
import { fightBegan, judgeTurnScare } from "@/lib/dm/scare-judge";
import { prepareSceneNotes } from "@/lib/dm/scene-notes";
import type { ImageRequest } from "@/lib/types";
import { fulfillAutoImage } from "@/lib/dm/images";
import { imageProducerReady } from "@/lib/image-generate";
import { enqueueNarrationAudio } from "@/lib/tts";
import { oocAnswer } from "@/lib/dm/ooc-question";
import { setDmStatus } from "@/lib/dm/status";
import { movedParty } from "@/lib/dm/engine-boundary";
import {
  withoutEarlierPassages,
  withoutRepeatedParagraphs,
  withoutPlayerEchoes,
  tableNarrationParts,
} from "@/lib/dm/narration-tidy-logic";
import { modelTextLines } from "@/lib/dm/speech-lines";
import { meetSpeakers } from "@/lib/dm/party-bonds";
import { voiceOwedConscience } from "@/lib/dm/conscience-voice";
import { readRomanceScene } from "@/lib/dm/romance-scenes";
import type { SpokenLine } from "@/lib/dm/speech";
import { backstopWaiting } from "@/lib/dm/backstop-calls";
import { narratorKeepsPromptStart, warmNextTurn } from "@/lib/dm/turn-warmup";
import { nextTurnPrefix } from "@/lib/dm/turn-state";
import { separateQuestLogTail } from "@/lib/language/text-logic";
import { releaseHeldThreads } from "@/lib/dm/held-threads";
import { clearParting, elsewhereBySheet, partingOwed, sceneCutDue } from "@/lib/dm/party-split";
import { listPendingPlayerWhispers, markPlayerWhispersAnswered } from "@/lib/db/dm-whispers";
import { getCurrentLocation } from "@/lib/db/locations";
import { advanceAfterTurn } from "@/lib/dm/encounter-tools";
import { turnCallHolder } from "@/lib/dm/turn-call";
import { withoutEchoedLines, withoutRetoldParagraphs, withoutScenesToldTwice } from "@/lib/dm/retold-logic";
import { withoutRetellings, withQuestionsOnce } from "@/lib/dm/turn-parts-logic";
import { withoutSpeechesToldTwice } from "@/lib/dm/told-speech-logic";
import { withoutSpentOffers } from "@/lib/dm/spent-offers-logic";
import { withoutHandingOver, withoutLongDashes } from "@/lib/dm/habit-repair-logic";
import { tagsInPresent, withoutLoneStars } from "@/lib/dm/text-repair-logic";
import { spentTurn, turnLeft } from "@/lib/dm/turn-left";
import { withoutWrongTurnCalls, withoutTurnsAfterFight } from "@/lib/dm/turn-call-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { fightNames, getActiveEncounter } from "@/lib/db/encounters";
import { markToldLines } from "@/lib/dm/split-told";
import { settleTableWait } from "@/lib/dm/table-wait";
import { wakeDm } from "@/lib/dm/wake";
import { heardFromAfar } from "@/lib/dm/presence";
import { dmTurnTools, dmTurnTuning } from "@/lib/dm/turn-tools";
import { handleLocationCall } from "@/lib/dm/turn-location";
import { forgetToolsSent, playerLinesSinceDm, recentGmMessages, recentGmNarrations, tableSpelling, turnCalls, type TurnContext } from "@/lib/dm/turn-context";
import { takeToTheRoad } from "@/lib/dm/on-the-road";

// Whether a reply is owed to a group the scene is not with, once this one is
// written: the turn that follows cuts to them.
function sceneOwesReply(campaign: Campaign): boolean {
  return Boolean(sceneCutDue(campaign, listRecentMessages(campaign.id, 60)));
}

// The last thing a player said and what their sheet can cast, so an empty
// turn can tell them what their message was missing (src/lib/dm/empty-turn.ts).
function emptyTurnPlayer(context: TurnContext): EmptyTurnPlayer | null {
  const last = [...listRecentMessages(context.campaign.id, 20)]
    .reverse()
    .find((message) => message.authorType !== "system");
  if (!last || last.authorType !== "player") {
    return null;
  }
  const sheet = last.characterId ? context.sheetsById.get(last.characterId) : undefined;
  const casting = sheet?.spellcasting ?? null;
  return {
    text: last.content,
    spells: casting
      ? [...allSpellNames(casting), ...(casting.pending ?? []), ...(casting.spellbook ?? [])]
      : [],
    levelOf: (spell) =>
      spellLevelOf(spell) ?? findSpellByName(spell, spellAuthorsFor(context.campaign))?.level ?? null,
    notReady: (spell) => notReadyReason(casting, spell, sheet?.class)?.error ?? null,
  };
}

export function finalize(context: TurnContext, turn: DmTurn, failed: string, spoken: readonly SpokenLine[]) {
  const campaignId = context.campaign.id;
  // The place a player's reply, or a table note the turn's own tools
  // posted, made this narration take (src/lib/dm/narration-slot.ts). The
  // message sits in that slot; its event still takes a fresh seq, since
  // every client has already seen events past the slot and would drop an
  // older one. `slot.person` says whether a person posted while it ran.
  const slot = takeNarrationSlot(campaignId, turn.id);
  const claimed = slot.seq;

  if (failed) {
    haltDmTurn(campaignId, turn, failed, claimed);
    return;
  }

  // Mark a player whisper answered only when its sender actually received a
  // reply this turn (ensureWhisperReplies guarantees one, real or fallback),
  // or when it is unanswerable (its character is gone). A whisper with no
  // reply stays pending so the next turn retries instead of it vanishing.
  // Failed turns return above, so they stay pending too.
  if (turn.playerWhisperIds.length) {
    const answeredWhisperIds = listPendingPlayerWhispers(campaignId)
      .filter(
        (whisper) =>
          turn.playerWhisperIds.includes(whisper.id) &&
          (!whisper.characterId ||
            turn.answeredWhisperCharacterIds.includes(whisper.characterId)),
      )
      .map((whisper) => whisper.id);
    markPlayerWhispersAnswered(answeredWhisperIds, turn.id);
  }

  // A purely private exchange (whispers in, send_whisper out, no narration,
  // no rolls the table is sent) writes nothing to the shared chat; the
  // fallback line below would leak that a secret exchange happened at all.
  // A roll behind the screen is no reason to speak: the tool that answered
  // the whisper may have thrown one (romance_advance's consent die), and it
  // is on the turn like every other roll of a GM call (roll-record.ts).
  const tableRolls = turn.rollIds.some((id) => {
    const visibility = getRoll(id)?.visibility;
    return visibility === "public" || visibility === "blind";
  });
  if (turn.playerWhisperIds.length && !turn.narrationParts.join("").trim() && !tableRolls) {
    if (claimed !== null) {
      // Nothing takes the slot a player's message reserved; the draft
      // bubble stops pointing at it.
      publishEphemeral(campaignId, "dm_draft_seq", { seq: null });
    }
    setDmStatus(campaignId, "idle");
    turn.status = "done";
    saveDmTurn(turn);
    return;
  }

  // Persist the turn: narration segments joined, roll markers appended so
  // the UI renders dice cards inline between narration and interpretation.
  // What the table reads keeps the fight's bookkeeping out of the story and
  // says each sentence once (src/lib/dm/narration-tidy-logic.ts). Any
  // marker already in a part is the model's own (the rescue's and the
  // guard's rewrite included), never one of the real ones placed below.
  // A paragraph pasted from one of the GM's newest passages is not told
  // again (issues 1104 and 1109).
  // Nor is a player's own line of this beat, copied out as a paragraph.
  // And whose move it is comes from the server: the narration's own turn
  // calls are held to the fight's pointer (turn-call-logic.ts).
  const fighting = Boolean(getActiveEncounter(campaignId));
  const fighters = fighting ? fightNames(campaignId, turn.createdAt) : [];
  // Who fought in a fight this turn ended: nobody has a turn left (issue 1689).
  const endedFight = { names: fighting ? [] : fightNames(campaignId, turn.createdAt), language: campaignLanguage(campaignId) };
  const heldTurn = { names: fighters, holder: turnCallHolder(context.campaign, turn), language: campaignLanguage(campaignId) };
  // Nor a paragraph told again in another tense, nor a player's own line
  // quoted back inside the reply, nor a scene two calls of the turn both told
  // (retold-logic.ts).
  // Nor a speech an earlier scene already gave, set into a new paragraph
  // (told-speech-logic.ts).
  // Nor a beat two passages of this turn both told, nor the same question to
  // the table twice (turn-parts-logic.ts).
  // Nor a swing or a bonus action offered to a hero who has none left on this
  // turn (spent-offers-logic.ts). Slips of the pen last (text-repair-logic.ts),
  // with the habits no note breaks (habit-repair-logic.ts).
  const narrationParts = withoutSpentOffers(withQuestionsOnce(withoutRetellings(withoutRetoldParagraphs(withoutEchoedLines(withoutSpeechesToldTwice(withoutRepeatedParagraphs(withoutEarlierPassages(
    withoutPlayerEchoes(
      withoutScenesToldTwice(tableNarrationParts(
        turn.narrationParts,
        fightNames(campaignId, turn.createdAt),
        campaignLanguage(campaignId),
        listSheets(campaignId).map((sheet) => sheet.name),
        tableSpelling(context.campaign),
      )).map((part) => withoutTurnsAfterFight(withoutWrongTurnCalls(part, heldTurn), endedFight)).filter(Boolean),
      playerLinesSinceDm(campaignId).map((line) => line.content),
    ),
    recentGmNarrations(campaignId),
  ), recentGmMessages(campaignId)), recentGmMessages(campaignId), playerLinesSinceDm(campaignId).map((line) => line.content)), playerLinesSinceDm(campaignId).map((line) => line.content)), recentGmNarrations(campaignId)))), spentTurn(turnLeft(campaignId))).map((part, index, parts) => {
    const mended = withoutLongDashes(tagsInPresent(withoutLoneStars(part), campaignLanguage(campaignId)), campaignLanguage(campaignId));
    // The line that hands the turn over closes the message, not a passage.
    return index === parts.length - 1 ? withoutHandingOver(mended, campaignLanguage(campaignId)) : mended;
  });
  let content = narrationParts.join("\n\n").trim();
  if (!content) {
    // A refused player action says why instead of the bare fallback line.
    content = emptyTurnLine(turn.conversation, emptyTurnPlayer(context), tableRolls);
  }
  if (turn.rollIds.length && narrationParts.length > 1) {
    const lastPart = narrationParts[narrationParts.length - 1];
    const earlier = narrationParts.slice(0, -1).join("\n\n");
    content = `${earlier}\n\n${turn.rollIds.map((id) => `[roll:${id}]`).join("\n")}\n\n${lastPart}`;
  } else if (turn.rollIds.length) {
    content = `${turn.rollIds.map((id) => `[roll:${id}]`).join("\n")}\n\n${content}`;
  }

  // The players parted the party this turn and nothing recorded it (issue
  // 951): the server makes the move their words named, before the narration
  // is stored, so what those left behind said in this beat is still owed an
  // answer (party-split-logic.ts MoveInput heard). Either way the read is
  // spent with the turn it was read for.
  const owedMove = partingOwed(context.campaign);
  if (owedMove) {
    handleLocationCall(context.campaign, "move_party", JSON.stringify(owedMove), false, true);
  }
  clearParting(campaignId);
  // What this reply already played out of theirs is not played again.
  markToldLines(context.campaign, turn, content);

  const lastPlayerInput = playerLinesSinceDm(campaignId).findLast((line) => claimed === null || line.seq < claimed);
  const questRead = lastPlayerInput && !lastPlayerInput.intent && !saidAloud(lastPlayerInput.content) && !lastPlayerInput.content.startsWith("(ooc)")
    ? separateQuestLogTail(lastPlayerInput.content)
    : null;
  // Persist the arrival only once the map agrees. Check after both a normal
  // move_party and the established parting settlement; neither is replaced
  // by a guess about prose. A concurrent player's next move is not this turn.
  // A move this turn made is the map agreeing, whatever name the narrator
  // gave the place: "Hafen von Graufurt" typed and "Graufurts Hafen" moved
  // to lost a confirmed arrival to the name check.
  const movedThisTurn = Boolean(owedMove) || movedParty(turn.conversation, []);
  if (lastPlayerInput && !movedThisTurn) {
    const checkedArrival = withoutUnconfirmedArrival(
      content,
      lastPlayerInput.content,
      getCurrentLocation(campaignId)?.name ?? null,
      campaignLanguage(campaignId),
      tableT(context.campaign)("The change of location has not been confirmed on the map."),
    );
    if (checkedArrival !== content) {
      // The discarded continuation may have followed real roll cards. Keep
      // those cards, but do not leak speech read from discarded paragraphs.
      const missingCards = turn.rollIds.map((id) => `[roll:${id}]`).filter((card) => !checkedArrival.includes(card));
      content = [checkedArrival, ...missingCards].join("\n\n");
      spoken = spoken.filter(({ line }) => checkedArrival.includes(line));
    }
  }

  const ritualOutcomes = sharedRitualOutcomes(
    turnCalls(turn.conversation, []),
    new Set(context.sheets.map((sheet) => sheet.id)),
    {
      publicInput: playerLinesSinceDm(campaignId).length > 0,
      playerWhispers: turn.playerWhisperIds.length > 0,
      splitParty: elsewhereBySheet(campaignId, context.sheets).size > 0,
    },
  );
  const imageEnabled =
    context.campaign.settings.imageGenerationEnabled && context.campaign.settings.autoImages;
  // Made a pop scare by a startling sting in this turn, and this table
  // plays them, and has not just had one (src/lib/dm/scare.ts): otherwise
  // an ordinary picture, and the sting the scare took plays now.
  const scare = imageEnabled && turn.imageArgs?.prompt ? scareForRequest(context.campaign, turn.imageArgs) : undefined;
  if (!scare && turn.imageArgs?.scare && turn.imageArgs.sting) {
    playHeldSting(campaignId, turn.imageArgs.sting);
  }
  const pictureRequest: ImageRequest | undefined =
    imageEnabled && turn.imageArgs?.prompt
      ? {
          needed: true,
          prompt: turn.imageArgs.prompt,
          mode: context.campaign.settings.imageMode,
          backend: context.campaign.settings.imageBackend,
          aspect: context.campaign.settings.aspect,
          reason: turn.imageArgs.reason,
          characterIds: [],
          ...(scare ? { scare } : {}),
        }
      : undefined;
  // A model that made no scare of its own leaves the moment to be read once
  // it is told (scare-judge.ts): its picture is held off the passage until
  // then, so a scare shows no placeholder first.
  const judging = !scare && imageEnabled && turn.actor === "ai" && scareCouldLand(context.campaign);
  const seq = claimed ?? allocateSeq(campaignId);
  const message = insertCampaignMessage({
    campaignId,
    seq,
    authorType: "dm",
    content,
    imageRequest: judging ? undefined : pictureRequest,
    locationId: turn.locationId ?? undefined,
    // Links the narration back to the conversation it came from so the lead
    // can reroll its prose (src/lib/dm/renarrate.ts) without re-running the
    // turn's tools.
    dmTurnId: turn.id,
    speech: modelTextLines(context.campaign, content, spoken),
    afar: heardFromAfar(turn.id),
    ritualOutcomes,
  });
  publishWithSeq(campaignId, claimed === null ? seq : allocateSeq(campaignId), "message_added", { message });
  // Told setting out and not arriving, they are on the way (on-the-road.ts):
  // after the passage, whose speakers waved them off at the place they left.
  if (turn.actor === "ai" && takeToTheRoad(context.campaign, { told: seq })) {
    markToldLines(context.campaign, turn, content);
  }
  if (questRead) {
    const reportSeq = allocateSeq(campaignId);
    const report = insertCampaignMessage({ campaignId, seq: reportSeq, authorType: "system", glyph: "system-party",
      content: oocAnswer(questLogReadback(listQuests(campaignId), questRead.scope, tableT(context.campaign))) });
    publishWithSeq(campaignId, reportSeq, "message_added", { message: report });
  }
  setDmStatus(campaignId, "idle");
  // A quest held back for a name the story has now said goes on the log
  // (src/lib/dm/held-threads.ts).
  releaseHeldThreads(campaignId, message.content);
  // Whoever spoke to the party in it has met them (issue 580).
  if (meetSpeakers(context.campaign, message.speech ?? [])) {
    publishEphemeral(campaignId, "relationships_updated", {});
  }
  // A companion's conscience move the table is owed and this narration did
  // not say (issue 615): their own line, right after it in the transcript.
  // Not when a person posted while the turn ran (the narration took the slot
  // above their move, narration-slot.ts): a line of the GM's below their
  // move would make it look answered, and the follow-up turn would skip it.
  // The next narration, which answers it, says the line then.
  const voiced = voiceOwedConscience(context.campaign, message, { post: !slot.person });
  // The scene a romance's other side was due to start, read against this
  // narration, and the next one chosen (issue 643).
  readRomanceScene(context.campaign, message, { handedNow: false });

  // Combat bookkeeping: if the current PC's turn was adjudicated, hand the
  // initiative pointer to the next living PC now, after the narration
  // landed, so the server's next-turn note follows it in the transcript.
  // Runs before the hold below so a hold wraps the NEW turn's floor.
  advanceAfterTurn(context.campaign, turn);
  // A creature the backstop played waits on a watcher or a seat's dice
  // (backstop-calls.ts): the turn waits with it, and its close goes on once
  // the answer is in (backstop-resume.ts).
  const backstopHeld = backstopWaiting(turn.id);

  // Held responses: after a successful narration the table is locked for
  // discussion until the lead releases. A spotlight set this turn becomes
  // the floor that takes effect on release.
  if (context.campaign.gameSettings.holdSubmissions) {
    const current = getFloor(campaignId);
    if (current.mode !== "hold") {
      const held = { mode: "hold" as const, next: current };
      setFloor(campaignId, held);
      publishPersisted(campaignId, "floor_changed", { floor: held });
    }
  }

  // Wait for the table: the narration opens a new beat, so every seat is told
  // who the DM now waits on. Posts made while this turn wrote count already,
  // and if they are the whole table the next turn wakes at once.
  // Not while the backstop waits: the turn that would wake would find this
  // one still open (resumeBackstop wakes it).
  const owesOthers = sceneOwesReply(context.campaign);
  if (backstopHeld) {
    // Woken by resumeBackstop once the pass is done.
  } else if (settleTableWait(campaignId)) {
    wakeDm(campaignId);
  } else if (owesOthers) {
    // A move by someone elsewhere in a split party waited while this reply
    // was written (issue 951): the next turn cuts to them.
    wakeDm(campaignId);
  }

  if (judging) {
    void judgeTurnScare(context.campaign, message.id, message.content, pictureRequest ?? null, fightBegan(turnCalls(turn.conversation, [])));
  } else if (message.imageRequest && imageProducerReady(context.campaign.settings)) {
    void fulfillAutoImage(campaignId, message.id, message.imageRequest, context.campaign.settings);
  }
  if (context.campaign.gameSettings.ttsEnabled) {
    void enqueueNarrationAudio(
      campaignId,
      message.id,
      message.content,
      message.speech,
      context.campaign.gameSettings,
    );
    // Queued after the narration's own audio, so the table hears them in the
    // order it reads them.
    for (const said of voiced) {
      void enqueueNarrationAudio(campaignId, said.id, said.content, said.speech, context.campaign.gameSettings);
    }
  }

  turn.status = backstopHeld ? "awaiting_rolls" : "done";
  saveDmTurn(turn);
  if (backstopHeld) {
    setDmStatus(campaignId, "awaiting_rolls");
  }
  forgetToolsSent(turn.id);
  // A fight begun or ended, or a companion who joined, changes the next
  // turn's first message: the narrator reads it now, while the table reads.
  // Not when the turn that follows cuts to others of a split party: it opens
  // at another place, and this one's scene read ahead is a read thrown away
  // in front of it (arc run 2026-12-28, #77).
  if (!owesOthers) {
    warmNextTurnFor(campaignId);
  }
  void prepareSceneNotes(campaignId);
}

// The next turn's first call as the table stands now, sent ahead when the
// narrator does not hold it (src/lib/dm/turn-warmup.ts).
export function warmNextTurnFor(campaignId: string) {
  const after = getCampaignById(campaignId);
  if (after && narratorKeepsPromptStart(after.settings)) {
    const tuning = dmTurnTuning(after);
    warmNextTurn(campaignId, {
      tools: dmTurnTools(after, Boolean(getActiveEncounter(campaignId)), after.settings.imageGenerationEnabled && after.settings.autoImages, tuning.leanTools, tuning.steadyTools),
      thinking: tuning.thinking,
      wordsDecide: tuning.toolProfile === "compact" || tuning.briefRules,
      steadyRules: tuning.steadyTools,
      prefix: (rules) => nextTurnPrefix(campaignId, rules),
    });
  }
}

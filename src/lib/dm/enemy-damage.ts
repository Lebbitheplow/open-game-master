import { TURNS_OVER } from "@/lib/dm/turn-call-logic";
import { noteMarkFell } from "@/lib/dm/attack-marks";
import { stillOnLine } from "@/lib/dm/fight-end-conditions-logic";
import { feedItemGrowth } from "@/lib/dm/item-growth";
import { foeFell } from "@/lib/dm/foe-falls";
import { settleDroppedOnFightEnd } from "@/lib/db/dropped-items";
import { gatherFallenGear } from "@/lib/dm/fallen-gear";
import { layFlamesOnDeath } from "@/lib/dm/cauterizing-flames";
import { recordTrigger } from "@/lib/dm/last-save";
import { darkFantasyOnDeath } from "@/lib/dm/genre-a-dark-fantasy-deaths";
import { currentActor, currentStriker } from "@/lib/dm/acting-party";
import { thunderboltPush } from "@/lib/dm/thunderbolt-strike";
import { disarmFightEvents } from "@/lib/db/fight-events";
import { endFightEffects, endFoeEffects } from "@/lib/db/active-effects";
import { getFloor, setFloor, type Campaign } from "@/lib/db/campaigns";
import { burnWebUnder } from "@/lib/dm/zone-cast";
import { lightOil } from "@/lib/dm/gear-zones";
import { endEncounter, getActiveEncounter, getEncounter, getEnemy, listEnemies, patchEnemyHp, saveEncounter, setEnemyConcentration, type Encounter, type EncounterEnemy, patchEnemyConditions } from "@/lib/db/encounters";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { settleDying } from "@/lib/dm/death";
import { dyingLeftAlone, isDying, MOST_SAVES_TO_SETTLE } from "@/lib/dm/death-logic";
import type { DmTurn } from "@/lib/db/dm-turns";
import { restoreOwnForm, setEnemyKit } from "@/lib/db/enemy-form";
import { recordEncounterSummary } from "@/lib/dm/encounter-summary-store";
import { atTheFight } from "@/lib/dm/fight-away-logic";
import { getBattleMapForEncounter, removeTokenByRef } from "@/lib/db/battle-maps";
import { publishEphemeral, publishPersisted, publishWithSeq } from "@/lib/events";
import { closeFallenFoes } from "@/lib/dm/party-bonds";
import { searchesTheField } from "@/lib/srd/ammunition";
import { leaveSpoils } from "@/lib/dm/hoard";
import { prizeLine } from "@/lib/dm/kit-logic";
import { plainAttackName } from "@/lib/bestiary/attack-text";
import { carriedLine, searchedBlock } from "@/lib/dm/carried-logic";
import { recoverAmmo } from "@/lib/dm/ammo-tally";
import { alliesTakeBack } from "@/lib/dm/ally-thrown";
import { clearSpellConditionsByName } from "@/lib/dm/concentration";
import { spellEffectsOnEnemyDamage } from "@/lib/dm/spell-effects";
import { copyNamed, enemyDamageMath, fightOverLine } from "@/lib/dm/encounter-logic";
import { insertCampaignMessage } from "@/lib/db/messages";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { damageAdjust, removeConditions, resistsAllDamage } from "@/lib/dm/condition-logic";
import { BURNING_OIL_DAMAGE, COVERED_IN_OIL, oilCatches } from "@/lib/srd/gear-weapons";
import { enemyDefenseLines, meetEnemyPart } from "@/lib/dm/enemy-defenses";
import { authoredIgnoresResistance } from "@/lib/dm/authored-saves";
import { foeHealth, isKnockedOut, KNOCKED_OUT, knockedOutConditions } from "@/lib/dm/knockout";
import { pairWhenDown } from "@/lib/dm/enemy-rider-falls";
import { endConditionsHeldBy, endVowsOn } from "@/lib/dm/enemy-conditions";
import { abilityRefusal, enemyHpCap, findMonsterAbility, hasTrait, REGENERATION_STOPPED, regenerationOf, spendAbility } from "@/lib/dm/monster-abilities";
import { absorbs, relentlessThreshold } from "@/lib/dm/monster-traits";
import { fallsRegenerating, regeneratingDown } from "@/lib/dm/regeneration";
import { rollEnemySave } from "@/lib/dm/forced-save";
import { dieParts, dieSaid, foeTarget, saveSaid } from "@/lib/roll-parts";
import { settleFrenzies } from "@/lib/dm/frenzy";
import { endRagesAtFightEnd, endTurnBoundAtFightEnd } from "@/lib/dm/condition-tick";
import { settleFullThrottle } from "@/lib/dm/genre-b-steampunk-ends";
import { applyDmMutation } from "@/lib/dm/mutations";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { planDeathFx } from "@/lib/battlemap/fx-plan";
import { publishFx, tokenPosition } from "@/lib/dm/fx";
import { dismissGuestCompanions } from "@/lib/dm/companion-tools";
import { turncoatsAfterTheFight } from "@/lib/dm/departure";
import { followCombatAmbience } from "@/lib/dm/ambience-tools";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { unknownRef, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { sheetSide, standingOn } from "@/lib/dm/combatant";
import { applySheetFoeDamage, type SheetFoeBlow } from "@/lib/dm/sheet-foe-damage";
import { fallenFoeSheetsXp } from "@/lib/dm/sheet-foe";
import { wordedDmRoll } from "@/lib/dm/roll-card";
import { getClock } from "@/lib/db/clock";
import { paidShare, wakeHoursOf } from "@/lib/dm/foe-carry-logic";
import { releaseHeldSteps } from "@/lib/dm/romance-held";
import { finishCastingsAtFightEnd } from "@/lib/dm/long-casting";
import { freeFromCorpse, noteBlowFromInside, swallowFightEnd } from "@/lib/dm/swallow";
import { landWaits } from "@/lib/dm/retort-wait";
import { projectionDreadHeal } from "@/lib/dm/spirit-projection";
import { partyNpcRows, settleFoeNpcs, settlePartyNpcs } from "@/lib/dm/party-npcs-fight";
import { shiftEnemyPhase } from "@/lib/dm/enemy-phase";
import { hostilesNotIn, outsiderRefusal, takenOutLine } from "@/lib/dm/cast-foes";
import { neverFoughtLine, partyPrevailed } from "@/lib/dm/cast-foes-logic";
import { idMeant } from "@/lib/dm/id-copy-logic";
import { moraleAfterBlow } from "@/lib/dm/morale";
import { endOrders } from "@/lib/dm/undead-command";
import { earnsExperience } from "@/lib/dm/story-xp-logic";

// The single server-side path for damage landing on an enemy. Used by the
// damage_enemy tool AND by damage rolls carrying targetEnemyId, which the
// server applies the moment the dice land so the enemy card can never lag
// the narration. Also home to encounter finishing, shared with the turn
// loop. This module must not import encounter-tools (the import points the
// other way, same rule as map-tools).

export function publishEncounter(campaignId: string) {
  publishPersisted(campaignId, "encounter_updated", {
    encounter: activePublicEncounter(campaignId),
  });
}

export function resolveEnemyRef(encounterId: string, ref: string): EncounterEnemy | null {
  const trimmed = ref.trim();
  if (!trimmed) {
    return null;
  }
  const direct = getEnemy(trimmed);
  if (direct && direct.encounterId === encounterId) {
    return direct;
  }
  const enemies = listEnemies(encounterId);
  const named = enemies.find((enemy) => copyNamed(enemy.displayName, textKey(trimmed)));
  if (named) {
    return named;
  }
  const meant = idMeant(trimmed, enemies.map((enemy) => enemy.id));
  return enemies.find((enemy) => enemy.id === meant) ?? null;
}


// The refusal of an enemy ref resolveEnemyRef found nothing for, listing the
// enemies still standing in the fight.
export function unknownEnemyRef(encounterId: string, field: string, ref: string | undefined, tail = ""): ToolError {
  // Somebody of the story who is not in the fight is told apart from a
  // wrong id (cast-foes.ts).
  const encounter = getEncounter(encounterId);
  const outsider = encounter ? outsiderRefusal(encounter.campaignId, encounter, ref, tail) : null;
  if (outsider) {
    return outsider;
  }
  const living = listEnemies(encounterId).filter((enemy) => enemy.status === "alive");
  const words = [encounter ? takenOutLine(encounter, ref) : null, tail].filter(Boolean).join(" ");
  return unknownRef(field, ref, living.map((enemy) => ({ id: enemy.id, name: enemy.displayName })), words);
}

// The one line that says a fight is over, and names who is still dying
// (fightOverLine). `rolledOut`: the fight's end rolls out the saves of the
// dying nobody is left standing to tend (finishEncounter), each its own
// line, so those are not promised saves to come. Called once per end, by
// whatever ended it; a lost fight says so in its own words (partyFallen).
export function sayFightOver(campaign: Campaign, encounter: Encounter, rolledOut: boolean) {
  const party = listSheets(campaign.id).filter((sheet) => sheetSide(encounter, sheet.id) === "party");
  const alone = new Set(rolledOut ? dyingLeftAlone(party).map((sheet) => sheet.id) : []);
  const content = fightOverLine(party.filter((sheet) => isDying(sheet) && !alone.has(sheet.id)).map((sheet) => sheet.name));
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-battle", content });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

export function finishEncounter(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  outcome: string,
  given: CharacterSheet[],
  givenById: Map<string, CharacterSheet>,
): Record<string, unknown> {
  // A fight ends once. A handler holding a copy read before the fight ended
  // (issue 1492: the narrator's end_encounter after a fight a companion's
  // swing had already won) paid its XP and told its end a second time.
  const stored = getEncounter(encounter.id);
  if (stored && stored.status !== "active") {
    return { encounterOver: true, alreadyEnded: true, outcome: stored.outcome };
  }
  // The whole table, whoever's call ended the fight: the earners are read
  // from it, and a call handed only the sheet that struck (a companion's
  // automatic turn) gave that one the fight's XP alone (issue 1491). The
  // copies the call was handed stand for their own sheets.
  const sheets = listSheets(campaign.id).map((sheet) => givenById.get(sheet.id) ?? sheet);
  for (const sheet of given) {
    if (!sheets.some((each) => each.id === sheet.id)) {
      sheets.push(sheet);
    }
  }
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  // An answer still waiting on the reaction to a hit lands before the fight
  // ends (retort-wait.ts): the creature dies as the hit stood. Ended first,
  // the answer was dropped and the creature left the fight alive.
  landWaits(campaign, turn, { holdVictory: true, tell: true });
  const enemies = listEnemies(encounter.id);
  // Survivors scatter when the fight ends without their deaths. One lying
  // knocked out goes nowhere (issue #667): it stays where it fell, and a
  // later fight finds it as the blow left it.
  if (outcome === "enemies_fled" || outcome === "truce" || outcome === "party_fled") {
    for (const enemy of enemies) {
      if (enemy.status === "alive" && !isKnockedOut(enemy)) {
        patchEnemyHp(enemy.id, enemy.currentHp, "fled");
      }
    }
  }
  // When it ended on the world clock, so a foe who comes back to a later
  // fight has had the time since (foe-return.ts, issue #667).
  endEncounter(encounter.id, outcome, getClock(campaign.id).instant);
  // The table is told first, before what the end brings (issue 713).
  if (outcome !== "party_defeated") {
    sayFightOver(campaign, encounter, true);
  }
  const { itemsLeft, gearBack, swallowedOut } = settleFightState(campaign, encounter.id);
  // A spell of a minute or more still being cast takes effect as the fight
  // ends, its slot spent then (long-casting.ts finishCastingsAtFightEnd).
  const castingsFinished = finishCastingsAtFightEnd(campaign);

  // Half the ammunition spent in the fight is recovered from the field
  // (PHB). Only ever non-empty when the `ammunition` variant rule is on, so
  // a table that never asked for it pays nothing here.
  const ammoRecovered = searchesTheField(outcome) ? recoverAmmo(encounter) : {};
  // The weapons the party's allies threw come back to them (ally-thrown.ts).
  const thrownBack = searchesTheField(outcome) ? alliesTakeBack(encounter) : [];
  // Told to the table: the quiver on the sheet fills again with no word of
  // why, and half of what was loosed is gone for good (SRD 5.1, Ammunition).
  const gathered = [
    ...Object.entries(ammoRecovered).map(([line, count]) => {
      // "Pip: Arrows (16)" is the owner and their quiver line as it reads now.
      const at = line.indexOf(": ");
      return `${line.slice(0, at)} recovers ${count} of the ${line.slice(at + 2).replace(/\s*\(\d+\)\s*$/, "")} they loosed`;
    }),
    ...thrownBack,
  ];
  if (gathered.length) {
    const seq = tableNoteSeq(campaign.id);
    const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "system-party", content: `Gathered from the field after the fight: ${gathered.join("; ")}.` });
    publishWithSeq(campaign.id, seq, "message_added", { message });
  }

  // What the fight was worth: every enemy row (a creature the party turned
  // with a Dominate spell was overcome all the same), and every character
  // who fell fighting on the foes' side (sheet-foe.ts).
  // Those the party beat pay in full, those who got away or made terms half
  // (foe-carry-logic.ts paidShare).
  const worth =
    enemies.reduce((sum, enemy) => sum + enemy.xp * paidShare(outcome, enemy.status === "dead" || isKnockedOut(enemy)), 0) +
    fallenFoeSheetsXp(campaign.id, encounter) * paidShare(outcome, true);
  // A foe come back from an earlier fight carries only the XP that fight
  // left unpaid (foe-carry-logic.ts owedXp), so its row's xp is already net.
  // The dead take no share: what the fight was worth is split among those
  // who lived through it. Only the party's side earns it: a character who
  // fought against the party has no share in beating itself.
  // Nor does a character who never came (issue 740), nor a steed or a
  // summoned creature (story-xp-logic.ts earnsExperience).
  const earners = atTheFight(encounter, sheets).filter((sheet) => earnsExperience(sheet) && !(getSheetById(sheet.id) ?? sheet).deathSaves?.dead && sheetSide(encounter, sheet.id) === "party");
  const xpEach = earners.length ? Math.floor(worth / earners.length) : 0;
  let xpResult: Record<string, unknown> = {};
  if (xpEach > 0) {
    xpResult = applyDmMutation(
      campaign,
      turn.id,
      "award_xp",
      JSON.stringify({
        characterIds: earners.map((sheet) => sheet.id),
        amount: xpEach,
        reason: outcome === "victory" ? "encounter victory" : `encounter ended: ${outcome}`,
      }),
      sheets,
      sheetsById,
    ).result;
  }

  // After the fight: the card the table sees and the line the chapter keeps
  // (encounter-summary-store.ts).
  // Read again: the survivors scattered above are fled now, and the card
  // counts them so.
  recordEncounterSummary(campaign.id, encounter, outcome, listEnemies(encounter.id), sheets);
  const { guestsGone, turncoats, foesMourned, answersOwed, npcsHurt } = afterTheFight(campaign, encounter, enemies);
  // The end of initiative is not the end of dying. With nobody on the
  // party's side left conscious, no one can stabilize the fallen, so their
  // saves are rolled out now, in order, as the pointer would have rolled
  // them (death.ts settleDying).
  const party = listSheets(campaign.id).filter((sheet) => sheetSide(encounter, sheet.id) === "party");
  const deathSaves = dyingLeftAlone(party).flatMap((sheet) => settleDying(campaign, sheet.id, MOST_SAVES_TO_SETTLE, turn.id));
  const stillDying = party.filter((sheet) => isDying(getSheetById(sheet.id) ?? sheet)).map((sheet) => sheet.name);
  // The foes left lying knocked out: the GM is told who, with the id that
  // brings one into a later fight as they are (issue #667: nothing said so,
  // and the next fight made them fresh).
  const allies = new Set(partyNpcRows(encounter, listEnemies(encounter.id)).map((row) => row.id));
  const spared = listEnemies(encounter.id).filter((enemy) => isKnockedOut(enemy) && !allies.has(enemy.id));

  // Won, with somebody hostile here who was never in it: the storyteller
  // hears it as the fight ends, not after it has brought the fallen back
  // (issue 1567).
  const neverFought = partyPrevailed(outcome) ? neverFoughtLine(hostilesNotIn(campaign, encounter).map((npc) => npc.name)) : "";

  // What the beaten leave behind, already on the sheets (hoard.ts, #39).
  const treasure = leaveSpoils(campaign, turn, encounter, outcome, listEnemies(encounter.id).filter((enemy) => !allies.has(enemy.id)), earners);

  // And the best weapon of a scavenged kit, if its holder is beaten and the
  // party holds the field (kit-logic.ts, issue 1500).
  const searched = searchesTheField(outcome)
    ? listEnemies(encounter.id).filter((enemy) => (enemy.status === "dead" || isKnockedOut(enemy)) && !allies.has(enemy.id))
    : [];
  const prize = prizeLine(searched);
  // And what their author placed on the beaten (carried-logic.ts, issue
  // 1500, magic items on enemies): theirs to take by the same rule.
  const carried = carriedLine(searched);
  // Told once: a foe spared here may be back in a later fight, and leaves
  // nothing a second time.
  for (const enemy of searched) {
    const left = searchedBlock(enemy.stats);
    if (left !== enemy.stats && enemy.status !== "dead") {
      setEnemyKit(enemy.id, left, enemy.stats.kit ? plainAttackName(enemy.displayName) : enemy.displayName);
    }
  }

  // What still holds each hero, as the sheets stand now: a foe's end reads
  // as the end of what it did (fight-end-conditions-logic.ts).
  const stillOn = stillOnLine(party.map((sheet) => getSheetById(sheet.id) ?? sheet).filter((sheet) => !sheet.deathSaves?.dead).map((sheet) => ({ name: sheet.name, conditions: sheet.conditions })));

  return {
    encounterOver: true,
    // The blow that ends a fight is most often struck in the middle of its
    // striker's turn, and the narrator closed on what was left of it (issue 1689).
    turnsOver: TURNS_OVER,
    ...(neverFought ? { stillStanding: neverFought } : {}),
    ...(stillOn ? { stillOn } : {}),
    ...(deathSaves.length ? { deathSaves } : {}),
    ...(stillDying.length
      ? {
          dying: `${stillDying.join(", ")} still dying at 0 HP: the server rolls a death save for each every 6 seconds of game time until they are stable or dead. A standing ally can stabilize them now (stabilize, which rolls the DC 10 Medicine check) or heal them.`,
        }
      : {}),
    ...(Object.keys(ammoRecovered).length ? { ammoRecovered } : {}),
    ...(thrownBack.length ? { thrownBack } : {}),
    ...(itemsLeft.length
      ? { itemsLeft: `On the ground after the fight: ${itemsLeft.join("; ")}. The party can collect them (handle_item pick_up).` }
      : {}),
    ...(gearBack.length ? { gearBack: `Let go of as they fell, now ${gearBack.join("; ")}.` } : {}),
    ...(swallowedOut ? { swallowedOut } : {}),
    outcome,
    ...(guestsGone.length
      ? {
          guestsDismissed: `${guestsGone.join(", ")} left with the scene; narrate the parting.`,
        }
      : {}),
    ...(turncoats.length ? { turncoats: turncoats.join(" ") } : {}),
    ...(foesMourned.length
      ? { bondsClosed: `Every bond with ${foesMourned.join(" and ")} is closed: they died in the fight.` }
      : {}),
    ...(answersOwed.length ? { answerOwed: answersOwed.join(" ") } : {}),
    ...(npcsHurt?.length ? { alliesFallen: `Their record now says: ${npcsHurt.join("; ")}. Narrate it.` } : {}),
    ...(spared.length
      ? {
          spared: `Left lying knocked out, unconscious and stable: ${spared
            .map((enemy) => {
              const hours = wakeHoursOf(enemy.conditionMeta);
              return `${enemy.displayName} [enemyId=${enemy.id}] (comes to with 1 hit point in about ${hours} hour${hours === 1 ? "" : "s"})`;
            })
            .join("; ")}. To bring one into a later fight as they are, pass returning=<enemyId>.`,
        }
      : {}),
    ...(castingsFinished.length ? { castingsFinished: castingsFinished.join(" ") } : {}),
    ...(xpEach > 0 ? { xpAwarded: `${xpEach} XP each` } : {}),
    ...(treasure ? { treasure } : {}),
    ...(prize ? { prize } : {}),
    ...(carried ? { carried } : {}),
    ...(typeof xpResult.levelUpAvailable !== "undefined"
      ? { levelUpAvailable: xpResult.levelUpAvailable }
      : {}),
  };
}

// What ends with a fight's state, however the fight ends: right after the
// encounter row closes, before the experience is shared out.
export function settleFightState(campaign: Campaign, encounterId: string): { itemsLeft: string[]; gearBack: string[]; swallowedOut: string | null } {
  // An effect set "until the fight ends" ends now (active-effects.ts).
  endFightEffects(campaign.id);
  // And what was laid on its foes (active-effects.ts endFoeEffects).
  endFoeEffects(campaign.id, listEnemies(encounterId).map((enemy) => enemy.id));
  // What waited on a turn of this fight ends with it (condition-tick.ts).
  endTurnBoundAtFightEnd(campaign);
  // A rage ends with the fight, by its own rule (condition-tick.ts).
  endRagesAtFightEnd(campaign);
  // The orders the undead were given for it too (undead-command.ts).
  endOrders(campaign);
  // A frenzy outliving its rage costs its level of exhaustion (frenzy.ts).
  settleFrenzies(campaign);
  // Full Throttle that ended with the fight burns its knight (genre-b-steampunk-ends.ts).
  settleFullThrottle(campaign);
  // Whoever is still inside a creature that swallowed them comes out, prone
  // (swallow.ts swallowFightEnd).
  const swallowedOut = swallowFightEnd(campaign, encounterId);
  // What a hero let go of as they fell unconscious and still lies there goes
  // back into their pack (fallen-gear.ts), before the rest is settled.
  const gearBack = gatherFallenGear(campaign);
  // What was dropped stays where it fell; what a fallen enemy held lies with
  // it (src/lib/db/dropped-items.ts, issue #424). Returns what lies there.
  return { itemsLeft: settleDroppedOnFightEnd(campaign.id, encounterId), gearBack, swallowedOut };
}

// What follows any fight's end, the lead's force-end included (issue 657):
// the floor opens, the table drops the fight, its music stops, guests go,
// turncoats are settled and the foes who died are mourned. The force-end
// route ended the fight with none of it, so the fight music played on and a
// guest ally stayed in the party; every way an encounter ends now comes
// through here.
export function afterTheFight(
  campaign: Campaign,
  encounter: Encounter,
  enemies: readonly EncounterEnemy[],
): { guestsGone: string[]; turncoats: string[]; foesMourned: string[]; answersOwed: string[]; npcsHurt?: string[] } {
  // What the fight's plan still held can no longer happen (fight-events.ts).
  disarmFightEvents(encounter.id);
  const floor = getFloor(campaign.id);
  if (floor.mode === "initiative" || (floor.mode === "hold" && floor.next.mode === "initiative")) {
    setFloor(campaign.id, { mode: "open" });
    publishPersisted(campaign.id, "floor_changed", { floor: { mode: "open" } });
  }
  publishPersisted(campaign.id, "encounter_updated", { encounter: null });
  // The fight is over, so the fight music is. Every way an encounter can
  // end comes through here, which is why the hook is here and not in the
  // end_encounter tool: a party wipe and a last enemy dropping are not
  // end_encounter calls.
  followCombatAmbience(campaign, false);
  // Clients drop their fogged map view; the archived rows stay for history.
  publishBattleMapUpdate(campaign.id);
  // Guest allies joined for this fight, so the fight ending writes them out;
  // lasting party companions stay. XP was already counted with them in.
  const guestsGone = dismissGuestCompanions(campaign, "the fight ended");
  // A lasting companion that fought against the party leaves, fell, or lies
  // at the party's mercy (issue 503, src/lib/dm/turncoat.ts).
  const turncoats = turncoatsAfterTheFight(campaign, encounter);
  // A foe the party knew who died in it is dead to every hero (issue 657).
  // An ephemeral like the companion tools send, so this module imports no
  // conscience.
  // The NPCs who fought beside the party are allies, not foes: their
  // record takes what the fight did to them (src/lib/dm/party-npcs-fight.ts).
  const fought = listEnemies(encounter.id);
  const allies = new Set(partyNpcRows(encounter, fought).map((row) => row.id));
  const npcsHurt = settlePartyNpcs(encounter, fought);
  // A tracked NPC killed on the other side is dead in their record as well.
  settleFoeNpcs(encounter, fought);
  const foesMourned = closeFallenFoes(campaign, enemies.filter((enemy) => !allies.has(enemy.id)));
  if (foesMourned.length) {
    publishEphemeral(campaign.id, "relationships_updated", {});
  }
  // A romantic step asked in the fight is owed its answer now (issue 640,
  // romance-held.ts): the GM is told here, on the turns after, and on a
  // person's console.
  const answersOwed = releaseHeldSteps(campaign);
  return { guestsGone, turncoats, foesMourned, answersOwed, ...(npcsHurt.length ? { npcsHurt } : {}) };
}

// Ends the encounter with victory XP once nobody on the foes' side is left
// in the fight: every enemy row there dead, fled or knocked out (a creature
// the party dominates fights for it and does not hold the fight open), and
// every character who turned on the party at 0 hit points (combatant.ts).
export function autoEndOnVictory(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): Record<string, unknown> {
  // Read fresh: the side exceptions are written apart from the encounter.
  const live = getActiveEncounter(campaign.id);
  const current = live && live.id === encounter.id ? live : encounter;
  if (standingOn(campaign.id, current, "foe").length) {
    return {};
  }
  return finishEncounter(campaign, turn, current, "victory", sheets, sheetsById);
}

// A blow on a character seen as a foe (sheet-foe-damage.ts), and the end of
// the fight when it was the last on the foes' side to fall. pc_attack's
// typed blow comes here with its parts (pc-attack-damage.ts landBlow).
export function applySheetFoeBlow(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  view: EncounterEnemy,
  blow: SheetFoeBlow,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  holdVictory = false,
): Record<string, unknown> {
  const landed = applySheetFoeDamage(campaign, turn, view, blow);
  const vows = landed.down || landed.dead ? endVowsOn(campaign, view.id) : [];
  if (vows.length) {
    landed.vowEnded = vows;
  }
  const fell = foeFell(campaign, encounter, view, landed);
  if (fell.length) {
    landed.subclassFeatures = fell;
  }
  if ((landed.down || landed.dead) && !holdVictory) {
    Object.assign(landed, autoEndOnVictory(campaign, turn, encounter, sheets, sheetsById));
  }
  return landed;
}

// Applies damage to a living enemy: resistance/immunity/vulnerability math
// from the stat block, HP patch, live enemy-card update, token removal and
// auto-victory on a kill. Returns the compact tool result.
export function applyEnemyDamage(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  enemy: EncounterEnemy,
  amount: number,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  damageType?: string,
  options?: {
    // The damage comes from a spell, a magic weapon, or strikes that count
    // as magical, so "from nonmagical attacks" on the stat block does not
    // cover it.
    magical?: boolean;
    // A melee blow meant to knock out (src/lib/dm/knockout.ts).
    nonlethal?: boolean;
    // Leave the fight open when the last foe falls: an opportunity attack
    // has no DM turn, so the end and its XP wait for the next one (ODM's
    // rule, test-enforce-movement).
    holdVictory?: boolean;
    // One of several creatures the same area or split strikes: the caller
    // tests the side's nerve once, when all of it has landed (morale.ts).
    holdMorale?: boolean;
    // A critical hit, which Undead Fortitude cannot save against.
    crit?: boolean;
    // Radiant damage riding a blow of several types (a sword's slashing and
    // Branding Smite's radiant), which lands untyped: Undead Fortitude cannot
    // save against it either.
    radiant?: boolean;
    // Not damage but death outright (exhaustion 6): no resistance halves it
    // and no Undead Fortitude holds it.
    death?: boolean;
    // A silvered or adamantine weapon (damage-logic.ts weaponMaterial).
    silvered?: boolean;
    adamantine?: boolean;
    // A spell's damage, or a weapon a good creature wields: the defences
    // that name them (an archmage's "damage from spells", a rakshasa's
    // vulnerability, damage-logic.ts BlowSource).
    spell?: boolean;
    goodWielder?: boolean;
    // Elemental Adept: the creature's resistance to this type does not
    // count (src/lib/srd/feat-combat.ts).
    ignoreResistance?: boolean;
    ignoreResistanceBy?: string;
    // Mage Slayer: a melee weapon hit from within 5 feet puts the caster's
    // concentration save at disadvantage (src/lib/srd/feat-combat.ts).
    concentrationDisadvantage?: boolean;
    // The types of a blow of several, which lands untyped (enemy-blow.ts):
    // its fire still catches oil and stops a troll's regeneration.
    blowTypes?: string[];
    // Each type's part of that blow, met already (enemy-blow.ts): what a
    // feature counting one type dealt reads (Spirit Projection's necrotic).
    blowParts?: Array<{ type: string; amount: number }>;
  },
): ToolResult {
  // A character fighting on the other side, seen as a foe (sheet-foe.ts):
  // the blow lands as harm lands on a character (sheet-foe-damage.ts), and
  // a fall may end the fight as a foe's does.
  if (isSheetFoe(enemy)) {
    const { magical, spell, silvered, adamantine, goodWielder, crit, nonlethal, death, holdVictory } = options ?? {};
    // Elemental Adept, Poisoner or Inescapable Destruction hold on a character too.
    const ignores = damageType && (options?.ignoreResistance || authoredIgnoresResistance(campaign.id, damageType, Boolean(options?.spell))) ? damageType : undefined;
    const blow = { amount, type: damageType ?? undefined, magical, spell, silvered, adamantine, goodWielder, ignoreResistanceTo: ignores, crit, nonlethal, death };
    return applySheetFoeBlow(campaign, turn, encounter, enemy, blow, sheets, sheetsById, holdVictory === true);
  }
  const typesOfBlow = [damageType ?? "", ...(options?.blowTypes ?? [])].join(" ");
  const fireBlow = /\bfire\b/i.test(typesOfBlow);
  // Oil (SRD 5.1 Adventuring Gear): "If the target takes any fire damage
  // before the oil dries (after 1 minute), the target takes an additional 5
  // fire damage from the burning oil." The coat burns once and is gone
  // (src/lib/dm/gear-weapon-hit.ts lays it).
  if (enemy.status === "alive" && oilCatches(enemy.conditions, fireBlow, amount)) {
    const dried = removeConditions(enemy.conditions, enemy.conditionMeta, [COVERED_IN_OIL]);
    patchEnemyConditions(enemy.id, dried.conditions, dried.meta);
    // A blow of several types lands untyped, its parts already met: the
    // oil's fire meets the creature's fire resistance on its own.
    const oil = damageType ? BURNING_OIL_DAMAGE : meetEnemyPart(campaign.id, enemy, BURNING_OIL_DAMAGE, "fire", { magical: true, partOfBlow: true }).amount;
    const burnt = applyEnemyDamage(campaign, turn, encounter, { ...enemy, conditions: dried.conditions, conditionMeta: dried.meta }, amount + oil, sheets, sheetsById, damageType, options);
    return burnt.error ? burnt : { ...burnt, burningOil: `The oil on ${enemy.displayName} catches: ${BURNING_OIL_DAMAGE} more fire damage, and the oil is burnt away.` };
  }
  // Inescapable Destruction (the acting Death cleric's necrotic), Elemental
  // Adept or Poisoner set the type's resistance aside; under water the block
  // resists fire, inside Silence it is immune to thunder (enemy-defenses.ts).
  const lines = enemyDefenseLines(campaign.id, enemy, damageType, options?.ignoreResistance ? (options.ignoreResistanceBy ?? "Elemental Adept") : null, Boolean(options?.spell));
  // Lightning, Fire or Acid Absorption (the golems): the damage heals it
  // instead (src/lib/dm/monster-traits.ts).
  if (!options?.death && absorbs(enemy.stats, damageType) && enemy.status === "alive") {
    const healed = Math.min(enemyHpCap(enemy), enemy.currentHp + Math.max(0, Math.floor(amount)));
    const updated = patchEnemyHp(enemy.id, healed, "alive") ?? enemy;
    return {
      ok: true,
      name: enemy.displayName,
      hp: `${updated.currentHp}/${updated.maxHp}`,
      health: foeHealth(updated),
      damageApplied: 0,
      absorbed: healed - enemy.currentHp,
      note: `${enemy.displayName} absorbs the ${damageType}: it takes no damage and regains ${healed - enemy.currentHp} hit points.`,
    };
  }
  const adjusted = options?.death
    ? { amount: Math.max(1, enemy.currentHp), note: null }
    : damageAdjust(amount, damageType, lines.resist, lines.immune, lines.vulnerable, {
        magical: options?.magical === true,
        resistAll: resistsAllDamage(enemy.conditions),
        silvered: options?.silvered,
        adamantine: options?.adamantine,
        spell: options?.spell,
        goodWielder: options?.goodWielder,
      });
  if (adjusted.amount <= 0) {
    return {
      ok: true,
      name: enemy.displayName,
      hp: `${enemy.currentHp}/${enemy.maxHp}`,
      health: foeHealth(enemy),
      damageApplied: 0,
      note: `${enemy.displayName} is ${adjusted.note ?? "unharmed"}. Narrate the effect washing over it harmlessly.`,
    };
  }
  // Fire burns away the web around it (zone-cast.ts).
  if (fireBlow) {
    burnWebUnder(campaign, enemy.id);
    // And lights the oil it stands in (gear-zones.ts).
    lightOil(campaign, enemy.id, 0);
  }
  // A Polymorph's beast dropped to 0 reverts (SRD 5.1): the creature's own
  // block and hit points return (src/lib/db/enemy-form.ts), and only the
  // excess reaches them, already through the beast's defences, so untyped.
  const own = enemy.stats.polymorphedFrom;
  if (own && (options?.death === true || adjusted.amount >= enemy.currentHp)) {
    restoreOwnForm(enemy.id, own);
    const reverted = getEnemy(enemy.id);
    if (reverted) {
      const excess = adjusted.amount - enemy.currentHp;
      const formEnded = `${reverted.displayName}'s ${own.form} form drops to 0 hit points and ${own.spell} ends for it: its own form returns${excess > 0 ? `, and the ${excess} damage left over carries over` : ""}.`;
      publishEncounter(campaign.id);
      if (excess <= 0 && options?.death !== true) {
        return { ok: true, name: reverted.displayName, hp: `${reverted.currentHp}/${reverted.maxHp}`, health: foeHealth(reverted), formEnded };
      }
      return { ...applyEnemyDamage(campaign, turn, encounter, reverted, excess, sheets, sheetsById, undefined, options), formEnded };
    }
  }
  // A knockout leaves the creature alive at 0 and unconscious; any damage
  // to a creature already knocked out is the killing blow.
  const knockedOut = isKnockedOut(enemy);
  // Death outright takes a creature lying at 0 too (a troll down and burned).
  let math = knockedOut || (options?.death === true && enemy.currentHp <= 0)
    ? { currentHp: 0, dropped: true }
    : enemyDamageMath(enemy.currentHp, adjusted.amount);
  // Undead Fortitude (SRD 5.1, zombies): damage that would drop it forces a
  // Constitution save, DC 5 + the damage taken, unless the damage is radiant
  // or from a critical hit; on a success it drops to 1 hit point instead.
  let fortitude: string | null = null;
  if (
    math.dropped &&
    !knockedOut &&
    options?.nonlethal !== true &&
    options?.crit !== true &&
    options?.death !== true &&
    !/radiant/i.test(damageType ?? "") &&
    options?.radiant !== true &&
    hasTrait(enemy.stats, "undeadFortitude")
  ) {
    const dc = 5 + adjusted.amount;
    // A save like any other (forced-save.ts): exhaustion, Bane, its roll row.
    const save = rollEnemySave(campaign.id, enemy, "con", dc, { record: { turn, save: saveSaid("fortitude") } });
    if (save.success) {
      math = { currentHp: 1, dropped: false };
      fortitude = `${enemy.displayName}'s Undead Fortitude holds (CON save ${save.total} vs DC ${dc}): it stays up at 1 hit point.`;
    } else {
      fortitude = `${enemy.displayName}'s Undead Fortitude fails (CON save ${save.total ?? "failed"} vs DC ${dc}).`;
    }
  }
  // Relentless (SRD 5.1 boar, giant boar, wereboar): "If the boar takes 7
  // damage or less that would reduce it to 0 hit points, it is reduced to 1
  // hit point instead", once between rests (once a fight here: the block's
  // "Recharges after a Short or Long Rest" use, kept on the ability ledger).
  // Before this the boar fell to the blow its text says it shrugs off.
  let relentless: string | null = null;
  const most = math.dropped && !knockedOut && options?.death !== true && options?.nonlethal !== true ? relentlessThreshold(enemy.stats) : null;
  const holdsOn = most !== null && adjusted.amount <= most ? findMonsterAbility(enemy.stats, "Relentless") : null;
  if (holdsOn) {
    const live = getActiveEncounter(campaign.id) ?? encounter;
    const ledger = live.legendary.abilities?.[enemy.id];
    if (!abilityRefusal(enemy.displayName, holdsOn, ledger)) {
      live.legendary.abilities = { ...(live.legendary.abilities ?? {}), [enemy.id]: spendAbility(holdsOn, ledger) };
      saveEncounter(live);
      math = { currentHp: 1, dropped: false };
      relentless = `${enemy.displayName}'s Relentless holds: ${adjusted.amount} damage would have dropped it, and it stays up at 1 hit point (once until it rests).`;
    }
  }
  // A phase the author set on the block (phase-logic.ts): crossing its line
  // switches the block, and one with a fresh pool keeps the creature up.
  // Death outright and a creature already lying at 0 cross nothing.
  const phase = options?.death === true || knockedOut ? null : shiftEnemyPhase(campaign, encounter, enemy, math);
  if (phase) {
    math = { currentHp: phase.currentHp, dropped: false };
  }
  const knockout = options?.nonlethal === true && math.dropped && !knockedOut;
  // A troll dies only at its turn start (src/lib/dm/regeneration.ts): 0 hit
  // points leaves it down.
  const regenerating = math.dropped && !knockout && options?.death !== true && fallsRegenerating(enemy);
  const updated = patchEnemyHp(enemy.id, math.currentHp, math.dropped && !knockout && !regenerating ? "dead" : "alive");
  if (knockout || regenerating) {
    // A creature knocked out is stable and comes to with 1 hit point after
    // 1d4 hours (SRD 5.1); the die is rolled now, for the GM alone, so a later
    // fight finds the creature as the clock left it (issue #667).
    const out = knockout
      ? knockedOutConditions(enemy, wordedDmRoll(campaign.id, turn, "custom", dieParts(dieSaid("come_to"), foeTarget(enemy)), "1d4").total)
      : regeneratingDown(enemy.conditions, enemy.conditionMeta);
    patchEnemyConditions(enemy.id, out.conditions, out.meta);
  }
  publishEncounter(campaign.id);
  if (!updated) {
    throw new Error("Failed to update enemy.");
  }
  const base: Record<string, unknown> = {
    ok: true,
    name: updated.displayName,
    hp: `${updated.currentHp}/${updated.maxHp}`,
    health: foeHealth(updated),
    // The type as it was taken, a homebrew one ("sonic") included: a
    // resistance answers only the type it names, so an unknown one is simply
    // unresisted, and the console says which was used.
    ...(damageType?.trim() ? { damageType: damageType.trim().toLowerCase() } : {}),
    ...(adjusted.note ? { damageApplied: adjusted.amount, damageNote: adjusted.note } : {}),
    ...(fortitude ? { undeadFortitude: fortitude } : {}),
    ...(relentless ? { relentless } : {}),
    ...(phase ? { phase: phase.result } : {}),
  };
  // The damage that stops Regeneration (a troll's acid or fire) holds it off
  // at the creature's next turn start (legendary-tools.ts). Kept as a
  // condition on the creature that ends at the start of its own turn, so
  // the table and the DM see it.
  const stoppers = regenerationOf(enemy.stats)?.stoppedBy ?? [];
  if ((!math.dropped || regenerating) && stoppers.some((type) => new RegExp(`\\b${type}\\b`, "i").test(typesOfBlow))) {
    const fresh = getEnemy(enemy.id);
    if (fresh && !fresh.conditions.includes(REGENERATION_STOPPED)) {
      patchEnemyConditions(enemy.id, [...fresh.conditions, REGENERATION_STOPPED], {
        ...fresh.conditionMeta,
        [REGENERATION_STOPPED]: { untilTurnOf: enemy.id },
      });
    }
  }
  // A creature that falls lets go: its grapples, charms and fears on others
  // end with it (src/lib/dm/enemy-conditions.ts).
  if (math.dropped) {
    // A mark on it moves only on a later turn of its holder's (attack-marks.ts).
    noteMarkFell(campaign.id, enemy.id);
    const freed = endConditionsHeldBy(campaign, enemy.id);
    if (freed.length) {
      base.released = `${freed.join("; ")}: no longer held by ${updated.displayName}.`;
    }
    const vows = endVowsOn(campaign, enemy.id);
    if (vows.length) {
      base.vowEnded = vows;
    }
  }
  // Damage the acting creature deals the one that swallowed it, from
  // whatever it did (acting-party.ts), counts toward its regurgitation.
  noteBlowFromInside(campaign, encounter.id, enemy.id, Math.max(0, enemy.currentHp - updated.currentHp));
  // Lightning a Tempest cleric deals pushes the creature 10 feet (thunderbolt-strike.ts).
  const thunderbolt = thunderboltPush(campaign, encounter.id, updated, [damageType, ...(options?.blowTypes ?? [])], enemy.currentHp - updated.currentHp);
  if (thunderbolt) {
    base.thunderboltStrike = thunderbolt;
  }
  // An Undead warlock projected in Form of Dread regains half the necrotic
  // damage they deal, once on each of their turns (spirit-projection.ts).
  const necrotic = /^necrotic$/i.test(damageType ?? "") ? adjusted.amount : (options?.blowParts ?? []).filter((part) => /^necrotic$/i.test(part.type)).reduce((sum, part) => sum + part.amount, 0);
  const dread = necrotic > 0 ? projectionDreadHeal(campaign, encounter, necrotic) : null;
  if (dread) {
    base.spiritProjection = dread;
  }
  // One that dies frees what it swallowed, who climb out of the corpse
  // (src/lib/dm/swallow.ts).
  if (updated.status === "dead") {
    // A death is a trigger for the reactions that answer one: kept with who
    // dealt the blow (src/lib/dm/last-save.ts, src/lib/srd/trigger-table.ts).
    // And with the square it died on: its token is about to leave the board.
    const diedAt = tokenPosition(campaign.id, enemy.id)?.at ?? null;
    recordTrigger(campaign.id, { kind: "death", forcer: { id: enemy.id, name: enemy.displayName }, creatureType: String(enemy.stats.type ?? ""), killerId: currentActor()?.ref ?? null, ...(diedAt ? { square: diedAt } : {}) });
    // The growing item that struck counts the kill, or every one its killer
    // wields where the path does not say which (src/lib/dm/item-growth.ts).
    feedItemGrowth(campaign, currentActor()?.ref, { on: "slay", creatureType: String(enemy.stats.type ?? ""), size: typeof enemy.stats.size === "string" ? enemy.stats.size : null }, { struck: currentStriker() });
    // A Wildfire druid near it gains a spectral flame in its space (cauterizing-flames.ts).
    layFlamesOnDeath(campaign.id, { id: enemy.id, size: typeof enemy.stats.size === "string" ? enemy.stats.size : null });
    const darkFantasy = darkFantasyOnDeath(campaign, enemy.id);
    if (darkFantasy.length) {
      base.markEnded = darkFantasy;
    }
    const corpse = freeFromCorpse(campaign, updated);
    if (corpse) {
      base.swallowedFreed = corpse;
    }
  }
  // Enemy concentration: damage forces the CON save (DC 10 or half the
  // damage); death breaks it outright. A break ends the spell's conditions
  // on everyone it was holding (the same cleanup a PC's break runs).
  if (enemy.concentration) {
    const spell = enemy.concentration;
    if (math.dropped) {
      setEnemyConcentration(enemy.id, null);
      clearSpellConditionsByName(campaign, spell, undefined, enemy.id);
      base.concentrationBroken = `${updated.displayName}'s ${spell} ends as it falls; the spell's effects fade.`;
    } else {
      const dc = Math.max(10, Math.floor(adjusted.amount / 2));
      // A save like any other (forced-save.ts): exhaustion, Bane, its roll row.
      const slain = options?.concentrationDisadvantage === true;
      const outcome = rollEnemySave(campaign.id, enemy, "con", dc, {
        ...(slain ? { disadvantage: true } : {}),
        record: { turn, save: saveSaid(slain ? "concentration_slain" : "concentration", spell), purpose: "concentration" },
      });
      const held = outcome.success;
      if (slain) {
        base.mageSlayer = `Mage Slayer: ${updated.displayName}'s concentration save was at disadvantage.`;
      }
      if (!held) {
        setEnemyConcentration(enemy.id, null);
        clearSpellConditionsByName(campaign, spell, undefined, enemy.id);
      }
      base.concentration = held
        ? `${updated.displayName} keeps concentrating on ${spell} (CON save ${outcome.total} vs DC ${dc}).`
        : `${updated.displayName} loses concentration on ${spell} (CON save ${outcome.total ?? "failed"} vs DC ${dc}); the spell's effects end.`;
    }
  }
  // A spell that ends on damage (Sleep, Hypnotic Pattern) ends; one that
  // grants a save on damage rolls it (src/lib/dm/spell-effects.ts).
  const spellEffects = math.dropped ? [] : spellEffectsOnEnemyDamage(enemy.id);
  if (spellEffects.length) {
    base.spellEffects = spellEffects;
  }
  // What its fall sets off for the party, while its token still says where it
  // stood and before the fight's end is settled (foe-falls.ts).
  const fell = math.dropped ? foeFell(campaign, encounter, enemy, { dead: !knockout && !regenerating, down: regenerating, knockedOut: knockout }) : [];
  if (fell.length) {
    base.subclassFeatures = fell;
  }
  // Down but on the board: a rider lies beside its mount, a mount under its
  // rider's feet (issue 1055, enemy-riders.ts). The rider of a mount that
  // went down lands on its feet with its reaction, or falls prone
  // (enemy-rider-falls.ts).
  const laid = knockout || regenerating ? pairWhenDown(campaign, encounter, enemy, false) : null;
  if (laid) {
    base.pair = laid;
    publishBattleMapUpdate(campaign.id);
  }
  if (knockout) {
    base.knockedOut = true;
    base.health = KNOCKED_OUT;
    base.note = `${updated.displayName} is knocked out: unconscious at 0 hit points, out of the fight but alive. Narrate it falling senseless.`;
    Object.assign(base, options?.holdVictory ? {} : autoEndOnVictory(campaign, turn, encounter, sheets, sheetsById));
  } else if (regenerating) {
    base.down = true;
    base.note = `${updated.displayName} falls at 0 hit points but is not dead: it regenerates and rises at the start of its turn, and dies then only if ${(regenerationOf(enemy.stats)?.stoppedBy ?? []).join(" or ") || "the damage that stops its regeneration"} damage has landed since its last turn. Narrate it collapsing, not dying.`;
  } else if (math.dropped) {
    base.dead = true;
    base.note = `${updated.displayName} is slain. You may now narrate its death.`;
    const map = getBattleMapForEncounter(encounter.id);
    // The death plays where the token stood, then the token goes. A hidden
    // ambusher dying unseen plays nothing for the party. Read before the
    // pair parts, which hands a dead rider's token to its mount.
    const pos = map ? tokenPosition(campaign.id, enemy.id) : null;
    // A mount dies under a rider who lives: the token it stood on is its
    // rider's and stays, so the death names no token to take with it.
    const ridersToken = Boolean(listEnemies(encounter.id).some((entry) => entry.ridesEnemyId === enemy.id));
    // Its mount keeps the space the pair held; its rider keeps their token
    // (issue 1055, ruling 4: enemy-riders.ts). With no board the two part
    // all the same: a rider was left on a dead mount, and a mount under a
    // dead rider. The rider of a slain mount lands on its feet with its
    // reaction, or falls prone (enemy-rider-falls.ts).
    const parted = pairWhenDown(campaign, encounter, enemy, true);
    if (parted) {
      base.pair = parted;
    }
    if (map) {
      if (pos && !pos.hidden) {
        publishFx(
          campaign.id,
          planDeathFx({ to: pos.at, ...(ridersToken ? {} : { toTokenId: pos.tokenId }), name: updated.displayName }),
        );
      }
      removeTokenByRef(map.id, enemy.id);
      publishBattleMapUpdate(campaign.id);
    }
    Object.assign(base, options?.holdVictory ? {} : autoEndOnVictory(campaign, turn, encounter, sheets, sheetsById));
  }
  // The blow may test the nerve of those still standing (issue 1501,
  // morale.ts): the leader down, half the side down, or the last one badly
  // hurt. Last of all, so its saves are rolled after every die the blow
  // itself throws, and not for a fight the blow has ended.
  const morale = base.encounterOver || options?.holdMorale ? null : moraleAfterBlow(campaign, turn, encounter, [enemy]);
  if (morale) {
    base.morale = morale;
    publishEncounter(campaign.id);
  }
  return base;
}

// The blow of a parked (physical dice) attack and a targeted damage roll:
// src/lib/dm/enemy-blow.ts, re-exported for the callers that find them here.
export { applyPendingDamageRoll, autoApplyDamageRoll, serverLandsDamageRoll } from "@/lib/dm/enemy-blow";

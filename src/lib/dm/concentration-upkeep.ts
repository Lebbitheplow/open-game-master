// Concentration upkeep as durations run out: a caster whose spell no longer
// holds anything on the board stops concentrating. Split from
// condition-tick.ts, which calls this after every tick of the round clock
// and the in-world clock.

import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getActiveBoard, getActiveEncounter, listEnemies, setEnemyConcentration, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import { zoneKey, zoneOwnKey, zoneRowFor } from "@/lib/battlemap/zones-spells";
import { liveZones } from "@/lib/dm/zone-store";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { spellEngineName, spellMechanicsFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { instancesOf, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { breakConcentration } from "@/lib/dm/concentration";
import { atEveryCallsEnd } from "@/lib/dm/ar-ws-after-call";
import { openCastOf } from "@/lib/dm/cast-rules";
import { heldBySpell, lastCastOf } from "@/lib/dm/spell-effects";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import { summonsOf } from "@/lib/dm/summon-store";
import { summonSpellFor } from "@/lib/srd/summon-spells";
import { textKey } from "@/lib/language/text-logic";

// A conjuring spell places no condition: what it holds is the creatures it
// brought. When the last of them has faded (its hour run out on the clock,
// or its rounds at the wrap) the spell has ended, and so has the
// concentration on it. Called after every sweep of the summons.
export function endConcentrationOnFadedSummons(campaign: Campaign, lines: string[]) {
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    const spell = sheet.concentratingOn;
    // A table's workshop copy of a summoning spell summons as the spell it
    // runs as, under its own name.
    if (!spell || sheet.deathSaves?.dead || !summonSpellFor(spellEngineName(spell, spellAuthorsFor(campaign)))) {
      continue;
    }
    if (summonsOf(campaign.id, sheet.id, spell).length) {
      continue;
    }
    if (breakConcentration(campaign, null, sheet.id, `${spell} has run its course`)) {
      lines.push(`${sheet.name} stops concentrating: ${spell} has run its course.`);
    }
  }
}

// Whether this caster's spell still lays its area on the ground: on a
// board, a square of it stands there (fire can burn a whole web away); off
// one, nothing records the area, so nothing says it has gone. The area
// itself ends with the concentration (zone-store.ts), its duration on the
// concentration clock.
function areaStands(campaign: Campaign, casterId: string, spell: string): boolean {
  // A table's workshop copy lays the area of the spell it runs as.
  if (!zoneRowFor({ spell, runsAs: spellEngineName(spell, spellAuthorsFor(campaign)) })) {
    return false;
  }
  const board = getActiveBoard(campaign.id);
  const map = board ? getBattleMapForEncounter(board.id) : null;
  if (!map) {
    return true;
  }
  const wanted = zoneKey(spell);
  return liveZones(map, board).some((zone) => zone.casterId === casterId && zoneOwnKey(zone) === wanted && zone.cells.length > 0);
}

// What a spell is known to hold: the conditions its row lays, or none when the
// content cannot say.
function placesOf(mech: SpellMech | undefined): Set<string> {
  return new Set(
    [mech?.buff?.condition, ...(mech?.buff?.variants ?? []), ...(mech?.buff?.bySlot ?? []).map(([, name]) => name), mech?.condition?.name, ...(mech?.condition?.also ?? [])]
      .filter((name): name is string => Boolean(name))
      .map((name) => name.toLowerCase()),
  );
}

type Holder = { conditions: string[]; meta: ConditionMetaMap };

// Whether a caster's concentration has nothing left to hold. False whenever
// the board cannot say so:
//   - a spell the content cannot describe, or one that places no condition;
//   - an area that still stands. A Web nobody is stuck in holds for its hour,
//     and the next creature to walk in can be caught (SRD 5.1). A buff on the
//     caster (Spirit Guardians) is its own record and ends with it;
//   - a spell its caster uses again on a later turn (Eyebite, Sunbeam), or one
//     whose next round is not the first one's (Storm of Vengeance);
//   - a spell whose condition is not all it holds: Mislead's double walks on
//     when its caster shows themselves, and Branding Smite's mark stays on the
//     creature struck after the blow has spent the smite (SRD 5.1).
function nothingLeft(campaign: Campaign, casterId: string, spell: string, held: Holder[]): boolean {
  const resolved = spellMechanicsFor({ spell, userIds: spellAuthorsFor(campaign) });
  const places = placesOf(resolved?.mech);
  if (!places.size || resolved?.mech.repeat || GOES_ON.has(textKey(resolved?.name ?? spell))) {
    return false;
  }
  if (!resolved?.mech.buff && areaStands(campaign, casterId, spell)) {
    return false;
  }
  const spellNames = new Set([textKey(spell), textKey(resolved?.name ?? spell)]);
  // Every instance counts: a target another caster also holds still carries
  // this caster's own (src/lib/dm/condition-logic.ts instancesOf).
  return !held.some(({ conditions, meta }) =>
    conditions.some((name) => instancesOf(meta[name]).some((instance) => heldBySpell(name, instance, spellNames, places, casterId))),
  );
}

const GOES_ON = new Set(["storm of vengeance", "mislead", "branding smite"].map(textKey));

// Every condition on the board with its metadata, so each caster counts only
// what their own casting holds (a condition records its spell and caster,
// src/lib/dm/spell-effects.ts), not a same-named one from elsewhere.
function holdersOf(sheets: CharacterSheet[], enemies: EncounterEnemy[]): Holder[] {
  const standing = [...sheets, ...sheets.flatMap((sheet) => sheet.pets), ...enemies];
  return standing.map((one) => ({ conditions: one.conditions ?? [], meta: (one.conditionMeta ?? {}) as ConditionMetaMap }));
}

const sheetsNow = (campaign: Campaign) => listSheets(campaign.id).map((stale) => getSheetById(stale.id) ?? stale);
const livingEnemies = (encounter: Encounter | null) => (encounter ? listEnemies(encounter.id) : []).filter((enemy) => enemy.status === "alive");

// Concentration lasts no longer than the spell: a caster whose spell is known
// to hold creatures, and which holds none any more, is no longer
// concentrating, whatever let the last one go (a save made, a condition
// cleared, a death, a duration run out). Asked as the clock moves
// (condition-tick.ts) and, `onRecord`, at the end of every tool call: there
// only of a spell the trail says was cast, for a concentration set by hand
// holds whoever the table says.
export function endSpentConcentration(campaign: Campaign, lines: string[], onRecord = false) {
  const sheets = sheetsNow(campaign);
  const casters = sheets.filter((sheet) => sheet.concentratingOn && !sheet.deathSaves?.dead);
  if (!casters.length) {
    return;
  }
  const encounter = getActiveEncounter(campaign.id);
  const held = holdersOf(sheets, livingEnemies(encounter));
  for (const caster of casters) {
    const spell = caster.concentratingOn ?? "";
    // One casting still being shared out, a creature a call (Hold Person from
    // a higher slot): the next one may yet be held.
    const sharing = encounter?.turnBudget?.ownerId === caster.id && (openCastOf(encounter.turnBudget, spell)?.left ?? 0) > 0;
    if (sharing || !nothingLeft(campaign, caster.id, spell, held)) {
      continue;
    }
    // A slot spent on someone the server keeps no conditions for (a Suggestion
    // on a guard in the story): the GM's word says how long it holds them.
    const cast = lastCastOf(caster.id, spell);
    if (cast ? cast.told === true : onRecord) {
      continue;
    }
    if (breakConcentration(campaign, null, caster.id, "the spell ran its course")) {
      lines.push(`${caster.name} is no longer concentrating on ${spell} (the spell has ended).`);
    }
  }
}

// The creatures concentrating on a spell that holds nobody: known before the
// call, theirs is the table's own word and stays.
function spentFoes(campaignId: string): Set<string> {
  const encounter = getActiveEncounter(campaignId);
  const enemies = livingEnemies(encounter);
  const casting = enemies.filter((enemy) => enemy.concentration);
  const campaign = casting.length ? getCampaignById(campaignId) : null;
  if (!campaign) {
    return new Set();
  }
  const held = holdersOf(sheetsNow(campaign), enemies);
  return new Set(casting.filter((enemy) => nothingLeft(campaign, enemy.id, enemy.concentration ?? "", held)).map((enemy) => `${enemy.id} ${enemy.concentration}`));
}

// A creature's own spell the same way as a character's: a priest whose Hold
// Person the hero threw off is free to cast again, and the next blow asks it
// for no save.
atEveryCallsEnd({
  before: spentFoes,
  after: (campaignId, before) => {
    const campaign = getCampaignById(campaignId);
    const lines: string[] = [];
    if (campaign) {
      endSpentConcentration(campaign, lines, true);
    }
    const spent = spentFoes(campaignId);
    for (const enemy of spent.size ? livingEnemies(getActiveEncounter(campaignId)) : []) {
      const key = `${enemy.id} ${enemy.concentration}`;
      if (spent.has(key) && !before.has(key)) {
        setEnemyConcentration(enemy.id, null);
      }
    }
    return lines.length ? { concentrationEnded: lines.join(" ") } : null;
  },
});

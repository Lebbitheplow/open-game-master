import type { Campaign } from "@/lib/db/campaigns";
import { deployPreparedMap } from "@/lib/dm/map-library";
import { applyStudioMap } from "@/lib/dm/map-studio";
import type { EncounterTemplate } from "@/lib/db/encounter-templates";
import { allocateSeq } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies, nameEnemyLeader, patchEnemyIdentity, setEncounterLeadWays, setEncounterNote, setEncounterSource, type EncounterEnemy } from "@/lib/db/encounters";
import {
  getBattleMapForEncounter,
  getTokenByRef,
  listTokens,
  placeToken,
  renameTokenByRef,
  setTokenHidden,
} from "@/lib/db/battle-maps";
import { restandLeader } from "@/lib/dm/leader-stand";
import { passPrize } from "@/lib/dm/kit";
import { placeCarried } from "@/lib/dm/carried";
import { fieldRolledItems } from "@/lib/dm/rolled-items";
import { fightSource } from "@/lib/dm/company-fill";
import { seatBigFoes, seatMountedParty } from "@/lib/dm/mount-space";
import { insertNote } from "@/lib/db/notes";
import { nearestOpenTile } from "@/lib/battlemap/paint";
import { occupiedTiles } from "@/lib/battlemap/view";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import type { MapTheme } from "@/lib/battlemap/generate";
import { tileIndex, type AmbientLight } from "@/lib/battlemap/types";
import { describeExtras, expandRoster, fightNote, jobFor } from "@/lib/dm/encounter-template-logic";
import { setEnemyJob } from "@/lib/db/encounters";
import { armTemplateEvents, matchTemplateSlots } from "@/lib/dm/fight-events";

// What a prepared fight brings to the board once the fight exists: its
// saved map and the rest of its plan. Split from src/lib/dm/encounter-
// templates.ts so the storyteller's run_prepared_encounter tool
// (src/lib/dm/prepared-encounter-tool.ts) applies the very same steps a DM's
// Deploy does, without the encounter tools importing the adjudication
// facade that imports them.

// The saved map settings, applied after the fight exists. Returns the one
// sentence to show when the map could not be applied, or null.
export function applyTemplateMap(campaign: Campaign, template: EncounterTemplate): string | null {
  const settings = template.map;
  // A linked prepared map wins over the generation dials: a DM who picked a
  // drawn map meant that map, not a reroll of its seed. A mapId that no
  // longer resolves (the map was forgotten since, or the template arrived in
  // a bundle whose maps did not travel) lands in mapError through the same
  // half-deploy path as any other map failure, and the fight stands.
  if (settings.mapId) {
    const applied = deployPreparedMap(campaign, settings.mapId);
    return "error" in applied ? applied.error : null;
  }
  const wanted =
    settings.seed !== null ||
    settings.theme !== null ||
    settings.ambient !== null ||
    settings.width !== null ||
    settings.height !== null;
  if (!wanted) {
    return null;
  }
  const applied = applyStudioMap(campaign, {
    seed: settings.seed ?? undefined,
    width: settings.width ?? undefined,
    height: settings.height ?? undefined,
    theme: (settings.theme as MapTheme | null) ?? undefined,
    ambient: (settings.ambient as AmbientLight | null) ?? undefined,
    scene: settings.scene ?? undefined,
  });
  return "error" in applied ? applied.error : null;
}

// The start's own list of the fight's creatures, as the plan left them: a
// name or hit points the plan overrides, and the weapon of a copy whose
// prize went to the leader, were told as the lots had first thrown them.
export function asFielded(started: Record<string, unknown>, encounterId: string | undefined): Record<string, unknown> {
  const fielded = new Map(encounterId ? listEnemies(encounterId).map((enemy) => [enemy.id, enemy]) : []);
  const told = Array.isArray(started.enemies) ? (started.enemies as Array<Record<string, unknown>>) : null;
  if (!told || !fielded.size) {
    return started;
  }
  return {
    ...started,
    enemies: told.map((row) => {
      const enemy = typeof row.enemyId === "string" ? fielded.get(row.enemyId) : undefined;
      return enemy ? { ...row, name: enemy.displayName, hp: `${enemy.currentHp}/${enemy.maxHp}` } : row;
    }),
  };
}

// Placements, hidden enemies, overrides, the DM's note and the fight's
// events. Every part is best effort against the fight that was actually
// made: a slot the roster no longer has, or a tile that is now rock, is
// skipped rather than undoing a fight the enemies are already rolled into.
// Returns what the events that open the fight told the table.
// `groupsOf`: the table whose factions and cultures the plan names, this one
// but for a test fight, whose table has none of its workshop's.
export function applyTemplateExtras(campaign: Campaign, userId: string, template: EncounterTemplate, groupsOf = campaign.id): string[] {
  const extras = template.extras;
  const hasBoardWork = extras.placements.length || extras.hidden.length || extras.overrides.length || extras.entry;
  const encounter = getActiveEncounter(campaign.id);
  // Which enemy is which slot, read before an override renames one: the
  // match goes by the roster's own labels.
  const matched = encounter ? matchTemplateSlots(template, encounter.id) : new Map<number, EncounterEnemy>();
  // The notes go with the fight (issue 1500): the storyteller's game state
  // holds them while it is on (prepared-encounter-tool.ts). Copied here, so
  // a GM's Deploy and run_prepared_encounter carry them alike.
  const note = fightNote(template.notes);
  if (encounter && note) {
    setEncounterNote(encounter.id, note);
  }
  // Whose fight it is, with how they fight as their page says today (issue
  // 1500; src/lib/dm/fight-prep-logic.ts): read once, here, and kept with
  // the fight as its notes are.
  const source = encounter && extras.source ? fightSource(groupsOf, extras.source) : null;
  if (encounter && source) {
    setEncounterSource(encounter.id, source);
  }
  // The creature the author named leads the side (issue 1501, ruling 3):
  // marked on its row, where morale, the rally, the wits and the party's
  // reading of the side all look first.
  const named = encounter && extras.leader ? matched.get(extras.leader.slot) : null;
  if (encounter && named) {
    nameEnemyLeader(encounter.id, named.id);
    // The leader holds its kind's prize (issue 1500; src/lib/dm/kit.ts):
    // the lots were thrown before the plan could say who leads.
    passPrize(encounter.id, named);
  }
  // What the author placed on a creature (issue 1500, magic items on
  // enemies; src/lib/dm/carried.ts): on its own block, a weapon in its hand.
  // After the prize has found its holder, which a placed weapon replaces,
  // and before an override names the creature, which is the last word on
  // what it is called.
  let carrying = false;
  if (encounter) {
    for (const override of extras.overrides) {
      const enemy = override.items?.length ? matched.get(override.slot) : null;
      if (enemy && placeCarried(campaign, enemy, override.items ?? [])) {
        carrying = true;
      }
    }
    // And what the rest are found with (issue 1500, step 2;
    // rolled-items.ts): thrown here for a prepared fight, not as its
    // creatures were made, so the author's word wins. One they placed
    // anything on is passed over, and the leader they named is the leader.
    // A Cast NPC has things of their own, and one come back from an earlier
    // fight is as that fight left it.
    const fresh = listEnemies(encounter.id).flatMap((enemy) => (enemy.npcId || enemy.carriedFrom ? [] : [enemy.id]));
    if (fieldRolledItems(campaign, encounter.id, fresh)) {
      carrying = true;
    }
  }
  // Each creature's job in the side (issue 1500, part 2), by the roster line
  // it was made from: on its row, where the engine reads it when it picks
  // the creature's attack (src/lib/dm/job-swing.ts) and the board its badge.
  if (encounter && extras.jobs?.length) {
    for (const slot of expandRoster(template.enemies)) {
      const enemy = matched.get(slot.slot);
      const job = enemy ? jobFor(extras, slot.monster) : null;
      if (enemy && job) {
        setEnemyJob(enemy.id, job);
      }
    }
  }
  // How the side is led (issue 1500, step 4): kept on the fight's row, where
  // the engine reads it before the leader's own block (lead-ways.ts). Before
  // the board work below, which stands the leader where this says.
  if (encounter && extras.leadWays) {
    setEncounterLeadWays(encounter.id, extras.leadWays);
  }
  if (encounter && hasBoardWork) {
    const map = getBattleMapForEncounter(encounter.id);
    for (const override of extras.overrides) {
      const enemy = matched.get(override.slot);
      if (!enemy) {
        continue;
      }
      patchEnemyIdentity(enemy.id, { displayName: override.name, maxHp: override.hp });
      if (override.name && map) {
        renameTokenByRef(map.id, enemy.id, override.name);
      }
    }
    if (map) {
      const tokens = listTokens(map.id);
      const party = extras.entry ? tokens.filter((entry) => entry.kind === "pc") : [];
      const planned = extras.placements.flatMap((placement) => {
        const enemy = matched.get(placement.slot);
        const token = enemy ? getTokenByRef(map.id, enemy.id) : null;
        return token ? [{ id: token.id, to: placement }] : [];
      });
      // Whoever the plan moves is lifted off the board before anybody is set
      // down: a hero still standing where the first board had them took a
      // planned square, and the creature meant for it stood beside it.
      const lifted = new Set([...planned, ...party].map((token) => token.id));
      const taken = occupiedTiles(map, tokens.filter((token) => !lifted.has(token.id)), null);
      const moveTo = (tokenId: string, from: { x: number; y: number }) => {
        const spot = nearestOpenTile(map.terrain, map.width, map.height, from, taken);
        taken.add(tileIndex(map.width, spot.x, spot.y));
        placeToken(tokenId, spot.x, spot.y);
      };
      for (const token of planned) {
        moveTo(token.id, token.to);
      }
      if (extras.entry) {
        for (const token of party) {
          moveTo(token.id, extras.entry);
        }
        // The party was set down a square each by the entry; a rider needs
        // the mount's space there (issue 1055).
        seatMountedParty(map.id);
      }
      for (const slot of extras.hidden) {
        const enemy = matched.get(slot);
        const token = enemy ? getTokenByRef(map.id, enemy.id) : null;
        if (token) {
          setTokenHidden(token.id, true);
        }
      }
      publishBattleMapUpdate(campaign.id);
    }
  }
  // Its leader stands where it leads from, on the board as the plan now has
  // it: the opening's own trade came before the leader was named above and
  // before the plan's own map (leader-stand.ts restandLeader).
  const laid = encounter ? getBattleMapForEncounter(encounter.id) : null;
  if (encounter && laid) {
    const fixed = new Set(extras.placements.flatMap((placement) => matched.get(placement.slot)?.id ?? []));
    const seated = seatBigFoes(laid.id, fixed, true);
    if (restandLeader(encounter, laid, fixed) || seated || named) {
      publishBattleMapUpdate(campaign.id);
    }
  }
  // Every screen drew the fight as it was made: who leads it, and what each
  // copy is called once the prize has changed hands, are told now.
  if (encounter && (hasBoardWork || named || extras.leadWays || source?.leadWays || carrying)) {
    publishEncounter(campaign.id);
  }
  const lines = describeExtras(extras, template.enemies);
  if (lines.length) {
    insertNote({
      campaignId: campaign.id,
      characterId: null,
      authorUserId: userId,
      authorKind: "dm",
      visibility: "private",
      status: "active",
      title: `${template.name}: the plan`,
      body: lines.join("\n"),
      seq: allocateSeq(campaign.id),
    });
  }
  // Armed last, on the board as the plan laid it: an ambusher hidden above
  // is still unseen when an opening event names it.
  return armTemplateEvents(campaign, template, matched);
}

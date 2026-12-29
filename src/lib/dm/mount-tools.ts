import { z } from "zod";
import { landsOnFeet } from "@/lib/dm/fall-landing";
import { type Campaign } from "@/lib/db/campaigns";
import { getMounts, setMount } from "@/lib/db/mounts";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { onMount } from "@/lib/srd/tack";
import { getDmTurn } from "@/lib/db/dm-turns";
import { currentTurnId } from "@/lib/dm/job-control";
import { isProne, saddleSave } from "@/lib/dm/mount-thrown";
import { takeMovedRiders, takeToldOfRiders } from "@/lib/dm/mount-moved";
import { listSheets } from "@/lib/db/sheets";
import { insertCampaignMessage } from "@/lib/db/messages";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import {
  checkCreatureMount,
  checkMount,
  describeMount,
  DISMOUNT_SAVE_DC,
  MOUNTS,
  MOUNT_SIZES,
  mountCost,
  mountProfile,
  rideByRecord,
  riderSizeOf,
  type MountSize,
  type MountState,
} from "@/lib/srd/mounts";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef, moveToken } from "@/lib/db/battle-maps";
import { speedToTiles } from "@/lib/battlemap/movement";
import { publishEphemeral } from "@/lib/events";
import { applyDmMutation } from "@/lib/dm/mutations";
import { claimOncePerTurn } from "@/lib/dm/action-budget";
import { reactionRefusal } from "@/lib/dm/reaction-gate";
import { attacksAllowedFor, budgetFor, markReactionUsed, storeBudget } from "@/lib/dm/turn-budget";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { badArguments, toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { canAct } from "@/lib/dm/can-act";
import { heldTurnRefusal, ownTurnOf } from "@/lib/dm/held-turn";
import { drakeMount } from "@/lib/dm/pet-command";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { SRD_CREATURES } from "@/lib/srd/srd-creatures";
import { matchGear } from "@/lib/srd/adventuring-gear";
import { rowName } from "@/lib/srd/item-row";
import { holdsFeature } from "@/lib/srd/feature-names";
import { independentMountOf, summonedSteed } from "@/lib/dm/mount-link";
import { leaveFightAsMount, standBesideRider } from "@/lib/dm/summon-store";
import { petRef } from "@/lib/battlemap/pet-ref";
import { tilesApart } from "@/lib/dm/board-reach";
import { spaceToMount, takeMountSpace } from "@/lib/dm/mount-space";
import { enemyGetsDown, enemyMountsUp, enemyNamedAsRider } from "@/lib/dm/enemy-mounting";

// The SRD's exotic saddle row, every spelling of it.
const EXOTIC_SADDLE = matchGear("Saddle, Exotic");

// Puts a packed exotic saddle on the mount when the rider carries none that
// is already on (src/lib/srd/tack.ts). The saddle's name when one was moved.
// Published here: the mount's own events carry no sheet, so the pack still
// showed the saddle packed (issue #1430).
function saddleUp(campaignId: string, sheet: CharacterSheet): string | null {
  const saddles = sheet.equipment.filter((item) => matchGear(rowName(item)) === EXOTIC_SADDLE);
  if (!saddles.length || saddles.some((item) => onMount(item))) {
    return null;
  }
  const [packed] = saddles;
  const updated = patchSheet(sheet.id, { equipment: sheet.equipment.map((item) => (item === packed ? { ...item, equipped: true } : item)) });
  if (updated) {
    publishPersisted(campaignId, "sheet_updated", { sheet: updated });
  }
  return packed.name;
}

// Getting on and off a horse, with the PHB's rules attached.
//
// Mounted combat was pure DM assertion: a horse was a line of equipment and
// "I ride him down" moved no number. This makes the four things the PHB
// actually says true on the server: the size rule, the mount's speed
// replacing the rider's, the half-movement cost of mounting, and the DC 10
// Dexterity save when something knocks you off.

export const MOUNT_TOOL_NAMES = ["mount_up", "dismount"] as const;

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const mountTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "mount_up",
      description: `Put a character on a mount: a known one in mount by its listed name (${MOUNTS.map((mount) => mount.name).join(", ")}), or customName. Mounted, they move at the mount's speed (the board lets them walk that far); mounting costs half their movement, from their own turn in a fight. A mount is one size larger than its rider.`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          characterId: { type: "string", description: "Exact characterId from GAME STATE. A character's or an enemy's id: an enemy rides the enemy mount names." },
          mount: { type: "string", description: "A known mount by its listed name, whatever the table calls it ('cavallo' is 'Riding horse'). Or a creature they called up, by its own name (Find Steed's steed): that creature is then the mount." },
          customName: { type: "string", description: "Only for an animal no list has, by its name, with a speed and a size." },
          speed: { type: "integer", minimum: 0, maximum: 200 },
          size: { type: "string", enum: [...MOUNT_SIZES] },
          controlled: { type: "boolean", description: "Default: true (an enemy rider: false), it moves on its rider's turn. False only for a creature they called up that acts as it wishes: it keeps its own turn, which you play, and its move carries the rider." },
        },
        required: ["characterId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "dismount",
      description: `Take a character off their mount. A voluntary dismount costs half their movement (from their own turn on the board) and needs no roll. A mount moved against its will asks their DC ${DISMOUNT_SAVE_DC} DEX save, and they come off, landing prone, only on a failure. The server settles a push, a pull or a forced move_token of the pair itself, and asks a rider knocked prone the same save as that call finishes: send nothing for those. Cause forced-move is only for a move the board did not make, and rider-prone only for a rider the table says was knocked prone that no call laid prone (it lays the prone and asks the save once). A mount that goes down (mount-prone) costs their reaction to land standing (prone without one). Do not roll the save or set the condition yourself.`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          characterId: { type: "string", description: "Exact characterId from GAME STATE. A character's or an enemy's id." },
          cause: {
            type: "string",
            enum: ["voluntary", "forced-move", "mount-prone", "rider-prone"],
            description: "Why they came off. Default: 'voluntary'.",
          },
          x: { type: "integer", description: "x, y: where an enemy steps down." },
          y: { type: "integer" },
        },
        required: ["characterId"],
      },
    },
  },
];

const mountSchema = z.object({
  characterId: z.string(),
  mount: z.string().optional(),
  customName: z.string().optional(),
  speed: z.coerce.number().optional(),
  size: z.enum(MOUNT_SIZES).optional(),
  controlled: z.coerce.boolean().optional(),
});

const dismountSchema = z.object({
  characterId: z.string(),
  cause: z.enum(["voluntary", "forced-move", "mount-prone", "rider-prone"]).optional(),
  x: z.coerce.number().int().optional(),
  y: z.coerce.number().int().optional(),
});

function tableNote(campaign: Campaign, content: string) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph: "cue-travel",
    content,
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

// The rider's size by their race (srd/mounts.ts riderSizeOf).
function riderSize(sheet: CharacterSheet): MountSize {
  return riderSizeOf(sheet.race);
}

export function handleMountUp(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  turn?: Pick<DmTurn, "id" | "actor">,
): ToolResult {
  let args: z.infer<typeof mountSchema>;
  try {
    args = mountSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: mount_up needs a characterId and a mount.", error, rawArguments);
  }
  const sheet = resolveSheetRef(args.characterId, sheets, sheetsById);
  if (!sheet) {
    // An enemy's id: it mounts another enemy of its fight (issue 1091).
    const foe = enemyNamedAsRider(campaign.id, args.characterId);
    return foe ? enemyMountsUp(campaign, foe, args, sheets, sheetsById, turn) : unknownSheetRef("characterId", args.characterId, sheets);
  }
  // Bond of Fang and Scale: the bonded drake carries its ranger, by its
  // name (pet-command.ts drakeMount); the listed mounts refused it.
  const drake = args.customName ? null : drakeMount(sheet, args.mount ?? "");
  if (drake && "error" in drake) {
    return drake;
  }
  // The creature they called up, by its name (mount-link.ts): Find Steed's
  // steed is the mount, not a second horse of the same name.
  const steed = drake || args.customName ? null : summonedSteed(campaign.id, sheet, args.mount ?? "");
  // What carries them has a token to be measured to: the creature's, or the
  // drake's own (pet-token.ts).
  const carrier = steed ? { ref: steed.id, name: steed.name } : drake ? { ref: petRef(sheet.id, drake.name), name: drake.name } : null;
  const apart = carrier ? steedOutOfReach(campaign.id, sheet, carrier) : null;
  if (apart) {
    return apart;
  }
  const checked = drake
    ? { ok: true as const, state: drake }
    : steed
    ? checkCreatureMount({ sheetId: steed.id, name: steed.name, speed: steed.speed, size: steed.summon?.size ?? "Medium", riderSize: riderSize(sheet), controlled: args.controlled })
    : args.customName
    ? checkMount({
        ref: args.customName,
        riderSize: riderSize(sheet),
        custom: {
          name: args.customName,
          speed: args.speed ?? 60,
          controlled: args.controlled !== false,
          size: args.size ?? "large",
        },
      })
    : checkMount({ ref: args.mount ?? "", riderSize: riderSize(sheet), exoticSaddle: sheet.equipment.some((item) => matchGear(rowName(item)) === EXOTIC_SADDLE) });
  if ("error" in checked) {
    return checked;
  }
  // Only a creature with a stat block keeps a turn of its own (issue 1036,
  // ruling 1): a mount on record is ridden as a controlled one, and the
  // result says why. An elk or a griffon from the list, and a hand-written
  // beast sent controlled false, were "independent" with no turn to act on:
  // a controlled mount that could not Dash, Disengage or Dodge.
  const ridden = drake ? { state: checked.state } : rideByRecord(checked.state);
  checked.state = ridden.state;
  const independent = Boolean(steed) && !checked.state.controlled;
  // The pair fills the mount's space on the board (issue 1055): with no room
  // for it around the rider's square the mount is refused before anything
  // is spent.
  const space = spaceToMount(campaign.id, sheet, checked.state, carrier?.ref);
  if (space && "error" in space) {
    return space;
  }
  const spent = spendMountingMovement(campaign, sheet, turn);
  if ("error" in spent) {
    return spent;
  }
  // Its stat block's Armor Class and hit points, so an attack can be aimed
  // at it instead of its rider (SRD 5.1, Controlling a Mount).
  const block = SRD_CREATURES.find((creature) => creature.slug === checked.state.ref);
  const state = block ? { ...checked.state, ac: block.ac, hp: block.hp, maxHp: block.hp } : checked.state;
  setMount(campaign.id, sheet.id, state);
  // The rider who packed their exotic saddle and now mounts a griffon means
  // to ride in it (issue #1038): it goes on, and weighs nothing for them.
  const saddled = mountProfile(checked.state.ref)?.exotic && !drake && !steed && !args.customName ? saddleUp(campaign.id, sheet) : null;
  if (steed) {
    leaveFightAsMount(campaign, steed.id, independent);
  }
  if (space) {
    takeMountSpace(space);
    publishEphemeral(campaign.id, "battle_map_updated", {});
  }
  publishPersisted(campaign.id, "mounts_updated", { mounts: getMounts(campaign.id) });
  tableNote(campaign, `${sheet.name} mounts up: ${describeMount(checked.state)}.`);
  return {
    ok: true,
    mounted: checked.state.name,
    speed: checked.state.speed,
    ...(saddled ? { saddle: `${saddled} was in ${sheet.name}'s pack and is on the ${checked.state.name} now, where it weighs nothing for them.` } : {}),
    ...(steed
      ? { creature: `${steed.name} is the creature ${sheet.name} called up, at ${steed.currentHp}/${steed.maxHp} hit points: a blow aimed at the mount and healing sent to ${steed.name} reach that one sheet. ${independent ? `It is an independent mount: it keeps its own turn in the order, which you play as it wishes (pc_attack and take_action with its characterId, move_token by its name), and its move carries ${sheet.name}, whose token the pair stands on. ${sheet.name} has no movement of their own while riding it, apart from getting down.` : "It has no token or turn of its own while it carries them, and stands beside them again when they get down."}` }
      : {}),
    ...(ridden.stays ? { controlled: ridden.stays } : {}),
    // Only what was taken is reported as spent: the console's mount off the
    // rider's turn, or one with no board, charged nothing (ruling R9), and
    // the result said it had.
    ...(spent.charged ? { movementSpent: holdsFeature(sheet, SADDLE) ? mountingFeet(sheet) : mountCost(sheet.speed) } : {}),
    note: `${independent ? `${sheet.name} is carried at ${checked.state.speed} ft. on ${checked.state.name}'s turn.` : `${sheet.name} now moves at ${checked.state.speed} ft.`} ${spent.charged ? `Mounting cost ${holdsFeature(sheet, SADDLE) ? `them only 5 feet of movement, as Born to the Saddle gives (${mountingFeet(sheet)} ft)` : `half their movement (${mountCost(sheet.speed)} ft)`}, taken from this turn's movement on the board.` : "No movement was charged: no turn of theirs is running on the board."}`,
  };
}

// "You can mount a creature that is within 5 feet of you" (SRD 5.1, Mounting
// and Dismounting). A creature with a sheet stands on the board, so the
// distance can be read; off the board, or with either one not on it, nothing
// is measured and the GM judges it.
function steedOutOfReach(campaignId: string, rider: CharacterSheet, steed: { ref: string; name: string }): ToolError | null {
  const encounter = getActiveEncounter(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const from = map ? getTokenByRef(map.id, rider.id) : null;
  const to = map ? getTokenByRef(map.id, steed.ref) : null;
  if (!from || !to || tilesApart(from, to) <= 1) {
    return null;
  }
  return {
    error: `${steed.name} is ${tilesApart(from, to) * 5} feet from ${rider.name}: a creature is mounted from within 5 feet of it (SRD 5.1, Mounting and Dismounting). ${rider.name} moves beside it first. Nothing was spent.`,
    refused: "rules",
  };
}

// Mounting or dismounting costs half the rider's speed, once during their
// move (SRD 5.1, Mounted Combat). In a fight on a board it comes out of the
// movement of the rider's own turn, and without that much left it cannot be
// done this turn.
//
// It is the rider's move, so what stops a move stops it, at either door
// (can-act.ts canAct "move"): the dead, the dying, the stunned, the
// paralyzed, the petrified, the surprised in round 1, and a rider whose turn
// is held while the enemies before them act (held-turn.ts) mounted and
// dismounted as if nothing held them.
//
// Off their turn a person at the console keeps a free hand, and no movement
// is charged: there is none of theirs running to spend (WAVE1 ruling R9: "the
// console may mount or dismount off turn (a person GM adjudicates), but never
// charges movement to a turn that is not running"). It was added to the
// movement of a turn that was not theirs.
// The turn's once-a-move mark for mounting or dismounting (action-budget.ts
// oncePerTurn).
const MOUNTING_KEY = "mount_or_dismount";

// What getting on or off a mount costs of the rider's movement: half their
// speed (SRD 5.1, Mounting and Dismounting), or 5 feet for a Cavalier (Born to
// the Saddle: "mounting costs only 5 feet of movement"; the published feature
// reads "mounting or dismounting"). The board's charge and the tool's own
// words both read this.
const SADDLE = "born to the saddle";
function mountingFeet(sheet: CharacterSheet): number {
  // Half of a 25-foot speed is 12.5 feet, so three squares of it are spent, as standing up rounds.
  return holdsFeature(sheet, SADDLE) ? 5 : Math.ceil(speedToTiles(sheet.speed) / 2) * 5;
}

function spendMountingMovement(
  campaign: Campaign,
  sheet: CharacterSheet,
  turn?: Pick<DmTurn, "actor">,
): { charged: boolean } | ToolError {
  const encounter = getActiveEncounter(campaign.id);
  const able = canAct({ sheet, encounter, kind: "move" });
  if (!able.ok && able.reason !== "not_your_turn" && able.reason !== "no_initiative") {
    return toolError(able);
  }
  // The console off the rider's own turn, a turn held for the enemies before
  // it included, keeps its free hand and charges nothing (ruling R9). The
  // held-turn check ran first and refused the console with the model's "play
  // their turns first" line while the pointer rested on the rider.
  if (turn?.actor === "human_dm" && !ownTurnOf(encounter, sheet.id)) {
    return { charged: false };
  }
  const held = heldTurnRefusal(encounter, sheet);
  if (held) {
    return held;
  }
  const map = encounter?.orderReady ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, sheet.id) : null;
  if (!encounter || !token) {
    return { charged: false };
  }
  if (!ownTurnOf(encounter, sheet.id)) {
    const current = encounter.order[encounter.turnIndex];
    return { error: `${sheet.name} mounts or dismounts during their own move only; it is ${current?.name ?? "another combatant"}'s turn. What they declared waits for their turn.`, refused: "rules" };
  }
  const half = Math.floor(mountingFeet(sheet) / 5);
  const mounted = getMounts(campaign.id)[sheet.id];
  // "Once during your move, you can mount a creature that is within 5 feet
  // of you or dismount" (SRD 5.1, Mounting and Dismounting): one or the
  // other, once, kept on the turn's own record.
  const budget = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions));
  const claimed = budget ? claimOncePerTurn(budget, MOUNTING_KEY) : null;
  if (budget && !claimed) {
    return {
      error: `${sheet.name} already mounted or dismounted during this move: that is once a move. They ${mounted ? "dismount" : "mount"} on their next turn.`,
      refused: "rules",
    };
  }
  // On an independent mount the rider's own movement is their own speed's:
  // the mount's is spent on the mount's turn (issue 1036, ruling 5).
  const full = speedToTiles(mounted && !independentMountOf(campaign.id, sheet.id) ? mounted.speed : sheet.speed);
  if (full - token.movedThisRound < half) {
    return {
      error: `${sheet.name} has too little movement left this turn to ${mounted ? "dismount" : "mount"}: it costs ${holdsFeature(sheet, SADDLE) ? "them" : "half their speed,"} ${half * 5} ft.`,
      refused: "rules",
    };
  }
  if (claimed) {
    storeBudget(encounter, claimed);
  }
  moveToken(token.id, token.x, token.y, token.movedThisRound + half);
  publishEphemeral(campaign.id, "battle_map_updated", {});
  return { charged: true };
}

export function handleDismount(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // The turn the thrown rider's save is rolled on.
  turn?: DmTurn,
): ToolResult {
  let args: z.infer<typeof dismountSchema>;
  try {
    args = dismountSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: dismount needs a characterId.", error, rawArguments);
  }
  const sheet = resolveSheetRef(args.characterId, sheets, sheetsById);
  if (!sheet) {
    // An enemy's id: it gets down from the enemy it rides (issue 1091).
    const foe = enemyNamedAsRider(campaign.id, args.characterId);
    return foe ? enemyGetsDown(campaign, foe, args, turn) : unknownSheetRef("characterId", args.characterId, sheets);
  }
  const current = getMounts(campaign.id)[sheet.id];
  if (!current) {
    return { error: `${sheet.name} is not mounted.`, refused: "rules" };
  }
  const cause = args.cause ?? "voluntary";
  if (cause === "forced-move" || cause === "rider-prone") {
    return thrownRider(campaign, sheet, current, cause, sheets, sheetsById, turn);
  }
  const spent = cause === "voluntary" ? spendMountingMovement(campaign, sheet, turn) : null;
  if (spent && "error" in spent) {
    return spent;
  }
  setMount(campaign.id, sheet.id, null);
  publishPersisted(campaign.id, "mounts_updated", { mounts: getMounts(campaign.id) });
  // A mount that is a creature's sheet has its own square and turn again.
  const steed = current.sheetId ? getSheetById(current.sheetId) : null;
  if (steed) {
    standBesideRider(campaign, sheet, steed);
  }
  if (cause === "mount-prone") {
    return mountFalls(campaign, sheet, current.name, sheets, sheetsById, turn);
  }
  tableNote(campaign, `${sheet.name} dismounts.`);
  return {
    ok: true,
    dismounted: current.name,
    ...(spent?.charged ? { movementSpent: holdsFeature(sheet, SADDLE) ? mountingFeet(sheet) : mountCost(sheet.speed) } : {}),
    note: spent?.charged
      ? holdsFeature(sheet, SADDLE)
        ? "A deliberate dismount costs them 5 feet of movement (Born to the Saddle), taken from this turn's movement on the board, and needs no roll."
        : "A deliberate dismount costs half their movement, taken from this turn's movement on the board, and needs no roll."
      : "A deliberate dismount needs no roll. No movement was charged: no turn of theirs is running on the board.",
  };
}

// The mount moved against its will, or the rider knocked prone: the DC 10
// Dexterity save, and they come off only on a failure (SRD 5.1, Mounting and
// Dismounting; mount-thrown.ts). A rider already knocked prone was asked as
// the call that laid them down finished: a dismount sent for the same prone
// rolls nothing again. Without a running turn the save is rolled all the
// same, on the call's turn when the engine knows one.
function thrownRider(
  campaign: Campaign,
  sheet: CharacterSheet,
  mount: MountState,
  cause: "forced-move" | "rider-prone",
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  turn?: DmTurn,
): ToolResult {
  const live = getSheetById(sheet.id) ?? sheet;
  const turnId = currentTurnId();
  const on = turn ?? (turnId ? getDmTurn(turnId) : null);
  if (cause === "rider-prone") {
    if (mount.keptSaddle && isProne(live.conditions)) {
      return {
        error: `${sheet.name} already made the DC ${DISMOUNT_SAVE_DC} DEX save to stay mounted when they were knocked prone, and kept the saddle: still on ${mount.name}, still prone. That prone asks no second save. To take them off, they dismount on their own turn (no cause), or something else throws them.`,
        refused: "rules",
      };
    }
    // Knocked prone by the table's word, not by a call: the prone is laid
    // here, after the save marks it kept or the rider is off, so the settle
    // at the end of this call finds nothing left to ask.
    const save = saddleSave(campaign, live, mount, on, "knocked prone");
    if (!isProne(live.conditions) && on) {
      applyDmMutation(campaign, on.id, "set_condition", JSON.stringify({ characterId: sheet.id, condition: "prone", reason: save.kept ? `knocked prone on ${mount.name}` : `fell from ${mount.name}` }), sheets, sheetsById);
    }
    return save.kept
      ? { ok: true, kept: mount.name, save: save.total, dc: DISMOUNT_SAVE_DC, note: save.line }
      : { ok: true, dismounted: mount.name, save: save.total, dc: DISMOUNT_SAVE_DC, landed: "prone, within 5 feet of the mount", note: save.line };
  }
  return thrownByMove(campaign, live, mount, on, sheets, sheetsById);
}

// The save for a mount moved against its will, and where a rider who fails
// it lands.
function thrownByMove(
  campaign: Campaign,
  live: CharacterSheet,
  mount: MountState,
  on: DmTurn | null,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  const sheet = live;
  const save = saddleSave(campaign, live, mount, on, "mount moved");
  if (save.kept) {
    return { ok: true, kept: mount.name, save: save.total, dc: DISMOUNT_SAVE_DC, note: save.line };
  }
  // Born to the Saddle: off a mount on the ground, on their feet (fall-landing.ts).
  const standing = landsOnFeet(live, { offMount: true, feet: mountAloft(campaign.id, sheet.id) ? null : 5 });
  if (!standing && on && !isProne(live.conditions)) {
    applyDmMutation(campaign, on.id, "set_condition", JSON.stringify({ characterId: sheet.id, condition: "prone", reason: `thrown from ${mount.name}` }), sheets, sheetsById);
  }
  return {
    ok: true,
    dismounted: mount.name,
    save: save.total,
    dc: DISMOUNT_SAVE_DC,
    landed: standing ? "on their feet" : "prone, within 5 feet of the mount",
    note: standing ? `${save.line} ${standing}: they land on their feet.` : save.line,
  };
}

// The riders whose mount a call moved against its will (a push, a pull or a
// forced move_token that named the mount, a drag: mount-moved.ts) make the
// save to stay mounted, once each, where the call finishes. What happened to
// each, and to any rider the call named and took out of the saddle with no
// save, for the call's result.
export function settleMovedRiders(campaign: Campaign): string[] {
  const riders = takeMovedRiders(campaign.id);
  // A rider the call named and took out of the saddle (pc-rider-push.ts).
  const happened: string[] = takeToldOfRiders(campaign.id);
  if (!riders.length) {
    return happened;
  }
  const sheets = listSheets(campaign.id);
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const turnId = currentTurnId();
  const on = turnId ? getDmTurn(turnId) : null;
  for (const riderId of riders) {
    const sheet = sheetsById.get(riderId);
    const mount = getMounts(campaign.id)[riderId];
    // Off already (the push dropped them, or a fall took the mount).
    if (!sheet || !mount) {
      continue;
    }
    const result = thrownByMove(campaign, sheet, mount, on, sheets, sheetsById);
    if (typeof result.note === "string") {
      happened.push(result.note);
    }
  }
  return happened;
}

// The mount knocked prone: no save. "You can use your reaction to dismount
// it as it falls and land on your feet. Otherwise, you are dismounted and
// fall prone in a space within 5 feet it" (SRD 5.1, Mounting and
// Dismounting). The reaction is spent when the rider has it; out of a fight
// there is no reaction to keep track of, so they land standing.
export function mountFalls(
  campaign: Campaign,
  sheet: CharacterSheet,
  mountName: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  turn?: DmTurn,
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  // Born to the Saddle lands them standing with no reaction (fall-landing.ts).
  const standing = landsOnFeet(sheet, { offMount: true, feet: mountAloft(campaign.id, sheet.id) ? null : 5 });
  if (standing) {
    tableNote(campaign, `${mountName} goes down; ${sheet.name} lands on their feet.`);
    return { ok: true, dismounted: mountName, landed: "on their feet", note: `${standing}: no reaction needed.` };
  }
  const reacts = !encounter || (!encounter.reactionsUsed.includes(sheet.id) && reactionRefusal(campaign.id, sheet, encounter, "Landing on their feet") === null);
  if (reacts) {
    if (encounter) {
      markReactionUsed(encounter, sheet.id);
    }
    tableNote(campaign, `${mountName} goes down; ${sheet.name} jumps clear and lands on their feet.`);
    return {
      ok: true,
      dismounted: mountName,
      landed: "on their feet",
      ...(encounter ? { reaction: `${sheet.name}'s reaction is spent landing on their feet.` } : {}),
    };
  }
  tableNote(campaign, `${mountName} goes down and ${sheet.name} falls with it.`);
  if (turn) {
    applyDmMutation(
      campaign,
      turn.id,
      "set_condition",
      JSON.stringify({ characterId: sheet.id, condition: "prone", reason: `fell with ${mountName}` }),
      sheets,
      sheetsById,
    );
  }
  return {
    ok: true,
    dismounted: mountName,
    landed: "prone, within 5 feet of the mount",
    note: `${sheet.name} has no reaction left to jump clear, so they fall prone.`,
  };
}

// Whether the rider's mount stands aloft on the board (a flying mount's fall
// is from a height the board does not keep).
function mountAloft(campaignId: string, riderId: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  return Boolean(map && getTokenByRef(map.id, riderId)?.movement === "fly");
}

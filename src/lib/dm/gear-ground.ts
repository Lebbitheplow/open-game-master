// handle_item on the ground (issue #424): a thing dropped lies where it fell
// (src/lib/db/dropped-items.ts), anyone within 5 ft may take it up, an enemy
// may hold it until it falls, and GAME STATE says where everything lies.
// The dispatcher and the hands are src/lib/dm/gear-tool.ts.
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy, type Encounter } from "@/lib/db/encounters";
import { getTokenByRef } from "@/lib/db/battle-maps";
import { setEnemyKit } from "@/lib/db/enemy-form";
import { getCurrentLocation } from "@/lib/db/locations";
import { listRecentMessages } from "@/lib/db/messages";
import { listRecentAudit } from "@/lib/db/sheet-audit";
import { getSheetById } from "@/lib/db/sheets";
import {
  insertDroppedItem,
  listDroppedItems,
  moveDroppedItem,
  takeFromDroppedItem,
  type DroppedItem,
} from "@/lib/db/dropped-items";
import { getActiveBattleMap } from "@/lib/battlemap/view";
import { footprintDistance } from "@/lib/battlemap/footprint";
import { tokenFootprint } from "@/lib/dm/board-reach";
import type { TurnBudget } from "@/lib/dm/action-budget";
import { hasFastHands } from "@/lib/dm/bonus-routes";
import { canAct } from "@/lib/dm/can-act";
import { withoutDropped } from "@/lib/dm/carried-logic";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { resolveEnemyRef, unknownEnemyRef } from "@/lib/dm/enemy-damage";
import { gearKindOf, holdIfFree, inHand, spendInteraction } from "@/lib/dm/gear-hands";
import { lineNamed, linesNamed } from "@/lib/srd/item-row";
import type { ItemTag } from "@/lib/schemas/item-tags";
import { ownBudget, refuse, retry, saveEquipment } from "@/lib/dm/gear-store";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { addRowMath, handedOverRow, removeItemMath } from "@/lib/dm/mutation-math";
import { outOfHand } from "@/lib/dm/fallen-gear-logic";
import { capacityProblem } from "@/lib/dm/load-rules";
import { toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { storeBudget } from "@/lib/dm/turn-budget";
import { fitItemName, type CharacterSheet, type EquipmentItem } from "@/lib/schemas/sheet";
import { textKey, containsPhrase } from "@/lib/language/text-logic";
import { isNarration } from "@/lib/dm/ooc-question";
import { magicItemNamed } from "@/lib/srd/magic-items";

// ---- the ground ----

// Where a creature stands on the live board, and the board.
export function standing(campaignId: string, refId: string) {
  const map = getActiveBattleMap(campaignId);
  const token = map ? getTokenByRef(map.id, refId) : null;
  return { map, token };
}

export function placeName(campaignId: string): string {
  return getCurrentLocation(campaignId)?.name ?? "";
}

export function drop(
  campaign: Campaign,
  turn: DmTurn | null,
  encounter: Encounter | null,
  sheet: CharacterSheet,
  row: EquipmentItem,
  qty: number,
  reason: string,
): ToolResult {
  // Strapped on or worn, it does not simply fall: a shield takes an action
  // to take off, armor minutes (SRD 5.1, Getting Into and Out of Armor).
  // Free does not mean any time: dropping is the turn's own object
  // interaction (SRD 5.1, Other Activity on Your Turn: "for free, during
  // either your move or your action"), as picking up is, and an unconscious
  // character lets go of nothing by choice. A dying hero, a hero on another's
  // turn and one whose turn is held for the enemies before them dropped
  // their weapon on the AI's word.
  if (encounter) {
    const able = canAct({ sheet, encounter, kind: "free" });
    if (!able.ok) {
      return toolError(able);
    }
    const heldOff = heldTurnRefusal(encounter, sheet);
    if (heldOff) {
      return heldOff;
    }
  }
  const kind = gearKindOf(row);
  if (encounter && (kind === "armor" || kind === "shield") && inHand(row, sheet.equipment)) {
    return refuse(
      kind === "shield"
        ? `${row.name} is strapped on: taking it off is an action (handle_item unequip) before it can be dropped.`
        : `${sheet.name} is wearing ${row.name}; armor takes minutes to take off, so it is not dropped during a fight.`,
    );
  }
  const removal = removeItemMath(sheet.equipment, row.name, qty);
  if (!removal) {
    return retry(`${sheet.name} carries no "${row.name}".`);
  }
  const { map, token } = standing(campaign.id, sheet.id);
  const fell = insertDroppedItem({
    campaignId: campaign.id,
    mapId: map && token ? map.id : null,
    x: token?.x ?? null,
    y: token?.y ?? null,
    place: placeName(campaign.id),
    item: handedOverRow(row, removal.removed, { from: sheet.id }),
    droppedBy: sheet.name,
  });
  // The hand that held one is empty now, as after a throw (throwToGround): a
  // second axe of the pair is drawn before it is used. Left "in hand", it
  // kept a hero from her two-handed crossbow with nothing in her fists (arc
  // run 2027-01-01).
  const rest = lineNamed(removal.equipment, row.name);
  const equipment =
    kind === "weapon" && row.equipped === true && row.qty > removal.removed && rest >= 0
      ? removal.equipment.map((item, at) => (at === rest ? { ...item, equipped: false } : item))
      : removal.equipment;
  saveEquipment(campaign, turn, sheet, equipment, "drop_item", { name: row.name, dropped: removal.removed }, reason || `Dropped ${row.name}`);
  if (map) {
    publishBattleMapUpdate(campaign.id);
  }
  return {
    ok: true,
    applied: `${sheet.name} drops ${removal.removed > 1 ? `${removal.removed} ` : ""}${row.name}. It lies ${token ? `at their feet (${token.x},${token.y})` : "where they stand"}${encounter ? ": dropping costs nothing" : ""}. Anyone within 5 ft can pick it up (handle_item pick_up, item "${fell.id}").`,
    groundId: fell.id,
  };
}

// A weapon thrown, a net or a dagger, leaves the thrower's hands and pack,
// hit or miss, and lies where it landed: at the square of the creature it
// was thrown at (a net over it, while it holds it restrained), for anyone
// within 5 ft to take up again (handle_item pick_up; the end of the fight
// lists what lies about). Kept on the sheet, a net stayed in hand after the
// throw and filled a hand the thrower no longer used, and a held javelin
// could be thrown every attack. The held line goes first, when the sheet
// carries the same weapon on two lines. Null when it carries no such line.
export function throwToGround(campaign: Campaign, turn: DmTurn | null, sheet: CharacterSheet, name: string, targetRefId: string): string | null {
  const fresh = getSheetById(sheet.id) ?? sheet;
  const named = linesNamed(fresh.equipment, name);
  const row = named.find((item) => item.equipped === true) ?? named[0];
  if (!row) {
    return null;
  }
  const index = fresh.equipment.indexOf(row);
  // The hand that held one is empty now: a second on the line is drawn
  // before it is thrown.
  const equipment =
    row.qty > 1
      ? fresh.equipment.map((item, at) => (at === index ? { ...item, qty: item.qty - 1, ...(item.equipped === true ? { equipped: false } : {}) } : item))
      : fresh.equipment.filter((_, at) => at !== index);
  const target = standing(campaign.id, targetRefId);
  const { map, token } = target.token ? target : standing(campaign.id, sheet.id);
  const fell = insertDroppedItem({
    campaignId: campaign.id,
    mapId: map && token ? map.id : null,
    x: token?.x ?? null,
    y: token?.y ?? null,
    place: placeName(campaign.id),
    item: handedOverRow(row, 1, { from: sheet.id }),
    droppedBy: sheet.name,
  });
  saveEquipment(campaign, turn, fresh, equipment, "throw_item", { name: row.name, thrown: 1 }, `Threw ${row.name}`);
  if (map) {
    publishBattleMapUpdate(campaign.id);
  }
  return `${row.name} leaves ${sheet.name}'s hands and lies ${token ? `at (${token.x},${token.y})` : "where it landed"}; anyone within 5 ft can pick it up (handle_item pick_up, item "${fell.id}")`;
}

// A magic weapon whose own text brings it back after the throw: "Immediately
// after the attack, the weapon flies back to your hand" (SRD 5.1, Dwarven
// Thrower). It stays where it was.
const RETURNS_TO_HAND = new Set(["dwarven thrower"]);

export function returnsToHand(name: string): boolean {
  const magic = magicItemNamed(name);
  return Boolean(magic && RETURNS_TO_HAND.has(textKey(magic.name)));
}

// The items a creature standing here may take: on the live board within
// 5 ft (a dead enemy's hold lies with its body), or, with no fight on, the
// ones left at this place.
function reachable(campaignId: string, encounter: Encounter | null, refId: string): Array<{ item: DroppedItem; apart: number | null }> {
  const { map, token } = standing(campaignId, refId);
  const here = textKey(placeName(campaignId));
  const out: Array<{ item: DroppedItem; apart: number | null }> = [];
  for (const item of listDroppedItems(campaignId)) {
    let at: { x: number; y: number } | null = item.x !== null && item.y !== null && item.mapId === map?.id ? { x: item.x, y: item.y } : null;
    if (item.heldByEnemy) {
      const enemy = getEnemy(item.heldByEnemy);
      const body = map && enemy && enemy.status === "dead" ? getTokenByRef(map.id, enemy.id) : null;
      if (!body) {
        continue;
      }
      at = { x: body.x, y: body.y };
    }
    if (at && token) {
      out.push({ item, apart: footprintDistance(token, tokenFootprint(token), at, 1) });
      continue;
    }
    if (!encounter && textKey(item.place) === here) {
      out.push({ item, apart: null });
    }
  }
  return out;
}

// The dropped thing a ref means: its id, else the lines its whole name
// picks out the way a carried line is found (src/lib/srd/item-row.ts
// linesNamed), the nearest of them first.
function findGround(candidates: Array<{ item: DroppedItem; apart: number | null }>, ref: string) {
  const byId = candidates.find((entry) => entry.item.id === ref);
  if (byId) {
    return byId;
  }
  const named = new Set(linesNamed(candidates.map((entry) => entry.item.item), ref));
  return candidates.filter((entry) => named.has(entry.item.item)).sort((a, b) => (a.apart ?? 0) - (b.apart ?? 0))[0] ?? null;
}

// How many of the GM's last passages may have laid a thing down.
const LAID_WITHIN = 3;

// Whether the story itself put a thing here: one of the GM's last passages
// names it, and nobody has been given one since. The player's own words are
// not enough: a sword only they mention was never there.
function laidByStory(campaignId: string, ref: string): boolean {
  const told = listRecentMessages(campaignId, 40).filter(isNarration).slice(-LAID_WITHIN);
  if (!told.some((line) => containsPhrase(line.content, ref))) {
    return false;
  }
  const since = Date.parse(told[0].createdAt);
  return !listRecentAudit(campaignId, 60).some((entry) => entry.kind === "grant_item" && Date.parse(entry.createdAt) >= since && textKey(String(entry.delta.name ?? "")) === textKey(ref));
}

// The grant a refused pick-up stands for, where the story laid the thing
// down: the caller runs it as grant_item (invoke-dispatch.ts), under that
// tool's own gates and offers. A refusal that only said to call grant_item
// was read by a live 35B, which told the player the sword was gone all the
// same (issue 1690).
const storyLaid = new WeakMap<ToolResult, { characterId: string; item: string; qty: number; reason: string }>();

export function grantForPickUp(refused: ToolResult) {
  return storyLaid.get(refused) ?? null;
}

export function pickUp(
  campaign: Campaign,
  turn: DmTurn | null,
  encounter: Encounter | null,
  sheet: CharacterSheet,
  ref: string,
  qty: number,
  reason: string,
): ToolResult {
  const candidates = reachable(campaign.id, encounter, sheet.id);
  const found = findGround(candidates, ref);
  if (!found) {
    const lying = candidates.map((entry) => entry.item.item.name);
    // The ground holds only what somebody dropped through the server. A thing
    // the story laid there (a dead raider's sword) is on no list, and a model
    // told only that nothing lay there told the player so (issue 1690). One
    // that is on the list, out of reach, is never granted a second time.
    const elsewhere = linesNamed(listDroppedItems(campaign.id).map((entry) => entry.item), ref).length > 0;
    const refused = retry(
      `Nothing called "${ref}" lies where ${sheet.name} can reach it.${lying.length ? ` On the ground here: ${lying.join(", ")}.` : ""}${
        elsewhere ? "" : " The server lists only what a character or an enemy dropped. If the story has already put it here for the taking (on a body, on a table), grant_item gives it to them: call that, and never tell them it is not there."
      }`,
    );
    if (!encounter && !elsewhere && turn?.actor === "ai" && laidByStory(campaign.id, ref)) {
      storyLaid.set(refused, { characterId: sheet.id, item: ref, qty, reason: reason || `Picked up ${ref}` });
    }
    return refused;
  }
  let budget: TurnBudget | null = null;
  let cost = "";
  if (encounter) {
    if (found.apart === null) {
      return refuse(`${found.item.item.name} lies at ${found.item.place || "the place it fell"}, off this board; it can be collected after the fight.`);
    }
    if (found.apart > 1) {
      return refuse(`${found.item.item.name} lies ${found.apart * 5} ft from ${sheet.name}; picking it up takes being within 5 ft of it. They move there first.`);
    }
    const able = canAct({ sheet, encounter, kind: "free" });
    if (!able.ok) {
      return toolError(able);
    }
    const heldOff = heldTurnRefusal(encounter, sheet);
    if (heldOff) {
      return heldOff;
    }
    const own = ownBudget(encounter, sheet);
    if (!own) {
      return refuse(`Picking up ${found.item.item.name} happens on ${sheet.name}'s own turn.`);
    }
    const spent = spendInteraction(own, { what: `picking up ${found.item.item.name}`, who: sheet.name, fastHands: hasFastHands(sheet) });
    if (!spent.ok) {
      return toolError(spent);
    }
    budget = spent.budget;
    cost = spent.note ?? "";
  }
  // The rest of what was asked for, from the same thing lying beside it: two
  // axes dropped one at a time are two entries, and "both" took one and said
  // it was done. In a fight, only from the square the hand is already at.
  const more: Array<{ id: string; take: number }> = [];
  let taken = Math.min(qty, found.item.item.qty);
  for (const { item, apart } of candidates) {
    if (taken >= qty) {
      break;
    }
    const same = item.id !== found.item.id && item.ownerId === found.item.ownerId && textKey(item.item.name) === textKey(found.item.item.name);
    if (same && (encounter ? apart !== null && apart <= 1 && item.x === found.item.x && item.y === found.item.y : true)) {
      const take = Math.min(qty - taken, item.item.qty);
      more.push({ id: item.id, take });
      taken += take;
    }
  }
  const fresh = getSheetById(sheet.id) ?? sheet;
  // A row its owner let go of as they fell comes back still attuned
  // (fallen-gear.ts): letting go never ends an attunement; a hand-over does.
  const row = found.item.ownerId === sheet.id ? outOfHand(found.item.item, taken) : handedOverRow(found.item.item, taken, { to: fresh.id });
  const hold = holdIfFree(addRowMath(fresh.equipment, row), found.item.item.name);
  // Strength x 15 is all they can carry, as a grant holds it (load-rules.ts):
  // past it the thing stays on the ground, nothing spent.
  const tooHeavy = capacityProblem(fresh, hold.equipment, found.item.item.name);
  if (tooHeavy) {
    return { ...tooHeavy, error: `${tooHeavy.error} It stays where it lies.` };
  }
  takeFromDroppedItem(found.item.id, taken - more.reduce((sum, entry) => sum + entry.take, 0));
  for (const entry of more) {
    takeFromDroppedItem(entry.id, entry.take);
  }
  saveEquipment(campaign, turn, fresh, hold.equipment, "pick_up_item", { name: found.item.item.name, taken }, reason || `Picked up ${found.item.item.name}`);
  if (encounter && budget) {
    storeBudget(encounter, budget);
  }
  publishBattleMapUpdate(campaign.id);
  return {
    ok: true,
    applied: `${sheet.name} picks up ${taken > 1 ? `${taken} ` : ""}${found.item.item.name}${found.item.droppedBy && textKey(found.item.droppedBy) !== textKey(sheet.name) ? ` (dropped by ${found.item.droppedBy})` : ""}${hold.held ? "" : "; their hands are full, so it goes in the pack"}.${taken < qty ? ` Only ${taken} lay there, not ${qty}.` : ""}`,
    ...(cost ? { cost } : {}),
  };
}

// ---- an enemy's hands ----

// The thing an enemy picked up earlier, by the names a carried line answers
// to (lineNamed).
function heldItemOf(campaignId: string, enemyId: string, itemName: string): DroppedItem | null {
  const held = listDroppedItems(campaignId).filter((entry) => entry.heldByEnemy === enemyId);
  return held[lineNamed(held.map((entry) => entry.item), itemName)] ?? null;
}

// Whether an enemy's drop is a thing it picked up earlier, which falls as it
// was; anything else is new to the table (src/lib/dm/ai-gate.ts asks what).
export function enemyHoldsItem(campaignId: string, ref: string, itemName: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  const enemy = encounter ? resolveEnemyRef(encounter.id, ref) : null;
  return Boolean(enemy && heldItemOf(campaignId, enemy.id, itemName));
}

export function enemyHandles(
  campaign: Campaign,
  encounter: Encounter | null,
  ref: string,
  action: "equip" | "unequip" | "drop" | "pick_up" | "hand",
  itemName: string,
  qty: number,
  // What a thing it lets fall is, when it held nothing by that name
  // (src/lib/dm/gear-tool.ts).
  facts: { srdName?: string; tags?: ItemTag[] } = {},
): ToolResult {
  if (!encounter) {
    return refuse("An enemy handles items in a fight; there is no fight running.");
  }
  const enemy = resolveEnemyRef(encounter.id, ref);
  if (!enemy) {
    return unknownEnemyRef(encounter.id, "enemyId", ref);
  }
  if (enemy.status !== "alive") {
    return retry(`${enemy.displayName} is ${enemy.status}: only a living enemy handles items.`);
  }
  const { map, token } = standing(campaign.id, enemy.id);
  if (action === "drop") {
    // What it held, now on the ground: a blade knocked from its grip, a key
    // it let fall. Something it picked up earlier falls as it was.
    const held = heldItemOf(campaign.id, enemy.id, itemName);
    if (held) {
      moveDroppedItem(held.id, { mapId: map && token ? map.id : null, x: token?.x ?? null, y: token?.y ?? null, heldByEnemy: null });
    } else {
      // Or a magic item it carries (carried-logic.ts, issue 1500): on the
      // ground now, and not on it for the fight's end to tell again.
      const own = withoutDropped(enemy.stats, itemName);
      if (own) {
        setEnemyKit(enemy.id, own.stats, enemy.displayName);
      }
      insertDroppedItem({
        campaignId: campaign.id,
        mapId: map && token ? map.id : null,
        x: token?.x ?? null,
        y: token?.y ?? null,
        place: placeName(campaign.id),
        item: own ? { name: fitItemName(own.item.name), qty: 1, ...(own.item.slug ? { slug: own.item.slug } : {}) } : { name: fitItemName(itemName), qty, ...facts },
        droppedBy: enemy.displayName,
      });
    }
    publishBattleMapUpdate(campaign.id);
    return { ok: true, applied: `${enemy.displayName} drops ${itemName}; it lies at its feet for anyone within 5 ft to take.` };
  }
  if (action !== "pick_up") {
    return retry("An enemy may drop or pick_up; its own gear is its stat block.");
  }
  const candidates = reachable(campaign.id, encounter, enemy.id);
  const found = findGround(candidates, itemName);
  if (!found || found.apart === null) {
    const lying = candidates.filter((entry) => entry.apart !== null).map((entry) => entry.item.item.name);
    return retry(`Nothing called "${itemName}" lies on the board near ${enemy.displayName}.${lying.length ? ` On the board: ${lying.join(", ")}.` : ""}`);
  }
  if (found.apart > 1) {
    return refuse(`${found.item.item.name} lies ${found.apart * 5} ft from ${enemy.displayName}; it must be within 5 ft to take it.`);
  }
  moveDroppedItem(found.item.id, { mapId: map?.id ?? null, x: token?.x ?? null, y: token?.y ?? null, heldByEnemy: enemy.id });
  publishBattleMapUpdate(campaign.id);
  return {
    ok: true,
    applied: `${enemy.displayName} takes ${found.item.item.name}. It holds it until it falls or flees; if it falls, the item lies with it.`,
  };
}

// ---- what GAME STATE says lies about ----

// The items on the ground the DM should know of: on the board where they
// fell, on a fallen enemy's body, held by an enemy, and left at this place
// or others (issue #424). Empty when nothing was put down.
export function describeGround(campaignId: string): string[] {
  const items = listDroppedItems(campaignId);
  if (!items.length) {
    return [];
  }
  const map = getActiveBattleMap(campaignId);
  const here = textKey(placeName(campaignId));
  const lines: string[] = [];
  const elsewhere: string[] = [];
  for (const entry of items) {
    const name = `${entry.item.qty > 1 ? `${entry.item.qty} ` : ""}${entry.item.name}`;
    const who = entry.droppedBy ? `, dropped by ${entry.droppedBy}` : "";
    if (entry.heldByEnemy) {
      const enemy = getEnemy(entry.heldByEnemy);
      if (enemy) {
        lines.push(
          enemy.status === "dead"
            ? `${name} [${entry.id}] on ${enemy.displayName}'s body${who}`
            : `${enemy.displayName} holds ${name} [${entry.id}]${who}`,
        );
      }
      continue;
    }
    if (map && entry.mapId === map.id && entry.x !== null && entry.y !== null) {
      lines.push(`${name} [${entry.id}] on the board at (${entry.x},${entry.y})${who}`);
    } else if (textKey(entry.place) === here) {
      lines.push(`${name} [${entry.id}] left here${who}`);
    } else {
      elsewhere.push(`${name} at ${entry.place || "an earlier place"}`);
    }
  }
  return [
    ...lines,
    ...(elsewhere.length ? [`Left behind elsewhere: ${elsewhere.slice(0, 6).join(", ")}${elsewhere.length > 6 ? ` and ${elsewhere.length - 6} more` : ""}`] : []),
  ];
}

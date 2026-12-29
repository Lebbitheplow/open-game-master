// The server lays a player's area on the battle map (arc run 2026-12-28, #2).
//
// A call that names creatures used to be taken as said: a Call Lightning
// aimed at two soldiers came with the four heroes in its list as well, and
// all six were struck by a 5-foot bolt. On a board the squares decide:
//
//   - with a square picked, the area is laid there and catches who stands in
//     it. A creature named outside it is left out, and the answer says so. If
//     a friend nobody named would burn and a placement beside it holds the
//     same foes, named or not, without them, that one is used. Not on a square
//     the player's own card picked: they saw who stood in it;
//   - with none picked, the area goes where it holds everyone named, or every
//     foe named when it cannot hold the friends as well: centred on the first
//     of them, or as near to that as keeps it off a friend. Another foe beside
//     them is caught as at any table, never aimed around;
//   - an area that misses the foes it names is refused, and so is one that
//     can only be laid over a friend nobody named: that is the player's call.
//
// Nothing here spends anything. aoe-damage.ts asks before the cast; with no
// board the GM's word places the area, as before.
import { blastCells, blastPickOf, type AreaShape } from "@/lib/battlemap/area-shape";
import type { XY } from "@/lib/battlemap/types";
import { zoneRowFor, type ZoneNamed } from "@/lib/battlemap/zones-spells";
import { getBattleMapForEncounter, listStandings } from "@/lib/db/battle-maps";
import { getEnemy, type Encounter } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { isPetToken, petRefParts } from "@/lib/battlemap/pet-ref";
import { areaProblem, beyondRange, feetFromCaster, standingIn } from "@/lib/dm/aoe-shape";
import { sideOf } from "@/lib/dm/combatant";
import { petOfRef } from "@/lib/dm/pet-on-board";
import { tilesApart } from "@/lib/dm/board-reach";
import type { ToolError } from "@/lib/dm/tool-errors";

type Named = { id: string; name: string };

export type LaidArea = {
  enemyIds: string[];
  characterIds: string[];
  // The pets it holds on squares of their own, by board ref (pet-ref.ts).
  petRefs: string[];
  echoes: string[];
  // Where the server put it, when it picked or moved the point itself.
  at?: XY;
  toward?: XY;
  notes: string[];
};

// A lasting area as a burst's shape, for the spells whose text gives no blast
// to read (Black Tentacles' square). Null for an area that starts at its
// caster, a wall, or one that moves onto the creature it strikes, which the
// zone rows lay themselves (zone-cast.ts, zone-move.ts).
export function zoneAreaShape(spell: ZoneNamed): AreaShape | null {
  const row = zoneRowFor(spell);
  if (!row || row.self || row.moves || row.besideFoe || (row.shape !== "sphere" && row.shape !== "cube")) {
    return null;
  }
  return { shape: row.shape, feet: row.feet, self: false };
}

type Placement = { at?: XY; toward?: XY };
type Caught = { place: Placement; enemyIds: string[]; characterIds: string[]; petRefs: string[]; echoes: string[]; ids: Set<string> };

const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? ""));

// Every way a cone or a line may point: the squares of a ring around its
// caster, wide enough that each angle the grid tells apart is one of them.
function ring(from: XY, radius: number): XY[] {
  const out: XY[] = [];
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === radius) out.push({ x: from.x + dx, y: from.y + dy });
    }
  }
  return out;
}

export function layPlayersArea(input: {
  encounter: Encounter;
  caster: Named;
  label: string;
  area: AreaShape;
  rangeFeet: number | null;
  foes: Named[];
  friends: Named[];
  placement: Placement;
  // The placement is the one on the player's own card (card-aim.ts).
  chosen?: boolean;
  // Whether the area does anything to a creature standing in it as it is laid
  // (a Web does not): one that does catches the unnamed as well.
  catchesAll: boolean;
  // The friends of these the casting spares by a feature (Sculpt Spells).
  spares: (ids: string[]) => string[];
}): LaidArea | ToolError | null {
  const { encounter, area, label, foes, friends } = input;
  const map = getBattleMapForEncounter(encounter.id);
  if (!map || !(foes.length + friends.length)) {
    return null;
  }
  const tokens = listStandings(map.id);
  const tokenOf = (id: string) => tokens.find((token) => token.refId === id);
  const casterToken = tokenOf(input.caster.id);
  const pick = blastPickOf(area);
  // Someone with no token has no square to be judged by, and an area from a
  // caster who is not on the board starts nowhere on it.
  const seated = (entry: Named) => Boolean(tokenOf(entry.id));
  if ((area.self && !casterToken) || [...foes, ...friends].some((entry) => !seated(entry)) || (pick === "wall" && !input.placement.at)) {
    return null;
  }
  const casterAt = casterToken ? { x: casterToken.x, y: casterToken.y } : null;
  const nameOf = (id: string) => getEnemy(id)?.displayName ?? getSheetById(id)?.name ?? petOfRef(id)?.pet.name ?? id;
  const isFriend = (id: string) => friends.some((entry) => entry.id === id) || (Boolean(getSheetById(id)) && !getSheetById(id)?.deathSaves?.dead) || (Boolean(getEnemy(id)) && sideOf(encounter, "enemy", id) === "party") || (Boolean(petOfRef(id)) && sideOf(encounter, "sheet", id) === "party");
  // Whoever names a character names the pet at their side with them.
  const named = new Set([...foes, ...friends].map((entry) => entry.id));
  for (const token of tokens) {
    const owner = isPetToken(token) ? tokenOf(petRefParts(token.refId)?.ownerId ?? "") : null;
    if (owner && named.has(owner.refId) && tilesApart(token, owner) <= 1) {
      named.add(token.refId);
    }
  }

  const caughtAt = (place: Placement): Caught | null => {
    const cells = blastCells(map, area, { caster: casterAt, ...place });
    if (!cells) return null;
    const inside = standingIn(map.width, tokens, new Set(cells), { skip: area.self ? input.caster.id : null, spareParty: false });
    return { place, ...inside, ids: new Set([...inside.enemyIds, ...inside.characterIds, ...inside.petRefs]) };
  };
  // The creatures nobody named that one placement would catch as well.
  const strangers = (caught: Caught) => {
    if (area.choose || !input.catchesAll) return { friends: [] as string[], foes: [] as string[] };
    const extra = [...caught.ids].filter((id) => !named.has(id));
    const close = extra.filter(isFriend);
    const spared = new Set(input.spares([...friends.map((entry) => entry.id), ...close]));
    return { friends: close.filter((id) => !spared.has(id)), foes: extra.filter((id) => !isFriend(id) && Boolean(getEnemy(id) ?? petOfRef(id))) };
  };
  const holds = (caught: Caught, wanted: Named[]) => wanted.every((entry) => caught.ids.has(entry.id));

  // Every placement near the first creature wanted, within the range.
  const placements = (around: XY, near: XY = around): Placement[] => {
    if (pick === "none") return [{}];
    if (pick === "direction") {
      return casterAt ? [...foes, ...friends].map((entry) => ({ toward: { x: tokenOf(entry.id)!.x, y: tokenOf(entry.id)!.y } })).concat(ring(casterAt, 6).map((toward) => ({ toward }))) : [];
    }
    if (pick === "wall") return [];
    const reach = Math.ceil(area.feet / 5) + 1;
    const out: XY[] = [];
    for (let y = Math.max(0, around.y - reach); y <= Math.min(map.height - 1, around.y + reach); y += 1) {
      for (let x = Math.max(0, around.x - reach); x <= Math.min(map.width - 1, around.x + reach); x += 1) {
        if (!casterToken || input.rangeFeet === null || feetFromCaster(casterToken, { x, y }) <= input.rangeFeet) out.push({ x, y });
      }
    }
    // The nearest to the creature first, or to the square the caster picked,
    // so an equal choice is the plain one.
    const far = (at: XY) => Math.hypot(at.x - near.x, at.y - near.y);
    return out.sort((a, b) => far(a) - far(b)).map((at) => ({ at }));
  };
  // The placement that holds them all with the fewest friends in it.
  const best = (wanted: Named[], near?: XY): Caught | null => {
    let found: { caught: Caught; cost: number } | null = null;
    for (const place of placements(tokenOf(wanted[0].id)!, near)) {
      const caught = caughtAt(place);
      if (!caught || !holds(caught, wanted)) continue;
      const extra = strangers(caught);
      const keptOut = friends.filter((entry) => !wanted.includes(entry) && caught.ids.has(entry.id)).length;
      const cost = extra.friends.length * 100 + keptOut;
      if (!found || cost < found.cost) found = { caught, cost };
      if (!cost) break;
    }
    return found?.caught ?? null;
  };

  const answer = (caught: Caught, moved: boolean, wanted: Named[]): LaidArea => {
    const extra = strangers(caught);
    const takes = (id: string) => (area.choose || !input.catchesAll ? named.has(id) : named.has(id) || extra.friends.includes(id) || extra.foes.includes(id) || input.spares([id]).includes(id));
    const out = [...foes, ...friends].filter((entry) => !caught.ids.has(entry.id));
    const more = [...extra.friends, ...extra.foes].map(nameOf);
    // The creatures named keep the call's order, ahead of whoever else stands
    // there: Heightened Spell and Radiant Soul fall on the first of them
    // (aoe-damage.ts), who is the one the player aimed at.
    const order = [...foes, ...friends].map((entry) => entry.id);
    const placeOf = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
    const taken = (ids: string[]) => ids.filter(takes).sort((a, b) => placeOf(a) - placeOf(b));
    const where = caught.place.at ? ` centred on (${caught.place.at.x}, ${caught.place.at.y})` : "";
    const size = `${area.feet}-foot ${area.shape}`;
    return {
      enemyIds: taken(caught.enemyIds),
      characterIds: taken(caught.characterIds),
      petRefs: caught.petRefs.filter(takes),
      echoes: input.catchesAll ? caught.echoes : [],
      ...(moved ? caught.place : {}),
      notes: [
        ...(out.length ? [`${label}'s ${size}${where} does not reach ${listed(out.map((entry) => entry.name))}: ${out.length === 1 ? "that creature is" : "they are"} outside it and unharmed.`] : []),
        ...(more.length ? [`${listed(more)} ${more.length === 1 ? "stands" : "stand"} in ${label}'s ${size} with ${listed(wanted.map((entry) => entry.name))} and ${more.length === 1 ? "is" : "are"} caught too.`] : []),
      ],
    };
  };

  // Several bursts (Meteor Swarm): the creatures named, when so many bursts
  // reach them (aoe-shape.ts areaProblem judges it), are the ones caught.
  if (area.bursts) {
    return null;
  }

  const wanted = foes.length ? foes : friends;
  if (input.placement.at || input.placement.toward) {
    const { at } = input.placement;
    if (at && pick !== "direction" && casterToken && input.rangeFeet !== null && feetFromCaster(casterToken, at) > input.rangeFeet) {
      return beyondRange(label, at, input.rangeFeet, input.caster.name);
    }
    const caught = caughtAt(input.placement);
    if (!caught) {
      return null;
    }
    const hit = wanted.filter((entry) => caught.ids.has(entry.id));
    if (!hit.length) {
      const spot = tokenOf(wanted[0].id)!;
      return {
        error: `${label}'s ${area.feet}-foot ${area.shape} laid there misses ${listed(wanted.map((entry) => entry.name))}${foes.length && caught.characterIds.length ? ` and catches only ${listed(caught.characterIds.map(nameOf))}` : ""}: ${wanted[0].name} stands at (${spot.x}, ${spot.y}). Aim it there (${area.self ? "towardX, towardY" : "atX, atY"}), or leave the squares out and the server lays it on the creatures named. Nothing was spent.`,
        retry: true,
      };
    }
    const inIt = strangers(caught);
    if (!input.chosen && inIt.friends.length && hit.length === wanted.length) {
      const beside = best([...[...foes, ...friends].filter((entry) => caught.ids.has(entry.id)), ...inIt.foes.map((id) => ({ id, name: nameOf(id) }))], at);
      if (beside && !strangers(beside).friends.length) {
        const laid = answer(beside, true, wanted);
        const from = inIt.friends.map(nameOf);
        return { ...laid, notes: [`The server moved ${label}${beside.place.at ? ` to (${beside.place.at.x}, ${beside.place.at.y})` : ""}, where it holds the same creatures without ${listed(from)}.`, ...laid.notes] };
      }
    }
    return answer(caught, false, wanted);
  }

  // A list of friends alone, with no square, is the caller's own (a spell
  // meant for them); the plan judges whether one area holds them.
  if (!foes.length) {
    return null;
  }
  const found = (friends.length ? best([...foes, ...friends]) : null) ?? best(foes);
  if (!found) {
    // No placement holds every foe. The friends named with them are not why.
    const problem = areaProblem({ encounterId: encounter.id, casterId: input.caster.id, casterName: input.caster.name, label, area, rangeFeet: input.rangeFeet, creatures: foes });
    return problem;
  }
  const burned = strangers(found).friends;
  if (burned.length) {
    return {
      error: `${label}'s ${area.feet}-foot ${area.shape} cannot reach ${listed(foes.map((entry) => entry.name))} without catching ${listed(burned.map(nameOf))} too. Ask the player: catch them as well (name them in characterIds), or aim elsewhere. Nothing was spent.`,
      retry: true,
    };
  }
  return answer(found, true, foes);
}

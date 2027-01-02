import type { WorkshopBundle } from "../workshop/bundle-schema.ts";
import { parseRoster } from "../dm/encounter-template-logic.ts";
import { normalizeRollEntries } from "../dm/roll-table-logic.ts";
import { evaluateEncounter } from "../srd/encounter-math.ts";
import type {
  AdventureBook,
  BookFight,
  BookImage,
  BookLead,
  BookLore,
  BookPlace,
  BookPregen,
  BookRouteKind,
  BookScene,
  BookStatBlock,
  BookTable,
} from "./book-model.ts";
import { entryOf } from "./book-entry-logic.ts";
import { clocksOf, cluesByCard, looseSecrets, mapPictures, personWords, regionMaps, withArticle, worldText } from "./book-gather-logic.ts";

// A workshop's prep, read in the order a stranger would read it as a book:
// the backstory and the hooks first, then every other storyboard card as a
// numbered scene, in the order its arrows run. Pure: the rim
// (src/lib/db/workshop-book.ts) hands in the bundle, the creatures' blocks
// and the pictures it read from disk; scripts/test-adventure-book.mjs drives
// this file without a database.

type Card = WorkshopBundle["storyboard"][number];

export type BookExtras = {
  cover: BookImage;
  // Every creature the book prints, already as blocks, in Appendix A order.
  creatures: BookStatBlock[];
  // A roster row's or a Cast member's creature, as Appendix A names it, and
  // its experience; null when nothing answers to it.
  creatureOf: (ref: string) => { name: string; xp: number; cr: number } | null;
  // Each pregen's portrait, by its place in the bundle's list.
  pregenPortraits: BookImage[];
  // Each map's own id, by its place in the bundle's list: what its painted
  // dressing is dealt from (book-gather-logic.ts mapPictures).
  mapSeedKeys?: string[];
  // What an entry's licence asks a copy to say, by its name.
  creditOf?: (entry: WorkshopBundle["homebrew"][number]) => string[];
};

const INTRO_KINDS = new Set(["backstory", "hook"]);
// An arrow that simply goes on is read before a choice, and a choice before
// a scene that only happens if something holds.
const ROUTE_RANK: Record<BookRouteKind, number> = { then: 0, choice: 1, optional: 2 };

function routeOf(card: Card, to: number): { kind: BookRouteKind; label: string } {
  const route = card.routes.find((entry) => entry.to === to);
  return route ? { kind: route.kind, label: route.label } : { kind: "then", label: "" };
}

function outgoing(card: Card): number[] {
  return [...new Set(card.edges)].sort((a, b) => ROUTE_RANK[routeOf(card, a).kind] - ROUTE_RANK[routeOf(card, b).kind]);
}

// The order the scenes are printed in. A card is placed once everything
// that leads to it is, so two routes that meet again meet at a scene after
// both; among the cards ready, the one the last placed card leads to comes
// next, so a chain reads straight through. A loop is broken at its earliest
// card. Hooks lead in but are read in the introduction.
export function readingOrder(cards: Card[]): number[] {
  const scene = (index: number) => index >= 0 && index < cards.length && !INTRO_KINDS.has(cards[index].kind);
  const waiting = cards.map(() => 0);
  cards.forEach((card, from) => {
    if (!scene(from)) return;
    for (const to of new Set(card.edges)) {
      if (scene(to) && to !== from) waiting[to] += 1;
    }
  });
  const placed = new Set<number>();
  const order: number[] = [];
  const trail: number[] = [];
  const place = (index: number) => {
    placed.add(index);
    order.push(index);
    trail.push(index);
    for (const to of new Set(cards[index].edges)) {
      if (scene(to) && to !== index) waiting[to] -= 1;
    }
  };
  const remaining = () => cards.map((_, index) => index).filter((index) => scene(index) && !placed.has(index));
  // What the hooks lead to opens the story, in the hooks' own order.
  const opening = cards.flatMap((card) => (card.kind === "hook" ? outgoing(card) : [])).filter(scene);
  while (remaining().length) {
    let next: number | undefined;
    for (let at = trail.length - 1; at >= 0 && next === undefined; at -= 1) {
      next = outgoing(cards[trail[at]]).find((to) => scene(to) && !placed.has(to) && waiting[to] <= 0);
    }
    next ??= opening.find((to) => !placed.has(to) && waiting[to] <= 0);
    next ??= remaining().find((index) => waiting[index] <= 0);
    next ??= remaining()[0];
    place(next);
  }
  return order;
}

const str = (value: unknown) => (typeof value === "string" ? value : "");

function at<T>(list: T[], index: unknown): T | null {
  return typeof index === "number" && index >= 0 && index < list.length ? list[index] : null;
}

// "1-2", "3", "00" for a hundred: what a table's left column prints.
function rangeLabel(min: number, max: number): string {
  return min === max ? String(min) : `${min}–${max}`;
}

const DICE = [4, 6, 8, 10, 12, 20, 100];

// A row that IS something (a monster, another table) prints its name.
export function tableOf(name: string, rows: Array<{ min: number; max: number; text: string; ref?: { name: string } }>): BookTable {
  const top = rows.reduce((most, row) => Math.max(most, row.max), 0);
  const die = DICE.find((faces) => faces === top) ?? top;
  return { name, die: top ? `d${die}` : "", rows: rows.map((row) => ({ range: rangeLabel(row.min, row.max), text: row.ref?.name || row.text })) };
}

const MOD = (score: number) => {
  const mod = Math.floor((score - 10) / 2);
  return mod >= 0 ? `+${mod}` : `−${Math.abs(mod)}`;
};

export function abilityRow(scores: Partial<Record<string, number>> | undefined): BookPregen["abilities"] {
  if (!scores) return [];
  return ["str", "dex", "con", "int", "wis", "cha"]
    .filter((ability) => typeof scores[ability] === "number")
    .map((ability) => ({ ability, score: scores[ability] as number, mod: MOD(scores[ability] as number) }));
}

const titleCase = (value: string) => value.replace(/[-_]/g, " ").replace(/\b\p{Ll}/gu, (letter) => letter.toUpperCase());

// A pregen as its card in Appendix C: what a player needs to sit down with it.
export function pregenOf(raw: { name: string; level: number; sheet: unknown }, portrait: BookImage): BookPregen {
  const sheet = (raw.sheet ?? {}) as Record<string, unknown>;
  const list = (value: unknown, pick: (entry: Record<string, unknown>) => string) =>
    Array.isArray(value) ? value.map((entry) => (typeof entry === "string" ? entry : pick((entry ?? {}) as Record<string, unknown>))).filter(Boolean) : [];
  const proficiencies = (sheet.proficiencies ?? {}) as Record<string, unknown>;
  const spellcasting = (sheet.spellcasting ?? null) as Record<string, unknown> | null;
  const spells = spellcasting
    ? [...list(spellcasting.cantrips, () => ""), ...list(spellcasting.prepared, () => ""), ...list(spellcasting.known, () => "")]
    : [];
  const level = Math.max(1, Math.min(20, Math.round(Number(raw.level) || Number(sheet.level) || 1)));
  // A multiclass hero's card names each class, its levels and its subclass.
  const classes = Array.isArray(sheet.classes) ? (sheet.classes as Array<{ id: string; level: number; subclass?: string }>) : [];
  const pathOf = (subclass: unknown) => (str(subclass) ? ` (${titleCase(str(subclass))})` : "");
  const calling =
    classes.length > 1
      ? classes.map((entry) => `${titleCase(str(entry.id))} ${entry.level}${pathOf(entry.subclass)}`).join(" / ")
      : `${titleCase(str(sheet.class))}${pathOf(sheet.subclass)}`;
  const summary = [`Level ${level}`, titleCase(str(sheet.race)), calling]
    .filter(Boolean)
    .join(" ");
  return {
    name: str(sheet.name) || raw.name,
    summary,
    ac: Number(sheet.ac) || 10,
    hp: Number(sheet.maxHp) || 1,
    speed: Number(sheet.speed) || 30,
    abilities: abilityRow(sheet.abilities as Record<string, number> | undefined),
    skills: list(proficiencies.skills, () => "").map(titleCase).join(", "),
    equipment: list(sheet.equipment, (item) => (Number(item.qty) > 1 ? `${str(item.name)} ×${Number(item.qty)}` : str(item.name))).join(", "),
    features: list(sheet.features, (feature) => str(feature.name)).join(", "),
    spells: [...new Set(spells)].join(", "),
    portrait,
  };
}

const castText = (trait: string, world: { article: string; truth: string }) => ({ trait, article: world.article, truth: world.truth });
const factionText = (blurb: string, world: { article: string; truth: string }) => ({ blurb: withArticle(blurb, world.article), truth: world.truth });

export function adventureBookOf(bundle: WorkshopBundle, extras: BookExtras): AdventureBook {
  const cards = bundle.storyboard;
  const order = readingOrder(cards);
  const numberOf = new Map(order.map((index, position) => [index, position + 1]));
  const battle = mapPictures(bundle, extras.mapSeedKeys ?? []);
  const regions = regionMaps(bundle);
  const clues = cluesByCard(bundle);
  const mapArt = (index: unknown) => at(battle.pictures, index) ?? "";
  const shown = new Set<string>();
  // A picture is printed where it is first met, and not again in the
  // chapters; Appendix B has every map whole.
  const firstShowing = (image: BookImage) => {
    if (!image || shown.has(image)) return "";
    shown.add(image);
    return image;
  };
  const placeOf = (index: unknown): BookPlace | null => {
    const location = at(bundle.locations, index);
    if (!location) return null;
    const world = worldText(bundle, "location", index as number, location.layoutDescription);
    return {
      name: location.name,
      description: withArticle(location.layoutDescription, world.article),
      truth: world.truth,
      picture: world.picture,
      partOf: location.partOf ?? "",
      connections: location.connections,
      map: mapArt(location.map),
    };
  };
  const fightOf = (index: unknown): BookFight | null => {
    const encounter = at(bundle.encounters, index);
    if (!encounter) return null;
    let xp = 0;
    const crs: number[] = [];
    const roster = parseRoster(encounter.enemies).map((row) => {
      const creature = extras.creatureOf(row.monster);
      xp += (creature?.xp ?? 0) * row.count;
      if (creature) crs.push(...Array.from({ length: row.count }, () => creature.cr));
      return { name: creature?.name ?? row.monster, count: row.count };
    });
    const party = Array.from({ length: Math.max(1, bundle.targetParty.size) }, () => bundle.targetParty.level);
    const difficulty = crs.length ? evaluateEncounter(party, crs).verdict : "";
    return { name: encounter.name, roster, battlefield: encounter.battlefield, notes: encounter.notes, map: mapArt(encounter.map.map), xp, difficulty };
  };

  const toldPlaces = new Set<number>();
  const toldFights = new Set<number>();
  const sceneOf = (index: number): BookScene => {
    const card = cards[index];
    const leads: BookLead[] = outgoing(card).flatMap((to) => {
      const number = numberOf.get(to);
      return number ? [{ ...routeOf(card, to), to: number, title: cards[to].title }] : [];
    });
    const placeIndex = card.links.location;
    const place = typeof placeIndex === "number" && !toldPlaces.has(placeIndex) ? placeOf(placeIndex) : null;
    if (place) toldPlaces.add(placeIndex as number);
    const fightIndex = card.links.encounter;
    const fight = typeof fightIndex === "number" ? fightOf(fightIndex) : null;
    if (fight) toldFights.add(fightIndex as number);
    if (place) place.map = firstShowing(place.map);
    if (fight) fight.map = firstShowing(fight.map);
    return {
      number: numberOf.get(index) ?? 0,
      kind: card.kind,
      title: card.title,
      body: card.body,
      who: at(bundle.npcs, card.links.npc)?.name ?? "",
      where: at(bundle.locations, placeIndex)?.name ?? "",
      place,
      fight,
      map: firstShowing(mapArt(card.links.map)),
      leads,
      clues: clues.of(index),
    };
  };
  const intro = (kind: string) => cards.flatMap((card, index) => (card.kind === kind ? [sceneOf(index)] : []));
  const background = intro("backstory");
  const hooks = intro("hook");
  const scenes = order.map(sceneOf);

  const lore = (visibility: "party" | "dm"): BookLore[] =>
    bundle.lore.flatMap((entry, index) =>
      entry.visibility === visibility
        ? [{ title: entry.title, category: entry.category, body: entry.body, image: entry.image, style: entry.style, truth: worldText(bundle, "lore", index, entry.body).truth }]
        : [],
    );

  // The home region map often has no name of its own: the book calls it one
  // in the reader's language.
  const maps = [
    ...bundle.maps.flatMap((map, index) => (battle.pictures[index] ? [{ name: map.name, notes: map.notes, image: battle.pictures[index] }] : [])),
    ...regions.maps,
  ];

  return {
    title: bundle.manifest.name,
    blurb: bundle.manifest.blurb,
    author: bundle.manifest.author,
    version: bundle.manifest.version,
    homepage: bundle.manifest.homepage,
    inspiredBy: bundle.manifest.inspiredBy,
    rightsHolder: bundle.manifest.rightsHolder,
    premise: bundle.premise,
    houseRules: bundle.houseRulesText,
    party: { size: bundle.targetParty.size, level: bundle.targetParty.level },
    cover: extras.cover,
    background,
    hooks,
    scenes,
    places: bundle.locations.flatMap((_, index) => {
      if (toldPlaces.has(index)) return [];
      const place = placeOf(index);
      if (place) place.map = firstShowing(place.map);
      return place ? [place] : [];
    }),
    fights: bundle.encounters.flatMap((_, index) => {
      if (toldFights.has(index)) return [];
      const fight = fightOf(index);
      if (fight) fight.map = firstShowing(fight.map);
      return fight ? [fight] : [];
    }),
    cast: bundle.npcs.map((npc, index) => ({
      ...castText(npc.trait, worldText(bundle, "npc", index, npc.trait)),
      name: npc.name,
      role: npc.role,
      race: titleCase(npc.race ?? ""),
      gender: npc.gender ?? "",
      attitude: npc.attitude,
      ...personWords(npc),
      portrait: npc.portrait,
      statBlock: npc.statBlock ? (extras.creatureOf(npc.statBlock)?.name ?? "") : "",
    })),
    factions: bundle.factions.map((faction, index) => ({
      name: faction.name,
      ...factionText(faction.blurb, worldText(bundle, "faction", index, faction.blurb)),
      goal: faction.goal,
      attitude: faction.attitude,
      members: faction.members,
      portrait: faction.portrait,
    })),
    handouts: lore("party"),
    gmLore: [...lore("dm"), ...looseSecrets(bundle)],
    tables: bundle.tables.map((table) => tableOf(table.name, normalizeRollEntries(table.entries))),
    shops: bundle.shops.map((shop) => ({
      name: shop.name,
      kind: shop.kind,
      keeper: at(bundle.npcs, shop.keeper)?.name ?? "",
      place: at(bundle.locations, shop.location)?.name ?? shop.locationName,
      stock: (shop.preparedStock ?? shop.stock).map((line) => ({ name: line.itemName, priceCp: line.priceCp })),
    })),
    creatures: extras.creatures,
    entries: bundle.homebrew.map((entry) => entryOf(entry, extras.creditOf?.(entry) ?? [])),
    pregens: bundle.pregens.map((pregen, index) => pregenOf(pregen, extras.pregenPortraits[index] ?? "")),
    maps,
    clues: clues.loose,
    clocks: clocksOf(bundle),
    drawn: { ...battle.drawn, ...regions.drawn },
  };
}

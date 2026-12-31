import { nameIndex, namedIn } from "../codex/codex-logic.ts";
import { textKey } from "../language/text-logic.ts";
import { parseRef } from "../worldforge/model.ts";
import { BEAT_LABELS, type BeatKind } from "../workshop/board.ts";
import type { WorkshopBundle } from "../workshop/bundle-schema.ts";

// Choosing what goes in a PDF book. A workshop may hold the prep of several
// campaigns, and a book is one adventure, so the author picks: everything,
// one story, or thing by thing.
//
// A story is a set of storyboard cards joined by arrows. What a story uses
// is followed from its cards: what each card picks, the map a fight is drawn
// on, the bigger place a place is part of, who keeps the shop there, and
// whatever its text names. Creatures and homebrew are never picked here:
// the export takes what the picked things use
// (src/lib/db/workshop-bundle-shelf.ts), so neither can be forgotten.
//
// Pure: the server lists a workshop's contents with it and checks what is
// sent back, and the dialog reads stories and ticks from the same list.

export const PICK_KINDS = ["front", "card", "place", "npc", "faction", "encounter", "map", "region", "lore", "secret", "table", "shop", "clock", "pregen"] as const;
export type PickKind = (typeof PICK_KINDS)[number];

// What the book is to hold, by kind; a kind not named holds nothing. No
// pick at all is the whole workshop.
export type BookPick = Partial<Record<PickKind, string[]>>;

export type BookItem = {
  kind: PickKind;
  id: string;
  // "" for the home region map and the premise, which the dialog names.
  name: string;
  detail: string;
  // Cards this card's arrows lead to.
  leads: string[];
  // What it cannot be read without: a fight's map, a card's people.
  uses: string[];
  // Where it is: brought along, without bringing what else is there.
  within: string[];
  // Other things its text names.
  names: string[];
  // It comes along when any of these is in: a shop with its place, a clock
  // with its faction, a region map with a place on it.
  follows: string[];
};

// The rows a bundle was made of, by their place in its lists: what the
// export hands back beside the bundle (workshop-bundle-export.ts).
export type BundleRowIds = Record<"beats" | "npcs" | "locations" | "maps" | "encounters" | "lore" | "factions" | "tables" | "shops" | "clocks" | "pregens", string[]>;

export const HOME_REGION = "home";
export const FRONT_PREMISE = "premise";
export const FRONT_RULES = "rules";

export const pickKey = (kind: PickKind, id: string) => `${kind}:${id}`;

const str = (value: unknown) => (typeof value === "string" ? value : "");
type Raw = Record<string, unknown>;

export function bookContentsOf(bundle: WorkshopBundle, ids: BundleRowIds): BookItem[] {
  const key = (kind: PickKind, list: string[], index: unknown) => (typeof index === "number" && list[index] ? [pickKey(kind, list[index])] : []);
  const placeNamed = new Map<string, string>();
  bundle.locations.forEach((place, index) => {
    const name = textKey(place.name);
    if (!placeNamed.has(name)) placeNamed.set(name, pickKey("place", ids.locations[index]));
  });
  const placeAt = (name: string) => {
    const found = name.trim() ? placeNamed.get(textKey(name)) : undefined;
    return found ? [found] : [];
  };
  const secrets = (((bundle.world as { doc?: { secrets?: unknown } } | null)?.doc?.secrets ?? []) as Raw[]).filter((secret) => str(secret?.id));
  const onCards = new Set(bundle.storyboard.map((card) => card.links.secret).filter(Boolean));

  // Everything with a name of its own, for the names a text mentions. A name
  // must be written as it is spelled: a lore entry called "Rain" is not in
  // "it began to rain".
  const spelled = new Map<string, string[]>();
  const named = (kind: PickKind, id: string, names: string[]) => spelled.set(pickKey(kind, id), names.map((name) => name.trim()).filter((name) => name.length > 2));
  bundle.npcs.forEach((row, index) => named("npc", ids.npcs[index], [row.name, ...row.aliases]));
  bundle.locations.forEach((row, index) => named("place", ids.locations[index], [row.name]));
  bundle.factions.forEach((row, index) => named("faction", ids.factions[index], [row.name]));
  bundle.lore.forEach((row, index) => named("lore", ids.lore[index], [row.title]));
  bundle.tables.forEach((row, index) => named("table", ids.tables[index], [row.name]));
  bundle.shops.forEach((row, index) => named("shop", ids.shops[index], [row.name]));
  // Creatures and homebrew are not picked, but their names are read first: the
  // "Tide Blade" somebody carries is no mention of the lore entry "Tide".
  const shelf = [...bundle.monsters, ...bundle.homebrew].map((row) => row.name.trim()).filter((name) => name.length > 2);
  const index = nameIndex([...spelled].map(([id, keys]) => ({ id, keys })));
  const mentions = (self: string, ...texts: unknown[]) => {
    let text = texts.map(str).filter(Boolean).join("\n");
    const candidates = [...namedIn(index, text)].filter((id) => id !== self).flatMap((id) => spelled.get(id)!.map((name) => ({ id, name })));
    // Longest first, each taken out of the text once found: a table called
    // "Tide Table" does not also name the lore entry "Tide".
    const found = new Set<string>();
    if (!candidates.length) return [];
    for (const name of [...new Set([...candidates.map((entry) => entry.name), ...shelf])].sort((a, b) => b.length - a.length)) {
      if (!text.includes(name)) continue;
      for (const entry of candidates) if (entry.name === name) found.add(entry.id);
      text = text.replaceAll(name, "\n");
    }
    return [...found];
  };

  const item = (kind: PickKind, id: string, name: string, more: Partial<BookItem> = {}): BookItem => ({ kind, id, name, detail: "", leads: [], uses: [], within: [], names: [], follows: [], ...more });
  const anchored = (map: { anchors: Array<{ location: number }> }) => map.anchors.flatMap((anchor) => key("place", ids.locations, anchor.location));

  return [
    ...(bundle.premise.trim() ? [item("front", FRONT_PREMISE, "")] : []),
    ...(bundle.houseRulesText.trim() ? [item("front", FRONT_RULES, "")] : []),
    ...bundle.storyboard.map((card, at) =>
      item("card", ids.beats[at], card.title, {
        detail: BEAT_LABELS[card.kind as BeatKind] ?? "",
        leads: card.edges.flatMap((to) => key("card", ids.beats, to)),
        uses: [...key("npc", ids.npcs, card.links.npc), ...key("place", ids.locations, card.links.location), ...key("map", ids.maps, card.links.map), ...key("encounter", ids.encounters, card.links.encounter)],
        names: mentions(pickKey("card", ids.beats[at]), card.title, card.body),
      }),
    ),
    ...bundle.locations.map((place, at) =>
      item("place", ids.locations[at], place.name, {
        detail: place.partOf ?? "",
        uses: key("map", ids.maps, place.map),
        within: placeAt(place.partOf ?? ""),
        names: mentions(pickKey("place", ids.locations[at]), place.layoutDescription),
      }),
    ),
    ...bundle.npcs.map((npc, at) =>
      item("npc", ids.npcs[at], npc.name, {
        detail: npc.role,
        uses: bundle.factions.flatMap((faction, factionAt) => (faction.members.some((member) => textKey(member) === textKey(npc.name)) ? key("faction", ids.factions, factionAt) : [])),
        within: placeAt(npc.location),
      }),
    ),
    ...bundle.factions.map((faction, at) => item("faction", ids.factions[at], faction.name)),
    ...bundle.encounters.map((fight, at) => {
      const source = parseRef((fight.extras as Raw | undefined)?.source);
      const from = source ? Number(source.id.replace("#", "")) : NaN;
      return item("encounter", ids.encounters[at], fight.name, {
        uses: [...key("map", ids.maps, fight.map.map), ...(source?.shelf === "faction" ? key("faction", ids.factions, from) : source?.shelf === "lore" ? key("lore", ids.lore, from) : [])],
        names: mentions(pickKey("encounter", ids.encounters[at]), fight.battlefield, fight.notes),
      });
    }),
    ...bundle.maps.map((map, at) => item("map", ids.maps[at], map.name)),
    ...(bundle.overworld ? [item("region", HOME_REGION, bundle.realms?.find((realm) => realm.ref === "")?.name ?? "", { follows: anchored(bundle.overworld) })] : []),
    ...(bundle.realms ?? []).flatMap((realm) => (realm.map && realm.ref ? [item("region", realm.ref, realm.name, { follows: anchored(realm.map) })] : [])),
    ...bundle.lore.map((entry, at) => item("lore", ids.lore[at], entry.title)),
    ...secrets.filter((secret) => !onCards.has(str(secret.id))).map((secret) => {
      const about = parseRef(secret.subject);
      const lists = { npc: ids.npcs, location: ids.locations, faction: ids.factions, lore: ids.lore } as const;
      const kinds = { npc: "npc", location: "place", faction: "faction", lore: "lore" } as const;
      return item("secret", str(secret.id), str(secret.title), { follows: about ? key(kinds[about.shelf], lists[about.shelf], Number(about.id.replace("#", ""))) : [] });
    }),
    ...bundle.tables.map((table, at) => item("table", ids.tables[at], table.name)),
    ...bundle.shops.map((shop, at) => {
      const place = key("place", ids.locations, shop.location);
      return item("shop", ids.shops[at], shop.name, {
        detail: bundle.locations[shop.location ?? -1]?.name ?? shop.locationName,
        uses: key("npc", ids.npcs, shop.keeper),
        within: place.length ? place : placeAt(shop.locationName),
        follows: place.length ? place : placeAt(shop.locationName),
      });
    }),
    ...(bundle.clocks ?? []).map((clock, at) => {
      const about = clock.attach.kind === "faction" ? key("faction", ids.factions, clock.attach.index) : clock.attach.kind === "quest" ? key("card", ids.beats, clock.attach.index) : [];
      return item("clock", ids.clocks[at], clock.name, { uses: clock.attach.kind === "faction" ? about : [], follows: about });
    }),
    ...bundle.pregens.map((pregen, at) => item("pregen", ids.pregens[at], pregen.name)),
  ];
}

export type BookStory = { name: string; cards: string[] };

const keyOf = (item: BookItem) => pickKey(item.kind, item.id);

// The stories on the board: every set of two or more cards joined by arrows,
// whichever way they point, named after the card it opens on.
export function storiesOf(items: BookItem[]): BookStory[] {
  const cards = items.filter((item) => item.kind === "card");
  const joined = new Map(cards.map((card) => [keyOf(card), new Set<string>()]));
  const led = new Set<string>();
  for (const card of cards) {
    for (const to of card.leads) {
      if (to === keyOf(card) || !joined.has(to)) continue;
      joined.get(keyOf(card))!.add(to);
      joined.get(to)!.add(keyOf(card));
      led.add(to);
    }
  }
  const seen = new Set<string>();
  const stories: BookStory[] = [];
  for (const card of cards) {
    if (seen.has(keyOf(card))) continue;
    const group = new Set([keyOf(card)]);
    for (const at of group) for (const next of joined.get(at)!) group.add(next);
    for (const at of group) seen.add(at);
    if (group.size < 2) continue;
    const members = cards.filter((entry) => group.has(keyOf(entry)));
    const opens = members.find((entry) => entry.detail === BEAT_LABELS.hook) ?? members.find((entry) => !led.has(keyOf(entry))) ?? members[0];
    stories.push({ name: opens.name, cards: members.map(keyOf) });
  }
  return stories;
}

// Everything a story needs to be read on its own.
export function storyPick(items: BookItem[], story: BookStory): Set<string> {
  const byKey = new Map(items.map((item) => [keyOf(item), item]));
  // `close` is the story's own; `picked` also holds where it happens and
  // what its text names, which bring their maps but nothing else that is
  // there.
  const close = new Set(story.cards.filter((key) => byKey.has(key)));
  for (const key of close) for (const next of byKey.get(key)!.uses) if (byKey.has(next)) close.add(next);
  const picked = new Set(close);
  for (const key of close) for (const next of byKey.get(key)!.names) if (byKey.has(next)) picked.add(next);
  for (const item of items) {
    if (item.kind === "shop" && item.follows.some((key) => close.has(key))) picked.add(keyOf(item));
  }
  for (const key of picked) for (const next of [...byKey.get(key)!.uses, ...byKey.get(key)!.within]) if (byKey.has(next)) picked.add(next);
  for (const item of items) {
    if (item.kind !== "shop" && item.follows.some((key) => picked.has(key))) picked.add(keyOf(item));
  }
  return picked;
}

// What belongs to no story at all: a premise, loose cards, lore nobody
// names. Left out of a one-story book until the author adds it, and said so.
export function untiedOf(items: BookItem[], stories: BookStory[]): string[] {
  const tied = new Set(stories.flatMap((story) => [...storyPick(items, story)]));
  return items.map(keyOf).filter((key) => !tied.has(key));
}

// What the ticked things use that is not ticked itself: a fight whose map
// stays out prints without it, which the author may not have meant.
export function missingOf(items: BookItem[], ticked: ReadonlySet<string>): string[] {
  const used = new Set(items.filter((item) => ticked.has(keyOf(item))).flatMap((item) => item.uses));
  return items.map(keyOf).filter((key) => used.has(key) && !ticked.has(key));
}

// The ticks as the server reads them; null for everything ticked, which is
// the whole workshop as it stands when the book is made.
export function pickOf(items: BookItem[], ticked: ReadonlySet<string>): BookPick | null {
  if (items.every((item) => ticked.has(keyOf(item)))) return null;
  const pick: BookPick = {};
  for (const item of items) if (ticked.has(keyOf(item))) (pick[item.kind] ??= []).push(item.id);
  return pick;
}

// Whether a row is in the book, for the export.
export function pickTest(pick: BookPick | null | undefined): (kind: PickKind, id: string) => boolean {
  if (!pick) return () => true;
  const sets = new Map(PICK_KINDS.map((kind) => [kind, new Set(pick[kind] ?? [])]));
  return (kind, id) => sets.get(kind)!.has(id);
}

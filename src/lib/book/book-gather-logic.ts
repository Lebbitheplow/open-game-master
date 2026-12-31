import { parseGoals, parsePersonality, parseRelations } from "../dm/npc-logic.ts";
import { describePersonality, describeRelation } from "../npcs/forge.ts";
import type { WorkshopBundle } from "../workshop/bundle-schema.ts";
import type { BookClock, BookClue, BookDrawnMap, BookLore, BookMap } from "./book-model.ts";

// What a book reads beside a bundle's plain rows: the clues and clocks of
// the story board, the maps nobody has painted a picture of yet, and what
// WorldForge keeps about a place, a person or a faction. Pure; book-logic.ts
// puts them where they are read.

type Raw = Record<string, unknown>;
const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const raw = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {});

// Where a clue is found: the person, place, item or faction it points at.
function clueOf(bundle: WorkshopBundle, clue: WorkshopBundle["clues"][number]): BookClue {
  const lists = { npc: bundle.npcs, location: bundle.locations, faction: bundle.factions } as const;
  const target = clue.target;
  const row = target && target.kind !== "item" && target.index !== null ? lists[target.kind][target.index] : undefined;
  return { text: clue.text, where: row?.name ?? target?.name ?? "" };
}

// Each card's clues by its place on the board, and the ones that lead to no
// card in the book.
export function cluesByCard(bundle: WorkshopBundle): { of: (card: number) => BookClue[]; loose: BookClue[] } {
  const byCard = new Map<number, BookClue[]>();
  const loose: BookClue[] = [];
  for (const clue of bundle.clues ?? []) {
    const card = clue.revelation;
    if (card !== null && bundle.storyboard[card]?.kind === "secret") byCard.set(card, [...(byCard.get(card) ?? []), clueOf(bundle, clue)]);
    else loose.push(clueOf(bundle, clue));
  }
  return { of: (card) => byCard.get(card) ?? [], loose };
}

export function clocksOf(bundle: WorkshopBundle): BookClock[] {
  return (bundle.clocks ?? []).map((clock) => ({
    name: clock.name,
    segments: clock.segments,
    filled: Math.min(clock.filled, clock.segments),
    fills: clock.fills,
    pace: clock.pace,
    about:
      clock.attach.index === null
        ? ""
        : clock.attach.kind === "faction"
          ? (bundle.factions[clock.attach.index]?.name ?? "")
          : clock.attach.kind === "quest"
            ? (bundle.storyboard[clock.attach.index]?.title ?? "")
            : "",
  }));
}

// The picture of each prepared map: its own, or a token for one the browser
// paints from its squares as the map tools do. A map with neither (a fight
// in the open, never drawn) has none.
export function mapPictures(bundle: WorkshopBundle, seedKeys: string[]): { pictures: string[]; drawn: Record<string, BookDrawnMap> } {
  const drawn: Record<string, BookDrawnMap> = {};
  const pictures = bundle.maps.map((map, index) => {
    if (map.backdrop) return map.backdrop;
    if (map.terrain.length < map.width * map.height || !map.terrain.trim()) return "";
    const token = `drawn:map:${index}`;
    drawn[token] = {
      kind: "battle",
      width: map.width,
      height: map.height,
      terrain: map.terrain,
      theme: map.theme,
      genre: bundle.genre ?? "",
      // The dressing is dealt from the map's own id, so the book shows the
      // picture its author has been looking at.
      seedKey: seedKeys[index] || `book:${map.seed}:${index}`,
      skin: map.skin ?? {},
      props: map.props ?? [],
      labels: map.labels ?? [],
    };
    return token;
  });
  return { pictures, drawn };
}

// The region map of every land, home first. Always drawn, even over a
// picture of the author's: the places' names are the map's own, not the
// picture's.
export function regionMaps(bundle: WorkshopBundle): { maps: BookMap[]; drawn: Record<string, BookDrawnMap> } {
  const drawn: Record<string, BookDrawnMap> = {};
  const realms = bundle.realms ?? [];
  const lands = [
    ...(bundle.overworld ? [{ name: realms.find((realm) => realm.ref === "")?.name ?? "", map: bundle.overworld }] : []),
    ...realms.flatMap((realm) => (realm.map ? [{ name: realm.name, map: realm.map }] : [])),
  ];
  const maps = lands.map((land, index) => {
    const { anchors, ...map } = land.map;
    const token = `drawn:region:${index}`;
    drawn[token] = {
      kind: "region",
      genre: bundle.genre ?? "",
      map,
      places: anchors.flatMap((anchor) => {
        const place = bundle.locations[anchor.location];
        return place ? [{ id: String(anchor.location), name: place.name, x: anchor.x, y: anchor.y, partOf: place.partOf ?? "", connections: place.connections }] : [];
      }),
    };
    return { name: land.name, notes: land.map.notes, image: token };
  });
  return { maps, drawn };
}

export type WorldText = { article: string; truth: string; picture: string };

// What WorldForge keeps about a bundle's row: the full account beside the
// row's own line, the truth only the GM knows, and a place's picture
// (src/lib/worldforge/account.ts says which text is which).
export function worldText(bundle: WorkshopBundle, shelf: "location" | "npc" | "faction" | "lore", index: number, rowText: string): WorldText {
  const world = bundle.world as { doc?: unknown; entryImages?: Record<string, string> } | null | undefined;
  const ref = `${shelf}:#${index}`;
  const entry = raw(raw(raw(world?.doc).entries)[ref]);
  const article = str(entry.article);
  const own = rowText.trim();
  // An older article a lore entry still holds is never shown in its place,
  // and a row that is the start of its article is not printed twice.
  const same = !article || article === own || own.startsWith(article);
  return { article: shelf === "lore" || same ? "" : article, truth: str(entry.hiddenTruth), picture: str(world?.entryImages?.[ref]) };
}

// A row's own line and its article as one text, when the line only opens it.
export function withArticle(rowText: string, article: string): string {
  const own = rowText.trim().replace(/…$/, "");
  if (!article) return rowText;
  return !own || article.startsWith(own) ? article : `${rowText.trim()}\n\n${article}`;
}

// The world's secrets no card uses, which nothing else in the book prints.
export function looseSecrets(bundle: WorkshopBundle): BookLore[] {
  const secrets = raw((bundle.world as { doc?: unknown } | null | undefined)?.doc).secrets;
  const used = new Set(bundle.storyboard.map((card) => card.links.secret).filter(Boolean));
  return (Array.isArray(secrets) ? secrets.map(raw) : [])
    .filter((secret) => !used.has(str(secret.id)) && (str(secret.title) || str(secret.notes)))
    .map((secret) => ({ title: str(secret.title), category: "secret", body: str(secret.notes), image: "", style: "plain" as const, truth: "" }));
}

// Who somebody is, in words. The Cast keeps a personality as six numbers,
// goals as three and ties as scores, all JSON in their columns, and a book
// says what the Cast's own page says of them. A bundle written by hand may
// hold plain words instead, which stay as they are.
export function personWords(npc: { personality: string; goals: string; relations: string }): { personality: string; goals: string; relations: string } {
  const stored = (text: string) => /^\s*[[{]/.test(text);
  const goals = stored(npc.goals) ? parseGoals(npc.goals) : null;
  return {
    personality: stored(npc.personality) ? describePersonality(parsePersonality(npc.personality)) : npc.personality,
    goals: goals ? [...new Set([goals.ambition, goals.session?.text, goals.scene])].filter(Boolean).join("; ") : npc.goals,
    relations: stored(npc.relations)
      ? parseRelations(npc.relations).map((tie) => `${tie.npcName} (${tie.note || describeRelation(tie.score)})`).join(", ")
      : npc.relations,
  };
}

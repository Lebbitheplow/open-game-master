// An adventure book: a workshop laid out as the kind of PDF people share,
// read and print, rather than a file only this app opens (the bundle).
//
// The model is plain data and language-neutral: the server builds it from a
// workshop (src/lib/db/workshop-book.ts), the browser sets it in type
// (book-pdf.ts), and only the browser translates the book's own labels, so
// a French GM gets "Classe d'armure" while their prose stays theirs. Pictures
// are data URLs, as a bundle carries them, so the browser never has to ask
// the host for a file (the apps' native screens would need a token to).

export type BookImage = string;

export type BookParty = { size: number; level: number };

export type BookRouteKind = "then" | "choice" | "optional";

// Where a card's arrows lead, by the number the scene is printed under.
export type BookLead = { kind: BookRouteKind; label: string; to: number; title: string };

export type BookRosterRow = { name: string; count: number };

export type BookFight = {
  name: string;
  roster: BookRosterRow[];
  battlefield: string;
  notes: string;
  map: BookImage;
  // Total experience of the roster, 0 when no creature resolved, and how
  // hard the fight is for the party the book is written for (SRD 5.1
  // encounter math): "" when nothing resolved.
  xp: number;
  difficulty: string;
};

export type BookPlace = {
  name: string;
  description: string;
  // What only the GM knows of it (WorldForge's hidden truth), "" for none;
  // the same on a person, a faction and a lore entry.
  truth: string;
  picture: BookImage;
  partOf: string;
  connections: string[];
  map: BookImage;
};

export type BookNpc = {
  name: string;
  role: string;
  race: string;
  gender: string;
  attitude: string;
  trait: string;
  personality: string;
  goals: string;
  relations: string;
  article: string;
  truth: string;
  portrait: BookImage;
  // The creature in Appendix A whose numbers it fights with, "" for none.
  statBlock: string;
};

export type BookFaction = {
  name: string;
  blurb: string;
  goal: string;
  attitude: string;
  members: string[];
  truth: string;
  portrait: BookImage;
};

export type BookLore = {
  title: string;
  category: string;
  body: string;
  image: BookImage;
  style: "plain" | "parchment" | "notice";
  truth: string;
};

// One storyboard card, in reading order. Backstory and hooks are read in
// the introduction; every other kind is a numbered scene.
export type BookScene = {
  number: number;
  kind: string;
  title: string;
  body: string;
  who: string;
  where: string;
  // The place, told in full the first time a scene stands there.
  place: BookPlace | null;
  fight: BookFight | null;
  map: BookImage;
  leads: BookLead[];
  // The clues that lead the party to a "Something hidden" card.
  clues: BookClue[];
};

export type BookClue = { text: string; where: string };

// A progress clock: what is coming, how close it is and what happens then.
export type BookClock = { name: string; segments: number; filled: number; fills: string; pace: "day" | "week" | "manual"; about: string };

export type BookTable = { name: string; die: string; rows: Array<{ range: string; text: string }> };

// Prices in copper, written out in the reader's coins (srd/currency.ts formatPrice).
export type BookShop = { name: string; kind: string; keeper: string; place: string; stock: Array<{ name: string; priceCp: number }> };

export type BookStatEntry = { name: string; text: string };

export type BookStatBlock = {
  name: string;
  // "Small humanoid (goblinoid), neutral evil"
  subtitle: string;
  ac: string;
  hp: string;
  speed: string;
  abilities: Array<{ ability: string; score: number; mod: string }>;
  // Saving Throws, Skills, Senses, Languages, Challenge and the rest, each
  // only when the block says something. The label is the English source
  // the browser translates.
  details: Array<{ label: string; text: string }>;
  // Traits (untitled), Actions, Bonus Actions, Reactions, Legendary Actions.
  sections: Array<{ title: string; intro: string; entries: BookStatEntry[] }>;
  // What its author wrote about it, printed under the block, and what its
  // licence asks a copy to say. Absent for a creature from the books.
  lore?: string;
  credit?: string[];
};

// A labelled line under an entry's name. The label is an English source the
// browser translates; `level` fills a label that names one.
export type BookEntryLine = { label: string; text: string; level?: number };

// A feature, a trait or an option inside an entry, with the level it comes
// at. `own` marks a heading the book wrote rather than the author.
export type BookEntryPart = { name: string; text: string; level?: number; own?: boolean };

// A homebrew spell, item, class, species or any other kind the workshop
// builds (book-entry-logic.ts).
export type BookEntry = {
  name: string;
  kind: string;
  line: string;
  lines: BookEntryLine[];
  text: string;
  parts: BookEntryPart[];
  // Text that follows the parts: a species' traits, a feat's uses.
  after: string;
  higher: string;
  // What its licence asks a copy to say.
  credit: string[];
};

export type BookPregen = {
  name: string;
  summary: string;
  ac: number;
  hp: number;
  speed: number;
  abilities: Array<{ ability: string; score: number; mod: string }>;
  skills: string;
  equipment: string;
  features: string;
  spells: string;
  portrait: BookImage;
};

export type BookMap = { name: string; notes: string; image: BookImage };

// A map made in the app has no picture of its own until something paints it.
// The book names it by a token where a picture would go, and carries what the
// browser needs to paint it: the squares of a battle map, or a region map.
export type BookDrawnMap =
  | { kind: "battle"; width: number; height: number; terrain: string; theme: string; genre: string; seedKey: string; skin: unknown; props: unknown[]; labels: unknown[] }
  | { kind: "region"; genre: string; map: Record<string, unknown> & { width: number; height: number }; places: BookMapPlace[] };

// A place on a region map, with what the map needs to fold it into a bigger
// one and to draw the road to the next.
export type BookMapPlace = { id: string; name: string; x: number; y: number; partOf: string; connections: string[] };

export type AdventureBook = {
  // "collection": a shelf of homebrew with no story, so no introduction and
  // no party on the cover. Absent from a host older than collections.
  form?: "adventure" | "collection";
  title: string;
  blurb: string;
  author: string;
  version: string;
  homepage: string;
  inspiredBy: string;
  // A quick book: its author was never asked what it is inspired by, and
  // the credits page says so.
  uncredited?: boolean;
  rightsHolder: string;
  premise: string;
  houseRules: string;
  party: BookParty;
  cover: BookImage;
  background: BookScene[];
  hooks: BookScene[];
  scenes: BookScene[];
  places: BookPlace[];
  fights: BookFight[];
  cast: BookNpc[];
  factions: BookFaction[];
  handouts: BookLore[];
  gmLore: BookLore[];
  tables: BookTable[];
  shops: BookShop[];
  creatures: BookStatBlock[];
  entries: BookEntry[];
  pregens: BookPregen[];
  maps: BookMap[];
  // Clues that lead to nothing the book prints as a scene.
  clues: BookClue[];
  clocks: BookClock[];
  // By token (BookDrawnMap).
  drawn: Record<string, BookDrawnMap>;
};

// A book from a host older than clues, clocks, truths and whole homebrew
// entries, which the apps' own screens still set: what it never sent reads
// as empty.
export function completeBook(book: AdventureBook): AdventureBook {
  const place = (row: BookPlace): BookPlace => ({ ...row, truth: row.truth ?? "", picture: row.picture ?? "" });
  const scene = (row: BookScene): BookScene => ({ ...row, clues: row.clues ?? [], place: row.place ? place(row.place) : null });
  const lore = (row: BookLore): BookLore => ({ ...row, truth: row.truth ?? "" });
  return {
    ...book,
    background: book.background.map(scene),
    hooks: book.hooks.map(scene),
    scenes: book.scenes.map(scene),
    places: book.places.map(place),
    cast: book.cast.map((row) => ({ ...row, article: row.article ?? "", truth: row.truth ?? "" })),
    factions: book.factions.map((row) => ({ ...row, truth: row.truth ?? "" })),
    handouts: book.handouts.map(lore),
    gmLore: book.gmLore.map(lore),
    entries: book.entries.map((row) => ({ ...row, lines: row.lines ?? [], parts: row.parts ?? [], after: row.after ?? "", higher: row.higher ?? "", credit: row.credit ?? [] })),
    clues: book.clues ?? [],
    clocks: book.clocks ?? [],
    drawn: book.drawn ?? {},
  };
}

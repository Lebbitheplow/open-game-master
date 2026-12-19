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
  portrait: BookImage;
};

export type BookLore = {
  title: string;
  category: string;
  body: string;
  image: BookImage;
  style: "plain" | "parchment" | "notice";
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
};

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
};

export type BookEntry = { name: string; kind: string; line: string; text: string };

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

export type AdventureBook = {
  title: string;
  blurb: string;
  author: string;
  version: string;
  homepage: string;
  inspiredBy: string;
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
};

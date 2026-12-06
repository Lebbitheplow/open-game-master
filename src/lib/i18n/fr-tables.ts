// The French name tables beside the catalog: the official SRD 5.1 names
// (src/lib/content/names-fr.ts), our own translations of the rest
// (names-fr-translated.ts) and the class resources' lines
// (src/lib/srd/class-resources-fr-data.ts). About 27 KiB gzip together, so they
// are installed with the catalog rather than imported by the readers
// (translate.ts says where and when), and read English until they are in.
export type FrTables = {
  names: Record<string, Record<string, string>>;
  translated: Record<string, Record<string, string>>;
  resources: Record<string, { name: string; guidance: string }>;
};

const STORE = "__odmFrTables";

export function installFrTables(tables: FrTables): void {
  (globalThis as typeof globalThis & { [STORE]?: FrTables })[STORE] = tables;
}

export function frTables(): FrTables | null {
  return (globalThis as typeof globalThis & { [STORE]?: FrTables })[STORE] ?? null;
}

// Another language's names by table and key (German's core names today,
// src/lib/content/names-de.ts): installed with that language's catalog the
// same way and read by contentName, so a language gains names by installing
// a table and no reader changes.
export type NameTables = Record<string, Record<string, string>>;

const NAMES_STORE = "__odmNameTables";

function nameStore(): Record<string, NameTables> {
  const holder = globalThis as typeof globalThis & { [NAMES_STORE]?: Record<string, NameTables> };
  holder[NAMES_STORE] ??= {};
  return holder[NAMES_STORE];
}

export function installNameTables(locale: string, tables: NameTables): void {
  nameStore()[locale] = tables;
}

export function nameTables(locale: string): NameTables | null {
  return nameStore()[locale] ?? null;
}

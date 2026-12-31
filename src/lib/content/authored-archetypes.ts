import subclassesJson from "@/lib/srd/subclasses.json";

// The subclasses written for this game, as their compendium entries read.
// The pack build composes them from subclasses.json, so a pack built before a
// feature was reworded still said the old thing, and every translation of the
// new wording fell back to English. The bundled table is the source, so a
// pack's own copy is never served over it.

export const AUTHORED_ARCHETYPE_DOCUMENT = "odm-expanded";

type AuthoredSubclass = {
  name: string;
  desc: string;
  levels: Record<string, Array<{ n: string; d: string }>>;
  spells?: Record<string, string[]>;
};

const byLevel = <T>(table: Record<string, T>): Array<[string, T]> => Object.entries(table).sort((a, b) => Number(a[0]) - Number(b[0]));

// Also what scripts/import-open5e.mjs writes into the pack.
export function authoredArchetypeText(entry: AuthoredSubclass): string {
  const levels = byLevel(entry.levels).map(([level, features]) => `**Level ${level}.** ${features.map((feature) => `*${feature.n}.* ${feature.d}`).join(" ")}`);
  const spells = entry.spells
    ? `\n\n**Always-prepared spells.** ${byLevel(entry.spells)
        .map(([level, names]) => `Level ${level}: ${names.join(", ")}.`)
        .join(" ")}`
    : "";
  return `${entry.desc}\n\n${levels.join("\n\n")}${spells}`;
}

let texts: Map<string, string> | null = null;

// A pack row's data with today's text, for a subclass this server carries.
export function withAuthoredText(table: string, documentSlug: string, data: Record<string, unknown>): Record<string, unknown> {
  if (table !== "archetypes" || documentSlug !== AUTHORED_ARCHETYPE_DOCUMENT) {
    return data;
  }
  texts ??= new Map(
    Object.entries(subclassesJson.classes as unknown as Record<string, AuthoredSubclass[]>).flatMap(([classId, entries]) => entries.map((entry) => [`${classId}|${entry.name}`, authoredArchetypeText(entry)] as const)),
  );
  const desc = texts.get(`${data.class}|${data.name}`);
  return desc ? { ...data, desc } : data;
}

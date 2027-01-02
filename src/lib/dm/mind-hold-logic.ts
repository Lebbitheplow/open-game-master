// What a spell or a feature has put on somebody's mind for a time: who did it,
// what it makes of them, until when, what ends it, and whether they know of it
// afterwards. Kept on the person's record (npc-state-logic.ts `minds`) beside
// the attitude that is their own, which a spell never overwrites: a charmed
// clerk was written down as "friendly" with set_npc and was still the party's
// friend days after the hour was over (epic run 2027-01-01, #13).
//
// Each row is the spell's own SRD 5.1 text. A charm with no row here (a class
// feature's, a table's own spell) makes its target the charmer's to talk to,
// with advantage, and nothing else.
//
// Pure, so scripts/test-mind-hold.mjs can drive it.
import { textKey } from "../language/text-logic.ts";

// friend: a friendly acquaintance of the one who cast it, and of nobody else.
// indifferent: no longer hostile to those the caster chose (Calm Emotions).
// obeys: does what the caster orders. course: follows one course it was given.
// stupor: takes no part in anything. asleep: a pool's sleep. charmed: charmed,
// and its text makes no more of them.
export const MIND_KINDS = ["friend", "indifferent", "obeys", "course", "stupor", "asleep", "charmed"] as const;
export type MindKind = (typeof MIND_KINDS)[number];

export type MindHold = {
  // The caster, by name and by sheet.
  by: string;
  byId: string;
  // The spell or the feature.
  spell: string;
  kind: MindKind;
  // The clock's minute it ends at; null for one with no count.
  until: number | null;
  // When it was laid (ISO): the minutes of the turn that laid it do not count
  // against it, as with a condition on a hero (clock.ts `automatic`).
  laid: string;
  // SRD 5.1, Charmed: the charmer has advantage on social checks with them.
  charms?: true;
  // Harm from the caster or their companions ends it.
  harmEnds?: true;
  // When it ends they know who did it.
  knows?: true;
  slotLevel?: number;
  // The order or the course given, in the GM's words.
  what?: string;
};

// What they know of a charm that is over.
export type MindKnown = { by: string; spell: string };

export type MindRule = {
  kind: MindKind;
  charms?: true;
  harmEnds?: true;
  knows?: true;
  // The casting lays it with no save asked (Awaken).
  willing?: true;
  // How long, where the spell's own duration does not say it.
  rounds?: number;
};

const RULES: Record<string, MindRule> = {
  "charm person": { kind: "friend", charms: true, harmEnds: true, knows: true },
  "animal friendship": { kind: "friend", charms: true, harmEnds: true },
  // An instantaneous spell whose charm lasts 30 days.
  awaken: { kind: "friend", charms: true, harmEnds: true, willing: true, rounds: 30 * 1440 * 10 },
  "calm emotions": { kind: "indifferent", harmEnds: true },
  "dominate person": { kind: "obeys", charms: true },
  "dominate beast": { kind: "obeys", charms: true },
  "dominate monster": { kind: "obeys", charms: true },
  suggestion: { kind: "course", harmEnds: true },
  "mass suggestion": { kind: "course", harmEnds: true },
  geas: { kind: "course", charms: true },
  "planar binding": { kind: "obeys" },
  compulsion: { kind: "course" },
  "hypnotic pattern": { kind: "stupor", charms: true, harmEnds: true },
  "modify memory": { kind: "stupor", charms: true, harmEnds: true },
};

const BY_KEY = new Map(Object.entries(RULES).map(([name, rule]) => [textKey(name), rule]));

// The rule of a spell or feature, or of any other that charms; null for one
// that does nothing to a mind.
export function mindRuleFor(spell: string, effect: { condition?: string | null; endsOnDamage?: boolean } = {}): MindRule | null {
  const own = BY_KEY.get(textKey(spell));
  if (own) {
    return own;
  }
  return textKey(effect.condition ?? "") === "charmed" ? { kind: "charmed", charms: true, ...(effect.endsOnDamage ? { harmEnds: true as const } : {}) } : null;
}

const word = (value: unknown, most: number) => (typeof value === "string" ? value.trim().slice(0, most) : "");

export function parseMindHolds(raw: unknown): MindHold[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.flatMap((entry): MindHold[] => {
    const record = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
    const by = word(record.by, 80);
    const spell = word(record.spell, 80);
    const kind = MIND_KINDS.find((each) => each === record.kind);
    if (!by || !spell || !kind) {
      return [];
    }
    const what = word(record.what, 120);
    return [
      {
        by,
        byId: word(record.byId, 80),
        spell,
        kind,
        until: typeof record.until === "number" && Number.isFinite(record.until) ? record.until : null,
        laid: word(record.laid, 40),
        ...(record.charms === true ? { charms: true as const } : {}),
        ...(record.harmEnds === true ? { harmEnds: true as const } : {}),
        ...(record.knows === true ? { knows: true as const } : {}),
        ...(typeof record.slotLevel === "number" ? { slotLevel: record.slotLevel } : {}),
        ...(what ? { what } : {}),
      },
    ];
  });
}

export function parseMindKnown(raw: unknown): MindKnown | null {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const by = word(record.by, 80);
  const spell = word(record.spell, 80);
  return by && spell ? { by, spell } : null;
}

// One more hold on a mind: a second casting of the same spell by the same
// caster takes the place of the first.
export function withMindHold(holds: readonly MindHold[], hold: MindHold): MindHold[] {
  return [...holds.filter((each) => !(each.byId === hold.byId && textKey(each.spell) === textKey(hold.spell))), hold];
}

type Feeling = "hostile" | "indifferent" | "friendly";
const WARMTH: readonly Feeling[] = ["hostile", "indifferent", "friendly"];

export function warmerThan(next: Feeling, now: Feeling): boolean {
  return WARMTH.indexOf(next) > WARMTH.indexOf(now);
}

export function colder(attitude: Feeling): Feeling {
  return WARMTH[Math.max(0, WARMTH.indexOf(attitude) - 1)];
}

// How they take one hero while the holds last: the charmer as a friend, and
// those calmed toward as nobody to hate. Everybody else meets them as they are.
export function attitudeUnder(attitude: Feeling, holds: readonly MindHold[], characterId: string): Feeling {
  if (holds.some((hold) => hold.kind === "friend" && hold.byId === characterId)) {
    return "friendly";
  }
  return attitude === "hostile" && holds.some((hold) => hold.kind === "indifferent") ? "indifferent" : attitude;
}

// The hold that gives this hero advantage on social checks with them.
export function charmFor(holds: readonly MindHold[], characterId: string): MindHold | null {
  return holds.find((hold) => hold.charms && hold.byId === characterId) ?? null;
}

// Why nobody can talk them round at all, or null.
export function beyondWords(holds: readonly MindHold[]): MindHold | null {
  return holds.find((hold) => hold.kind === "asleep" || hold.kind === "stupor") ?? null;
}

export function leftWords(until: number | null, now: number): string {
  return until === null ? "until it is ended" : `${spanWords(until - now)} left`;
}

function spanWords(span: number): string {
  const minutes = Math.max(1, Math.ceil(span));
  const [count, unit] = minutes < 100 ? [minutes, "minute"] : minutes < 48 * 60 ? [Math.round(minutes / 60), "hour"] : [Math.round(minutes / 1440), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

// A hold as the roster line says it.
export function mindWords(hold: MindHold, now: number): string {
  const by = `${hold.by} (${hold.spell}, ${leftWords(hold.until, now)})`;
  const what = hold.what ? `: ${hold.what}` : "";
  switch (hold.kind) {
    case "friend":
      return `charmed by ${by}: takes ${hold.by} alone for a friendly acquaintance; a secret or a risk still needs social_check`;
    case "indifferent":
      return `calmed by ${by}: hostile to nobody while it lasts`;
    case "obeys":
      return `obeys ${by}${what}`;
    case "course":
      return `bound by ${by} to one course${what}`;
    case "stupor":
      return `entranced by ${by}: does nothing`;
    case "asleep":
      return `asleep by ${by}: harm or a shake wakes them`;
    default:
      return `charmed by ${by}`;
  }
}

export function knownWords(known: MindKnown): string {
  return `knows ${known.by} used ${known.spell} on them`;
}

// The line a cast's answer carries for what its failure laid.
export function laidLine(name: string, hold: MindHold, now: number): string {
  const lasts = hold.until === null ? "until it is ended" : `for ${spanWords(hold.until - now)}`;
  const ends = hold.harmEnds ? ", or until the party harms them" : "";
  switch (hold.kind) {
    case "friend":
      return `${name} takes ${hold.by} for a friendly acquaintance ${lasts}${ends}; the server keeps it and ends it, so do not write it down with set_npc. Nothing makes them tell a secret or take a risk: for that call social_check with ${hold.by}, who has advantage.`;
    case "indifferent":
      return `${name} is hostile to nobody ${lasts}${ends}; the server keeps it and ends it.`;
    case "obeys":
      return `${name} obeys ${hold.by} ${lasts}; the server keeps it and ends it.`;
    case "course":
      return `${name} keeps to the course it was given ${lasts}${ends}; the server keeps it and ends it.`;
    case "stupor":
      return `${name} is entranced and does nothing ${lasts}${ends}.`;
    case "asleep":
      return `${name} sleeps ${lasts}, or until harmed or shaken awake; the server keeps it and ends it.`;
    default:
      return `${name} is charmed by ${hold.by} ${lasts}${ends}: ${hold.by} has advantage on social_check with them, and nothing makes them obey.`;
  }
}

// The line for one that ended.
export function endedLine(name: string, hold: MindHold, attitude: string): string {
  const over = hold.kind === "asleep" ? `${name} wakes: ${hold.spell} by ${hold.by} is over.` : `${hold.spell} by ${hold.by} no longer holds ${name}.`;
  return hold.knows ? `${over} ${name} knows ${hold.by} charmed them, and is ${attitude} toward the party.` : over;
}

// The conditions it is on the board as, and how long each has left.
export function mindConditions(hold: MindHold, now: number): { conditions: string[]; rounds: number | null } {
  const rounds = hold.until === null ? null : Math.max(1, Math.ceil((hold.until - now) * 10));
  const conditions = hold.kind === "asleep" ? ["unconscious"] : [...(hold.charms ? ["charmed"] : []), ...(hold.kind === "stupor" ? ["incapacitated"] : [])];
  return { conditions, rounds };
}

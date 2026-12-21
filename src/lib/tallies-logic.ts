// A character's tallies (the notes wave, P1): what the record says they did,
// counted by code, for the whole campaign and for each session. Pure, so
// scripts/test-character-tallies.mjs counts without a database; the reader
// is src/lib/tallies.ts.
//
// The counts follow the after-fight card's own rules
// (src/lib/dm/encounter-summary.ts), so the sheet and the card never
// disagree about a fight:
//
//   - damage dealt: a damage roll the server landed on an enemy, by whoever
//     rolled it. An area's one roll landing on many is on nobody's line, as
//     it is on the card.
//   - foes downed: the final blow on each enemy that died, credited to the
//     roller of the last damage the server landed on it.
//   - damage taken and healing: the sheet's own record, a change taken back
//     (undone, reverted) not counted. Healing is credited to the healer the
//     record names; a heal recorded before the healer was kept names nobody.
//   - critical hits: attack rolls on a natural 20. Natural 1s: any d20 roll
//     of theirs that came up 1.
//   - spells cast: a spell slot spent, or a spell's attack or damage dice,
//     with one casting's several rolls (Scorching Ray's rays, the slot and its
//     dice) counted once.
//   - sessions attended: sessions in which they rolled, spoke or their sheet
//     changed.
//
// Only what every seat may see is counted: a roll rolled in secret, blind or
// for the GM's eyes stays out, so a tally never tells a player what a hidden
// roll was.

export const TALLY_KEYS = ["dealt", "downed", "taken", "healed", "crits", "nat1s", "spells", "sessions"] as const;
export type TallyKey = (typeof TALLY_KEYS)[number];
export type TallyCounts = Record<TallyKey, number>;

export function emptyCounts(): TallyCounts {
  return { dealt: 0, downed: 0, taken: 0, healed: 0, crits: 0, nat1s: 0, spells: 0, sessions: 0 };
}

// A roll as the counts read it.
export type TallyRoll = {
  // Who made it: the sheet that rolled, or null for an enemy's, a pet's or a
  // hazard's (encounter-summary.ts rollerOf).
  rollerId: string | null;
  kind: string;
  total: number;
  // The enemy the server landed its damage on, or null.
  landedOn: string | null;
  crit: "nat20" | "nat1" | null;
  // The spell it was the dice of, or "".
  spell: string;
  at: string;
  // Every seat may see it.
  open: boolean;
};

// A sheet change as the counts read it.
export type TallyAudit = {
  characterId: string;
  kind: string;
  // Hit points it moved.
  amount: number;
  // The sheet whose healing it was, when the record names one.
  by: string | null;
  // The spell a slot was spent on, or "".
  spell: string;
  at: string;
};

export type TallyActivity = { characterId: string; at: string };

// One session: from its start (null: the campaign's beginning) to its end
// (null: still going).
export type TallySession = { number: number; from: string | null; to: string | null };

// The sessions of a campaign from its session events, oldest first. The
// first session runs from the campaign's beginning to the first end; each
// later one from its start to its end. A campaign that never ended a session
// is one session, still going.
export function sessionsFrom(events: ReadonlyArray<{ type: string; number?: number; at: string }>): TallySession[] {
  const sessions: TallySession[] = [];
  let open: TallySession | null = { number: 1, from: null, to: null };
  for (const event of events) {
    if (event.type === "session_ended") {
      const closing: TallySession = open ?? { number: (sessions.at(-1)?.number ?? 0) + 1, from: sessions.at(-1)?.to ?? null, to: null };
      closing.to = event.at;
      if (typeof event.number === "number" && event.number > 0) closing.number = event.number;
      sessions.push(closing);
      open = null;
    } else if (event.type === "session_started") {
      if (open) {
        // A start with no end before it (an older record): the open session
        // ends where the next begins.
        open.to = event.at;
        sessions.push(open);
      }
      const number = typeof event.number === "number" && event.number > 0 ? event.number : (sessions.at(-1)?.number ?? 0) + 1;
      open = { number, from: event.at, to: null };
    }
  }
  if (open) sessions.push(open);
  return sessions;
}

export function inSession(at: string, session: TallySession | null | undefined): boolean {
  if (!session) return true;
  const moment = Date.parse(at);
  if (!Number.isFinite(moment)) return false;
  if (session.from && moment < Date.parse(session.from)) return false;
  if (session.to && moment > Date.parse(session.to)) return false;
  return true;
}

// Rolls of one spell by one caster this close together are one casting.
const ONE_CASTING_MS = 20_000;

function spellKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

// The counts for each of these characters over the whole record, or only
// within one session. Rows of anyone else are passed over.
export function countTallies(input: {
  characterIds: readonly string[];
  rolls: readonly TallyRoll[];
  audits: readonly TallyAudit[];
  // Enemies that died, by id.
  dead: ReadonlySet<string>;
  session?: TallySession | null;
}): Map<string, TallyCounts> {
  const counts = new Map(input.characterIds.map((id) => [id, emptyCounts()]));
  const within = (at: string) => inSession(at, input.session);
  const line = (id: string | null) => (id ? counts.get(id) : undefined);

  // The final blow on each enemy that died: the last damage landed on it,
  // over the whole record, counted where it fell.
  const lastBlow = new Map<string, TallyRoll>();
  for (const roll of input.rolls) {
    if (roll.kind === "damage" && roll.landedOn && roll.open) lastBlow.set(roll.landedOn, roll);
  }
  for (const [enemyId, roll] of lastBlow) {
    const mine = line(roll.rollerId);
    if (mine && input.dead.has(enemyId) && within(roll.at)) mine.downed += 1;
  }

  const casts: Array<{ caster: string; spell: string; at: number }> = [];
  for (const roll of input.rolls) {
    const mine = line(roll.rollerId);
    if (!mine || !roll.open || !within(roll.at)) continue;
    if (roll.kind === "damage" && roll.landedOn) mine.dealt += Math.max(0, roll.total);
    if (roll.kind === "attack" && roll.crit === "nat20") mine.crits += 1;
    if (roll.crit === "nat1") mine.nat1s += 1;
    if (roll.spell && (roll.kind === "attack" || roll.kind === "damage")) casts.push({ caster: roll.rollerId!, spell: spellKey(roll.spell), at: Date.parse(roll.at) });
  }
  for (const audit of input.audits) {
    if (!within(audit.at)) continue;
    const amount = Math.max(0, Number.isFinite(audit.amount) ? audit.amount : 0);
    if (audit.kind === "apply_damage") {
      const mine = line(audit.characterId);
      if (mine) mine.taken += amount;
    } else if (audit.kind === "heal") {
      const healer = line(audit.by);
      if (healer) healer.healed += amount;
    } else if (audit.kind === "use_spell_slot" && audit.spell && counts.has(audit.characterId)) {
      casts.push({ caster: audit.characterId, spell: spellKey(audit.spell), at: Date.parse(audit.at) });
    }
  }
  casts.sort((a, b) => a.at - b.at);
  const lastCast = new Map<string, number>();
  for (const cast of casts) {
    const key = `${cast.caster}\u0000${cast.spell}`;
    const before = lastCast.get(key);
    if (before === undefined || !(cast.at - before <= ONE_CASTING_MS)) {
      const mine = line(cast.caster);
      if (mine) mine.spells += 1;
    }
    lastCast.set(key, cast.at);
  }
  return counts;
}

// The sessions each character was at: any roll of theirs, any change to
// their sheet, anything they said within it.
export function sessionsAttended(sessions: readonly TallySession[], activity: readonly TallyActivity[]): Map<string, number[]> {
  const attended = new Map<string, Set<number>>();
  for (const moment of activity) {
    const session = sessions.find((candidate) => inSession(moment.at, candidate));
    if (!session) continue;
    const seen = attended.get(moment.characterId) ?? new Set<number>();
    seen.add(session.number);
    attended.set(moment.characterId, seen);
  }
  return new Map([...attended].map(([id, seen]) => [id, [...seen].sort((a, b) => a - b)]));
}

// Who leads each tally among the party, or nobody when it is level at the
// top or nobody has any.
export function tallyLeaders(rows: ReadonlyArray<{ id: string; counts: TallyCounts }>): Partial<Record<TallyKey, string>> {
  const leaders: Partial<Record<TallyKey, string>> = {};
  for (const key of TALLY_KEYS) {
    const sorted = [...rows].sort((a, b) => b.counts[key] - a.counts[key]);
    const [first, second] = sorted;
    if (first && first.counts[key] > 0 && (!second || second.counts[key] < first.counts[key])) leaders[key] = first.id;
  }
  return leaders;
}

// A translator, as the pure sentence builders take it (encounter-summary.ts).
type T = (key: string, vars?: Record<string, string | number>) => string;
type Tp = (one: string, many: string, vars: Record<string, string | number> & { count: number }) => string;

// The session in a line, for a recap ("This session: 42 damage, 2 foes
// down, 1 critical hit"): the counts that are not zero, the ones that tell
// the most first. "" when nothing was tallied.
export function tallyLine(tp: Tp, counts: TallyCounts): string {
  const parts = [
    counts.dealt ? tp("{count} damage", "{count} damage", { count: counts.dealt }) : "",
    counts.downed ? tp("{count} foe down", "{count} foes down", { count: counts.downed }) : "",
    counts.healed ? tp("{count} hit point healed", "{count} hit points healed", { count: counts.healed }) : "",
    counts.crits ? tp("{count} critical hit", "{count} critical hits", { count: counts.crits }) : "",
    counts.spells ? tp("{count} spell cast", "{count} spells cast", { count: counts.spells }) : "",
    counts.taken ? tp("{count} damage taken", "{count} damage taken", { count: counts.taken }) : "",
    counts.nat1s ? tp("{count} natural 1", "{count} natural 1s", { count: counts.nat1s }) : "",
  ].filter(Boolean);
  return parts.join(", ");
}

// The label each tally is shown under, in the reader's words.
export function tallyLabel(t: T, key: TallyKey): string {
  switch (key) {
    case "dealt":
      return t("Damage dealt");
    case "downed":
      return t("Foes downed");
    case "taken":
      return t("Damage taken");
    case "healed":
      return t("Healing given");
    case "crits":
      return t("Critical hits");
    case "nat1s":
      return t("Natural 1s");
    case "spells":
      return t("Spells cast");
    case "sessions":
      return t("Sessions played");
  }
}

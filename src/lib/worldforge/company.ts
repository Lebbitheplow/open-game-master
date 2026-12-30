// A faction's or a culture's usual company (issue #1500, part 2): whom it
// brings to a fight. Up to six rows, each a creature, its job in the fight
// and how many of it there usually are. An organised force lists a line,
// archers and an officer; a rabble lists one row of "many".
//
// It is authored in the Workshop and read there: a prepared fight's "Fill
// from faction" turns it into a roster sized to the party
// (src/lib/workshop/company-logic.ts). The storyteller is never given it.
//
// This module owns the list as an entry keeps it: its caps, its words, and
// how it is read from whatever arrives. Pure, no "@/" imports, so the
// model's floor, the scripts and the browser all use the one reader.

import { leadWays, saysLeadWays, type LeadWays } from "../dm/lead-ways-logic.ts";

export const COMPANY_JOBS = ["line", "skirmisher", "ranged", "caster", "mounted", "leader"] as const;
export type CompanyJob = (typeof COMPANY_JOBS)[number];

export const COMPANY_SIZES = ["one", "few", "many"] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

export const COMPANY_MAX = 6;

export type CompanyRow = {
  // The creature, by the ref the rest of the app uses for it: "homebrew:<id>"
  // for the author's own, a content-pack slug for the rulebook's. Inside a
  // workshop bundle only, "homebrew:@monster:<name>", as a binding travels
  // (src/lib/db/world-forge-bundle.ts). A ref, never a name: a renamed
  // creature keeps its place.
  ref: string;
  // The job the author gave it. Absent while they have not said: the row
  // then reads its job from the creature's stat block each time, so a
  // creature given a bow later becomes ranged without a second edit.
  job?: CompanyJob;
  size: CompanySize;
};

// A creature's ref in a row: the shapes a monster binding takes (model.ts
// BINDING_REF), without an item's.
const COMPANY_REF = /^(?:homebrew:[\w-]{1,80}|homebrew:@monster:[^:\r\n]{1,80}|[a-z0-9][a-z0-9-]{0,79})$/;

const isJob = (value: unknown): value is CompanyJob => (COMPANY_JOBS as readonly unknown[]).includes(value);
// For the places a job is kept outside a company: a prepared fight's plan
// and a fight's own creatures.
export const isCompanyJob = isJob;
const isSize = (value: unknown): value is CompanySize => (COMPANY_SIZES as readonly unknown[]).includes(value);

// The list as it is kept. A row that names no creature is dropped; a
// creature listed twice keeps its first row, since two rows of one creature
// would be one line of the roster with two jobs.
export function readCompany(value: unknown): CompanyRow[] {
  const out: CompanyRow[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(value) ? value.slice(0, COMPANY_MAX * 2) : []) {
    const raw = item && typeof item === "object" && !Array.isArray(item) ? (item as Record<string, unknown>) : {};
    const ref = typeof raw.ref === "string" ? raw.ref.trim() : "";
    if (!COMPANY_REF.test(ref) || seen.has(ref)) continue;
    seen.add(ref);
    out.push({ ref, ...(isJob(raw.job) ? { job: raw.job } : {}), size: isSize(raw.size) ? raw.size : "few" });
    if (out.length >= COMPANY_MAX) break;
  }
  return out;
}

type Kept = { company?: CompanyRow[] } | null | undefined;

// An entry's company, empty when it has none.
export function companyOf(entry: Kept): CompanyRow[] {
  return entry?.company ?? [];
}

// The entry's slot as a document keeps it: absent while empty, so an entry
// with no company reads, hashes and merges as it always has.
export function companySlot(value: unknown): { company?: CompanyRow[] } {
  const company = readCompany(value);
  return company.length ? { company } : {};
}

// A company with each creature's ref moved through `move`: to the name it
// travels by in a bundle, to the copy that arrived, to another author's
// copy. A row whose creature did not come along is dropped, as a binding is.
// Undefined when no row is left, which a kept document leaves out.
export function movedCompany(entry: Kept, move: (ref: string) => string | null): CompanyRow[] | undefined {
  const rows = companyOf(entry).flatMap((row) => {
    const ref = move(row.ref);
    return ref ? [{ ...row, ref }] : [];
  });
  return rows.length ? rows : undefined;
}

// Who keeps one: a faction that is not a god, and a lore entry filed as a
// culture. A god has worshippers, not troops of its own, and its page shares
// the faction shelf (model.ts WorldType.god).
export function keepsCompany(shelf: string, row: { deity?: boolean; category?: string }): boolean {
  return shelf === "faction" ? !row.deity : shelf === "lore" && row.category === "culture";
}

// How they fight (issue #1500, "which faction is in a fight"): one short
// text beside the company, in the author's words. A prepared fight that
// names this faction or culture as its own is played by it when neither the
// fight's notes nor its creatures say how they fight (src/lib/dm/
// fight-prep-logic.ts). The table's prep: the storyteller reads it during
// such a fight and no player is shown it. As long as a creature's own
// Tactics (src/lib/dm/tactics-logic.ts MONSTER_TACTICS_MAX), since it takes
// that text's place in the prompt.
export const COMPANY_TACTICS_MAX = 160;
export const COMPANY_TACTICS_LABEL = "How they fight";

// The text as it is kept: one line, within its cap; "" for anything else.
export function readCompanyTactics(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, COMPANY_TACTICS_MAX).trimEnd() : "";
}

// An entry's text, "" when it has none.
export function companyTacticsOf(entry: { tactics?: string } | null | undefined): string {
  return entry?.tactics ?? "";
}

// The entry's slot as a document keeps it: absent while empty, as a company is.
export function companyTacticsSlot(value: unknown): { tactics?: string } {
  const tactics = readCompanyTactics(value);
  return tactics ? { tactics } : {};
}

// How a side of theirs is led (issue #1500, step 4's "faction and culture
// pickers"): the same three answers a creature and a prepared fight give
// (src/lib/dm/lead-ways-logic.ts), as this people's default. A fight that
// names them as its own reads these after its own answers and its leader's
// block (src/lib/dm/lead-ways.ts). The engine's alone: no prompt carries it.
export const COMPANY_LEAD_LABEL = "Leader and nerve";

// An entry's answers, none when it says none.
export function companyLeadWaysOf(entry: { leadWays?: LeadWays } | null | undefined): LeadWays {
  return entry?.leadWays ?? {};
}

// The entry's slot as a document keeps it: absent while nothing is said.
export function companyLeadWaysSlot(value: unknown): { leadWays?: LeadWays } {
  const ways = leadWays(value);
  return saysLeadWays(ways) ? { leadWays: ways } : {};
}

// The section's name in the editor and in a clash.
export const COMPANY_LABEL = "Usual company";

// The words on screen, each passed through t() where it is shown.
export const JOB_LABELS: Record<CompanyJob, string> = {
  line: "Line",
  skirmisher: "Skirmisher",
  ranged: "Ranged",
  caster: "Caster",
  mounted: "Mounted",
  leader: "Leader",
};

export const SIZE_LABELS: Record<CompanySize, string> = {
  one: "One",
  few: "A few",
  many: "Many",
};

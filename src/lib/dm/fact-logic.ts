// Pure world-fact logic, kept free of alias imports so node test scripts
// (scripts/test-facts.mjs) can load it directly.
//
// A fact is one past-tense sentence about the world with a category and a
// subject ("who or what it is about"). The subject is the dedup and
// supersede key: "Marla holds the vault key" and "Marla lost the vault key"
// are both subject "marla", so recording the second retires the first
// instead of letting the sheet contradict itself.

import { textKey } from "../language/text-logic.ts";

export const FACT_CATEGORIES = [
  "location",
  "npc",
  "promise",
  "world",
  "party",
  "lore",
] as const;
export type FactCategory = (typeof FACT_CATEGORIES)[number];

// Who may read a fact outside the DM prompt: the whole party, the DM prompt
// only, or an explicit list of campaign character ids. "storyteller" is a DM
// secret kept even from the lead who steers an AI table: the storyteller
// tier (src/lib/dm/viewer.ts), for what exists to be kept from the
// characters (#503's stored intents and pacts).
export type FactKnownBy = "party" | "dm" | "storyteller" | string[];

// The storyteller's own secret (src/lib/dm/viewer.ts): never the lead's.
export function isStorytellerFact(knownBy: unknown): knownBy is "storyteller" {
  return knownBy === "storyteller";
}

// A fact kept out of the players' views: a DM secret, or the storyteller's.
export function isSecretFact(knownBy: unknown): boolean {
  return knownBy === "dm" || isStorytellerFact(knownBy);
}

export type FactCandidate = {
  category: FactCategory;
  subject: string;
  fact: string;
};

// The slice of a stored fact the pure helpers need.
export type FactLike = {
  category: FactCategory;
  subject: string;
  fact: string;
  pinned: boolean;
  knownBy: FactKnownBy;
  // Written by the world off screen (facts.ts "simulation"), not by play.
  offScreen?: boolean;
  // The in-world day a fact that counts from its telling was noted on
  // (fact-age-logic.ts), as shown after it.
  notedOn?: string;
  // The engine's own note on the last turn, which lasts one exchange
  // (turn-state.ts).
  passing?: boolean;
};

// What a character says is only what they said (issue 1314). The calls that
// turn play into memory (the running summary, a chapter's condensed spans,
// its summary and facts, the facts compaction pulls, the returning table's
// recap) read the narration and the characters' speech as one text, so an
// herbalist's whispered "someone cast a spell here", taken back a turn later,
// came out as "a magical encounter" in the facts on file, and a stopped mill
// wheel nobody looked behind came out as sabotage. Each such call carries
// this rule.
export const SAID_IS_NOT_SHOWN =
  'Keep what happened apart from what was said: only what the narration shows happening is what happened. What a character says, guesses, suspects or claims stays theirs and is told as theirs ("she guessed it was a spell"), never as something that happened; leave out a guess its speaker took back or that play disproved, and add no cause, motive or explanation that play did not show.';

// The same rule for the calls that judge from play whether a planned thing
// has happened (the beat and waypoint judges, the arc's refresh): a guess
// about the thing must not tick it.
export const GUESS_IS_NOT_EVENT =
  "Someone guessing, suspecting or claiming a thing is not the thing happening.";

export const FACT_MAX_CHARS = 300;
export const SUBJECT_MAX_CHARS = 80;

export function isFactCategory(value: unknown): value is FactCategory {
  return FACT_CATEGORIES.includes(value as FactCategory);
}

export function normalizeSubject(subject: string): string {
  return textKey(subject).slice(0, SUBJECT_MAX_CHARS);
}

function contentTokens(text: string): Set<string> {
  return new Set(
    textKey(text)
      .split(" ")
      .filter((token) => token.length > 2),
  );
}

// Token-overlap similarity in [0, 1] over words longer than two characters.
export function factSimilarity(a: string, b: string): number {
  const tokensA = contentTokens(a);
  const tokensB = contentTokens(b);
  if (!tokensA.size || !tokensB.size) {
    return 0;
  }
  let shared = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      shared += 1;
    }
  }
  return shared / Math.min(tokensA.size, tokensB.size);
}

const DUPLICATE_SIMILARITY = 0.7;

// Parses and bounds one raw extracted entry; null when unusable.
export function normalizeCandidate(entry: {
  category?: unknown;
  subject?: unknown;
  fact?: unknown;
}): FactCandidate | null {
  const category = String(entry.category ?? "").trim().toLowerCase();
  const fact = String(entry.fact ?? "").trim().slice(0, FACT_MAX_CHARS);
  if (!isFactCategory(category) || !fact) {
    return null;
  }
  return {
    category,
    subject: normalizeSubject(String(entry.subject ?? "")),
    fact,
  };
}

// Classifies a candidate against the campaign's active facts:
// - "duplicate": same category+subject saying the same thing; skip it.
// - "supersedes": same category+subject saying something new; retire the
//   old rows and insert.
// - "new": nothing on file about this subject.
export function classifyCandidate(
  candidate: FactCandidate,
  existing: Array<{ category: FactCategory; subject: string; fact: string }>,
): "duplicate" | "supersedes" | "new" {
  const subject = normalizeSubject(candidate.subject);
  let sawSubject = false;
  for (const fact of existing) {
    if (fact.category !== candidate.category) {
      continue;
    }
    const sameSubject = subject && normalizeSubject(fact.subject) === subject;
    if (sameSubject) {
      sawSubject = true;
    }
    // Subjectless facts still dedup on near-identical wording.
    if (
      (sameSubject || !subject) &&
      factSimilarity(candidate.fact, fact.fact) >= DUPLICATE_SIMILARITY
    ) {
      return "duplicate";
    }
  }
  return sawSubject ? "supersedes" : "new";
}

// Who someone is and where a place lies must outlast the news about them.
//
// A new fact about a subject used to retire every earlier fact about it that
// the memory call had not itself chosen to keep. So "Vesh is Maerin's
// apprentice who has lived alone in the drowned quarter for 111 days" was
// retired by "Vesh confirmed that something stood at Maerin's door", which
// says nothing of who she is; a few turns later the narrator told the desk
// Vesh "watched Maerin's apprentice carry books out of" (full arc run
// 2026-12-26: ages, trades and grandfathers drifted the same way).
//
// The first fact play recorded about a person or a place is the one that
// introduces them (of twelve subjects in that run's records, eleven), so it
// is kept as the subject's founding fact: later news retires the other facts
// about the subject, as before, and the founding one only when it speaks of
// the same matter, which is an update of that very statement ("the bell fell
// silent" after "the bell began tolling again"). A fact the memory call
// itself says it replaces is still replaced: it read both. Off-screen
// simulation lines found nothing.
export type FiledFact = { id: string; category: FactCategory; subject: string; fact: string; source?: string; createdAt?: string };

const FOUNDED: ReadonlySet<FactCategory> = new Set(["npc", "location"]);
// One longer word in seven shared, the subject's own aside: the run's update
// of a state shares 0.23 and its news about a person 0.07.
const SAME_MATTER = 0.15;

// Whether two facts about one subject speak of the same matter: their longer
// words, the subject's own aside, overlap. "The bell fell silent" updates
// "the bell began tolling again"; "Vesh confirmed something stood at the
// door" does not update "Vesh is Maerin's apprentice".
export function sameMatter(a: string, b: string, subject: string): boolean {
  const named = new Set(textKey(subject).split(" "));
  const words = (text: string) => new Set(textKey(text).split(" ").filter((word) => word.length > 3 && !named.has(word)));
  const first = words(a);
  const second = words(b);
  if (!first.size || !second.size) {
    return true;
  }
  let shared = 0;
  for (const word of first) {
    if (second.has(word)) {
      shared += 1;
    }
  }
  return shared / Math.min(first.size, second.size) >= SAME_MATTER;
}

// The founding fact of the candidate's subject that the candidate leaves
// standing, by id; null when there is none or the candidate replaces it.
export function foundingFactKept(candidate: FactCandidate, existing: readonly FiledFact[]): string | null {
  const subject = normalizeSubject(candidate.subject);
  if (!subject || !FOUNDED.has(candidate.category)) {
    return null;
  }
  const filed = existing
    .filter((fact) => fact.category === candidate.category && normalizeSubject(fact.subject) === subject && fact.source !== "simulation")
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
  const founding = filed[0];
  return founding && !sameMatter(candidate.fact, founding.fact, subject) ? founding.id : null;
}

// The facts on file about a person or a place this moment names, which the
// fact sheet below left out: it holds the six newest a category, whoever is
// in the scene, so the oldest facts, who someone is and where a place lies,
// are the first to fall off it. They go in the per-turn part of the prompt
// (prompt.ts), a few lines at most, oldest first. Only what the whole party
// knows, by its subject named as written.
export const SCENE_FACTS_MAX = 3;

export function sceneFacts(facts: readonly FactLike[], shown: string, scene: string): string[] {
  const named = ` ${textKey(scene)} `;
  if (!named.trim()) {
    return [];
  }
  const lines: string[] = [];
  for (const fact of [...facts].reverse()) {
    const subject = normalizeSubject(fact.subject);
    if (!FOUNDED.has(fact.category) || fact.knownBy !== "party" || subject.length < 3 || !named.includes(` ${subject} `)) {
      continue;
    }
    const line = `- ${fact.subject}: ${fact.fact}${fact.notedOn ? ` (noted ${fact.notedOn})` : ""}`;
    if (!shown.includes(`${fact.subject}: ${fact.fact}`) && !lines.includes(line)) {
      lines.push(line);
    }
    if (lines.length >= SCENE_FACTS_MAX) {
      break;
    }
  }
  return lines;
}

export const CATEGORY_LABELS: Record<FactCategory, string> = {
  location: "Places",
  npc: "People",
  promise: "Promises and debts",
  world: "World state",
  party: "The party",
  lore: "Lore and rules",
};

export const RENDER_CHAR_BUDGET = 2000;
export const PER_CATEGORY_CAP = 6;

// After a fact only some of the characters know, for the storyteller: it is
// canon, and not the table's to be told.
export const CHARACTER_FACT_MARK = " (private: only their player knows this)";

// A fact as the sheet says it.
export function factLine(fact: FactLike): string {
  return `- [${CATEGORY_LABELS[fact.category]}] ${fact.subject ? `${fact.subject}: ` : ""}${fact.fact}${fact.notedOn ? ` (noted ${fact.notedOn})` : ""}${Array.isArray(fact.knownBy) ? CHARACTER_FACT_MARK : ""}`;
}

// Renders the fact sheet for GAME STATE: pinned facts always survive, the
// rest fill per-category slots newest-first until the character budget runs
// out, what the table played before what the world did off screen: the news
// the party had just heard took the places of who the people it met are (arc
// run 2026-12-28, #68). DM-only facts come back as a separate block so the prompt can flag
// them as secret. Facts are assumed newest-first on input.
export function renderFactsForPrompt(facts: FactLike[]): {
  party: string;
  dmOnly: string;
} {
  const partyLines: string[] = [];
  const dmLines: string[] = [];
  let budget = RENDER_CHAR_BUDGET;
  const perCategory = new Map<string, number>();

  const push = (fact: FactLike) => {
    const line = factLine(fact);
    if (!fact.pinned) {
      const used = perCategory.get(fact.category) ?? 0;
      if (used >= PER_CATEGORY_CAP || line.length > budget) {
        return;
      }
      perCategory.set(fact.category, used + 1);
      budget -= line.length;
    }
    if (isSecretFact(fact.knownBy)) {
      dmLines.push(line);
    } else {
      partyLines.push(line);
    }
  };

  for (const fact of facts.filter((fact) => fact.pinned)) {
    push(fact);
  }
  const rest = facts.filter((fact) => !fact.pinned);
  for (const fact of [...rest.filter((fact) => !fact.offScreen), ...rest.filter((fact) => fact.offScreen)]) {
    push(fact);
  }
  return { party: partyLines.join("\n"), dmOnly: dmLines.join("\n") };
}

// Serialization helpers for the known_by column.
export function parseKnownBy(raw: string): FactKnownBy {
  if (raw === "party" || raw === "dm" || raw === "storyteller") {
    return raw;
  }
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((id) => String(id)).filter(Boolean);
      }
    } catch {
      // fall through
    }
  }
  return "party";
}

export function serializeKnownBy(knownBy: FactKnownBy): string {
  return Array.isArray(knownBy) ? JSON.stringify(knownBy) : knownBy;
}

// Whether a member (with the given owned character ids) may read a fact.
// DM-only facts are spoilers (off-screen developments); they stay out of
// every player view unless the lead explicitly asks for secrets. A
// storyteller secret needs the storyteller tier on top (viewer.ts
// storytellerSees): never the lead's, at any table.
export function factVisibleTo(
  knownBy: FactKnownBy,
  ownedCharacterIds: string[],
  includeDmSecrets: boolean,
  includeStorytellerSecrets = false,
): boolean {
  if (knownBy === "party") {
    return true;
  }
  if (knownBy === "dm") {
    return includeDmSecrets;
  }
  if (isStorytellerFact(knownBy)) {
    return includeDmSecrets && includeStorytellerSecrets;
  }
  return knownBy.some((id) => ownedCharacterIds.includes(id));
}

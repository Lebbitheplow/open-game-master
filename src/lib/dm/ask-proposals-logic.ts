// Reads the `propose` field of a planning answer (issue 1227) and the
// proposals stored with a planning ask.
//
// Pure: no database, no model. Apart from ask-plan-logic.ts because of zod,
// which the Ask panel must not pull into the browser for a few type names.
//
// What a model writes here is never trusted and never applied: each entry is
// checked against the one flat shape its kind allows and DROPPED when it does
// not fit, so a small model's broken `propose` degrades to a plain answer
// rather than failing the ask. A kept proposal still changes nothing; it
// waits for its asker's Approve, which goes through the hand-edit routes.

import { z } from "zod";
import { MAX_BEAT_TEXT } from "./arc-edit-logic.ts";
import type { StoryArc } from "./arc-logic.ts";
import { FACT_MAX_CHARS, SUBJECT_MAX_CHARS } from "./fact-logic.ts";
import { MAX_ABSOLUTE_COMMAND_LENGTH } from "./director-logic.ts";
import { parseAskJson, readAskRecord, type AskResult } from "./ask-logic.ts";
import { MAX_PROPOSALS, PROPOSAL_STATES, type PlanProposal } from "./ask-plan-logic.ts";

// One line of text as every route that takes it folds it. Over its limit a
// text is refused, not cut: a beat or a direction that lost its end could
// steer the story somewhere nobody proposed (issue 207 made the same call for
// a hand-written direction).
const line = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1).max(max));

// A small model writes "4" as often as 4. Digits only: a coerced `true`
// would read as beat 1.
const ordinal = z
  .union([z.number(), z.string().trim().regex(/^[0-9]{1,3}$/).transform(Number)])
  .pipe(z.number().int().positive().max(999));

// The shapes a model may write. Flat on purpose: one object, a kind and at
// most three plain fields, which is what a small local model gets
// right. There is no "move", no "set now" and no new act here, so no
// wording of a reply can ask for one.
const proposedSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("reword_beat"), beat: ordinal, text: line(MAX_BEAT_TEXT) }),
  z.object({ kind: z.literal("add_beat"), act: ordinal, text: line(MAX_BEAT_TEXT) }),
  z.object({ kind: z.literal("skip_beat"), beat: ordinal }),
  z.object({
    kind: z.literal("fact"),
    subject: z
      .string()
      .transform((value) => value.replace(/\s+/g, " ").trim().slice(0, SUBJECT_MAX_CHARS))
      .default(""),
    text: line(FACT_MAX_CHARS),
  }),
  z.object({ kind: z.literal("direction"), text: line(MAX_ABSOLUTE_COMMAND_LENGTH) }),
]);

// The proposals in a reply's `propose` field, each open, with the words of
// the beat it names read from `arc`, which must be the arc the model was
// shown. Anything malformed is left out, and so is a reword or a skip of a
// beat that arc does not have: with no words to check against, it could
// land on a beat added later. A field that is no list at all gives none.
export function parseProposals(raw: unknown, arc: Pick<StoryArc, "beats"> | null): PlanProposal[] {
  // One proposal written bare, without its list.
  const entries = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  const proposals: PlanProposal[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const parsed = proposedSchema.safeParse(entry);
    if (!parsed.success) {
      continue;
    }
    const key = JSON.stringify(parsed.data);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const data = parsed.data;
    if (data.kind === "reword_beat" || data.kind === "skip_beat") {
      const named = arc?.beats[data.beat - 1];
      if (!named) {
        continue;
      }
      proposals.push({ ...data, was: named.text, state: "open" });
    } else {
      proposals.push({ ...data, state: "open" });
    }
    if (proposals.length >= MAX_PROPOSALS) {
      break;
    }
  }
  return proposals;
}

export type PlanResult = AskResult & { proposals: PlanProposal[] };

// A planning reply: the answer and citations as Ask reads them, and whatever
// of `propose` holds up. Null only when there is no answer at all.
export function parsePlanJson(raw: string, arc: Pick<StoryArc, "beats"> | null): PlanResult | null {
  // Filed under the story's scope here; the route files it as a plan.
  const answer = parseAskJson(raw, "story");
  if (!answer) {
    return null;
  }
  return { ...answer, proposals: parseProposals(readAskRecord(raw)?.propose, arc) };
}

// The proposals as stored with their ask. The row is the server's own
// writing, but a row from a newer or an edited database is still read with
// the same care as a reply.
const storedSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("reword_beat"), beat: z.number(), text: z.string(), was: z.string(), state: z.enum(PROPOSAL_STATES) }),
  z.object({ kind: z.literal("skip_beat"), beat: z.number(), was: z.string(), state: z.enum(PROPOSAL_STATES) }),
  z.object({ kind: z.literal("add_beat"), act: z.number(), text: z.string(), state: z.enum(PROPOSAL_STATES) }),
  z.object({ kind: z.literal("fact"), subject: z.string(), text: z.string(), state: z.enum(PROPOSAL_STATES) }),
  z.object({ kind: z.literal("direction"), text: z.string(), state: z.enum(PROPOSAL_STATES) }),
]);

export function readStoredProposals(raw: unknown): PlanProposal[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.flatMap((entry) => {
    const parsed = storedSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import { countStoryClocks, listStoryClocks } from "@/lib/db/story-clocks";
import { countStoryClues, listRevelations, listStoryClues } from "@/lib/db/story-clues";
import { deliverClue, learnRevelation, moveStoryClock } from "@/lib/dm/story-progress";
import { badArguments, invalidArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { clockLine, findClock } from "@/lib/story/clocks-logic";
import { findClue, openClues } from "@/lib/story/clues-logic";

// The storyteller's way into the GM's secrets, clues and clocks.
//
// Reading costs no new tool: read_card answers "clues" and "clocks" (see
// prep-card-tool.ts), and the arc already shows a filled clock as a planned
// moment. Writing is story_mark, one small tool offered only on a table
// that has clues or clocks at all, so the busiest table without them pays
// nothing, and the one with them pays for one tool rather than three.

export function storyPrepHeld(campaignId: string): boolean {
  return countStoryClues(campaignId) > 0 || countStoryClocks(campaignId) > 0;
}

export const storyMarkTool = {
  type: "function",
  function: {
    name: "story_mark",
    description:
      "Record progress on the GM's prepared secrets: a clue the party has just been given, a secret they have now worked out, or a progress clock that moved because of what happened. read_card \"clues\" or \"clocks\" lists them. GM-only.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        clue: { type: "string", description: "The clue just given: its id or its words." },
        learned: { type: "string", description: "A secret the party has now worked out: its title." },
        clock: { type: "string", description: "A clock that moved: its name." },
        by: { type: "integer", description: "Segments the clock moves; default 1, negative sets it back." },
        why: { type: "string", description: "What happened, in a few words." },
      },
    },
  },
} as const;

const argsSchema = z.object({
  clue: z.string().trim().max(300).optional(),
  learned: z.string().trim().max(200).optional(),
  clock: z.string().trim().max(120).optional(),
  by: z.number().int().min(-12).max(12).optional(),
  why: z.string().trim().max(160).optional(),
});

export function handleStoryMark(campaign: Campaign, rawArguments: string): ToolResult {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments: story_mark needs a clue, a learned secret or a clock.", error, rawArguments);
  }
  const parsed = argsSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidArguments("story_mark takes a clue, a learned secret or a clock, and a whole number of segments.", parsed.error, raw);
  }
  const { clue, learned, clock, by, why = "" } = parsed.data;
  if (!clue && !learned && !clock) {
    return { error: "Name a clue just given, a secret now learned, or a clock that moved.", retry: true };
  }
  const done: string[] = [];
  if (clue) {
    const found = findClue(listStoryClues(campaign.id), clue);
    if ("error" in found) return found;
    const given = deliverClue(campaign, found.id, why);
    if ("error" in given) return given;
    done.push(`Clue given: ${given.text}`);
  }
  if (learned) {
    const known = learnRevelation(campaign, learned, why);
    if ("error" in known) return known;
    done.push(`Secret learned: ${known.title}`);
  }
  if (clock) {
    const found = findClock(listStoryClocks(campaign.id), clock);
    if ("error" in found) return found;
    const moved = moveStoryClock(campaign, found.id, by ?? 1, "storyteller", why);
    if ("error" in moved) return moved;
    done.push(
      moved.filledNow
        ? `${clockLine(moved.clock)}. It has filled: play what it promised at the next natural moment.`
        : clockLine(moved.clock),
    );
  }
  return { ok: true, recorded: done };
}

// read_card "clues" and "clocks": what the storyteller may hand over from
// wherever the party is, and how the world's clocks stand. Null when the ref
// is neither, so read_card goes on to the prep cards.
export function readStoryList(campaign: Campaign, ref: string): ToolResult | null {
  const wanted = textKey(ref);
  if (wanted === "clues" || wanted === "clue" || wanted === "secrets") {
    const revelations = listRevelations(campaign.id);
    const learned = new Set(revelations.filter((entry) => entry.learnedAt).map((entry) => entry.id));
    const open = openClues(listStoryClues(campaign.id), learned);
    if (!open.length) {
      return { clues: [], note: revelations.length ? "Every prepared clue has been given, or its secret is already known." : "This campaign has no prepared secrets." };
    }
    const titleOf = new Map(revelations.map((entry) => [entry.id, entry.title]));
    return {
      clues: open.map((entry) => ({
        id: entry.id,
        clue: entry.text,
        reveals: titleOf.get(entry.revelationId) ?? "",
        ...(entry.target ? { with: entry.target.name || entry.target.kind } : {}),
      })),
      note: "GM-only. None is tied to a scene: give any of them from wherever the party is, in a way that fits, then story_mark it. Never read a secret out; let the party piece it together.",
    };
  }
  if (wanted === "clocks" || wanted === "clock") {
    const clocks = listStoryClocks(campaign.id);
    return {
      clocks: clocks.map((entry) => clockLine(entry)),
      note: clocks.length
        ? "GM-only. Move one with story_mark when something in the story pushes it on or sets it back; days move the ones that run with time by themselves."
        : "This campaign has no clocks.",
    };
  }
  return null;
}

import type { Campaign } from "@/lib/db/campaigns";
import { listPrepCards } from "@/lib/db/prep-cards";
import { placementOf, renderPrepCard, resolvePrepRef } from "@/lib/dm/prep-logic";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { listStoryClues } from "@/lib/db/story-clues";
import { readStoryList } from "@/lib/dm/story-tool";

// read_card: the full authored text behind a line of the arc (issues #301
// and #302). The prompt carries a beat as one line and a planned event as a
// name, a trigger and a short detail; the storyboard card they came from can
// hold pages. The DM opens it when the scene is there, by the event's id,
// the beat's number, or the card's title. "clues" and "clocks" list the
// GM's secrets still to give and the progress clocks (story-tool.ts), so
// reading them costs the model no tool of their own; story_mark's
// description is where the model learns those two words, so read_card's
// schema is the same size on a table with prep cards and none of either.

export const readCardTool = {
  type: "function",
  function: {
    name: "read_card",
    description:
      "Read the full prep card behind a story beat or a planned event: everything the author wrote on the storyboard, kept whole. Give a planned event's id ([evN]), a main beat's number, or the card's title. GM-only; use it when the scene reaches that beat or event, before narrating it.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        ref: {
          type: "string",
          description: "An event id such as ev3, a beat number such as 7, or a card title.",
        },
      },
      required: ["ref"],
    },
  },
} as const;

export function handleReadCard(campaign: Campaign, rawArguments: string): ToolResult {
  let args: { ref?: unknown };
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments: read_card needs a card.", error, rawArguments);
  }
  const ref = String(args.ref ?? "").trim();
  if (!ref) {
    return { error: "Say which card: an event id (ev3), a beat number (7), or a title.", retry: true };
  }
  const listed = readStoryList(campaign, ref);
  if (listed) {
    return listed;
  }
  const cards = listPrepCards(campaign.id);
  if (!cards.length) {
    return { error: "This campaign has no prep cards: its arc was written by the storyteller, not imported from a storyboard.", retry: true };
  }
  const card = resolvePrepRef(campaign.storyArc, cards, ref);
  if (!card) {
    return {
      error: `No prep card answers to "${ref}". Beats a model wrote have no card; a planned event's id is the [evN] in the arc; a title is a card's whole title: ${cards.map((entry) => entry.title).join(", ")}.`,
      retry: true,
    };
  }
  const rendered = renderPrepCard(card, placementOf(campaign.storyArc, card.cardId));
  // A hidden card comes with the clues it still has to give, so the
  // storyteller reading the secret also reads how the party may find it.
  const clues = card.kind === "secret" ? listStoryClues(campaign.id).filter((clue) => clue.revelationId === (card.secretId || card.cardId) && !clue.deliveredAt) : [];
  return clues.length ? { ...rendered, cluesToGive: clues.map((clue) => ({ id: clue.id, clue: clue.text, ...(clue.target ? { with: clue.target.name || clue.target.kind } : {}) })) } : rendered;
}

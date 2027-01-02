import { z } from "zod";
import type { HandoutShown } from "@/lib/scene/state";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getLoreEntry, listLoreEntries } from "@/lib/db/lore";
import { getQuest, insertQuest, listQuests } from "@/lib/db/quests";
import { rewardNote } from "@/lib/dm/quest-reward";
import { promisedAgain, readReward } from "@/lib/dm/quest-reward-logic";
import { editQuest } from "@/lib/db/quest-arc";
import { publishEphemeral } from "@/lib/events";
import { DM_ONLY_MARK, garbledObjectives, normalizeObjectives, tickObjective, type Quest, type QuestObjective, type QuestStatus } from "@/lib/dm/quest-logic";
import { dismissHandout, publishHandout } from "@/lib/dm/scene-state";
import { playMoment } from "@/lib/dm/table-sounds";
import { isUploadedImagePath } from "@/lib/uploads";
import type { WorldLoreEntry } from "@/lib/dm/world-lore-logic";
import { badArguments, noneNamed, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { fittedText } from "@/lib/dm/fitted-text";
import { worldView } from "@/lib/db/world-forge";
import { parseRef } from "@/lib/worldforge/model";
import { handoutWords, worldHandoutOf } from "@/lib/book/card-logic";
import { whoReads } from "@/lib/dm/lore-reader";

// The binder's tools (docs/vtt-parity-implementation-plan.md sections 5.2
// and 5.7): put a handout in front of the table and take it away again,
// and write or tick the quest log. Both callers reach these: the model
// through its tool list, a person through the console catalog.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const BINDER_TOOL_NAMES = ["show_handout", "dismiss_handout", "set_quest", "tick_objective"] as const;

export const binderTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "show_handout",
      description:
        "Put a lore entry on every player's screen as a handout, by its title (only one the party may read). Call it when the party finds a letter, a notice, a map, a page. It stays up until dismissed.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          lore: { type: "string", description: "Its title, as search_lore gives it." },
          caption: { type: "string", description: "A line under it." },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "dismiss_handout",
      description: "Take the current handout off every screen.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "set_quest",
      description:
        "Write or update a quest in the party's log, when they take on a task the arc does not list.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          quest: { type: "string", description: "The quest to change, by its title in GAME STATE; omit to add one." },
          title: { type: "string", description: "A new quest needs it." },
          objectives: {
            type: "array",
            items: { type: "string" },
            description: "The steps, one line each. Replaces the list; a step restated word for word keeps its tick.",
          },
          status: { type: "string", enum: ["active", "done", "failed"], description: "Default: 'active'." },
          reward: { type: "string", description: "Coin promised: '50 gp each from Mira'. Shared without 'each'." },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "tick_objective",
      description: "Mark one objective of a quest done (or undone). Call it when the party completes a step.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          quest: { type: "string", description: "Its title in GAME STATE." },
          objective: { type: "string", description: "Its text in GAME STATE." },
          done: { type: "boolean", description: "Default: true." },
        },
        required: ["quest", "objective"],
      },
    },
  },
];

// The model names a lore entry by its title (search_lore gives it as
// "category: title"); the binder's Show this now button sends its id.
const handoutSchema = z.object({
  lore: z.string().trim().min(1).optional(),
  // A WorldForge entry by its ref ("npc:<id>"), sent by the entry's own
  // Show this now at a table. Not in the model's schema: the model shows
  // lore by its title.
  world: z.string().trim().min(1).max(100).optional(),
  imagePath: z.string().trim().optional(),
  caption: fittedText(200).optional(),
});

function loreEntryFor(campaignId: string, args: z.infer<typeof handoutSchema>): WorldLoreEntry | ToolError | null {
  if (!args.lore) {
    return null;
  }
  const byId = getLoreEntry(args.lore);
  if (byId?.campaignId === campaignId) {
    return byId;
  }
  const wanted = textKey(args.lore);
  const entries = listLoreEntries(campaignId);
  return (
    entries.find((entry) => textKey(entry.title) === wanted || textKey(`${entry.category}: ${entry.title}`) === wanted) ??
    noneNamed("No lore entry is titled", args.lore, entries.filter((entry) => entry.visibility !== "dm" && !entry.unpublished).map((entry) => entry.title))
  );
}

// A paper laid before the whole table is heard. One handed to some players is
// not: its sound would tell the others of it.
function unrolled(campaign: Campaign, handout: HandoutShown) {
  if (handout.audience === null && handout.style !== "image") {
    playMoment(campaign, "parchment_unroll");
  }
}

// A person may show anything they can read; the model may show only what
// the party may read, so a secret never lands on the table by mistake.
export function handleShowHandout(campaign: Campaign, turn: DmTurn | null, rawArguments: string): ToolResult {
  let args: z.infer<typeof handoutSchema>;
  try {
    args = handoutSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: show_handout needs lore: the lore entry's title.", error, rawArguments);
  }
  const human = turn?.actor === "human_dm";
  if (args.world) {
    return showWorldEntry(campaign, args.world, args.caption, human);
  }
  const entry = loreEntryFor(campaign.id, args);
  if (entry) {
    if ("error" in entry) {
      return entry;
    }
    if (entry.visibility === "dm" && !human) {
      return { error: "That entry is the GM's secret; it cannot be shown to the table.", retry: true };
    }
    if (entry.unpublished && !human) {
      return { error: "That entry is not canon yet; it cannot be shown to the table.", retry: true };
    }
    const handout = publishHandout(campaign.id, {
      loreId: entry.id,
      ...(entry.imagePath ? { imagePath: entry.imagePath } : {}),
      title: entry.title,
      ...(args.caption ? { caption: args.caption } : {}),
      style: entry.style === "plain" ? (entry.imagePath && !entry.body.trim() ? "image" : "parchment") : entry.style,
      audience: entry.visibility === "dm" ? [] : entry.audience,
    });
    unrolled(campaign, handout);
    const reads = whoReads(campaign.id, entry.body);
    return { ok: true, shown: entry.title, handoutId: handout.id, ...(reads ? { note: reads } : {}) };
  }
  if (args.imagePath) {
    if (!isUploadedImagePath(args.imagePath)) {
      return { error: "Not an uploaded picture.", retry: true };
    }
    const handout = publishHandout(campaign.id, {
      imagePath: args.imagePath,
      title: args.caption || "A handout",
      ...(args.caption ? { caption: args.caption } : {}),
      style: "image",
      audience: null,
    });
    return { ok: true, shown: handout.title, handoutId: handout.id };
  }
  return { error: "show_handout needs lore: the lore entry's title.", retry: true };
}

// A WorldForge entry handed to the table: its words are built here from the
// entry, as its printed Handout builds them (card-logic.ts worldHandoutOf),
// so the hidden truth, the notes, the secrets, the links and the fields the
// author keeps never reach a player, whatever the page that asked holds. An
// entry for the GM's eyes alone is refused, and a draft too unless a person
// shows it, as with lore.
function showWorldEntry(campaign: Campaign, ref: string, caption: string | undefined, human: boolean): ToolResult {
  const campaignId = campaign.id;
  const world = worldView(campaignId);
  const entity = world.entities.find((candidate) => candidate.ref === ref);
  if (!entity) {
    return { error: "No entry of this world has that ref.", retry: true };
  }
  if (entity.entry.canon !== "canon" && !human) {
    return { error: "That entry is not canon yet; it cannot be shown to the table.", retry: true };
  }
  const verdict = worldHandoutOf(world.doc, entity);
  if ("refused" in verdict) {
    return { error: verdict.refused, retry: true };
  }
  const image = entity.portrait && isUploadedImagePath(entity.portrait) ? entity.portrait : "";
  // A lore entry with a passage in a language is handed over by its id, so
  // each seat is sent its own reading of it; words that go to everybody at
  // once can only seal it for them all. A draft has no reading of its own.
  const lore = entity.shelf === "lore" ? getLoreEntry(parseRef(ref)?.id ?? "") : null;
  const entry = entity.entry.canon === "canon" ? lore : null;
  // An entry kept to some players (a secret told to one character) is shown
  // to them alone, by its id: its words sent to the table would tell it.
  if (lore?.audience && !entry) {
    return { error: "That entry is kept to some players and is not canon yet, so nobody at the table can read it. Make it canon first.", retry: true };
  }
  const reads = entry ? whoReads(campaignId, entry.body) : null;
  const handout = publishHandout(campaignId, {
    ...(image ? { imagePath: image } : {}),
    title: entity.name,
    ...(entry?.audience ? { loreId: entry.id } : entry && reads ? { loreId: entry.id, body: handoutWords(verdict.card.kind === "handout" ? { ...verdict.card, body: "" } : verdict.card) } : { body: handoutWords(verdict.card) }),
    ...(caption ? { caption } : {}),
    style: "parchment",
    audience: entry?.audience ?? null,
  });
  unrolled(campaign, handout);
  return { ok: true, shown: entity.name, handoutId: handout.id, ...(reads ? { note: reads } : {}) };
}

export function handleDismissHandout(campaign: Campaign, rawArguments: string): Record<string, unknown> {
  let id = "";
  try {
    const parsed = JSON.parse(rawArguments || "{}") as { handoutId?: unknown };
    id = typeof parsed.handoutId === "string" ? parsed.handoutId : "";
  } catch {
    // No id means the current one.
  }
  dismissHandout(campaign.id, id || "*");
  return { ok: true };
}

// GAME STATE lists a quest by its title and an objective by its text, never
// their ids, so the model names them that way; an older console sends ids.
function questFor(campaignId: string, ref: { quest?: string }): Quest | ToolError | null {
  if (!ref.quest) {
    return null;
  }
  const byId = getQuest(ref.quest);
  if (byId?.campaignId === campaignId) {
    return byId;
  }
  const quests = listQuests(campaignId);
  // GAME STATE marks the DM's own quests (renderQuestsForPrompt), and the
  // model copies the line it reads.
  const title = textKey(ref.quest.startsWith(DM_ONLY_MARK) ? ref.quest.slice(DM_ONLY_MARK.length) : ref.quest);
  const named = quests.filter((quest) => textKey(quest.title) === title);
  return named.find((quest) => quest.status === "active") ?? named[0] ?? noneNamed("No quest is titled", ref.quest, quests.map((quest) => quest.title));
}

const UNREAD_OBJECTIVES_NOTE = "The objectives sent were not whole lines, so the quest keeps the steps it had.";

const questSchema = z.object({
  quest: z.string().trim().optional(),
  title: z.string().trim().max(120).optional(),
  // The console sends the objectives as lines; the model sends a list.
  objectives: z
    .union([z.array(z.string().trim().max(240)).max(12), z.string().max(3_000)])
    .transform((value) => (typeof value === "string" ? value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 12) : value))
    .optional(),
  status: z.enum(["active", "done", "failed", "hidden"]).optional(),
  visibility: z.enum(["party", "dm"]).optional(),
  reward: z.string().trim().max(200).optional(),
});

export function handleSetQuest(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof questSchema>;
  try {
    args = questSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: set_quest takes a title, objectives and a status.", error, rawArguments);
  }
  // A list with filler lines in it (quest-logic.ts garbledObjectives) is no
  // restatement of a quest that has its steps: they stand as they were.
  const promise = args.reward ? readReward(args.reward) : null;
  if (args.reward && !promise) {
    return { error: `The reward "${args.reward.slice(0, 80)}" names no coin. Write it like "50 gp each from Mira"; a thing promised goes in the objectives. Nothing changed.`, retry: true };
  }
  const garbled = garbledObjectives(args.objectives);
  const unread = (quest: Quest) => garbled && quest.objectives.length > 0;
  // A quest marked done reads with its steps done wherever it is read
  // (db/quests.ts mapQuest), so nothing is ticked here.
  const update = (quest: Quest, retitle: boolean) =>
    editQuest(quest.id, {
      ...(args.title && retitle ? { title: args.title } : {}),
      // The steps already ticked stay ticked when the list is restated.
      ...(args.objectives && !unread(quest) ? { objectives: normalizeObjectives(args.objectives, quest.objectives) } : {}),
      ...(args.status ? { status: args.status as QuestStatus } : {}),
      ...(args.visibility ? { visibility: args.visibility } : {}),
      ...(promise ? { reward: promisedAgain(quest.reward, promise) } : {}),
    });
  const quest = questFor(campaign.id, args);
  if (quest) {
    if ("error" in quest) {
      return quest;
    }
    const updated = update(quest, true);
    questsChanged(campaign.id);
    const notes = [unread(quest) ? UNREAD_OBJECTIVES_NOTE : null, updated ? rewardNote(updated) : null].filter(Boolean);
    return { ok: true, quest: updated, ...(notes.length ? { note: notes.join(" ") } : {}) };
  }
  if (!args.title) {
    return { error: "A new quest needs a title.", retry: true };
  }
  // A title the log already holds, on a quest still open, is that quest: the
  // model restates a quest by its title in title as often as it names it in quest,
  // and a second row of the same quest splits its ticks. A quest the party
  // finished or failed can be taken up again as a new one.
  const open = listQuests(campaign.id).find(
    (quest) => (quest.status === "active" || quest.status === "hidden") && textKey(quest.title) === textKey(args.title ?? ""),
  );
  if (open) {
    const updated = update(open, false);
    questsChanged(campaign.id);
    return {
      ok: true,
      quest: updated,
      note: `"${open.title}" was already in the log, so it was updated rather than added again.${unread(open) ? ` ${UNREAD_OBJECTIVES_NOTE}` : ""}`,
    };
  }
  if (listQuests(campaign.id).filter((quest) => quest.status === "active").length >= 40) {
    return { error: "The quest log is full; finish or fail some first.", retry: true };
  }
  const added = insertQuest({
    campaignId: campaign.id,
    title: args.title,
    objectives: normalizeObjectives(args.objectives ?? []),
    status: (args.status as QuestStatus) ?? "active",
    visibility: args.visibility ?? "party",
    source: "dm",
    reward: promise ? promisedAgain(null, promise) : null,
  });
  questsChanged(campaign.id);
  return { ok: true, quest: added };
}

const tickSchema = z.object({
  quest: z.string().trim().min(1).optional(),
  objective: z.string().trim().min(1).optional(),
  done: z.boolean().optional(),
});

function objectiveFor(campaignId: string, args: z.infer<typeof tickSchema>): { quest: Quest; objective: QuestObjective } | ToolError {
  const needs: ToolError = { error: "tick_objective needs a quest, by its title, and an objective, by its text.", retry: true };
  const quest = questFor(campaignId, args);
  if (!quest) {
    return needs;
  }
  if ("error" in quest) {
    return quest;
  }
  if (!args.objective) {
    return needs;
  }
  const wanted = textKey(args.objective);
  const objective = quest.objectives.find((entry) => entry.id === args.objective || textKey(entry.text) === wanted);
  return objective ? { quest, objective } : noneNamed(`"${quest.title}" has no objective`, args.objective, quest.objectives.map((entry) => entry.text));
}

// The waypoint check reads a tick as the tool does, so a quest named by its
// title ticks its waypoint too.
export function tickedObjective(campaignId: string, rawArguments: string): { quest: Quest; objective: QuestObjective } | null {
  const parsed = tickSchema.safeParse(JSON.parse(rawArguments || "{}"));
  const found = parsed.success ? objectiveFor(campaignId, parsed.data) : null;
  return found && !("error" in found) ? found : null;
}

export function handleTickObjective(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof tickSchema>;
  try {
    args = tickSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: tick_objective needs a quest and an objective.", error, rawArguments);
  }
  const found = objectiveFor(campaign.id, args);
  if ("error" in found) {
    return found;
  }
  const { quest, objective } = found;
  const objectives = tickObjective(quest.objectives, objective.id, args.done ?? true);
  const allDone = objectives.length > 0 && objectives.every((objective) => objective.done);
  const updated = editQuest(quest.id, { objectives, ...(allDone ? { status: "done" as const } : {}) });
  questsChanged(campaign.id);
  const pay = allDone && updated ? rewardNote(updated) : null;
  return { ok: true, quest: updated, complete: allDone, ...(pay ? { note: pay } : {}) };
}

// The quest log refetches on this, as it does for the Quests panel's own
// edits. Without it a quest the GM wrote, ticked or finished stayed as it
// was on every screen until something else refreshed it (issue 581).
function questsChanged(campaignId: string) {
  publishEphemeral(campaignId, "quests_updated", { at: Date.now() });
}

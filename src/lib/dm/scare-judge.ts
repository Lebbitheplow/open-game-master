import type { Campaign } from "@/lib/db/campaigns";
import { getCampaignMessage, setMessageImageRequest } from "@/lib/db/messages";
import { publishPersisted } from "@/lib/events";
import { imageProducerReady } from "@/lib/image-generate";
import { cueIds } from "@/lib/ambience/catalog";
import { fulfillAutoImage } from "@/lib/dm/images";
import { askReader } from "@/lib/dm/reader-call";
import { isStartleSting, scareForRequest } from "@/lib/dm/scare";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import type { ImageRequest } from "@/lib/types";
import type { TurnCall } from "@/lib/dm/intent-logic";

// The pop scare read off a Game Master model's turn after it is told (issue
// 1343). #1349 left the scare to the model: a picture and a startling sting
// in one turn. At the table gpt-oss-20b never played a sting in six horror
// turns, not even when a player asked to hear the scream, and painted no
// picture of the reveal unless asked: so on the models most tables run, no
// scare ever fired. The narrator is still told nothing about scares (its
// prompt has no room for them); a separate reader call, on the utility model
// where there is one, reads the passage and says whether something
// frightening is suddenly there, which sound it makes, and what the picture
// of it shows when the narrator asked for none.
//
// The fight a turn began is read too: at the table gpt-oss-20b started one
// with start_encounter and told only the creature waiting thirty feet off,
// so the moment it appeared was in the game and not in the words.
//
// A picture painted from the reader's words says what covers any body in it
// (SHROUDED): at the table "a pale translucent shape" came back from Z-Image
// Turbo as a bare body three times in three, a model with no negative prompt
// never hears the table's boundary, and asked to say what covers it the
// reader did not. The narrator's own pictures are left as it wrote them.
//
// Asked only at a table that plays scares, with pictures, when one could
// land now (the spacing in scare-logic.ts), and only of the model's own
// turns. A model that does pair a picture with a scream still makes its own
// scare, and is not read again.

export const SHROUDED = "Any body in it is wrapped in a sodden, tattered shroud.";

export const SCARE_PROMPT_START = "You read one passage a horror tabletop game's narrator just told the players";

type ScareReading = { scare: boolean; sound: string; picture: string };

function systemPrompt(sounds: readonly string[]): string {
  return `${SCARE_PROMPT_START}, in any language, and answer with exactly one JSON object and nothing else: {"scare":true|false,"sound":${sounds.map((id) => `"${id}"`).join("|")},"picture":"..."}.
scare: something frightening is suddenly there, close to the characters, in this passage: a face, a creature or a corpse bursts out, lunges, rises or appears, or a frightening creature appears and a fight with it begins in this turn. Dread, a sound, something glimpsed far away, something already gone, a fight that was already going on, or a calm scene is not a scare.
sound: the one of those sounds that fits the moment best. Reserve roar for an eldritch moan. Use beast_roar for animals and dragon_roar for dragons.
picture: when scare is true, one English sentence describing that moment as a picture: what is seen, where, how close. Otherwise "".`;
}

// The reader's answer, or null when it is not one.
export function parseScareReading(reply: string, sounds: readonly string[]): ScareReading | null {
  const found = stripReasoningArtifacts(reply).match(/\{[\s\S]*\}/);
  if (!found) {
    return null;
  }
  try {
    const parsed = JSON.parse(found[0]) as Record<string, unknown>;
    if (typeof parsed.scare !== "boolean") {
      return null;
    }
    // A scare lands with its sound: one the catalog does not have is the
    // first startling one, not silence.
    const sound = typeof parsed.sound === "string" && sounds.includes(parsed.sound) ? parsed.sound : (sounds[0] ?? "none");
    const picture = typeof parsed.picture === "string" ? parsed.picture.trim().slice(0, 600) : "";
    return { scare: parsed.scare, sound, picture };
  } catch {
    return null;
  }
}

// The stings that startle, as the catalog marks them.
function startleSounds(): string[] {
  return cueIds("sting").filter(isStartleSting);
}

// The fight this turn's calls began, in a line for the reader, or "" when
// none began (or the server refused it).
export function fightBegan(calls: readonly TurnCall[]): string {
  const lines: string[] = [];
  for (const call of calls) {
    if ((call.name !== "start_encounter" && call.name !== "add_enemies") || !call.result || "error" in call.result) {
      continue;
    }
    const args = call.args as { enemies?: unknown; summary?: unknown; ambush?: unknown };
    const names = (Array.isArray(args.enemies) ? args.enemies : [])
      .map((enemy) => (enemy && typeof enemy === "object" ? ((enemy as { name?: unknown; monster?: unknown }).name ?? (enemy as { monster?: unknown }).monster) : undefined))
      .filter((name): name is string => typeof name === "string" && name.trim() !== "");
    if (!names.length) {
      continue;
    }
    const ambush = args.ambush === "enemies" ? " (they jumped the characters)" : "";
    const summary = typeof args.summary === "string" && args.summary.trim() ? `: ${args.summary.trim().slice(0, 200)}` : "";
    lines.push(`${call.name === "start_encounter" ? "A fight began" : "More joined the fight"} in this turn against ${names.join(", ")}${ambush}${summary}`);
  }
  return lines.join("\n");
}

// The read's two messages: what to answer, and the passage with its picture
// and the fight it began.
export function scareReadMessages(narration: string, picture: string | undefined, sounds: readonly string[], began = "") {
  // Roll cards and other markup are the transcript's, not the story's.
  const told = narration.replace(/\[[a-z]+:[^\]]*\]/gi, "").trim().slice(0, 3000);
  const parts = [`Passage:\n${told}`];
  if (picture) parts.push(`Picture the narrator asked for with it:\n${picture.slice(0, 800)}`);
  if (began) parts.push(`What happened in the game this turn:\n${began}`);
  return [
    { role: "system" as const, content: systemPrompt(sounds) },
    { role: "user" as const, content: parts.join("\n\n") },
  ];
}

async function readScare(campaign: Campaign, narration: string, picture: string | undefined, began: string): Promise<ScareReading | null> {
  const sounds = startleSounds();
  const reply = await askReader(campaign.settings, scareReadMessages(narration, picture, sounds, began), { task: "pop_scare" }, (answer) => parseScareReading(answer, sounds) !== null);
  return reply === null ? null : parseScareReading(reply, sounds);
}

// The turn's passage is already on every screen; its picture was held off it
// until this read, so a scare shows no placeholder first. Whatever the read
// says (or if it fails), the narrator's own picture still goes out.
export async function judgeTurnScare(campaign: Campaign, messageId: string, narration: string, held: ImageRequest | null, began = ""): Promise<void> {
  let request = held;
  try {
    const reading = await readScare(campaign, narration, held?.prompt, began);
    const prompt = held?.prompt || (reading?.picture ? `${reading.picture.replace(/[\s.]+$/, "")}. ${SHROUDED}` : "");
    if (reading?.scare && prompt) {
      const scare = scareForRequest(campaign, { scare: true, sting: reading.sound === "none" ? undefined : reading.sound });
      if (scare) {
        request = {
          ...(held ?? {
            needed: true,
            mode: campaign.settings.imageMode,
            backend: campaign.settings.imageBackend,
            aspect: campaign.settings.aspect,
            characterIds: [],
          }),
          prompt,
          scare,
        };
      }
    }
  } catch (error) {
    console.error("[pop-scare] the read of the turn failed; its picture is an ordinary one", error);
  }
  if (!request || !setMessageImageRequest(messageId, request)) {
    return;
  }
  const updated = getCampaignMessage(messageId);
  if (updated) {
    publishPersisted(campaign.id, "message_updated", { message: updated });
  }
  if (imageProducerReady(campaign.settings)) {
    void fulfillAutoImage(campaign.id, messageId, request, campaign.settings);
  }
}

import { z } from "zod";

// The narrator/DM-facing image tool, shared by the solo story route and the
// campaign DM loop. The backend that fulfills it is /api/images.

export const MAX_IMAGE_REFERENCES = 2;

// The tool as the model is shown it. The prompt's wording is the art
// direction's (scripts/test-art-direction.mjs reads it).
const PROMPT_HELP =
  "Detailed visual prompt: subject, environment, composition, lighting and mood. Omit the art style and medium (painting, photo, anime and the like): the campaign sets the look of every picture. No text overlays. For established characters, describe visible physical features and whether each person is a man or woman; do not rely on character names inside the prompt.";
const REFERENCES_HELP =
  "The characters to pass as visual references: exact characterIds from GAME STATE. At most two, and only when those characters should appear.";

export const generateImageTool = {
  type: "function",
  function: {
    name: "generate_image",
    description:
      "Request one local image for a meaningful visual beat in the current scene. Use sparingly.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        prompt: { type: "string", description: PROMPT_HELP },
        reason: { type: "string", description: "Why this scene is worth a picture, in a few words. Kept private." },
        characterIds: { type: "array", maxItems: MAX_IMAGE_REFERENCES, items: { type: "string" }, description: REFERENCES_HELP },
      },
      required: ["prompt"],
    },
  },
} as const;

export const imageToolArgsSchema = z.object({
  prompt: z.string().min(1),
  reason: z.string().optional(),
  characterIds: z.array(z.string()).max(MAX_IMAGE_REFERENCES).optional(),
});

export type ImageToolArgs = z.infer<typeof imageToolArgsSchema>;

// The function a tool call names, when the call is shaped like one.
function calledFunction(call: unknown): { name?: unknown; arguments?: unknown } | null {
  const fn = call && typeof call === "object" ? (call as { function?: unknown }).function : null;
  return fn && typeof fn === "object" ? fn : null;
}

// The picture a reply's tool calls ask for, or null when they ask for none
// or ask badly. The first generate_image call decides; a later one is not
// read. Its arguments come as JSON text or as an object already.
export function parseGenerateImageToolCall(toolCalls: unknown): ImageToolArgs | null {
  const request = (Array.isArray(toolCalls) ? toolCalls : []).map(calledFunction).find((fn) => fn?.name === "generate_image");
  if (!request) {
    return null;
  }
  let args: unknown = request.arguments || {};
  if (typeof request.arguments === "string") {
    try {
      args = JSON.parse(request.arguments);
    } catch {
      return null;
    }
  }
  const read = imageToolArgsSchema.safeParse(args);
  return read.success ? read.data : null;
}

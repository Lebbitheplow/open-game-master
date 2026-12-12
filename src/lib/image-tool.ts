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

// The same at every table. A pop scare is not asked for here: the server
// makes one from a picture and a startling sting in the same turn
// (src/lib/dm/scare-logic.ts), so the scare costs a local model's window
// nothing. Even a one-line flag here took the 48K trimmed set under the
// 1,500 tokens its guard keeps spare (issue 1343).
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
        reason: { type: "string", description: "Why this scene earns a picture. Private." },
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
  // The console's Illustrate form only (catalog-world.ts): a person ticks
  // a pop scare and picks its sound. A model is shown neither.
  scare: z.boolean().optional(),
  // Read loosely and checked against the sound catalog where it is used: a
  // sound the table does not have must not cost the picture.
  sting: z.string().optional(),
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

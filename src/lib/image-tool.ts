import { z } from "zod";
import { cueIds } from "./ambience/catalog.ts";

// The narrator/DM-facing image tool, shared by the solo story route and the
// campaign DM loop. The backend that fulfills it is /api/images.

export const MAX_IMAGE_REFERENCES = 2;

// The tool as the model is shown it. The prompt's wording is the art
// direction's (scripts/test-art-direction.mjs reads it).
const PROMPT_HELP =
  "Detailed visual prompt: subject, environment, composition, lighting and mood. Omit the art style and medium (painting, photo, anime and the like): the campaign sets the look of every picture. No text overlays. For established characters, describe visible physical features and whether each person is a man or woman; do not rely on character names inside the prompt.";
const REFERENCES_HELP =
  "The characters to pass as visual references: exact characterIds from GAME STATE. At most two, and only when those characters should appear.";

// A table that switched pop scares on (src/lib/dm/scare-logic.ts) is shown
// the tool with its scare fields, and with `calm` too when its backend can
// change one picture into another (imageEditsReady). Every other table is
// shown generateImageTool below, the same tool without them, so their words
// cost its prompt nothing.
const SCARE_HELP =
  "True for a pop scare: instead of waiting under the passage, the picture lands on every screen at once, full size, the moment it is painted. Only for the instant dread pays off and something is suddenly THERE, and rarely: one works, a second soon after does not, and is painted as an ordinary picture. Prompt the thing itself, close and facing the viewer.";
const STING_HELP =
  "With scare: the one sound that lands with the picture. Always give one, the sound the thing itself would make; a scare with none gets a scream.";
const CALM_HELP =
  "With scare, for a picture that changes: the same view a moment before, calm, with nothing wrong in it yet. That picture is shown under the passage first, like any other. A little later it fills every screen and turns into the prompt's picture. Write the prompt as that same view with the thing now in it.";

export const swapImageTool = {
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
        scare: { type: "boolean", description: SCARE_HELP },
        sting: { type: "string", enum: cueIds("sting"), description: STING_HELP },
        calm: { type: "string", description: CALM_HELP },
      },
      required: ["prompt"],
    },
  },
} as const;

const { prompt, reason, characterIds, scare, sting } = swapImageTool.function.parameters.properties;

export const scareImageTool = {
  type: "function",
  function: {
    ...swapImageTool.function,
    parameters: { ...swapImageTool.function.parameters, properties: { prompt, reason, characterIds, scare, sting } },
  },
} as const;

export const generateImageTool = {
  type: "function",
  function: {
    ...swapImageTool.function,
    parameters: { ...swapImageTool.function.parameters, properties: { prompt, reason, characterIds } },
  },
} as const;

export const imageToolArgsSchema = z.object({
  prompt: z.string().min(1),
  reason: z.string().optional(),
  characterIds: z.array(z.string()).max(MAX_IMAGE_REFERENCES).optional(),
  scare: z.boolean().optional(),
  // Read loosely and checked against the sound catalog where it is used: a
  // sound the table does not have must not cost the picture.
  sting: z.string().optional(),
  calm: z.string().optional(),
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

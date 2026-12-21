// A picture painted from a lore entry's own words ("Paint from this entry",
// the table's Lore panel and WorldForge's Paint on a lore entry). Pure, so
// scripts/test-lore-pictures.mjs reads the prompt without a render.
//
// The picture may end up in front of the party (an entry the party reads
// shows its picture), so it is painted only from what the party may read:
// a :::secret passage never reaches the prompt, whoever asks. A picture of
// the cult's hidden ear would tell the table what the text keeps from it.

import { stripSecretBlocks } from "./dm/world-lore-logic.ts";
import { leadOf } from "./worldforge/account.ts";

// How much of the entry a prompt carries. A CLIP encoder drops what comes
// after its first 77 tokens or so, and the style and framing lead, so the
// start of the entry is what is painted; the rest would only be cut.
export const LORE_PICTURE_WORDS = 420;

// The entry as plain words for a painter: no secret passage, no markdown
// marks, and a [[link]] read as the name it shows.
export function lorePictureText(body: string, max = LORE_PICTURE_WORDS): string {
  const open = stripSecretBlocks(body);
  // A secret fence left open (no closing :::) hides the rest of the entry
  // from players, so it hides it from the painter too.
  const unclosed = open.search(/^[ \t]*:::secret\b/m);
  const shown = unclosed >= 0 ? open.slice(0, unclosed) : open;
  const plain = shown
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/^[ \t]*:::[^\n]*$/gm, "")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*(?:[-+*]|\d+[.)])[ \t]+/gm, "")
    .replace(/[*_`~>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return leadOf(plain, max);
}

// What kind of picture an entry gets, from its WorldForge type's name
// ("Artifact", "Deity") and its lore category. A relic is an object on its
// own; a region is a landscape; a faction's entry is its sigil; anything
// else is the subject the words describe.
export type LorePictureKind = "object" | "landscape" | "sigil" | "scene";

export function lorePictureKind(category: string, typeName = ""): LorePictureKind {
  if (/artifact|item|relic|weapon|object|treasure/i.test(typeName)) return "object";
  if (category === "geography") return "landscape";
  if (category === "factions") return "sigil";
  return "scene";
}

const FRAMING: Record<LorePictureKind, string> = {
  object: "A single object on its own, centered, detailed, on a plain dark background, no people, no figures",
  landscape: "A wide landscape painting of the place described, atmospheric, cinematic light",
  sigil: "A heraldic sigil or emblem of the group described, centered on a banner or shield, no people",
  scene: "An illustration of what is described, evocative, one clear subject",
};

// Lettering comes out garbled, and the entry's text is on the page beside
// the picture already.
const NO_TEXT = "No text, no letters, no captions";

// The prompt: the table's look leads, as a scene's does (art-direction.ts
// scenePrompt), then the framing, the entry's title and its open words.
export function lorePicturePrompt(input: { kind: LorePictureKind; title: string; text: string; style: string }): string {
  return [input.style, FRAMING[input.kind], input.title, input.text, NO_TEXT]
    .map((part) => part.trim().replace(/[.\s]+$/, ""))
    .filter(Boolean)
    .join(". ");
}

// docs/art/creature-art-guidance.md: a generic word ("an aberration", "a
// many-eyed horror", "tentacles") lets an image model reach for a
// beholder or a mind flayer, which are not SRD 5.1 creatures the project
// may draw. When the words reach that way and name neither, the picture is
// told to leave both out. An entry that names one is the GM's own choice of
// subject and is painted as written.
const ABERRANT = /\b(aberration|aberrant|eldritch|many[- ]eyed|eye[- ]?stalks?|floating eye|tentacle[ds]?|brain[- ]?eat|psionic|psychic horror|far realm|star[- ]?spawn|elder thing|unknowable)\b/i;
const NAMED = /\b(beholder|mind ?flayer|illithid)\b/i;

export const ABERRATION_GUARD = "beholder, floating eyeball monster with eyestalks, mind flayer, octopus-headed humanoid";

export function creatureGuard(text: string): string {
  return ABERRANT.test(text) && !NAMED.test(text) ? ABERRATION_GUARD : "";
}

// What every painted entry leaves out: lettering always, the table's
// boundary terms, and the creature guard when the words call for it.
export function lorePictureNegative(text: string, boundary: string): string {
  return ["letters, words, captions, watermark", boundary.trim(), creatureGuard(text)].filter(Boolean).join(", ");
}

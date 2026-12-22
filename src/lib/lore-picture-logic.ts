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
  const unclosed = open.search(/^[ \t]*:::secret[ \t]*$/m);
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

// A Codex entry painted from what the party may read of it ("Paint from
// this entry" on the Codex, for a person or a place with no picture): the
// lore entry about them first (one that only mentions them is about
// something else), read as a lore entry is (no secret passage), then the
// facts the party knows.
// The caller hands over the party's copy of the entry, never the GM's; the
// secret passages are cut here again so a GM's copy handed by mistake still
// paints nothing secret.
export function codexPictureText(input: { facts: readonly string[]; lore: ReadonlyArray<{ body: string; main: boolean }> }, max = LORE_PICTURE_WORDS): string {
  const lore = input.lore.filter((entry) => entry.main).map((entry) => lorePictureText(entry.body, max));
  const words = [...lore, ...input.facts.map((fact) => fact.replace(/\s+/g, " ").trim())].filter(Boolean).join(" ");
  return leadOf(words, max);
}

// What kind of picture an entry gets, from its WorldForge type (the type's
// id, a field, never the words of its name) and its lore category. A relic
// is an object on its own; a region is a landscape; a faction's entry is its
// sigil; anything else is the subject the words describe.
export type LorePictureKind = "object" | "landscape" | "sigil" | "scene";

export function lorePictureKind(category: string, typeId = ""): LorePictureKind {
  if (typeId === "t_artifact") return "object";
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
// many-eyed horror") lets an image model reach for a beholder or a mind
// flayer, which are not SRD 5.1 creatures the project may draw. Reading the
// entry's words for such a hint would miss every other way of saying it and
// every other language, so every painted entry is told to leave both out.
export const ABERRATION_GUARD = "beholder, floating eyeball monster with eyestalks, mind flayer, octopus-headed humanoid";

// What every painted entry leaves out: lettering, the table's boundary
// terms, and the creatures the project may not draw.
export function lorePictureNegative(boundary: string): string {
  return ["letters, words, captions, watermark", boundary.trim(), ABERRATION_GUARD].filter(Boolean).join(", ");
}

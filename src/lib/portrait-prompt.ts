// What every face the server paints is drawn from, in the words an image
// model reads (issue 569). Each painter used to build its own prompt and each
// dropped something the record held: a companion's gender and appearance, an
// NPC's gender and role, a homebrew race's name, a dragonborn's colour. One
// builder per kind of subject, fed by callers that turn ids into words, so a
// field one painter reads every painter reads.
//
// Pure, so scripts/test-portrait-prompt.mjs reads the words without a render.

// No "Tabletop RPG" in the frame (issue 1237): it pulled every face toward
// fantasy, a psyker into a purple-robed wizard at a sci-fi table. The
// setting's or the table's style says what world the face is from.
const FRAME = "Character portrait, head and shoulders, centered, looking at viewer";
const FINISH = "Detailed digital painting, dramatic lighting, plain dark background";
// A look the table picked (src/lib/art-direction.ts portraitDirection) says
// how the face is drawn: ink, a photograph, a comic panel. Only the backdrop
// is still asked for.
const PICKED_FINISH = "Plain dark background";

// The style leads, as a scene's does (art-direction.ts scenePrompt): image
// models weigh the first words most, and a CLIP encoder cuts a long prompt
// off at the end, so the backstory is what goes first, never the look.
type StyleOptions = { picked?: boolean };

// A character with a sheet: a player's, one in the library, a companion.
// Every field is words, never an id ("Marsh Folk", not "homebrew:<id>").
export type CharacterLook = {
  gender: string;
  race: string;
  // A dragonborn's dragon ("gold"), painted as the colour of their scales.
  ancestry?: string;
  className: string;
  background: string;
  // What they look like, as the builder's Appearance field says it. A
  // companion the GM wrote has none and is painted from their personality.
  appearance: string;
  backstory: string;
  // What their people look like, from a workshop species' own words (issue
  // 1375): "Vhal'Thir" tells the painter nothing, its grey skin and hollow
  // eyes do. After their own appearance, which is theirs to differ by.
  speciesLooks?: string;
};

// Deterministic, and genre-neutral unless the caller passes the campaign's
// portrait style: classes span all six genre catalogs.
export function characterPortraitPrompt(look: CharacterLook, style = "", { picked = false }: StyleOptions = {}): string {
  const race = look.ancestry && look.race ? `${look.ancestry}-scaled ${look.race}` : look.race;
  const identity = [look.gender, race, look.className].filter(Boolean).join(" ");
  return [
    style.trim(),
    FRAME,
    identity,
    look.background ? `${look.background} background` : "",
    look.appearance,
    look.speciesLooks ?? "",
    look.backstory.slice(0, 200),
    picked ? PICKED_FINISH : FINISH,
  ]
    .filter(Boolean)
    .join(". ");
}

// Who an NPC is at a glance: their gender, their people and what they do
// ("Female Wood Elf Merchant"). The name stays out: a render is not improved
// by a proper noun the model has never seen. The people rides because the
// placeholder an elf draws is an elf's, and a painted face replaces it.
export function npcIdentity(npc: { gender: string; race?: string; role: string }): string {
  return [npc.gender, npc.race?.trim(), npc.role.trim()].filter(Boolean).join(" ");
}

export type NpcLook = {
  gender: string;
  // Their people in words ("Wood Elf", src/lib/npc-race.ts raceWords).
  race?: string;
  // The role's label ("Merchant"), or the text the author typed.
  role: string;
  // Their distinguishing trait, in English.
  trait: string;
  // The engine's own English adjectives (describePersonality).
  personality: string;
};

export function npcPortraitPrompt(npc: NpcLook, style = "", { picked = false }: StyleOptions = {}): string {
  return [style.trim(), FRAME, npcIdentity(npc), npc.trait, npc.personality, picked ? PICKED_FINISH : FINISH]
    .filter(Boolean)
    .join(". ");
}

// A workshop species' face in one of its three looks (issue 1375), painted
// so a token reads it: head and shoulders on a plain background, as every
// face here is (docs/art/token-readability.md).
export type SpeciesSubject = {
  look: "feminine" | "masculine" | "neutral";
  // Its name, which names a people of the author's world.
  name: string;
  // The published people it was copied from, in words ("hill dwarf"), or "".
  kin: string;
  size: string;
  // What they look like: the author's words for the painter, or the start of
  // the species' description when they wrote none.
  appearance: string;
};

const LOOK_WORDS: Record<SpeciesSubject["look"], string> = { feminine: "Female", masculine: "Male", neutral: "Androgynous" };

const STATURE: Record<string, string> = { Tiny: "tiny of stature", Small: "small of stature", Large: "large and imposing" };

export function speciesPortraitPrompt(subject: SpeciesSubject, style = "", { picked = false }: StyleOptions = {}): string {
  const people = [subject.name.trim(), subject.kin ? `a kind of ${subject.kin}` : ""].filter(Boolean).join(", ");
  return [
    style.trim(),
    FRAME,
    `${LOOK_WORDS[subject.look]} ${people || "humanoid"}`,
    STATURE[subject.size] ?? "",
    subject.appearance.trim(),
    picked ? PICKED_FINISH : FINISH,
  ]
    .filter(Boolean)
    .join(". ");
}

// An id as words ("hill_dwarf" is "hill dwarf"). A homebrew or workshop id
// ("homebrew:<id>", "homebrew-<id>") says nothing a reader can use, so it is
// "" when its name could not be found.
export function idWords(id: string): string {
  const value = id.trim();
  if (/^homebrew[:-]/.test(value)) {
    return "";
  }
  return value.replace(/[-_]/g, " ").trim();
}

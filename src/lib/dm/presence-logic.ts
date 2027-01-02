// Nobody is in two places. A table whose party had split read one hero on a
// coach with a companion, and the same companion in another town beside the
// other hero, in the same hour (a player's report, 2027-01-02). The record
// knew where each of them was; nothing held the story to it. So a passage that
// names somebody the record has elsewhere is read for whether it has them in
// the scene (claims-logic.ts, the present kind), and told once what the record
// says. What a person is and where is the record's; whether the words put them
// here is the reader's. Pure: the rim is presence.ts.
import { describeDuration } from "./calendar.ts";

export type Absent = {
  // A hero's or a companion's sheet id, or a person's of the cast.
  id: string;
  name: string;
  aliases: string[];
  // Where the record has them.
  place: string;
  // `party`: one of the party's own, whom only move_party brings here. A
  // `person` of the story may come as the storyteller likes.
  kind: "party" | "person";
  // How long the way from there is, as the party went it; null when unknown.
  minutes: number | null;
};

// How a passage has somebody in the scene: simply there, or coming in now.
export const PRESENT_AS = ["here", "comes"] as const;
export type PresentClaim = { kind: "present"; id: string; name: string; as: (typeof PRESENT_AS)[number]; quote: string };

// Narrow on purpose: a claim sends the storyteller back, and a name is spoken,
// remembered and written of far more often than its owner is out of place.
export const PRESENT_LINE = `{"kind":"present","ref":ABSENT_REF,"as":"here"|"comes","quote":Q}: a person the message lists under "Absent refs", whom the record has in another place, is bodily in this scene: "here" when the narration simply has them standing, sitting, acting or speaking among those present ("Bram leans on the coach door"); "comes" when it tells them arriving now ("the door opens and Bram walks in"). quote is those words of the narration, never only a line of dialogue. One claim for each such person, two where one sentence has two of them. Never for: someone remembered, missed, waited for or spoken of; their words in a letter, a message spell, a dream or a vision; someone seen or heard only from far off; a passage that tells of them at the place they are listed at.`;

// After the passage, and with what it is for: told in the rules alone, or ahead
// of the passage, the question was lost among the lines of a long scene: four of
// twelve who plainly stood in it were found, and eight once it came last
// (one narrator's model over a recorded story, 2027-01-02).
// `words`: the sentences that name them, set beside the question, since the
// one that counts stood among ten others.
export function renderAbsent(absent: ReadonlyArray<{ ref: string; name: string; place: string; words?: readonly string[] }>): string {
  const who = absent.map((one) => `"${one.ref}" for ${one.name}${one.place ? ` (at ${one.place})` : ""}`).join(", ");
  const named = absent.flatMap((one) => (one.words?.length ? [`\n${one.ref}, ${one.name}: ${one.words.map((words) => JSON.stringify(words)).join(" ")}`] : [])).join("");
  return `\n\nAbsent refs: ${who}. Go through them one by one before you answer: each of them who does, holds, feels or says anything in this scene, or stands in it, in the flesh, is a "present" claim of their own, filed first; a voice that comes out of a letter, a stone or a spell is none.${named ? ` The sentences that name them:${named}` : ""}`;
}

// As many sentences of each, and as long, as the question needs.
export const ABSENT_WORDS = 4;
export const ABSENT_WORDS_LONG = 200;

// What of a reading cannot be: a hero or a companion of the other group, here
// or walking in, since either way the record still has them there; and a
// person of the story who is simply here. One who is told arriving has come.
export function misplaced(claims: readonly { kind: string }[], absent: readonly Absent[]): Array<{ who: Absent; quotes: string[] }> {
  const present = claims.filter((claim): claim is PresentClaim => claim.kind === "present");
  return absent.flatMap((who) => {
    const own = present.filter((claim) => claim.id === who.id && (who.kind === "party" || claim.as === "here"));
    // A person who walks in and then stands there has come.
    const came = who.kind === "person" && present.some((claim) => claim.id === who.id && claim.as === "comes");
    return own.length && !came ? [{ who, quotes: own.map((claim) => claim.quote) }] : [];
  });
}

// What goes back for one of them: where they are, and the call that brings
// them here when the story means it.
export function misplacedPrompt({ who, quotes }: { who: Absent; quotes: readonly string[] }, here: string, fighting = false): string {
  const far = who.minutes ? `, about ${describeDuration(who.minutes)} away by the way the party went` : "";
  const bring = fighting
    ? `If ${who.name} has truly reached this fight, roll their initiative first (request_roll kind=initiative) and narrate from its result.`
    : who.kind === "party"
      ? `If ${who.name} has truly reached this scene, with the time that takes, call move_party with name "${here}" and characterIds ["${who.name}"] and narrate from its result.`
      : `If ${who.name} came along or has followed, call set_npc with name "${who.name}" and location "${here}", and say in a few words how they come to be here.`;
  return `[System] Your narration has ${who.name} in this scene ("${quotes[0]}"), but the record has ${who.name} at ${who.place || "another place"}${far}, and this scene is at ${here}. Nobody is in two places. ${bring} If not, tell the moment again without ${who.name} in it: they can be thought of or spoken of, and someone who is here can do or say what is needed.`;
}

// The words Ask says about its passages (ask.ts), shared by the prompt and
// the screen (src/app/workshop/world/AskView.tsx). Kept apart from ask.ts so
// the screen does not carry the search's stemmers. Pure.

// "roster": every entry of a type the question names, by name (ask-reach.ts).
export type AskPart = "facts" | "article" | "hidden" | "event" | "secret" | "roster";

// The matches the budget left out: how many, and from what (the first few
// names, and how many others).
export type AskOmitted = { count: number; names: string[]; others: number };

// Where in its entry a passage comes from: "article, passage 4 of 9".
export function partWords(part: AskPart, at: number, of: number): string {
  if (part === "article") return of > 1 ? `article, passage ${at} of ${of}` : "article";
  return part === "facts" ? "facts" : part === "hidden" ? "hidden truth" : part === "event" ? "timeline event" : part === "roster" ? "every entry of this type" : "secret";
}

// "7 more matching passages were left out for space, from Mira Fenn,
// Gullhaven and 2 others."
export function omittedLine(omitted: AskOmitted): string {
  const from = [...omitted.names, ...(omitted.others ? [`${omitted.others} other${omitted.others === 1 ? "" : "s"}`] : [])];
  const list = from.length > 1 ? `${from.slice(0, -1).join(", ")} and ${from.at(-1)}` : from.join("");
  return `${omitted.count} more matching passage${omitted.count === 1 ? " was" : "s were"} left out for space, from ${list}.`;
}

// The citation groups in an answer: "[2]", "[2][5]" and "[2, 5]". Each
// match's first group holds the numbers.
export const CITATION = /\[(\d+(?:\s*[,;]\s*\d+)*)\]/g;

export function citationNumbers(group: string): number[] {
  return group.split(/[,;]/).map((number) => Number(number.trim()));
}

// ---- help with building (ask-build.ts) ----
//
// An answer that helps build has two parts: what the world holds, which
// cites its passages, and what could be added, which is the model's own.
// The line between them is one the model is told to write word for word.
// It is found whatever a model dresses it in ("**Suggestions:**",
// "## Suggestions").
export const SUGGESTIONS_MARK = "Suggestions:";
const MARK_LINE = /^[ \t#*_>-]*Suggestions[ \t]*:?[ \t*_]*$/im;

// The two parts. A citation under the line is dropped: nothing in the world
// says what was only suggested, so no number may make it look as if it did.
// An answer with no such line is all `said`.
export function splitSuggestions(answer: string): { said: string; suggested: string } {
  const mark = MARK_LINE.exec(answer);
  if (!mark) return { said: answer.trim(), suggested: "" };
  const suggested = answer
    .slice(mark.index + mark[0].length)
    .replace(CITATION, "")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]+$/gm, "")
    .trim();
  return { said: answer.slice(0, mark.index).trim(), suggested };
}

// Suggestions on their way to the forge's notes: after what the notes hold
// already, never in their place.
export function notesWith(notes: string, suggested: string): string {
  return notes.trim() ? `${notes.trimEnd()}\n\n${suggested}` : suggested;
}

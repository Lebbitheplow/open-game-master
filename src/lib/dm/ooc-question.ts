// Table talk put to the DM: an out-of-character line naming "@DM" ("@DM can
// I jump that gap?"). Table talk wakes no DM turn, so a question meant for
// the DM waited for the next move anyone made, though its answer is often
// what that move depends on. At a person's table a player says "DM, quick
// question" and gets a ruling at once; this is that.
//
// The AI answers out of character and nothing else: no tools, no time
// passing, no story moving (answerOutOfCharacter in src/lib/dm/turn-open.ts). The
// question and the answer stay in the transcript, so the ruling is in front
// of the DM on every later turn and is not contradicted.
//
// Pure, no "@/" imports, so a test loads it directly.

const OOC_PREFIX = "(ooc)";

// "@GM" (or "@DM", the older name players still type) as a word, anywhere in
// the line, any case.
const AT_DM = /(?:^|[\s(,;:])@[gd]m\b/i;

export function addressesDm(text: string): boolean {
  return AT_DM.test(text);
}

// A player's line said aloud in character: one that opens on a quotation
// mark of any table language. The composer's Say wraps plain words in "…"
// and keeps words that carry marks of their own as written (speech.ts
// spokenLine), so a German player's „Wofür ist das Seil?“ opens on „, and a
// French one's « … » on «. Read as opening on " alone, those lines went to
// the model as an attempt to resolve (issue 1191), and a climb was rolled for
// a German question (issue 1189). A line may open on ” too, as Swedish and
// Finnish write it.
const SAID_ALOUD = /^\s*["“”„«»‹「『]/u;

export function saidAloud(content: string): boolean {
  return SAID_ALOUD.test(content);
}

// `intent.aside`: a line said out of turn in a fight (fight-aside-logic.ts).
type Line = { authorType: string; content: string; intent?: unknown };

const saidAside = (line: Line) => Boolean((line.intent as { aside?: unknown } | null | undefined)?.aside);

// The table note left when the answer could not be had. It is not a move,
// so asking again is still only a question.
export const OOC_UNANSWERED_PREFIX = "The Game Master could not answer that out of character";
// The same note as it was worded before the role was called the Game Master.
const LEGACY_OOC_UNANSWERED_PREFIX = "The Dungeon Master could not answer that out of character";

function isUnansweredNote(line: Line): boolean {
  return line.authorType === "system" && [OOC_UNANSWERED_PREFIX, LEGACY_OOC_UNANSWERED_PREFIX].some((prefix) => line.content.startsWith(prefix));
}

// Whether the turn about to run is only an answer to table talk put to the
// DM: everything since the DM last spoke is a player's out-of-character line,
// and one of them names the DM. Anything else since (a move, a table note
// from an End Turn, a roll's line) is a real turn, which answers the
// question with the rest. `heldMoves`: a spotlight still waits on other
// players, so the moves already in are held for the turn its last answer
// wakes, and a question among them is still only a question.
export function oocQuestionPending(history: readonly Line[], { heldMoves = false } = {}): boolean {
  let lastDm = -1;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].authorType === "dm") {
      lastDm = index;
      break;
    }
  }
  const since = history
    .slice(lastDm + 1)
    .filter((line) => !isUnansweredNote(line) && !(line.authorType === "system" && isOocAnswer(line.content)));
  return (
    since.some((line) => line.authorType === "player" && line.content.startsWith(OOC_PREFIX) && addressesDm(line.content)) &&
    since.every((line) => line.authorType === "player" && (heldMoves || line.content.startsWith(OOC_PREFIX)))
  );
}

// Whether the newest line anyone wrote waits on the GM: a move or a line said
// in character, or table talk put to the GM (table talk alone waits on
// nobody). Table notes after it are passed over: a chapter's close landing
// below a player's line answers nothing (issue 636).
export function lineAwaitsGm(history: readonly Line[]): boolean {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const line = history[index];
    // A line said out of turn waits on nobody, as a table note does.
    if (line.authorType !== "system" && !saidAside(line)) {
      return line.authorType === "player" && (!line.content.startsWith(OOC_PREFIX) || addressesDm(line.content));
    }
  }
  return false;
}

// A DM line that is story: anything the DM wrote but an out-of-character
// answer. "Since the DM last narrated" (the moves a turn answers, the newest
// passage a reroll may take, a join notice still unanswered) is counted from
// these, so a question answered in between changes none of it.
export function isNarration(line: Line): boolean {
  return line.authorType === "dm" && !isOocAnswer(line.content);
}

// A companion's line the server posts after a narration that left out what
// the table was owed (src/lib/dm/conscience-voice.ts, issue 615): story, but
// written by neither the AI's turn nor a person, so it carries no turn and
// no author, and its one line is the companion's. The newest passage a
// reroll or a continue works on is the one before it (src/lib/db/messages.ts
// getLatestDmMessage reads it the same way).
export function voicedByServer(line: {
  authorType: "player" | "dm" | "system";
  userId?: string | null;
  dmTurnId?: string;
  speech?: readonly { speaker: { kind: "narrator" | "npc" | "monster" | "pc" } }[];
}): boolean {
  return line.authorType === "dm" && !line.userId && !line.dmTurnId && line.speech?.length === 1 && line.speech[0].speaker.kind === "pc";
}

// The DM's answer is stored as table talk too, so the transcript, the prompt
// and the page all read it as an aside. A model that labels its own answer
// ("OOC: ...", seen from Codex) does not get the label twice.
export function oocAnswer(text: string): string {
  const answer = text.trim().replace(/^(?:\(ooc\)\s*)?(?:ooc\s*[:\-]\s*)?/i, "");
  return `${OOC_PREFIX} ${answer}`;
}

export function isOocAnswer(content: string): boolean {
  return content.startsWith(OOC_PREFIX);
}

// The same label at the head of a line of a turn's own narration. The model
// reads "(ooc)" on every line of table talk and on its own stored answers,
// and opens a move's reply on it when table talk stood beside the move
// (audit 2026-12-06, C2). A passage stored that way is an answer to every
// reader above: no speaker cards, Reroll and Continue on the passage before
// it, a recap without it. The label goes and its words stay, as a party
// character's line label does (narration-tidy-logic.ts withoutLineLabels).
// Never applied to the answer answerOutOfCharacter stores, nor to the past
// passages the prompt reads back, which keep theirs.
const OOC_LINE_LABEL = /^[ \t]*(?:\(ooc\)[ \t]*(?:ooc[ \t]*[:\-][ \t]*)?|ooc[ \t]*[:\-][ \t]+)/gim;

export function withoutOocLabels(text: string): string {
  return text.replace(OOC_LINE_LABEL, "");
}

export const OOC_ANSWER_INSTRUCTION =
  "[System] The newest table talk asks you, the GM, a question out of character. Answer it out of character, as a person running the table would: a ruling, a judgment call, what the characters can tell, how a rule applies here. Be brief, two or three sentences. Keep to what the players may know; never reveal a secret, a hidden motive or what lies ahead, and say so plainly if the answer is something their characters would have to find out. Do not narrate, move the story, pass time or resolve any action, and do not ask for rolls: if the answer depends on a roll, say which roll the player could ask for when they act.";

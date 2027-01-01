// Table talk put to the DM: an out-of-character line naming "@DM" ("@DM can
// I jump that gap?"). Table talk wakes no DM turn, so a question meant for
// the DM waited for the next move anyone made, though its answer is often
// what that move depends on. At a person's table a player says "DM, quick
// question" and gets a ruling at once; this is that.
//
// The AI answers out of character and nothing else: no time passing, no
// story moving, no dice (answerOutOfCharacter in src/lib/dm/ooc-turn.ts). It
// may put the record right with the tools that only change the record
// (OOC_RECORD_TOOLS). The question and the answer stay in the transcript, so
// the ruling is in front of the GM on every later turn and is not
// contradicted.
//
// Pure, no "@/" imports, so a test loads it directly.

export const OOC_PREFIX = "(ooc)";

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
type Line = { authorType: string; content: string; intent?: unknown; glyph?: string | null };

const saidAside = (line: Line) => Boolean((line.intent as { aside?: unknown } | null | undefined)?.aside);

// The table note left when the answer could not be had. It is not a move,
// so asking again is still only a question.
export const OOC_UNANSWERED_PREFIX = "The Game Master could not answer that out of character";
// What a question put to the GM asks of the turn about to run (arc run
// 2026-12-26: of eight such questions five became a story turn, because a
// table note or one player's move stood between the question and the GM's
// last line; one ended the round with a single hero's line in it, two told a
// new scene the next turn told again).
// - "answer": the turn is only an out-of-character answer. Everything a
//   player wrote since the GM last narrated is table talk, or a move that is
//   held (`heldMoves`: a spotlight still waits on other players, or the table
//   is still gathering its answers), and nothing else is owed a turn.
// - "answer_first": a turn is owed as well (a move nothing holds, or
//   `turnOwed`: a whisper waiting, a fight's turn passed on). The question is
//   answered on its own, and the turn then runs as it would have.
// - "none": nobody has asked the GM anything it has not answered.
// A table note (a chapter closing, the party together again, news) asks for
// no turn and is passed over.
export type OocKind = "none" | "answer" | "answer_first";

export function oocQuestionKind(history: readonly Line[], { heldMoves = false, turnOwed = false } = {}): OocKind {
  const lastDm = history.findLastIndex((line) => line.authorType === "dm");
  const sinceAnswer = history.slice(lastDm + 1).filter((line) => line.authorType === "player");
  if (!sinceAnswer.some((line) => line.content.startsWith(OOC_PREFIX) && addressesDm(line.content))) {
    return "none";
  }
  return turnOwed || (!heldMoves && moveAwaitsTurn(history)) ? "answer_first" : "answer";
}

// Whether a player's move stands after the GM's last narration: a line in
// character, whatever table talk and out-of-character answers came since.
export function moveAwaitsTurn(history: readonly Line[]): boolean {
  const told = history.findLastIndex((line) => isNarration(line));
  return history.slice(told + 1).some((line) => line.authorType === "player" && !line.content.startsWith(OOC_PREFIX));
}

// Whether the turn about to run is only an answer to table talk put to the
// GM (oocQuestionKind "answer").
export function oocQuestionPending(history: readonly Line[], options: { heldMoves?: boolean; turnOwed?: boolean } = {}): boolean {
  return oocQuestionKind(history, options) === "answer";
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
// these, so a question answered in between changes none of it. Nor is the
// prologue one: the story has yet to begin when it is read.
export function isNarration(line: Line): boolean {
  return line.authorType === "dm" && !isOocAnswer(line.content) && !isPrologue(line);
}

// The prologue the table is read before the first scene
// (src/lib/dm/prologue.ts) is the GM's line, voiced and printed like any
// other, and told apart by its icon, which no narration carries.
export const PROLOGUE_GLYPH = "cue-bell";
export function isPrologue(line: Pick<Line, "authorType" | "glyph">): boolean {
  return line.authorType === "dm" && line.glyph === PROLOGUE_GLYPH;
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

// The tools an out-of-character answer may call: the ones that only change
// the record. Promised in words and never made, a correction left a spent
// slot spent and a party split that never happened on the map (arc run
// 2026-12-26: "I'll have the server correct it", "I'll correct it now", with
// no tool to do it with). Nothing here rolls a die, passes time, starts or
// moves a fight, or asks the players anything: those are the story's.
export const OOC_RECORD_TOOLS: ReadonlySet<string> = new Set([
  "update_sheet",
  "set_condition",
  "clear_condition",
  "learn_spell",
  "grant_item",
  "remove_item",
  "reveal_item",
  "handle_item",
  "modify_gold",
  "party_stash",
  "party_award",
  "award_xp",
  "set_quest",
  "tick_objective",
  "record_event",
  "write_campaign_note",
  "set_npc",
  "npc_state",
  "move_party",
  "update_location",
  "set_effect",
  "clear_effect",
]);

// What a call off that list is answered.
export function oocToolRefusal(name: string): { error: string; refused: "rules" } {
  return {
    error: `${name} moves the story or rolls dice, and this is an out-of-character answer: only the record can be put right here. Nothing happened. Answer in words; if the story needs ${name}, it runs on the table's next turn.`,
    refused: "rules",
  };
}

// An answer that says it will change the record, in English, when it called
// nothing: read only at an English table, as a net under the instruction
// (which serves every language). A miss leaves the answer as it was written.
const PROMISES_CHANGE = /\b(?:I(?:'|’)ll|I will|let me|I(?:'|’)m going to|I am going to)\b[^.!?\n]{0,60}\b(?:correct|fix|restore|add|put|update|mark|adjust|remove|refund|move|set|give|return|change|record)\b/i;

export function promisesChange(answer: string): boolean {
  return PROMISES_CHANGE.test(answer);
}

export const OOC_PROMISE_PROMPT =
  "[System] That answer says you will change the record, and you called no tool: nothing changed. Make the change now with the tool for it and say in one sentence what you changed. If no tool of yours can do it, answer again and say so plainly, and who can: a player on their own sheet, the party lead on any hero's sheet or by reverting the turn. Never say you will do it later.";

// An out-of-character answer is a few sentences. A longer one has slid into
// telling the story (arc run 2026-12-26: "Both quests are closed in the log.
// Now for the last scene ..." and four paragraphs of it, which the next turn
// told again): the table reads its opening, cut at a sentence.
const OOC_ANSWER_CHARS = 900;

export function withinAnAnswer(answer: string): string {
  const text = answer.trim();
  if (text.length <= OOC_ANSWER_CHARS) {
    return text;
  }
  const head = text.slice(0, OOC_ANSWER_CHARS);
  const paragraph = head.lastIndexOf("\n\n");
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf("? "), head.lastIndexOf("! "));
  return (paragraph > OOC_ANSWER_CHARS / 3 ? head.slice(0, paragraph) : sentence > 0 ? head.slice(0, sentence + 1) : head).trim();
}

export const OOC_ANSWER_INSTRUCTION =
  "[System] The newest table talk asks you, the GM, something out of character. Answer it out of character, as a person running the table would: a ruling, a judgment call, what the characters can tell, how a rule applies here. Be brief, two or three sentences. Keep to what the players may know; never reveal a secret, a hidden motive or what lies ahead, and say so plainly if the answer is something their characters would have to find out. Do not narrate, move the story, pass time or resolve any action, and do not ask for rolls: if the answer depends on a roll, say which roll the player could ask for when they act. If the player asks you to put the record right (a sheet, an item, coins, a quest, a person's record, where the party is) and they are right, make the change now with the tool for it, then say in one sentence what you changed; only tools that change the record work here. Never say you will change something later: what no tool of yours can change, say so plainly, and that a player can change their own sheet and the party lead can adjust any hero's sheet or revert the turn.";

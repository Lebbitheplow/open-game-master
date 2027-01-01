// Pure helpers for spotting DM tool calls that leaked into narration as
// literal text. Seven leak shapes exist: bracket style
// ("[request_roll characterId=... kind=custom]"), the model's NATIVE
// XML dialect ("<tool_call><function=enemy_attack><parameter=enemyId>..."),
// which reaches us whenever llama-server's extraction misses it, an agent
// program's call written out in the Anthropic style (invokeToolCallRegex
// below), bare JSON arguments (findBareJsonObjects below), arguments one to a
// line or a tool written as a function (written-calls.ts, issue 1025), and a
// call in the model's own control tokens (token-calls.ts, issue 1581).
// A card's line, or another line of the server's, copied back from the
// conversation (withoutServerLines below) is no call, and goes the same way.
// Kept dependency-free so client components can import it; the tool names
// are tool-names.ts's.

import { DM_TOOL_NAME_PATTERN, ID_KEYS } from "./tool-names.ts";
import { findTokenCalls, TOKEN_CALL_REMAINS_SOURCE } from "./token-calls.ts";
import { cutSpans, withoutWrittenCalls } from "./written-calls.ts";

export { DM_TOOL_NAME_PATTERN } from "./tool-names.ts";
export { cutSpans } from "./written-calls.ts";

export function toolTextRegex(): RegExp {
  return new RegExp(`\\[(${DM_TOOL_NAME_PATTERN})\\b([^\\]]*)\\]`, "g");
}

// An agent program behind the harness provider sometimes writes a call into
// its final message instead of making it (issue 794): an invoke tag with a
// name attribute holding parameter tags with theirs, perhaps in a
// function_calls wrapper, the tags perhaps namespaced. A tag only counts with
// its name attribute, so "<invoke the gods>" in a story stays. An invoke that
// never closes is output cut short, and nothing after it is story.
const NS = "(?:[\\w-]+:)?";
const INVOKE_PATTERNS = [
  `<${NS}function_calls\\b[^>]*>[\\s\\S]*?</${NS}function_calls\\s*>`,
  `<${NS}invoke\\s+name\\s*=[^>]*>[\\s\\S]*?</${NS}invoke\\s*>`,
  `<${NS}invoke(?:\\s+name\\s*(?:=[\\s\\S]*)?|\\s*)$`,
  `<${NS}parameter\\s+name\\s*=[^>]*>[\\s\\S]*?</${NS}parameter\\s*>`,
  `</?${NS}function_calls\\b[^>]*(?:>|$)`,
  `</${NS}invoke\\s*>`,
  `<${NS}parameter\\s+name\\s*=[^>]*>`,
  `</${NS}parameter\\s*>`,
];

export function invokeToolCallRegex(): RegExp {
  return new RegExp(INVOKE_PATTERNS.join("|"), "gi");
}

// XML tool-call leaks: the Anthropic-style dialect above, whole <tool_call>
// blocks, bare <function=...> blocks
// (the wrapper is sometimes dropped), then any orphaned tags left behind by
// truncation. Order matters: block patterns first so orphan matching only
// sees leftovers.
export function xmlToolCallRegex(): RegExp {
  return new RegExp(
    [
      ...INVOKE_PATTERNS,
      "<tool_call>[\\s\\S]*?</tool_call>",
      "<function=[^>]*>[\\s\\S]*?</function>",
      "<parameter=[^>]*>[\\s\\S]*?</parameter>",
      "</?tool_call>",
      "<function=[^>]*>",
      "</function>",
      "<parameter=[^>]*>",
      "</parameter>",
    ].join("|"),
    "gi",
  );
}

// Removes any leaked tool-call text; players should never see or hear it.
// Hand-written roll markers: the server appends real "[roll:<uuid>]"
// markers to finished narration so the UI can inline dice cards, and the
// model sometimes imitates the syntax ("[roll:enemy_attack_cultist]").
// Anything in roll-marker shape that is not exactly a server uuid is fake
// bookkeeping text that rolled nothing; players must never see it.
export function fakeRollMarkerRegex(): RegExp {
  return /\[roll:(?![0-9a-f-]{36}\])[^\]]*\]/gi;
}

// A reply the model just wrote, before finalize() places the real markers,
// holds none of the server's: every "[roll:...]" in it is the model's, even
// one with a real id. Qwen3.6-35B copied ids from the markers in earlier
// narration (issue #531); a copied id would show that old roll's card in
// the new passage, and the draft showed the marker raw.
export function withoutRollMarkers(text: string): string {
  return text.replace(/\[roll:[^\]]*\][ \t]*/gi, "");
}

// Another line of the server's a model copies into its reply: the one it
// reads under a player's words for a card from the Hand, or for a reaction
// in the player's own words (src/lib/dm/intent-logic.ts describeIntent).
// Qwen3.6-35B answered an off-hand attack with the card line of the attack
// before it and nothing else, and the table read "[Card played for
// characterId=...: an attack with Scimitar at ... (enemyId=...)." (issue
// 900). The line is one line. A copy that never closes its bracket goes to
// the end of its line: the model cut it short, or the turn's tidy took its
// last sentence for naming a tool (narration-tidy-logic.ts withoutToolTalk),
// which is how the table came to read the half above.
const CARD_LINE =
  /\[(?:Card played(?: for characterId=[^\s:\]]+)?:|A reaction(?: for characterId=[^\s,\]]+)?, in their player's words above:)[^\]\n]*(?:\][ \t]*|(?=\n)|$)/g;

export function withoutCardLines(text: string): string {
  return text.replace(CARD_LINE, "");
}

// The other lines the server writes into the model's conversation, which a
// model copies back the same way, each by the tag it opens with: the
// transcript's own (src/lib/dm/prompt.ts buildDmMessages: a player's "[Name |
// attempt]" line, a table note, the lead's direction, a settled offer), the
// state the turn adds ("[GAME STATE UPDATE]", pinned memories), and the
// corrections it sends ("[System] Tools are closed...", a closing "[Variety]"
// or "[Declared again]" note). Each runs to the end of its line, as the server wrote it. A
// "[System]" line goes only by the openings of the server's own, so a story's
// "[System] You have gained a level" stays. The tags are the server's words,
// the same at every table, whatever language the narration is in.
const SYSTEM_OPENINGS = [
  // unheld-spell.ts unheldNote.
  "A spell a player named is not on their sheet",
  // first-strike-logic.ts strikeNote.
  "An attack a player declared goes ahead",
  "Direct instruction from the party lead",
  "Narrate this moment again",
  // ooc-results-logic.ts takenBackPrompt.
  "On the results named: ",
  // refused-calls-logic.ts undoneLine.
  "Not done this turn",
  // ooc-question.ts: an out-of-character answer that promised a change and
  // called no tool is asked once to make it.
  "That answer says you will change the record",
  "That reply ",
  "The Game Master ran this stretch",
  "The newest table talk asks you",
  "The party lead has asked",
  "Tools are closed",
  "You have not yet privately answered",
  "Your last attempt at this turn",
  "Your narration ",
  // story-round-logic.ts oneCorrection.
  "[^\\n ]+ things in your narration cannot stand as told",
  // form-told-logic.ts: a shape told that nobody took.
  "Your reply has ",
  // model-tuning-logic.ts DECIDE_NOW_NOTE.
  "Your thinking ran too long",
  // intent-logic.ts intentCorrection, INTENT_CORRECTION_MARK.
  "[^\\n]*?, and nothing resolved it",
  // asked-check-logic.ts askedCheckPrompt, which opens on the players' names:
  // the one line of the server's this list did not hold, so a copy of it
  // reached the table whole (audit 2026-12-06, C14). Every "[System]" line in
  // src/ is held to this list by scripts/test-server-line-openings.mjs.
  "[^\\n]*? asked for a check, and nothing this turn rolled it",
  // turn-end-words-logic.ts declaredTurnPrompt, which opens on the
  // character's name.
  "[^\\n]*?'s player declared what ",
];
const SERVER_TAGS = [
  "Table note\\]",
  "[^\\]\\n|]{1,80}\\|\\s*attempt\\]",
  "Authoritative direction from the party lead;",
  "An offer was settled by the player's own answer;",
  "GAME STATE UPDATE\\]",
  "PINNED MEMORIES\\]",
  "SCENE CONTINUE - the party lead pressed Continue",
  "Variety\\]",
  "Declared again\\]",
  // An agent program's transcript (src/lib/harness/render.ts renderTurn).
  "engine\\] ",
  `System\\] (?:${SYSTEM_OPENINGS.join("|")})`,
].join("|");
const SERVER_LINE = new RegExp(`\\[(?:${SERVER_TAGS})[^\\n]*(?:\\n|$)`, "g");
// The label an agent program's transcript gives the GM's own lines: written
// above its narration, it is a label, and the narration under it stays.
const GM_LABEL = /\[Game Master\][ \t]*/g;

// The story arc's bookkeeping as the prompt writes it (arc-logic.ts
// renderArcPrompt): a beat's status marker, the [NOW] beat's waypoint
// checklist and its numbered steps. Qwen3.6-35B, ticking a step in words
// instead of passing `waypoint` on a call, ended a scene on "[waypoint=3]"
// and "The [NOW] beat is complete." (issue 941). No story writes any of
// them, in any language: a sentence holding one is the model's note to
// itself, and goes whole (claims-logic.ts metaQuotes, narration-tidy-logic.ts
// withoutToolTalk). The markers are the server's words, case and all.
// And the beat's own end, noted in place of the complete_beat call: the same
// model closed a scene on "**Beat Complete: Jason hears of a bandit lord who
// burned his village.**", the secret plan's line word for word, and called
// nothing, so the story's plan stood still as well (issue 1095). Read as a
// note only: "beat", a number or not, "complete" or "completed", then a
// colon, the sentence's end, a closing mark or the line's. In any case, for
// the model capitalises it as it likes.
// A planned event's id ("[ev2]") is the plan's own too, and is cut the same way.
export const ARC_MARKER = /\[(?:NOW|ahead|done|skipped)\]|\[ev\d+\]|\[[ \t]*waypoints?\b[^\]\n]{0,40}\]|\bwaypoints?[ \t]*(?:[=#:]|no\.)[ \t]*\d|\bwaypoints?[ \t]+\d+\b|(?:^|[ \t])\[[ xX]\][ \t]|\b[Bb](?:eat|EAT)(?:[ \t]+\d+)?[ \t]+(?:is[ \t]+|IS[ \t]+)?[Cc](?:omplete|OMPLETE)[dD]?(?=[ \t]*(?:[:.!*_\])]|$))/m;
// The same markers as the draft streams (story-prompt.ts STREAM_STRIP), the
// bracketed ones only: the rest wait for the sentence's end in the tidy.
export const ARC_MARKER_STREAM_SOURCE = `\\[(?:NOW|ahead|done|skipped)\\][ \\t]*|\\[ev\\d+\\][ \\t]*|\\[[ \\t]*waypoints?\\b[^\\]\\n]{0,40}\\][ \\t]*`;

// What a reply holds of the server's own lines, cut: the card line and every
// tagged line above.
export function withoutServerLines(text: string): string {
  return text.replace(CARD_LINE, "").replace(SERVER_LINE, "").replace(GM_LABEL, "");
}

// The passage an X-card rewind leaves where the table stepped back from one
// (src/lib/dm/safety.ts). The model reads it as a reply of its own and can
// write it again; written by the model it is no part of a turn (audit
// 2026-12-06, C14), so it goes from a turn's parts
// (narration-tidy-logic.ts tableNarrationParts) and from the draft. It is not
// one of the tags above: the stored message is shown through stripToolText
// (MessageContent.tsx), and the table must still read that it stepped back.
export const WITHDRAWN_TEXT = "[The table stepped back from this passage.]";
const WITHDRAWN_SOURCE = `${WITHDRAWN_TEXT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[ \\t]*`;
const WITHDRAWN_LINE = new RegExp(`^[ \\t]*${WITHDRAWN_SOURCE}(?:\\n|$)`, "gm");

export function withoutWithdrawnPassage(text: string): string {
  return text.replace(WITHDRAWN_LINE, "");
}

// The ids those lines carry ("characterId=2efa...", "(enemyId=2105..., 2)"),
// cut wherever they sit: a model that copies a line in other words, or in the
// table's language ("[Carta giocata per characterId=..."), keeps its ids, and
// no story writes one. Cut only once a call written as a bracket has been
// read (salvageTextualToolCalls), which needs them.
//
// GAME STATE prints them in square brackets ("Goblin 2 [enemyId=...]", "Mira
// [characterId=..., yours to react for]") and a seat's sheets by their bare
// id ("Mira [3f2b...]"): cut by the key alone, the first left "Goblin 2 []
// lunges at Mira." on the table, and the second was not cut at all (audit
// 2026-12-06, C14). A bracket of nothing but an id is no story's either; the
// server's own "[roll:<id>]" marker opens on its word and stays.
const ID_KEY = `(?:${ID_KEYS.join("|")})`;
const BARE_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ID_BRACKET_SOURCE = `[ \\t]*\\[(?:[^\\[\\]\\n]*?[\\s,])?${ID_KEY}=[^\\[\\]\\n]*\\]|[ \\t]*\\[${BARE_ID}\\]`;
const ID_ARGUMENT_SOURCE = `[ \\t]*\\((?:[^()\\n]*?[\\s,])?${ID_KEY}=[^()\\n]*\\)|${ID_BRACKET_SOURCE}|[ \\t]*\\b(?:for )?${ID_KEY}=[^\\s,;:)\\]]+`;

export function withoutIdArguments(text: string): string {
  return text.replace(new RegExp(ID_ARGUMENT_SOURCE, "g"), "");
}

// The same cuts as the reply streams to the table's draft
// (src/lib/story-prompt.ts createStreamingArtifactFilter), before the turn
// tidies it: what a line cut so far matches, and where a line that may yet
// be one starts, to be held until it is known. A card line waits for its
// bracket to close or its line to end, a tagged line (and any "[System]"
// line) for its end, an id for the character after it, and any other bracket
// for 80 characters or its close: the server's tags are all opened within
// them.
export const SERVER_TEXT_STREAM_SOURCE = [
  `\\[(?:Card played(?: for characterId=[^\\s:\\]]+)?:|A reaction(?: for characterId=[^\\s,\\]]+)?, in their player's words above:)[^\\]\\n]*(?:\\][ \\t]*|(?=\\n))`,
  `\\[(?:${SERVER_TAGS})[^\\n]*(?=\\n)`,
  GM_LABEL.source,
  `[ \\t]*\\((?:[^()\\n]*?[\\s,])?${ID_KEY}=[^()\\n]*\\)`,
  ID_BRACKET_SOURCE,
  `[ \\t]*\\b(?:for )?${ID_KEY}=[^\\s,;:)\\]]+(?=[\\s,;:)\\]])`,
  WITHDRAWN_SOURCE,
].join("|");
const PARTIAL_SERVER_TEXT = [
  /\[[^\]\n]{0,80}$/,
  /\[(?:Card played|A reaction)[^\]\n]*$/,
  new RegExp(`\\[(?:${SERVER_TAGS})[^\\n]*$`),
  // A "[System]" line is known by the words after its tag, and goes only at
  // its end when those are the server's.
  /\[(?:System|engine)\][^\n]*$/,
  new RegExp(`[ \\t]*\\((?:[^()\\n]*?[\\s,])?${ID_KEY}=[^)\\n]*$`),
  new RegExp(`[ \\t]*\\b(?:for )?${ID_KEY}=[^\\s,;:)\\]]*$`),
];

export function partialServerTextStart(text: string): number {
  const starts = PARTIAL_SERVER_TEXT.map((pattern) => text.search(pattern)).filter((start) => start >= 0);
  // A word still arriving that may be the head of an id's key: "enemyI".
  const word = /\(?\b[A-Za-z]+$/.exec(text);
  if (word && ID_KEYS.some((key) => `${key}=`.startsWith(word[0].replace(/^\(/, "")))) {
    starts.push(word.index);
  }
  return starts.length ? Math.min(...starts) : -1;
}

// A third leak shape: a call's arguments written into the reply as a bare
// JSON object, with no tool name ('{"characterIds":[...],"prompt":"..."}'),
// alone or glued to the end of the prose (gpt-oss on vLLM, PR #53), or the
// whole call as '{"name":"...","arguments":{...}}' without the <tool_call>
// wrapper. Narration never carries JSON, so every object that parses is
// found: the salvage in src/lib/dm/rolls.ts decides which of them were calls,
// and stripToolText removes them all.
export type BareJsonObject = { start: number; end: number; value: Record<string, unknown> };

export function findBareJsonObjects(text: string): BareJsonObject[] {
  const found: BareJsonObject[] = [];
  const opener = /\{\s*"/g;
  for (let match = opener.exec(text); match; match = opener.exec(text)) {
    const end = balancedObjectEnd(text, match.index);
    if (end < 0) {
      continue;
    }
    try {
      const value = JSON.parse(text.slice(match.index, end)) as unknown;
      if (value && typeof value === "object" && !Array.isArray(value)) {
        found.push({ start: match.index, end, value: value as Record<string, unknown> });
        opener.lastIndex = end;
      }
    } catch {
      // Not JSON after all; look for the next opener inside it.
    }
  }
  return found;
}

// Where the object opening at `start` closes, skipping braces inside
// strings, or -1 when it never does.
function balancedObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (char === "\\") {
        index += 1;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
  }
  return -1;
}

// A call in control tokens, and any of its tokens left on their own, cut.
export function withoutTokenCalls(text: string): string {
  return cutSpans(text, findTokenCalls(text)).replace(new RegExp(TOKEN_CALL_REMAINS_SOURCE, "g"), "");
}

export function stripToolText(text: string): string {
  // The written calls go before the ids: "characterIds=[...]" on a line of
  // its own is an argument line, and cutting its id first leaves the "]".
  const cleaned = withoutIdArguments(
    withoutWrittenCalls(
      withoutServerLines(withoutTokenCalls(text)).replace(toolTextRegex(), "").replace(xmlToolCallRegex(), "").replace(fakeRollMarkerRegex(), ""),
    ),
  ).replace(/[ \t]{2,}/g, " ");
  const objects = findBareJsonObjects(cleaned);
  return objects.length ? cutSpans(cleaned, objects) : cleaned;
}

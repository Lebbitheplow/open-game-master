import { ARC_MARKER_STREAM_SOURCE, partialServerTextStart, SERVER_TEXT_STREAM_SOURCE, withoutIdArguments, withoutServerLines } from "./dm/tool-text.ts";
import { TOKEN_CALL_REMAINS_SOURCE } from "./dm/token-calls.ts";
import { partialWrittenCallStart, withoutWrittenCalls, writtenCallStart } from "./dm/written-calls.ts";

// What a model's reply says once everything that is not the story is out of
// it. A reasoning model served through a template that does not keep its
// thinking apart sends that thinking in the visible reply: inside tags
// (<think>, <reasoning>), or between the channel tokens gpt-oss writes
// (<|channel|>analysis ... <|channel|>final), which a broken template often
// mangles ("<|channel>thought", "<channel|>") or glues to the prose
// ("assistantfinalYou draw your blade."). Two readers share one vocabulary
// here: stripReasoningArtifacts for a whole reply, and
// createStreamingArtifactFilter for a reply still arriving.

// The vocabulary, as regular-expression sources. A token's pipes are optional
// on either side, since templates drop them.
// "antThinking": Qwen3.6-35B wrote one mid-sentence into a fight's last
// narration, and the table read "<antThinking> Wait, the fight ended. ..."
// (play test 2026-12-19).
const TAG_NAMES = "think|thinking|thought|reasoning|antthinking";
const HIDDEN_CHANNEL_NAMES = "analysis|commentary|thought|thinking";
const CONTROL_NAMES = "start|end|message|channel|return|constrain|call|im_start|im_end";
const token = (names: string) => `<\\|?(?:${names})\\|?>`;

const TAG_OPEN = `<(?:${TAG_NAMES})>`;
const TAG_CLOSE = `<\\/(?:${TAG_NAMES})>`;
const CHANNEL = token("channel");
const TURN_START = token("start|im_start");
const TO_FINAL_CHANNEL = `${CHANNEL}\\s*final\\s*(?:${token("message")})?`;
const TO_HIDDEN_CHANNEL = `${CHANNEL}\\s*(?:${HIDDEN_CHANNEL_NAMES})\\b`;
const GLUED_FINAL = "assistantfinal[:\\s]*";

const everywhere = (source: string) => new RegExp(source, "gi");
const first = (source: string) => new RegExp(source, "i");

const CLOSED_TAG_BLOCK = everywhere(`<(${TAG_NAMES})>[\\s\\S]*?<\\/\\1>`);
const ANY_TAG = everywhere(`<\\/?(?:${TAG_NAMES})>`);
const CONTROL_TOKEN = everywhere(token(CONTROL_NAMES));
// A hidden channel runs to the next channel, the next turn, or the end.
const HIDDEN_CHANNEL_RUN = everywhere(`${TO_HIDDEN_CHANNEL}[\\s\\S]*?(?=${CHANNEL}|<\\|start\\|>|$)`);
// A Harmony tool call begun in the visible reply (gpt-oss): the recipient
// "to=functions.request_player_input", with the format and message markers
// after it. Nothing of it is story; arguments after it are bare JSON, which
// the DM turn salvages or cuts (src/lib/dm/json-salvage.ts).
const HARMONY_RECIPIENT =
  /[ \t]*(?:\b(?:assistant)?commentary\s*)?\bto=functions\.[A-Za-z_][\w.-]*(?:\s*<\|?constrain\|?>\s*\w*|\s+json\b)?(?:\s*<\|?message\|?>)?/gi;

// Where the last match of a pattern ends in the text, or -1.
function lastEnd(text: string, source: string): number {
  let end = -1;
  for (const match of text.matchAll(everywhere(source))) {
    end = match.index + match[0].length;
  }
  return end;
}

// The text after the last match of a pattern, or all of it where none is.
function afterLast(text: string, source: string): string {
  const end = lastEnd(text, source);
  return end < 0 ? text : text.slice(end);
}

export function stripReasoningArtifacts(raw: string): string {
  let text = raw.replace(CLOSED_TAG_BLOCK, "");
  // Three ways a reply says "the story starts here", each taken at its last
  // use: a closing tag whose opener the template swallowed, the switch to
  // the final channel, and that switch glued into the prose.
  for (const startsStory of [TAG_CLOSE, TO_FINAL_CHANNEL, GLUED_FINAL]) {
    text = afterLast(text, startsStory);
  }
  for (const notStory of [HIDDEN_CHANNEL_RUN, HARMONY_RECIPIENT, CONTROL_TOKEN, ANY_TAG]) {
    text = text.replace(notStory, "");
  }
  const story = text.trim();
  if (story) {
    return story;
  }
  // Nothing was left: a thought channel that never ended was the whole
  // reply. Better its words than none, so only the markers go.
  return raw.replace(CONTROL_TOKEN, " ").replace(ANY_TAG, " ").replace(/\s{3,}/g, "\n\n").trim();
}

// The same reading for a reply still arriving. Reasoning opens with a tag or
// a hidden channel and ends with a closing tag or the final channel.
const REASONING_OPENS = `${TAG_OPEN}|${TO_HIDDEN_CHANNEL}`;
const REASONING_ENDS = `${TAG_CLOSE}|${TO_FINAL_CHANNEL}|${GLUED_FINAL}`;
// A channel or a turn starting inside reasoning ends it too, and is read
// again as visible text: it may open more reasoning, or come before prose.
const CHANNEL_OR_TURN = first(`${CHANNEL}|${TURN_START}`);
const AMBIGUOUS_UNTIL_NAMED = first(`^${token("channel|start|im_start")}$`);
// A marker cut from the visible text. An opening tag is not one of these:
// it opens reasoning (REASONING_OPENS), so no match is read two ways.
// A "[roll:...]" marker is the model imitating the ones the server places in
// finished narration (src/lib/dm/tool-text.ts withoutRollMarkers): it never
// reaches the draft either (issue #531), nor does a card's line or another
// line of the server's the model copied back, nor an id one carries (issue
// 900, src/lib/dm/tool-text.ts SERVER_TEXT_STREAM_SOURCE), nor the story
// arc's markers (issue 941, ARC_MARKER_STREAM_SOURCE).
// The longest "[roll:" marker body cut, and held back while its closing
// bracket is still arriving; past this it is prose that happens to open a
// bracket.
const ROLL_MARKER_BODY = 80;
const CUT_FROM_DRAFT = [
  TAG_CLOSE,
  TO_FINAL_CHANNEL,
  GLUED_FINAL,
  `${TURN_START}\\s*assistant\\b`,
  token(CONTROL_NAMES),
  `\\[roll:[^\\]\\n]{0,${ROLL_MARKER_BODY}}\\][ \\t]*`,
  SERVER_TEXT_STREAM_SOURCE,
  ARC_MARKER_STREAM_SOURCE,
  TOKEN_CALL_REMAINS_SOURCE,
].join("|");

// What the draft is sent of text the filter lets go at once: the markers cut,
// and a server's line or id that never ended before the stream did.
function cutStreamed(text: string): string {
  return withoutIdArguments(withoutWrittenCalls(withoutServerLines(text.replace(everywhere(CUT_FROM_DRAFT), ""))));
}

// A call cut from the draft takes the code fence opened on the line above it
// ("```json"), which would otherwise stay on screen with nothing under it.
const FENCE_ABOVE = /(?:^|\n)[ \t]*```[\w-]*[ \t]*\n[ \t]*$/;
function withFenceAbove(text: string, at: number): number {
  const fence = FENCE_ABOVE.exec(text.slice(0, at));
  return fence ? fence.index + (fence[0].startsWith("\n") ? 1 : 0) : at;
}

// Whether text stops inside a reasoning block it opened (a <think> or a
// thought channel with no end yet): what follows the opener is the model's
// reasoning, not story, even though the server left it in the reply.
export function endsInsideReasoning(text: string): boolean {
  const opened = lastEnd(text, REASONING_OPENS);
  return opened >= 0 && lastEnd(text, REASONING_ENDS) < opened;
}

// How much reasoning is kept while its end is awaited, so an end marker
// split between two chunks is still found.
const REASONING_TAIL = 48;
// A "<" this near the end with no ">" after it may be a marker's head.
const OPEN_ANGLE_REACH = 40;
// A channel or turn token says what it opens with the word after it. While
// that word may still be arriving (letters only, and fewer than this), the
// token is neither cut nor taken for reasoning.
const NAME_STILL_ARRIVING = 24;
const nameMayFollow = (rest: string) => rest.length < NAME_STILL_ARRIVING && /^\s*[a-zA-Z]*$/.test(rest);

// Where the text ends in the head of a word that has not finished arriving:
// the longest ending, of at least `least` characters, that the word begins
// with and `allowed` accepts. -1 when there is none.
function unfinishedWord(text: string, word: string, least: number, allowed: (start: number) => boolean = () => true): number {
  for (let size = Math.min(word.length, text.length); size >= least; size -= 1) {
    const start = text.length - size;
    if (word.startsWith(text.slice(start)) && allowed(start)) {
      return start;
    }
  }
  return -1;
}

// "[", "[r", "[ro" ... up to the whole marker short of its closing bracket.
const UNFINISHED_ROLL_MARKER = new RegExp(
  `\\[${[..."roll"].reduceRight((rest, letter) => `(?:${letter}${rest})?`, `(?::[^\\]\\n]{0,${ROLL_MARKER_BODY}})?`)}$`,
  "i",
);

// The ways the end of the text can be the start of a control token, each
// giving where that start is or -1. The first that finds one answers.
const UNFINISHED_TOKEN: Array<(text: string) => number> = [
  (text) => {
    const angle = text.lastIndexOf("<");
    return angle >= 0 && angle >= text.length - OPEN_ANGLE_REACH && !text.includes(">", angle) ? angle : -1;
  },
  // A "{" may open a bare JSON object whose first key is coming.
  (text) => text.search(/\{\s*$/),
  (text) => unfinishedWord(text, "assistantfinal", 1),
  // A Harmony recipient, which starts a word.
  (text) => unfinishedWord(text, "to=functions.", 2, (start) => start === 0 || /\W/.test(text[start - 1])),
];

function unfinishedTokenStart(text: string): number {
  for (const find of UNFINISHED_TOKEN) {
    const start = find(text);
    if (start >= 0) {
      return start;
    }
  }
  return -1;
}

// The earliest place the end of the text may be something that is cut once
// it has all arrived, or -1 when all of it can be shown.
function unfinishedStart(text: string, lineStart: boolean): number {
  const starts = [
    text.search(UNFINISHED_ROLL_MARKER),
    unfinishedTokenStart(text),
    partialServerTextStart(text),
    partialWrittenCallStart(text, lineStart),
  ].filter((start) => start >= 0);
  return starts.length ? Math.min(...starts) : -1;
}

// The streaming reader: push() takes each chunk as it arrives and returns the
// story text that can be shown now; flush() returns what was still held when
// the stream ended. Reasoning is never shown, markers are cut, and the end of
// the text is held back while it may be the head of a marker, so half of one
// never flashes on screen. It reads without the whole reply in hand, so the
// caller still cleans the finished text with stripReasoningArtifacts and
// puts the two in step.
export function createStreamingArtifactFilter() {
  // Text taken in and not yet shown, dropped or decided on.
  let held = "";
  let insideReasoning = false;
  let shownAnything = false;
  // Once a call or a JSON reply begins, nothing more is shown: the caller
  // delivers what it parses from the finished reply.
  let restIsForTheCaller = false;
  // Whether the text shown so far ends a line, so `held` opens one.
  let shownEndsLine = true;

  // One step through reasoning. True when the reasoning ended and the text
  // after it is ready to be read; false to wait for more.
  function leaveReasoning(): boolean {
    const end = held.match(first(REASONING_ENDS));
    const boundary = held.match(CHANNEL_OR_TURN);
    const endAt = end?.index ?? -1;
    const boundaryAt = boundary?.index ?? -1;
    if (end && (boundaryAt < 0 || endAt <= boundaryAt)) {
      held = held.slice(endAt + end[0].length);
      return true;
    }
    if (boundary) {
      const named = !nameMayFollow(held.slice(boundaryAt + boundary[0].length));
      held = held.slice(boundaryAt);
      return named;
    }
    held = held.slice(-REASONING_TAIL);
    return false;
  }

  return {
    push(chunk: string): string {
      held += chunk;
      let shown = "";
      const startedBefore = shownAnything;
      const lineStart = () => (shown ? shown.endsWith("\n") : shownEndsLine);
      const show = (upTo: number) => {
        shown += held.slice(0, upTo);
      };

      for (;;) {
        if (insideReasoning) {
          if (!leaveReasoning()) {
            break;
          }
          insideReasoning = false;
          continue;
        }

        // A reply that opens with "{" is the structured story format, which
        // cannot be read until it is whole.
        if (!startedBefore && /^\s*\{/.test(held)) {
          restIsForTheCaller = true;
        }
        if (restIsForTheCaller) {
          break;
        }
        // Tool arguments glued to the prose as bare JSON, or a Harmony call
        // naming its tool ("to=functions.request_roll"), are salvaged or cut
        // once the call completes (src/lib/dm/json-salvage.ts); the prose
        // before them streams, the call and anything after it wait. So with
        // a call an agent program wrote out as an invoke tag (issue 794),
        // known by its name attribute as stripToolText knows it: a "name"
        // with no "=" is prose, and holding it would stall the draft. So with
        // a call written as a function or as argument lines (issue 1025), or in
        // the model's control tokens (issue 1581).
        const callStarts = [
          held.search(/\{\s*"|\bto=functions\.|<\|tool_call>|<(?:[\w-]+:)?(?:invoke\s+name\s*=|function_calls\b)/i),
          writtenCallStart(held, lineStart()),
        ].filter((start) => start >= 0);
        const callAt = callStarts.length ? withFenceAbove(held, Math.min(...callStarts)) : -1;
        if (callAt >= 0 && !first(REASONING_OPENS).test(held.slice(0, callAt))) {
          shown += cutStreamed(held.slice(0, callAt));
          held = "";
          restIsForTheCaller = true;
          break;
        }

        const opens = held.match(first(REASONING_OPENS));
        const cut = held.match(first(CUT_FROM_DRAFT));
        const opensAt = opens?.index ?? -1;
        // A match inside text still held is not one yet: an id inside a card
        // line whose bracket has not closed would go, and the line's head
        // stream ahead of it.
        const unfinishedAt = unfinishedStart(held, lineStart());
        const cutAt = cut && !(unfinishedAt >= 0 && cut.index! >= unfinishedAt) ? cut.index! : -1;

        if (opens && (cutAt < 0 || opensAt <= cutAt)) {
          show(opensAt);
          held = held.slice(opensAt + opens[0].length);
          insideReasoning = true;
          continue;
        }
        if (cut && cutAt >= 0) {
          show(cutAt);
          const after = cutAt + cut[0].length;
          if (AMBIGUOUS_UNTIL_NAMED.test(cut[0]) && nameMayFollow(held.slice(after))) {
            held = held.slice(cutAt);
            break;
          }
          held = held.slice(after);
          continue;
        }

        const keepFrom = unfinishedStart(held, lineStart());
        show(keepFrom >= 0 ? keepFrom : held.length);
        held = keepFrom >= 0 ? held.slice(keepFrom) : "";
        break;
      }

      if (shown) {
        shownAnything = true;
        shownEndsLine = shown.endsWith("\n");
      }
      return shown;
    },

    flush(): string {
      const rest = insideReasoning || restIsForTheCaller ? "" : cutStreamed(held);
      held = "";
      insideReasoning = false;
      if (rest) {
        shownAnything = true;
      }
      return rest;
    },
  };
}

// The older structured reply: one JSON object carrying the story under
// "storyText" (or "story_text") beside a picture request nothing reads any
// more. Throws when the object does not parse, or when that picture request
// holds a prompt or a reason that is not text, as such a reply always has:
// the caller then shows the text as it was written.
function structuredStoryText(reply: string): string {
  const from = reply.indexOf("{");
  const to = reply.lastIndexOf("}");
  if (from < 0 || to <= from) {
    return reply;
  }
  const parsed = JSON.parse(reply.slice(from, to + 1)) as { storyText?: unknown; story_text?: unknown; image?: unknown };
  const picture = parsed.image;
  if (picture && typeof picture === "object") {
    const { prompt, reason } = picture as { prompt?: unknown; reason?: unknown };
    for (const words of [prompt, reason]) {
      if (words != null && typeof words !== "string") {
        throw new TypeError("not a story reply");
      }
    }
  }
  return String(parsed.storyText || parsed.story_text || "").trim();
}

// A reply's visible text, reasoning stripped, without extractStoryText's
// reading of a reply that opens with "{" as the structured story format: the
// DM turn loop salvages bare JSON tool arguments from it first
// (src/lib/dm/json-salvage.ts).
export function extractReplyText(raw: unknown): string {
  return typeof raw === "string" ? stripReasoningArtifacts(raw.trim()) : extractStoryText(raw);
}

// The story in a reply's content, whichever way the backend sent it: a
// string, or a list of parts whose text is joined. Anything else has none.
export function extractStoryText(raw: unknown): string {
  if (Array.isArray(raw)) {
    const texts = raw.map((part) => {
      if (typeof part === "string") {
        return part;
      }
      const text = part && typeof part === "object" ? (part as { text?: unknown }).text : undefined;
      return typeof text === "string" ? text : "";
    });
    return stripReasoningArtifacts(texts.join("").trim());
  }
  if (typeof raw !== "string") {
    return "";
  }
  const reply = stripReasoningArtifacts(raw.trim());
  if (!reply.startsWith("{")) {
    return reply;
  }
  try {
    return structuredStoryText(reply);
  } catch {
    return reply;
  }
}

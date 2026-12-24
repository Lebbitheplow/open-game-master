// A call written in the model's own control tokens (issue 1581):
//   <|tool_call>call:modify_gold{characterId:<|"|>...<|"|>,delta:3}<tool_call|>
// It is the format Gemma's chat template teaches, as <tool_call> is Qwen's.
// The server normally reads it into structured calls; when it misses one, or
// the call goes out with its tools closed (tool_choice "none"), the tokens
// arrive as the reply's text. Dependency-free, like tool-text.ts, which cuts
// them from everything the table reads; rolls.ts salvageXmlToolCalls runs them.

const QUOTE = '<|"|>';
const OPEN = "<|tool_call>";
const CLOSE = "<tool_call|>";
const HEAD = /<\|tool_call>\s*(?:call:)?\s*([\w.-]+)\s*(?=\{)/y;

// `args` is null when the call was cut short or holds what no call is
// written as: its text still goes, and it is not one to act on.
export type TokenCall = { start: number; end: number; tool: string; args: Record<string, unknown> | null };

class NotACall extends Error {}

// Reads one value from `at`: a string between quote tokens (or plain quotes),
// a list, an object with bare keys, or a bare word.
function readArguments(text: string, from: number): { args: Record<string, unknown>; end: number } {
  let at = from;
  const space = () => {
    while (/\s/.test(text[at] ?? "")) {
      at += 1;
    }
  };
  const take = (mark: string) => {
    space();
    if (!text.startsWith(mark, at)) {
      return false;
    }
    at += mark.length;
    return true;
  };
  const match = (pattern: RegExp) => {
    space();
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (!found) {
      throw new NotACall();
    }
    at = pattern.lastIndex;
    return found[0];
  };
  const quoted = (): string | null => {
    if (take(QUOTE)) {
      const end = text.indexOf(QUOTE, at);
      if (end < 0) {
        throw new NotACall();
      }
      const value = text.slice(at, end);
      at = end + QUOTE.length;
      return value;
    }
    if (text[at] !== '"') {
      return null;
    }
    try {
      return JSON.parse(match(/"(?:[^"\\]|\\.)*"/y)) as string;
    } catch {
      throw new NotACall();
    }
  };
  const value = (): unknown => {
    const words = quoted();
    if (words !== null) {
      return words;
    }
    if (take("{")) {
      return object();
    }
    if (take("[")) {
      const items: unknown[] = [];
      while (!take("]")) {
        items.push(value());
        if (!take(",") && text[at] !== "]") {
          throw new NotACall();
        }
      }
      return items;
    }
    // A number, true, false or null, or a word whose quotes were left off.
    const bare = match(/[^,{}[\]<>"]+/y).trim();
    try {
      return JSON.parse(bare);
    } catch {
      return bare;
    }
  };
  const object = (): Record<string, unknown> => {
    const entries: Array<[string, unknown]> = [];
    while (!take("}")) {
      const key = quoted() ?? match(/[\w$.-]+/y);
      if (!take(":")) {
        throw new NotACall();
      }
      entries.push([key, value()]);
      if (!take(",") && text[at] !== "}") {
        throw new NotACall();
      }
    }
    return Object.fromEntries(entries);
  };
  if (!take("{")) {
    throw new NotACall();
  }
  return { args: object(), end: at };
}

export function findTokenCalls(text: string): TokenCall[] {
  const found: TokenCall[] = [];
  for (let start = text.indexOf(OPEN); start >= 0; start = text.indexOf(OPEN, found[found.length - 1].end)) {
    HEAD.lastIndex = start;
    const tool = HEAD.exec(text)?.[1] ?? "";
    let args: TokenCall["args"] = null;
    let read = start + OPEN.length;
    if (tool) {
      try {
        ({ args, end: read } = readArguments(text, HEAD.lastIndex));
      } catch (error) {
        // A list nested past the stack's depth is a loop, not a call.
        if (!(error instanceof NotACall) && !(error instanceof RangeError)) {
          throw error;
        }
      }
    }
    const next = text.indexOf(OPEN, read);
    const close = text.indexOf(CLOSE, read);
    const closed = close >= 0 && (next < 0 || close < next);
    // A whole call with its closing token left off ends at its brace. One cut
    // short runs to the next call or the end: nothing after it is story.
    const end =
      args && !(closed && !/[^\s}\]]/.test(text.slice(read, close)))
        ? read
        : closed
          ? close + CLOSE.length
          : next >= 0
            ? next
            : text.length;
    found.push({ start, end, tool, args });
  }
  return found;
}

// The tokens left where the call around them was cut some other way: a
// passage stored before issue 1581 was fixed ends on '<|"|>}<tool_call|>'.
export const TOKEN_CALL_REMAINS_SOURCE = `(?:<\\|"\\|>)?[\\s}\\]]{0,20}<tool_call\\|>|<\\|"\\|>|<\\|tool_[a-z]*$`;

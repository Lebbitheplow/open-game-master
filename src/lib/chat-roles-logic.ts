// Some chat templates take the conversation after the system message only as
// user and assistant in turn (Mistral's, Gemma 3's), and llama-server answers
// anything else with the template's exception as a 500. The DM's prompt sends
// two user messages in a row whenever it can: the game state and then the
// player's line (src/lib/dm/prompt.ts stateAfterRules), or a table note and
// then the player's line. Such a model is sent those as one message, which
// keeps the message boundary a prompt cache needs right after the rules.
//
// Dependency-free so scripts/test-model-calls.mjs can import it directly.

type RoleMessage = { role: string; content?: unknown; tool_calls?: unknown };

export function rolesMustAlternate(errorText: string): boolean {
  return /roles must alternate/i.test(errorText);
}

// Neighbouring user messages, and neighbouring assistant messages that carry
// no tool calls, joined into one. Tool calls and their results stay as sent.
export function withAlternatingRoles<T extends RoleMessage>(messages: readonly T[]): T[] {
  const joined: T[] = [];
  for (const message of messages) {
    const last = joined.at(-1);
    const joinable =
      last !== undefined &&
      last.role === message.role &&
      (message.role === "user" || message.role === "assistant") &&
      !last.tool_calls &&
      !message.tool_calls &&
      typeof last.content === "string" &&
      typeof message.content === "string";
    if (joinable) {
      joined[joined.length - 1] = { ...last, content: `${last.content}\n\n${message.content}` };
    } else {
      joined.push(message);
    }
  }
  return joined;
}

// A call's arguments as a backend can read them back from the history. One
// the model wrote that is no JSON object already failed on its own, and the
// turn echoes it beside its error; echoed as written, it sank every request
// after it. Qwen3.6-35B looped "endTurn":false some hundreds of times inside
// one call until the reply cap cut it, and llama-server, which reads each
// call of the history back as JSON for a template that takes arguments as an
// object (common/chat.cpp func_args_not_string), answered 500 "Failed to
// parse tool call arguments as JSON" to the turn's next call and to its
// Retry, since the stored conversation held the same text (play-test
// 2026-12-18). Asking again cannot help: the fault is in what is sent. Such
// a call goes back with no arguments, as Ollama is sent it
// (model-client.ts ollamaToolCalls), which also keeps a loop's thousands of
// tokens out of the window.
export function readableCallArguments(text: string): string {
  try {
    const read: unknown = JSON.parse(text || "{}");
    return read !== null && typeof read === "object" && !Array.isArray(read) ? text || "{}" : "{}";
  } catch {
    return "{}";
  }
}

// The messages with every call's arguments readable (readableCallArguments).
// A message that needs no change is the one sent, so a conversation with no
// such call is handed back as it came.
export function withReadableCalls<T extends RoleMessage>(messages: readonly T[]): T[] {
  return messages.map((message) => {
    if (!Array.isArray(message.tool_calls)) {
      return message;
    }
    let changed = false;
    const calls = (message.tool_calls as unknown[]).map((call) => {
      const fn = (call as { function?: { arguments?: unknown } } | null)?.function;
      if (!fn || typeof fn.arguments !== "string") {
        return call;
      }
      const readable = readableCallArguments(fn.arguments);
      if (readable === fn.arguments) {
        return call;
      }
      changed = true;
      return { ...(call as object), function: { ...fn, arguments: readable } };
    });
    return changed ? { ...message, tool_calls: calls } : message;
  });
}

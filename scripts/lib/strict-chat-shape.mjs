// What a strict Chat Completions backend refuses in a request's messages
// (OpenAI itself, and Anthropic behind a proxy such as LiteLLM): a tool
// message that names no call, one that answers a call the assistant message
// before it did not make, a call answered twice, and a call left unanswered
// when the next message is not a tool's. A permissive backend (llama.cpp)
// takes all of these, so a turn that sends one works at a local table and
// halts with a 400 at a strict one (issue 1417).
//
// The fake model (enforce-narrator.mjs) holds every request to this, so any
// suite that drives a turn fails on a shape only a strict backend would
// refuse.

// The faults in `messages`, in plain words, or none.
export function chatShapeErrors(messages) {
  const errors = [];
  // The calls of the assistant message whose answers are being read, by id,
  // each true once answered. Null outside such a run.
  let open = null;
  const closeRun = (at) => {
    if (!open) {
      return;
    }
    const unanswered = [...open].filter(([, answered]) => !answered).map(([id]) => id);
    if (unanswered.length) {
      errors.push(`message ${at}: the call${unanswered.length === 1 ? "" : "s"} ${unanswered.join(", ")} had no tool answer before it`);
    }
    open = null;
  };
  for (const [at, message] of (messages ?? []).entries()) {
    if (message?.role === "tool") {
      const id = message.tool_call_id;
      if (typeof id !== "string" || !id) {
        errors.push(`message ${at}: a tool message with no tool_call_id`);
      } else if (!open) {
        errors.push(`message ${at}: the tool answer ${id} follows no assistant message with tool_calls`);
      } else if (!open.has(id)) {
        errors.push(`message ${at}: the tool answer ${id} answers no call of the assistant message before it`);
      } else if (open.get(id)) {
        errors.push(`message ${at}: the call ${id} is answered twice`);
      } else {
        open.set(id, true);
      }
      continue;
    }
    closeRun(at);
    if (message?.role === "assistant" && Array.isArray(message.tool_calls) && message.tool_calls.length) {
      open = new Map();
      for (const call of message.tool_calls) {
        if (typeof call?.id !== "string" || !call.id) {
          errors.push(`message ${at}: a tool call with no id`);
        } else {
          open.set(call.id, false);
        }
      }
    }
  }
  closeRun((messages ?? []).length);
  return errors;
}

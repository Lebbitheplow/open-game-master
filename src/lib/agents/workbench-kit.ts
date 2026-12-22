// What every connected-agent tool is made of (src/lib/agents/workbench.ts
// lists them; src/lib/agents/authoring-tools.ts adds the workshop's): the
// tool's shape and the small helpers that build its route call. Kept apart
// so a module of tools can be written beside workbench.ts without importing
// it, which imports them.

import type { AgentScope, ConnectionGrant } from "@/lib/agents/grants";

export const ID = /^[A-Za-z0-9_-]{1,64}$/;

export type Args = Record<string, unknown>;

type ToolMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | ((args: Args) => "GET" | "POST" | "PUT" | "PATCH" | "DELETE");

export type WorkbenchTool = {
  name: string;
  scope: AgentScope;
  description: string;
  properties: Record<string, unknown>;
  required?: string[];
  // Extra body fields are passed through to the route, which validates them.
  open?: boolean;
  // A function here lets one tool cover related verbs (create/patch/delete).
  method: ToolMethod;
  path: (args: Args) => string;
  body?: (args: Args, grant: ConnectionGrant) => unknown;
  // Guard evaluated before the call, e.g. an explicit confirm.
  check?: (args: Args) => string | null;
  // A guard that needs to know who is calling (the workshop is theirs).
  guard?: (grant: ConnectionGrant, args: Args) => string | null;
  // Reshapes a successful answer for an agent, under the result cap
  // (src/lib/agents/agent-results.ts). Others are only bounded.
  shape?: (text: string, args: Args) => string;
  // Reshapes a refusal (an answer of 400 or more) into the retry-or-refused
  // words the agent acts on (src/lib/dm/tool-errors.ts). Others keep
  // "HTTP status: body".
  refusal?: (status: number, text: string, args: Args) => string;
  // Takes a requestId: a retry under it returns the first answer instead of
  // running the write again (src/lib/agents/call-receipts.ts).
  receipt?: boolean;
};

export function pick(args: Args, keys: string[]): Args {
  const out: Args = {};
  for (const key of keys) {
    if (args[key] !== undefined) {
      out[key] = args[key];
    }
  }
  return out;
}

export function without(args: Args, keys: string[]): Args {
  const out: Args = { ...args };
  for (const key of keys) {
    delete out[key];
  }
  return out;
}

export function seg(value: unknown): string {
  const text = String(value ?? "");
  if (!ID.test(text)) {
    throw new Error("That id is not valid.");
  }
  return encodeURIComponent(text);
}

// A connected GM agent's retry key (issue 1462), on the writes that roll,
// change the table or post.
export const requestIdProp = {
  requestId: {
    type: "string",
    maxLength: 100,
    description: "Your own id for this call (letters, digits, _ - . :). Sent again after a lost reply, the same requestId with the same call returns the first answer and does not run it twice. A new call takes a new requestId.",
  },
};

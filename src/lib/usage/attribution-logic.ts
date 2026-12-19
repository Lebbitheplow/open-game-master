import { createHmac } from "node:crypto";
import type { EndpointKind } from "@/lib/dm/sampling-logic";
import type { UsageScope } from "@/lib/usage/scope";

// Who a text call is for, told to the backend so a proxy in front of it
// (LiteLLM, a gateway, OpenRouter's activity page) can put the real cost on
// each account and campaign (issue #1412). The usage ledger counts tokens,
// but the dollars live where the cache hits are counted: a narration turn
// of ~80k input tokens costs about five times more uncached, so tokens
// times list prices cannot say who spent what, and a proxy that sees no
// account cannot either.
//
// The ids never leave the server as they are: each is an HMAC keyed by the
// database key, so the backend sees a stable label it cannot turn back into
// an account, and two servers never share a label. An admin who wants a
// name for a label computes the same HMAC from the account's id.
//
// "user" is the OpenAI-compatible field for this: LiteLLM keeps it as the
// end user and reports spend per end user, OpenRouter shows it per user,
// and llama.cpp, vLLM and the like ignore it. OpenAI's own API is told
// nothing: it routes a request to a prompt cache by "user" as well as by
// the prompt's start, so a table whose players take turns would scatter
// one campaign's long prompt over as many caches as it has players and
// pay full price at every change of hands, and OpenAI's dashboard splits
// spend by key, never by this field. "metadata" carries the campaign and
// the task to a proxy, both as plain keys and as "key:value" tags: LiteLLM
// records and totals spend by metadata.tags but drops other metadata keys
// from its spend logs, so without the tags the campaign never reaches its
// reports. OpenRouter gives metadata a meaning of its own, so it goes only
// to servers OGM does not know by name. A strict host refuses either field
// and the unsupported-parameter retry drops it (DROPPABLE_PARAMS), outside
// the cap on drops: the labels must never cost a host a field it needs.

// The body fields this module adds, for the retry in model-client.ts.
export const ATTRIBUTION_PARAMS: ReadonlySet<string> = new Set(["user", "metadata"]);

export type AttributionMetadata = {
  campaign?: string;
  task?: string;
  tags?: string[];
};

export type AttributionFields = {
  user?: string;
  metadata?: AttributionMetadata;
};

const LABEL_CHARS = 24;

export function attributionLabel(kind: "user" | "campaign", id: string, key: string): string {
  const digest = createHmac("sha256", key).update(`odm-usage-attribution\n${kind}\n${id}`).digest("hex");
  return `${kind === "user" ? "u" : "c"}_${digest.slice(0, LABEL_CHARS)}`;
}

export function attributionFields(input: {
  scope: UsageScope;
  key: string;
  endpointKind: EndpointKind;
  task?: string;
}): AttributionFields {
  const key = input.key.trim();
  // No database key: no label could be kept secret, so nothing is sent and
  // the request is what it always was. OpenAI's own API, for the cache
  // routing above.
  if (!key || input.endpointKind === "openai") {
    return {};
  }
  const fields: AttributionFields = {};
  if (input.scope.userId) {
    fields.user = attributionLabel("user", input.scope.userId, key);
  }
  if (input.endpointKind === "local") {
    const metadata: AttributionMetadata = {};
    const tags: string[] = [];
    if (input.scope.campaignId) {
      metadata.campaign = attributionLabel("campaign", input.scope.campaignId, key);
      tags.push(`campaign:${metadata.campaign}`);
    }
    if (input.task) {
      metadata.task = input.task.slice(0, 40);
      tags.push(`task:${metadata.task}`);
    }
    if (tags.length) {
      fields.metadata = { ...metadata, tags };
    }
  }
  return fields;
}

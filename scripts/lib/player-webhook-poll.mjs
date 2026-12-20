// Outbound player polling uses authenticated MCP, not the secret poll URL.
const DECISIONS = ["turn_started", "roll_requested", "response_requested", "level_up_available", "offer_received", "whisper_received"];
const ID = /^[A-Za-z0-9:_-]{1,240}$/;
const isId = (value) => typeof value === "string" && ID.test(value);

export function selectPollSubscription(subscriptions, config) {
  const matches = subscriptions.filter((item) => item.delivery === "poll" && item.campaignId === config.campaignId && item.characterId === config.characterId);
  return matches.length === 1 && isId(matches[0].id)
    ? { id: matches[0].id, campaignId: config.campaignId, characterId: config.characterId, delivery: "poll" }
    : null;
}

export function pollPlayerEvents(state, subscription, now = Date.now()) {
  if (!state || state.campaignId !== subscription.campaignId || !isId(state.characterId) || !Number.isSafeInteger(state.seq) || state.seq < 0 ||
      !Array.isArray(state.opportunities) || typeof state.lifecycle !== "string" || typeof state.busy !== "boolean") {
    throw new Error("Invalid player opportunity status.");
  }
  // Unlike a pushed subscription, a polled companion will not follow a
  // different hero in this mode. Re-pair explicitly to keep player consent.
  if (state.characterId !== subscription.characterId || state.lifecycle !== "active") return [];
  return state.opportunities.filter((o) => {
    if (!o || !isId(o.opportunityId) || !DECISIONS.includes(o.type)) return false;
    if (o.type === "turn_started" && !["act", "finish"].includes(o.phase)) return false;
    if (o.type === "roll_requested" && !isId(o.pendingRollId)) return false;
    if (o.type === "offer_received" && !isId(o.proposalId)) return false;
    if (o.type === "level_up_available" && !(Number.isInteger(o.level) && o.level >= 2 && o.level <= 20)) return false;
    return true;
  }).map((o) => ({
    version: 1, subscriptionId: subscription.id, campaignId: state.campaignId, characterId: state.characterId, seq: state.seq,
    occurredAt: new Date(now).toISOString(), opportunityId: o.opportunityId, type: o.type,
    ...(o.type === "turn_started" ? { phase: o.phase } : {}),
    ...(o.type === "roll_requested" ? { pendingRollId: o.pendingRollId } : {}),
    ...(o.type === "offer_received" ? { proposalId: o.proposalId } : {}),
    ...(o.type === "level_up_available" ? { level: o.level } : {}),
  }));
}

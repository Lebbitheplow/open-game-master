// The claims reader's calls (src/lib/dm/claims.ts) answered apart from a
// suite's scripted replies, so a fake model that counts a turn's calls never
// counts these, and a scripted reply is never spent on one.
export const READER_PROMPT_START = "You read one passage of a tabletop RPG game master's narration";

export function isReaderRequest(body) {
  return String(body.messages?.[0]?.content ?? "").startsWith(READER_PROMPT_START);
}

// The read of an exchange for things and money changing hands
// (src/lib/dm/item-claims.ts readItemMoves): it rides the claims reader's
// system prompt, so it is a reader request too, and its message says which.
// A fake model that scripts the claims reader's answers tells the two apart
// with this, so neither read spends the other's.
export function isItemRead(body) {
  return isReaderRequest(body) && String(body.messages?.[1]?.content ?? "").startsWith("Ask: item\n");
}

// The second look at one gain, one payment or one carried thing given or
// lost that the item read found
// (src/lib/dm/item-claims.ts standingClaims): it rides the same system
// prompt, and its message opens with its own job.
export function isItemLook(body) {
  const asked = String(body.messages?.[1]?.content ?? "");
  return isReaderRequest(body) && (asked.startsWith("Ask: taken\n") || asked.startsWith("Ask: paid\n") || asked.startsWith("Ask: parted\n"));
}

// One non-streamed reply to a second look: the hand-off stands unless the
// test says it does not.
export function answerItemLook(res, stands = true) {
  // Anything but true or false is sent as written: an answer that is neither.
  const answer = stands === true ? "yes" : stands === false ? "no" : String(stands);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ has: answer, paid: answer, parted: answer }) } }] }));
}

// One non-streamed reply carrying `claims` (none by default).
export function answerReader(res, claims = []) {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ claims }) } }],
    }),
  );
}

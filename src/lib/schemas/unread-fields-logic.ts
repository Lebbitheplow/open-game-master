// The fields of a request nothing read (pure). A zod object drops what it does
// not know, so a sheet correction sent as {"hp": 12} was answered 200 with the
// sheet as it stood, and whoever sent it believed the hit points were set
// (arc run 2026-12-28, #38). A request with nothing in it the door knows is
// refused by name; one that also held real fields is carried out and the rest
// is named beside the answer, so an older app that sends a field of its own
// keeps working.

export function unreadFields(body: unknown, known: Iterable<string>): string[] {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return [];
  }
  const read = new Set(known);
  return Object.entries(body).flatMap(([field, value]) => (value === undefined || read.has(field) ? [] : [field]));
}

// What an answer carries for them: nothing when every field was read.
export function ignoredField(fields: readonly string[]): { ignored?: string[] } {
  return fields.length ? { ignored: [...fields] } : {};
}

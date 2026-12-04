export type CharacterLoadFailure = "network" | "server" | "signed-out" | "not-found";
export type CharacterLoad<T> = { character: T } | { error: CharacterLoadFailure };

// A 404 also conceals another player's character; the route deliberately
// does not reveal whether such a character exists. The route answers 401
// when no one is signed in (an expired session).
export async function loadCharacter<T>(id: string, signal?: AbortSignal): Promise<CharacterLoad<T>> {
  const answer = await loadCharacterAnswer<{ character: T }>(id, signal);
  return "error" in answer ? answer : { character: answer.data.character };
}

// The route's whole answer (the sheet page also reads its events and the
// classes and species the character's rules come from), told apart the same
// way.
export async function loadCharacterAnswer<T extends { character: unknown }>(id: string, signal?: AbortSignal): Promise<{ data: T } | { error: CharacterLoadFailure }> {
  let response: Response;
  try {
    response = await fetch(`/api/characters/${encodeURIComponent(id)}`, { signal });
  } catch {
    return { error: "network" };
  }
  if (response.status === 401 || response.status === 403) return { error: "signed-out" };
  if (response.status === 404) return { error: "not-found" };
  if (!response.ok) return { error: "server" };
  try {
    const data = await response.json();
    if (!data?.character || typeof data.character !== "object") return { error: "server" };
    return { data: data as T };
  } catch {
    return { error: "server" };
  }
}

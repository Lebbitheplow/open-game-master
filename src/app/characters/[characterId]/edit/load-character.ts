export type CharacterLoadFailure = "network" | "server" | "signed-out" | "not-found";
export type CharacterLoad<T> = { character: T } | { error: CharacterLoadFailure };

// A 404 also conceals another player's character; the route deliberately
// does not reveal whether such a character exists. The route answers 401
// when no one is signed in (an expired session).
export async function loadCharacter<T>(id: string, signal?: AbortSignal): Promise<CharacterLoad<T>> {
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
    return { character: data.character as T };
  } catch {
    return { error: "server" };
  }
}

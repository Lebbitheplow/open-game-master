export type MeLoadFailure = "network" | "server";
export type MeLoad<T> = { user: T | null } | { error: MeLoadFailure };

// Who is signed in. /api/auth/me always answers 200, with the account or
// `user: null` for a visitor, so only that answer says "signed out". A
// request that dies on the way, a proxy's 502 while the server restarts or a
// body that is not the route's JSON says nothing about the session: the
// pages that gate on the account show "could not reach the server" with Try
// again for those, where they drew the sign-in door or "Admins only." to
// somebody who was signed in all along.
export async function loadMe<T>(signal?: AbortSignal): Promise<MeLoad<T>> {
  let response: Response;
  try {
    response = await fetch("/api/auth/me", { signal });
  } catch {
    return { error: "network" };
  }
  if (!response.ok) {
    return { error: "server" };
  }
  try {
    const data = (await response.json()) as { user?: T | null } | null;
    if (!data || typeof data !== "object" || !("user" in data)) {
      return { error: "server" };
    }
    return { user: data.user ?? null };
  } catch {
    return { error: "server" };
  }
}

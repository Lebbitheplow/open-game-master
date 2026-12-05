// The character builder as a view of the campaign page, ?view=character
// (issue 1186). It was a route of its own, /campaigns/<id>/character, and
// going there unmounted the campaign page and the table's voice call with it.
// As a view in the address, like the prep view, the page stays mounted: the
// call, the stream and the table's state carry on while a player builds, and
// a reload or the browser's back keeps the builder open. The old address
// still works and forwards here.

// join = first character; edit = rebuild the current one in place;
// replace = switch to another or a brand-new one.
export type CharacterFlow = "join" | "edit" | "replace";

export type CharacterView = {
  flow: CharacterFlow;
  // Straight to the builder rather than the hero chooser ("Build your own").
  startNew: boolean;
};

type QueryReader = { get(name: string): string | null };

function flowOf(mode: string | null | undefined): CharacterFlow {
  return mode === "edit" || mode === "replace" ? mode : "join";
}

// Where a door to the builder goes. Anything but the two known modes and the
// one known start is dropped, so the address only ever says what the view reads.
export function characterViewHref(
  campaignId: string,
  options: { mode?: string | null; start?: string | null } = {},
): string {
  const query = new URLSearchParams({ view: "character" });
  const flow = flowOf(options.mode);
  if (flow !== "join") query.set("mode", flow);
  if (options.start === "new") query.set("start", "new");
  return `/campaigns/${encodeURIComponent(campaignId)}?${query.toString()}`;
}

// The builder view the address asks for, or null when it asks for none.
export function characterViewFrom(query: QueryReader): CharacterView | null {
  if (query.get("view") !== "character") return null;
  return { flow: flowOf(query.get("mode")), startNew: query.get("start") === "new" };
}

// The old route's address, forwarded to the view with the same mode and start.
export function forwardedCharacterHref(campaignId: string, query: QueryReader): string {
  return characterViewHref(campaignId, { mode: query.get("mode"), start: query.get("start") });
}

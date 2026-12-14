export type RulebookArrival = { page: string; at: string };

// Native routes keep a page mounted when only its query changes. Follow
// those external arrivals, while a web reader's own address updates keep
// its original snapshot and never restart a turning leaf.
export function rulebookArrival(
  previous: RulebookArrival | null,
  query: URLSearchParams,
  followsQuery: boolean,
): RulebookArrival {
  if (previous && !followsQuery) return previous;
  const page = query.get("page") ?? "";
  const at = query.get("at") ?? "";
  return previous?.page === page && previous.at === at ? previous : { page, at };
}

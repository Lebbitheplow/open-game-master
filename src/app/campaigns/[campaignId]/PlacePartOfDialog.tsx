"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { Dialog } from "@/components/ui/Dialog";
import type { PlaceRef, PlaceRow, PlaceTree } from "@/lib/overworld/places";
import { PanelError } from "./PanelKit";

// The overworld route's answer to a filing: the realm's places as the region
// map reads them, which the region map takes in at once (a workshop has no
// table stream to tell it).
type Filed = { error?: string; locations?: Array<{ id: string; parentName?: string | null }> };

// Where an area belongs (issue 548): part of another place, which it then
// shares a dot with on the region map, or a place of its own. Opened from
// the area's menu in the Map tab's area list, and from a dot on the region
// map, at the table and in the workshop. The places are offered as the list
// shows them, nested, less the area itself and its own parts, which would
// make a loop. A table hears the change through location_updated, so the
// list and the map follow without a reload; the region map also takes the
// answer through onFiled.
export function PlacePartOfDialog<T extends PlaceRef & { realmId?: string | null }>({
  campaignId,
  place,
  parentId,
  rows,
  tree,
  realmId,
  onFiled,
  open,
  onOpenChange,
}: {
  campaignId: string;
  place: T;
  parentId: string | null;
  rows: Array<PlaceRow<T>>;
  tree: PlaceTree;
  // The realm whose region map asked (issue 1352), so the answer is that
  // map; undefined files it from the area list, or on a host before realms.
  realmId?: string;
  onFiled?: (answer: Filed) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function fileUnder(parentName: string) {
    setBusy(true);
    setError("");
    try {
      const body = { parent: { locationId: place.id, parentName } };
      const response = await fetch(`/api/campaigns/${campaignId}/overworld`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(realmId === undefined ? body : { realmId, ...body }),
      });
      const data = (await response.json().catch(() => ({}))) as Filed;
      if (!response.ok) {
        setError(data.error ?? t("Could not file it there."));
        return;
      }
      // A host from before places had parents answers this without filing
      // anything (an app newer than its server): its places carry no
      // parentName, so say so rather than close as if it worked.
      const answered = data.locations?.find((location) => location.id === place.id);
      if (answered && !("parentName" in answered)) {
        setError(t("This server is too old to file places. Updating it adds this."));
        return;
      }
      onFiled?.(data);
      onOpenChange(false);
    } catch {
      setError(t("Could not reach the server.", { context: "table.ask.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  const inside = new Set(tree.descendantsOf(place.id));
  // Only places in the same realm (issue 1352): a room cannot be part of a
  // town across the sea, and the server refuses it.
  const realm = place.realmId ?? "";
  const choices = [
    { id: "", label: t("Its own place on the region map"), depth: 0, name: "" },
    ...rows
      .filter(({ location }) => location.id !== place.id && !inside.has(location.id) && (location.realmId ?? "") === realm)
      .map(({ location, depth, label }) => ({ id: location.id, label, depth, name: location.name })),
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setError("");
        onOpenChange(next);
      }}
      title={t("Where is {name}?", { name: place.name })}
    >
      <p className="mb-2 text-xs leading-5 text-stone-400">
        {t("A part of a bigger place (a vault's entrance, a village's hall) shares that place's dot on the region map and is listed under it among the charted areas.")}
      </p>
      <div role="radiogroup" aria-label={t("Where {name} belongs", { name: place.name })} className="space-y-1" data-testid="place-part-of">
        {choices.map((choice) => {
          const chosen = choice.id ? parentId === choice.id : !parentId;
          return (
            <div key={choice.id || "own"} style={choice.depth ? { marginLeft: `${choice.depth * 0.75}rem` } : undefined}>
              <button
                type="button"
                role="radio"
                aria-checked={chosen}
                disabled={busy}
                onClick={() => void fileUnder(choice.name)}
                className={cn(
                  "pk-tap flex min-h-10 w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm motion-press disabled:opacity-60",
                  chosen
                    ? "border-amber-500/50 bg-amber-400/10 text-amber-100"
                    : "border-stone-700/60 text-stone-300 hover:bg-stone-900/70 hover:text-stone-100",
                )}
              >
                <Check className={cn("size-4 shrink-0", chosen ? "text-amber-300" : "invisible")} />
                {choice.id ? <span>{t("Part of {place}", { place: choice.name })}</span> : choice.label}
              </button>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] leading-4 text-stone-500">
        {t("A bigger place not listed yet can be added first, from Shape the region under the region map.")}
      </p>
      {error ? <PanelError className="reveal mt-2">{error}</PanelError> : null}
    </Dialog>
  );
}

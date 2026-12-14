"use client";

import { realmErrorDisplay } from "@/lib/i18n/realm-display-logic";

import { Check } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { Dialog } from "@/components/ui/Dialog";
import { realmTree, type RealmEntry } from "@/lib/realms/realm-screen-logic";
import { PanelError } from "./PanelKit";
import { realmLabel } from "@/app/campaigns/[campaignId]/realmWords";
import { realmPath, realmRequest } from "@/app/campaigns/[campaignId]/useRealms";
import type { CampaignLocation } from "@/app/campaigns/[campaignId]/useCampaignStream";

// Which realm a place lies in (issue 1352), from its menu in the area list,
// for whoever steers the story: a place set down on the wrong map, or one the
// story now says is across the sea. The place moves with every part filed
// under it; a part filed under a place in another realm is unfiled, since a
// room cannot sit in a town over the water. The table hears the move through
// location_updated, so the list and the maps follow without a reload.
export function PlaceRealmDialog({
  campaignId,
  place,
  realms,
  open,
  onOpenChange,
}: {
  campaignId: string;
  place: CampaignLocation;
  realms: RealmEntry[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = place.realmId ?? "";

  async function move(realmId: string) {
    if (realmId === current) {
      onOpenChange(false);
      return;
    }
    setBusy(true);
    setError("");
    const moved = await realmRequest(realmPath(campaignId, realmId), "PATCH", { movePlace: place.id });
    setBusy(false);
    if ("error" in moved) {
      setError(moved.error);
      return;
    }
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setError("");
        onOpenChange(next);
      }}
      title={t("Which realm is {name} in?", { name: place.name })}
    >
      <p className="mb-2 text-xs leading-5 text-stone-400">
        {t("The place moves to that realm's map with everything inside it.")}
      </p>
      <div role="radiogroup" aria-label={t("The realm {name} lies in", { name: place.name })} className="space-y-1" data-testid="place-realm">
        {realmTree(realms).map(({ realm, depth }) => {
          const chosen = realm.id === current;
          return (
            <div key={realm.id || "home"} style={depth ? { marginLeft: `${depth * 0.75}rem` } : undefined}>
              <button
                type="button"
                role="radio"
                aria-checked={chosen}
                disabled={busy}
                onClick={() => void move(realm.id)}
                className={cn(
                  "pk-tap flex min-h-10 w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm motion-press disabled:opacity-60",
                  chosen
                    ? "border-amber-500/50 bg-amber-400/10 text-amber-100"
                    : "border-stone-700/60 text-stone-300 hover:bg-stone-900/70 hover:text-stone-100",
                )}
              >
                <Check className={cn("size-4 shrink-0", chosen ? "text-amber-300" : "invisible")} />
                {realmLabel(t, realm)}
              </button>
            </div>
          );
        })}
      </div>
      {error ? <PanelError className="reveal mt-2">{realmErrorDisplay(error, t.locale)}</PanelError> : null}
    </Dialog>
  );
}

"use client";

import { Check, Globe2, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useT, useTp } from "@/lib/locale";
import { Dialog } from "@/components/ui/Dialog";
import { realmTree, type RealmEntry } from "@/lib/realms/realm-screen-logic";
import { shortNameList, type WayEnd } from "@/lib/realms/place-move-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { KitButton, PanelError } from "./PanelKit";
import { realmLabel } from "@/app/campaigns/[campaignId]/realmWords";
import { realmPath, realmRequest } from "@/app/campaigns/[campaignId]/useRealms";

// Which realm a place lies in (issue 1352), for whoever steers the story: a
// place set down on the wrong map, or one the story now says is across the
// sea. Opened from the area's menu in the Map tab's area list, from a dot on
// the region map, and from the place's WorldForge entry, at the table and in
// the workshop (issue 1536: a workshop has no area list, so it had no way to
// move a place at all).
//
// The place moves with every part filed under it; a part filed under a place
// in another realm is unfiled, since a room cannot sit in a town over the
// water. The dialog says all of that before anything moves (GET
// /realms/place-move), moves on a pick, and then stays open on what it did
// with an Undo, which puts the place back where it stood. The table hears the
// move through location_updated, and the workshop's tools through
// records_changed, so lists and maps follow without a reload.

// What the server says a move would take with it (realms/place-move).
type Review = { parts: string[]; partOf: string; ways: number; standing: { id: string; name: string } | null };

// What a move changed (PATCH /realms/[id] `moved`), kept for the Undo.
type Moved = { moved: number; from: string; partOf: string; anchor: { x: number; y: number } | null; ways: WayEnd[] };

export function PlaceRealmDialog({
  campaignId,
  place,
  realms,
  open,
  onOpenChange,
  onMoved,
  onShowRealm,
}: {
  campaignId: string;
  place: { id: string; name: string; realmId?: string | null };
  realms: RealmEntry[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The realm the place now lies in, after a move and after an Undo, for a
  // caller with no stream to tell it (the workshop's tools).
  onMoved?: (realmId: string) => void;
  // Opens a realm's region map, where the caller shows one.
  onShowRealm?: (realmId: string) => void;
}) {
  const t = useT();
  const tp = useTp();
  // An older host has no review and no Undo: it moves on a pick, as before.
  const reviews = hostOffers(useCapabilities(), "placeRealmMove");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Where the place lies now: what it was opened with until it moves.
  const [at, setAt] = useState(place.realmId ?? "");
  const [review, setReview] = useState<Review | null>(null);
  const [done, setDone] = useState<Moved | null>(null);
  const [undone, setUndone] = useState(false);

  useEffect(() => {
    if (!reviews || !open) {
      return;
    }
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/realms/place-move?place=${encodeURIComponent(place.id)}`)
      .then((response) => (response.ok ? (response.json() as Promise<Review>) : null))
      .catch(() => null)
      .then((answer) => {
        if (!cancelled && answer && Array.isArray(answer.parts)) {
          setReview(answer);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, open, place.id, reviews]);

  async function send(realmId: string, putBack?: Moved): Promise<Moved | null> {
    setBusy(true);
    setError("");
    const body = putBack
      ? { movePlace: place.id, putBack: { ...(putBack.partOf ? { partOf: putBack.partOf } : {}), ...(putBack.anchor ? { anchor: putBack.anchor } : {}), ...(putBack.ways.length ? { ways: putBack.ways } : {}) } }
      : { movePlace: place.id };
    const answer = await realmRequest(realmPath(campaignId, realmId), "PATCH", body);
    setBusy(false);
    if ("error" in answer) {
      setError(answer.error);
      return null;
    }
    setAt(realmId);
    onMoved?.(realmId);
    const moved = answer.data.moved as Moved | undefined;
    return moved && typeof moved.from === "string" ? moved : { moved: 1, from: at, partOf: "", anchor: null, ways: [] };
  }

  async function move(realmId: string) {
    if (realmId === at) {
      return;
    }
    const moved = await send(realmId);
    if (!moved) {
      return;
    }
    if (!reviews) {
      onOpenChange(false);
      return;
    }
    setUndone(false);
    setDone(moved);
  }

  async function undo() {
    if (!done) {
      return;
    }
    if (await send(done.from, done)) {
      setDone(null);
      setUndone(true);
    }
  }

  const parts = shortNameList(review?.parts ?? []);
  const realmNow = realmLabel(t, realms.find((realm) => realm.id === at));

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
        {t("Pick the realm it belongs in. It moves to that realm's map with everything inside it, and lands there like a newly added place: drag it to where it belongs.")}
      </p>
      {review && (review.parts.length || review.partOf || review.ways || review.standing) ? (
        <ul className="reveal mb-2 space-y-1 text-xs leading-5 text-stone-300" data-testid="place-realm-review">
          {review.parts.length ? (
            <li>
              {parts.more
                ? t("Moves with it: {names} and {n} more places inside it.", { names: parts.shown.join(", "), n: parts.more })
                : tp("Moves with it: {names}, the place inside it.", "Moves with it: {names}, the places inside it.", { count: parts.shown.length, names: parts.shown.join(", ") })}
            </li>
          ) : null}
          {review.partOf ? <li>{t("It stops being part of {place}, which stays where it is.", { place: review.partOf })}</li> : null}
          {review.ways ? (
            <li>
              {tp(
                "{n} way between realms starts or ends here. It stays between its two realms and stops naming this place.",
                "{n} ways between realms start or end here. They stay between their realms and stop naming this place.",
                { count: review.ways, n: review.ways },
              )}
            </li>
          ) : null}
          {review.standing ? (
            <li className="text-amber-300" data-testid="place-realm-standing">
              {review.standing.id === place.id
                ? t("The party is here, so the party goes with it: the players are told they arrive in the realm you pick, and it becomes a realm they know.")
                : t("The party is in {place}, inside it, so the party goes with it: the players are told they arrive in the realm you pick, and it becomes a realm they know.", { place: review.standing.name })}
            </li>
          ) : null}
        </ul>
      ) : null}
      <div role="radiogroup" aria-label={t("The realm {name} lies in", { name: place.name })} className="space-y-1" data-testid="place-realm">
        {realmTree(realms).map(({ realm, depth }) => {
          const chosen = realm.id === at;
          return (
            <div key={realm.id || "home"} style={depth ? { marginLeft: `${depth * 0.75}rem` } : undefined}>
              <button
                type="button"
                role="radio"
                aria-checked={chosen}
                disabled={busy}
                onClick={() => void move(realm.id)}
                className={cn(
                  "pk-tap flex min-h-10 w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm transition-colors motion-press disabled:opacity-60",
                  chosen
                    ? "border-amber-500/50 bg-amber-400/10 text-amber-100"
                    : "border-stone-700/60 text-stone-300 hover:bg-stone-900/70 hover:text-stone-100",
                )}
              >
                {chosen ? <Check className="motion-pop size-4 shrink-0 text-amber-300" /> : <span className="size-4 shrink-0" />}
                {realmLabel(t, realm)}
              </button>
            </div>
          );
        })}
      </div>
      {done ? (
        <div key={`done:${at}`} role="status" className="reveal mt-3 flex flex-wrap items-center gap-2 text-xs text-emerald-200" data-testid="place-realm-moved">
          <span>
            {done.moved > 1
              ? tp("{name} is now in {realm}, with the place inside it.", "{name} is now in {realm}, with the {n} places inside it.", {
                  count: done.moved - 1,
                  n: done.moved - 1,
                  name: place.name,
                  realm: realmNow,
                })
              : t("{name} is now in {realm}.", { name: place.name, realm: realmNow })}
          </span>
          <KitButton busy={busy} disabled={busy} onClick={() => void undo()}>
            {busy ? null : <Undo2 className="size-3.5" />} {t("Undo")}
          </KitButton>
          {onShowRealm ? (
            <KitButton
              disabled={busy}
              onClick={() => {
                onShowRealm(at);
                onOpenChange(false);
              }}
            >
              <Globe2 className="size-3.5" /> {t("Show the map of {realm}", { realm: realmNow })}
            </KitButton>
          ) : null}
          <KitButton disabled={busy} onClick={() => onOpenChange(false)}>
            {t("Done")}
          </KitButton>
        </div>
      ) : undone ? (
        <p key="undone" role="status" className="reveal mt-3 text-xs text-stone-300" data-testid="place-realm-undone">
          {t("{name} is back in {realm}, where it stood.", { name: place.name, realm: realmNow })}
        </p>
      ) : null}
      {error ? <PanelError className="reveal mt-2">{error}</PanelError> : null}
    </Dialog>
  );
}

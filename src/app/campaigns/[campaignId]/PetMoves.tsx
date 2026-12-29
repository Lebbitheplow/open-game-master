"use client";

import { useMemo, useState, type CSSProperties } from "react";
import type { PlayerMapView } from "@/lib/battlemap/view";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// Moving a familiar or a companion on the board (src/lib/dm/pet-walk.ts): its
// player picks it, by a tap on its figure or in the row under the board, and
// from then on the board's own walk is its walk. The lit squares, the ruler,
// the two taps, the drag and the slide are the character's, read from a view
// that stands on the pet's square instead of theirs.

type Pet = NonNullable<PlayerMapView["pets"]>[number];

export function viewOfPet(view: PlayerMapView, pet: Pet): PlayerMapView {
  return { ...view, myTokenId: pet.tokenId, reachable: pet.reachable, reachableCost: pet.reachableCost, budgetLeft: pet.budgetLeft, moves: undefined };
}

export function usePetMoves(view: PlayerMapView) {
  const offered = hostOffers(useCapabilities(), "petTokens");
  const [picked, setPicked] = useState<string | null>(null);
  const pets = useMemo(() => (offered ? (view.pets ?? []) : []), [offered, view.pets]);
  // Held by the pet's own token: gone with the turn, or with the pet.
  const pet = pets.find((entry) => entry.tokenId === picked) ?? null;
  const moveView = useMemo(() => (pet ? viewOfPet(view, pet) : view), [view, pet]);
  return { pets, pet, moveView, pickPet: setPicked, moveBody: pet ? { pet: pet.refId } : null };
}

// Who walks: the character, or one of their creatures.
export function PetMoverPicker({ me, pets, picked, onPick }: { me: string; pets: Pet[]; picked: string | null; onPick: (tokenId: string | null) => void }) {
  const t = useT();
  if (!pets.length) return null;
  const options = [{ id: null as string | null, label: me }, ...pets.map((pet) => ({ id: pet.tokenId as string | null, label: pet.name }))];
  const pet = pets.find((entry) => entry.tokenId === picked);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t("Who moves")} data-pill-group="">
        <span className="text-[10px] uppercase tracking-[0.14em] text-stone-500">{t("Who moves")}</span>
        {options.map((option, index) => {
          const on = option.id === (pet ? pet.tokenId : null);
          return (
            <button
              key={option.id ?? "me"}
              type="button"
              role="radio"
              aria-checked={on}
              data-on={on ? "" : undefined}
              style={{ "--i": index } as CSSProperties}
              onClick={() => onPick(option.id)}
              className={cn(
                "hand-option motion-press motion-pop inline-flex min-h-10 items-center rounded-full border px-3 text-xs",
                on ? "border-amber-400/70 bg-amber-500/20 text-amber-100" : "border-stone-700 text-stone-400 hover:border-amber-500/60",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {pet ? (
        <p key={pet.tokenId} className="animate-fade-up text-[11px] leading-4 text-amber-200/80">
          {pet.reachable.length ? t("Tap a square to send {name} there. Back beside you, it follows you again.", { name: pet.name }) : t("{name} has no movement left this turn.", { name: pet.name })}
        </p>
      ) : null}
    </div>
  );
}

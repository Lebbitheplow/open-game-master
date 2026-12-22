"use client";

import { Biohazard, DoorOpen, EyeOff, Flag, Flame, Landmark, Swords, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { byTheParty, factionHue, placeCauseWords, type PlaceCause, type PlaceHistoryEntry, type PlaceState, type PlaceStateKind } from "@/lib/world/place-state-logic";

// What has happened to a place, as the place card, the region map's key and
// the GM's dialog show it: one icon and one plain phrase, the faction's
// colour when a faction is behind it, why and when underneath. A state the
// party has not heard is marked for the GM, who alone is sent one.

export const PLACE_STATE_ICONS: Record<PlaceStateKind, LucideIcon> = {
  held: Flag,
  besieged: Swords,
  razed: Flame,
  ruined: Landmark,
  plagued: Biohazard,
  abandoned: DoorOpen,
};

type T = ReturnType<typeof useT>;

export function placeStateLabel(t: T, state: Pick<PlaceState, "kind" | "factionName">): string {
  const faction = state.factionName;
  switch (state.kind) {
    case "held":
      return faction ? t("Held by {faction}", { faction }) : t("Held by a faction");
    case "besieged":
      return faction ? t("Besieged by {faction}", { faction }) : t("Besieged");
    case "razed":
      return faction ? t("Razed by {faction}", { faction }) : t("Razed");
    case "ruined":
      return t("In ruins");
    case "plagued":
      return t("Stricken by plague");
    case "abandoned":
      return t("Abandoned");
  }
}

// "The party's doing", "Brakka's doing": said only of the party's own acts,
// which is all a player's seat is sent of a cause.
export function partyDoing(t: T, cause: PlaceCause | undefined): string {
  if (!byTheParty(cause)) return "";
  return cause?.kind === "characters" ? t("The doing of {who}", { who: placeCauseWords(cause) }) : t("The party's doing");
}

// The faction's colour, the same hue the region map rings the place with.
export function factionColour(state: Pick<PlaceState, "factionId" | "factionName">): string | null {
  if (!state.factionId && !state.factionName) return null;
  return `hsl(${factionHue(state.factionId || state.factionName)} 70% 58%)`;
}

export function PlaceStateChip({ state, className }: { state: PlaceState; className?: string }) {
  const t = useT();
  const Icon = PLACE_STATE_ICONS[state.kind];
  const colour = factionColour(state);
  return (
    // Keyed by when it happened, so a new state plays its entrance again.
    <div
      key={`${state.kind}:${state.at}`}
      className={cn("live-in flex items-start gap-2 rounded-lg border border-stone-700/70 bg-stone-950/40 px-2 py-1.5 text-xs", className)}
      style={colour ? { borderLeftColor: colour, borderLeftWidth: 3 } : undefined}
      data-place-state={state.kind}
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-stone-100">
          {placeStateLabel(t, state)}
          {state.when ? <span className="ml-1.5 font-normal text-stone-400">{t("since {when}", { when: state.when })}</span> : null}
        </p>
        {state.why ? <p className="text-stone-400">{state.why}</p> : null}
        {partyDoing(t, state.cause) ? (
          <p className="text-stone-400" data-place-cause="">
            {partyDoing(t, state.cause)}
          </p>
        ) : null}
        {!state.heard ? (
          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-violet-300" data-place-secret="">
            <EyeOff className="size-3" aria-hidden="true" /> {t("Only you know this. The party hears it when word reaches them.")}
          </p>
        ) : null}
      </div>
    </div>
  );
}

// The states a place had before, newest first, folded away under one line.
export function PlaceHistory({ history }: { history: PlaceHistoryEntry[] }) {
  const t = useT();
  if (!history.length) return null;
  return (
    <details className="mt-1 text-xs text-stone-400" data-place-history="">
      <summary className="pk-tap min-h-10 cursor-pointer rounded px-0.5 py-2 text-stone-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400">
        {t("What happened here before ({count})", { count: history.length })}
      </summary>
      <ol className="reveal mt-1 space-y-1 border-l border-stone-700 pl-2">
        {[...history].reverse().map((entry) => (
          <li key={`${entry.at}:${entry.kind ?? "peace"}`}>
            <span className="text-stone-200">{entry.kind ? placeStateLabel(t, { kind: entry.kind, factionName: entry.factionName }) : t("At peace again")}</span>
            {entry.when ? <span className="ml-1 text-stone-500">{entry.when}</span> : null}
            {entry.why ? <span className="block text-stone-500">{entry.why}</span> : null}
            {partyDoing(t, entry.cause) ? <span className="block text-stone-500">{partyDoing(t, entry.cause)}</span> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

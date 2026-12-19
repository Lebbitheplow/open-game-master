"use client";

import { hasPlural } from "@/lib/i18n/translate";
import { pluralOf } from "@/lib/messages-logic";
import { useMemo } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { GameIcon } from "@/components/ui/GameIcon";
import { Select } from "@/components/ui/Select";
import { KitButton } from "./PanelKit";
import { realmTrail, realmTree, type RealmEntry, type RealmExit } from "@/lib/realms/realm-screen-logic";
import { crossingGlyph, exitLabel, realmLabel } from "@/app/campaigns/[campaignId]/realmWords";

// The region map's way between realms (issue 1352), shown only on a table
// that spans more than one: the trail from a world down to the realm on
// screen, a picker for any realm this seat may see, and, when the map shown
// is not where the party is, a plain line saying where it is with a button
// back. A single-realm table never draws any of it.

export function RealmBar({
  realms,
  shownId,
  partyRealm,
  workshop,
  onView,
}: {
  realms: RealmEntry[];
  shownId: string;
  // null when this seat may not see the party's realm (or in a workshop).
  partyRealm: string | null;
  workshop: boolean;
  // A realm to show, or null to follow the party wherever it goes.
  onView: (realmId: string | null) => void;
}) {
  const t = useT();
  const trail = useMemo(() => realmTrail(realms, shownId), [realms, shownId]);
  const options = useMemo(
    () =>
      realmTree(realms).map(({ realm, depth }) => ({
        value: realm.id,
        // Indented by the realm it is part of; an em space, not a dash.
        label: `${" ".repeat(depth)}${realmLabel(t, realm)}`,
        hint: realm.id === partyRealm && !workshop ? t("The party is here") : undefined,
      })),
    [partyRealm, realms, t, workshop],
  );
  const party = partyRealm !== null && !workshop ? (realms.find((realm) => realm.id === partyRealm) ?? null) : null;
  const elsewhere = party !== null && party.id !== shownId;

  return (
    <div className="space-y-1.5" data-testid="realm-bar">
      <nav aria-label={t("Realms")} className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {trail.length > 1 ? (
          <ol className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-stone-400">
            {trail.map((realm, index) => (
              <li key={realm.id || "home"} className="flex items-center gap-1">
                {index ? <span aria-hidden="true" className="text-stone-600">/</span> : null}
                {index === trail.length - 1 ? (
                  <span aria-current="page" className="font-semibold text-amber-200">{realmLabel(t, realm)}</span>
                ) : (
                  <KitButton tone="link" onClick={() => onView(realm.id === partyRealm ? null : realm.id)}>
                    {realmLabel(t, realm)}
                  </KitButton>
                )}
              </li>
            ))}
          </ol>
        ) : null}
        <Select
          value={shownId}
          options={options}
          label={t("Show the map of")}
          size="sm"
          className="ml-auto min-w-40"
          align="end"
          onChange={(id) => onView(id === partyRealm && !workshop ? null : id)}
        />
      </nav>
      {elsewhere ? (
        <p role="status" className="reveal flex flex-wrap items-center gap-2 text-xs text-sky-200" data-testid="realm-party-elsewhere">
          <GameIcon icon={{ kind: "glyph", key: "system-party" }} size="size-5" className="shrink-0" />
          <span>
            {party.id === "" && !party.name
              ? t("The party is in the home realm, not on this map.")
              : t("The party is in {realm}, not on this map.", { realm: realmLabel(t, party) })}
          </span>
          <KitButton onClick={() => onView(null)}>{t("Back to the party")}</KitButton>
        </p>
      ) : null}
    </div>
  );
}

// The ways off this map, under it: the same markers the map draws, as
// buttons a keyboard and a screen reader can reach. Choosing one says where
// it leads and how far; a way to a realm this seat may see opens its map.
export function RealmExits({
  exits,
  realms,
  chosen,
  onChoose,
  onView,
}: {
  exits: RealmExit[];
  realms: RealmEntry[];
  chosen: string | null;
  onChoose: (exitId: string | null) => void;
  onView: (realmId: string) => void;
}) {
  const t = useT();
  if (!exits.length) {
    return null;
  }
  const picked = exits.find((exit) => exit.id === chosen) ?? null;
  const visible = (realmId: string) => realms.some((realm) => realm.id === realmId);
  return (
    <div className="space-y-1.5" data-testid="realm-exits">
      <div role="group" aria-label={t("Ways to other realms")} data-pill-group="" className="flex flex-wrap items-center gap-1.5">
        {exits.map((exit) => (
          <KitButton
            key={exit.id}
            aria-pressed={exit.id === chosen}
            data-on={exit.id === chosen ? "" : undefined}
            onClick={() => onChoose(exit.id === chosen ? null : exit.id)}
            className={cn("inline-flex items-center gap-1", exit.id === chosen && "border-amber-500/60 bg-amber-400/10 text-amber-100")}
          >
            <GameIcon icon={{ kind: "glyph", key: crossingGlyph(exit.kind) }} size="size-4" className="shrink-0" />
            {exitLabel(t, exit)}
          </KitButton>
        ))}
      </div>
      {picked ? (
        <p key={picked.id} role="status" className="reveal flex flex-wrap items-center gap-2 text-xs text-stone-300" data-testid="realm-exit-detail">
          <span>
            {[
              picked.place ? t("Leaves from {place}", { place: picked.place }) : t("No place of departure named yet"),
              picked.toPlace ? t("arrives at {place}", { place: picked.toPlace }) : "",
              picked.kind === "sea" || picked.kind === "road" ? (hasPlural(t.locale, "{miles} mile", "{miles} miles") ? pluralOf(t)("{miles} mile", "{miles} miles", { count: picked.miles, miles: picked.miles }) : t("{miles} miles", { miles: picked.miles })) : "",
            ]
              .filter(Boolean)
              .join(", ")}
          </span>
          {visible(picked.toRealm) ? (
            <KitButton onClick={() => onView(picked.toRealm)}>
              {t("Open the map of {realm}", { realm: realmLabel(t, { id: picked.toRealm, name: picked.toRealmName }) })}
            </KitButton>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

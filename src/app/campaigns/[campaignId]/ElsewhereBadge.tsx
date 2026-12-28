"use client";

import { useState } from "react";
import { SessionBanner, bannerButtonClass } from "@/app/campaigns/[campaignId]/SessionBanner";
import { cn } from "@/lib/cn";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { nameList, placeAway, type PartyGroup } from "@/lib/dm/party-split-logic";
import type { PartyState } from "@/lib/dm/party-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { useT } from "@/lib/locale";

// A party that split up (issue 951): who is not where the story is, said
// wherever the party is listed. The server keeps it on the party record
// (party.away, src/lib/dm/party-split.ts); a host that keeps no such record
// sends none, and nothing here shows. Each mark comes in over 300 ms when the
// server moves somebody, as a combatant's side does (globals.css .side-badge);
// reduced motion keeps the words.

type T = (key: string, vars?: Record<string, string | number>) => string;

// Where a character is when they are not in the scene, or null. "" is
// somewhere the story never named.
export function elsewherePlace(away: readonly PartyGroup[] | undefined, id: string, sheets: readonly CharacterSheet[]): string | null {
  return away?.length ? placeAway(away, id, sheets) : null;
}

export function elsewhereWords(t: T, place: string): string {
  return place ? t("at {place}", { place }) : t("elsewhere");
}

// The pill beside a name.
export function ElsewhereBadge({ place, className }: { place: string | null; className?: string }) {
  const t = useT();
  if (place === null) {
    return null;
  }
  return (
    <span
      key={place}
      data-elsewhere={place}
      title={t("Not where the story is now. The story comes back to them when they act.")}
      className={cn(
        "side-badge inline-flex max-w-full items-center rounded-full border border-stone-500 bg-stone-800 px-1.5 text-[10px] font-medium leading-4 text-stone-100",
        className,
      )}
    >
      <span className="truncate">{place ? t("At {place}", { place }) : t("Elsewhere")}</span>
    </span>
  );
}

// The scene line under the title while the party is split up: the place, and
// who the story is with there.
export function sceneWithWords(scene: string, party: PartyState | undefined, sheets: readonly CharacterSheet[]): string {
  if (!party?.away?.length) {
    return scene;
  }
  const here = sheets.filter((sheet) => !sheet.isCompanion && !sheet.summon && placeAway(party.away, sheet.id, sheets) === null).map((sheet) => sheet.name);
  return scene && here.length ? `${scene} · ${nameList(here)}` : scene;
}

// Above the composer, for a player whose own character is elsewhere: why the
// story did not answer them at once.
export function ElsewhereNotice({ party, sheets, meUserId }: { party: PartyState | undefined; sheets: CharacterSheet[]; meUserId: string }) {
  const t = useT();
  const mine = sheets.filter((sheet) => sheet.userId === meUserId && !sheet.isCompanion && !sheet.summon);
  const gone = mine.flatMap((sheet) => {
    const place = elsewherePlace(party?.away, sheet.id, sheets);
    return place === null ? [] : [{ sheet, place }];
  });
  if (!gone.length) {
    return null;
  }
  return (
    <div role="status" className="space-y-1">
      {gone.map(({ sheet, place }) => (
        <p key={sheet.id} data-elsewhere-notice={sheet.id} className="side-badge rounded-lg border border-stone-500 bg-stone-800 px-3 py-1.5 text-xs text-stone-100">
          {t("{name} is {where}, away from where the story is now. Say what {name} does: the story comes to them once the others have had their reply.", {
            name: sheet.name,
            where: elsewhereWords(t, place),
          })}
        </p>
      ))}
    </div>
  );
}

// Above the composer, for whoever steers the story, while the party is split
// up: who is elsewhere, and the one remedy for a split that should not be.
// A hero was once recorded as gone who had never left, and the lead could
// only ask the AI to put it right (arc run 2026-12-26). The button puts
// everyone where the story is now (POST party/gather): the table reads
// "together again", and a place only that split had made leaves the map.
// Nothing shows while the party is together, to a player who does not steer
// the story, or on a host that has no such route.
export function SplitPartyBanner({ campaignId, party, sheets, steersStory }: { campaignId: string; party: PartyState | undefined; sheets: readonly CharacterSheet[]; steersStory: boolean }) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "partyGather");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const away = party?.away ?? [];
  if (!steersStory || !offered || !away.length) {
    return null;
  }
  const names = new Map(sheets.map((sheet) => [sheet.id, sheet.name]));
  const groups = away
    .map((group) => ({ who: nameList(group.ids.flatMap((id) => names.get(id) ?? [])), place: group.place }))
    .filter((group) => group.who);

  async function gather() {
    setBusy(true);
    setRefusal("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/party/gather`, { method: "POST" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setRefusal(data.error ?? t("The party could not be brought together."));
      }
    } catch {
      setRefusal(t("Could not reach the table."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SessionBanner
      glyph="tab-party"
      tone="quiet"
      title={t("The party is split up")}
      actions={
        <button
          type="button"
          onClick={gather}
          disabled={busy}
          data-party-gather=""
          className={bannerButtonClass(true)}
          title={t("Puts everyone where the story is now, as if they had never parted. A place made only for the split leaves the map.")}
        >
          {t("Bring the party together")}
        </button>
      }
    >
      <span data-split-party="">
        {groups.map((group, index) => (
          <span key={group.who}>
            {index > 0 ? "; " : ""}
            {group.place ? t("{who} at {place}", { who: group.who, place: group.place }) : t("{who} elsewhere", { who: group.who })}
          </span>
        ))}
        <span className="opacity-80">{t(" · if they never parted, bring them back to where the story is")}</span>
      </span>
      {refusal ? (
        <span key={refusal} role="alert" className="mt-0.5 block animate-fade-up text-xs text-amber-200">
          {refusal}
        </span>
      ) : null}
    </SessionBanner>
  );
}

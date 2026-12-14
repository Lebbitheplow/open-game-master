"use client";

import { useEffect, useRef, useState } from "react";
import { DoorOpen, Wrench } from "lucide-react";
import { DEPART_MS, DEPARTING_KEPT_MS, type DepartingSheet } from "@/app/campaigns/[campaignId]/departing";
import { useGoneCompanions } from "@/app/campaigns/[campaignId]/useGoneCompanions";
import { SectionHead } from "@/components/ui/SectionHead";
import { cn } from "@/lib/cn";
import { textKey } from "@/lib/language/text-logic";
import { CharacterPortrait } from "@/lib/ui";
import { useT } from "@/lib/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { KitButton } from "./PanelKit";
import { usePackArt } from "@/lib/worlds/use-pack-art";


// The companions who left the party (issue 503), at the foot of the Party
// panel. A departure the server makes (a companion's conscience walking it
// out, slipping away, reporting the party, or a plain parting) arrives with
// the sheet's going (sheet_deleted's `departed`): its card stays where the
// party can see it and dims over 600 ms, then files under "Gone" with how
// they went, and who among the party they still cared for (issue 563). Reduced motion keeps the colour and the words and drops the
// movement. Every seat sees the same list; nothing here is a secret, and a
// plan a companion still holds never reaches it.
//
// The characters of players who left the table are filed here too (issue
// 997). Whoever decides who is removed gets two things on such a row and
// nobody else sees them: "Adjust", so an item the party needs can still be
// moved off a character that went with its player, and "Let them rejoin" on
// a removed player's row, which opens the invite code to them again.

export function PartyGone({
  campaignId,
  departing,
  refreshKey,
  worldPack,
  decides = false,
  onAdjust,
}: {
  campaignId: string;
  departing: readonly DepartingSheet[];
  refreshKey: number;
  worldPack: string;
  decides?: boolean;
  onAdjust?: (sheet: CharacterSheet) => void;
}) {
  const t = useT();
  const packArt = usePackArt(worldPack);
  // Rows whose player was let back in since the list was read, and the one
  // being asked for.
  const [opened, setOpened] = useState(0);
  const [opening, setOpening] = useState("");
  const [error, setError] = useState("");
  async function letRejoin(userId: string) {
    setOpening(userId);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/members/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mayRejoin: true }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error || t("That did not go through. Try again."));
      } else {
        setOpened((count) => count + 1);
      }
    } catch {
      setError(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      setOpening("");
    }
  }
  // Departures whose dimming has run: their card is gone and their row is
  // the one that just arrived.
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set());
  const [arrived, setArrived] = useState("");
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const gone = useGoneCompanions(campaignId, `${refreshKey}:${settled.size}:${opened}`);

  // Read once per render: the moment a card has been leaving for.
  const [now] = useState(() => Date.now());
  const leaving = departing.filter((entry) => !settled.has(entry.sheet.id) && now - entry.at < DEPARTING_KEPT_MS);

  useEffect(() => {
    const running = timers.current;
    for (const entry of leaving) {
      if (running.has(entry.sheet.id)) {
        continue;
      }
      running.set(
        entry.sheet.id,
        setTimeout(() => {
          running.delete(entry.sheet.id);
          setSettled((before) => new Set([...before, entry.sheet.id]));
          setArrived(textKey(entry.sheet.name));
        }, DEPART_MS),
      );
    }
  }, [leaving]);

  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const timer of running.values()) {
        clearTimeout(timer);
      }
      running.clear();
    };
  }, []);

  // A row waits while its own card is still dimming: the same companion.
  const leavingNames = new Set(leaving.map((entry) => textKey(entry.sheet.name)));
  const rows = gone.filter((entry) => !leavingNames.has(textKey(entry.name)));
  if (!leaving.length && !rows.length) {
    return null;
  }
  return (
    <>
      {leaving.map(({ sheet, how }) => (
        <div
          key={sheet.id}
          data-departing={sheet.id}
          role="status"
          className="party-card party-card-departing panel flex items-center gap-2.5 rounded-xl p-3"
        >
          <CharacterPortrait
            url={sheet.portrait?.url}
            fallback={packArt.characterUrl({ race: sheet.race, class: sheet.class })}
            look={{ race: sheet.race, class: sheet.class, gender: sheet.gender }}
            alt=""
            size="size-12"
            className="party-card-portrait border-stone-700/50"
          />
          <span className="min-w-0">
            <span className="block truncate font-medium">{sheet.name}</span>
            <span className="block text-xs text-stone-400">{how || t("Leaves the party")}</span>
          </span>
        </div>
      ))}
      {rows.length ? (
        <section className="party-gone mt-4 space-y-2" aria-labelledby={`party-gone-${campaignId}`} data-party-gone="">
          <SectionHead title={<span id={`party-gone-${campaignId}`}>{t("Gone")}</span>} glyph="tab-party" level="h3" aside={rows.length} />
          <ul className="space-y-1.5">
            {rows.map((entry) => (
              <li
                key={entry.sheetId ?? `${entry.kind ?? ""}:${entry.name}`}
                data-gone-entry={entry.name}
                className={cn("party-gone-row flex flex-wrap items-center gap-2.5 rounded-lg px-2 py-1.5", arrived === textKey(entry.name) && "party-gone-arrive")}
              >
                <CharacterPortrait
                  url={entry.portraitUrl}
                  fallback={packArt.characterUrl({ race: entry.race, class: entry.class })}
                  look={{ race: entry.race, class: entry.class, gender: entry.gender }}
                  alt=""
                  size="size-10"
                  className="shrink-0 border-stone-700/50"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-stone-200">{entry.name}</span>
                  <span className="block text-xs text-stone-400">{entry.kind ? t(entry.how) : entry.how}</span>
                  {entry.kind === "hero" && entry.player ? (
                    <span className="block truncate text-xs text-stone-400">{t("Played by {name}", { name: entry.player })}</span>
                  ) : null}
                  {decides && entry.kind && entry.mayRejoin === false ? (
                    <span className="block text-xs text-stone-400" data-gone-shut="">
                      {t("The invite code is closed to them")}
                    </span>
                  ) : null}
                  {entry.caresFor?.length ? (
                    <span className="block text-xs text-stone-400" data-gone-cares="">
                      {t("Still cares for")} {entry.caresFor.join(t(" and "))}
                    </span>
                  ) : null}
                </span>
                {decides && entry.kind ? (
                  <span className="flex w-full flex-wrap gap-1.5 pl-[3.125rem]">
                    {entry.sheet && onAdjust ? (
                      <KitButton
                        onClick={() => onAdjust(entry.sheet!)}
                        title={t("Change {name}'s numbers or move an item to someone in the party", { name: entry.name })}
                        aria-label={t("Adjust {name}", { name: entry.name })}
                        data-gone-adjust=""
                        className="min-h-[40px]"
                      >
                        <Wrench className="size-3.5" /> {t("Adjust")}
                      </KitButton>
                    ) : null}
                    {entry.mayRejoin === false && entry.userId ? (
                      <KitButton
                        onClick={() => void letRejoin(entry.userId!)}
                        disabled={opening !== ""}
                        busy={opening === entry.userId}
                        title={t("Let {name} use the table's invite code again", { name: entry.player || entry.name })}
                        aria-label={t("Let them rejoin: {name}", { name: entry.player || entry.name })}
                        data-gone-rejoin=""
                        className="min-h-[40px]"
                      >
                        <DoorOpen className="size-3.5" /> {t("Let them rejoin")}
                      </KitButton>
                    ) : null}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          {error ? (
            <p role="alert" className="text-sm text-red-300">
              {error}
            </p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

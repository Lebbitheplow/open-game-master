"use client";

import { Trophy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GameIcon } from "@/components/ui/GameIcon";
import { CountPop } from "@/components/ui/Reveal";
import { SheetBlock } from "@/components/sheet/SheetParts";
import { SectionHead } from "@/components/ui/SectionHead";
import { cn } from "@/lib/cn";
// The reader's Motion choice as well as the device's: Still stops the count too.
import { prefersReducedMotion } from "@/lib/effects-mode";
import { useT, useTp } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { tallyLabel, type TallyCounts, type TallyKey } from "@/lib/tallies-logic";
import type { TalliesView } from "@/lib/tallies";

// A character's tallies on their sheet, and the party's on the Party tab
// (src/lib/tallies.ts counts them from the record). Read when shown and again
// a moment after the sheets change, so a blow or a heal lands in the counts
// without a reload; each number counts up as it arrives and pops when it
// moves.

const GLYPH: Record<TallyKey, string> = {
  dealt: "cue-hit-melee",
  downed: "cue-death",
  taken: "rest-hp",
  healed: "spell-heal",
  crits: "cue-hit-crit",
  nat1s: "cue-swing-miss",
  spells: "cue-magic-cast",
  sessions: "tab-session",
};

// The four a player looks for first; the rest ride on one line beneath.
const HEADLINE: TallyKey[] = ["dealt", "downed", "healed", "crits"];
const REST: TallyKey[] = ["taken", "spells", "nat1s", "sessions"];

// Changes come in bursts (a fight's round writes several sheets), so the
// tallies are read once the burst settles rather than on every write.
const SETTLE_MS = 1_200;

// `changed` is a key that moves when the sheets do (their ids and times).
function useTallies(campaignId: string, changed: string): TalliesView | null {
  const capabilities = useCapabilities();
  const offered = Boolean(campaignId) && hostOffers(capabilities, "characterTallies");
  const [view, setView] = useState<TalliesView | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!offered) return;
    let cancelled = false;
    const read = () =>
      fetch(`/api/campaigns/${campaignId}/tallies`)
        .then((response) => (response.ok ? (response.json() as Promise<TalliesView>) : null))
        .then((next) => {
          if (!cancelled && next && Array.isArray(next.characters)) setView(next);
        })
        .catch(() => {});
    const wait = first.current ? 0 : SETTLE_MS;
    first.current = false;
    const timer = window.setTimeout(read, wait);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [campaignId, offered, changed]);
  return offered ? view : null;
}

// A number that counts up from where it was to where it is, eased, and lands
// with a pop. Reduced motion shows the number at once.
function CountUp({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState(() => (typeof window !== "undefined" && prefersReducedMotion() ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    const start = performance.now();
    const origin = from.current;
    const span = value - origin;
    if (!span) return;
    // Under reduced motion the first frame lands on the number.
    const duration = prefersReducedMotion() ? 0 : Math.min(900, 350 + Math.abs(span) * 6);
    let frame = 0;
    const step = (now: number) => {
      const progress = duration ? Math.min(1, (now - start) / duration) : 1;
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(origin + span * eased);
      setShown(next);
      from.current = next;
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <CountPop value={value} className={cn("tabular-nums", className)}>
      {shown}
    </CountPop>
  );
}

// "this session" while it plays, "in session 3" once it has ended; nothing
// for a table that has never ended a session, where the session is the
// whole campaign so far.
function sessionWords(view: TalliesView, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const session = view.session;
  if (!session || (session.number === 1 && session.ongoing)) return "";
  return session.ongoing ? t("this session") : t("in session {number}", { number: session.number });
}

function hasAny(counts: TallyCounts): boolean {
  return HEADLINE.some((key) => counts[key] > 0) || REST.some((key) => key !== "sessions" && counts[key] > 0);
}

export function SheetTallies({ sheet }: { sheet: { id: string; campaignId: string; name: string; updatedAt: string } }) {
  const t = useT();
  const view = useTallies(sheet.campaignId, `${sheet.id}:${sheet.updatedAt}`);
  const mine = view?.characters.find((character) => character.id === sheet.id);
  if (!view || !mine) return null;
  const during = sessionWords(view, t);
  const counted = hasAny(mine.campaign);
  return (
    <SheetBlock
      className="mt-4"
      title={t("Tallies")}
      aside={view.leaders.dealt === sheet.id || view.leaders.healed === sheet.id ? <LeaderMark /> : undefined}
      hint={t("Counted from the dice and the sheet as the table plays: only what everyone at the table saw.")}
    >
      <div data-testid="sheet-tallies">
        {counted ? (
          <>
            <div className="stagger-up grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {HEADLINE.map((key) => (
                <div key={key} className="sheet-vital" data-tally={key}>
                  <GameIcon icon={{ kind: "glyph", key: GLYPH[key] }} size="size-7" />
                  <span className="min-w-0">
                    <span className="sheet-vital-label">{tallyLabel(t, key)}</span>
                    <span className="sheet-vital-value">
                      <CountUp value={mine.campaign[key]} />
                    </span>
                    {/* On every tile or none, so the four labels sit level. */}
                    {during ? (
                      <span className={cn("block text-[11px] leading-4", mine.session[key] ? "text-stone-300" : "text-stone-500")}>{t("+{count} {when}", { count: mine.session[key], when: during })}</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
            <p className="reveal mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-400">
              {REST.map((key) => (
                <span key={key} className="inline-flex items-center gap-1" data-tally={key}>
                  {tallyLabel(t, key)} <CountUp value={mine.campaign[key]} className="font-medium text-stone-200" />
                </span>
              ))}
            </p>
          </>
        ) : (
          <p className="reveal text-xs leading-5 text-stone-400">
            {t("Nothing counted yet. Damage dealt, foes downed, healing given, critical hits and spells cast are counted here as {name} plays.", { name: sheet.name })}
          </p>
        )}
      </div>
    </SheetBlock>
  );
}

function LeaderMark() {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
      <Trophy className="size-3" aria-hidden="true" /> {t("Party best")}
    </span>
  );
}

const PARTY_COLUMNS: TallyKey[] = ["dealt", "downed", "healed", "crits"];

// The party side by side, for fun: who hit hardest, who healed most. Each
// column's clear leader wears a trophy. A name opens that character's sheet.
export function PartyTallies({
  campaignId,
  sheets,
  onOpen,
}: {
  campaignId: string;
  sheets: ReadonlyArray<{ id: string; updatedAt: string }>;
  onOpen?: (sheetId: string) => void;
}) {
  const t = useT();
  const tp = useTp();
  const view = useTallies(campaignId, sheets.map((sheet) => `${sheet.id}:${sheet.updatedAt}`).join("|"));
  if (!view || !view.characters.length) return null;
  const counted = view.characters.some((character) => hasAny(character.campaign));
  return (
    <section className="mt-4 space-y-2" data-testid="party-tallies">
      <SectionHead title={t("Party tallies")} glyph="tab-party" level="h3" />
      {counted ? (
        <div className="panel rounded-lg p-2">
          <table className="w-full table-fixed text-xs">
            <caption className="sr-only">{t("Each character's tallies over the whole campaign")}</caption>
            <thead>
              <tr className="text-stone-500">
                <th scope="col" className="w-auto pb-1 text-left font-normal">
                  {t("Character")}
                </th>
                {PARTY_COLUMNS.map((key) => (
                  <th key={key} scope="col" className="w-11 pb-1 text-right font-normal" title={tallyLabel(t, key)}>
                    <span className="inline-flex justify-end">
                      <GameIcon icon={{ kind: "glyph", key: GLYPH[key] }} size="size-5" />
                    </span>
                    <span className="sr-only">{tallyLabel(t, key)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="stagger">
              {view.characters.map((character) => (
                <tr key={character.id} className="border-t border-stone-800/70" data-tally-row={character.id}>
                  <th scope="row" className="truncate py-1.5 pr-1 text-left font-medium text-stone-200">
                    {onOpen ? (
                      <button type="button" className="min-h-10 max-w-full truncate rounded text-left hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/50" onClick={() => onOpen(character.id)}>
                        {character.name}
                      </button>
                    ) : (
                      character.name
                    )}
                  </th>
                  {PARTY_COLUMNS.map((key) => {
                    const leads = view.leaders[key] === character.id;
                    return (
                      <td key={key} className={cn("py-1.5 text-right tabular-nums", leads ? "font-semibold text-amber-200" : "text-stone-300")}>
                        <span className="inline-flex items-center justify-end gap-0.5">
                          {leads ? <Trophy className="size-3 text-amber-300" aria-label={t("Party best")} /> : null}
                          <CountUp value={character.campaign[key]} />
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-[11px] leading-4 text-stone-500">
            {view.session && (view.session.number > 1 || !view.session.ongoing)
              ? tp("The whole campaign, {count} session so far. A trophy marks the party's best.", "The whole campaign, {count} sessions so far. A trophy marks the party's best.", { count: view.session.number })
              : t("The whole campaign so far. A trophy marks the party's best.")}
          </p>
        </div>
      ) : (
        <p className="reveal text-xs leading-5 text-stone-400">{t("Damage dealt, foes downed, healing given and critical hits are counted here for each character as the party plays.")}</p>
      )}
    </section>
  );
}

"use client";

import { Footprints, HeartHandshake, Quote, Shield, Swords, Trophy, Users } from "lucide-react";
import { useLocale, useT } from "@/lib/locale";
import { localeTag } from "@/lib/messages-logic";
import type { MomentKind } from "@/lib/sanctuary/sanctuary-logic";
import { dateLabel, type Resident, type ResidentDetail } from "./resident";

const MOMENT_ICONS: Record<MomentKind, typeof Swords> = {
  met: HeartHandshake,
  fought: Swords,
  felled: Trophy,
  fell: Shield,
  rode: Footprints,
};

// A visit's line by what the friend did, each a whole sentence to translate.
const VISIT_LINES: Record<string, string> = {
  pet: "{friend} stopped by and gave {name} a scratch.",
  treat: "{friend} stopped by with a treat for {name}.",
  groom: "{friend} stopped by and brushed {name}.",
  play: "{friend} stopped by to play with {name}.",
};

// What a creature has lived through: the tallies of its adventures, the
// moments that stand out (meeting, a first fight, a foe it brought down, a
// fall it came back from, a first ride), the story's own lines about it,
// and the friends who came to see it.
export function ResidentMemories({ resident, detail, self }: { resident: Resident; detail: ResidentDetail | null; self: boolean }) {
  const t = useT();
  const locale = localeTag(useLocale());
  const name = resident.name;
  const character = resident.characterName;
  const tallies = [
    { key: "fought", label: t("Fights shared"), value: resident.counts.fought },
    { key: "felled", label: t("Foes brought down"), value: resident.counts.felled },
    { key: "rode", label: t("Days on the road"), value: resident.counts.rode },
  ].filter((tally) => tally.value > 0);

  function momentLine(kind: MomentKind, detailText: string, campaign: string): string {
    switch (kind) {
      case "met":
        return campaign ? t("Joined {character} in {campaign}.", { character, campaign }) : t("Joined {character}.", { character });
      case "fought":
        return t("Fought beside {character} for the first time.", { character });
      case "felled":
        return t("Brought down {foe}.", { foe: detailText || t("a foe") });
      case "fell":
        return t("Fell in battle beside {character}.", { character });
      case "rode":
        return t("Carried {character} down the road for the first time.", { character });
    }
  }

  return (
    <section className="sanc-memories" aria-labelledby={`memories-${resident.id}`}>
      <h3 id={`memories-${resident.id}`} className="sanc-section-title">
        {t("Memories")}
      </h3>
      <p className="sanc-together">{t("Together since {date}", { date: dateLabel(resident.metAt, locale) })}</p>
      {tallies.length ? (
        <dl className="sanc-tallies">
          {tallies.map((tally) => (
            <div key={tally.key} className="sanc-tally">
              <dt>{tally.label}</dt>
              <dd className="tabular-nums">{tally.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {detail === null ? (
        <p className="sanc-muted">{t("Remembering…")}</p>
      ) : (
        <>
          <ol className="sanc-timeline">
            {detail.moments.map((moment, index) => {
              const Icon = MOMENT_ICONS[moment.kind] ?? HeartHandshake;
              return (
                <li key={`${moment.kind}-${index}`} className="sanc-moment">
                  <span className="sanc-moment-icon" aria-hidden="true">
                    <Icon className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">{momentLine(moment.kind, moment.detail, moment.campaignTitle)}</span>
                  <time className="sanc-moment-date" dateTime={moment.at}>
                    {dateLabel(moment.at, locale)}
                  </time>
                </li>
              );
            })}
          </ol>
          {detail.story.length ? (
            <div className="sanc-story">
              <h4 className="sanc-subtitle">{t("From the story")}</h4>
              {detail.story.map((entry, index) => (
                <blockquote key={index} className="sanc-quote">
                  <Quote className="sanc-quote-mark" aria-hidden="true" />
                  <p>{entry.text}</p>
                </blockquote>
              ))}
            </div>
          ) : self && resident.counts.fought + resident.counts.rode === 0 ? (
            <p className="sanc-muted">{t("Its story is still ahead of it. Every adventure you share adds a memory here.")}</p>
          ) : null}
          {detail.visits.length ? (
            <div className="sanc-visits">
              <h4 className="sanc-subtitle">
                <Users className="size-3.5" aria-hidden="true" /> {t("Visitors")}
              </h4>
              <ul>
                {detail.visits.map((visit, index) => (
                  <li key={index} className="sanc-visit">
                    <span>{t(VISIT_LINES[visit.action] ?? VISIT_LINES.pet, { friend: visit.username, name })}</span>
                    <time className="sanc-moment-date" dateTime={visit.at}>
                      {dateLabel(visit.at, locale)}
                    </time>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

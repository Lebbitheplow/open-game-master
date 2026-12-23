"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { MonsterTile, ui } from "@/lib/ui";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { useT } from "@/lib/locale";
import { cueById } from "@/lib/ambience/catalog";
import type { MonsterSounds } from "@/lib/worlds/types";

// Monster lookup: the campaign's own genre catalog, then the exact numbers
// start_encounter would spawn. A CR with no match falls back to the DMG's
// by-CR baseline, which is arithmetic rather than invention.
//
// Moved here unchanged from DmTablesPanel so the workshop can fold it into
// a card of its own. The DM console still gets the open section it always
// had; the workshop passes collapsible and gets a header that opens it.

export const inputClass = ui.input;

type StatblockMatch = { slug: string; name: string; cr: number; type: string; blurb: string };

export function StatblockFinder({
  campaignId,
  collapsible = false,
}: {
  campaignId: string;
  collapsible?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<StatblockMatch[]>([]);
  // The table's setting, for the boss plate on high-rating matches.
  const [genre, setGenre] = useState("");
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  // Closed by default in the workshop: the tables are what the DM came for,
  // and a lookup that is not in use should not push the rows down.
  const [open, setOpen] = useState(false);
  const t = useT();

  async function search() {
    setBusy(true);
    setDetail(null);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/assist/statblock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const data = await response.json().catch(() => ({}));
      setMatches(data.matches ?? []);
      setGenre(typeof data.genre === "string" ? data.genre : "");
    } finally {
      setBusy(false);
    }
  }

  async function openStatblock(slug: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/assist/statblock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: slug }),
      });
      const data = await response.json().catch(() => ({}));
      setDetail(data.statblock ?? null);
    } finally {
      setBusy(false);
    }
  }

  const stats = detail?.stats as
    | { ac: number; maxHp: number; cr: number; speed: string; attacks: Array<{ name: string; toHit: number; damage: string }> }
    | undefined;
  const sounds = detail?.sounds as MonsterSounds | undefined;
  const suggestions = ([
    [t("On arrival"), sounds?.appearance],
    [t("Hostile"), sounds?.threat],
    [t("Movement"), sounds?.movement],
  ] as const).flatMap(([moment, id]) => {
    const cue = id && cueById(id);
    return cue ? [`${moment} — ${t(cue.label)}`] : [];
  });

  const controls = (
    <>
      <div className="flex gap-1.5">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value.slice(0, 80))}
          placeholder={t("wolf, or leave empty for what fits the party")}
          className={inputClass}
        />
        <button
          type="button"
          onClick={search}
          disabled={busy}
          className={cn(ui.btnSecondary, "shrink-0")}
        >
          {t("Find")}
        </button>
      </div>
      {matches.length ? (
        <ul className="stagger mt-1.5 space-y-1">
          {matches.map((match) => (
            <li key={match.slug}>
              <button
                type="button"
                onClick={() => openStatblock(match.slug)}
                className={cn(ui.btnSmall, "w-full text-left")}
              >
                <MonsterTile
                  type={match.type}
                  cr={match.cr}
                  genre={genre}
                  seed={match.slug}
                  slug={match.slug}
                  name={match.name}
                  size="size-8"
                />
                <span className="text-xs text-stone-200">
                  {match.name}
                  <span className="ml-1.5 text-stone-500">{t("CR {cr}", { cr: match.cr })}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {stats ? (
        <div className="panel reveal mt-2 rounded-lg px-3 py-2 text-xs text-stone-300">
          <p className="text-stone-200">
            {String(detail?.name ?? "")}
            {detail?.synthesized ? (
              <span className="ml-1.5 font-display text-[10px] tracking-wide text-amber-300/80">
                {t("DMG baseline")}
              </span>
            ) : null}
          </p>
          <p className="text-stone-500">
            {t("AC {ac} · {hp} hp · CR {cr} · speed {speed}", { ac: stats.ac, hp: stats.maxHp, cr: stats.cr, speed: typeof stats.speed === "number" ? t("{feet} ft", { feet: stats.speed }) : stats.speed })}
          </p>
          {stats.attacks.map((attack) => (
            <p key={attack.name} className="text-stone-400">
              {t("{name}: +{toHit} to hit, {damage}", { name: attack.name, toHit: attack.toHit, damage: attack.damage })}
            </p>
          ))}
          {suggestions.length ? (
            <div className="mt-2">
              <p className="font-medium text-stone-200">{t("Sounds")}</p>
              {suggestions.map((line) => <p key={line}>{line}</p>)}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );

  if (collapsible) {
    return (
      <section className={`${ui.card} p-3`} data-tour="tables-lookup">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          className="flex min-h-10 w-full items-center gap-2 text-left font-display text-sm tracking-wide text-amber-100"
        >
          <GameIcon icon={{ kind: "glyph", key: "system-bestiary" }} size="size-7" />
          {t("Look up a monster")}
          {open ? (
            <ChevronDown className="ml-auto size-4 text-stone-500" />
          ) : (
            <ChevronRight className="ml-auto size-4 text-stone-500" />
          )}
        </button>
        {open ? <div className="reveal mt-3">{controls}</div> : null}
      </section>
    );
  }

  return (
    <section className="panel rounded-xl p-3">
      <SectionHead title={t("Look up a monster")} glyph="system-bestiary" />
      {controls}
    </section>
  );
}

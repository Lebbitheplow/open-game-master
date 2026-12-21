"use client";

import { Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { addChip, rowIcon } from "@/app/workshop/kit";
import { SectionHead } from "@/components/ui/SectionHead";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { AddFromList } from "@/components/ui/AddFromList";
import { CheckField } from "@/app/workshop/homebrew/fields";
import type { Data } from "@/app/workshop/homebrew/draft";
import { POOL_LIMITS } from "@/lib/homebrew/option-pool-data";
import { poolTotalAt, readPoolGrants, type PoolGrant } from "@/lib/srd/workshop-pools";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { useT } from "@/lib/locale";

// A class's or a subclass's option pools (src/lib/srd/workshop-pools.ts):
// which of the author's pools it teaches, how many new picks each class
// level brings, and whether a level may trade one pick for another. The
// level table under each pool is the live preview: what a character of
// this class knows at each level from 1 to 20, as the builder and the
// level-up will count it.

const LEVELS = Array.from({ length: 20 }, (_, index) => index + 1);

// What a character knows at each level, the levels that bring new picks
// marked. Each count is keyed by its value, so it pops as it changes.
export function PoolLevelTable({ gains, label }: { gains: Record<string, number>; label: string }) {
  const t = useT();
  return (
    <ol aria-label={label} className="grid grid-cols-5 gap-1 sm:grid-cols-10" data-pool-level-table>
      {LEVELS.map((level) => {
        const gained = gains[String(level)] ?? 0;
        const known = poolTotalAt(gains, level);
        return (
          <li
            key={level}
            aria-label={gained ? t("Level {level}: learns {gained}, knows {known}", { level, gained, known }) : t("Level {level}: knows {known}", { level, known })}
            className={cn(
              "flex flex-col items-center rounded-md border px-1 py-1 text-[10px] transition-colors duration-200",
              gained ? "border-amber-500/60 bg-amber-400/10 text-amber-100" : known ? "border-stone-700 text-stone-300" : "border-stone-800 text-stone-600",
            )}
          >
            <span aria-hidden="true">{t("Lv {level}", { level })}</span>
            <span key={known} aria-hidden="true" className="reveal-pop font-display text-sm" data-pool-known={known}>
              {known}
            </span>
            {gained ? (
              <span key={`+${gained}`} aria-hidden="true" className="reveal-pop text-[9px] text-amber-300">
                +{gained}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function GrantRow({ grant, name, put, remove }: { grant: PoolGrant; name: string; put: (next: PoolGrant) => void; remove: () => void }) {
  const t = useT();
  const rows = Object.entries(grant.gains)
    .map(([level, count]) => [Number(level), count] as const)
    .sort((a, b) => a[0] - b[0]);
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  const writeRows = (next: Array<readonly [number, number]>) => {
    const gains: Record<string, number> = {};
    for (const [level, count] of next) gains[String(level)] = (gains[String(level)] ?? 0) + count;
    put({ ...grant, gains });
  };
  const freeLevel = LEVELS.find((level) => !(String(level) in grant.gains) && level > (rows[rows.length - 1]?.[0] ?? 0)) ?? LEVELS.find((level) => !(String(level) in grant.gains));
  return (
    <div className="live-in space-y-2 rounded-lg border border-stone-800 p-2" data-pool-grant={grant.pool}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-display text-xs tracking-wide text-amber-200">{name}</span>
        <button type="button" aria-label={t("Stop teaching {name}", { name })} onClick={remove} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
          <X className="size-3.5" />
        </button>
      </div>
      <ul className="space-y-1" aria-label={t("Levels that teach {name}", { name })}>
        {rows.map(([level, count], index) => (
          <li key={index} className="live-in flex flex-wrap items-center gap-2 text-xs text-stone-300">
            <span>{t("At class level")}</span>
            <NumberStepper
              size="sm"
              label={t("Class level of row {index}", { index: index + 1 })}
              min={1}
              max={20}
              value={level}
              onChange={(next) => writeRows(rows.map((row, at) => (at === index ? [next, row[1]] : row)))}
            />
            <span>{t("learn")}</span>
            <NumberStepper
              size="sm"
              label={t("New picks at level {level}", { level })}
              min={1}
              max={POOL_LIMITS.perLevel}
              value={count}
              onChange={(next) => writeRows(rows.map((row, at) => (at === index ? [row[0], next] : row)))}
            />
            <span>{t("more")}</span>
            <button
              type="button"
              aria-label={t("Remove the picks at level {level}", { level })}
              onClick={() => writeRows(rows.filter((_, at) => at !== index))}
              className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}
            >
              <X className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {freeLevel !== undefined && total < POOL_LIMITS.totalPicks ? (
        <button type="button" onClick={() => writeRows([...rows, [freeLevel, 1]])} className={cn(ui.btnSmall, addChip)}>
          <Plus className="size-3" /> {rows.length ? t("Another level of picks") : t("Pick a level that teaches it")}
        </button>
      ) : null}
      {rows.length ? <PoolLevelTable gains={grant.gains} label={t("Options of {pool} known at each level", { pool: name })} /> : null}
      {total > POOL_LIMITS.totalPicks ? (
        <p role="alert" className="live-in text-[11px] text-red-300">
          {t("{count} picks in all; a pool is taught {max} at most.", { count: total, max: POOL_LIMITS.totalPicks })}
        </p>
      ) : null}
      <CheckField
        label={t("A new level may trade one for another")}
        checked={grant.swap === true}
        onChange={(swap) => put({ ...grant, swap: swap || undefined })}
        hint={t("As a warlock trades an invocation: each level in this class, the player may swap one known option for another they qualify for.")}
      />
    </div>
  );
}

export function PoolGrantFields({
  data,
  set,
  pools,
  firstLevel = 1,
}: {
  data: Data;
  set: (patch: Data) => void;
  // The author's option pools.
  pools: Array<{ id: string; name: string }>;
  // The level a new pool's first pick starts at: 1 for a class, its
  // subclass level for a subclass.
  firstLevel?: number;
}) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "optionPools");
  if (!offered) return null;
  // Every row, including one still empty of levels, so a new grant shows
  // while its first level is being picked.
  const raw = Array.isArray(data.pools) ? (data.pools as PoolGrant[]) : [];
  const grants = raw.map((grant) => ({ pool: String(grant.pool ?? ""), gains: { ...(grant.gains ?? {}) }, ...(grant.swap ? { swap: true } : {}) }));
  const nameOf = (id: string) => pools.find((pool) => pool.id === id)?.name ?? t("A pool no longer kept");
  const write = (next: PoolGrant[]) => set({ pools: next.length ? next : undefined });
  const free = pools.filter((pool) => !grants.some((grant) => grant.pool === pool.id));
  const kept = readPoolGrants(raw).length;
  return (
    <div className="space-y-1.5 text-sm" data-pool-grants>
      <SectionHead title={t("Option pools")} glyph="rest-level-up" className="mb-1" />
      <p className="text-[11px] text-stone-400">
        {t("Lists of options this teaches a number of, as the warlock learns invocations. Each pool's name becomes a feature at the level the first pick arrives.")}
      </p>
      {grants.map((grant, index) => (
        <GrantRow
          key={grant.pool || index}
          grant={grant}
          name={nameOf(grant.pool)}
          put={(next) => write(grants.map((entry, at) => (at === index ? next : entry)))}
          remove={() => write(grants.filter((_, at) => at !== index))}
        />
      ))}
      {grants.length < POOL_LIMITS.grants ? (
        pools.length ? (
          free.length ? (
            <AddFromList
              prompt={t("Teach an option pool")}
              options={free.map((pool) => ({ value: pool.id, label: pool.name }))}
              onPick={(pool) => write([...grants, { pool, gains: { [String(firstLevel)]: 1 } }])}
            />
          ) : null
        ) : (
          <p className="text-[11px] text-stone-500">{t("You have no option pools yet. Make one under Option pools, then teach it here.")}</p>
        )
      ) : null}
      {grants.length > kept ? <p className="text-[11px] text-amber-300/80">{t("A pool with no level of picks cannot be kept: pick a level that teaches it, or stop teaching it.")}</p> : null}
    </div>
  );
}

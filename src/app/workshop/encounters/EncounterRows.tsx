"use client";

import { Plus, Swords } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { rosterSummary } from "@/lib/dm/encounter-template-logic";
import { budgetBarGeometry, type Thresholds } from "@/app/workshop/encounters/budget-bar";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { ListHead, useListHead } from "@/app/workshop/ListHead";
import { GlyphPlate, RowMenu } from "@/app/workshop/kit";
import { useT, useTp } from "@/lib/locale";
import type { MapOption, PreparedEncounter, TemplateReadout } from "@/app/workshop/encounters/types";
import { EncounterWarningList } from "@/app/workshop/encounters/EncounterWarningList";

// The workshop's encounter list: one full-width row per prepared fight with
// what matters at a glance (the roster, where it happens, which map, and how
// hard it is), a CR budget bar under it, and the three things you can do to
// it without opening it. Tapping the row hands it to the caller, which opens
// the editor.
//
// The bar is drawn from the server's readout and the party thresholds the
// caller passes in; nothing here re-derives difficulty. The numbers are
// printed under the bar as well, because a bar a DM cannot read the value
// off is decoration.

// One tone per DMG band, matched against the readout's verdict text
// ("hard for this party"), which is the engine's own word for it.
const TONES: Array<{ match: RegExp; pill: string; bar: string }> = [
  {
    match: /^trivial/,
    pill: "border-stone-600/60 bg-stone-800/60 text-stone-400",
    bar: "bg-stone-500",
  },
  {
    match: /^easy/,
    pill: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    bar: "bg-emerald-400",
  },
  {
    match: /^medium/,
    pill: "border-amber-500/40 bg-amber-500/10 text-amber-200",
    bar: "bg-amber-300",
  },
  {
    match: /^hard/,
    pill: "border-orange-500/40 bg-orange-500/10 text-orange-300",
    bar: "bg-orange-400",
  },
  {
    match: /^(deadly|beyond deadly)/,
    pill: "border-red-500/40 bg-red-500/10 text-red-300",
    bar: "bg-red-400",
  },
];

// Also the fight simulator's played-out band (FightSimReadout.tsx), so the
// two readouts wear the same colours.
export function toneFor(verdict: string) {
  return (
    TONES.find((tone) => tone.match.test(verdict)) ?? {
      pill: "border-stone-600/60 bg-stone-800/60 text-stone-400",
      bar: "bg-stone-500",
    }
  );
}

function shortVerdict(verdict: string): string {
  return verdict.replace(/ for this party$/, "");
}

export function DifficultyPill({ readout }: { readout: TemplateReadout }) {
  const t = useT();
  if (readout.unknownMonster) {
    return (
      <span className="rounded-sm border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 font-display text-[10px] tracking-wider text-red-300">
        {t("unknown monster")}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "rounded-sm border px-1.5 py-0.5 font-display text-[10px] capitalize tracking-wider",
        toneFor(readout.verdict).pill,
      )}
    >
      {shortVerdict(readout.verdict)}
    </span>
  );
}

// A reinforcement wave the fight would refuse, said where the fight's cost
// is: refused at the table, it became a GM note in the middle of the fight.
export function ArrivalWarnings({ readout }: { readout: TemplateReadout }) {
  const t = useT();
  const problems = readout.arrivals ?? [];
  if (!problems.length) {
    return null;
  }
  return (
    <ul className="space-y-0.5 text-[11px] text-amber-400">
      {problems.map((problem) => (
        <li key={`${problem.event}-${problem.kind}`}>
          {problem.kind === "unknown"
            ? t("Event {event}: nothing in this world is called \"{name}\", so nobody arrives.", { event: problem.event, name: problem.name })
            : problem.kind === "tooMany"
              ? t("Event {event}: with everyone still standing that is {count} creatures, and a fight takes 8; nobody arrives.", { event: problem.event, count: problem.count })
              : t("Event {event}: with everyone still standing that is {xp} XP against a {ceiling} ceiling; nobody arrives.", { event: problem.event, xp: problem.xp.toLocaleString(), ceiling: problem.ceiling.toLocaleString() })}
        </li>
      ))}
    </ul>
  );
}

export function BudgetBar({
  readout,
  thresholds,
}: {
  readout: TemplateReadout;
  thresholds: Thresholds | null;
}) {
  const t = useT();
  const tp = useTp();
  if (readout.unknownMonster) {
    return (
      <p className="text-[11px] text-red-400">
        {t("Nothing in this world is called \"{name}\", so this cannot be costed.", { name: readout.unknownMonster })}
      </p>
    );
  }
  const geometry = budgetBarGeometry({
    adjustedXp: readout.adjustedXp,
    ceiling: readout.ceiling,
    thresholds,
  });
  const tone = toneFor(readout.verdict);
  return (
    <div className="space-y-1">
      <div
        className="relative h-1.5 w-full rounded-full bg-stone-800"
        role="img"
        aria-label={t("{xp} adjusted XP against a {ceiling} ceiling", { xp: readout.adjustedXp, ceiling: readout.ceiling })}
      >
        <div
          className={cn("bar-ease absolute inset-y-0 left-0 rounded-full", tone.bar)}
          style={{ width: `${geometry.fillPercent}%` }}
        />
        {geometry.ticks.map((tick) => (
          <span
            key={tick.label}
            title={tick.label}
            aria-hidden="true"
            className={cn(
              "absolute -top-0.5 h-2.5 w-px",
              tick.label === "ceiling" ? "bg-red-400/70" : "bg-stone-500",
            )}
            style={{ left: `${tick.percent}%` }}
          />
        ))}
      </div>
      <p className={cn("text-[10px]", readout.tooDeadly ? "text-red-400" : "text-stone-500")}>
        {tp("{count} creature, {xp} XP against a {ceiling} ceiling", "{count} creatures, {xp} XP against a {ceiling} ceiling", { count: readout.count, xp: readout.adjustedXp, ceiling: readout.ceiling })}
        {thresholds
          ? t(". Easy {easy}, medium {medium}, hard {hard}, deadly {deadly}.", { easy: thresholds.easy, medium: thresholds.medium, hard: thresholds.hard, deadly: thresholds.deadly })
          : "."}
        {readout.tooDeadly ? ` ${t("The engine will refuse this as written.")}` : ""}
      </p>
      <ArrivalWarnings readout={readout} />
    </div>
  );
}

const readEncounter = (encounter: PreparedEncounter) => ({ name: encounter.name });

export function EncounterRows({
  encounters,
  maps,
  thresholds,
  busy,
  onOpen,
  onDeploy,
  deployLabel,
  onDuplicate,
  onDelete,
  onRemoveSetup,
  onFit,
  workshopId = null,
}: {
  encounters: PreparedEncounter[];
  maps: MapOption[];
  thresholds: Thresholds | null;
  busy: boolean;
  onOpen: (encounter: PreparedEncounter | null) => void;
  onDeploy: (encounter: PreparedEncounter) => void;
  // The workshop has no table to deploy to, so there the button tests the
  // fight instead (issue 553).
  deployLabel?: string;
  onDuplicate: (encounter: PreparedEncounter) => void;
  onDelete: (encounter: PreparedEncounter) => void;
  // A copy made right for another party; absent on a host that cannot.
  onFit?: (encounter: PreparedEncounter) => void;
  // Forget the set-up a test saved (issue 685); absent where nothing can.
  onRemoveSetup?: (encounter: PreparedEncounter) => void;
  // The workshop the rows are in, so a warning's creature opens in its
  // Bestiary; absent at a table.
  workshopId?: string | null;
}) {
  const t = useT();
  const deploy = deployLabel ?? t("Deploy");
  // A linked map that has since been forgotten still says so, rather than
  // silently reading as the generator's choice, because deploy will fall
  // back to the generator and the DM should know before the table does.
  const mapName = (encounter: PreparedEncounter) =>
    encounter.map.mapId
      ? (maps.find((map) => map.id === encounter.map.mapId)?.name ??
        t("a map no longer in the drawer"))
      : t("Generator's choice");
  const head = useListHead(encounters, readEncounter);

  return (
    <div className="space-y-2">
      <ListHead head={head} noun={[t("fight"), t("fights")]} placeholder={t("Find a fight")} className="" />
      <ul className="stagger-up grid gap-3 lg:grid-cols-2" data-tour="encounters-list">
        {head.shown.map((encounter) => {
          // The kebab and the right-click or long-press menu list the same
          // doors; Deploy stays the row's one visible button.
          const items: ContextMenuItem[] = [
            { id: "open", label: t("Open", { context: "action.open" }), glyph: "system-encounters", onSelect: () => onOpen(encounter) },
            { id: "deploy", label: deploy, glyph: "tab-battle", disabled: busy, onSelect: () => onDeploy(encounter) },
            { id: "duplicate", label: t("Duplicate"), glyph: "ui-duplicate", disabled: busy, onSelect: () => onDuplicate(encounter) },
            ...(onFit && !encounter.readout.unknownMonster ? [{ id: "fit", label: t("Fit to a party"), glyph: "system-party", disabled: busy, onSelect: () => onFit(encounter) } satisfies ContextMenuItem] : []),
            ...(encounter.setup && onRemoveSetup
              ? [{ id: "remove-setup", label: t("Remove its set-up"), glyph: "ui-delete", disabled: busy, onSelect: () => onRemoveSetup(encounter) } satisfies ContextMenuItem]
              : []),
            { id: "delete", label: t("Delete"), glyph: "ui-delete", tone: "danger", separated: true, onSelect: () => onDelete(encounter) },
          ];
          return (
            <ContextMenu as="li" key={encounter.id} label={encounter.name} items={items} className={cn(ui.cardHover, "flex min-w-0 flex-col gap-2 p-3")}>
              <div className="flex items-start gap-3">
                <GlyphPlate glyph="system-encounters" />
                <button
                  type="button"
                  onClick={() => onOpen(encounter)}
                  className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-display tracking-wide text-amber-50">{encounter.name}</span>
                    <DifficultyPill readout={encounter.readout} />
                  </div>
                  <p className="mt-1 text-sm text-stone-300">
                    {rosterSummary(encounter.enemies, encounter.readout.names)}
                  </p>
                  {encounter.battlefield ? (
                    <p className="reveal truncate text-xs text-stone-500">{t("On {place}", { place: encounter.battlefield })}</p>
                  ) : null}
                  <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-stone-500">
                    <GameIcon icon={{ kind: "glyph", key: "system-maps" }} size="size-4" />
                    {mapName(encounter)}
                  </p>
                </button>
                <RowMenu items={items} label={encounter.name} />
              </div>
              <BudgetBar readout={encounter.readout} thresholds={thresholds} />
              <EncounterWarningList warnings={encounter.readout.warnings} workshopId={workshopId} compact />
              {encounter.setup?.length ? (
                // The moment a test saved (issue 685): what the next test,
                // and a live table's foes, start from.
                <details className="reveal group rounded-md border border-amber-500/25 bg-amber-500/5 px-2.5" data-encounter-setup={encounter.id}>
                  <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-xs text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40">
                    <GameIcon icon={{ kind: "glyph", key: "tab-battle" }} size="size-4" />
                    {t("Starts from a saved set-up")}
                    <span className="ml-auto text-[10px] text-stone-400 group-open:hidden">{t("Show", { context: "admin.log.showLabel" })}</span>
                    <span className="ml-auto hidden text-[10px] text-stone-400 group-open:inline">{t("Hide", { context: "table.hand.hide.foldHide" })}</span>
                  </summary>
                  <ul className="space-y-0.5 pb-2 text-[11px] text-stone-300">
                    {encounter.setup.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" disabled={busy} onClick={() => onDeploy(encounter)} className={cn(ui.btnSecondary, "h-9")} data-encounter-deploy={encounter.id}>
                  <Swords className="size-3.5" /> {deploy}
                </button>
              </div>
            </ContextMenu>
          );
        })}
        <li className="min-w-0">
          <button
            type="button"
            onClick={() => onOpen(null)}
            data-tour="encounters-new"
            className={cn(
              ui.cardHover,
              "flex h-full w-full items-center gap-3 border-dashed p-3 text-left text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40",
            )}
          >
            <span className="relative shrink-0">
              <GameIcon icon={{ kind: "glyph", key: "system-encounters" }} size="size-10" />
              <Plus className="absolute -bottom-1 -right-1 size-4 rounded-full bg-stone-900 text-amber-300" aria-hidden="true" />
            </span>
            <span className="font-display tracking-wide">{t("New encounter")}</span>
          </button>
        </li>
      </ul>
      {encounters.length === 0 ? (
        <p className="reveal text-[11px] text-stone-500">
          {t("Nothing prepared. Write a roster and it is one button at the table.")}
        </p>
      ) : null}
    </div>
  );
}

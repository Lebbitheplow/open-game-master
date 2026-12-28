"use client";

import { CalendarDays, Lock } from "lucide-react";
import { useMemo, useState } from "react";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import type { Canon } from "@/lib/worldforge/model";
import type { HealthFinding, HealthGroup, HealthKind, WorldHealth } from "@/lib/worldforge/health";
import type { WorldEntity } from "@/lib/db/world-forge";
import type { WorldState } from "./useWorld";
import { EntityAvatar, typeOf } from "./world-ui";
import { useT, useTp } from "@/lib/locale";

// World Health (src/lib/worldforge/health.ts): what code can find wrong or
// unfinished in the world, in one place, each row a door to the entry it is
// about. It reads the world already on screen and writes nothing: a problem
// is fixed in the entry, the Timeline or Secrets, and leaves the list when
// the world is read again.

// A world of 4,000 entries can have thousands of loose ends. Each kind shows
// this many and offers the rest a step at a time, so the page stays quick
// and a long list of one kind does not push the others out of reach.
const STEP = 50;

type T = (key: string, vars?: Record<string, string | number>) => string;
type Entries = { doc: WorldState["doc"]; byRef: Map<string, WorldEntity> };

const HEADINGS: Record<HealthKind, (t: T) => string> = {
  "dies-before-born": (t) => t("Dies before being born"),
  "event-outside-life": (t) => t("In an event outside their life"),
  "born-before-parent": (t) => t("Born before a parent"),
  "empty-place": (t) => t("Places with nobody in them"),
  "empty-faction": (t) => t("Factions with no members"),
  "unkept-secret": (t) => t("Secrets nobody keeps"),
  "blank-fields": (t) => t("Entries with every field empty"),
};

type Opens = { onOpen: (ref: string) => void; onOpenSecrets: () => void; onOpenEvent: (id: string) => void };

export function HealthView({ health, world, ...opens }: { health: WorldHealth; world: WorldState } & Opens) {
  const t = useT();
  // One lookup for every row, made when the world changes.
  const entries = useMemo<Entries>(() => ({ doc: world.doc, byRef: new Map(world.entities.map((entity) => [entity.ref, entity])) }), [world]);
  const clean = !health.counts.contradictions && !health.counts.looseEnds;
  return (
    <div className="flex flex-col gap-4" data-testid="world-health">
      <p className="text-[11px] text-stone-500" data-tour="world-health">
        {t("Found by reading the world's own dates, links and fields, with no AI. Nothing here changes the world: open an entry to fix it, and it leaves this list.")}
      </p>
      {clean ? (
        <p className="text-sm text-stone-300" role="status" data-testid="world-health-clean">
          {t("The world is clean: no contradictions and no loose ends.")}
        </p>
      ) : (
        <>
          <HealthList
            label={t("Contradictions")}
            hint={t("Dates that cannot all be true. One of them is a mistake, or a story worth writing down.")}
            empty={t("No contradictions.")}
            groups={health.contradictions}
            entries={entries}
            {...opens}
          />
          <HealthList
            label={t("Loose ends")}
            hint={t("Corners nobody has filled in yet. None of these is wrong: fix the ones your table will reach.")}
            empty={t("No loose ends.")}
            groups={health.looseEnds}
            entries={entries}
            {...opens}
          />
        </>
      )}
    </div>
  );
}

function HealthList({
  label,
  hint,
  empty,
  groups,
  entries,
  ...opens
}: {
  label: string;
  hint: string;
  empty: string;
  groups: HealthGroup[];
  entries: Entries;
} & Opens) {
  const filled = groups.filter((group) => group.findings.length);
  const total = filled.reduce((sum, group) => sum + group.findings.length, 0);
  return (
    <section className="flex flex-col gap-2" aria-label={label}>
      <h3 className="eyebrow text-[10px] text-amber-400/80">
        {label} <span className="text-stone-400">{total}</span>
      </h3>
      <p className="text-[11px] text-stone-500">{hint}</p>
      {filled.length === 0 ? <p className="text-sm text-stone-400">{empty}</p> : null}
      {filled.map((group) => (
        <HealthKindList key={group.kind} group={group} entries={entries} {...opens} />
      ))}
    </section>
  );
}

function HealthKindList({ group, entries, ...opens }: { group: HealthGroup; entries: Entries } & Opens) {
  const t = useT();
  const [shown, setShown] = useState(STEP);
  const heading = HEADINGS[group.kind](t);
  const rest = group.findings.length - shown;
  return (
    <section className="flex flex-col gap-1.5" aria-label={heading} data-health-kind={group.kind}>
      <h4 className="text-xs text-stone-200">
        {heading} <span className="text-stone-400">{group.findings.length}</span>
      </h4>
      <ul className="flex flex-col gap-1.5">
        {group.findings.slice(0, shown).map((finding) => (
          <HealthRow key={finding.id} finding={finding} entries={entries} {...opens} />
        ))}
      </ul>
      {rest > 0 ? (
        <KitButton tone="small" className="self-start" onClick={() => setShown(shown + STEP)}>
          {t("Show {count} more of {total}", { count: Math.min(STEP, rest), total: group.findings.length })}
        </KitButton>
      ) : null}
    </section>
  );
}

function CanonTag({ canon }: { canon: Canon }) {
  const t = useT();
  if (canon === "canon") return null;
  return (
    <span className="rounded-md border border-stone-600 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-stone-400">
      {canon === "draft" ? t("Draft") : t("Alternate")}
    </span>
  );
}

function HealthRow({ finding, entries, onOpen, onOpenSecrets, onOpenEvent }: { finding: HealthFinding; entries: Entries } & Opens) {
  const t = useT();
  const tp = useTp();
  const entity = finding.entry ? entries.byRef.get(finding.entry.ref) : undefined;
  const count = finding.years ?? 0;
  const says = (): string => {
    switch (finding.kind) {
      case "dies-before-born":
        return tp("Dies {count} year before being born.", "Dies {count} years before being born.", { count });
      case "event-outside-life":
        return finding.side === "before"
          ? tp("Takes part in \"{event}\" {count} year before being born.", "Takes part in \"{event}\" {count} years before being born.", { count, event: finding.event?.title ?? "" })
          : tp("Takes part in \"{event}\" {count} year after dying.", "Takes part in \"{event}\" {count} years after dying.", { count, event: finding.event?.title ?? "" });
      case "born-before-parent":
        return tp("Born {count} year before their parent, {parent}.", "Born {count} years before their parent, {parent}.", { count, parent: finding.parent?.name ?? "" });
      case "empty-place":
        return t("Nobody lives here and nothing is located here.");
      case "empty-faction":
        return t("Nobody is a member.");
      case "unkept-secret":
        return finding.entry
          ? t("Nobody keeps the secret \"{title}\", which is about them.", { title: finding.secret?.title ?? "" })
          : t("Nobody keeps the secret \"{title}\".", { title: finding.secret?.title ?? "" });
      case "blank-fields":
        return t("Nothing filled in yet: {fields}.", { fields: (finding.fields ?? []).map((name) => t(name)).join(", ") });
    }
  };
  return (
    <li className="panel flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg p-2">
      {finding.entry && entity ? (
        <KitButton tone="small" className="max-w-full" onClick={() => onOpen(finding.entry!.ref)} title={t("Open {name}", { name: finding.entry.name })}>
          <EntityAvatar entity={entity} type={typeOf(entries.doc, entity)} size="size-5" /> <span className="truncate">{finding.entry.name}</span>
        </KitButton>
      ) : null}
      {finding.entry ? <CanonTag canon={finding.entry.canon} /> : null}
      <p className="min-w-0 flex-1 basis-[14rem] text-xs text-stone-300">
        {says()}
        {finding.event && finding.event.canon !== "canon" ? ` ${finding.event.canon === "draft" ? t("That event is a draft.") : t("That event is an alternate telling.")}` : ""}
        {finding.parent && finding.parent.canon !== "canon" ? ` ${finding.parent.canon === "draft" ? t("That parent is a draft.") : t("That parent is an alternate telling.")}` : ""}
      </p>
      {/* The event the row names, opened for editing on the Timeline: the
          date or the names put right there take the row off this list. */}
      {finding.event ? (
        <KitButton tone="link" onClick={() => onOpenEvent(finding.event!.id)} data-health-open="event">
          <CalendarDays className="size-3.5" aria-hidden="true" /> {t("Open {name}", { name: finding.event.title })}
        </KitButton>
      ) : null}
      {finding.parent ? (
        <KitButton tone="link" onClick={() => onOpen(finding.parent!.ref)}>
          {t("Open {name}", { name: finding.parent.name })}
        </KitButton>
      ) : null}
      {finding.secret ? (
        <KitButton tone="link" onClick={onOpenSecrets}>
          <Lock className="size-3.5" aria-hidden="true" /> {t("Open Secrets")}
        </KitButton>
      ) : null}
    </li>
  );
}

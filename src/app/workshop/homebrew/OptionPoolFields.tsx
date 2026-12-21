"use client";

import { useMemo, useState } from "react";
import { BookOpen } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { addChip } from "@/app/workshop/kit";
import { SectionHead } from "@/components/ui/SectionHead";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { ContentPick } from "@/components/ui/ContentPick";
import { SelectField, TextArea, TextField } from "@/app/workshop/homebrew/fields";
import { ChoiceOptionList } from "@/app/workshop/homebrew/ChoiceOptionList";
import { FeatureUsesFields } from "@/app/workshop/homebrew/FeatureUsesFields";
import { FeatureEffectsFields } from "@/app/workshop/homebrew/EffectListFields";
import { FeatureActionsFields } from "@/app/workshop/homebrew/FeatureActionsFields";
import { withField } from "@/app/workshop/homebrew/SpeciesChoiceFields";
import { PoolLevelTable } from "@/app/workshop/homebrew/PoolGrantFields";
import { CLASS_IDS } from "@/app/workshop/homebrew/types";
import type { Data } from "@/app/workshop/homebrew/draft";
import { POOL_LIMITS } from "@/lib/homebrew/option-pool-data";
import { POOL_STARTERS, starterOptions, type PoolStarterId } from "@/lib/workshop/pool-starters";
import { classFeatureCatalog } from "@/lib/workshop/class-feature-catalog";
import { readPoolGrants, type PoolOptionReq } from "@/lib/srd/workshop-pools";
import { describeEffect } from "@/lib/homebrew/gear";
import { checkWorkshopUse } from "@/lib/srd/workshop-uses";
import subclassesJson from "@/lib/srd/subclasses.json";
import { workshopClassId } from "@/lib/homebrew/class-data";
import { useT } from "@/lib/locale";

// An option pool (homebrew kind "option_pool", src/lib/srd/workshop-pools.ts):
// what one option is called, the options in their order, each with its
// words, its limited uses and standing effects (the building blocks a
// class's feature has), and the prerequisites a character must meet,
// picked from the catalogs. All on one page; the options fold, move by
// drag, keys or buttons, and the classes and subclasses that teach the pool
// show how a character gains picks from level 1 to 20.
//
// Loaded when a pool is opened, not with the workshop (scripts/bundle-budget.json).

export type ShelfEntry = { id: string; kind: string; name: string; data: Record<string, unknown> };

const L = POOL_LIMITS;

const SUBCLASS_NAMES = [
  ...new Set(
    Object.values((subclassesJson as unknown as { classes: Record<string, Array<{ name: string }>> }).classes)
      .flat()
      .map((entry) => entry.name),
  ),
].sort();

function reqOf(option: Data): PoolOptionReq {
  return (option.req && typeof option.req === "object" ? option.req : {}) as PoolOptionReq;
}

// The option's prerequisites in a few words, for its folded row.
function reqWords(req: PoolOptionReq, options: Data[], t: ReturnType<typeof useT>): string {
  const parts = [
    req.level ? t("level {level}", { level: req.level }) : "",
    req.classId ? t("a level in {class}", { class: req.classId }) : "",
    req.subclass ? req.subclass : "",
    req.option ? String(options.find((entry) => entry.id === req.option)?.name ?? "") : "",
    req.spell ? req.spell : "",
    req.feature ? req.feature : "",
  ].filter(Boolean);
  return parts.length ? t("needs {list}", { list: parts.join(", ") }) : "";
}

function summaryOf(option: Data, options: Data[], t: ReturnType<typeof useT>): string {
  const uses = checkWorkshopUse(option.uses);
  const effects = Array.isArray(option.effects) ? (option.effects as Parameters<typeof describeEffect>[0][]) : [];
  return (
    [
      uses ? t("{count} uses a {rest} rest", { count: uses.count, rest: uses.recharge }) : "",
      ...effects.map((effect) => describeEffect(effect)),
      reqWords(reqOf(option), options, t),
    ]
      .filter(Boolean)
      .join("; ") || t("words for the GM")
  );
}

function Prerequisites({
  option,
  options,
  put,
  classes,
  subclasses,
}: {
  option: Data;
  options: Data[];
  put: (req: PoolOptionReq | undefined) => void;
  classes: Array<{ value: string; label: string }>;
  subclasses: string[];
}) {
  const t = useT();
  const req = reqOf(option);
  const features = useMemo(() => [...new Set(classFeatureCatalog().map((feature) => feature.name))].sort(), []);
  const write = (patch: Partial<PoolOptionReq>) => {
    const next: PoolOptionReq = { ...req, ...patch };
    for (const key of Object.keys(next) as Array<keyof PoolOptionReq>) {
      if (next[key] === undefined || next[key] === "" || (key === "level" && Number(next.level) <= 1)) delete next[key];
    }
    put(Object.keys(next).length ? next : undefined);
  };
  const others = options.filter((entry) => entry.id !== option.id && String(entry.name ?? "").trim());
  return (
    <div className="col-span-2 space-y-2 sm:col-span-4" data-pool-option-req>
      <span className="text-[11px] text-stone-400">{t("Who may learn it (all optional; a locked option is shown with its reason)")}</span>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-wrap items-center gap-2 text-xs text-stone-300">
          {t("From class level")}
          <NumberStepper size="sm" label={t("Class level it needs")} min={1} max={20} value={req.level ?? 1} onChange={(level) => write({ level })} />
          <span className="text-[11px] text-stone-500">{(req.level ?? 1) <= 1 ? t("any level") : t("in the class that teaches the pool")}</span>
        </label>
        <SelectField<string>
          label={t("Another option first")}
          value={req.option ?? ""}
          options={[{ value: "", label: t("None") }, ...others.map((entry) => ({ value: String(entry.id ?? ""), label: String(entry.name ?? "") }))]}
          onChange={(picked) => write({ option: picked || undefined })}
        />
        <SelectField<string>
          label={t("A level in a class")}
          value={req.classId ?? ""}
          options={[{ value: "", label: t("Any class") }, ...classes]}
          onChange={(picked) => write({ classId: picked || undefined })}
        />
        <TextField
          label={t("A subclass")}
          value={req.subclass ?? ""}
          onChange={(subclass) => write({ subclass: subclass.trim() ? subclass : undefined })}
          suggestions={subclasses}
          maxLength={L.textRef}
          placeholder={t("Any subclass")}
        />
        <div className="space-y-1">
          <span className="text-[11px] text-stone-400">{t("A spell or cantrip it knows")}</span>
          {req.spell ? (
            <span className="live-in flex items-center gap-2 text-xs text-stone-200">
              {req.spell}
              <button type="button" onClick={() => write({ spell: undefined })} className={cn(ui.btnSmall, addChip)}>
                {t("Clear")}
              </button>
            </span>
          ) : (
            <ContentPick kind="spells" extraParams={{ srd: "1" }} label={t("Find the spell it needs")} placeholder={t("Any spell...")} onPick={(entry) => write({ spell: entry.name })} />
          )}
        </div>
        <TextField
          label={t("A feature it holds")}
          value={req.feature ?? ""}
          onChange={(feature) => write({ feature: feature.trim() ? feature : undefined })}
          suggestions={features}
          maxLength={L.textRef}
          placeholder={t("Any feature")}
        />
      </div>
    </div>
  );
}

function OptionRow({
  option,
  options,
  put,
  classes,
  subclasses,
}: {
  option: Data;
  options: Data[];
  put: (next: Data) => void;
  classes: Array<{ value: string; label: string }>;
  subclasses: string[];
}) {
  const t = useT();
  const field = (key: string, value: unknown) => put(withField(option, key, value));
  return (
    <>
      <TextField label={t("Option name")} value={String(option.name ?? "")} onChange={(name) => put({ ...option, name })} maxLength={L.name} className="col-span-2" />
      <div className="col-span-2 sm:col-span-4">
        <TextArea
          label={t("What it does")}
          value={String(option.d ?? "")}
          onChange={(d) => field("d", d)}
          maxLength={L.text}
          rows={3}
          hint={t("The player and the GM read this; the table runs the uses and effects below.")}
        />
      </div>
      <div className="col-span-2 space-y-1.5 sm:col-span-4">
        <FeatureUsesFields value={option.uses} onChange={(uses) => field("uses", uses)} />
        <FeatureEffectsFields value={option.effects} onChange={(effects) => field("effects", effects)} />
        <FeatureActionsFields value={option.actions} canSpendUses={Boolean(checkWorkshopUse(option.uses))} onChange={(actions) => field("actions", actions)} />
      </div>
      <Prerequisites option={option} options={options} put={(req) => field("req", req)} classes={classes} subclasses={subclasses} />
    </>
  );
}

export function OptionPoolFields({
  data,
  set,
  name,
  entryId,
  shelf = [],
}: {
  data: Data;
  set: (patch: Data) => void;
  name: string;
  // The stored pool's id, for the classes that teach it; null while new.
  entryId: string | null;
  // The author's other entries: their classes and subclasses.
  shelf?: ShelfEntry[];
}) {
  const t = useT();
  const options = Array.isArray(data.options) ? (data.options as Data[]) : [];
  const noun = String(data.noun ?? "");
  const [starter, setStarter] = useState<PoolStarterId | "">("");
  const classes = [
    ...CLASS_IDS.map((id) => ({ value: id, label: id.charAt(0).toUpperCase() + id.slice(1) })),
    ...shelf.filter((entry) => entry.kind === "class").map((entry) => ({ value: workshopClassId(entry.id), label: entry.name })),
  ];
  const subclasses = [...shelf.filter((entry) => entry.kind === "archetype").map((entry) => entry.name), ...SUBCLASS_NAMES];
  // The classes and subclasses of the author's that teach this pool.
  const teachers = entryId
    ? shelf.flatMap((entry) =>
        (entry.kind === "class" || entry.kind === "archetype") ? readPoolGrants(entry.data.pools).filter((grant) => grant.pool === entryId).map((grant) => ({ entry, grant })) : [],
      )
    : [];
  return (
    <div className="space-y-3" data-option-pool>
      <TextField
        label={t("What one option is called")}
        value={noun}
        onChange={(next) => set({ noun: next })}
        maxLength={L.noun}
        placeholder={t("Trick")}
        hint={
          noun.trim()
            ? t("A character's sheet lists each pick as \"{example}\".", { example: `${noun.trim()}: ${String(options[0]?.name ?? "").trim() || t("Feint")}` })
            : t("One word or two, such as Trick, Technique or Secret. A published list's word (Invocation, Maneuver, Metamagic) is taken.")
        }
      />

      <div className="space-y-1.5">
        <SectionHead title={t("The options")} glyph="rest-level-up" className="mb-1" />
        {!options.length ? (
          <div className="live-in flex flex-wrap items-end gap-2" data-pool-starter>
            <SelectField<PoolStarterId | "">
              label={t("Start from a published list")}
              value={starter}
              options={[{ value: "", label: t("Start empty") }, ...POOL_STARTERS.map((entry) => ({ value: entry.id, label: t(entry.label) }))]}
              onChange={setStarter}
              hint={t("Copies the list's options and their words; each is then yours to change. A copy is words for the GM until you give it uses or effects.")}
            />
            <button type="button" disabled={!starter} onClick={() => starter && set({ options: starterOptions(starter), copiedFrom: { name: POOL_STARTERS.find((entry) => entry.id === starter)?.label ?? starter, source: "bundled" } })} className={cn(ui.btnSmall, addChip)}>
              <BookOpen className="size-3" /> {t("Copy its options")}
            </button>
          </div>
        ) : null}
        <ChoiceOptionList
          options={options}
          putOptions={(next) => set({ options: next })}
          renderFields={(option, put) => <OptionRow option={option} options={options} put={put} classes={classes} subclasses={subclasses} />}
          summary={(option) => summaryOf(option, options, t)}
          attr="pool"
          limits={{ options: L.options, minOptions: 1, name: L.name }}
          placeholder={t("Feint")}
        />
      </div>

      <div className="space-y-1.5" data-pool-teachers>
        <SectionHead title={t("Who learns these")} glyph="tab-party" className="mb-1" />
        {teachers.length ? (
          teachers.map(({ entry, grant }) => (
            <div key={entry.id} className="live-in space-y-1">
              <span className="text-xs text-stone-300">
                {entry.kind === "class" ? t("The {name} class", { name: entry.name }) : t("The {name} subclass", { name: entry.name })}
              </span>
              <PoolLevelTable gains={grant.gains} label={t("Options of {pool} a {name} knows at each level", { pool: name || t("this pool"), name: entry.name })} />
            </div>
          ))
        ) : (
          <p className="text-[11px] text-stone-400">
            {entryId
              ? t("No class or subclass teaches these yet. Open one of your classes or subclasses and add this pool under \"Option pools\", with how many it learns at each level.")
              : t("Keep the pool, then open one of your classes or subclasses and add it under \"Option pools\".")}
          </p>
        )}
      </div>
    </div>
  );
}

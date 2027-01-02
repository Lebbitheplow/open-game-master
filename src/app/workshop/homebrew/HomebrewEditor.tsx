"use client";

import { EnhancementFields } from "@/app/workshop/homebrew/EnhancementFields";
import { LanguageFields } from "@/app/workshop/homebrew/LanguageFields";
import { LANGUAGE_NAME_MAX } from "@/lib/schemas/sheet";
import { useState, type ReactNode } from "react";
import { AlertTriangle, BookOpen, Copy, FileOutput, Info, Loader2, OctagonX, Trash2 } from "lucide-react";
import { RulebookDialog } from "@/components/rulebook/RulebookDialog";
import { ui } from "@/lib/ui";
import { SectionHead } from "@/components/ui/SectionHead";
import { KIND_GLYPHS } from "@/app/workshop/homebrew/HomebrewIcon";
import { cn } from "@/lib/cn";
import type { VariantRules } from "@/lib/rulesets/logic";
import type { Finding } from "@/lib/rulesets/validate";
import { findingWords } from "@/lib/rulesets/finding-words";
import { CatalogStart, CONTENT_KIND } from "@/app/workshop/homebrew/CatalogStart";
import { PublishedReading, usePublishedReading } from "@/components/usePublishedReading";
import type { CopiedFrom } from "@/app/workshop/homebrew/draft";
import { TextArea, TextField } from "@/app/workshop/homebrew/fields";
import { ItemFields } from "@/app/workshop/homebrew/ItemFields";
import { OptionFields } from "@/app/workshop/homebrew/OptionFields";
import { SpellFields } from "@/app/workshop/homebrew/SpellFields";
import { draftFindings, draftFromCatalog, type HomebrewDraft } from "@/app/workshop/homebrew/draft";
import { KIND_SINGULAR } from "@/app/workshop/homebrew/types";
import { HazardFields } from "@/app/workshop/homebrew/HazardFields";
import { homebrewAvailabilityT } from "@/lib/homebrew/availability";
import { subclassLevelFor } from "@/lib/srd/features";
import { CopySource } from "@/app/workshop/homebrew/CopySource";
import dynamic from "next/dynamic";
import { HOMEBREW_DESC_MAX } from "@/lib/schemas/homebrew";
import { useT } from "@/lib/locale";
import { SpeciesPictures } from "@/app/workshop/homebrew/SpeciesPictures";
import { BalanceReadout } from "@/app/workshop/homebrew/BalanceReadout";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { ProvenanceLine } from "@/app/workshop/ProvenanceLine";
import { madeHere, provenanceOf, type Provenance } from "@/lib/provenance/provenance-logic";
import { EntryPrintedView } from "@/app/workshop/print/EntryPrintedView";

// The class form and the catalog it borrows from load when a class is
// opened, not with the workshop (scripts/bundle-budget.json).
const ClassFields = dynamic(() => import("@/app/workshop/homebrew/ClassFields").then((module) => module.ClassFields), {
  loading: () => <LoadingNote />,
});
// The pool form and the feature catalog its prerequisites pick from, the same way.
const OptionPoolFields = dynamic(() => import("@/app/workshop/homebrew/OptionPoolFields").then((module) => module.OptionPoolFields), {
  loading: () => <LoadingNote />,
});

function LoadingNote() {
  const t = useT();
  return <p className="text-xs text-stone-500">{t("Loading the class form...")}</p>;
}

// A spell draft that already names its classes searches that class's list
// first; the catalogue is otherwise the whole book.
function catalogScope(draft: HomebrewDraft): Record<string, string> {
  // A subclass starts from its own class's subclasses.
  if (draft.kind === "archetype") {
    const classSlug = String(draft.data.classSlug ?? "");
    return classSlug ? { class: classSlug } : {};
  }
  if (draft.kind !== "spell") return {};
  const classes = Array.isArray(draft.data.classes) ? (draft.data.classes as string[]) : [];
  return classes.length ? { class: String(classes[0]).toLowerCase() } : {};
}

// One homebrew entry, open for editing: its name and description, the
// fields its kind carries, and what the table's ruleset says about it. The
// findings run on every keystroke through src/lib/rulesets/validate.ts, so
// a weapon that hits harder than anything in the SRD is flagged while the
// DM is still deciding, not after they saved it.

const LEVEL_STYLE: Record<Finding["level"], { icon: typeof Info; className: string }> = {
  error: { icon: OctagonX, className: "text-red-300" },
  warn: { icon: AlertTriangle, className: "text-amber-300" },
  note: { icon: Info, className: "text-stone-400" },
};

export function HomebrewEditor({
  draft,
  isNew,
  savedName,
  busy,
  error,
  notice = "",
  variantRules,
  onDraft,
  onSave,
  onDuplicate,
  onDelete,
  onExport,
  workshopClasses = [],
  entryId = null,
  campaignId,
  ensureSaved,
  onPicturesStored,
  versions,
  shelf = [],
}: {
  draft: HomebrewDraft;
  isNew: boolean;
  // The name it was saved under, for an entry that exists.
  savedName?: string;
  busy: boolean;
  error: string;
  // What the last save did besides saving (a rename carried everywhere).
  notice?: string;
  variantRules: Partial<VariantRules>;
  onDraft: (draft: HomebrewDraft) => void;
  onSave: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  // "Export" for this entry, as it was last saved.
  onExport?: () => void;
  // The author's own classes, for a subclass to sit under.
  workshopClasses?: Array<{ id: string; name: string; subclassLevel?: number }>;
  // A species' faces (issue 1375): the stored entry, the workshop it is
  // open in, a Keep that answers with the stored id, and word that a face
  // was stored.
  entryId?: string | null;
  campaignId?: string;
  ensureSaved?: () => Promise<string | null>;
  onPicturesStored?: () => void;
  // The way back to what it was before a save.
  versions?: ReactNode;
  // The author's entries: the pools a class or subclass may teach, and the
  // classes and subclasses that teach a pool.
  shelf?: Array<{ id: string; kind: string; name: string; data: Record<string, unknown> }>;
}) {
  const t = useT();
  const sourceReading = usePublishedReading(CONTENT_KIND[draft.kind], draft.data.copiedFrom as CopiedFrom | undefined);
  const capabilities = useCapabilities();
  const pictures = hostOffers(capabilities, "speciesPictures");
  // Where it came from: the stored or declared one as typed, else what its
  // data says (a catalog copy), else, for a new blank one, made here.
  const provenance = (draft.data.provenance as Provenance | undefined) ?? provenanceOf(draft.data) ?? (isNew ? madeHere() : null);
  const findings = draftFindings(draft, variantRules, isNew ? undefined : savedName);
  // A sheet holds a language by its name, in the letters a sheet keeps.
  const nameMax = draft.kind === "language" ? LANGUAGE_NAME_MAX : 80;
  const refused = findings.some((finding) => finding.level === "error");
  const setData = (data: HomebrewDraft["data"]) => onDraft({ ...draft, data });
  // The rulebook page a finding measures against, open over the draft.
  const [reading, setReading] = useState<string | null>(null);

  return (
    <PublishedReading.Provider value={sourceReading}><div className="space-y-3">
      {draft.kind !== "option_pool" && draft.kind !== "enhancement" && draft.kind !== "language" ? (
        <>
          <div data-tour="homebrew-start">
            <SectionHead title={t("Start from the books")} glyph="tab-reference" />
            <CatalogStart
              kind={draft.kind}
              scope={catalogScope(draft)}
              onPick={(entry, extra) => onDraft(draftFromCatalog(draft.kind, entry, extra))}
            />
          </div>

          <CopySource kind={draft.kind} draft={draft} campaignId={campaignId} onDraft={onDraft} />
        </>
      ) : null}

      <SectionHead title={({ "item": t("The item"), "spell": t("The spell"), "feat": t("The feat"), "background": t("The background"), "race": t("The species"), "class": t("The class"), "archetype": t("The subclass"), "hazard": t("The hazard"), "option_pool": t("The option pool"), "enhancement": t("The enhancement"), "language": t("The language") } as Record<string, string>)[draft.kind] ?? String(KIND_SINGULAR[draft.kind])} glyph={KIND_GLYPHS[draft.kind]} className="mb-0" />
      <TextField
        label={t("Name")}
        value={draft.name}
        onChange={(name) => onDraft({ ...draft, name: name.slice(0, nameMax) })}
        placeholder={t("What this {kind} is called", { kind: ({ "item": t("item"), "spell": t("spell"), "feat": t("feat"), "background": t("background"), "race": t("species"), "class": t("class"), "archetype": t("subclass"), "hazard": t("hazard"), "option_pool": t("option pool"), "enhancement": t("enhancement"), "language": t("language") } as Record<string, string>)[draft.kind] ?? String(KIND_SINGULAR[draft.kind]) })}
        maxLength={nameMax}
      />
      {hostOffers(capabilities, "entryProvenance") ? <ProvenanceLine provenance={provenance} onChange={(next) => setData({ ...draft.data, provenance: next })} /> : null}

      {draft.kind === "race" && pictures && ensureSaved ? (
        <SpeciesPictures
          entryId={entryId}
          data={draft.data}
          campaignId={campaignId}
          onData={setData}
          ensureSaved={ensureSaved}
          onStored={() => onPicturesStored?.()}
        />
      ) : null}

      {draft.kind === "item" ? <ItemFields data={draft.data} onChange={setData} /> : null}
      {draft.kind === "spell" ? <SpellFields data={draft.data} onChange={setData} workshopClasses={workshopClasses} /> : null}
      {draft.kind === "hazard" ? <HazardFields data={draft.data} onChange={setData} /> : null}
      {draft.kind === "class" ? <ClassFields data={draft.data} set={(patch) => setData({ ...draft.data, ...patch })} pools={poolsOf(shelf)} /> : null}
      {draft.kind === "option_pool" ? (
        <OptionPoolFields data={draft.data} set={(patch) => setData({ ...draft.data, ...patch })} name={draft.name} entryId={entryId} shelf={shelf} />
      ) : null}
      {draft.kind === "enhancement" ? <EnhancementFields data={draft.data} onChange={setData} /> : null}
      {draft.kind === "language" ? <LanguageFields data={draft.data} onChange={setData} /> : null}
      {draft.kind !== "item" && draft.kind !== "spell" && draft.kind !== "hazard" && draft.kind !== "class" && draft.kind !== "option_pool" && draft.kind !== "enhancement" && draft.kind !== "language" ? (
        <OptionFields kind={draft.kind} data={draft.data} onChange={setData} workshopClasses={workshopClasses} pools={poolsOf(shelf)} />
      ) : null}

      <TextArea
        label={t("Description")}
        value={String(draft.data.desc ?? "")} readingPath="desc"
        onChange={(desc) => setData({ ...draft.data, desc })}
        maxLength={HOMEBREW_DESC_MAX}
        rows={draft.kind === "spell" ? 5 : 3}
        placeholder={
          draft.kind === "spell"
            ? t("Each creature in a 15-foot cone must make a Dexterity saving throw, taking 3d6 fire damage on a failed save, or half as much on a successful one.")
            : t("What it is, in the words the players will read.")
        }
        hint={
          draft.kind === "spell"
            ? t("What players read. The engine reads the damage, the save and the damage type out of it only where the block above leaves them empty; \"What the table resolves\" says which it used.")
            : undefined
        }
      />

      {/* A spell's sits beside "What the table resolves" (SpellFields.tsx);
          an item's and a feat's under the words, which a feat's read
          weighs. */}
      {(draft.kind === "item" && draft.data.itemKind === "magic_item") || draft.kind === "feat" ? <BalanceReadout kind={draft.kind} name={draft.name} data={draft.data} /> : null}
      {draft.kind === "spell" || draft.kind === "item" || draft.kind === "feat" ? <EntryPrintedView kind={draft.kind} name={draft.name} data={draft.data} /> : null}

      {findings.length ? (
        <ul className="panel stagger space-y-1 rounded-lg p-3">
          {findings.map((finding, index) => {
            const { icon: Icon, className } = LEVEL_STYLE[finding.level];
            return (
              <li key={index} className={cn("flex items-start gap-1.5 text-xs", className)}>
                <Icon className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  {findingWords(finding, t)}
                  {finding.page ? (
                    <button
                      type="button"
                      onClick={() => setReading(finding.page ?? null)}
                      className="motion-press ml-1.5 inline-flex items-center gap-0.5 text-stone-500 underline-offset-2 hover:text-amber-200 hover:underline"
                    >
                      <BookOpen className="size-3" /> {t("the rule")}
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {reading ? <RulebookDialog open onOpenChange={(open) => !open && setReading(null)} startAt={reading} /> : null}

      {error ? <p role="alert" className="motion-shake text-xs text-red-400">{error}</p> : null}
      {notice ? <p role="status" className="live-in text-xs text-emerald-400">{notice}</p> : null}
      {!isNew ? (
        // Where it is offered, said once it is kept (workshop import audit F06).
        <p className="flex items-start gap-1.5 text-xs text-stone-400" data-testid="homebrew-availability">
          <Info className="mt-0.5 size-3.5 shrink-0 text-sky-300/70" aria-hidden="true" />
          <span>{homebrewAvailabilityT(t, draft.kind, archetypeParent(draft, workshopClasses))}</span>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          disabled={busy || refused || !draft.name.trim()}
          onClick={onSave}
          data-tour="homebrew-save"
          className={ui.btnPrimary}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {isNew ? t("Keep it", { context: "workshop.homebrew.save" }) : t("Save", { context: "workshop.party.save" })}
        </button>
        {!isNew ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={onDuplicate}
              className={ui.btnSecondary}
            >
              <Copy className="size-3.5" /> {t("Duplicate")}
            </button>
            {/* A PDF holds every kind; the other tools' files only these three. */}
            {onExport && (hostOffers(capabilities, "adventureBook") || draft.kind === "spell" || draft.kind === "item" || draft.kind === "feat") ? (
              <button type="button" disabled={busy} onClick={onExport} className={ui.btnSecondary} data-testid="homebrew-entry-export">
                <FileOutput className="size-3.5" /> {t("Export")}
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={onDelete}
              className={cn(ui.btnSmall, "ml-auto hover:border-red-500/50 hover:text-red-300")}
            >
              <Trash2 className="size-3.5" /> {t("Forget it")}
            </button>
            {versions}
          </>
        ) : null}
      </div>
    </div></PublishedReading.Provider>
  );
}

// The author's option pools, for a class or a subclass to teach.
function poolsOf(shelf: Array<{ id: string; kind: string; name: string }>): Array<{ id: string; name: string }> {
  return shelf.filter((entry) => entry.kind === "option_pool").map((entry) => ({ id: entry.id, name: entry.name }));
}

// A subclass's class, by name, and the level it picks its subclass at.
function archetypeParent(draft: HomebrewDraft, workshopClasses: Array<{ id: string; name: string; subclassLevel?: number }>): { name: string; subclassLevel: number | null } | undefined {
  if (draft.kind !== "archetype") return undefined;
  const classId = String(draft.data.classSlug ?? "");
  const own = workshopClasses.find((klass) => klass.id === classId);
  if (own) return { name: own.name, subclassLevel: own.subclassLevel ?? null };
  return classId ? { name: classId.charAt(0).toUpperCase() + classId.slice(1), subclassLevel: subclassLevelFor(classId) ?? null } : undefined;
}

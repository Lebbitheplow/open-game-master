"use client";

import { AlertTriangle, Eye, EyeOff, FileText, Loader2, Trash2, Users, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import { appendTerm, insertAt } from "@/lib/workshop/pickers";
import { AddFromList } from "@/components/ui/AddFromList";
import { Markdown } from "@/components/ui/Markdown";
import { LORE_BODY_MAX, LORE_STYLES, WORLD_LORE_CATEGORIES, loreBodyOver, type LoreLinkTarget, type LoreStyle, type WorldLoreCategory } from "@/lib/dm/world-lore-logic";
import { checkProseT } from "@/lib/workshop/prose-check";
import { LoreImageField, VisibilitySelect } from "@/app/workshop/lore/LoreFields";
import { LoreKeyFields } from "@/app/workshop/lore/LoreKeyFields";
import { CATEGORY_LABELS, type LoreDraft } from "@/app/workshop/lore/types";
import { useTableLanguages } from "@/components/useTableLanguages";
import { trainingLanguageLabel } from "@/lib/content/names";
import { fenceSelection } from "@/lib/dm/lore-fences-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import { searchNamed } from "@/lib/language/text-logic";
import { useLocale, useT } from "@/lib/locale";
import { formatNumber } from "@/lib/i18n/distance";
import { readBookText } from "@/lib/pdf-import/book-text";

// The binder's author form (docs/vtt-parity-implementation-plan.md
// sections 5.1 to 5.6): who reads it, how it is dressed, the picture and
// the PDF that ride with it, a [[ autocomplete as you type, and a live
// preview beside the text above lg and as a tab below it.

// Every chip here is ui.btnSmall trimmed to chip size; the lit colours say
// who reads the entry, so they stay per choice.
// The rows that hold them carry text-xs: a button inherits its font here.
const chip = cn(ui.btnSmall, "px-2.5 py-1.5 pointer-coarse:min-h-10");
const CATEGORY_OPTIONS = WORLD_LORE_CATEGORIES.map((category) => ({
  value: category,
  label: CATEGORY_LABELS[category],
  icon: { kind: "glyph" as const, key: "system-lore" },
}));

const STYLE_LABELS: Record<LoreStyle, string> = { plain: "Plain page", parchment: "Parchment", notice: "Notice" };

export function LoreEditorForm({
  draft,
  onChange,
  linkable,
  knownTags,
  members,
  targets,
  rows,
  saved,
}: {
  draft: LoreDraft;
  onChange: (next: LoreDraft) => void;
  linkable: Array<{ value: string; label: string }>;
  knownTags: string[];
  // The table, for the "some players" audience; absent in the workshop.
  members?: Array<{ userId: string; username: string }>;
  targets: LoreLinkTarget[];
  rows: boolean;
  // The entry being edited, when it is saved already: its rules PDF from
  // before the page read PDFs is read again here (attachment-text route).
  saved?: { campaignId: string; entryId: string; attachmentPath: string };
}) {
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState<"write" | "preview">("write");
  const [complete, setComplete] = useState<{ at: number; query: string } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const pdfRef = useRef<HTMLInputElement>(null);
  const t = useT();
  const locale = useLocale();
  const { languages } = useTableLanguages();
  // An older host would send the words to every player.
  const sealable = hostOffers(useCapabilities(), "sealedWriting");
  const [rereading, setRereading] = useState(false);
  // A rules PDF read only by the server's old reader (glyph codes for most
  // published books) is read once more by pdf.js the first time its entry
  // is opened, so the GM's rules search finds its words.
  useEffect(() => {
    if (!saved?.attachmentPath) return;
    let stopped = false;
    const base = `/api/campaigns/${saved.campaignId}/lore/${saved.entryId}/attachment-text`;
    void (async () => {
      try {
        const state = (await (await fetch(base)).json().catch(() => ({}))) as { read?: boolean; feedsRules?: boolean };
        if (stopped || state.read !== false || !state.feedsRules) return;
        setRereading(true);
        const pdf = await (await fetch(saved.attachmentPath)).blob();
        const text = await readBookText(pdf);
        if (!stopped && text.trim()) await fetch(base, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      } catch {
        // The old reading stays; the PDF itself is unchanged.
      } finally {
        if (!stopped) setRereading(false);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [saved?.campaignId, saved?.entryId, saved?.attachmentPath]);
  // The cap, said beside the text with what would be lost (issue #302);
  // the routes refuse the same way. The readability note is a heuristic
  // the author may dismiss.
  const overflow = loreBodyOver(draft.body);
  const prose = checkProseT(t, draft.body);
  const proseKey = prose.map((warning) => warning.kind).join(",");
  const [dismissed, setDismissed] = useState("");

  function insertLink(title: string) {
    const field = bodyRef.current;
    const at = complete ? complete.at : field?.selectionStart ?? draft.body.length;
    // A typed "[[que" is replaced whole; a picked link lands at the caret.
    const before = complete ? draft.body.slice(0, at) : draft.body.slice(0, at);
    const after = complete ? draft.body.slice(at + 2 + complete.query.length) : draft.body.slice(at);
    const next = insertAt(`${before}${after}`, before.length, `[[${title}]]`);
    onChange({ ...draft, body: next.text });
    setComplete(null);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(next.caret, next.caret);
    });
  }

  // The words the author selected become a passage in the language, or an
  // empty one opens where the caret stands, ready to be written in.
  function writeIn(language: string) {
    const field = bodyRef.current;
    const caret = field?.selectionStart ?? draft.body.length;
    const next = fenceSelection(draft.body, caret, field?.selectionEnd ?? caret, language);
    onChange({ ...draft, body: next.text });
    setComplete(null);
    setPreview("write");
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(next.from, next.to);
    });
  }

  // Typing "[[" opens the list; the letters after it filter; Escape closes.
  function onBodyChange(value: string, caret: number) {
    onChange({ ...draft, body: value });
    const open = value.lastIndexOf("[[", caret);
    if (open !== -1 && !value.slice(open, caret).includes("]]") && caret - open <= 40) {
      setComplete({ at: open, query: value.slice(open + 2, caret) });
    } else {
      setComplete(null);
    }
  }
  const suggestions = useMemo(() => {
    if (!complete) {
      return [];
    }
    // The nearest first, so the entry being typed is among the eight shown.
    return searchNamed(linkable, complete.query, (option) => [option.value]).slice(0, 8);
  }, [complete, linkable]);

  async function uploadPdf(file: File) {
    setPdfBusy(true);
    setPdfError("");
    try {
      // The words as pdf.js reads them, for the rules search: the server's
      // own reader cannot read most published books' fonts. A PDF the page
      // cannot read still uploads; the server reads what it can.
      const text = await readBookText(file).catch(() => "");
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
      });
      const response = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl, name: file.name, type: "application/pdf", ...(text ? { text } : {}) }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setPdfError(payload.error || t("That PDF would not upload."));
        return;
      }
      onChange({ ...draft, attachmentPath: payload.url });
    } catch {
      setPdfError(t("That PDF would not upload."));
    } finally {
      setPdfBusy(false);
    }
  }

  const textarea = (
    <div className="relative text-sm">
      <DictateField
        label={t("Lore entry")}
        onTranscript={(text) => {
          const next = appendDictation(draft.body, text, LORE_BODY_MAX);
          onBodyChange(next, next.length);
        }}
      >
        <textarea
          ref={bodyRef}
          value={draft.body}
          onChange={(event) => onBodyChange(event.target.value, event.target.selectionStart ?? event.target.value.length)}
          onKeyDown={(event) => {
            if (!complete) {
              return;
            }
            if (event.key === "Escape") {
              setComplete(null);
            } else if (event.key === "Enter" && suggestions[0]) {
              event.preventDefault();
              insertLink(suggestions[0].value);
            }
          }}
          rows={rows ? 10 : 5}
          maxLength={LORE_BODY_MAX}
          placeholder={"What is established about it...\n\n# Headings, **bold**, - lists, [[The Mill]] to link, [[1d6]] to roll, and :::secret ... ::: for what only you read."}
          data-tour="lore-body"
          className={cn(ui.input, "leading-5")}
        />
      </DictateField>
      <div className="mt-1 flex flex-wrap items-start justify-between gap-x-3 gap-y-1 text-[11px]">
        <span className={cn("font-mono", overflow ? "text-red-400" : draft.body.length > LORE_BODY_MAX * 0.8 ? "text-amber-300" : "text-stone-500")} data-testid="lore-length">
          {draft.body.length.toLocaleString("en-US")} / {LORE_BODY_MAX.toLocaleString("en-US")}
        </span>
        {overflow ? (
          <span className="motion-shake w-full text-red-400" role="alert">
            {t("This entry is {length} characters; the limit is {max}. The last {over} would be lost: \"{lost}\".", { length: formatNumber(locale, overflow.length), max: formatNumber(locale, overflow.max), over: formatNumber(locale, overflow.over), lost: overflow.lost })}{" "}
            {t("Shorten it to save.")}
          </span>
        ) : null}
        {prose.length && dismissed !== proseKey ? (
          <span className="reveal flex w-full items-start gap-1.5 text-amber-300/90" data-testid="prose-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t("This may read oddly:")} {prose.map((warning) => warning.message).join(" ")}
              {prose[0].samples[0] ? ` ${t("For example: {sample}", { sample: prose[0].samples[0] })}` : ""} {t("It may have been written this way; nothing is changed.")}{" "}
              <button type="button" onClick={() => setDismissed(proseKey)} className="underline">
                {t("Dismiss")}
              </button>
            </span>
          </span>
        ) : null}
      </div>
      {complete && suggestions.length ? (
        <ul role="listbox" className="panel fx-pop absolute left-2 top-full z-20 mt-0.5 w-64 rounded-lg p-1 text-xs shadow-elev-2">
          {suggestions.map((option, index) => (
            <li key={option.value}>
              <button
                type="button"
                onClick={() => insertLink(option.value)}
                className={cn(ui.btnSmall, "w-full border-transparent bg-transparent text-left shadow-none", index === 0 && "bg-amber-400/10 text-amber-100")}
              >
                <GameIcon icon={{ kind: "glyph", key: "system-lore" }} size="size-5" />
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
  const previewPane = (
    <div className="panel min-h-24 rounded-lg p-3">
      {draft.body.trim() ? (
        <Markdown source={draft.body} targets={targets} style={draft.style} dmView />
      ) : (
        <p className="text-xs italic text-stone-500">{t("Nothing to show yet.")}</p>
      )}
    </div>
  );

  return (
    <>
      <SectionHead title={t("The entry")} glyph="system-lore" className="mb-0" />
      <div className="flex flex-wrap gap-1.5 sm:flex-nowrap" data-tour="lore-title">
        <span className="w-full sm:w-48 sm:shrink-0">
          <Select<WorldLoreCategory>
            label={t("Category")}
            value={draft.category}
            onChange={(category) => onChange({ ...draft, category })}
            options={CATEGORY_OPTIONS}
          />
        </span>
        <input
          value={draft.title}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
          maxLength={120}
          placeholder={t("Title (The Ashen League, The Sundering...)")}
          className={cn(ui.input, "min-w-0 flex-1")}
        />
      </div>
      <div data-pill-group="" className="flex items-center gap-1.5 text-xs lg:hidden">
        {(["write", "preview"] as const).map((tab) => (
          <button data-on={preview === tab ? "" : undefined}
            key={tab}
            type="button"
            aria-pressed={preview === tab}
            onClick={() => setPreview(tab)}
            className={cn(chip, preview === tab ? "border-amber-700 bg-amber-950/40 text-amber-100" : "")}
          >
            {tab === "write" ? t("Write") : t("Preview")}
          </button>
        ))}
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        <div className={cn(preview === "preview" && "hidden lg:block")}>{textarea}</div>
        <div className={cn(preview === "write" && "hidden lg:block")}>{previewPane}</div>
      </div>
      {linkable.length ? (
        <div className="reveal flex flex-wrap items-center gap-1.5" data-tour="lore-link">
          <AddFromList prompt={t("Link another entry")} options={linkable} onPick={insertLink} />
          <span className="text-[11px] text-stone-500">{t("Or type [[ and the first letters.")}</span>
        </div>
      ) : null}
      {sealable ? (
        <div className="reveal flex flex-wrap items-center gap-1.5" data-testid="lore-language">
          <AddFromList className="pr-7" prompt={t("Write in a language")} options={languages.map((language) => ({ value: language, label: trainingLanguageLabel(language, locale) }))} onPick={writeIn} />
          <span className="text-[11px] text-stone-500">{t("Select the words first. Only players whose hero reads the language see them.")}</span>
        </div>
      ) : null}
      <SectionHead title={t("Who reads it")} glyph="tab-party" className="mb-0 pt-1" />
      <VisibilitySelect value={draft.visibility} onChange={(visibility) => onChange({ ...draft, visibility })} />
      {draft.visibility === "party" && draft.told ? (
        <p className="text-[11px] text-sky-200" data-testid="lore-told-to">
          {t("A secret told to some characters: whoever plays them reads this. Tell more of them, or the rest of the party, from the world's Secrets.")}
        </p>
      ) : draft.visibility === "party" && members?.length ? (
        <AudienceSelect
          audience={draft.audience}
          members={members}
          onChange={(audience) => onChange({ ...draft, audience })}
        />
      ) : null}
      <SectionHead title={t("How it is dressed")} glyph="tab-handout" className="mb-0 pt-1" />
      <div data-pill-group="" className="flex flex-wrap items-center gap-1.5 text-xs">
        {LORE_STYLES.map((style) => (
          <button data-on={draft.style === style ? "" : undefined}
            key={style}
            type="button"
            aria-pressed={draft.style === style}
            onClick={() => onChange({ ...draft, style })}
            className={cn(chip, draft.style === style ? "border-amber-700 bg-amber-950/40 text-amber-100" : "")}
          >
            {t(STYLE_LABELS[style])}
          </button>
        ))}
        <span className="text-[11px] text-stone-500">{t("How it reads when shown.")}</span>
      </div>
      <LoreImageField imagePath={draft.imagePath} onChange={(imagePath) => onChange({ ...draft, imagePath })} />
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <input
          ref={pdfRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void uploadPdf(file);
            }
            event.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={pdfBusy}
          onClick={() => pdfRef.current?.click()}
          className={chip}
        >
          {pdfBusy ? <Loader2 className="size-3 animate-spin" /> : <FileText className="size-3" />}
          {draft.attachmentPath ? t("Replace the PDF") : t("Attach a PDF")}
        </button>
        {draft.attachmentPath ? (
          <>
            {typeof window !== "undefined" && window.odm?.openDocument ? (
              // In the apps a link would open the system browser without the
              // session; the shell fetches it with the session instead.
              <button
                type="button"
                onClick={() => void window.odm?.openDocument?.(draft.attachmentPath ?? "")}
                className="text-[11px] text-amber-200 underline"
              >
                {t("Open it")}
              </button>
            ) : (
              <a href={draft.attachmentPath} target="_blank" rel="noreferrer" className="text-[11px] text-amber-200 underline">
                {t("Open it")}
              </a>
            )}
            <button type="button" onClick={() => onChange({ ...draft, attachmentPath: "" })} className={chip}>
              <Trash2 className="size-3" /> {t("Take it away", { context: "workshop.lore.takeAway" })}
            </button>
          </>
        ) : null}
        <span className="text-[11px] text-stone-500">
          {pdfBusy ? t("Reading the PDF's words for the rules search...") : rereading ? t("Reading this PDF again so the rules search finds its words...") : <>{t("Tag it \"rules\" and the GM can quote it.")}</>}
        </span>
        {pdfError ? <span className="motion-shake inline-block text-[11px] text-red-400">{pdfError}</span> : null}
      </div>
      <SectionHead title={t("Tags")} glyph="tab-facts" className="mb-0 pt-1" />
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          value={draft.tags}
          onChange={(event) => onChange({ ...draft, tags: event.target.value })}
          placeholder={t("Tags, comma separated (optional)")}
          className={cn(ui.input, "min-w-40 flex-1")}
        />
        <AddFromList prompt={t("Add a tag you already use")} options={knownTags} onPick={(tag) => onChange({ ...draft, tags: appendTerm(draft.tags, tag) })} />
      </div>
      <LoreKeyFields
        aliases={draft.aliases}
        priority={draft.priority}
        onAliases={(aliases) => onChange({ ...draft, aliases })}
        onPriority={(priority) => onChange({ ...draft, priority })}
      />
    </>
  );
}

// The third chip (section 5.1): the table, or some of it by name.
function AudienceSelect({
  audience,
  members,
  onChange,
}: {
  audience: string[] | null;
  members: Array<{ userId: string; username: string }>;
  onChange: (audience: string[] | null) => void;
}) {
  const t = useT();
  const some = audience !== null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <button
        type="button"
        aria-pressed={!some}
        onClick={() => onChange(null)}
        className={cn(chip, !some ? "border-emerald-700 bg-emerald-950/40 text-emerald-200" : "")}
      >
        <Users className="size-3" /> {t("Everyone")}
      </button>
      <button
        type="button"
        aria-pressed={some}
        onClick={() => onChange(some ? audience : [])}
        className={cn(chip, some ? "border-sky-700 bg-sky-950/40 text-sky-200" : "")}
      >
        <Eye className="size-3" /> {t("Some players")}
      </button>
      {some
        ? members.map((member) => {
            const on = audience.includes(member.userId);
            return (
              <button
                key={member.userId}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? audience.filter((id) => id !== member.userId) : [...audience, member.userId])}
                className={cn(chip, on ? "border-sky-600 bg-sky-950/60 text-sky-100" : "text-stone-500")}
              >
                {on ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                {member.username}
              </button>
            );
          })
        : null}
      {some && audience.length === 0 ? (
        <span className="flex items-center gap-1 text-[11px] text-amber-300">
          <X className="size-3" /> {t("Pick at least one, or it reads as everyone.")}
        </span>
      ) : null}
    </div>
  );
}

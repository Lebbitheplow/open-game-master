"use client";

import { appNotice } from "@/components/ui/ConfirmDialog";
import { FileUp, Loader2 } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { ui } from "@/lib/ui";
import { MAX_BUNDLE_BYTES } from "@/lib/workshop/bundle";
import { navigateTo } from "@/lib/navigation";
import { BundlePreview, kindsOf, type BundlePreviewData } from "@/app/workshop/BundlePreview";
import { useT, useTp } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { FileRead } from "@/lib/format-import/format-logic";

// The checklist and the readers load when a file of another tool's is
// picked, not with the shelf: most visits never open one.
const FileImportReview = lazy(() => import("@/app/workshop/file-import/FileImportReview").then((module) => ({ default: module.FileImportReview })));

// The file types the picker offers, beside a bundle's .json.
const FILE_ACCEPT = ".json,.xml,.yaml,.yml,.md,application/json,text/xml,application/xml";

// Opening somebody else's workshop, or a world from WorldForge: its JSON
// export opens the same way, its world landing in the new workshop's
// WorldForge (src/lib/db/world-forge-io.ts).
//
// Two steps on purpose. The preview reads the file and validates it without
// writing anything, so what a DM agrees to is a named thing with counts and
// a licensing notice rather than a filename. The second press is what
// creates the workshop. The preview card is BundlePreview.tsx, which an
// addon's import ends on too.
//
// The same button takes the files other tools write (5etools homebrew
// JSON, Improved Initiative JSON, Fight Club 5e XML, Fantasy Statblocks
// YAML, src/lib/format-import): read in the page, a step before the
// preview lists their entries to tick (file-import/FileImportReview.tsx),
// and the ticked ones become a bundle that goes through the same preview
// and checks. One door for every file, so nobody has to know which format
// is which before they pick it.

// `label` and `className` let the hub header show the same control as a
// small "Import a bundle" action; the shelf keeps the defaults.
export function ImportBundleButton({
  label,
  className = ui.btnSecondary,
}: {
  label?: string;
  className?: string;
} = {}) {
  const t = useT();
  const tp = useTp();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<BundlePreviewData | null>(null);
  // Which kinds to take. Everything the bundle offers, until unticked.
  const [kinds, setKinds] = useState<string[]>([]);
  // The importer's workshop a chapter's shared records link to, or "" to
  // bring them in as this workshop's own.
  const [sharedWorkshopId, setSharedWorkshopId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Another tool's file, read and waiting for its entries to be ticked.
  const [foreign, setForeign] = useState<{ read: FileRead; fileName: string } | null>(null);
  const [reading, setReading] = useState("");
  // What the entry step wants said on the preview.
  const [notes, setNotes] = useState<string[]>([]);
  const formats = hostOffers(useCapabilities(), "fileFormats");

  async function post(body: Record<string, unknown>) {
    const response = await fetch("/api/workshops/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {
      // The browser's own words ("Failed to fetch") say nothing to anybody.
      throw new Error(t("Could not reach the server. Nothing was imported; try again."));
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error ?? t("That bundle could not be read."));
    }
    return data;
  }

  async function pick(file: File | undefined) {
    if (!file) {
      return;
    }
    setError("");
    setPreview(null);
    setForeign(null);
    setNotes([]);
    // Checked here as well as on the server: reading a gigabyte into memory
    // to be told no is a bad experience even when the answer is correct.
    if (file.size > MAX_BUNDLE_BYTES) {
      setError(t("That file is larger than {limit} MB.", { limit: MAX_BUNDLE_BYTES / 1024 / 1024 }));
      return;
    }
    setBusy(true);
    try {
      const contents = await file.text();
      if (formats) {
        // Another tool's file is read here, a few entries at a time; a
        // workshop bundle or a WorldForge world reads as none of them.
        setReading(t("Reading {file}...", { file: file.name }));
        const reader = await import("@/lib/format-import/read-file-logic");
        const read = await reader.readImportFile(file.name, contents).catch((thrown: unknown) => {
          throw new Error(thrown instanceof Error ? t(thrown.message) : t("That file could not be read."));
        });
        setReading("");
        if (read) {
          setForeign({ read, fileName: file.name });
          return;
        }
        if (!/^\s*[[{]/.test(contents.replace(/^\uFEFF/, ""))) {
          throw new Error(t("That is not a file this import reads. It takes a workshop bundle, a world from WorldForge, or a file from 5etools, Improved Initiative, Fight Club 5e or Fantasy Statblocks. A Word, Markdown or text document goes through Import an adventure."));
        }
      }
      const data = await post({ text: contents, preview: true });
      setText(contents);
      setPreview(data);
      setKinds(kindsOf(data));
      setSharedWorkshopId((data as BundlePreviewData).sharedHomes?.[0]?.id ?? "");
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : t("That bundle could not be read."));
    } finally {
      setBusy(false);
      setReading("");
    }
  }

  // The ticked entries of another tool's file, as a bundle, to the same
  // preview a bundle file opens on.
  async function previewConverted(bundleText: string, said: string[]) {
    setBusy(true);
    setError("");
    try {
      const data = await post({ text: bundleText, preview: true });
      setText(bundleText);
      setNotes(said);
      setPreview(data);
      setKinds(kindsOf(data));
      setSharedWorkshopId("");
      setForeign(null);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : t("That bundle could not be read."));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const data = await post({ text, kinds, sharedWorkshopId });
      // Arrivals kept beside the importer's own entries of the same name,
      // said before the new workshop opens (workshop-bundle-shelf.ts).
      const shelf = (data as { shelf?: { renamed?: string[]; refused?: string[] } }).shelf;
      const renamed = (shelf?.renamed ?? []).filter(Boolean);
      if (renamed.length) {
        await appNotice(t("{list} The new workshop's Cast, fights and pregens use these names; your other workshops are unchanged.", { list: renamed.join(" ") }), t("Kept beside your own"));
      }
      // An entry this server refuses, with why, rather than lost unsaid.
      const refused = (shelf?.refused ?? []).filter(Boolean);
      if (refused.length) {
        await appNotice(tp("{list} The rest of the workshop came in without it.", "{list} The rest of the workshop came in without them.", { count: refused.length, list: refused.join(" ") }), t("Left out"));
      }
      navigateTo(`/workshop/${data.workshopId}`);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : t("That bundle could not be imported."));
      setBusy(false);
    }
  }

  return (
    <div data-testid="bundle-import">
      <input
        ref={input}
        type="file"
        accept={formats ? FILE_ACCEPT : "application/json,.json"}
        className="hidden"
        onChange={(event) => {
          void pick(event.target.files?.[0]);
          // The same file picked again, after a Cancel, is a new pick.
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className={className}
        title={formats ? t("A workshop bundle, a world from WorldForge, or a file from 5etools, Improved Initiative, Fight Club 5e or Fantasy Statblocks") : t("A workshop bundle, or a world exported from WorldForge")}
      >
        {busy && !preview ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <FileUp className="size-4" />
        )}
        {label ?? (formats ? t("Import from a file") : t("Open a bundle"))}
      </button>

      {reading ? (
        <p role="status" className="reveal mt-2 text-sm text-stone-400">
          {reading}
        </p>
      ) : null}
      {error ? <p className="motion-shake mt-2 text-sm text-red-300">{error}</p> : null}

      {foreign && !preview ? (
        <Suspense fallback={<Loader2 className="mt-3 size-4 animate-spin text-stone-500" aria-label={t("Opening the file...")} />}>
          <FileImportReview
          read={foreign.read}
          fileName={foreign.fileName}
          busy={busy}
          onReady={(bundleText, said) => void previewConverted(bundleText, said)}
          onCancel={() => setForeign(null)}
          />
        </Suspense>
      ) : null}

      {preview ? (
        <BundlePreview
          preview={preview}
          kinds={kinds}
          onKinds={setKinds}
          sharedWorkshopId={sharedWorkshopId}
          onSharedWorkshopId={setSharedWorkshopId}
          busy={busy}
          notes={notes}
          onConfirm={() => void confirm()}
          onCancel={() => {
            setPreview(null);
            setText("");
            setNotes([]);
          }}
        />
      ) : null}
    </div>
  );
}

"use client";

import { useId, useMemo, useState } from "react";
import { FileSpreadsheet, Undo2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { csvToTableText, readCsv, type CsvColumns } from "@/lib/dm/roll-table-csv-logic";
import { dieForTable, parseRollTable } from "@/lib/dm/roll-table-logic";
import { useT, useTp } from "@/lib/locale";

// A table out of a spreadsheet: a .csv file, or cells copied from a sheet
// and pasted. The reader finds the columns (roll-table-csv-logic.ts); this
// shows what it found, the rows they make and every row it had to leave
// out, and writes nothing until the author presses Use these rows, which
// fills the table's rows box like a paste would.

const MAX_FILE_BYTES = 1_000_000;
const PREVIEW_ROWS = 12;

export function SpreadsheetImport({ current, onUse }: { current: string; onUse: (text: string) => void }) {
  const t = useT();
  const tp = useTp();
  const fileId = useId();
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState("");
  const [fileError, setFileError] = useState("");
  // The author's corrections over what the reader guessed, cleared when a
  // new sheet comes in.
  const [columns, setColumns] = useState<CsvColumns | null>(null);
  const [header, setHeader] = useState<boolean | null>(null);
  // The rows box as it was before the last Use these rows, for Undo.
  const [before, setBefore] = useState<string | null>(null);

  const read = useMemo(() => (raw.trim() ? readCsv(raw) : null), [raw]);
  const shownRead = read ? { ...read, header: header ?? read.header } : null;
  const picked = columns ?? read?.columns ?? null;
  const outcome = shownRead && picked ? csvToTableText(shownRead, picked) : null;
  const entries = outcome?.text ? parseRollTable(outcome.text) : [];

  function take(text: string) {
    setRaw(text);
    setColumns(null);
    setHeader(null);
  }

  async function onFile(file: File | undefined) {
    setFileError("");
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError(t("That file is over 1 MB. A roll table keeps 100 rows; save the sheet with just those."));
      return;
    }
    take(await file.text());
  }

  const columnOptions = (shownRead?.titles ?? []).map((title, index) => ({ value: String(index), label: title }));
  const noneOption = { value: "-1", label: t("None") };
  const setColumn = (key: keyof CsvColumns, value: string) => {
    if (!picked) return;
    const next = { ...picked, [key]: Number(value) };
    // A column is one thing: picking it for one role takes it off another.
    for (const other of ["range", "weight", "result"] as const) {
      if (other !== key && next[other] === next[key]) next[other] = -1;
    }
    setColumns(next);
  };

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" onClick={() => setOpen(true)} className={cn(ui.btnSmall, "min-h-10 gap-1.5 px-3 text-xs")} data-testid="spreadsheet-open">
          <FileSpreadsheet className="size-3.5" aria-hidden="true" />
          {t("From a spreadsheet")}
        </button>
        {before !== null ? (
          <span role="status" className="live-in flex items-center gap-1.5 text-xs text-stone-400">
            {t("Rows filled in from the spreadsheet.")}
            <button
              type="button"
              onClick={() => {
                onUse(before);
                setBefore(null);
              }}
              className={cn(ui.btnSmall, "min-h-10 gap-1 px-2 text-xs")}
            >
              <Undo2 className="size-3.5" aria-hidden="true" /> {t("Undo")}
            </button>
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <section className="reveal space-y-2 rounded-lg border border-stone-800 bg-stone-950/40 p-2.5" aria-label={t("Rows from a spreadsheet")} data-testid="spreadsheet-import">
      <p className="text-[11px] leading-snug text-stone-400">
        {t("Choose a .csv file, or copy the cells out of your sheet and paste them here. The columns for the roll, a weight and the result are found for you.")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={fileId} className={cn(ui.btnSmall, "min-h-10 cursor-pointer px-3 text-xs focus-within:ring-2 focus-within:ring-amber-400/40")}>
          {t("Choose a file")}
          <input id={fileId} type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" className="sr-only" onChange={(event) => void onFile(event.target.files?.[0])} />
        </label>
        <button type="button" onClick={() => { setOpen(false); take(""); }} className={cn(ui.btnSmall, "min-h-10 px-3 text-xs")}>
          {t("Close", { context: "action.close" })}
        </button>
      </div>
      {fileError ? <p role="alert" className="motion-shake text-xs text-red-400">{fileError}</p> : null}
      <textarea
        value={raw}
        onChange={(event) => take(event.target.value)}
        rows={4}
        placeholder={t("d6\tResult\n1-2\tA goblin patrol\n3-6\tNothing stirs")}
        aria-label={t("Spreadsheet cells")}
        className={cn(ui.input, "resize-y font-code text-xs")}
      />
      {shownRead && picked ? (
        <div className="reveal space-y-2">
          <div className="grid gap-1.5 sm:grid-cols-3">
            <label className="space-y-0.5 text-[11px] text-stone-400">
              <span>{t("Roll column")}</span>
              <Select value={String(picked.range)} label={t("Which column holds the roll")} size="sm" onChange={(value) => setColumn("range", value)} options={[noneOption, ...columnOptions]} />
            </label>
            <label className="space-y-0.5 text-[11px] text-stone-400">
              <span>{t("Weight column")}</span>
              <Select value={String(picked.weight)} label={t("Which column holds a weight")} size="sm" onChange={(value) => setColumn("weight", value)} options={[noneOption, ...columnOptions]} />
            </label>
            <label className="space-y-0.5 text-[11px] text-stone-400">
              <span>{t("Result column")}</span>
              <Select value={String(picked.result)} label={t("Which column holds the result")} size="sm" onChange={(value) => setColumn("result", value)} options={columnOptions} />
            </label>
          </div>
          <span className="flex min-h-10 items-center gap-2 text-xs text-stone-300">
            <Switch on={shownRead.header} onChange={(next) => setHeader(next)} label={t("The first row is column titles")} />
            {t("The first row is column titles")}
          </span>
          {entries.length ? (
            <div className="space-y-1" data-testid="spreadsheet-preview">
              <p className="text-[11px] text-stone-400">
                {tp("{count} row, rolled on a d{sides}.", "{count} rows, rolled on a d{sides}.", { count: entries.length, sides: dieForTable(entries) })}
              </p>
              <ol className="stagger max-h-48 space-y-0.5 overflow-y-auto overscroll-contain rounded-md border border-stone-800 p-1.5 text-xs text-stone-300">
                {entries.slice(0, PREVIEW_ROWS).map((entry, index) => (
                  <li key={index} className="flex gap-2">
                    <span className="w-12 shrink-0 text-right font-display text-amber-300/80">{entry.min === entry.max ? entry.min : `${entry.min}-${entry.max}`}</span>
                    <span className="min-w-0">{entry.text}</span>
                  </li>
                ))}
                {entries.length > PREVIEW_ROWS ? (
                  <li className="text-stone-500">{tp("and {count} more", "and {count} more", { count: entries.length - PREVIEW_ROWS })}</li>
                ) : null}
              </ol>
            </div>
          ) : null}
          {outcome?.problems.length ? (
            <ul className="stagger space-y-0.5 text-[11px] text-amber-300" aria-label={t("Rows with a problem")} data-testid="spreadsheet-problems">
              {outcome.problems.map((problem, index) => (
                <li key={index}>{problem.message}</li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            disabled={!entries.length}
            onClick={() => {
              if (!outcome) return;
              setBefore(current);
              onUse(outcome.text);
              setOpen(false);
              take("");
            }}
            className={cn(ui.btnPrimary, "min-h-10 text-xs")}
          >
            {t("Use these rows")}
          </button>
        </div>
      ) : null}
    </section>
  );
}

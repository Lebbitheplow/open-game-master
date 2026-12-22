"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardPaste, Loader2, TriangleAlert } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import { crLabel } from "@/lib/bestiary/derive-cr";
import { PASTE_MAX, type PasteKind } from "@/lib/paste-import/paste-logic";
import type { PastePreview } from "@/lib/paste-import/paste";
import { provenanceWords } from "@/app/workshop/ProvenanceLine";

// "Paste a stat block": one creature, spell or magic item as text from
// anywhere, read with no model (src/lib/paste-import), shown beside what
// was understood, the lines it could not read marked for the author to fix,
// and landed as an ordinary unsaved draft in the editor for its kind. The
// kind is guessed from the text and the author can correct it; a creature
// is set beside its closest SRD 5.1 creatures, as the PDF import's Match to
// SRD 5.1 does, and the pasted numbers stay unless the author picks one.

type T = (key: string, vars?: Record<string, string | number>) => string;

const KIND_WORDS = (t: T): Record<PasteKind, string> => ({ monster: t("Creature"), spell: t("Spell"), item: t("Magic item") });

// Where a kind is made: the Bestiary for creatures, Homebrew for the rest.
export const pasteFamily = (kind: PasteKind): "bestiary" | "homebrew" => (kind === "monster" ? "bestiary" : "homebrew");

export function PasteStatBlock({
  open,
  onOpenChange,
  startKind = null,
  family,
  onLand,
  onElsewhere,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The kind it was opened for (Create's "Paste a spell", Homebrew's Spells
  // shelf): what the picker shows before anything is pasted. The text
  // decides once there is some, until the author picks.
  startKind?: PasteKind | null;
  // The tool it is open in. A kind made in the other tool goes there
  // through `onElsewhere`, or is not offered where there is no way there.
  family: "bestiary" | "homebrew";
  onLand: (preview: PastePreview) => void;
  onElsewhere?: (preview: PastePreview) => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  // The author's own pick of the kind; until they pick, the text decides.
  const [kind, setKind] = useState<PasteKind | null>(null);
  const [srd, setSrd] = useState<string | null>(null);
  const [answered, setPreview] = useState<PastePreview | null>(null);
  const [reading, setReading] = useState(false);
  const [failure, setError] = useState("");
  const asked = useRef(0);
  const area = useRef<HTMLTextAreaElement>(null);

  // A fresh paste each time it opens on a kind of its own.
  const [openedFor, setOpenedFor] = useState<{ open: boolean; kind: PasteKind | null }>({ open, kind: startKind });
  if (openedFor.open !== open || openedFor.kind !== startKind) {
    setOpenedFor({ open, kind: startKind });
    if (open) {
      setKind(null);
      setSrd(null);
    }
  }

  // Read as the author types, a beat after they stop.
  useEffect(() => {
    if (!open || !text.trim()) return;
    const mine = ++asked.current;
    const timer = window.setTimeout(async () => {
      setReading(true);
      try {
        const response = await fetch("/api/homebrew/paste", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, ...(kind ? { kind } : {}), srd }),
        });
        const payload = (await response.json().catch(() => ({}))) as { preview?: PastePreview; error?: string };
        if (mine !== asked.current) return;
        if (!response.ok || !payload.preview) {
          setError(payload.error ?? t("That could not be read. Try again."));
          return;
        }
        setError("");
        setPreview(payload.preview);
      } catch {
        if (mine === asked.current) setError(t("Could not reach the server. Nothing was lost; try again."));
      } finally {
        if (mine === asked.current) setReading(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [open, text, kind, srd, t]);

  // Emptied, the box has nothing read: the last answer is not shown.
  const preview = text.trim() ? answered : null;
  const error = text.trim() ? failure : "";
  const words = KIND_WORDS(t);
  const shownKind = kind ?? preview?.guessed ?? startKind ?? (family === "bestiary" ? "monster" : "item");
  const unread = (preview?.lines ?? []).filter((line) => line.state === "unread");
  const ready = Boolean(preview && preview.name && (preview.monster || preview.entry));
  const elsewhere = preview ? pasteFamily(preview.kind) !== family : false;
  const kinds: PasteKind[] = onElsewhere ? ["monster", "spell", "item"] : family === "bestiary" ? ["monster"] : ["spell", "item"];

  // The line in the box, selected, so the author fixes it where it is.
  function pickLine(n: number) {
    const box = area.current;
    if (!box) return;
    const lines = text.split("\n");
    const start = lines.slice(0, n - 1).reduce((sum, line) => sum + line.length + 1, 0);
    box.focus();
    box.setSelectionRange(start, start + (lines[n - 1]?.length ?? 0));
  }

  function land() {
    if (!preview || !ready) return;
    if (elsewhere) onElsewhere?.(preview);
    else onLand(preview);
    setText("");
    setPreview(null);
    setKind(null);
    setSrd(null);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("Paste a stat block")}
      className="top-0 h-dvh max-h-none rounded-none pt-[max(0.5rem,env(safe-area-inset-top))] lg:top-1/2 lg:h-auto lg:max-h-[92vh] lg:w-[min(96vw,64rem)] lg:rounded-xl"
    >
      <div className="flex flex-col gap-3 overflow-y-auto pb-2" data-testid="paste-statblock">
        <p className="text-xs text-stone-400">
          {t("Paste one creature, spell or magic item: text copied out of a PDF, a forum post, a Homebrewery block or a web page. It is read here with no model and opens as a draft you can change before you keep it.")}
        </p>
        <div className="grid gap-3 lg:grid-cols-2">
          <section className="flex min-w-0 flex-col gap-2" aria-label={t("Your text")}>
            <label className="flex flex-col gap-1">
              <span className="font-display text-[11px] tracking-[0.1em] text-amber-300/85">{t("The text")}</span>
              <textarea
                ref={area}
                value={text}
                onChange={(event) => setText(event.target.value.slice(0, PASTE_MAX))}
                rows={14}
                spellCheck={false}
                placeholder={t("Goblin Scout\nSmall humanoid, neutral\nArmor Class 13\nHit Points 9 (2d6 + 2)\n...")}
                className={cn(ui.input, "min-h-56 font-mono text-xs leading-relaxed")}
                data-testid="paste-text"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-stone-400">{t("Read as")}</span>
              <SegmentedControl
                options={kinds.map((value) => ({ value, label: words[value] }))}
                value={kinds.includes(shownKind) ? shownKind : kinds[0]}
                onChange={(value) => {
                  setKind(value);
                  setSrd(null);
                }}
                size="sm"
                label={t("What the text is")}
              />
              {preview && !kind ? (
                <span key={preview.guessed} className="live-in text-[11px] text-stone-500" data-testid="paste-guessed">
                  {t("Guessed from the text")}
                </span>
              ) : null}
            </div>
            {unread.length ? (
              <div className="reveal flex flex-col gap-1" data-testid="paste-unread">
                <p className="flex items-center gap-1.5 text-[11px] text-amber-200/90">
                  <TriangleAlert className="size-3.5" aria-hidden="true" />
                  {t("Lines it could not read ({count}). Pick one to fix it in the text.", { count: unread.length })}
                </p>
                <ul className="stagger-up flex flex-col gap-1">
                  {unread.slice(0, 20).map((line) => (
                    <li key={`${line.n}:${line.text}`}>
                      <button
                        type="button"
                        onClick={() => pickLine(line.n)}
                        className="motion-press flex min-h-10 w-full items-start gap-2 rounded-md border-l-2 border-amber-400/70 bg-amber-500/10 px-2 py-1.5 text-left font-mono text-[11px] text-amber-100 hover:bg-amber-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
                      >
                        <span className="shrink-0 text-amber-300/70">{t("Line {n}", { n: line.n })}</span>
                        <span className="min-w-0 break-words">{line.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="panel flex min-w-0 flex-col gap-2 rounded-lg p-3" aria-label={t("What it read")} aria-live="polite" aria-busy={reading}>
            <p className="flex items-center gap-2 font-display text-[11px] tracking-[0.1em] text-amber-300/85">
              {t("What it read")}
              {reading ? <Loader2 className="size-3.5 animate-spin text-stone-500" aria-hidden="true" /> : null}
            </p>
            {!preview ? (
              <p className="flex items-center gap-2 text-xs text-stone-500" data-testid="paste-empty">
                <ClipboardPaste className="size-4" aria-hidden="true" />
                {t("Paste a block on the left to see what it reads.")}
              </p>
            ) : (
              <div key={`${preview.kind}:${preview.name}`} className="live-in flex flex-col gap-2" data-testid="paste-preview">
                <p className="font-display text-base tracking-wide text-amber-50" data-testid="paste-name">
                  {preview.name || t("No name yet")}
                </p>
                {preview.monster ? <CreatureRead preview={preview} t={t} /> : null}
                {preview.entry ? <EntryRead preview={preview} t={t} /> : null}
                <p className="text-[11px] text-stone-500">{provenanceWords(t, preview.provenance)}</p>
                {preview.notes.length ? (
                  <ul className="stagger space-y-1">
                    {preview.notes.map((note) => (
                      <li key={note} className="text-xs text-stone-300">
                        {note}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {preview.match && preview.match.options.length ? (
                  <fieldset className="flex flex-col gap-1" data-testid="paste-match">
                    <legend className="mb-1 font-display text-[11px] tracking-[0.1em] text-amber-300/85">{t("Match to SRD 5.1")}</legend>
                    <MatchChoice label={t("Keep the pasted numbers")} detail={t("Its own block, as pasted")} checked={!srd} onPick={() => setSrd(null)} />
                    {preview.match.options.map((option) => (
                      <MatchChoice
                        key={option.name}
                        label={option.name}
                        detail={[option.detail, option.name === preview.match?.suggested ? (preview.match.how === "name" ? t("same name") : t("closest")) : ""].filter(Boolean).join(" · ")}
                        checked={srd === option.name}
                        onPick={() => setSrd(option.name)}
                      />
                    ))}
                  </fieldset>
                ) : null}
              </div>
            )}
            {error ? (
              <p role="alert" className="motion-shake text-xs text-red-400">
                {error}
              </p>
            ) : null}
          </section>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={land} disabled={!ready || reading || (elsewhere && !onElsewhere)} className={ui.btnPrimary} data-testid="paste-land">
            {elsewhere ? (preview?.kind === "monster" ? t("Open it in the Bestiary") : t("Open it in Homebrew")) : t("Make the draft")}
          </button>
          <button type="button" onClick={() => onOpenChange(false)} className={ui.btnSecondary}>
            {t("Cancel")}
          </button>
          <span className="text-[11px] text-stone-500">{t("Nothing is kept until you keep the draft.")}</span>
        </div>
      </div>
    </Sheet>
  );
}

function MatchChoice({ label, detail, checked, onPick }: { label: string; detail: string; checked: boolean; onPick: () => void }) {
  return (
    <label className={cn("motion-press flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors", checked ? "border-amber-500/60 bg-amber-500/10 text-amber-50" : "border-stone-700/70 text-stone-300 hover:border-stone-500")}>
      <input type="radio" name="paste-match" checked={checked} onChange={onPick} className="accent-amber-400" />
      <span className="min-w-0 flex-1">{label}</span>
      {detail ? <span className="text-[11px] text-stone-500">{detail}</span> : null}
    </label>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-md border border-stone-800 px-2 py-1">
      <dt className="text-[10px] uppercase tracking-[0.12em] text-stone-500">{label}</dt>
      <dd key={value} className="count-pop truncate text-sm text-stone-100">
        {value || "-"}
      </dd>
    </div>
  );
}

function CreatureRead({ preview, t }: { preview: PastePreview; t: T }) {
  const monster = preview.monster!;
  const stats = monster.draft.stats;
  const scores = (["str", "dex", "con", "int", "wis", "cha"] as const).map((key) => `${key.toUpperCase()} ${stats.abilities?.[key] ?? "-"}`);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-stone-400">{[stats.size, stats.type, stats.alignment].filter(Boolean).join(", ")}</p>
      <dl className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <Fact label={t("AC")} value={String(stats.ac)} />
        <Fact label={t("Hit points")} value={String(stats.maxHp)} />
        <Fact label={t("Speed")} value={stats.speed} />
        <Fact label={t("Challenge")} value={crLabel(stats.cr)} />
      </dl>
      <p className="font-mono text-[11px] text-stone-400">{scores.join("  ")}</p>
      {stats.attacks.length ? (
        <ul className="stagger space-y-0.5 text-xs text-stone-300">
          {stats.attacks.map((attack) => (
            <li key={attack.name}>
              {t("{name}: +{toHit} to hit, {damage} {type}", { name: attack.name, toHit: attack.toHit, damage: attack.damage, type: attack.type ?? "" })}
            </li>
          ))}
        </ul>
      ) : null}
      {stats.traits.length ? <p className="text-xs text-stone-400">{t("Traits: {list}", { list: stats.traits.map((trait) => trait.split(/[.:]/)[0]).join(", ") })}</p> : null}
      <p className="text-[11px] text-stone-500">{monster.summary}</p>
    </div>
  );
}

function EntryRead({ preview, t }: { preview: PastePreview; t: T }) {
  const data = preview.entry!.data;
  if (preview.entry!.kind === "spell") {
    const level = Number(data.level ?? 0);
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-stone-400">{level === 0 ? t("{school} cantrip", { school: String(data.school ?? "") }) : t("Level {level} {school}", { level, school: String(data.school ?? "") })}</p>
        <dl className="grid grid-cols-2 gap-1.5">
          <Fact label={t("Casting time")} value={String(data.casting_time ?? "")} />
          <Fact label={t("Range")} value={String(data.range ?? "")} />
          <Fact label={t("Components")} value={String(data.components ?? "")} />
          <Fact label={t("Duration")} value={`${data.concentration ? `${t("Concentration")}, ` : ""}${String(data.duration ?? "")}`} />
        </dl>
        {data.runsAs ? <p className="text-xs text-emerald-300/90">{t("The table casts it as the SRD 5.1 {name}.", { name: String(data.runsAs) })}</p> : null}
        <p className="line-clamp-4 text-xs text-stone-300">{String(data.desc ?? "")}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-2 gap-1.5">
        <Fact label={t("Kind")} value={({ weapon: t("Weapon"), armor: t("Armor"), gear: t("Gear"), magic_item: t("Magic item") } as Record<string, string>)[String(data.itemKind ?? "gear")] ?? ""} />
        <Fact label={t("Rarity")} value={String(data.rarity ?? "")} />
      </dl>
      {data.requiresAttunement ? <p className="text-xs text-stone-400">{t("Requires attunement")}</p> : null}
      <p className="line-clamp-4 text-xs text-stone-300">{String(data.desc ?? "")}</p>
    </div>
  );
}

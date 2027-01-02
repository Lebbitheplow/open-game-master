"use client";

import { ArrowLeft, Loader2, Palette, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PictureSlot } from "@/app/workshop/themes/PictureSlot";
import { ThemeSample } from "@/app/workshop/themes/ThemeSample";
import type { KeptPicture } from "@/app/workshop/themes/upload-picture";
import { Field, FieldLabel } from "@/app/workshop/kit";
import { useUnsavedDraft } from "@/app/workshop/unsaved";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { appearanceDefinition, modeArt, themeName, type ThemeBrightness } from "@/lib/appearance-themes";
import { cn } from "@/lib/cn";
import { customThemeChoice } from "@/lib/custom-themes/client";
import { NO_PICTURE, type CustomThemeDefinition, type CustomThemeSlot } from "@/lib/custom-themes/definition";
import { customThemeArt, customThemeLook } from "@/lib/custom-themes/look";
import { withPicture } from "@/lib/custom-themes/edit";
import { accentClash, isThemeColor, type ThemeColors } from "@/lib/custom-themes/palette";
import type { EditorTheme } from "@/lib/custom-themes/request";
import { readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { readAppearanceChoice, setThemePanelOpen, useThemePrefs, wearCustomTheme } from "@/lib/theme-mode";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

const ART_GUIDE = "https://github.com/Lebbitheplow/open-game-master/blob/main/docs/custom-themes.md";

// One theme, open: its name, its two colours and its pictures, beside a
// sample that follows every change. Each part can go back to the original by
// itself, and nothing reaches a table until Save.
export function ThemeEditor({ workshopId, theme, onBack, onSaved }: { workshopId: string; theme: EditorTheme; onBack: () => void; onSaved: (theme: EditorTheme) => void }) {
  const t = useT();
  const lowerCorners = hostOffers(useCapabilities(), "customThemeLowerCorners");
  const { mode: pageMode } = useThemePrefs();
  const [name, setName] = useState(theme.name);
  const [definition, setDefinition] = useState<CustomThemeDefinition>(theme.definition);
  const [mode, setMode] = useState<ThemeBrightness>(pageMode);
  const [size, setSize] = useState<"desktop" | "phone">("desktop");
  const [offered, setOffered] = useState<ThemeColors | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState(0);
  // The definition as it is now, for an upload or a save that ends after more
  // was changed.
  const latest = useRef(theme.definition);
  function change(next: CustomThemeDefinition) {
    latest.current = next;
    setDefinition(next);
  }

  const original = appearanceDefinition(definition.base);
  const originalName = themeName(t, original);
  // The original's own two colours, read off an element wearing it, so the
  // pickers start from what is on screen.
  const wearer = useRef<HTMLSpanElement>(null);
  const [originalColors, setOriginalColors] = useState<ThemeColors>({ surface: "#1c1a2e", accent: "#d4ab3a" });
  useEffect(() => {
    if (!wearer.current) return;
    const style = getComputedStyle(wearer.current);
    const read = (variable: string) => style.getPropertyValue(variable).trim().toLowerCase();
    const [surface, accent] = [read("--color-stone-900"), read("--color-amber-400")];
    if (isThemeColor(surface) && isThemeColor(accent)) setOriginalColors({ surface, accent });
  }, [definition.base]);

  const changed = name.trim() !== theme.name || JSON.stringify(definition) !== JSON.stringify(theme.definition);
  const look = customThemeLook({ id: theme.id, name: name.trim() || theme.name, definition, updatedAt: theme.updatedAt });
  const colors = definition.colors ?? originalColors;
  const clash = definition.colors ? accentClash(definition.colors.accent) : null;
  const pieces = customThemeArt(definition);

  function setColors(next: ThemeColors | null) {
    setNote("");
    change({ ...latest.current, colors: next });
  }

  function setPicture(set: "art" | "artDay", slot: CustomThemeSlot, picture: KeptPicture | typeof NO_PICTURE | null) {
    setNote("");
    if (picture && picture !== NO_PICTURE && picture.colors) setOffered(picture.colors);
    const hasCorners = Boolean(original.art && "corner" in original.art && original.art.corner);
    const next = withPicture(latest.current, set, slot, picture, hasCorners);
    if (next.cornersOff) setNote(t("The original’s corner pieces came off, because they were made for its own frame. Your frame’s painted corners show instead."));
    change(next.definition);
  }

  async function save() {
    setBusy(true);
    setError("");
    const outcome = await readWrite<{ theme: EditorTheme }>(
      t,
      fetch(`/api/workshops/${workshopId}/themes/${theme.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || theme.name, definition }),
      }),
      t("The theme was not saved."),
    );
    setBusy(false);
    if (!outcome.payload?.theme) {
      setError(outcome.error ?? t("The theme was not saved."));
      return;
    }
    const saved = outcome.payload.theme;
    // Only what was sent is saved: anything changed since stays, unsaved.
    setName((now) => (now === name ? saved.name : now));
    if (latest.current === definition) change(saved.definition);
    setNote(t("Saved. Put it on from the theme panel."));
    // Already worn on this screen: the page follows.
    if (readAppearanceChoice() === customThemeChoice(saved.id)) wearCustomTheme(saved.look);
    onSaved(saved);
  }

  // Another tool, or the page closed, asks first as well.
  const unsaved = changed || uploads > 0;
  useUnsavedDraft(unsaved);
  async function leave() {
    if (unsaved && !(await appConfirm(t("Your changes to this theme are not saved yet."), { title: t("Leave without saving?"), actionLabel: t("Leave") }))) return;
    onBack();
  }

  const SLOTS: Array<{ slot: CustomThemeSlot; name: string; hint: string }> = [
    { slot: "texture", name: t("Surface", { context: "workshop.themes.slot" }), hint: t("Sits under text, behind panels, buttons and the page. A calm, even, square pattern.") },
    { slot: "frame", name: t("Frame", { context: "workshop.themes.slot" }), hint: t("Runs around the table. A square frame with an empty middle, on flat green or see-through.") },
    { slot: "backdrop", name: t("Scene", { context: "workshop.themes.slot" }), hint: t("Behind the lobby and the table when a campaign has no art of its own. A wide picture, calm on the left.") },
  ];
  const corners: typeof SLOTS = [
    { slot: "corner", name: t("Corner piece"), hint: t("Paint the top left corner as an L. It fills all four corners by default.") },
  ];
  if (lowerCorners) corners.push({ slot: "cornerLower", name: t("Bottom corner piece"), hint: t("Paint the bottom left corner. It stays upright and mirrors across to the right. Skip it to keep the current corners.") });
  const countUpload = (on: boolean) => setUploads((now) => now + (on ? 1 : -1));
  const slotFor = ({ slot, name: label, hint }: (typeof SLOTS)[number]) => (
    <PictureSlot key={slot} slot={slot} name={label} hint={hint} shown={pieces.art?.[slot]} changed={Boolean(definition.art[slot])} onChange={(picture) => setPicture("art", slot, picture)} onUploading={countUpload} />
  );
  const dayArt = modeArt(pieces, "light");
  const swatch = (key: keyof ThemeColors, label: string, hint: string) => (
    <Field as="label" label={label} hint={hint}>
      <input type="color" className="theme-swatch" value={colors[key]} onChange={(event) => setColors({ ...colors, [key]: event.target.value.toLowerCase() })} />
    </Field>
  );

  return (
    <section aria-label={t("Edit {name}", { name: theme.name })} className="space-y-4">
      <span ref={wearer} hidden data-appearance={definition.base} data-theme="dark" />
      <button type="button" onClick={() => void leave()} className={cn(ui.btnSmall, "border-transparent bg-transparent px-1 text-stone-400 shadow-none pointer-coarse:min-h-10")}>
        <ArrowLeft className="size-4" aria-hidden="true" /> {t("All themes", { context: "workshop.themes.back" })}
      </button>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Field as="label" label={t("Name")} hint={t("Copied from {theme}. Anything you do not change stays as it is there.", { theme: originalName })}>
            <input className={ui.input} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} data-tour="themes-name" />
          </Field>

          <div className="space-y-2" data-tour="themes-colors">
            <div className="grid grid-cols-2 gap-3">
              {swatch("surface", t("Surface colour"), t("Panels, page and text take their tint from it."))}
              {swatch("accent", t("Accent colour"), t("Buttons, titles and edges."))}
            </div>
            <p className="text-xs leading-5 text-stone-400">{t("Every other shade is worked out from these two, for day and night, and kept readable.")}</p>
            {clash ? (
              <p className="text-xs leading-5 text-amber-200" role="status">
                {clash === "danger" ? t("This accent is close to the app’s danger red. Main buttons may look like warnings.") : t("This accent is close to the app’s green for health and success. Main buttons may look like a good result.")}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {offered ? (
                <button type="button" className={cn(ui.btnSmall, "text-xs pointer-coarse:min-h-10")} onClick={() => { setColors(offered); setOffered(null); }}>
                  <span className="flex gap-1" aria-hidden="true">
                    {[offered.surface, offered.accent].map((color, index) => <span key={index} className="size-4 rounded border border-stone-500" style={{ backgroundColor: color }} />)}
                  </span>
                  {t("Use the colours of your last picture")}
                </button>
              ) : null}
              {definition.colors ? (
                <button type="button" className={cn(ui.btnSmall, "text-xs pointer-coarse:min-h-10")} onClick={() => setColors(null)}>
                  <RotateCcw className="size-3.5" aria-hidden="true" /> {t("Back to the original colours")}
                </button>
              ) : null}
            </div>
          </div>

          <div className="space-y-2" data-tour="themes-pictures">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <FieldLabel>{t("Pictures")}</FieldLabel>
              <a href={ART_GUIDE} target="_blank" rel="noreferrer" className="inline-flex items-center text-xs text-amber-200 underline pointer-coarse:min-h-10">
                {t("How to make the art")}
              </a>
            </div>
            {SLOTS.map(slotFor)}
            <details className="rounded-lg border border-stone-700/60 px-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm text-stone-300">{t("More pictures: corners and daytime")}</summary>
              <div className="space-y-2 pb-3">
                {corners.map(slotFor)}
                {SLOTS.filter(({ slot }) => slot !== "frame").map(({ slot, name: label }) => (
                  <PictureSlot
                    key={`day-${slot}`}
                    slot={slot}
                    name={slot === "texture" ? t("Daytime surface") : t("Daytime scene")}
                    hint={t("Shown instead of “{name}” while the app is in its light mode.", { name: label })}
                    shown={dayArt?.[slot]}
                    changed={Boolean(definition.artDay[slot])}
                    onChange={(picture) => setPicture("artDay", slot, picture)}
                    onUploading={countUpload}
                  />
                ))}
              </div>
            </details>
          </div>
        </div>

        <div className="space-y-3 lg:sticky lg:top-4 lg:self-start" data-tour="themes-sample">
          <div className="flex flex-wrap gap-2">
            <SegmentedControl size="sm" label={t("Brightness")} value={mode} onChange={setMode} optionClassName="pointer-coarse:min-h-10" options={[{ value: "dark", label: t("Night") }, { value: "light", label: t("Day") }]} />
            <SegmentedControl size="sm" label={t("Screen size")} value={size} onChange={setSize} optionClassName="pointer-coarse:min-h-10" options={[{ value: "desktop", label: t("Desktop") }, { value: "phone", label: t("Phone") }]} />
          </div>
          <ThemeSample look={look} mode={mode} phone={size === "phone"} />
          <p className="text-xs leading-5 text-stone-300 empty:hidden" role="status">{note}</p>
          {error ? <p className="text-xs leading-5 text-red-300" role="alert">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ui.btnPrimary} disabled={busy || uploads > 0 || !changed} aria-busy={busy} onClick={() => void save()} data-tour="themes-save">
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null} {t("Save theme")}
            </button>
            <button type="button" className={ui.btnSecondary} onClick={() => setThemePanelOpen(true)}>
              <Palette className="size-4" aria-hidden="true" /> {t("Theme panel")}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

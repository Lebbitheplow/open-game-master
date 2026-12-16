"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { LoadFailed, PanelLoading } from "@/app/campaigns/[campaignId]/PanelKit";
import { ThemeEditor } from "@/app/workshop/themes/ThemeEditor";
import { RowMenu } from "@/app/workshop/kit";
import { EmptyState } from "@/components/EmptyState";
import { ThemePreview } from "@/components/ThemePreview";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { Sheet } from "@/components/ui/Sheet";
import { APPEARANCE_THEMES, appearanceDefinition, themeDescription, themeName, type AppearanceTheme } from "@/lib/appearance-themes";
import { customThemeChoice } from "@/lib/custom-themes/client";
import type { CustomThemeDefinition } from "@/lib/custom-themes/definition";
import type { EditorTheme } from "@/lib/custom-themes/request";
import { readLoad, readWrite, useLoadStatus } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { noteMadeThemes, readAppearanceChoice, useThemePrefs, writeAppearanceChoice } from "@/lib/theme-mode";
import { useTourPrepare } from "@/lib/tours/prepare";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// The workshop's visual themes (docs/custom-themes.md): each starts as a copy
// of a built-in one and opens in the editor. Wearing one is the theme
// panel's job, here as everywhere.
export function ThemesPanel({ workshopId, onChanged }: { workshopId: string; onChanged: () => void }) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "customThemes");
  const { mode } = useThemePrefs();
  const [themes, setThemes] = useState<EditorTheme[]>([]);
  const { loaded, loadError, settle } = useLoadStatus();
  const [openId, setOpenId] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      readLoad<{ themes?: EditorTheme[] }>(t, fetch(`/api/workshops/${workshopId}/themes`), t("The themes")).then((outcome) => {
        if (outcome.payload) setThemes(outcome.payload.themes ?? []);
        settle(outcome);
      }),
    [workshopId, settle, t],
  );
  useEffect(() => {
    if (offered) void load();
  }, [load, offered]);

  useTourPrepare((name) => {
    if (name !== "open-theme-chooser") return;
    if (!openId) setChoosing(true);
    return true;
  });

  async function create(name: string, definition: CustomThemeDefinition, open: boolean) {
    setBusy(true);
    setError("");
    const outcome = await readWrite<{ theme: EditorTheme }>(
      t,
      fetch(`/api/workshops/${workshopId}/themes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, definition }) }),
      t("The theme was not made."),
    );
    setBusy(false);
    setChoosing(false);
    const made = outcome.payload?.theme;
    if (!made) {
      setError(outcome.error ?? t("The theme was not made."));
      return;
    }
    setThemes((now) => [...now, made]);
    onChanged();
    noteMadeThemes();
    if (open) setOpenId(made.id);
  }
  const startFrom = (base: AppearanceTheme) =>
    void create(t("My {theme}", { theme: themeName(t, appearanceDefinition(base)) }).slice(0, 60), { base, colors: null, art: {}, artDay: {} }, true);

  async function remove(theme: EditorTheme) {
    const message = t("A table already wearing it keeps its own copy.");
    if (!(await appConfirm(message, { title: t("Delete {name}?", { name: theme.name }), actionLabel: t("Delete") }))) return;
    setError("");
    const outcome = await readWrite(t, fetch(`/api/workshops/${workshopId}/themes/${theme.id}`, { method: "DELETE" }), t("The theme was not deleted."));
    if (outcome.error) {
      setError(outcome.error);
      return;
    }
    setThemes((now) => now.filter((entry) => entry.id !== theme.id));
    onChanged();
    noteMadeThemes();
    if (readAppearanceChoice() === customThemeChoice(theme.id)) writeAppearanceChoice("campaign");
  }

  if (!offered) return <EmptyState title={t("This server does not have custom themes yet. They arrive when it is updated.")} />;
  if (loadError) return <LoadFailed error={loadError} onRetry={() => void load()} />;
  if (!loaded) return <PanelLoading label={t("Loading the themes")} />;

  const open = themes.find((theme) => theme.id === openId);
  if (open) {
    return <ThemeEditor key={open.id} workshopId={workshopId} theme={open} onBack={() => setOpenId("")} onSaved={(saved) => {
      setThemes((now) => now.map((entry) => (entry.id === saved.id ? saved : entry)));
      noteMadeThemes();
    }} />;
  }

  const newButton = (
    <button type="button" className={ui.btnPrimary} onClick={() => setChoosing(true)} data-tour="themes-new">
      <Plus className="size-4" aria-hidden="true" /> {t("New theme")}
    </button>
  );
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-64 text-sm leading-6 text-stone-400">{t("Make the app look like your world. Start from any theme, then change its colours, its pictures, or both.")}</p>
        {themes.length ? newButton : null}
      </div>
      {error ? <p className="text-sm text-red-300" role="alert">{error}</p> : null}
      {themes.length ? (
        <ul className="appearance-grid">
          {themes.map((theme) => (
            <li key={theme.id} className="relative flex">
              <button type="button" className="appearance-option w-full" onClick={() => setOpenId(theme.id)}>
                <ThemePreview theme={theme.look.base} look={theme.look} mode={mode} />
                <span className="appearance-option-copy pr-12">
                  <span className="appearance-option-title">{theme.name}</span>
                  <span className="appearance-option-description">{t("From {theme}", { theme: themeName(t, appearanceDefinition(theme.look.base)) })}</span>
                </span>
              </button>
              <RowMenu
                label={theme.name}
                className="absolute bottom-2 right-1"
                items={[
                  { id: "copy", label: t("Duplicate"), glyph: "ui-paint", onSelect: () => void create(theme.name, theme.definition, false) },
                  { id: "delete", label: t("Delete"), glyph: "cue-death", tone: "danger", separated: true, onSelect: () => void remove(theme) },
                ]}
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title={t("No themes of your own yet.")} hint={t("Two colours are enough for a first one.")} action={newButton} />
      )}
      <Sheet open={choosing} onOpenChange={setChoosing} title={t("Start from which theme?")} className="lg:w-[min(92vw,60rem)]">
        <div className="appearance-grid overflow-y-auto p-1">
          {APPEARANCE_THEMES.map((entry) => (
            <button type="button" key={entry.id} className="appearance-option" disabled={busy} onClick={() => startFrom(entry.id)}>
              <ThemePreview theme={entry.id} mode={mode} />
              <span className="appearance-option-copy">
                <span className="appearance-option-title">{themeName(t, entry)}</span>
                <span className="appearance-option-description">{themeDescription(t, entry)}</span>
              </span>
            </button>
          ))}
        </div>
      </Sheet>
    </section>
  );
}

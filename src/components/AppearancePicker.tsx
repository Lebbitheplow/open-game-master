"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ListedTheme } from "@/app/api/themes/route";
import { ThemePreview } from "@/components/ThemePreview";
import { APPEARANCE_THEMES, appearanceDefinition, genreShortlist, themeDescription, themeName, type AppearanceChoice, type AppearanceTheme, type CampaignAppearance } from "@/lib/appearance-themes";
import { customThemeChoice } from "@/lib/custom-themes/client";
import { readMadeThemes, refreshWornTheme } from "@/lib/custom-themes/made";
import { useT } from "@/lib/locale";
import { preloadThemeArrival, useThemePanel, useThemePrefs, wearCustomTheme, writeAppearanceChoice, writeThemeChoice, type ThemeChoice } from "@/lib/theme-mode";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// "Match device" was "System": a reader took that for the campaign's genre.
const BRIGHTNESS: Array<{ id: ThemeChoice; label: string; context?: string }> = [
  { id: "auto", label: "Match device" }, { id: "light", label: "Light", context: "appearance.brightness.light" }, { id: "dark", label: "Dark", context: "appearance.brightness.dark" },
];
// The genre as the sentence reads it ("Themes that suit high fantasy."), each
// a key of its own so a French table reads its own genre word.
const GENRE_WORDS: Record<string, string> = {
  high_fantasy: "high fantasy", dark_fantasy: "dark fantasy", mystery: "mystery", horror: "horror",
  cyberpunk: "cyberpunk", steampunk: "steampunk", post_apocalyptic: "post-apocalyptic",
};

// One picker for both theme choices: the reader's own screen, and (for whoever
// runs the table) the theme every seat follows. "panel" lays the cards out for
// the side panel and the phone sheet; "grid" is the Settings page's own block.
// Themes the reader made in a workshop (docs/custom-themes.md) come first.
export function AppearancePicker({ layout = "grid" }: { layout?: "grid" | "panel" }) {
  const t = useT();
  const genreWords = (genre: string) => t(GENRE_WORDS[genre] ?? genre.replace(/_/g, " "));
  const nameOf = (id: AppearanceTheme | undefined) => {
    const entry = APPEARANCE_THEMES.find((theme) => theme.id === id);
    return entry ? themeName(t, entry) : "";
  };
  const { choice, mode, appearanceChoice, appearance, custom } = useThemePrefs();
  const { table, control, tableTheme, tableLook, madeChanges } = useThemePanel();
  const capabilities = useCapabilities();
  const maySetTable = Boolean(table && control?.canSet && hostOffers(capabilities, "appearanceThemes"));
  const [wantsTable, setWantsTable] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  // The way a theme arrives is fetched here, as the picker opens, so the
  // first pick plays it.
  useEffect(preloadThemeArrival, []);
  const offersCustom = hostOffers(capabilities, "customThemes");
  const campaignId = maySetTable ? control?.campaignId : undefined;
  const [made, setMade] = useState<ListedTheme[]>([]);
  useEffect(() => {
    if (!offersCustom) return;
    let live = true;
    void readMadeThemes(campaignId).then((themes) => {
      if (!live || !themes) return;
      setMade(themes);
      refreshWornTheme(themes);
    });
    return () => {
      live = false;
    };
  }, [offersCustom, campaignId, madeChanges]);
  const forTable = maySetTable && wantsTable;
  const tableSetting: CampaignAppearance = table?.setting ?? "genre";
  const selected: Exclude<AppearanceChoice, "campaign"> | null = forTable ? (tableSetting === "genre" ? null : tableSetting) : appearanceChoice === "campaign" ? null : appearanceChoice;
  const following = selected === null;

  // The one in use always shows, whatever the genre would leave out. No theme
  // suits "custom", so a custom table gets the whole catalog.
  const genre = table?.genre;
  const shortlist = genreShortlist(genre, APPEARANCE_THEMES, [appearance, tableTheme]);
  const shown = shortlist && !showAll ? APPEARANCE_THEMES.filter((entry) => shortlist.includes(entry.id)) : APPEARANCE_THEMES;

  async function setTable(path: string, method: string, change: Record<string, string>) {
    if (!control) return;
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${control.campaignId}/${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? t("That change was not saved."));
      }
    } catch {
      setError(t("Could not reach the server."));
    }
  }
  const pick = (value: AppearanceTheme | null) => (forTable ? void setTable("settings", "PATCH", { appearanceTheme: value ?? "genre" }) : writeAppearanceChoice(value ?? "campaign"));
  // A whole table takes a copy of its own, so every seat may see the pictures.
  const pickMade = async (entry: ListedTheme) => {
    if (!forTable) return wearCustomTheme(entry.look);
    await setTable("theme", "POST", { themeId: entry.look.id });
    if (campaignId) await readMadeThemes(campaignId).then((themes) => themes && setMade(themes));
  };
  // A theme that only this campaign still holds is the table's, not a screen's.
  const madeHere = forTable ? made : made.filter((entry) => entry.workshop);
  const tableName = tableLook?.name ?? nameOf(tableTheme);
  const myName = custom?.name ?? nameOf(appearance);
  // A personal theme hides what the table's choice does to this screen.
  const ownHidesTable = forTable && appearanceChoice !== "campaign";

  return (
    <div className="appearance-picker" data-layout={layout} data-scope={forTable ? "table" : "me"}>
      <div className="appearance-controls">
        {maySetTable ? (
          <div className="appearance-brightness appearance-scope" role="group" aria-label={t("Who the theme is for")}>
            <button type="button" aria-pressed={!forTable} onClick={() => setWantsTable(false)}>{t("My screen")}</button>
            <button type="button" aria-pressed={forTable} onClick={() => setWantsTable(true)}>{t("Whole table")}</button>
          </div>
        ) : null}
        <div className="appearance-brightness" role="group" aria-label={t("Brightness")}>
          {BRIGHTNESS.map((entry) => (
            <button type="button" key={entry.id} aria-pressed={choice === entry.id} onClick={() => writeThemeChoice(entry.id)}>{t(entry.label, entry.context ? { context: entry.context } : undefined)}</button>
          ))}
        </div>
      </div>
      <button type="button" className="appearance-follow" aria-pressed={following} onClick={() => pick(null)}>
        <span className="appearance-check" aria-hidden="true">{following ? <Check size={14} /> : null}</span>
        {forTable ? t("Match the genre") : table ? t("Same as the table") : t("Follow campaign")}
      </button>
      {madeHere.length ? (
        <>
          <p className="appearance-note">{forTable ? t("Your own themes. Pick one again after editing it to bring the table up to date.") : t("Your own themes.")}</p>
          <div className="appearance-grid" role="group" aria-label={t("Your own themes")}>
            {madeHere.map((entry) => {
              const id = forTable ? entry.tableId : entry.look.id;
              const pressed = id !== null && selected === customThemeChoice(id);
              return (
                <button type="button" key={entry.look.id} aria-pressed={pressed} onClick={() => void pickMade(entry)} className="appearance-option">
                  <ThemePreview theme={entry.look.base} look={entry.look} mode={mode} />
                  <span className="appearance-option-copy">
                    <span className="appearance-option-title">{entry.look.name}{pressed ? <Check size={16} aria-hidden="true" /> : null}</span>
                    <span className="appearance-option-description">{entry.workshop ? t("From your workshop {title}", { title: entry.workshop.title }) : t("Kept by this table. From {theme}.", { theme: themeName(t, appearanceDefinition(entry.look.base)) })}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      {shortlist && genre ? <p className="appearance-note">{showAll ? t("Every theme.") : t("Themes that suit {genre}.", { genre: genreWords(genre) })}</p> : null}
      <div className="appearance-grid" role="group" aria-label={t("Visual theme")}>
        {shown.map((entry) => {
          const pressed = selected === entry.id;
          return (
            <button type="button" key={entry.id} aria-pressed={pressed} onClick={() => pick(entry.id)} className="appearance-option">
              <ThemePreview theme={entry.id} mode={mode} />
              <span className="appearance-option-copy"><span className="appearance-option-title">{themeName(t, entry)}{pressed ? <Check size={16} aria-hidden="true" /> : null}</span><span className="appearance-option-description">{themeDescription(t, entry)}</span></span>
            </button>
          );
        })}
      </div>
      {shortlist ? (
        <button type="button" className="appearance-more" aria-expanded={showAll} onClick={() => setShowAll((value) => !value)}>
          {showAll ? t("Show only themes that suit {genre}", { genre: genreWords(genre ?? "") }) : t("Show all {count} themes", { count: APPEARANCE_THEMES.length })}
        </button>
      ) : null}
      {offersCustom ? <p className="appearance-note">{t("Make a theme of your own in any workshop, under Themes.")} <Link className="appearance-link" href="/workshop">{t("Open your workshops")}</Link></p> : null}
      {error ? <p className="appearance-note text-red-300" role="alert">{error}</p> : null}
      {ownHidesTable ? (
        <p className="appearance-note">
          {t("Your own screen is set to {theme}, so it does not show the table’s theme.", { theme: myName })}{" "}
          <button type="button" className="appearance-link" onClick={() => writeAppearanceChoice("campaign")}>{t("Show the table’s theme here")}</button>
        </p>
      ) : null}
      <p className="appearance-note" aria-live="polite">
        {forTable
          ? tableSetting === "genre"
            ? t("The table uses {theme}, from its genre. Every player sees it unless they pick their own.", { theme: tableName })
            : t("The table uses {theme}. Every player sees it unless they pick their own.", { theme: tableName })
          : appearanceChoice !== "campaign"
            ? t("Using {theme} · personal choice.", { theme: myName })
            : table
              ? t("Using {theme} · same as the table.", { theme: myName })
              : t("Using {theme} · following campaign.", { theme: myName })}
      </p>
      {forTable ? null : <p className="appearance-note">{table ? t("Same as the table uses the theme this table chose.") : t("Follow campaign uses the table’s chosen theme, with Arcane elsewhere.")} {t("Pick a theme to use it everywhere on this device. Brightness always stays your choice.")}</p>}
    </div>
  );
}

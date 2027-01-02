"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { appearanceDefinition, campaignAppearance, isAppearanceTheme, resolveAppearance, themeArtStyle, type AppearanceChoice, type AppearanceTheme, type CampaignAppearance } from "@/lib/appearance-themes";
import { customThemeChoice, customThemeIdOf, isCustomThemeChoice, lookKey, parseStoredLook } from "@/lib/custom-themes/client";
import type { CustomThemeLook } from "@/lib/custom-themes/look";
import { layMotionRoot } from "@/lib/effects-mode";

// Brightness, visual identity, text size and reading font belong to this
// reader and device. Brightness follows the OS by default; identity follows
// the current campaign. Canvases size themselves in pixels and intentionally
// ignore text size.

export type ThemeChoice = "auto" | "dark" | "light";
export type ThemeMode = "dark" | "light";

const THEME_KEY = "odm.theme";
const APPEARANCE_KEY = "odm.appearance";
const SCALE_KEY = "odm.ui-scale";
const LETTERING_KEY = "odm.lettering";
// A player's own theme worn on every page: its look is kept beside the
// choice, since no page outside its workshop is sent it.
const LOOK_KEY = "odm.appearance-look";
// Text size (Settings > Appearance). 150% is as far as the table, the sheet
// and the Hand still lay out on a 360px phone and a 1024px laptop
// (scripts/browser/scenarios/166-display-options.mjs); a reader who needs more still
// has the browser's zoom or the phone's own text size, which stack on this.
export const UI_SCALE_MIN = 0.9;
export const UI_SCALE_MAX = 1.5;
// From here the text is large enough that a wide window has the room of a
// narrower one. A media query cannot read the scale, so <html> says it
// (data-text-size) and the table's header gives way (world.css).
export const LARGE_TEXT = 1.2;
// Book: Cinzel's engraved capitals on titles and the book serif in the
// story. Plain: the interface's own face everywhere, for a reader who finds
// capitals-only titles or a long serif page hard going.
export type Lettering = "book" | "plain";

const listeners = new Set<() => void>();
let currentCampaignTheme: AppearanceTheme = "arcane";
// The table's theme when a player made it (src/lib/custom-themes), worked
// out by the server; currentCampaignTheme is then the one it was copied from.
let currentCampaignLook: CustomThemeLook | null = null;
// What the theme panel needs to know about the table the reader is at: its
// genre and stored choice (from the campaign stream), and whether this reader
// may change it (from the page that knows their seat). Null away from a table.
export interface TableAppearance { genre?: string; setting: CampaignAppearance }
export interface TableControl { campaignId: string; canSet: boolean }
let currentTable: TableAppearance | null = null;
let currentControl: TableControl | null = null;
// Storage may be blocked in an embedded browser. Changes still work for this visit.
const memoryPrefs = new Map<string, string | null>();
function readPreference(key: string): string | null {
  if (typeof window === "undefined") return null;
  if (memoryPrefs.has(key)) return memoryPrefs.get(key) ?? null;
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writePreference(key: string, value: string | null) {
  memoryPrefs.set(key, value);
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch { /* Keep the in-memory preference when storage is unavailable. */ }
  // A theme or brightness the reader picks arrives the theme's own way.
  settle(key !== SCALE_KEY && key !== LETTERING_KEY);
  emit();
}
function emit() {
  for (const listener of listeners) {
    listener();
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  const media = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
  media?.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener("change", listener);
  };
}

export function readLettering(): Lettering {
  return readPreference(LETTERING_KEY) === "plain" ? "plain" : "book";
}

export function writeLettering(lettering: Lettering) {
  writePreference(LETTERING_KEY, lettering === "book" ? null : lettering);
}

export function readThemeChoice(): ThemeChoice {
  if (typeof window === "undefined") {
    return "auto";
  }
  const stored = readPreference(THEME_KEY);
  return stored === "dark" || stored === "light" ? stored : "auto";
}

export function resolveTheme(choice: ThemeChoice): ThemeMode {
  if (choice !== "auto") {
    return choice;
  }
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

export function writeThemeChoice(choice: ThemeChoice) {
  writePreference(THEME_KEY, choice === "auto" ? null : choice);
}

export function readAppearanceChoice(): AppearanceChoice {
  const stored = readPreference(APPEARANCE_KEY);
  if (isAppearanceTheme(stored)) return stored;
  return isCustomThemeChoice(stored) && ownLook()?.id === customThemeIdOf(stored) ? stored : "campaign";
}

// The server this page talks to (its instance id), once /api/themes has said.
// The website has one per origin; the apps enter several with one storage.
let hereServer: string | null = null;

// The theme of the table this page belongs to, whatever the reader wears
// over it, for what leaves the page and goes to others (a PDF book,
// src/lib/book/book-dress.ts). Away from a table, the one on screen.
export function tableLook(): { theme: AppearanceTheme; made: CustomThemeLook | null } {
  return currentTable ? { theme: currentCampaignTheme, made: currentCampaignLook } : { theme: readAppearance(), made: readCustomLook() };
}

// The reader's own custom theme. Read once per stored text, because every
// subscriber asks and the answer must be the same object each time.
let ownLookRead: { raw: string | null; server: string | null; look: CustomThemeLook | null } = { raw: null, server: null, look: null };
function ownLook(): CustomThemeLook | null {
  const raw = readPreference(LOOK_KEY);
  if (raw !== ownLookRead.raw || hereServer !== ownLookRead.server) {
    const look = parseStoredLook(raw);
    // One made on another server stays kept for it, and is not worn here.
    const here = !look?.server || !hereServer || look.server === hereServer;
    ownLookRead = { raw, server: hereServer, look: look && here && isAppearanceTheme(look.base) ? look : null };
  }
  return ownLookRead.look;
}

export function noteThemeServer(server: string | undefined) {
  if (!server || server === hereServer) return;
  hereServer = server;
  settle(false);
  emit();
}

export function writeAppearanceChoice(choice: AppearanceChoice) {
  writePreference(APPEARANCE_KEY, choice === "campaign" ? null : choice);
  if (readPreference(LOOK_KEY) !== null) writePreference(LOOK_KEY, null);
}

// Wears a theme a player made on this screen. The look is written first, so
// the choice never names one that is not there yet.
export function wearCustomTheme(worn: CustomThemeLook) {
  // A look the editor just saved comes back without its server's stamp.
  const look = worn.server || !hereServer ? worn : { ...worn, server: hereServer };
  memoryPrefs.set(LOOK_KEY, JSON.stringify(look));
  try { window.localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch { /* Kept for this visit. */ }
  writePreference(APPEARANCE_KEY, customThemeChoice(look.id));
}

function readAppearance(): AppearanceTheme {
  return readCustomLook()?.base ?? resolveAppearance(readAppearanceChoice(), currentCampaignTheme);
}
// The custom theme on screen, or null while a built-in one is.
function readCustomLook(): CustomThemeLook | null {
  const choice = readAppearanceChoice();
  if (choice === "campaign") return currentCampaignLook;
  return isCustomThemeChoice(choice) ? ownLook() : null;
}

// Bound to the campaign stream so lobby and full-screen table agree, including
// live settings updates. Leaving the campaign restores the app's default.
export function useCampaignAppearance(settings?: { appearanceTheme?: string; genre?: string } | null, customTheme?: CustomThemeLook | null) {
  // A look whose setting has moved on (or whose base this page does not know,
  // from a newer server) is left alone: the genre's theme stands in.
  const look = customTheme && isAppearanceTheme(customTheme.base) && settings?.appearanceTheme === customThemeChoice(customTheme.id) ? customTheme : null;
  const theme = look?.base ?? campaignAppearance(settings);
  const present = Boolean(settings);
  const genre = settings?.genre;
  const setting: CampaignAppearance = look ? customThemeChoice(look.id) : isAppearanceTheme(settings?.appearanceTheme) ? settings.appearanceTheme : "genre";
  const seated = useRef(false);
  useEffect(() => {
    currentCampaignTheme = theme;
    currentCampaignLook = look;
    currentTable = present ? { genre, setting } : null;
    // Sitting down at a table lays its theme at once, with the page. A theme
    // the GM gives the table while the reader sits there arrives its own way.
    settle(seated.current && present);
    seated.current = present;
    emit();
  }, [theme, look, present, genre, setting]);
  useEffect(() => () => {
    // Not seated any more: React's development double mount runs this and
    // then the effect above again, which must not take the table's theme
    // coming back for a change made while seated.
    seated.current = false;
    currentCampaignTheme = "arcane";
    currentCampaignLook = null;
    currentTable = null;
    applyTheme();
    emit();
  }, []);
}

// Called by the lobby and the table, which know the reader's seat.
export function useTableThemeControl(campaignId: string, canSet: boolean) {
  useEffect(() => {
    if (!campaignId) return;
    currentControl = { campaignId, canSet };
    emit();
    return () => {
      currentControl = null;
      emit();
    };
  }, [campaignId, canSet]);
}

// The theme panel is one surface for the whole app, opened from the account
// menu or the lobby, so its open state lives here beside what it changes.
let panelOpen = false;
// Once opened, the panel's code is loaded and stays mounted.
let panelOpened = false;
export function setThemePanelOpen(open: boolean) {
  if (panelOpen === open) return;
  panelOpen = open;
  if (open) panelOpened = true;
  emit();
}
// Counts the reader's own themes made, saved or deleted on this page, so a
// panel left open beside the workshop's editor lists them as they are now.
let madeChanges = 0;
export function noteMadeThemes() {
  madeChanges += 1;
  emit();
}
export function useThemePanel() {
  const open = useSyncExternalStore(subscribe, () => panelOpen, () => false);
  const table = useSyncExternalStore(subscribe, () => currentTable, () => null);
  const control = useSyncExternalStore(subscribe, () => currentControl, () => null);
  const tableTheme = useSyncExternalStore(subscribe, () => currentCampaignTheme, (): AppearanceTheme => "arcane");
  const tableLook = useSyncExternalStore(subscribe, () => currentCampaignLook, () => null);
  const opened = useSyncExternalStore(subscribe, () => panelOpened, () => false);
  const changes = useSyncExternalStore(subscribe, () => madeChanges, () => 0);
  return { open, opened, table, control, tableTheme, tableLook, madeChanges: changes };
}

export function clampScale(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.round(Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, value)) * 100) / 100;
}

export function readUiScale(): number {
  if (typeof window === "undefined") {
    return 1;
  }
  return clampScale(Number(readPreference(SCALE_KEY)) || 1);
}

export function writeUiScale(scale: number) {
  const clamped = clampScale(scale);
  writePreference(SCALE_KEY, clamped === 1 ? null : String(clamped));
}

// Writes the choice onto <html>: data-theme for the token set, the text
// size as a root variable and as the root font size so every rem follows it
// (pixel font sizes are turned to rem at build: scripts/lib/font-rem.mjs),
// data-lettering for the reading font, and Motion's marks (effects-mode.ts
// layMotionRoot, which also follows its own changes).
export function applyTheme() {
  settle(false);
  layMotionRoot();
}

interface Look { appearance: AppearanceTheme; mode: ThemeMode; custom: CustomThemeLook | null }
// The variables the last custom theme wrote on <html>. A built-in theme
// writes only its artwork there, so these are taken off before it is laid or
// its own stylesheet would stay covered.
let customVariables: string[] = [];
function layLook({ appearance, mode, custom }: Look) {
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.dataset.appearance = appearance;
  // Recoloured, a copy of Arcane leaves the fixed purples of the app's
  // original furniture behind with its colours.
  root.dataset.themeBase = custom?.recolored ? "plain" : (appearanceDefinition(appearance).baseStyle ?? "plain");
  for (const property of customVariables) root.style.removeProperty(property);
  const art: Record<string, string> = custom ? custom[mode] : themeArtStyle(appearance, mode);
  customVariables = custom ? Object.keys(art) : [];
  for (const [property, value] of Object.entries(art)) root.style.setProperty(property, value);
  if (custom) {
    root.dataset.themeCustom = lookKey(custom);
    root.dataset.themeRecolored = String(custom.recolored);
    root.dataset.themeOwn = custom.own;
  } else {
    delete root.dataset.themeCustom;
    delete root.dataset.themeRecolored;
    delete root.dataset.themeOwn;
  }
  root.dataset.themeOrnaments = String(art["--theme-art-frame"] !== "none" || art["--theme-art-corner"] !== "none");
  root.style.colorScheme = mode;
}

// A theme arriving its own way (src/lib/theme-arrival, loaded when the first
// one is needed): the look on its way in, and how to stop it short.
let arriving: { look: Look; stop: () => void } | null = null;
let arrivalCode: Promise<typeof import("@/lib/theme-arrival/run")> | null = null;
function loadArrival() {
  arrivalCode ??= import("@/lib/theme-arrival/run");
  // A failed fetch is tried again at the next change, not remembered.
  arrivalCode.catch(() => { arrivalCode = null; });
  return arrivalCode;
}
// A browser without View Transitions, or a page nobody is looking at, gets
// the plain swap.
const canArrive = () => typeof document.startViewTransition === "function" && document.visibilityState === "visible";
// The picker asks for the code as it opens, so the first pick need not wait.
export function preloadThemeArrival() {
  if (typeof document !== "undefined" && canArrive()) void loadArrival().catch(() => undefined);
}
function arrive(look: Look) {
  let live = true;
  let skip = () => {};
  const mine = { look, stop: () => { live = false; arriving = null; skip(); } };
  const done = () => { if (arriving === mine) arriving = null; };
  arriving = mine;
  loadArrival().then(({ runThemeArrival }) => {
    if (live) skip = runThemeArrival({ theme: look.appearance, custom: Boolean(look.custom), lay: () => { if (live) layLook(look); }, done }).skip;
  }, () => {
    if (!live) return;
    layLook(look);
    done();
  });
}

// `play` is set only for a change made while the reader watches: their own
// pick, or the table's theme changed under them. Everything else (the page
// loading, a table opened or left, the system turning to night, another tab)
// lays the look at once.
function settle(play: boolean) {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  const scale = readUiScale();
  root.style.setProperty("--ui-scale", String(scale));
  root.style.fontSize = scale === 1 ? "" : `${scale * 100}%`;
  if (scale >= LARGE_TEXT) {
    if (root.dataset.textSize !== "large") root.dataset.textSize = "large";
  } else if (root.dataset.textSize !== undefined) delete root.dataset.textSize;
  if (readLettering() === "plain") {
    if (root.dataset.lettering !== "plain") root.dataset.lettering = "plain";
  } else if (root.dataset.lettering !== undefined) delete root.dataset.lettering;
  const look: Look = { appearance: readAppearance(), mode: resolveTheme(readThemeChoice()), custom: readCustomLook() };
  if (arriving) {
    // Every listener's applyTheme lands here while an arrival plays; laying
    // its look early would leave it nothing to arrive over.
    if (arriving.look.appearance === look.appearance && arriving.look.mode === look.mode && lookKey(arriving.look.custom) === lookKey(look.custom)) return;
    arriving.stop();
  }
  const shown = root.dataset.appearance;
  if (play && shown && (shown !== look.appearance || root.dataset.theme !== look.mode || (root.dataset.themeCustom ?? "") !== lookKey(look.custom)) && canArrive()) arrive(look);
  else layLook(look);
}

const SERVER_SNAPSHOT = { choice: "auto" as ThemeChoice, mode: "dark" as ThemeMode, scale: 1, lettering: "book" as Lettering };

export function useThemePrefs() {
  const choice = useSyncExternalStore(subscribe, readThemeChoice, () => SERVER_SNAPSHOT.choice);
  const scale = useSyncExternalStore(subscribe, readUiScale, () => SERVER_SNAPSHOT.scale);
  const mode = useSyncExternalStore(subscribe, () => resolveTheme(readThemeChoice()), () => SERVER_SNAPSHOT.mode);
  const appearanceChoice = useSyncExternalStore(subscribe, readAppearanceChoice, (): AppearanceChoice => "campaign");
  const appearance = useSyncExternalStore(subscribe, readAppearance, (): AppearanceTheme => "arcane");
  const lettering = useSyncExternalStore(subscribe, readLettering, () => SERVER_SNAPSHOT.lettering);
  const custom = useSyncExternalStore(subscribe, readCustomLook, () => null);
  return { choice, mode, scale, appearanceChoice, appearance, lettering, custom };
}

// A custom theme is worn from this device's storage, so it may have been edited
// or deleted on another since. Asked by ThemePanelHost, which the apps mount
// as well: they never load ThemeApplier.
export function refreshStoredTheme() {
  if (!isCustomThemeChoice(readAppearanceChoice())) return;
  void import("@/lib/custom-themes/made").then(async ({ readMadeThemes, refreshWornTheme }) => refreshWornTheme(await readMadeThemes()), () => undefined);
}

// Mounted once in the root layout: applies preferences on hydration, then
// follows OS brightness and changes from other tabs.
export function ThemeApplier() {
  useEffect(() => {
    applyTheme();
    const unsubscribe = subscribe(applyTheme);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && ![THEME_KEY, APPEARANCE_KEY, LOOK_KEY, SCALE_KEY, LETTERING_KEY].includes(event.key)) return;
      if (event.key === null) memoryPrefs.clear();
      else memoryPrefs.delete(event.key);
      applyTheme();
      emit();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      unsubscribe();
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return null;
}

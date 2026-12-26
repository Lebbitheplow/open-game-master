"use client";

import { Slider } from "@/components/ui/Slider";
import { useDialogueStyle, writeDialogueStyle, type DialogueStyle } from "@/lib/dialogue-style";
import { useT } from "@/lib/locale";
import { autoMotion, useMotionChoice, useOsReducesMotion, writeMotionChoice, type MotionChoice } from "@/lib/effects-mode";
import { UI_SCALE_MAX, UI_SCALE_MIN, useThemePrefs, writeLettering, writeUiScale, type Lettering } from "@/lib/theme-mode";

// How this device draws the app, whatever the theme: text size, motion, the
// reading font and how the story shows who is speaking. One block, shown wherever the theme is picked (Settings,
// the theme panel at the table, the apps' own Settings), so a reader who
// cannot read the table never has to leave it to fix that. Every choice is
// kept on this device and starts from a default that needs no visit here.

const MOTION: Array<{ id: MotionChoice; label: string; context?: string }> = [
  { id: "auto", label: "Match device" },
  { id: "full", label: "Full", context: "display.motion.full" },
  { id: "low", label: "Lighter", context: "display.motion.lighter" },
  { id: "still", label: "Still", context: "display.motion.still" },
];

const LETTERING: Array<{ id: Lettering; label: string; context: string }> = [
  { id: "book", label: "Book", context: "display.lettering.book" },
  { id: "plain", label: "Plain", context: "display.lettering.plain" },
];

const DIALOGUE: Array<{ id: DialogueStyle; label: string; context: string }> = [
  { id: "cards", label: "Speaker cards", context: "display.dialogue.cards" },
  { id: "prose", label: "As written", context: "display.dialogue.prose" },
];

export function DisplayOptions() {
  const t = useT();
  const { scale, lettering } = useThemePrefs();
  const motion = useMotionChoice();
  const dialogue = useDialogueStyle();
  const deviceStill = useOsReducesMotion();
  const percent = (value: number) => `${Math.round(value * 100)}%`;

  // What the chosen motion does, in the reader's terms. While the device
  // itself asks for less motion the app stays still whatever is picked
  // (the stylesheet reads that setting directly), so the note says so
  // instead of letting Full look broken.
  const resolved = motion === "auto" ? autoMotion() : motion;
  const motionNote = deviceStill && motion !== "still"
    ? t("Your device asks for less motion, so the app stays still until that setting is off. Hits, numbers and turns still show.")
    : resolved === "still"
      ? t("Nothing slides, spins or flies: changes appear at once or with a short fade, and dice show their result without the throw. Hits, numbers and turns still show.")
      : resolved === "low"
        ? motion === "auto"
          ? t("Lighter on this device, which reports little memory: the board's particles, weather and breathing auras are off. Hits, numbers and rings still play.")
          : t("The board's particles, weather and breathing auras are off, which is easier on an old phone. Hits, numbers and rings still play.")
        : motion === "auto"
          ? t("Full on this device: the board's weather and auras, and the page's own movement.")
          : t("Everything moves: the board's weather and auras, and the page's own movement.");

  return (
    <div className="display-options">
      <div className="display-option">
        <div className="display-option-head">
          <span className="display-option-label">{t("Text size")}</span>
          <span className="display-option-value">
            <span className="tabular-nums">{percent(scale)}</span>
            {scale !== 1 ? (
              <button type="button" className="display-reset" onClick={() => writeUiScale(1)}>
                {t("Reset")}
              </button>
            ) : null}
          </span>
        </div>
        <div className="display-size">
          <span className="display-size-glyph" aria-hidden="true">A</span>
          <Slider
            label={t("Text size")}
            min={UI_SCALE_MIN}
            max={UI_SCALE_MAX}
            step={0.05}
            value={scale}
            onChange={writeUiScale}
            bubble={percent}
            className="min-w-0 flex-1"
          />
          <span className="display-size-glyph display-size-glyph-large" aria-hidden="true">A</span>
        </div>
        <p className="appearance-note">{t("Everything grows with the text, the cards in a fight too. Maps keep their own size.")}</p>
      </div>

      <div className="display-option">
        <span className="display-option-label" id="display-motion-label">{t("Motion")}</span>
        <div className="appearance-brightness display-choices" role="group" aria-labelledby="display-motion-label">
          {MOTION.map((entry) => (
            <button type="button" key={entry.id} aria-pressed={motion === entry.id} onClick={() => writeMotionChoice(entry.id)}>
              {t(entry.label, entry.context ? { context: entry.context } : undefined)}
            </button>
          ))}
        </div>
        <p className="appearance-note" aria-live="polite">{motionNote}</p>
      </div>

      <div className="display-option">
        <span className="display-option-label" id="display-lettering-label">{t("Reading font")}</span>
        <div className="appearance-brightness display-choices" role="group" aria-labelledby="display-lettering-label">
          {LETTERING.map((entry) => (
            <button type="button" key={entry.id} aria-pressed={lettering === entry.id} onClick={() => writeLettering(entry.id)} data-lettering-sample={entry.id}>
              {t(entry.label, { context: entry.context })}
            </button>
          ))}
        </div>
        <p className="appearance-note" aria-live="polite">
          {lettering === "plain"
            ? t("Titles and the story use the plain letters of the rest of the app.")
            : t("Engraved capitals for titles and a book face for the story. Plain uses simpler letters everywhere.")}
        </p>
      </div>

      <div className="display-option">
        <span className="display-option-label" id="display-dialogue-label">{t("Dialogue in the story")}</span>
        <div className="appearance-brightness display-choices" role="group" aria-labelledby="display-dialogue-label">
          {DIALOGUE.map((entry) => (
            <button type="button" key={entry.id} aria-pressed={dialogue === entry.id} onClick={() => writeDialogueStyle(entry.id)}>
              {t(entry.label, { context: entry.context })}
            </button>
          ))}
        </div>
        <p className="appearance-note" aria-live="polite">
          {dialogue === "prose"
            ? t("The GM's story reads as plain prose, with its quotation marks and no faces beside it.")
            : t("What somebody says in the GM's story gets their face and name beside it.")}
        </p>
      </div>
    </div>
  );
}

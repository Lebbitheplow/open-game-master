"use client";

import { VoiceMixer } from "@/components/VoiceMixer";
import { initialMix, mixerChoices, mixId, mixLabel, readMix, recommendations, voiceName } from "@/lib/voice-mixer-logic";
import { useEffect, useState } from "react";
import { Select, type SelectOption } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { NARRATOR_DEFAULTS, voicesFirstIn } from "@/lib/tts-voices";
import { SHIPPED_VOICES, heldTtsVoices, loadTtsVoices, type VoiceList } from "@/lib/tts-voice-list";
import { TABLE_LANGUAGE_NAMES, type Genre, type TableLanguage } from "@/lib/schemas/game-settings-options";
import { genrePreset } from "@/lib/genres";
import { useT } from "@/lib/locale";

// The narrator voice pickers (campaign settings, the campaign creator, the
// cast editor) offer what this server's speech backend really has, asked of
// it once per page and host (src/lib/tts-voice-list.ts), and always let a
// voice be typed: many speech servers take blends
// ("af_heart(30)+af_bella(70)") and described voices that no list could
// hold. Until the server answers, and on a server older than the endpoint,
// the list is the shipped Kokoro one, as it always was.

export function useTtsVoices(): VoiceList {
  const [list, setList] = useState<VoiceList>(() => heldTtsVoices() ?? SHIPPED_VOICES);
  useEffect(() => {
    let live = true;
    void loadTtsVoices().then((next) => {
      if (live) {
        setList(next);
      }
    });
    return () => {
      live = false;
    };
  }, []);
  return list;
}

// The name a voice goes by in a summary line.
// A voice as a person reads it. A campaign with no voice of its own uses the
// server's, and says so: "Heart (warm female) · server default".
export function voiceLabel(list: VoiceList, voice: string): string {
  if (!voice.trim()) {
    const fallback = list.voices.find((entry) => entry.id === list.defaultVoice)?.label ?? list.defaultVoice;
    return fallback ? `${fallback} · server default` : "The server's default voice";
  }
  const mix = list.provider === "kokoro" && readMix(voice);
  if (mix) return mixLabel(mix);
  return list.voices.find((entry) => entry.id === voice)?.label ?? voice;
}

const MIX = "\u0000mix";
const CUSTOM = "\u0000custom";

export function VoicePicker({
  value,
  onChange,
  label,
  size,
  className,
  // An entry ahead of the voices, for a picker that may also choose none
  // ("The narrator's voice" in the cast editor). Its value is "".
  noneLabel,
  // Older hosts may omit the language when loading the workshop's cast.
  language,
  genre,
}: {
  value: string;
  onChange: (voice: string) => void;
  label: string;
  size?: "sm" | "md";
  className?: string;
  noneLabel?: string;
  language?: TableLanguage;
  genre?: Genre;
}) {
  const list = useTtsVoices();
  const t = useT();
  const [mixing, setMixing] = useState(false);
  const suggestions = recommendations(list, genre, language);
  const choices = mixerChoices(list, language);
  const initial = initialMix(choices, value, suggestions?.mix);
  const current = readMix(value);
  const editable = current && initial && mixId(initial) === value;
  const listed = editable || list.voices.some((voice) => voice.id === value);
  // Typing is open when asked for, and whenever the saved voice is one the
  // server did not list (a custom one, or a voice from another server).
  const [typing, setTyping] = useState(false);
  const custom = typing || (value !== "" && !listed);
  const [draft, setDraft] = useState(value);
  const [draftFor, setDraftFor] = useState(value);
  // The field follows the saved value when it changes from outside.
  if (draftFor !== value) {
    setDraftFor(value);
    setDraft(value);
  }

  const options: SelectOption<string>[] = noneLabel ? [{ value: "", label: noneLabel }] : [];
  if (initial) options.push({ value: MIX, label: t("Mix voices…"), hint: t("Blend two voices or load a favourite") });
  const featured = new Set<string>();
  if (suggestions && genre) {
    const group = t("Recommended for {genre}", { genre: t(genrePreset(genre).name) });
    for (const [id, hint] of [[suggestions.female, t("Female voice")], [suggestions.male, t("Male voice")]]) {
      if (id) {
        featured.add(id);
        options.push({ value: id, label: voiceName(id), group, hint });
      }
    }
    if (suggestions.mix) {
      const id = mixId(suggestions.mix);
      featured.add(id);
      options.push({ value: id, label: mixLabel(suggestions.mix), group, hint: t("Androgynous blend") });
    }
  }
  if (current && editable && !featured.has(value)) {
    options.push({ value, label: mixLabel(current), group: t("Current mix") });
  }
  const sorted = language ? voicesFirstIn(language, list.voices) : list.voices;
  const group = featured.size || initial ? t("Other voices") : undefined;
  for (const voice of sorted) {
    if (!featured.has(voice.id)) options.push({ value: voice.id, label: voice.label, group });
  }
  options.push({ value: CUSTOM, label: t("Custom voice…"), hint: t("Type any voice this server understands"), group });

  function commit() {
    const next = draft.trim().slice(0, 120);
    if (next && next !== value) {
      onChange(next);
    }
  }

  return (
    <span className={cn("inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5", className)}>
      <Select<string>
        size={size}
        label={label}
        value={custom ? CUSTOM : value}
        onChange={(next) => {
          if (next === MIX) {
            setMixing(true);
            return;
          }
          if (next === CUSTOM) {
            setTyping(true);
            return;
          }
          setTyping(false);
          onChange(next);
        }}
        options={options}
        className="min-w-0 grow"
      />
      {mixing && initial ? (
        <VoiceMixer
          key={choices.map((v) => v.id).join(",")}
          label={label}
          initial={initial}
          voices={choices}
          close={() => setMixing(false)}
          apply={(voice) => {
            setMixing(false);
            setTyping(false);
            if (voice !== value) onChange(voice);
          }}
        />
      ) : null}
      {custom ? (
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
          maxLength={120}
          aria-label={`${label}: custom voice`}
          placeholder={list.provider === "openai" ? "alloy" : "af_heart(30)+af_bella(70)"}
          className={cn(ui.input, "reveal min-w-0 grow basis-40", size === "sm" && "px-2 py-1 text-xs")}
        />
      ) : null}
    </span>
  );
}

// Said under a narrator picker at a table whose language Kokoro has no voice
// for: whichever voice is picked reads the story with its own language's
// sounds. Nothing on an OpenAI backend, whose voices are not by language.
export function NarratorLanguageNote({ language }: { language: TableLanguage }) {
  const list = useTtsVoices();
  const t = useT();
  if (list.provider === "openai" || NARRATOR_DEFAULTS[language]) {
    return null;
  }
  return (
    <p className="text-xs text-stone-500">
      {t("Kokoro has no {language} voice, so the narration is read by a voice of another language.", { language: t(TABLE_LANGUAGE_NAMES[language].english) })}
    </p>
  );
}

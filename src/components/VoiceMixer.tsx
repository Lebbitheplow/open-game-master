"use client";

import { useState } from "react";
import { AudioLines, Star, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { VoicePreviewButton } from "@/components/VoicePreviewButton";
import { textKey } from "@/lib/language/text-logic";
import { useT } from "@/lib/locale";
import { pageOrigin } from "@/lib/navigation";
import { TABLE_LANGUAGE_NAMES } from "@/lib/schemas/game-settings-options";
import { kokoroLanguage } from "@/lib/tts-voices";
import type { Voice } from "@/lib/tts-voice-list";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { mixId, mixLabel, readFavourites, readMix, voiceName, type FavouriteMix, type VoiceMix } from "@/lib/voice-mixer-logic";

function storageKey() {
  // The native app can enter several servers from the same browser origin.
  return "ogm:voice-mixes:" + pageOrigin();
}

function savedMixes() {
  try {
    return readFavourites(localStorage.getItem(storageKey()));
  } catch {
    return [];
  }
}

export function VoiceMixer({ initial, voices, label, apply, close }: {
  initial: VoiceMix;
  voices: Voice[];
  label: string;
  apply: (value: string) => void;
  close: () => void;
}) {
  const t = useT();
  const [mix, setMix] = useState(initial);
  const [saved, setSaved] = useState(savedMixes);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const voice = mixId(mix);
  const multilingual = voices.some(({ id }) => kokoroLanguage(id) !== kokoroLanguage(mix.first));
  const choices = voices.map(({ id }) => ({
    value: id,
    label: voiceName(id),
    hint: multilingual ? t(TABLE_LANGUAGE_NAMES[kokoroLanguage(id)!].english) : undefined,
  }));
  const partners = (first: string) => choices.filter(({ value }) => value !== first && kokoroLanguage(value) === kokoroLanguage(first));
  const available = saved.filter((item) => {
    const pair = readMix(item.voice);
    return pair && choices.some((v) => v.value === pair.first) && choices.some((v) => v.value === pair.second);
  });
  const favourite = available.find((item) => item.voice === voice);

  function change(next: VoiceMix) {
    setError("");
    setMix(next);
  }

  function store(next: FavouriteMix[]) {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(next));
      setSaved(next);
      setName("");
      setError("");
    } catch {
      setError(t("This device could not save your favourites. You can still use the mix."));
    }
  }

  function save() {
    const title = name.trim();
    if (!title) return;
    if (saved.some((v) => textKey(v.name) === textKey(title))) {
      setError(t("That name is already saved. Choose a different name."));
      return;
    }
    store([...saved, { name: title, voice }]);
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }} title={t("Voice mixer")} icon={<AudioLines aria-hidden="true" className="size-5" />}>
      <div className="space-y-4 text-sm text-stone-300">
        <p className="break-words">{label}</p>
        {available.length ? (
          <div className="flex items-center gap-2">
            <Select
              className="min-h-10 min-w-0 flex-1"
              label={t("Saved mixes")}
              placeholder={t("Choose a saved mix")}
              value={favourite?.voice ?? ""}
              options={available.map((v) => ({ value: v.voice, label: v.name, hint: mixLabel(readMix(v.voice)!) }))}
              onChange={(id) => { change(readMix(id)!); setName(""); }}
            />
            {favourite ? (
              <button type="button" className={cn(ui.btnSmall, "min-h-10")} aria-label={t("Remove {name} from favourites", { name: favourite.name })}
                onClick={() => store(saved.filter((item) => item.voice !== voice))}>
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="rounded-xl border border-stone-700/60 bg-stone-900/40 p-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <span className="mb-1 block">{t("First voice")}</span>
              <Select className="min-h-10 w-full" label={t("First voice")} options={choices} value={mix.first}
                onChange={(first) => {
                  const options = partners(first);
                  const second = options.find((v) => v.value === mix.second) ?? options.find((v) => v.value === mix.first) ?? options[0];
                  change({ ...mix, first, second: second.value });
                }} />
            </div>
            <div className="min-w-0">
              <span className="mb-1 block">{t("Second voice")}</span>
              <Select className="min-h-10 w-full" label={t("Second voice")} options={partners(mix.first)} value={mix.second}
                onChange={(second) => change({ ...mix, second })} />
            </div>
          </div>
          <div className="mt-4 flex justify-between gap-2 text-amber-200 tabular-nums">
            <span>{voiceName(mix.first)} {mix.percent}%</span>
            <span>{voiceName(mix.second)} {100 - mix.percent}%</span>
          </div>
          <Slider label={t("Percentage of {voice}", { voice: voiceName(mix.second) })} className="w-full min-h-10" min={1} max={99} value={100 - mix.percent}
            onChange={(right) => change({ ...mix, percent: 100 - right })} />
          <div className="flex flex-wrap items-center gap-2">
            <VoicePreviewButton key={voice} voice={voice} className="min-h-10" label={t("Preview this mix")} />
          </div>
        </div>
        {!favourite ? (
          <div>
            <label className="block">
              <span className="mb-1 block">{t("Favourite name on this device (optional)")}</span>
              <input value={name} maxLength={40} className={cn(ui.input, "min-h-10")}
                onChange={(event) => { setName(event.target.value); setError(""); }}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); save(); } }} />
            </label>
            <button className={cn(ui.btnSmall, "mt-2 min-h-10")} type="button" disabled={!name.trim()} onClick={save}>
              <Star className="size-4" aria-hidden="true" />{t("Save favourite")}
            </button>
          </div>
        ) : <p role="status">{t("Saved on this device as {name}.", { name: favourite.name })}</p>}
        {error ? <p role="alert" className="text-red-400">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-2 border-t border-stone-700/60 pt-3">
          <button className={ui.btnSecondary} type="button" onClick={close}>{t("Cancel")}</button>
          <button className={ui.btnPrimary} type="button" onClick={() => apply(voice)}>{t("Use mix")}</button>
        </div>
      </div>
    </Dialog>
  );
}

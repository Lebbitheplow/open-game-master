"use client";

import { Check, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import type { UploadView } from "@/lib/session-upload/service";
import { durationWords, type SpeakerChoice } from "@/lib/session-upload/upload-logic";
import type { VoiceView } from "@/lib/speaker-separation/voices";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { patchUpload, uploadAction } from "@/app/campaigns/[campaignId]/session-upload-client";
import { SpeakerSelect } from "@/app/campaigns/[campaignId]/SessionUploadProgress";

// The voices one microphone heard, for the GM to say who each is: a few
// seconds of each to hear, the first things it said, and a guess where a
// voice sounds like someone named in an earlier session. Shown as soon as
// the voices are told apart, so the GM can answer while the long
// transcription runs; the story waits only if a voice is still unknown
// when the words are all written down.

// One colour per voice, the same in the list and on its lines.
const DOTS = ["bg-amber-300", "bg-sky-300", "bg-emerald-300", "bg-rose-300", "bg-violet-300", "bg-lime-300", "bg-orange-300", "bg-teal-300"];

function voiceDot(voice: number): string {
  return DOTS[(voice - 1) % DOTS.length];
}

export function SessionVoices({
  campaignId,
  upload,
  speakers,
  onChanged,
}: {
  campaignId: string;
  upload: UploadView;
  speakers: SpeakerChoice[];
  onChanged: (upload: UploadView) => void;
}) {
  const t = useT();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => audio.current?.pause(), []);

  function hear(voice: VoiceView) {
    if (playing === voice.voice) {
      audio.current?.pause();
      setPlaying(null);
      return;
    }
    audio.current?.pause();
    const player = new Audio(`/api/campaigns/${campaignId}/session-uploads/${upload.id}/voices/${voice.voice}`);
    audio.current = player;
    player.onended = () => setPlaying((current) => (current === voice.voice ? null : current));
    player.onerror = () => {
      setPlaying(null);
      setError(t("That voice's sample is gone. Read what it said instead."));
    };
    setError("");
    setPlaying(voice.voice);
    void player.play().catch(() => setPlaying(null));
  }

  async function name(voice: number, choice: SpeakerChoice | null) {
    setError("");
    try {
      onChanged((await patchUpload(campaignId, upload.id, { voices: { [voice]: choice } })).upload);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  async function writeWithout() {
    setBusy(true);
    setError("");
    try {
      onChanged((await uploadAction(campaignId, upload.id, "write")).upload);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  const waiting = upload.status === "waiting";
  const guessed = upload.voices.some((voice) => voice.guess && !voice.choice);
  return (
    <section aria-labelledby={`voices-${upload.id}`} className="reveal space-y-2" data-session-voices="">
      <h3 id={`voices-${upload.id}`} className="font-display text-sm tracking-wide text-amber-100">
        {t("Who is speaking")}
      </h3>
      <p className="text-xs leading-5 text-stone-400">
        {guessed
          ? t("One microphone heard {count} voices. Listen to each and say who it is; voices from earlier sessions are already guessed.", { count: upload.voices.length })
          : t("One microphone heard {count} voices. Listen to each and say who it is, once: later sessions will know them.", { count: upload.voices.length })}
      </p>
      <ul className="stagger space-y-2">
        {upload.voices.map((voice) => {
          const shown = voice.choice ?? voice.guess?.choice ?? null;
          const isGuess = !voice.choice && Boolean(voice.guess);
          return (
            <li key={voice.voice} className="live-in rounded-lg border border-stone-800 bg-stone-900/40 p-2.5" data-voice={voice.voice}>
              <div className="flex flex-wrap items-center gap-2">
                <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", voiceDot(voice.voice), playing === voice.voice && "breathe")} />
                <span className="text-sm text-stone-100">{voice.name}</span>
                <span className="text-xs text-stone-500">{t("spoke for {time}", { time: durationWords(voice.seconds) })}</span>
                {voice.sample ? (
                  <button
                    type="button"
                    onClick={() => hear(voice)}
                    aria-label={playing === voice.voice ? t("Stop {name}", { name: voice.name }) : t("Hear {name}", { name: voice.name })}
                    aria-pressed={playing === voice.voice}
                    className={cn(ui.btnSmall, "ml-auto h-10 min-w-10 px-3")}
                  >
                    {playing === voice.voice ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}
                    <span className="hidden sm:inline">{playing === voice.voice ? t("Stop") : t("Hear them")}</span>
                  </button>
                ) : null}
              </div>
              {voice.quotes.length ? (
                <ul className="mt-1.5 space-y-0.5">
                  {voice.quotes.map((quote, index) => (
                    <li key={index} className="truncate text-xs italic leading-5 text-stone-400" title={quote}>
                      “{quote}”
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <SpeakerSelect
                  label={t("Who is {name}?", { name: voice.name })}
                  value={shown}
                  speakers={speakers}
                  fallback={t("Guest")}
                  unnamed={t("Not named yet")}
                  onChange={(next) => void name(voice.voice, next)}
                />
                {isGuess ? (
                  <>
                    <span className="text-xs text-amber-200/90">{t("A guess: sounds like {name}", { name: voice.guess!.choice.label })}</span>
                    <button type="button" onClick={() => void name(voice.voice, voice.guess!.choice)} className={cn(ui.btnSmall, "h-10")}>
                      <Check aria-hidden="true" className="size-4" /> {t("That's right")}
                    </button>
                  </>
                ) : voice.choice ? (
                  <span className="reveal-pop inline-flex items-center gap-1 text-xs text-emerald-200">
                    <Check aria-hidden="true" className="tick-in size-3.5" /> {t("Named")}
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {error ? (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      ) : null}
      {waiting ? (
        <div className="reveal flex flex-wrap items-center gap-2 border-t border-stone-800 pt-2">
          <p className="min-w-0 flex-1 basis-56 text-xs leading-5 text-stone-400">
            {t("Name the last voices and the story gets written. Or write it now: their lines keep Speaker 1, Speaker 2, and you can name them later.")}
          </p>
          <button type="button" disabled={busy} onClick={() => void writeWithout()} className={cn(ui.btnSecondary, "h-10")}>
            {t("Write it without names")}
          </button>
        </div>
      ) : null}
    </section>
  );
}

// A member's own voice print at this table, in the table's settings: shown
// only to someone the table keeps one of (named in a recording), with the
// one thing they can do about it.
export function VoicePrintCard({ campaignId }: { campaignId: string }) {
  const t = useT();
  const capabilities = useCapabilities();
  const offered = hostOffers(capabilities, "speakerSeparation");
  const [sessions, setSessions] = useState(0);
  const [forgotten, setForgotten] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!offered) return;
    let gone = false;
    void fetch(`/api/campaigns/${campaignId}/voice-print`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { sessions: 0 }))
      .then((body: { sessions?: number }) => !gone && setSessions(body.sessions ?? 0))
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [campaignId, offered]);
  async function forget() {
    const sure = await appConfirm(t("Forget your voice print at this table? Later recordings will not recognise you until the GM names your voice again."), {
      title: t("Forget your voice print?"),
      actionLabel: t("Forget it"),
      tone: "danger",
    });
    if (!sure) return;
    setError("");
    const response = await fetch(`/api/campaigns/${campaignId}/voice-print`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
    if (!response?.ok) {
      setError(t("That did not go through. Try again."));
      return;
    }
    setForgotten(true);
    setSessions(0);
  }
  if (!offered || (!sessions && !forgotten)) return null;
  return (
    <div id="ss-voice" className="reveal mb-3 scroll-mt-2 rounded-lg border border-stone-800 bg-stone-950/40 p-3" data-voice-print="">
      <p className="mb-1 text-xs font-medium text-stone-400">{t("Your voice print")}</p>
      {forgotten ? (
        <p role="status" className="live-in flex items-center gap-1.5 text-xs text-emerald-200">
          <Check aria-hidden="true" className="tick-in size-3.5" /> {t("Forgotten. Recordings of this table no longer recognise your voice.")}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 basis-56 text-xs leading-5 text-stone-500">
            {sessions === 1
              ? t("This table recognises your voice in recordings of its sessions, learnt from the one where the GM named you. It keeps numbers a speaker model gives, never a recording.")
              : t("This table recognises your voice in recordings of its sessions, learnt from {count} where the GM named you. It keeps numbers a speaker model gives, never a recording.", { count: sessions })}
          </p>
          <button type="button" onClick={() => void forget()} className={cn(ui.btnSecondary, "h-10")}>
            {t("Forget my voice print")}
          </button>
        </div>
      )}
      {error ? (
        <p role="alert" className="mt-1 text-xs text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

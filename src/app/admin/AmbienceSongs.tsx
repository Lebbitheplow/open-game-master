"use client";

import { ArrowDown, ArrowUp, Check, GripVertical, Loader2, Play, Square } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SelectField } from "@/app/admin/AdminSettingsFields";
import { cueById } from "@/lib/ambience/catalog";
import { SONG_NAME_MAX } from "@/lib/ambience/song-book-logic";
import type { SongCue, SongRow } from "@/lib/ambience/songs";
import { registerOutput, releaseOutput } from "@/lib/audio-devices";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/effects-mode";
import { useT, useTp } from "@/lib/locale";
import { ui } from "@/lib/ui";

// The songs of one room or mood, in the order they play: hear one, type its
// name, move it (issue 1683). A table's own files show the title they carry,
// and one that carries none is only "battle-3" until somebody who has heard
// it says what it is, which no default can. Moving a song used to mean
// renaming its file and every file after it.

const ROUTE = "/api/admin/ambience/songs";

const iconButton = cn(ui.iconAction, "grid size-9 shrink-0 place-items-center opacity-100 text-stone-400 pointer-coarse:size-10 disabled:opacity-40");

async function request(body?: Record<string, unknown>): Promise<SongCue[] | string> {
  try {
    const response = await fetch(ROUTE, {
      method: body ? "PATCH" : "GET",
      cache: "no-store",
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const data = (await response.json()) as { cues?: SongCue[]; error?: string };
    return response.ok && data.cues ? data.cues : data.error ?? "That did not take.";
  } catch {
    return "The server could not be reached.";
  }
}

// One song at a time, whichever row it was started from.
function useSongPreview() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState("");
  const [failed, setFailed] = useState("");
  const stop = useCallback(() => {
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      audio.pause();
      releaseOutput(audio);
    }
    setPlaying("");
  }, []);
  useEffect(() => stop, [stop]);
  const toggle = (song: SongRow) => {
    const same = playing === song.file;
    stop();
    setFailed("");
    if (same) {
      return;
    }
    const audio = registerOutput(new Audio(song.url));
    audio.onended = stop;
    audioRef.current = audio;
    setPlaying(song.file);
    audio.play().catch(() => {
      // Another song, or Stop, called this one off: nothing failed.
      if (audioRef.current === audio) {
        stop();
        setFailed(song.file);
      }
    });
  };
  return { playing, failed, stop, toggle };
}

function SongName({ song, onSave }: { song: SongRow; onSave: (name: string) => Promise<boolean> }) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const value = draft ?? song.name;
  const save = async () => {
    const name = value.trim();
    if (draft === null || name === song.name) {
      setDraft(null);
      return;
    }
    setState("saving");
    const saved = await onSave(name);
    // What was typed stays in the field when it could not be kept.
    if (saved) {
      setDraft(null);
    }
    setState(saved ? "saved" : "");
  };
  return (
    <span className="relative block min-w-0 grow">
      <input
        type="text"
        value={value}
        onChange={(event) => {
          setDraft(event.target.value);
          setState("");
        }}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            void save();
          } else if (event.key === "Escape") {
            setDraft(null);
          }
        }}
        maxLength={SONG_NAME_MAX}
        placeholder={song.title}
        aria-label={t("Name of {song}", { song: song.title })}
        className={cn(ui.input, "pr-8 pointer-coarse:min-h-10", song.name || draft !== null ? "" : "placeholder:text-stone-200")}
      />
      <span role="status" className="pointer-events-none absolute inset-y-0 right-2 grid place-items-center text-emerald-300">
        {state === "saving" ? <Loader2 className="size-4 animate-spin" aria-label={t("Saving")} /> : null}
        {state === "saved" ? <Check className="live-in size-4" aria-label={t("Saved")} /> : null}
      </span>
    </span>
  );
}

// `version` changes when files may have come or gone (a rescan, a pack).
export function AmbienceSongs({ version }: { version: string }) {
  const t = useT();
  const tp = useTp();
  const still = useReducedMotion();
  const [cues, setCues] = useState<SongCue[]>([]);
  const [picked, setPicked] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  // Each row's top before a move, so it slides from where it was.
  const before = useRef<Map<string, number> | null>(null);
  const preview = useSongPreview();
  const { stop } = preview;

  useEffect(() => {
    let current = true;
    void request().then((result) => {
      if (!current) return;
      if (typeof result === "string") setError(result);
      else setCues(result);
    });
    return () => {
      current = false;
    };
  }, [version]);

  const cue = cues.find((entry) => entry.cueId === picked) ?? cues[0];
  const songs = cue?.songs ?? [];

  useLayoutEffect(() => {
    const tops = before.current;
    before.current = null;
    if (!tops || still) return;
    for (const [file, row] of rows.current) {
      const was = tops.get(file);
      const delta = was === undefined ? 0 : was - row.getBoundingClientRect().top;
      if (delta) row.animate([{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }], { duration: 220, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    }
  }, [cues, still]);

  const send = async (body: Record<string, unknown>): Promise<boolean> => {
    setError("");
    const result = await request(body);
    if (typeof result === "string") {
      setError(result);
      // The list as the server has it: a move that was refused goes back.
      const now = await request();
      if (typeof now !== "string") setCues(now);
      return false;
    }
    setCues(result);
    return true;
  };

  // One save at a time, each with the whole order, so quick moves land in the
  // order they were made.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const move = (from: number, to: number) => {
    if (!cue || from < 0 || to < 0 || to >= songs.length || from === to) return;
    before.current = new Map([...rows.current].map(([file, row]) => [file, row.getBoundingClientRect().top]));
    const next = [...songs];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setCues(cues.map((entry) => (entry.cueId === cue.cueId ? { ...entry, songs: next } : entry)));
    const body = { cueId: cue.cueId, files: next.map((song) => song.file) };
    queue.current = queue.current.then(() => send(body));
  };

  if (!cue) {
    return error ? <p role="alert" className="text-sm text-red-300">{t(error)}</p> : null;
  }
  const groups = { music: t("Music"), bed: t("Rooms") };
  return (
    <div className="space-y-3 border-t border-stone-800 pt-4" data-library-songs="">
      <SelectField
        label={t("Songs in")}
        hint={t("The songs play in this order. Type a name to change what the table sees; clear it to go back to the file's own title.")}
        value={cue.cueId}
        onChange={(cueId) => {
          stop();
          setPicked(cueId);
        }}
        options={cues.map((entry) => ({
          value: entry.cueId,
          label: `${t(cueById(entry.cueId)?.label ?? entry.cueId)} · ${tp("1 file", "{count} files", { count: entry.songs.length })}`,
          group: groups[entry.layer],
        }))}
      />
      <ol className="space-y-2">
        {songs.map((song, index) => {
          const shown = song.name || song.title;
          const playing = preview.playing === song.file;
          return (
            <li
              key={song.file}
              ref={(row) => {
                if (row) rows.current.set(song.file, row);
                else rows.current.delete(song.file);
              }}
              data-song={song.file}
              draggable={dragging === song.file}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", shown);
              }}
              onDragOver={(event) => {
                if (dragging === null) return;
                event.preventDefault();
                setOver(song.file);
              }}
              onDrop={(event) => {
                event.preventDefault();
                move(songs.findIndex((entry) => entry.file === dragging), index);
                setDragging(null);
                setOver(null);
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
              className={cn(
                "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-stone-800 bg-stone-900/60 p-2 transition-shadow",
                dragging === song.file && "opacity-60",
                over === song.file && dragging !== song.file && "ring-1 ring-amber-400/60",
              )}
            >
              <span className="w-6 shrink-0 text-right text-sm tabular-nums text-stone-400">{index + 1}</span>
              <button
                type="button"
                onClick={() => preview.toggle(song)}
                aria-pressed={playing}
                aria-label={playing ? t("Stop {song}", { song: shown }) : t("Play {song}", { song: shown })}
                className={cn(iconButton, playing && "text-amber-200")}
              >
                {playing ? <Square className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              </button>
              <SongName song={song} onSave={(name) => send({ file: song.file, name })} />
              {songs.length > 1 ? (
                <span className="flex shrink-0 items-center max-sm:ml-auto">
                  <button
                    type="button"
                    aria-label={t("Move {name}: drag it, or press the up and down arrows", { name: shown })}
                    title={t("Drag to reorder")}
                    onPointerDown={() => setDragging(song.file)}
                    onPointerUp={() => setDragging(null)}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                      event.preventDefault();
                      move(index, index + (event.key === "ArrowUp" ? -1 : 1));
                      // The grip keeps the keyboard's focus at the row's new place.
                      requestAnimationFrame(() => rows.current.get(song.file)?.querySelector<HTMLElement>("[data-song-grip]")?.focus());
                    }}
                    data-song-grip=""
                    className={cn(iconButton, "cursor-grab touch-none active:cursor-grabbing pointer-coarse:hidden")}
                  >
                    <GripVertical className="size-4" aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={t("Move {name} up", { name: shown })} disabled={index === 0} onClick={() => move(index, index - 1)} className={iconButton}>
                    <ArrowUp className="size-4" aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={t("Move {name} down", { name: shown })} disabled={index === songs.length - 1} onClick={() => move(index, index + 1)} className={iconButton}>
                    <ArrowDown className="size-4" aria-hidden="true" />
                  </button>
                </span>
              ) : null}
              <span className="min-w-0 basis-full truncate pl-8 text-xs text-stone-400">
                {song.name ? `${song.title} · ` : ""}
                {t(song.author)} · {song.file}
              </span>
              {preview.failed === song.file ? (
                <span role="alert" className="live-in basis-full pl-8 text-xs text-red-300">{t("This song could not be played.")}</span>
              ) : null}
            </li>
          );
        })}
      </ol>
      {error ? <p role="alert" className="text-sm text-red-300">{t(error)}</p> : null}
    </div>
  );
}

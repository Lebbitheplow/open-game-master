"use client";

import { dueStings, type HeardTo, type Sting } from "@/lib/ambience/sting-queue-logic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { readStored } from "@/lib/safe-storage";
import type { AmbienceState } from "@/lib/ambience/logic";
import { listIsOld, SONG_LAYERS, type TableSongs } from "@/lib/ambience/table-song-logic";
import type { LoopPoints } from "@/lib/ambience/loop-points-logic";
import { AmbiencePlayer, type AmbienceLayerName, type PlayerSnapshot } from "@/lib/ambience/player";
import { registerOutput, releaseOutput } from "@/lib/audio-devices";
import { armLevels, setMediaLevel } from "@/lib/media-level";
import { AUDIO_PREF_FIELDS, hydrateAudioPrefs, writeAudioPref, type AudioPrefField } from "@/lib/audio-prefs";

// Plays what the table is hearing, in this browser, at this listener's own
// volume.
//
// The server decides WHAT plays and every seat gets the same answer; how
// loud it is, and whether it plays at all, is nobody's business but the
// person wearing the headphones. So the cue rides the campaign stream and
// the volumes live in localStorage, exactly the split narration audio uses
// (useNarrationAudio.ts), read through useSyncExternalStore so the server
// render starts muted and the client snapshot takes over at hydration.
//
// How the sound is actually made is src/lib/ambience/player.ts; this hook
// feeds it the stream, the prefs and the clock, and reads it back for the
// sound panel.

const PREFS_EVENT = AUDIO_PREF_FIELDS.ambienceMuted.event;
const TICK_MS = 50;

function subscribePrefs(callback: () => void) {
  window.addEventListener(PREFS_EVENT, callback);
  return () => window.removeEventListener(PREFS_EVENT, callback);
}

function readFlag(field: AudioPrefField) {
  const stored = readStored(AUDIO_PREF_FIELDS[field].key);
  return stored === null ? false : stored === "1";
}

function readLevel(field: AudioPrefField, fallback: number) {
  const stored = readStored(AUDIO_PREF_FIELDS[field].key);
  if (stored === null) {
    return fallback;
  }
  const value = Number(stored);
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

const readMuted = () => readFlag("ambienceMuted");
const readVolume = () => readLevel("ambienceVolume", 0.6);
const readBedLevel = () => readLevel("ambienceBedLevel", 1);
const readMusicLevel = () => readLevel("ambienceMusicLevel", 1);
const readMusicRepeat = () => readFlag("ambienceMusicRepeat");
const readBedRepeat = () => readFlag("ambienceBedRepeat");

// A take's loop points, in seconds, come only from a server that read them
// from the file's tags (src/lib/ambience/loop-points-logic.ts); `tune` marks a
// room sound that is music (carriesTune).
export type AmbienceTracks = Record<string, Array<{ url: string; title: string; loopStart?: number; loopEnd?: number; tune?: boolean }>>;

export type AmbienceCounts = Record<"bed" | "music" | "sting", { installed: number; total: number; files: number }>;

export type AmbienceAudio = {
  muted: boolean;
  // The listener's master, and how the room and the music sit against it.
  volume: number;
  bedLevel: number;
  musicLevel: number;
  // The music stays on its song until the scene changes it or Next is
  // pressed, rather than moving on to the cue's next take.
  musicRepeat: boolean;
  bedRepeat: boolean;
  unlocked: boolean;
  // A scene this install can play is set, and the browser has not had the
  // gesture it needs to start it. The player waits in silence until then,
  // so the table says so (AudioWaitingBanner.tsx).
  waiting: boolean;
  // True once the library has at least one file. False means nobody has
  // installed the sound library, and the control says so rather than
  // offering a volume slider for silence.
  installed: boolean;
  // Which cues this install can play, with every take's title, and how much
  // of each layer that covers.
  tracks: AmbienceTracks;
  counts: AmbienceCounts | null;
  // Asks the server again which cues it can play: the Sound panel calls
  // this once an admin's pack install lands, so the table hears it without
  // a reload.
  refresh: () => void;
  // What the server says is playing, held layers included.
  state: AmbienceState;
  // What this browser is actually doing with it.
  playing: PlayerSnapshot;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
  setBedLevel: (level: number) => void;
  setMusicLevel: (level: number) => void;
  setMusicRepeat: (repeat: boolean) => void;
  setBedRepeat: (repeat: boolean) => void;
  unlock: () => void;
  // The next take of a layer, now, on this device alone.
  skip: (layer: AmbienceLayerName) => void;
  // Held down while narration is speaking.
  setDucked: (ducked: boolean) => void;
};

const SILENT: PlayerSnapshot = {
  bed: { cueId: null, take: 0, takes: 0, playing: false, hushed: false, apart: false },
  music: { cueId: null, take: 0, takes: 0, playing: false, hushed: false, apart: false },
  blocked: false,
};

export function useAmbienceAudio(
  ambience: AmbienceState,
  stings: readonly Sting[],
  enabled: boolean,
  // A sting about to sound at a set moment, "" for none (a pop scare's).
  soon = "",
  // Whose table it is, and whether this seat's Next and Repeat are the
  // table's (issue 1683).
  table: { campaignId: string; steers: boolean } = { campaignId: "", steers: false },
): AmbienceAudio {
  const muted = useSyncExternalStore(subscribePrefs, readMuted, () => true);
  const volume = useSyncExternalStore(subscribePrefs, readVolume, () => 0.6);
  const bedLevel = useSyncExternalStore(subscribePrefs, readBedLevel, () => 1);
  const musicLevel = useSyncExternalStore(subscribePrefs, readMusicLevel, () => 1);
  const musicRepeat = useSyncExternalStore(subscribePrefs, readMusicRepeat, () => false);
  const bedRepeat = useSyncExternalStore(subscribePrefs, readBedRepeat, () => false);
  const [unlocked, setUnlocked] = useState(false);
  const [tracks, setTracks] = useState<AmbienceTracks | null>(null);
  const [counts, setCounts] = useState<AmbienceCounts | null>(null);
  const [playing, setPlaying] = useState<PlayerSnapshot>(SILENT);
  const playerRef = useRef<AmbiencePlayer | null>(null);
  // How far through the stings this device is, so a re-render never sounds
  // one twice.
  const heardRef = useRef<HeardTo>({ n: 0, at: 0 });
  const { campaignId, steers } = table;
  const campaignRef = useRef(campaignId);
  useEffect(() => {
    campaignRef.current = campaignId;
  }, [campaignId]);

  // One player per mount, ticking while mounted, gone at unmount.
  useEffect(() => {
    armLevels();
    const player = new AmbiencePlayer({
      create: (url) => registerOutput(new Audio(url)),
      release: (audio) => releaseOutput(audio as HTMLAudioElement),
      setLevel: (audio, level) => setMediaLevel(audio as HTMLAudioElement, level),
      now: () => performance.now(),
      // The song after it is already playing here: this brings the others
      // along, and the answer puts this device right if it had missed a
      // change. Unanswered, it says so again at the next song's end.
      songEnded: (layer, at) => {
        fetch(`/api/campaigns/${campaignRef.current}/ambience/song`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ layer, after: at }),
        })
          .then((response) => (response.ok ? response.json() : null))
          .then((data: { ambience?: AmbienceState } | null) => {
            if (data?.ambience && playerRef.current === player) {
              player.followSongs(data.ambience.songs ?? {});
            }
          })
          .catch(() => {});
      },
    });
    playerRef.current = player;
    const unsubscribe = player.onChange(() => setPlaying(player.snapshot()));
    const timer = window.setInterval(() => player.tick(), TICK_MS);
    return () => {
      window.clearInterval(timer);
      unsubscribe();
      player.dispose();
      playerRef.current = null;
    };
  }, []);

  // Which cues this install can actually play. One fetch per mount, and one
  // more per refresh(); a table with no library gets an empty map and the
  // whole hook goes quiet.
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((value) => value + 1), []);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    fetch("/api/ambience", generation ? { cache: "no-store" } : undefined)
      .then((response) => (response.ok ? response.json() : { tracks: {} }))
      .then((data) => {
        if (!cancelled) {
          setTracks(data.tracks ?? {});
          setCounts(data.counts ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTracks({});
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, generation]);

  // The account copy of the prefs, applied over localStorage unless the
  // user touched a control first (src/lib/audio-prefs.ts).
  useEffect(() => {
    hydrateAudioPrefs();
  }, []);

  useEffect(() => {
    const urls: Record<string, string[]> = {};
    const loops: Record<string, LoopPoints> = {};
    const tunes = new Set<string>();
    for (const [cueId, takes] of Object.entries(tracks ?? {})) {
      urls[cueId] = takes.map((take) => take.url);
      for (const take of takes) {
        if (take.tune) {
          tunes.add(take.url);
        }
        if (typeof take.loopStart === "number") {
          loops[take.url] = typeof take.loopEnd === "number" ? { start: take.loopStart, end: take.loopEnd } : { start: take.loopStart };
        }
      }
    }
    playerRef.current?.setTracks(urls, loops, tunes);
  }, [tracks]);

  useEffect(() => {
    playerRef.current?.setScene(enabled ? ambience.bed : null, enabled ? ambience.music : null, ambience.songs);
  }, [ambience.bed, ambience.music, ambience.songs, enabled]);

  // The table is on a song this page's list does not have: somebody added it
  // since. Asked for once a song.
  const askedForRef = useRef("");
  const unlisted =
    (["bed", "music"] as const)
      .filter((layer) => tracks && ambience[layer])
      .map((layer) => ambience.songs?.[layer]?.url)
      .find((url) => url && !Object.values(tracks ?? {}).some((takes) => takes.some((take) => take.url === url))) ?? "";
  useEffect(() => {
    if (enabled && unlisted && askedForRef.current !== unlisted) {
      askedForRef.current = unlisted;
      refresh();
    }
  }, [enabled, unlisted, refresh]);
  // Or the table went on to a song this list has somewhere else.
  const songsRef = useRef<{ songs?: TableSongs; bed: string | null; music: string | null }>({ bed: null, music: null });
  useEffect(() => {
    const before = songsRef.current;
    songsRef.current = ambience;
    const old = SONG_LAYERS.some((layer) => {
      const cueId = ambience[layer];
      return cueId && cueId === before[layer] && listIsOld(before.songs?.[layer], ambience.songs?.[layer], (tracks?.[cueId] ?? []).map((take) => take.url));
    });
    if (enabled && old) {
      refresh();
    }
  }, [enabled, ambience, tracks, refresh]);

  useEffect(() => {
    playerRef.current?.setLevels({ master: volume, bed: bedLevel, music: musicLevel, muted });
  }, [volume, bedLevel, musicLevel, muted]);

  useEffect(() => {
    const shared = steers && Boolean(ambience.songs?.music);
    playerRef.current?.setRepeat("music", musicRepeat && !shared, ambience.repeat?.includes("music"));
  }, [musicRepeat, steers, ambience.songs, ambience.repeat]);

  useEffect(() => {
    const shared = steers && Boolean(ambience.songs?.bed);
    playerRef.current?.setRepeat("bed", bedRepeat && !shared, ambience.repeat?.includes("bed"));
  }, [bedRepeat, steers, ambience.songs, ambience.repeat]);

  useEffect(() => {
    playerRef.current?.setUnlocked(unlocked && enabled);
  }, [unlocked, enabled]);

  const setMuted = useCallback((next: boolean) => writeAudioPref("ambienceMuted", next), []);
  const setVolume = useCallback((next: number) => writeAudioPref("ambienceVolume", Math.max(0, Math.min(1, next))), []);
  const setBedLevel = useCallback((next: number) => writeAudioPref("ambienceBedLevel", Math.max(0, Math.min(1, next))), []);
  const setMusicLevel = useCallback((next: number) => writeAudioPref("ambienceMusicLevel", Math.max(0, Math.min(1, next))), []);
  const setMusicRepeat = useCallback((next: boolean) => writeAudioPref("ambienceMusicRepeat", next), []);
  const setBedRepeat = useCallback((next: boolean) => writeAudioPref("ambienceBedRepeat", next), []);
  const unlock = useCallback(() => {
    setUnlocked(true);
    // Retry during the gesture itself, even when an earlier gesture already
    // marked this browser unlocked but the browser refused play().
    if (enabled) {
      playerRef.current?.setUnlocked(true);
    }
  }, [enabled]);
  const skip = useCallback((layer: AmbienceLayerName) => playerRef.current?.skip(layer), []);
  const setDucked = useCallback((ducked: boolean) => playerRef.current?.setLevels({ ducked }), []);

  // A later gesture can retry a cue that the browser refused after the first.
  // On the click, as narration's (useNarrationAudio.ts): unlocking takes the
  // sound banner off the composer, and on the press that moved the button
  // being pressed out from under the release.
  useEffect(() => {
    if (!enabled) {
      return;
    }
    window.addEventListener("click", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("click", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [enabled, unlock]);

  useEffect(() => {
    const due = dueStings(stings, heardRef.current);
    heardRef.current = due.heard;
    if (!enabled) {
      return;
    }
    for (const { cue, at, wait } of due.play) {
      if (wait) {
        window.setTimeout(() => playerRef.current?.sting(cue, at), wait);
      } else {
        playerRef.current?.sting(cue, at);
      }
    }
  }, [stings, enabled]);

  // Fetched ahead, once the list of files is in, so it starts on its moment.
  useEffect(() => {
    if (soon && enabled && tracks) {
      playerRef.current?.prime(soon);
    }
  }, [soon, enabled, tracks]);

  const installed = Boolean(tracks && Object.keys(tracks).length);
  const waiting =
    enabled &&
    !muted &&
    !unlocked &&
    [ambience.bed, ambience.music].some((cueId) => Boolean(cueId && tracks?.[cueId]?.length));
  // One object per real change, so the memoized header is not handed a new
  // ambience prop on every table render.
  return useMemo(
    () => ({
      muted,
      volume,
      bedLevel,
      musicLevel,
      musicRepeat,
      bedRepeat,
      unlocked,
      waiting,
      installed,
      tracks: tracks ?? {},
      counts,
      refresh,
      state: ambience,
      playing,
      setMuted,
      setVolume,
      setBedLevel,
      setMusicLevel,
      setMusicRepeat,
      setBedRepeat,
      unlock,
      skip,
      setDucked,
    }),
    [muted, volume, bedLevel, musicLevel, musicRepeat, bedRepeat, unlocked, waiting, installed, tracks, counts, refresh, ambience, playing, setMuted, setVolume, setBedLevel, setMusicLevel, setMusicRepeat, setBedRepeat, unlock, skip, setDucked],
  );
}

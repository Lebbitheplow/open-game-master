import { bedUnderMusic, cueById } from "@/lib/ambience/catalog";
import { loopWithin, wrappedTime, type LoopPoints } from "@/lib/ambience/loop-points-logic";
import type { TableSong, TableSongs } from "@/lib/ambience/table-song-logic";

// The table's sound, as a machine: two looping layers and a pool of
// one-shots, with every rule about how they fade in, hand over and sit under
// narration in one place that has no idea React exists.
//
// Why a layer is more than one <audio>: a cue may have several takes
// (battle.mp3, battle-2.mp3), and even one take should not hard-cut back to
// its own start. So a layer keeps the playing take and, a second and a half
// before it ends, starts the next one (or the same one again) and crosses
// between them. Changing cue is the same move with a different file, and
// muting, ducking and the sliders only move the target the fades aim at.
// A listener can make a layer repeat its take (issue 1262), and a take that
// comes back after itself and marks loop points jumps back on the same
// element instead (loop-points-logic.ts).
//
// Which take is the table's to say where it says one (issue 1683,
// table-song-logic.ts): a device goes on to the next at its own song's end,
// says so, and follows when the table moves. A listener who pressed Next for
// themselves is apart from it until the next song.
//
// Framework-free and element-agnostic: the hook hands in how to make an
// element and how to let it go (the output router wants to know about every
// one), and the tests hand in a fake. Time moves through tick(), which the
// hook drives from a timer and the tests drive by hand.

export type AmbienceLayerName = "bed" | "music";

// The slice of HTMLAudioElement the player touches.
export type AudioLike = {
  src: string;
  loop: boolean;
  volume: number;
  currentTime: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  preload: string;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

export type PlayerDeps = {
  create: (url: string) => AudioLike;
  release: (audio: AudioLike) => void;
  // How an element is made this loud: not every device lets a page set its
  // volume (src/lib/media-level.ts). Left out, the volume is set.
  setLevel?: (audio: AudioLike, level: number) => void;
  // This device played the table's song, the one from `at`, to its end.
  songEnded?: (layer: AmbienceLayerName, at: number) => void;
  now: () => number;
};

export type Levels = {
  master: number;
  bed: number;
  music: number;
  muted: boolean;
  // Held down while narration is being read aloud.
  ducked: boolean;
};

export type LayerSnapshot = {
  cueId: string | null;
  // Which take is playing, 1-based, and how many the cue has here.
  take: number;
  takes: number;
  playing: boolean;
  // Playing, and held silent because the music has a tune and so has this.
  hushed: boolean;
  // On a song of this listener's own while the table is on another.
  apart: boolean;
};

export type PlayerSnapshot = {
  bed: LayerSnapshot;
  music: LayerSnapshot;
  // The browser refused to start sound; the next unlock tries again.
  blocked: boolean;
};

export const CROSSFADE_MS = 1500;
// How far the room drops while the DM's narration is being read aloud. Not
// silence: the room should still be there behind the voice.
export const DUCK = 0.3;
// Three sounds can start together (sting-queue-logic.ts), and the fourth is
// for a longer one they land on, such as a scare's scream, which they would
// otherwise cut off.
const STING_POOL = 4;

type Sting = { audio: AudioLike; gain: number; ready: string; starting: Promise<void> | null };

// Free for another sound. One still loading is not: taken, its own sound
// would never be heard.
const idle = (entry: Sting) => !entry.starting && (entry.audio.paused || entry.audio.ended);

type Voice = {
  audio: AudioLike;
  url: string;
  playPending: boolean;
  // The cue's own trim, kept with the voice: one fading out after a change
  // of cue goes down from its own level, not the incoming cue's.
  gain: number;
  // The fade this voice is on: 0..1, with where it is going and when it
  // started, so a slider dragged mid-fade is obeyed on the next tick.
  fade: number;
  fadeFrom: number;
  fadeTo: number;
  fadeStart: number;
  // A bed whose recording is a tune of its own.
  tune: boolean;
  // How loud this voice sits under the music (bedUnderMusic), eased over a
  // crossfade so music starting or ending moves the room, never cuts it.
  // Kept with the voice: a cue's takes may be a song and a room tone.
  under: { from: number; to: number; start: number };
  onEnded: () => void;
};

type Layer = {
  name: AmbienceLayerName;
  cueId: string | null;
  urls: string[];
  index: number;
  current: Voice | null;
  // Voices fading out; let go when they reach silence.
  retiring: Voice[];
  // A play() the browser refused, to be retried on unlock.
  blocked: boolean;
  // The last of the table's songs this layer went along with, or chose not
  // to: only a later one moves it.
  followed: number;
  // The table's song this device last said had ended: until the answer it is
  // ahead of the table, not apart from it.
  reported: number;
};

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

// The sting an event played before its own recording shipped. A library
// installed earlier keeps its files and gains no new ones on an upgrade, and
// the scare reader and the GM are steered to the new creature calls, so a
// scare on such a table would play nothing at all.
const OLDER_PACK_STING: Record<string, string> = {
  spell_acid: "spell_dark",
  gunshot: "hit_ranged",
  energy_shot: "hit_ranged",
  spell_poison: "spell_dark",
  spell_psychic: "magic_cast",
  teleport: "magic_cast",
  beast_roar: "roar",
  dragon_roar: "roar",
  monster_snarl: "roar",
  monster_screech: "roar",
  horror_sting: "scream_close",
  banshee_wail: "scream",
};

export class AmbiencePlayer {
  private deps: PlayerDeps;
  private layers: Record<AmbienceLayerName, Layer>;
  private tracks: Record<string, string[]> = {};
  // Loop points by take URL, for the takes whose files declare them.
  private loops: Record<string, LoopPoints> = {};
  // Take URLs the server says are music of their own.
  private tunes: ReadonlySet<string> = new Set();
  // Layers the listener asked to stay on their take.
  private repeat: Record<AmbienceLayerName, boolean> = { bed: false, music: false };
  // Layers on repeat for the whole table: its song comes back, and a listener
  // apart from it still comes back to it.
  private tableRepeat: Record<AmbienceLayerName, boolean> = { bed: false, music: false };
  // What the table asked for, kept apart from what is resolved: the scene
  // usually arrives before the library does, and must be tried again then.
  private wanted: Record<AmbienceLayerName, string | null> = { bed: null, music: null };
  // The song the table is on, for the cues it says one for.
  private songs: TableSongs = {};
  private levels: Levels = { master: 0.6, bed: 1, music: 1, muted: false, ducked: false };
  private unlocked = false;
  // `ready` is the file an idle element was handed ahead of its sting.
  // `starting` is a play() still unanswered: the apps fetch a sound before
  // they start it, and until then its element looks paused.
  private stings: Sting[] = [];
  private listeners = new Set<() => void>();
  private disposed = false;

  constructor(deps: PlayerDeps) {
    this.deps = deps;
    this.layers = {
      bed: { name: "bed", cueId: null, urls: [], index: 0, current: null, retiring: [], blocked: false, followed: 0, reported: 0 },
      music: { name: "music", cueId: null, urls: [], index: 0, current: null, retiring: [], blocked: false, followed: 0, reported: 0 },
    };
  }

  // ---- what the hook sets ----

  // Which cues this install can play and the takes each has. A cue that
  // loses its files mid-session goes quiet on the next scene call.
  setTracks(tracks: Record<string, string[]>, loops: Record<string, LoopPoints> = {}, tunes: ReadonlySet<string> = new Set()) {
    this.tracks = tracks;
    this.loops = loops;
    this.tunes = tunes;
    this.setLayer("bed", this.wanted.bed);
    this.setLayer("music", this.wanted.music);
  }

  // What the table is hearing. A cue with no file here is silence, not an
  // error: the library is installed separately and may be partial.
  setScene(bed: string | null, music: string | null, songs: TableSongs = {}) {
    const before = this.wanted;
    this.wanted = { bed, music };
    for (const name of ["bed", "music"] as const) {
      const known = this.songs[name];
      const told = songs[name];
      // The page may still hold the state from before an answer the player
      // already has (followSongs).
      this.songs[name] = told && known && before[name] === this.wanted[name] && known.at > told.at ? known : told;
      this.setLayer(name, this.wanted[name]);
    }
  }

  // Where the table is, answered to a song this device said had ended.
  followSongs(songs: TableSongs) {
    this.setScene(this.wanted.bed, this.wanted.music, songs);
  }

  setLevels(levels: Partial<Levels>) {
    this.levels = { ...this.levels, ...levels };
    this.aimUnder();
    this.applyVolumes();
  }

  // The browser refuses audio before a user gesture. Once it has had one,
  // anything that was refused is tried again.
  setUnlocked(unlocked: boolean) {
    if (this.unlocked === unlocked) {
      if (unlocked) {
        for (const layer of Object.values(this.layers)) {
          if (layer.current && layer.blocked) {
            this.play(layer, layer.current);
          }
        }
      }
      return;
    }
    this.unlocked = unlocked;
    if (unlocked) {
      for (const layer of Object.values(this.layers)) {
        if (layer.cueId && !layer.current) {
          this.start(layer, layer.index, true);
        } else if (layer.current && layer.blocked) {
          this.play(layer, layer.current);
        }
      }
    } else {
      for (const layer of Object.values(this.layers)) {
        this.stop(layer);
      }
    }
    this.changed();
  }

  // Stay on the take that is playing rather than moving to the next one at
  // its end. Takes effect at the next end: nothing is cut.
  setRepeat(name: AmbienceLayerName, repeat: boolean, table = false) {
    this.repeat[name] = repeat;
    this.tableRepeat[name] = table;
  }

  // The next take of whatever this layer is playing, now rather than at the
  // end. With one take it simply starts over, crossfaded. With repeat on,
  // the take it lands on is the one that repeats.
  skip(name: AmbienceLayerName) {
    const layer = this.layers[name];
    if (!layer.cueId || !layer.urls.length) {
      return;
    }
    layer.reported = 0;
    this.start(layer, (layer.index + 1) % layer.urls.length, true);
    this.changed();
  }

  // A sting plays over whatever is running and is never queued: if two land
  // together the second one is simply the one you hear. A few elements are
  // reused rather than one made per sound, because each stays registered
  // with the output router for as long as it exists.
  //
  // A cue with several recordings plays another from one blow to the next.
  // `at` is the moment the server gave the event, so every device in the room
  // picks the same one.
  sting(cueId: string, at = 0) {
    // An older pack can still play the cue this event used before the
    // specialised effects shipped. A missing manual effect stays silent.
    if (!this.tracks[cueId]?.length) {
      cueId = OLDER_PACK_STING[cueId] ?? cueId;
    }
    const takes = this.tracks[cueId] ?? [];
    if (!takes.length || !this.unlocked || this.levels.muted) {
      return;
    }
    let sting = this.stings.find((entry) => takes.includes(entry.ready) && idle(entry));
    const primed = Boolean(sting);
    const url = sting?.ready || takes[Math.abs(Math.trunc(at)) % takes.length];
    // Another sound leaves a primed element for its own sting while the
    // pool has room, and takes it only when it does not.
    sting ??= this.stings.find((entry) => !entry.ready && idle(entry));
    if (!sting && this.stings.length >= STING_POOL) {
      sting = this.stings.find(idle);
    }
    if (!sting) {
      if (this.stings.length < STING_POOL) {
        sting = { audio: this.deps.create(url), gain: 0, ready: "", starting: null };
        this.stings.push(sting);
      } else {
        sting = this.stings[0];
        this.stings.push(...this.stings.splice(0, 1));
      }
    }
    // Handing a primed element its file again would start the fetch over.
    if (!primed) {
      sting.audio.src = url;
    }
    sting.ready = "";
    sting.gain = cueById(cueId)?.gain ?? 0.7;
    this.setLevel(sting.audio, clamp(this.levels.master * sting.gain));
    const entry = sting;
    const starting = entry.audio.play();
    entry.starting = starting;
    const answered = () => {
      if (entry.starting === starting) {
        entry.starting = null;
      }
    };
    starting.then(answered, answered);
  }

  // A sting the table is about to hear at a set moment (a pop scare's):
  // its file is fetched and decoded now, so the sound starts on the moment
  // and not a beat after it. Loading needs no gesture, so a table not yet
  // unlocked is primed too. A pool with every element sounding is left
  // alone: the sting then loads as it plays, as any other does.
  prime(cueId: string) {
    const url = this.tracks[cueId]?.[0];
    if (!url || this.levels.muted) {
      return;
    }
    if (this.stings.some((entry) => entry.ready === url && idle(entry))) {
      return;
    }
    let sting = this.stings.find(idle);
    if (!sting) {
      if (this.stings.length >= STING_POOL) {
        return;
      }
      sting = { audio: this.deps.create(url), gain: 0, ready: "", starting: null };
      this.stings.push(sting);
    }
    sting.audio.preload = "auto";
    sting.audio.src = url;
    sting.ready = url;
  }

  // ---- time ----

  // Advances every fade and hands a take over to the next one as it ends.
  // Called every few dozen milliseconds while the hook is mounted.
  tick() {
    if (this.disposed) {
      return;
    }
    const now = this.deps.now();
    for (const layer of Object.values(this.layers)) {
      const voice = layer.current;
      if (voice) {
        this.advance(voice, now);
        const loop = this.loopOf(layer, voice);
        if (loop) {
          if (loop.end !== undefined && !voice.audio.paused && voice.audio.currentTime >= loop.end) {
            voice.audio.currentTime = wrappedTime(voice.audio.currentTime, loop);
          }
        } else {
          const left = Number.isFinite(voice.audio.duration) ? voice.audio.duration - voice.audio.currentTime : Infinity;
          // Near the end: start the next take under this one. Only once the
          // element reports a duration and is actually running, so a take
          // still buffering is not pushed out by a stale number.
          if (!voice.audio.paused && left <= CROSSFADE_MS / 1000 && voice.audio.currentTime > CROSSFADE_MS / 1000) {
            this.handOver(layer, false);
          }
        }
      }
      for (const retiring of [...layer.retiring]) {
        this.advance(retiring, now);
        if (retiring.fade <= 0) {
          this.drop(layer, retiring);
        }
      }
    }
  }

  snapshot(): PlayerSnapshot {
    const info = (layer: Layer): LayerSnapshot => ({
      cueId: layer.cueId,
      take: layer.urls.length ? layer.index + 1 : 0,
      takes: layer.urls.length,
      playing: Boolean(layer.current && !layer.current.audio.paused),
      hushed: layer.current?.under.to === 0,
      apart: this.isApart(layer) && layer.reported !== this.songs[layer.name]?.at,
    });
    return {
      bed: info(this.layers.bed),
      music: info(this.layers.music),
      blocked: this.layers.bed.blocked || this.layers.music.blocked,
    };
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // Stop everything this player started and let the output router forget
  // the elements, so a torn-down session never leaves a loop running behind
  // the lobby.
  dispose() {
    this.disposed = true;
    for (const layer of Object.values(this.layers)) {
      // No fade: there will be no more ticks to finish one.
      if (layer.current) {
        this.retire(layer, layer.current);
      }
      for (const voice of [...layer.retiring]) {
        this.drop(layer, voice);
      }
      layer.cueId = null;
      layer.urls = [];
    }
    for (const { audio } of this.stings) {
      audio.pause();
      audio.src = "";
      this.deps.release(audio);
    }
    this.stings = [];
    this.listeners.clear();
  }

  // ---- the layers ----

  private setLayer(name: AmbienceLayerName, cueId: string | null) {
    const layer = this.layers[name];
    // Snow in a gale used to play wind. Keep that for pre-snowstorm packs.
    if (cueId === "snowstorm" && !this.tracks.snowstorm?.length) {
      cueId = "wind";
    }
    const urls = cueId ? this.tracks[cueId] ?? [] : [];
    const resolved = urls.length ? cueId : null;
    if (resolved === layer.cueId) {
      const tracksChanged = urls.length !== layer.urls.length || urls.some((url, index) => url !== layer.urls[index]);
      if (!tracksChanged) {
        this.follow(layer);
        return;
      }
      const currentIndex = layer.current ? urls.indexOf(layer.current.url) : -1;
      layer.urls = urls;
      if (currentIndex >= 0) {
        layer.index = currentIndex;
        this.follow(layer);
        this.changed();
        return;
      }
      if (this.follow(layer)) {
        return;
      }
      layer.index = Math.min(layer.index, urls.length - 1);
      if (this.unlocked) {
        this.start(layer, layer.index, true);
      }
      this.changed();
      return;
    }
    layer.cueId = resolved;
    layer.urls = urls;
    this.aimUnder();
    // A fresh cue starts on the table's song. Where the table names none, on
    // whichever take comes up, so a long session hears them all.
    const song = this.tableSong(layer);
    layer.followed = song?.at ?? 0;
    layer.index = song ? urls.indexOf(song.url) : urls.length ? Math.floor(Math.random() * urls.length) : 0;
    if (!resolved) {
      this.stop(layer);
    } else if (this.unlocked) {
      this.start(layer, layer.index, true);
    }
    this.changed();
  }

  // Starts take `index` of the layer's cue, fading it in, and sends the
  // current voice off to fade out. `cut` is a change of cue or a skip; a
  // hand-over at the end of a take is the same thing with a shorter
  // overlap already built in by when it was called.
  private start(layer: Layer, index: number, cut: boolean) {
    if (!layer.cueId || !layer.urls.length) {
      return;
    }
    const url = layer.urls[index % layer.urls.length];
    layer.index = index % layer.urls.length;
    const outgoing = layer.current;
    if (outgoing) {
      this.retire(layer, outgoing);
    }
    const audio = this.deps.create(url);
    audio.loop = false;
    audio.preload = "auto";
    this.setLevel(audio, 0);
    const tune = layer.name === "bed" && (this.tunes.has(url) || Boolean(cueById(layer.cueId)?.tune));
    const under = layer.name === "bed" ? this.underMusic(tune) : 1;
    const voice: Voice = {
      audio,
      url,
      playPending: false,
      gain: cueById(layer.cueId)?.gain ?? 0.5,
      fade: 0,
      fadeFrom: 0,
      fadeTo: 1,
      fadeStart: this.deps.now(),
      tune,
      under: { from: under, to: under, start: this.deps.now() },
      onEnded: () => {
        if (layer.current !== voice) {
          return;
        }
        // A loop that runs to the end of its file, or one the tick missed:
        // back to the loop's start on this element.
        const loop = this.loopOf(layer, voice);
        if (loop) {
          voice.audio.currentTime = loop.start;
          this.play(layer, voice);
          return;
        }
        // The tick missed the tail (a throttled background tab): hand over
        // now, with a cut rather than silence.
        this.handOver(layer, true);
        this.changed();
      },
    };
    audio.addEventListener("ended", voice.onEnded);
    layer.current = voice;
    layer.blocked = false;
    if (!cut) {
      // A hand-over at the tail: the outgoing voice is already near its
      // end, and the incoming one fades up over the same stretch.
      voice.fadeStart = this.deps.now();
    }
    this.play(layer, voice);
  }

  // The take that follows the one ending: itself when the layer repeats, the
  // table's when this listener was on one of their own, or else the next, and
  // the table is told so the others come along.
  private handOver(layer: Layer, cut: boolean) {
    const song = this.tableSong(layer);
    if (song && this.isApart(layer) && !this.repeat[layer.name]) {
      this.start(layer, layer.urls.indexOf(song.url), cut);
    } else if (this.repeats(layer)) {
      this.start(layer, layer.index, cut);
    } else {
      this.start(layer, (layer.index + 1) % layer.urls.length, cut);
      if (song) {
        layer.reported = song.at;
        this.deps.songEnded?.(layer.name, song.at);
      }
    }
  }

  // Whether the take that is on comes back after itself.
  private repeats(layer: Layer): boolean {
    return this.repeat[layer.name] || (this.tableRepeat[layer.name] && !this.isApart(layer));
  }

  // The table's song, where this device's list has it.
  private tableSong(layer: Layer): TableSong | null {
    const song = this.songs[layer.name];
    return song && layer.urls.includes(song.url) ? song : null;
  }

  private isApart(layer: Layer): boolean {
    const song = this.tableSong(layer);
    return Boolean(song && layer.urls[layer.index] !== song.url);
  }

  // Goes along with a song the table went to since the last one, and says
  // whether it moved. A song this listener repeats is only left for one
  // somebody picked.
  private follow(layer: Layer): boolean {
    const song = this.tableSong(layer);
    if (!song || song.at <= layer.followed) {
      return false;
    }
    layer.followed = song.at;
    if (!this.isApart(layer) || (this.repeat[layer.name] && !song.picked)) {
      return false;
    }
    layer.index = layer.urls.indexOf(song.url);
    if (this.unlocked) {
      this.start(layer, layer.index, true);
    }
    this.changed();
    return true;
  }

  // The loop this voice keeps to, or null when it plays to the end and hands
  // over: a take moving on to another plays its outro first.
  private loopOf(layer: Layer, voice: Voice): LoopPoints | null {
    const loop = this.loops[voice.url];
    return loop && (this.repeats(layer) || layer.urls.length === 1) ? loopWithin(loop, voice.audio.duration) : null;
  }

  private play(layer: Layer, voice: Voice) {
    if (voice.playPending) {
      return;
    }
    voice.playPending = true;
    voice.audio.play().then(
      () => {
        voice.playPending = false;
        if (layer.current === voice) {
          layer.blocked = false;
          this.changed();
        }
      },
      () => {
        voice.playPending = false;
        // Autoplay still blocked, or the file went missing. Keep the voice
        // so the next unlock can try again, and say so.
        if (layer.current === voice) {
          layer.blocked = true;
          this.changed();
        }
      },
    );
  }

  private retire(layer: Layer, voice: Voice) {
    voice.audio.removeEventListener("ended", voice.onEnded);
    voice.fadeFrom = voice.fade;
    voice.fadeTo = 0;
    voice.fadeStart = this.deps.now();
    // On its way out it never comes back up: the song of the place just left
    // would swell for a moment as the music over it ended.
    const under = this.underAt(voice, voice.fadeStart);
    if (voice.under.to > under) {
      voice.under = { from: under, to: under, start: voice.fadeStart };
    }
    layer.retiring.push(voice);
    layer.current = null;
  }

  private drop(layer: Layer, voice: Voice) {
    layer.retiring = layer.retiring.filter((entry) => entry !== voice);
    voice.audio.pause();
    voice.audio.src = "";
    this.deps.release(voice.audio);
  }

  private stop(layer: Layer) {
    if (layer.current) {
      this.retire(layer, layer.current);
    }
    layer.blocked = false;
  }

  private setLevel(audio: AudioLike, level: number) {
    if (this.deps.setLevel) {
      this.deps.setLevel(audio, level);
    } else {
      audio.volume = level;
    }
  }

  // Moves a voice along its fade and sets the element's volume from it.
  private advance(voice: Voice, now: number) {
    const progress = clamp((now - voice.fadeStart) / CROSSFADE_MS);
    voice.fade = voice.fadeFrom + (voice.fadeTo - voice.fadeFrom) * progress;
    const layer = voice === this.layers.bed.current || this.layers.bed.retiring.includes(voice) ? this.layers.bed : this.layers.music;
    this.setLevel(voice.audio, clamp(voice.fade * this.target(layer, voice, now)));
  }

  // What one voice should be playing at, before its fade. A voice fading
  // out keeps its level: zeroing it here once its layer went silent made
  // the fight's music stop dead at the end instead of fading.
  private target(layer: Layer, voice: Voice, now: number): number {
    if (this.levels.muted) {
      return 0;
    }
    return clamp(this.levels.master * this.levels[layer.name] * voice.gain * this.underAt(voice, now) * (this.levels.ducked ? DUCK : 1));
  }

  private underAt(voice: Voice, now: number): number {
    const progress = clamp((now - voice.under.start) / CROSSFADE_MS);
    return voice.under.from + (voice.under.to - voice.under.from) * progress;
  }

  // A listener who turned the music all the way down hears none, so the room
  // gives way to nothing.
  private underMusic(tune: boolean): number {
    return bedUnderMusic(tune, this.levels.music > 0 ? this.layers.music.cueId : null);
  }

  // The bed's level under the music changes with the music and with the
  // listener's own music level; it eases from wherever it is now, and a
  // voice nobody has heard yet simply starts there.
  private aimUnder() {
    const voice = this.layers.bed.current;
    const to = voice ? this.underMusic(voice.tune) : 1;
    if (!voice || to === voice.under.to) {
      return;
    }
    const now = this.deps.now();
    voice.under = { from: voice.fade > 0 ? this.underAt(voice, now) : to, to, start: now };
    this.changed();
  }

  private applyVolumes() {
    const now = this.deps.now();
    for (const layer of Object.values(this.layers)) {
      if (layer.current) {
        this.advance(layer.current, now);
      }
      for (const voice of layer.retiring) {
        this.advance(voice, now);
      }
    }
    for (const { audio, gain } of this.stings) {
      if (!audio.paused && !audio.ended) {
        this.setLevel(audio, this.levels.muted ? 0 : clamp(this.levels.master * gain));
      }
    }
  }

  private changed() {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

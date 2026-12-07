import { pageOrigin } from "@/lib/navigation";
import { TTS_VOICES } from "@/lib/tts-voices";

// The narrator voices this server's speech backend really has (issue 89),
// asked of it once and kept for the page: every voice picker on a page
// shares the one answer. Kept apart from the pickers, with nothing heavy
// behind it, so the Admin panel can forget it when its speech settings are
// saved without loading them.
//
// Three things the first cache got wrong (audit F6):
//   - it had no host. The apps draw these screens against whichever host
//     they entered, on one page, so host A's list was offered at host B;
//   - a failed answer (a 502 while the server restarted) stored the shipped
//     Kokoro list as the server's own for the life of the page;
//   - nothing could forget it, so a speech backend changed in Admin kept its
//     old voices in every picker until a reload.

export type Voice = { id: string; label: string };
export type VoiceList = { voices: Voice[]; provider: string; defaultVoice: string };

// Until the server answers, and on a server older than the endpoint, the
// list is the shipped Kokoro one, as it always was.
export const SHIPPED_VOICES: VoiceList = {
  voices: TTS_VOICES.map((voice) => ({ id: voice.id, label: voice.label })),
  provider: "kokoro",
  defaultVoice: "af_heart",
};

const held = new Map<string, VoiceList>();
const inflight = new Map<string, Promise<VoiceList>>();

// This host's list if it has answered, for a picker's first draw.
export function heldTtsVoices(): VoiceList | null {
  return held.get(pageOrigin()) ?? null;
}

export function loadTtsVoices(): Promise<VoiceList> {
  const host = pageOrigin();
  const known = held.get(host);
  if (known) {
    return Promise.resolve(known);
  }
  const asking = inflight.get(host);
  if (asking) {
    return asking;
  }
  const request: Promise<VoiceList> = fetch("/api/tts/voices", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .then((data: Partial<VoiceList> | null) => {
      if (!data || !Array.isArray(data.voices)) {
        // Not an answer: the shipped list for this draw, and the next picker
        // asks again.
        return SHIPPED_VOICES;
      }
      const list = { ...SHIPPED_VOICES, ...data, voices: data.voices };
      // Forgotten while it was on its way: the settings it read are gone.
      if (inflight.get(host) === request) {
        held.set(host, list);
      }
      return list;
    })
    .catch(() => SHIPPED_VOICES)
    .finally(() => {
      if (inflight.get(host) === request) {
        inflight.delete(host);
      }
    });
  inflight.set(host, request);
  return request;
}

// The speech settings changed: every picker drawn from here on asks again.
export function forgetTtsVoices(): void {
  held.clear();
  inflight.clear();
}

// The shape of the persisted `scene_state` event and its siblings: what the
// sky over the table looks like, what the DM's camera is doing, and what
// title card or handout is up. Pure types plus the defaults, so the client
// reducer, the server publisher and the tests all agree without importing
// the database. Publishers live in src/lib/dm/scene-state.ts.

export type Sky = "clear" | "overcast" | "rain" | "storm" | "snow" | "fog" | "wind";
export type Temperature = "frigid" | "cold" | "mild" | "warm" | "hot";
export type Wind = "calm" | "breeze" | "gale";

export type Weather = {
  sky: Sky;
  temperature: Temperature;
  wind: Wind;
  // 0 none, 1 light, 2 steady, 3 heavy.
  precipitation: 0 | 1 | 2 | 3;
};

export type DayPart = "night" | "dawn" | "morning" | "day" | "dusk" | "evening";

export type SceneState = {
  // 0..23 in the campaign calendar.
  hour: number;
  dayPart: DayPart;
  isDark: boolean;
  weather: Weather | null;
  // Climate from the genre preset; the sky layer picks embers or motes.
  climate: "temperate" | "arid" | "boreal" | "tropical" | "blighted";
  // The line the prompt reads, so the client can print the same words.
  summary: string;
  at: number;
};

export type TitleCard = {
  id: string;
  title: string;
  subtitle?: string;
  // Gold for chapters, ember for a fight, dawn for a rest, plain for the
  // DM's own, act for the ends and beginnings of acts (a longer hold).
  tone: "gold" | "ember" | "dawn" | "plain" | "act";
  sting?: string;
  at: number;
};

// A pop scare's picture, painted and landing now (src/lib/dm/scare.ts).
export type ScareEvent = {
  id: string;
  url: string;
  // The calm picture it changes from, when it is one that changes.
  from?: string;
  sting?: string;
  at: number;
};

export type CameraEvent = {
  mode: "pull" | "lock" | "free";
  // Tile coordinates of the centre and a zoom factor, when pulling or locking.
  x?: number;
  y?: number;
  zoom?: number;
  at: number;
};

export type HandoutShown = {
  id: string;
  loreId?: string;
  imagePath?: string;
  title: string;
  caption?: string;
  // A WorldForge entry's words as the players may read them, built on the
  // server from the entry (card-logic.ts worldHandoutOf); a lore handout
  // reads its entry instead.
  body?: string;
  // Parchment for lore, notice for a poster, image for a bare picture.
  style: "parchment" | "notice" | "image";
  // User ids allowed to see it, or null for the table. The server already
  // filtered before sending, but the client keeps the field so a DM seat
  // can show who got it.
  audience: string[] | null;
  dismissed?: boolean;
  at: number;
};

// The part of the day a screen draws, by the sun of the season
// (src/lib/dm/sun-logic.ts): dawn is the twilight hour before sunrise and
// dusk the one after sunset, wherever the season puts them. Evening is the
// dark between dusk and the late night, so a winter evening is drawn as one
// from five o'clock, and a summer's day runs straight into its dusk.
export function dayPartOf(hour: number, sun: { sunrise: number; sunset: number }): DayPart {
  if (hour < sun.sunrise - 1 || hour >= 22) {
    return "night";
  }
  if (hour < sun.sunrise) {
    return "dawn";
  }
  if (hour < 12) {
    return "morning";
  }
  if (hour < sun.sunset) {
    return "day";
  }
  if (hour < sun.sunset + 1) {
    return "dusk";
  }
  return "evening";
}

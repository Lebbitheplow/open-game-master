// What stands between a character and noticing something without looking
// for it: the pace they march at and the light they see by. Pure, so the
// numbers can be tested apart from the tool (src/lib/dm/check-tools.ts).
//
// SRD 5.1, Travel Pace: a fast pace is -5 to passive Wisdom (Perception).
// SRD 5.1, Vision and Light: dim light is lightly obscured, disadvantage on
// Wisdom (Perception) checks that rely on sight, and a passive check at
// disadvantage is -5; in darkness a creature without darkvision sees nothing,
// and darkvision turns darkness into dim light and dim light into bright.
import { isConditionNamed } from "../srd/feature-names.ts";
import { paceEffect, type TravelPace } from "../srd/travel.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { sunLight, type SkyMoment, type SunLight } from "./sun-logic.ts";

export type Light = "bright" | "dim" | "dark";

// Where the party is, off the board, as far as light goes. SRD 5.1, Vision
// and Light: darkness outdoors at night, and "within the confines of an
// unlit dungeon or a subterranean vault" at any hour; a lived-in building is
// lit by its lamps and fires. Read from the scene the location tools store
// as the place's bed (src/lib/ambience/catalog.ts sceneIds), a fixed choice
// made the same way at every table: a scene that does not settle it (null)
// is not guessed at, beyond the English words below at an English table.
export type PlaceKind = "outdoors" | "indoors" | "underground";

export const PLACE_KIND_OF_SCENE: Readonly<Record<string, PlaceKind | null>> = {
  dungeon: "underground",
  cave: "underground",
  crypt: "underground",
  sewer: "underground",
  mine: "underground",
  temple: "indoors",
  tavern: "indoors",
  tavern_quiet: "indoors",
  castle_hall: "indoors",
  haunted_house: "indoors",
  prison: "indoors",
  seaside_cave: "underground",
  harbour: "outdoors",
  enchanted_forest: "outdoors",
  battlefield: "outdoors",
  battlefield_aftermath: "outdoors",
  volcano: "outdoors",
  infernal: null,
  eldritch: null,
  carriage: null,
  keep: "indoors",
  library: "indoors",
  forge: "indoors",
  workshop: "indoors",
  kitchen: "indoors",
  stable: "indoors",
  alchemy_lab: "indoors",
  engine_room: "indoors",
  starship: "indoors",
  train_car: "indoors",
  neon_city: "outdoors",
  wasteland: "outdoors",
  arena: "outdoors",
  ruins: "outdoors",
  forest: "outdoors",
  deep_forest: "outdoors",
  jungle: "outdoors",
  swamp: "outdoors",
  desert: "outdoors",
  mountain: "outdoors",
  tundra: "outdoors",
  plains: "outdoors",
  river: "outdoors",
  waterfall: "outdoors",
  coast: "outdoors",
  ship: "outdoors",
  town: "outdoors",
  city: "outdoors",
  market: "outdoors",
  camp: "outdoors",
  graveyard: "outdoors",
  // Lit or not by where they are: under the sea, a crowd in a hall or a
  // square, a wizard's laboratory or a rift in the open.
  underwater: null,
  crowd: null,
  arcane: null,
};

// The English words a place's name, then its description, were read by
// before places had a scene, kept as an extra at an English table only and
// only where the scene settles nothing: a place written before the location
// tools took a scene (October 2026), a known place a world pack or World
// Forge laid down and a small model moved to without naming one, a crowd or
// a laboratory. A table in another language leaves those to the DM, as every
// place there was before the scene.
const ENGLISH_UNDERGROUND =
  /\b(caves?|caverns?|grotto|dungeons?|crypts?|catacombs?|tombs?|barrows?|mines?|tunnels?|sewers?|underdark|undercity|cellars?|vaults?|burrows?|warrens?|depths|underground|subterranean|oubliette)\b/i;
const ENGLISH_INDOORS =
  /\b(inns?|taverns?|alehouse|pub|house|home|halls?|rooms?|chambers?|shops?|store|smithy|forge|temples?|shrines?|chapel|church|cathedral|library|keep|castle|palace|manor|mansion|towers?|guildhall|guild|barracks|warehouse|mill|stables?|cottage|hut|cabin|lodge|office|study|kitchen|prison|jail|hovel|brothel|bathhouse|theatre|theater|academy|monastery|abbey|court|throne room|apothecary|bakery|brewery|workshop|parlou?r|bedroom|bedchamber|attic|loft|infirmary|scriptorium)\b/i;
const ENGLISH_OUTDOORS =
  /\b(roads?|highway|forests?|woods?|woodland|fields?|plains?|hills?|mountains?|river|lake|coast|shore|beach|swamp|marsh|bog|desert|tundra|valley|meadow|camp|campsite|clearing|garden|courtyard|square|market|streets?|alley|bridge|trail|path|pass|wilds?|wilderness|jungle|glade|grove|ruins?|graveyard|cemetery|farm|village|docks?|harbou?r|deck|sea|ocean|rooftops?|outdoors|outside|open air)\b/i;

export function englishPlaceKind(text: string): PlaceKind | null {
  if (ENGLISH_UNDERGROUND.test(text)) {
    return "underground";
  }
  if (ENGLISH_INDOORS.test(text)) {
    return "indoors";
  }
  if (ENGLISH_OUTDOORS.test(text)) {
    return "outdoors";
  }
  return null;
}

// The sounds of a settlement say where a place is, not whether it has a
// roof: a widow's house and an apothecary are filed under "town" and
// "market", the nearest sounds there are. Read as "outdoors" they made a
// lamp-lit room the night sky's darkness, and a search of it failed with no
// dice in front of the table (arc run 2026-12-26, #18). For these the
// place's own words are read first, where the table's language lets them be.
const SETTLED_SCENES: ReadonlySet<string> = new Set(["town", "city", "neon_city", "market", "harbour"]);

// An indoor place nobody keeps lit, by its own words at an English table: the
// name of somewhere left to itself, or a layout that says no light burns.
const ENGLISH_LEFT_DARK = /\b(abandoned|derelict|deserted|ruined|drowned|flooded|sunken)\b/i;
const ENGLISH_UNLIT = /\b(unlit|lightless|pitch[- ]?black|pitch[- ]?dark|no light|without (?:a )?light|in (?:total |utter |complete )?darkness)\b/i;

// Or shut up with nobody in it, where the layout has no light: the heroes read
// the desks and ledgers of a custom-house nailed shut from within as if its
// lamps burned (full epic run 2027-01-01, #26).
const ENGLISH_SHUT_UP = /\b(?:nailed|boarded) (?:shut|up|over)\b|\bno (?:lamp|lantern|torch|candle|fire)s? (?:burns?|(?:is|are) lit)\b/i;

function saidUnlit(place: PlaceRead | null | undefined, language?: TableLanguage): boolean {
  const layout = place?.description ?? "";
  return language === "english" && Boolean(place) && (ENGLISH_LEFT_DARK.test(place?.name ?? "") || ENGLISH_UNLIT.test(layout) || (ENGLISH_SHUT_UP.test(layout) && !lightTold(layout, language)));
}

// What the end of a place's name says it is, where its sound says otherwise:
// a keep's yard has the keep's sound and no roof, and the top of a ridge
// climbed out of a cave is the open sky (full arc run 2026-12-28, #30).
const ENGLISH_OPEN_AIR_HEAD =
  /\b(?:(?:[a-z]+)?yard|bailey|ridge|(?:ridge|hill|mountain|cliff)[ -]?top|summit|battlements?|ramparts?|parapet|roof(?:[ -]?top)?|terrace|overlook|clearing)$/i;
// Where a name stops naming the place and begins to say where it lies.
const ENGLISH_NAME_TAIL = /(?:\s*[,(]|\s+(?:of|above|over|at|on|by|near|outside|in|behind|before|beyond|between|east|west|north|south)\b).*$/i;
// Under a cave's or a dungeon's sound only the plainest of them: a terrace or
// a clearing of the deep is still the deep.
const ENGLISH_UNDER_THE_SKY = /\b(?:(?:ridge|hill|mountain|cliff)[ -]?top|summit|battlements?|ramparts?|roof[ -]?top|courtyard|graveyard|churchyard)$/i;
// And rooms with ground over them, under a sound of the open (ruins) or none
// (arcane): "The Passage Under the Lamp", "A buried amphitheater of glass",
// "Beneath the waystation's floor, ...". A camp under a cliff is no room, and
// a layout that only mentions what lies beneath it opens on something else.
const ENGLISH_ROOM_BELOW = /\b(?:chambers?|halls?|rooms?|passages?|corridors?|galler(?:y|ies)|sanctums?|stairs?)\s+(?:beneath|under|underneath|below)\b/i;
const ENGLISH_BURIED =
  /^\s*(?:(?:an?|the)\s+(?:\w+\s+){0,2}?(?:buried|underground|subterranean)\s+(?:\w+\s+){0,2}?(?:chamber|hall|room|passage|gallery|sanctum|amphitheat(?:er|re)|temple|library|city)\b|(?:deep\s+|far\s+)?(?:beneath|under|underneath|below)\s+[^.,:;]*\b(?:floors?|floorboards|ground|surface|streets?|foundations?)\s*,)/i;

function openAirByName(name: string, underground: boolean): boolean {
  const head = name.replace(ENGLISH_NAME_TAIL, "").trim();
  return !/\b(?:beneath|under|underneath|below|buried)\b/i.test(name) && (underground ? ENGLISH_UNDER_THE_SKY : ENGLISH_OPEN_AIR_HEAD).test(head);
}

// Lights that burn in a place by its own layout, sentence by sentence, a
// sentence that takes them back passed over ("its lantern long out").
const LAMPS = "lamps?|lanterns?|torch(?:es)?|candles?|braziers?|sconces?|fires?|flames?|coals|jars|crystals?|runes?";
const ENGLISH_LIT = new RegExp(
  `\\blit (?:\\w+ ){0,2}(?:by|with)\\b|\\b(?:${LAMPS})\\b[^.;]{0,30}\\b(?:burns?|burning|glows?|glowing|flickers?|flickering|gutters?|guttering)\\b|\\b(?:burning|glowing|flickering|lit)\\s+(?:\\w+\\s+)?(?:${LAMPS})\\b|\\b(?:lines?|pillars?|pools?) of (?:\\w+ )?(?:lamp|fire|candle|torch)-?light\\b`,
  "i",
);
const ENGLISH_LIT_DENIED = /\b(?:no|not|never|nothing|none|out|cold|dead|unlit|extinguished|once|if|would)\b/i;

function saidLit(place: PlaceRead | null | undefined, language?: TableLanguage): boolean {
  return language === "english" && (place?.description ?? "").split(/(?<=[.!?;])\s+/).some((sentence) => ENGLISH_LIT.test(sentence) && !ENGLISH_LIT_DENIED.test(sentence));
}

// A light the GM's own last passage has burning: "In the torchlight four
// ghouls lift their heads", "Avery's lamp finds two hook horrors". The sheets
// know nothing of it where nobody used a torch, and the line for a hero in the
// dark ("Nothing is lit here") was written over it: the next passage took the
// light away again and the hero swung at nothing (2026-12-31). The newest word
// of a light wins, so one that went out is out.
const ENGLISH_LIGHT_TOLD = new RegExp(
  `\\b(?:torch|lamp|lantern|candle|fire|brazier)[- ]?light\\b|\\b(?:campfire|bonfire|embers)\\b|(?:['’]s|\\b(?:his|her|their|your|my|the|a|an|every|each|one|two|three|of)) (?:\\w+ )?(?:lamps?|lanterns?|torch(?:es)?|candles?|braziers?)\\b`,
  "i",
);
const LIGHT_WORDS = "torch(?:es)?|lamps?|lanterns?|candles?|flames?|fires?|campfire|embers|lights?";
const ENGLISH_LIGHT_GONE = new RegExp(
  `\\b(?:puts?|blows?|blew|snuffs?|snuffed|quenche[sd]|douse[sd]?|extinguish\\w*|smothers?|smothered|unlit|dead|no|without (?:a |any )?) ?(?:out )?(?:(?:the|his|her|their|your|my|every|last) )*(?:${LIGHT_WORDS})\\b|\\b(?:${LIGHT_WORDS})\\b[^.;]{0,20}\\b(?:out|dies|died|dead|cold|unlit|gone|quenched|doused|extinguished|(?:goes|go|went|falls|fell) dark)\\b|\\bpitch[- ]?(?:black|dark)\\b|\\bdarkness (?:swallows|closes|falls|takes)\\b`,
  "i",
);

export function lightTold(passage: string, language?: TableLanguage): boolean {
  if (language !== "english") {
    return false;
  }
  return passage.split(/(?<=[.!?;])\s+/).reduce((lit, sentence) => (ENGLISH_LIGHT_GONE.test(sentence) ? false : lit || ENGLISH_LIGHT_TOLD.test(sentence) || ENGLISH_LIT.test(sentence)), false);
}

// The dark the GM's own last passage told, where no later sentence of it has a
// light: "Just then the lantern goes out, and everyone aboard stands in the
// dark", "No lamp burns anywhere". The server read a ferry cabin by day and a
// shut custom-house as lit, so the storyteller was not told who can see there:
// two heroes with darkvision stood as blind as the rest, and one without it
// read the desks and ledgers of a black room (full epic run 2027-01-01).
const ENGLISH_DARK_TOLD = new RegExp(
  `\\b(?:everyone|everybody|you all|all of you|the (?:whole )?party)\\b[^.;]{0,40}\\bin the (?:dark|darkness|black)(?=\\s*(?:[.,;!?]|$|with\\b|and\\b))|\\bno (?:${LIGHT_WORDS}) (?:(?:burns?|shines?|is lit|are lit) )?(?:anywhere|inside|in here|below)\\b|\\b(?:it is|it's|(?:room|hall|cellar|cabin|chamber|hold|passage|tunnel|corridor|house|place) is|(?:room|hall|cellar|cabin|chamber|hold|passage|tunnel|corridor|house|place) (?:goes|falls)) (?:now |all )?pitch[- ]?(?:black|dark)\\b`,
  "i",
);

// A light that is not theirs: "the lamp has turned away", a lantern across the
// water.
const ENGLISH_LIGHT_ELSEWHERE = /\bturn(?:s|ed|ing)? away\b|\b(?:outside|distant|far off|across the|on the quay|no longer)\b/i;

export function darkTold(passage: string, language?: TableLanguage): boolean {
  if (language !== "english") {
    return false;
  }
  const lights = (sentence: string) => !ENGLISH_LIGHT_GONE.test(sentence) && !ENGLISH_LIGHT_ELSEWHERE.test(sentence) && (ENGLISH_LIGHT_TOLD.test(sentence) || ENGLISH_LIT.test(sentence));
  return passage.split(/(?<=[.!?;])\s+/).reduce((dark, sentence) => (ENGLISH_DARK_TOLD.test(sentence) ? true : dark && !lights(sentence)), false);
}

// The place off the board, as its scene, its prepared map and (at an English
// table) its words settle it. No location recorded: the party is taken to be
// under the sky. Null where nothing settles it.
export type PlaceRead = { scene: string | null; outdoors?: boolean | null; name?: string; description?: string };

export function placeKindOf(place: PlaceRead | null | undefined, language?: TableLanguage): PlaceKind | null {
  if (!place || place.outdoors === true) {
    return "outdoors";
  }
  const byScene = place.scene ? PLACE_KIND_OF_SCENE[place.scene] ?? null : null;
  if (language === "english" && place.outdoors !== false) {
    if (openAirByName(place.name ?? "", byScene === "underground")) {
      return "outdoors";
    }
    if (byScene !== "indoors" && (ENGLISH_ROOM_BELOW.test(place.name ?? "") || ENGLISH_BURIED.test(place.description ?? ""))) {
      return "underground";
    }
  }
  // A bed that is no scene (a sound picked for the place, "wind", "night")
  // has no row, and settles nothing.
  const words = language === "english" ? (englishPlaceKind(place.name ?? "") ?? englishPlaceKind(place.description ?? "")) : null;
  // Under a settlement's sound, the place's own name says whether it is a
  // building or a cellar; the layout is not asked, since a street's names its
  // houses.
  const named = language === "english" && place.scene && SETTLED_SCENES.has(place.scene) ? englishPlaceKind(place.name ?? "") : null;
  return (named === "outdoors" ? null : named) ?? byScene ?? words ?? (place.outdoors === false ? "indoors" : null);
}

// The light off the board. A light the DM names wins; then the place: an
// unlit underground place is dark, a building is lit, the open sky follows
// the hour and the season's sun (sun-logic.ts). With no location recorded the party is taken to be under the
// sky, as before; a place whose scene does not settle it (and, at an English
// table, whose words do not either) gives no light shift at all (null), for
// the DM to name.
export function offBoardLight(input: {
  sky: SkyMoment;
  named?: Light | null;
  place?: PlaceRead | null;
  language?: TableLanguage;
}): Light | null {
  if (input.named) {
    return input.named;
  }
  const kind = placeKindOf(input.place, input.language);
  if (kind === "underground") {
    // Jars that burn blue on every wall are light enough to see by, dimly.
    return saidLit(input.place, input.language) ? "dim" : "dark";
  }
  if (kind === "indoors") {
    // Where people live or work it is lit, unless the place says otherwise.
    return saidUnlit(input.place, input.language) ? "dark" : "bright";
  }
  if (kind === "outdoors") {
    // A settlement's streets at night have lamps and lit windows: dim, where
    // the open country is dark.
    const sun = sunLight(input.sky);
    return sun === "dark" && input.place?.scene && SETTLED_SCENES.has(input.place.scene) ? "dim" : sun;
  }
  return null;
}

// What stands over the party, for the line the storyteller reads about the
// sky (src/lib/dm/prompt.ts): the kind of place, or under the sea.
export type SkyOver = PlaceKind | "underwater";

export function skyOverPlace(place: PlaceRead | null | undefined, language?: TableLanguage): SkyOver | null {
  return place?.scene === "underwater" && place.outdoors !== true ? "underwater" : placeKindOf(place, language);
}

// The words after the date in that line. Under the open sky (or where nothing
// settles it) the hour's light and the weather, which the engine applies to
// checks there. Under ground there is neither: "It is daylight. Weather:
// mild, a low grey overcast" was told in a flooded tunnel under a lake, and
// the narration let daylight in through the brick (arc run 2026-12-26, #19).
// Under a roof both are outside.
//
// `light`: the light where they stand, where it is not the sky's own: a town's
// streets by night, which the checks take as dim while this said "It is dark".
export function skyWords(over: SkyOver | null | undefined, sun: SunLight, weather: string, light?: Light | null): string {
  const outside = sun === "dark" ? "dark" : sun === "dim" ? "twilight" : "daylight";
  if (over === "underground") {
    return "Underground: no sky and no weather reach here, and it is dark where nothing is lit.";
  }
  if (over === "underwater") {
    return `Underwater: no weather reaches here; above the water it is ${outside}.`;
  }
  if (over === "indoors") {
    return `Indoors; outside it is ${outside}.${weather ? ` ${weather}` : ""}`;
  }
  return `${
    sun === "dark" && light && light !== "dark" ? "It is night, and lamps, fires or lit windows give dim light here." : sun === "dark" ? "It is dark; light sources, darkvision and stealth apply." : sun === "dim" ? "It is twilight: dim light under the open sky." : "It is daylight."
  }${weather ? ` ${weather} The server enforces it: Perception, sight, ranged attacks and travel already account for the sky; narrate it, never restate the numbers.` : ""}`;
}

// Who sees what in a place where nothing is lit (place-light.ts
// sightInTheDark): those who see nothing, those who see by darkvision and how
// far, and those the dark does not touch (Devil's Sight, truesight).
export type DarkSight = { blind: string[]; darkvision: { name: string; feet: number }[]; clear: string[] };

const namesOf = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// Said beside that line while nothing is lit where they stand, so the passage
// is written to it and not taken back by the first check. Who sees is said as
// well as who does not: told only of the blind, or of nobody, the storyteller
// had a whole ferry grope about, two heroes with darkvision among them (full
// epic run 2027-01-01). SRD 5.1, Darkvision: darkness within its reach is dim
// light, and "can't discern color in darkness, only shades of gray".
export function inTheDarkWords(sight: DarkSight | null | undefined): string {
  if (!sight || sight.blind.length + sight.darkvision.length + sight.clear.length === 0) {
    return "";
  }
  const reaches = [...new Set(sight.darkvision.map((entry) => entry.feet))].sort((a, b) => b - a);
  const seers = reaches.map((feet) => {
    const names = sight.darkvision.filter((entry) => entry.feet === feet).map((entry) => entry.name);
    return `${namesOf(names)} ${names.length === 1 ? "sees" : "see"} ${feet} feet by darkvision, as in dim light and only in shades of grey`;
  });
  const clear = sight.clear.length ? [`${namesOf(sight.clear)} ${sight.clear.length === 1 ? "sees" : "see"} as by day`] : [];
  const blind = sight.blind.length ? [`${namesOf(sight.blind)} ${sight.blind.length === 1 ? "sees" : "see"} nothing`] : [];
  return ` Nothing is lit here: ${[...clear, ...seers, ...blind].join("; ")}.${sight.blind.length ? ` Give ${namesOf(sight.blind)} only what they hear, smell and touch, or light it first (use_item on a torch or lantern).` : ""}`;
}

// The light a character sees by: their own lit torch or lantern brightens
// what is near them, and darkvision lifts the light one step.
export function lightSeenBy(ambient: Light, carriesLight: boolean, darkvision: boolean): Light {
  let light = carriesLight ? "bright" : ambient;
  if (darkvision) {
    light = light === "dark" ? "dim" : "bright";
  }
  return light as Light;
}

// Whether a check in this light hangs on the sense it uses, so a call that
// names none must name it before the dice roll (SRD 5.1, Vision and Light:
// dim light costs Perception by sight disadvantage, and darkness fails any
// check by sight): Perception in dim light or darkness, Investigation in the
// dark. `skill` is the skill's id (srd findSkill). `spared`: dim light costs
// this roller nothing (Skulker, dim-sight.ts).
export function lightHangsOnSense(light: Light | null | undefined, skill: string | undefined, spared = false): boolean {
  if (light === "dark") {
    return skill === "perception" || skill === "investigation";
  }
  return light === "dim" && skill === "perception" && !spared;
}

// The sense a check is made by when the call names none and the light decides
// it (lightHangsOnSense). It was sent back to be named, six times in one
// campaign, for a question the light answers by itself (arc run 2026-12-28,
// #76): in dim light the roller looks, with the disadvantage that costs; in
// darkness they see nothing, and hear and feel their way.
//
// `named`: a sense beside sight that the check's own reason names
// (light-words.ts otherSense). Light matters to sight alone, so a check made by
// ear or by touch is no check by sight in dim light either: under a boat,
// "feel which way the current pulls and listen for bells" was rolled at
// disadvantage for the dark water (full epic run 2027-01-01).
export function senseInLight(light: Light | null | undefined, named: "hearing" | "touch" | null = null): "sight" | "hearing" | "none" {
  return named === "touch" ? "none" : light === "dark" || named === "hearing" ? "hearing" : "sight";
}

// What the answer says of the sense taken for the call.
export function senseTaken(name: string, light: Light | null | undefined, sense: "sight" | "hearing" | "none" = senseInLight(light)): string {
  if (light !== "dark" && sense !== "sight") {
    return `${name} stands in dim light, which costs only what is seen: this was rolled ${sense === "hearing" ? "by hearing" : "by touch and smell"}, with no disadvantage.`;
  }
  return light === "dark"
    ? `${name} stands in darkness and sees nothing there, so this was rolled by hearing and touch: tell only what can be heard, felt or smelled. If the story has already shown it to them, or it is lit, send the check with by 'sight' and seenIn.`
    : `${name} stands in dim light, so this was rolled by sight, at disadvantage. By ear, send by 'hearing'.`;
}

// The march's own penalty to every passive Perception, by sight or by ear
// (SRD 5.1, Travel Pace: a fast pace is "-5 penalty to passive Wisdom
// (Perception) scores"). check_notice and the ambush that opens a fight
// (encounter-open.ts decideAmbush) both read it here, from the pace table
// (srd/travel.ts): the ambush read the passive score without it, so a party
// racing down the road was jumped as rarely as one walking.
export function pacePerceptionShift(pace: TravelPace | undefined): number {
  return pace ? paceEffect(pace).passivePerceptionMod : 0;
}

// The shift to a passive Perception that relies on sight, with the reasons
// for the result.
// In darkness a creature that cannot see is effectively blinded, and a
// blinded creature fails any check that relies on sight (SRD 5.1,
// Conditions): `blind` says so, and the caller counts the character out.
// Dim light is `disadvantage`, not a flat -5: the caller merges it with the
// character's other disadvantages, since two of them are still one (SRD 5.1,
// Advantage and Disadvantage). The fast pace is a flat penalty and stacks.
// Something noticed by ear is not touched by the light.
// `spared`: what spares this one's Perception the dim light (dim-sight.ts).
export function sightPassiveShift(input: {
  pace?: "fast" | "normal" | "slow";
  light?: Light;
  byEar?: boolean;
  spared?: string | null;
}): { shift: number; blind: boolean; disadvantage: boolean; notes: string[] } {
  const shift = pacePerceptionShift(input.pace);
  const notes: string[] = [];
  if (shift) {
    notes.push("fast pace: -5");
  }
  if (input.byEar) {
    return { shift, blind: false, disadvantage: false, notes };
  }
  if (input.light === "dim" && input.spared) {
    notes.push(`dim light: nothing (${input.spared})`);
    return { shift, blind: false, disadvantage: false, notes };
  }
  if (input.light === "dim") {
    notes.push("dim light: disadvantage");
    return { shift, blind: false, disadvantage: true, notes };
  } else if (input.light === "dark") {
    notes.push("darkness: sees nothing");
    return { shift, blind: true, disadvantage: false, notes };
  }
  return { shift, blind: false, disadvantage: false, notes };
}

// Why a creature notices nothing at all, or null when it can try. An
// unconscious creature is unaware of its surroundings (SRD 5.1, Conditions),
// a creature at 0 hit points is unconscious, and the dead notice nothing.
// The reason, not a yes or no, so check_notice can say it: a hero killed by
// exhaustion on the road missed a DC 5 thing with no line saying why, and
// the note blamed a passive score that was never compared.
export function unawareReason(sheet: { currentHp: number; conditions: string[]; deathSaves?: { dead?: boolean } | null }): string | null {
  if (sheet.deathSaves?.dead) {
    return "dead: notices nothing";
  }
  if (sheet.conditions.some((condition) => isConditionNamed(condition, "asleep", "sleeping"))) {
    return "asleep: unaware of their surroundings";
  }
  if (sheet.conditions.some((condition) => isConditionNamed(condition, "unconscious"))) {
    return "unconscious: unaware of their surroundings";
  }
  if (sheet.currentHp <= 0) {
    return "at 0 hit points, unconscious: unaware of their surroundings";
  }
  // SRD 5.1, Petrified: "is incapacitated ..., can't move or speak, and is
  // unaware of its surroundings", as the unconscious are (finding doors-15).
  if (sheet.conditions.some((condition) => isConditionNamed(condition, "petrified"))) {
    return "petrified: unaware of their surroundings";
  }
  return null;
}

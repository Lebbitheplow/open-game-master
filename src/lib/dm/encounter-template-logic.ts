// Prepared encounters: the roster a DM writes down before the session, in
// the same shorthand the console's "Start a fight" box already takes.
//
// Pure by design (no "@/" imports, no I/O) so scripts/test-encounter-
// templates.mjs can drive it directly. The parser here is the one the
// adjudication façade uses for its own enemies field
// (src/lib/dm/invoke.ts), so what the DM saves and what they type into the
// live form can never read differently.

import { copyNamed } from "@/lib/dm/encounter-logic";
import { textKey } from "../language/text-logic.ts";
import { describeFightEvent, normalizeFightEvents, type FightEvent } from "./fight-event-logic.ts";
import { isCompanyJob, type CompanyJob } from "../worldforge/company.ts";
import { parseRef } from "../worldforge/model.ts";
import { leadWays, saysLeadWays, type LeadWays } from "./lead-ways-logic.ts";
import { placedItems, type PlacedItem } from "./placed-items-logic.ts";

export type TemplateEnemy = { monster: string; count: number };

export const TEMPLATE_NAME_MAX = 80;
export const TEMPLATE_NOTES_MAX = 600;
export const TEMPLATE_HINT_MAX = 200;

// A prepared fight's notes as the storyteller is given them while that fight
// is on (issue 1500, step 2). The form asks for "Tactics, what they want,
// when they run", and until now the storyteller saw the first line cut to
// 120 characters, in the list of fights not yet run, and nothing once the
// fight had begun. One line: an author's own line breaks cannot then pass
// for another block of the game state. Held to the length the form allows,
// so a longer note that came in a bundle costs the prompt no more than one
// written here.
export function fightNote(notes: string): string {
  const line = String(notes ?? "").replace(/\s+/g, " ").trim();
  if (line.length <= TEMPLATE_NOTES_MAX) {
    return line;
  }
  // Cut at a word where one is near, so the last word is not half a word.
  const cut = line.slice(0, TEMPLATE_NOTES_MAX).replace(/\s\S{0,40}$/, "");
  return `${cut.trimEnd()}...`;
}

// The note as the storyteller reads it, in the game state and in the result
// of the call that began the fight. It says whose words these are and that
// the table must not hear them: a note is the GM's prep, like the list of
// prepared fights it used to be a line of.
export function fightNoteLine(note: string): string {
  return `The table's prep for this fight (secret: play the enemies by it, and never read it out): ${note}`;
}

// start_encounter refuses more than 8 combatants, so a roster that saved
// more would be a template that can never be deployed.
export const TEMPLATE_MAX_ENEMIES = 8;
export const TEMPLATE_MAX_ROWS = 8;

// "goblin x4" / "2x wolf" / "hobgoblin", one per line or separated by
// semicolons. A line with no count is one of that thing. A list takes rows
// as objects or as such lines ("goblin x4", or a bare name for one), which
// is how a bundle written by hand gives them (workshop-bundle-shelf.ts
// rosterMonsters reads them the same way); a stored roster is read through
// here too (src/lib/db/encounter-templates.ts), so no reader meets a row
// it cannot count.
export function parseRoster(value: unknown): TemplateEnemy[] {
  if (Array.isArray(value)) {
    return value
      .flatMap((entry): TemplateEnemy[] => {
        if (typeof entry === "string") {
          return parseRoster(entry);
        }
        const row = entry as Partial<TemplateEnemy>;
        return [
          {
            monster: String(row?.monster ?? "").trim(),
            count: Math.min(99, Math.max(1, Math.round(Number(row?.count) || 1))),
          },
        ];
      })
      .filter((row) => row.monster);
  }
  if (typeof value !== "string") {
    return [];
  }
  const rows: TemplateEnemy[] = [];
  for (const line of value.split(/[\n;]/)) {
    const text = line.trim();
    if (!text) {
      continue;
    }
    // "goblin x2 hidden" is "goblin hidden x2": the count is read from the
    // end of the line, and fightLine reads the word wherever it stands.
    const lurking = /^(.+?)[\s,]+hidden$/i.exec(text);
    if (lurking && /[x*]\s*\d{1,2}$/i.test(lurking[1])) {
      const counted = /^(.*?)\s*[x*]\s*(\d{1,2})$/i.exec(lurking[1].trim());
      if (counted) {
        rows.push({ monster: `${counted[1].trim()} hidden`, count: Number(counted[2]) });
        continue;
      }
    }
    const trailing = /^(.*?)\s*[x*]\s*(\d{1,2})$/i.exec(text);
    const leading = /^(\d{1,2})\s*[x*]?\s+(.*)$/.exec(text);
    if (trailing) {
      rows.push({ monster: trailing[1].trim(), count: Number(trailing[2]) });
    } else if (leading) {
      rows.push({ monster: leading[2].trim(), count: Number(leading[1]) });
    } else {
      rows.push({ monster: text, count: 1 });
    }
  }
  return rows.filter((row) => row.monster && row.count > 0);
}

// A line of the console's "Start a fight" and "Reinforcements" boxes, read
// as start_encounter reads a request: the roster's monster and count, and
// what only a live fight needs. An invented foe takes its challenge rating
// ("Sludge Wraith cr 2", "cr 1/2"), a reskin its name ("bandit as Raider"),
// and a list (an agent's odm_dm_invoke) may also carry `returning`, a
// creature's enemyId from an earlier fight (issue #667). The console used
// to drop all three, so a human GM could not field an invented foe though
// the refusal told them to pass a challenge rating. A saved roster keeps its
// lines as typed (parseRoster) and is read this way when it is costed and
// deployed; an enemyId goes stale, so it never keeps one.
//
// A foe's look rides the same way, so the console fields the elf bandit the
// AI GM can ("bandit race elf gender female x4", "race wood elf"). Never at
// the start of the line, which is the monster's own name, and only a race
// `readsRace` reads (the caller passes src/lib/npc-race.ts, which this
// module cannot import): a homebrew "Serpent Race Warrior" keeps its whole
// name instead of fielding a "Serpent" told to be of the race "Warrior".
//
// A mount rides last on the line ("goblin riding wolf x3", issue 1055):
// never at its start, so a riding horse keeps its name. "controlled" after
// the mount's name makes it one its rider steers ("knight riding warhorse
// controlled"): it takes no turn of its own.
//
// "hidden" last on the line ("goblin x2 hidden", "goblin riding wolf
// hidden") puts it on the board unseen by the players, as the AI GM's
// hidden does, until the GM reveals it (board-secrets.ts). Never at the
// start of the line, which is the monster's own name.
export type FightRequest = TemplateEnemy & { cr?: number; name?: string; returning?: string; race?: string; gender?: string; mount?: string; controlled?: boolean; hidden?: boolean };

const CR_IN_LINE = /(?:^|\s|,|\()cr\s*[:=]?\s*(\d{1,2}\s*\/\s*\d{1,2}|\d{1,2}(?:\.\d+)?)\)?/i;
const NAMED_AS = /^(.+?)\s+as\s+(.+)$/i;
const RIDING = /^(.+?)\s+riding\s+(.+)$/i;
const STEERED = /^(.+?)[\s,]+controlled$/i;
const RACE_IN_LINE = /(?:\s|,)race\s*[:=]?\s*([a-z][\w'-]*)(\s+[a-z][\w'-]*)?/i;
const GENDER_IN_LINE = /(?:\s|,)gender\s*[:=]?\s*(female|male|nonbinary)\b/i;
// Last on the line, so a foe whose own name holds the word keeps it.
const HIDDEN_IN_LINE = /[\s,]+hidden$/i;

// The text without the part `found` matched, tidied the way the cr strip is.
function without(text: string, found: RegExpExecArray): string {
  return `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`.replace(/[\s,]+$/, "").replace(/\s+/g, " ").trim();
}

function crValue(text: string): number | undefined {
  const [top, bottom] = text.split("/").map((part) => Number(part.trim()));
  const value = bottom === undefined ? top : top / bottom;
  return Number.isFinite(value) ? value : undefined;
}

// Whether a race word reads as a race. With none, nothing is read as one.
export type RaceReader = (words: string) => boolean;

// The race a line names, the longest reading first ("race wood elf" before
// "race wood"), or null when what follows "race" is not one.
function raceIn(text: string, readsRace: RaceReader): { race: string; rest: string } | null {
  const found = RACE_IN_LINE.exec(text);
  if (!found) {
    return null;
  }
  const one = found[1];
  const two = found[2] ? `${one} ${found[2].trim()}` : "";
  const race = two && readsRace(two) ? two : readsRace(one) ? one : "";
  if (!race) {
    return null;
  }
  const end = found.index + found[0].length - (race === two ? 0 : (found[2]?.length ?? 0));
  return { race, rest: `${text.slice(0, found.index)} ${text.slice(end)}`.replace(/[\s,]+$/, "").replace(/\s+/g, " ").trim() };
}

export function fightLine(row: TemplateEnemy, readsRace: RaceReader): FightRequest {
  let monster = row.monster;
  const lurking = HIDDEN_IN_LINE.exec(monster);
  if (lurking) {
    monster = without(monster, lurking);
  }
  const ridden = RIDING.exec(monster);
  const steered = ridden ? STEERED.exec(ridden[2].trim()) : null;
  const mount = steered ? steered[1].trim() : ridden ? ridden[2].trim() : "";
  if (ridden) {
    monster = ridden[1].trim();
  }
  let cr: number | undefined;
  const rated = CR_IN_LINE.exec(monster);
  if (rated) {
    cr = crValue(rated[1]);
    monster = without(monster, rated);
  }
  let race = "";
  const raced = raceIn(monster, readsRace);
  if (raced) {
    race = raced.race;
    monster = raced.rest;
  }
  let gender = "";
  const gendered = GENDER_IN_LINE.exec(monster);
  if (gendered) {
    gender = gendered[1];
    monster = without(monster, gendered);
  }
  const named = NAMED_AS.exec(monster);
  const out: FightRequest = { monster: named ? named[1].trim() : monster, count: row.count };
  if (named) {
    out.name = named[2].trim();
  }
  if (cr !== undefined) {
    out.cr = cr;
  }
  if (race) {
    out.race = race;
  }
  if (gender) {
    out.gender = gender;
  }
  if (mount) {
    out.mount = mount;
  }
  if (steered) {
    out.controlled = true;
  }
  if (lurking) {
    out.hidden = true;
  }
  return out;
}

export function parseFightRoster(value: unknown, readsRace: RaceReader = () => false): FightRequest[] {
  if (Array.isArray(value)) {
    return value
      .flatMap((entry): FightRequest[] => {
        if (typeof entry === "string") {
          return parseFightRoster(entry, readsRace);
        }
        const row = (entry ?? {}) as Partial<FightRequest>;
        // A prepared fight's roster line rides as an object ({ monster:
        // "bandit as Raider", count }: fight-opening.ts), so its shorthand is
        // read here as a typed line's is; before this its "cr 2", "riding
        // wolf" and "as <name>" were taken for part of the monster's name,
        // and the fight was refused as naming nobody. A field the object
        // sends itself wins.
        const out: FightRequest = fightLine(
          { monster: String(row.monster ?? "").trim(), count: Math.min(99, Math.max(1, Math.round(Number(row.count) || 1))) },
          readsRace,
        );
        if (row.cr !== undefined && Number.isFinite(Number(row.cr))) {
          out.cr = Number(row.cr);
        }
        if (typeof row.name === "string" && row.name.trim()) {
          out.name = row.name.trim();
        }
        if (typeof row.returning === "string" && row.returning.trim()) {
          out.returning = row.returning.trim();
        }
        if (typeof row.race === "string" && row.race.trim()) {
          out.race = row.race.trim();
        }
        if (typeof row.gender === "string" && row.gender.trim()) {
          out.gender = row.gender.trim();
        }
        if (row.hidden === true) {
          out.hidden = true;
        }
        if (typeof row.mount === "string" && row.mount.trim()) {
          out.mount = row.mount.trim();
        }
        if (row.controlled === true) {
          out.controlled = true;
        }
        return [out];
      })
      .filter((row) => row.monster);
  }
  return parseRoster(value).map((row) => fightLine(row, readsRace)).filter((row) => row.monster);
}

// Back to the text a DM would have typed, so an edit round-trips.
export function formatRoster(rows: TemplateEnemy[]): string {
  return rows
    .map((row) => (row.count > 1 ? `${row.monster} x${row.count}` : row.monster))
    .join("\n");
}

// A roster on one line for a list row, a hand-built monster shown by its
// name where the line carries its "homebrew:<id>" ref (the readout's names).
export function rosterSummary(rows: TemplateEnemy[], names: Record<string, string> = {}): string {
  return formatRoster(rows.map((row) => ({ ...row, monster: names[row.monster] ?? row.monster }))).replace(/\n/g, ", ");
}

export function rosterSize(rows: TemplateEnemy[]): number {
  return rows.reduce((total, row) => total + row.count, 0);
}

// One more of that monster. What a DM clicking a search result means: the
// second click on "goblin" is "goblin x2", not a second goblin line, because
// the roster is a shopping list and nobody writes the same item twice.
// Matching is case-insensitive for the same reason parseRoster is lenient:
// the name came off a picker or off a keyboard and both are the same fight.
export function addToRoster(rows: TemplateEnemy[], monster: string): TemplateEnemy[] {
  const name = monster.trim();
  if (!name) {
    return rows;
  }
  const wanted = textKey(name);
  const at = rows.findIndex((row) => textKey(row.monster) === wanted);
  if (at === -1) {
    return rows.length >= TEMPLATE_MAX_ROWS
      ? rows
      : [...rows, { monster: name, count: 1 }];
  }
  return rows.map((row, index) =>
    index === at ? { ...row, count: Math.min(99, row.count + 1) } : row,
  );
}

// Trims a roster to what the engine will actually accept, so a template can
// never be saved in a shape that only fails at the table. Returns the
// cleaned rows, or the one sentence explaining what was wrong.
export function checkRoster(rows: TemplateEnemy[]): { rows: TemplateEnemy[] } | { error: string } {
  // Every line is counted before any is kept: cut to eight lines first, a
  // ninth line was dropped without a word and the fight saved short of it.
  // Eight lines are at least eight creatures, so the total's refusal below
  // says it for any roster longer than that.
  const cleaned = rows
    // The count is bounded but NOT clamped to the combatant cap: quietly
    // turning nine goblins into eight would save a template that is not the
    // fight the DM wrote down. The total is refused below instead.
    .map((row) => ({
      monster: row.monster.trim().slice(0, TEMPLATE_NAME_MAX),
      count: Math.min(99, Math.max(1, Math.round(row.count))),
    }))
    .filter((row) => row.monster);
  if (!cleaned.length) {
    return { error: "A prepared encounter needs at least one monster." };
  }
  if (rosterSize(cleaned) > TEMPLATE_MAX_ENEMIES) {
    return {
      error: `That is ${rosterSize(cleaned)} creatures; a fight takes ${TEMPLATE_MAX_ENEMIES} or fewer.`,
    };
  }
  return { rows: cleaned.slice(0, TEMPLATE_MAX_ROWS) };
}

// What scaling a roster needs to know of each row: its challenge rating,
// and whether the row must stay whole (a character fighting as itself, the
// companion a return fight is about).
export type RowWeight = { cr: number; keep: boolean };

// A prepared fight cut down to what the table's rails take, the way a DM
// scales a published fight to the party in front of them: one creature at a
// time from the largest group (the weakest on a tie), and once every group
// is down to one, the weakest group, never the strongest creature nor a row
// kept whole. `fits` is the engine's own judgement of a roster of at most
// TEMPLATE_MAX_ENEMIES. Null when even the core of the fight does not fit;
// otherwise the roster to run and what it leaves out.
export function scaleRoster(
  rows: TemplateEnemy[],
  weights: RowWeight[],
  fits: (rows: TemplateEnemy[]) => boolean,
): { rows: TemplateEnemy[]; dropped: TemplateEnemy[] } | null {
  const counts = rows.map((row) => Math.max(1, Math.round(row.count)));
  const shaped = () => rows.map((row, index) => ({ ...row, count: counts[index] })).filter((row) => row.count > 0);
  const total = () => counts.reduce((sum, count) => sum + count, 0);
  while (total() > TEMPLATE_MAX_ENEMIES || !fits(shaped())) {
    let pick = -1;
    counts.forEach((count, index) => {
      if (weights[index]?.keep || count <= 1) {
        return;
      }
      if (pick < 0 || count > counts[pick] || (count === counts[pick] && (weights[index]?.cr ?? 0) < (weights[pick]?.cr ?? 0))) {
        pick = index;
      }
    });
    if (pick < 0) {
      const standing = counts.map((count, index) => (count > 0 ? index : -1)).filter((index) => index >= 0);
      const strongest = standing.reduce((best, index) => ((weights[index]?.cr ?? 0) > (weights[best]?.cr ?? 0) ? index : best), standing[0]);
      const spare = standing
        .filter((index) => index !== strongest && !weights[index]?.keep)
        .sort((a, b) => (weights[a]?.cr ?? 0) - (weights[b]?.cr ?? 0));
      if (!spare.length) {
        return null;
      }
      pick = spare[0];
    }
    counts[pick] -= 1;
  }
  const dropped = rows
    .map((row, index) => ({ monster: row.monster, count: Math.max(1, Math.round(row.count)) - counts[index] }))
    .filter((row) => row.count > 0);
  return { rows: shaped(), dropped };
}

// The map settings saved beside a roster. All optional: a template with no
// map settings deploys with the generator's own reading of the scene, which
// is exactly what start_encounter does today.
//
// mapId points at a prepared map in the campaign's drawer and wins over the
// generation dials when both are set: a DM who linked a drawn map meant that
// map, not a reroll of its seed. Old rows read mapId as null through the
// EMPTY_TEMPLATE_MAP spread in src/lib/db/encounter-templates.ts, so no
// migration.
//
// scene is the kind of ground the fight is on (an ambience bed id), handed
// to start_encounter when the template deploys; null leaves the board to the
// current place's own.
export type TemplateMap = {
  mapId: string | null;
  scene: string | null;
  seed: number | null;
  theme: string | null;
  ambient: string | null;
  width: number | null;
  height: number | null;
};

export const EMPTY_TEMPLATE_MAP: TemplateMap = {
  mapId: null,
  scene: null,
  seed: null,
  theme: null,
  ambient: null,
  width: null,
  height: null,
};

function optionalInt(value: unknown, min: number, max: number): number | null {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) {
    return null;
  }
  return Math.min(max, Math.max(min, number));
}

// What a deploy says when the fight's saved map could not be laid
// (deployTemplate's mapError): the fight stands, on the generator's board.
// One sentence for the AI's prepared fight (prepared-encounter-tool.ts) and
// a test table's chronicle (src/lib/workshop/test-fight.ts), so the two say
// it alike.
export function savedMapNote(mapError: string): string {
  return `Its saved map could not be used (${mapError}); the fight is on a generated one.`;
}

// A test of a fight whose kept map was since removed from the workshop's
// maps: the copy arrives with no map to lay (src/lib/db/content-copy.ts
// binds it to nothing), so the deploy itself has no failure to report.
export const MAP_GONE_FROM_WORKSHOP = "the map it was drawn on is no longer in the workshop's maps";

export function normalizeTemplateMap(
  raw: unknown,
  allowed: { themes: string[]; ambients: string[]; scenes: string[] },
): TemplateMap {
  const source = (raw ?? {}) as Partial<Record<keyof TemplateMap, unknown>>;
  const scene = typeof source.scene === "string" ? source.scene : null;
  const theme = typeof source.theme === "string" ? source.theme : null;
  const ambient = typeof source.ambient === "string" ? source.ambient : null;
  // The id is only shape-checked here: this module is pure, so whether the
  // map actually exists in the campaign's drawer is the route's question.
  const mapId =
    typeof source.mapId === "string" && source.mapId.trim()
      ? source.mapId.trim().slice(0, 64)
      : null;
  return {
    mapId,
    scene: scene && allowed.scenes.includes(scene) ? scene : null,
    seed: optionalInt(source.seed, 0, 0xffffffff),
    theme: theme && allowed.themes.includes(theme) ? theme : null,
    ambient: ambient && allowed.ambients.includes(ambient) ? ambient : null,
    width: optionalInt(source.width, 1, 64),
    height: optionalInt(source.height, 1, 64),
  };
}

// ---- the rest of a prepared fight ----
//
// docs/workshop-parity-audit.md phase 13. A roster says what is in the
// fight; this says where each of them starts, who is hidden when it opens,
// which goblin is called Snik and has three hit points, what the fight is
// worth, and what happens when. Slots index the EXPANDED roster (goblin x3
// is slots 0, 1 and 2), so a placement survives the roster being retyped
// in the same order.

export type TemplatePlacement = { slot: number; x: number; y: number };
// `items`: what the author placed on this one creature, as picked from the
// item catalog (issue 1500, magic items on enemies; placed-items-logic.ts).
// The engine decides what the creature does with each as the fight is made
// (carried-logic.ts). Absent while there are none.
export type TemplateOverride = { slot: number; name?: string; hp?: number; items?: PlacedItem[] };

export type TemplateExtras = {
  placements: TemplatePlacement[];
  // Where the party enters, or null for wherever the generator puts them.
  entry: { x: number; y: number } | null;
  // Slots hidden when the fight opens: the ambusher in the rafters.
  hidden: number[];
  overrides: TemplateOverride[];
  // The slot that leads the enemy side, when the author says: the engine
  // reads it before any challenge rating (morale-logic.ts leaderOf). Null
  // for "as usual": the strongest. Under `slot`, so a fight refitted to a
  // party renumbers it with the rest (workshop/fit-fight-logic.ts remapExtras).
  leader: { slot: number } | null;
  // How the side is led, where the author says (lead-ways-logic.ts): whether
  // its leader is plain to see, where it stands, what the rest do when it
  // falls. Left out when none is said: "as usual for its kind".
  leadWays?: LeadWays;
  // What the fight is worth, in the DM's words: coin, items, a table to roll.
  rewards: string;
  // "When the shaman drops, the wolves flee." One line each.
  phases: string[];
  // What the server does when, at the table (fight-event-logic.ts).
  events: FightEvent[];
  // The job each kind of creature has in the side (issue 1500, part 2),
  // from the usual company the roster was filled from. By the roster line
  // that names the creature and not by slot: a job belongs to every copy of
  // a line, so a fight refitted to a larger party gives it to the new ones
  // too, and no refit has anything to renumber. Absent while empty, so a
  // plan nobody filled from a company is stored as it always was.
  jobs?: TemplateJob[];
  // Whose fight this is (issue 1500, "which faction is in a fight"): the
  // WorldForge ref of one faction or one culture of this table, set when
  // the roster is filled from its usual company. The fight is played by
  // that entry's "How they fight" when nothing nearer says how
  // (fight-prep-logic.ts). One pointer, never a list. A ref that no longer
  // names such an entry here (it was deleted, or the fight travelled to
  // another table in a bundle) says nothing. Absent while there is none.
  source?: string;
};

export type TemplateJob = { monster: string; job: CompanyJob };

// The job a plan gives a roster line, or null.
export function jobFor(extras: Pick<TemplateExtras, "jobs">, monster: string): CompanyJob | null {
  const wanted = textKey(monster);
  return extras.jobs?.find((entry) => textKey(entry.monster) === wanted)?.job ?? null;
}

// One job a creature, the first written; a line that names no creature or
// no job is dropped. As many as a roster has rows.
function normalizeJobs(raw: unknown): TemplateJob[] {
  const jobs = new Map<string, TemplateJob>();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const row = (entry ?? {}) as Partial<Record<keyof TemplateJob, unknown>>;
    const monster = typeof row.monster === "string" ? row.monster.trim().slice(0, TEMPLATE_NAME_MAX) : "";
    if (!monster || !isCompanyJob(row.job) || jobs.has(textKey(monster))) {
      continue;
    }
    jobs.set(textKey(monster), { monster, job: row.job });
    if (jobs.size >= TEMPLATE_MAX_ROWS) {
      break;
    }
  }
  return [...jobs.values()];
}

export const EXTRAS_LIMITS = {
  slots: TEMPLATE_MAX_ENEMIES,
  phases: 8,
  phaseText: 200,
  rewards: 600,
  name: 40,
  hp: 1000,
} as const;

export const EMPTY_TEMPLATE_EXTRAS: TemplateExtras = {
  placements: [],
  entry: null,
  hidden: [],
  overrides: [],
  leader: null,
  rewards: "",
  phases: [],
  events: [],
};

export type RosterSlot = { slot: number; monster: string; label: string };

// "goblin x3, hobgoblin" as four slots: goblin 1, goblin 2, goblin 3,
// hobgoblin. The label is what the placement list shows.
export function expandRoster(rows: TemplateEnemy[]): RosterSlot[] {
  const slots: RosterSlot[] = [];
  for (const row of rows) {
    const count = Math.max(1, Math.round(row.count));
    for (let index = 0; index < count; index += 1) {
      slots.push({
        slot: slots.length,
        monster: row.monster,
        label: count > 1 ? `${row.monster} ${index + 1}` : row.monster,
      });
    }
  }
  return slots;
}

function slotNumber(value: unknown, slotCount: number): number | null {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number >= 0 && number < slotCount ? number : null;
}

function tileNumber(value: unknown): number | null {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number >= 0 && number < 256 ? number : null;
}

// Cleaned against the roster it belongs to: a slot past the end is dropped,
// one placement per slot (the last written wins), and text trimmed to what
// a note can hold.
// A ref on one of the two shelves that keep a company ("faction:<id>",
// "lore:<id>"); "" for anything else. Whether it names a faction that is not
// a god or a lore entry filed as a culture is asked when the fight begins
// (src/lib/dm/company-fill.ts fightSource), where the table's rows are.
export function fightSourceRef(value: unknown): string {
  const parsed = parseRef(value);
  return typeof value === "string" && (parsed?.shelf === "faction" || parsed?.shelf === "lore") ? value : "";
}

export function normalizeTemplateExtras(
  raw: unknown,
  slotCount: number = EXTRAS_LIMITS.slots,
): TemplateExtras {
  const source = (raw ?? {}) as Partial<Record<keyof TemplateExtras, unknown>>;
  const placements = new Map<number, TemplatePlacement>();
  for (const entry of Array.isArray(source.placements) ? source.placements : []) {
    const row = (entry ?? {}) as Partial<TemplatePlacement>;
    const slot = slotNumber(row.slot, slotCount);
    const x = tileNumber(row.x);
    const y = tileNumber(row.y);
    if (slot === null || x === null || y === null) {
      continue;
    }
    placements.set(slot, { slot, x, y });
  }
  const entryRaw = (source.entry ?? null) as { x?: unknown; y?: unknown } | null;
  const entryX = entryRaw ? tileNumber(entryRaw.x) : null;
  const entryY = entryRaw ? tileNumber(entryRaw.y) : null;
  const hidden = [
    ...new Set(
      (Array.isArray(source.hidden) ? source.hidden : [])
        .map((value) => slotNumber(value, slotCount))
        .filter((value): value is number => value !== null),
    ),
  ].sort((a, b) => a - b);
  const overrides = new Map<number, TemplateOverride>();
  for (const entry of Array.isArray(source.overrides) ? source.overrides : []) {
    const row = (entry ?? {}) as Partial<TemplateOverride>;
    const slot = slotNumber(row.slot, slotCount);
    if (slot === null) {
      continue;
    }
    const name = typeof row.name === "string" ? row.name.trim().slice(0, EXTRAS_LIMITS.name) : "";
    const hp = Math.round(Number(row.hp));
    const override: TemplateOverride = { slot };
    if (name) {
      override.name = name;
    }
    if (Number.isFinite(hp) && hp > 0) {
      override.hp = Math.min(EXTRAS_LIMITS.hp, hp);
    }
    const items = placedItems(row.items);
    if (items.length) {
      override.items = items;
    }
    if (override.name || override.hp || override.items) {
      overrides.set(slot, override);
    }
  }
  // One creature leads nobody: a roster of one names no leader.
  const leaderRaw = (source.leader ?? null) as { slot?: unknown } | null;
  const leaderSlot = slotCount > 1 && leaderRaw && typeof leaderRaw.slot === "number" ? slotNumber(leaderRaw.slot, slotCount) : null;
  return {
    placements: [...placements.values()].sort((a, b) => a.slot - b.slot).slice(0, EXTRAS_LIMITS.slots),
    entry: entryX !== null && entryY !== null ? { x: entryX, y: entryY } : null,
    hidden,
    overrides: [...overrides.values()].sort((a, b) => a.slot - b.slot),
    leader: leaderSlot === null ? null : { slot: leaderSlot },
    // One creature leads nobody, so a roster of one says nothing of it.
    ...(slotCount > 1 && saysLeadWays(leadWays(source.leadWays)) ? { leadWays: leadWays(source.leadWays) } : {}),
    rewards: typeof source.rewards === "string" ? source.rewards.trim().slice(0, EXTRAS_LIMITS.rewards) : "",
    phases: (Array.isArray(source.phases) ? source.phases : [])
      .map((line) => (typeof line === "string" ? line.trim().slice(0, EXTRAS_LIMITS.phaseText) : ""))
      .filter(Boolean)
      .slice(0, EXTRAS_LIMITS.phases),
    events: normalizeFightEvents(source.events, slotCount),
    ...(normalizeJobs(source.jobs).length ? { jobs: normalizeJobs(source.jobs) } : {}),
    ...(fightSourceRef(source.source) ? { source: fightSourceRef(source.source) } : {}),
  };
}

// Which enemy the fight actually made is which slot. Matched in roster order
// rather than by insertion order, because the enemies of one start_encounter
// share a timestamp and a list ordered by it is a guess: by the slot's label,
// which start_encounter numbers the same way ("Brigante 2"), else by the
// whole slug or name.
export function matchSlots<T extends { id: string; slug: string; displayName: string }>(
  slots: RosterSlot[],
  enemies: T[],
): Map<number, T> {
  const matched = new Map<number, T>();
  const used = new Set<string>();
  for (const slot of slots) {
    const label = textKey(slot.label);
    const wanted = textKey(slot.monster);
    const free = enemies.filter((candidate) => !used.has(candidate.id));
    const enemy =
      free.find((candidate) => copyNamed(candidate.displayName, label)) ??
      free.find((candidate) => textKey(candidate.slug) === wanted || textKey(candidate.displayName) === wanted);
    if (enemy) {
      used.add(enemy.id);
      matched.set(slot.slot, enemy);
    }
  }
  return matched;
}

// The note the DM gets when the fight opens: the parts of the plan the
// board cannot show. The roster names the creatures an event speaks of.
export function describeExtras(extras: TemplateExtras, roster: TemplateEnemy[] = []): string[] {
  const lines: string[] = [];
  if (extras.rewards) {
    lines.push(`Worth: ${extras.rewards}`);
  }
  extras.phases.forEach((phase, index) => {
    lines.push(`Phase ${index + 1}: ${phase}`);
  });
  const slots = expandRoster(roster);
  const label = (slot: number) => slots[slot]?.label ?? `creature ${slot + 1}`;
  (extras.events ?? []).forEach((event) => lines.push(`Event: ${describeFightEvent(event, label)}`));
  // Not what the author placed on a creature (carried-logic.ts): these
  // lines are also the storyteller's at the fight's start
  // (prepared-encounter-tool.ts), who is told of an item only when its
  // carrier falls.
  return lines;
}

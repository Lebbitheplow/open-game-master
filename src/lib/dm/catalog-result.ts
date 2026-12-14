// What the console shows after an adjudication runs.
//
// The engine answers each call with whatever its handler returns, written
// for the model to narrate from: `hp: "12/30"`, `resistance: "Tharn is
// resistant to fire"`, `tempHpAbsorbed: 5`, `concentrationBroken: "Bless"`,
// a `results` row per creature caught in an area. The console used to read
// four of those keys and print "Done." for everything else, so a person
// running the table learned less from the engine than the model did (U:UD3).
// This turns any result into short lines a person reads: the numbers that
// changed first, then the engine's own sentences, then one line per
// creature an area touched.
//
// Pure: no I/O, so scripts/test-invoke-catalog.mjs drives it directly. The
// fixed words are the dictionaries' (result.*); the showing surface passes
// its translator, and the pinned English below is what the tests and the
// model-facing copies read.
import { translate, type Locale } from "@/lib/messages-logic";
import { translateContext } from "@/lib/i18n/translate";
import { HEALTH_COLORS, healthStateLabel, type HealthState } from "@/lib/bestiary/health";

// The shape of a translator, as the pure sentence builders take it.
type T = ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale };

export type ResultTone = "good" | "bad" | "info";

// The pinned English, for the tests and any caller with no reader in hand.
const enT: T = (key, vars) => translate("en", key, vars);
export type ResultLine = { text: string; tone: ResultTone };

type Row = Record<string, unknown>;

const isRecord = (value: unknown): value is Row =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

// Keys that only make sense to software: ids, flags already said another
// way, and the bookkeeping a handler returns for the turn loop.
const QUIET = new Set([
  "ok", "_parked", "campaignId", "turnId", "stage", "seq", "id",
  "halfOnSave", "saveAbility", "noSave", "ranged",
  // The lair's printed options, which the DM has just chosen among.
  "lairActions",
]);

// Sentences a handler writes for the narrator, shown as they are.
const SENTENCE_KEYS = [
  "note", "combat", "summary", "resistance", "wildShape", "rageEnded", "prone",
  "relentlessRage", "deathWard", "form", "released", "duration", "spellNote",
  "damageNote", "corrected", "outcome",
  // Where a spell's area was laid and what it does (src/lib/dm/zone-cast.ts).
  "area",
];

// Lists of the engine's sentences, one line each: what a walk met on the way
// (a spell area's spikes or hold, an opportunity attack).
const SENTENCE_LISTS: Array<{ key: string; tone: ResultTone }> = [
  { key: "opportunityAttacks", tone: "bad" },
  { key: "zoneEffects", tone: "bad" },
];

// The same results carry orders written for the model ("Now call
// request_roll ...", "Narrate the ambush landing", "positions appear in GAME
// STATE on your next call") and the ids it needs for its next call. A person
// at the console needs neither: the orders are dropped, the ids cut, and the
// initiative order turned into who the table is waiting on.
const MODEL_ORDER = /^(now call|call |narrate|telegraph)|game state|your next call/i;

function forAPerson(t: T, text: string): string {
  const waiting = text.match(/^Now call request_roll with kind=initiative for EACH character: (.+?)\.\s/i);
  const plain = waiting ? `${t("Waiting on initiative from {names}.", { names: waiting[1] })} ${text.slice(waiting[0].length)}` : text;
  return plain
    .replace(/\s*\((?:character|enemy|token|sheet)Id=[^)]*\)/g, "")
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => sentence.trim() && !MODEL_ORDER.test(sentence.trim()))
    .join(" ")
    .trim();
}

function words(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function scalar(value: unknown): string | null {
  if (typeof value === "string") {
    return value.trim() || null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (Array.isArray(value) && value.every((entry) => typeof entry === "string" || typeof entry === "number")) {
    return value.length ? value.join(", ") : null;
  }
  return null;
}

// One creature an area or a split touched: "Goblin 1: failed the save (8), 14 damage, dead".
function describeRow(t: T, row: Row): ResultLine | null {
  const who = scalar(row.target) ?? scalar(row.name) ?? scalar(row.character) ?? scalar(row.enemy);
  if (!who) {
    return null;
  }
  const parts: string[] = [];
  if (typeof row.success === "boolean") {
    const rolled = typeof row.save === "number" ? ` (${row.save})` : "";
    parts.push(row.success ? `${t("made the save")}${rolled}` : `${t("failed the save")}${rolled}`);
  }
  if (typeof row.autoFailed === "string") {
    parts.push(t("failed automatically: {what}", { what: row.autoFailed }));
  }
  const damage = typeof row.damage === "number" ? row.damage : typeof row.amount === "number" ? row.amount : null;
  if (damage !== null) {
    parts.push(t("{count} damage", { count: damage }));
  }
  for (const key of ["hp", "health", "conditionApplied", "conditionRefused", "note", "resistance"]) {
    const text = scalar(row[key]);
    if (text) {
      parts.push(key === "hp" ? t("HP {hp}", { hp: text }) : text);
    }
  }
  // Prismatic Spray: the rays each creature drew and what each did
  // (src/lib/dm/prismatic.ts), the engine's own words.
  const rays = scalar(row.rays);
  if (rays) {
    parts.push(`${Array.isArray(row.rays) && row.rays.length > 1 ? t("rays") : t("ray")} ${rays}`);
  }
  if (Array.isArray(row.effects)) {
    parts.push(...row.effects.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== ""));
  }
  if (typeof row.tempHpAbsorbed === "number" && row.tempHpAbsorbed > 0) {
    parts.push(t("temp HP absorbed {count}", { count: row.tempHpAbsorbed }));
  }
  if (typeof row.concentrationBroken === "string") {
    parts.push(t("concentration on {spell} broken", { spell: row.concentrationBroken }));
  }
  if (row.dead === true) {
    parts.push(t("dead"));
  } else if (row.dropped === true) {
    parts.push(t("down at 0 HP"));
  }
  const bad = row.dead === true || row.dropped === true || typeof row.concentrationBroken === "string";
  // A row can say the same thing twice (its health word "dead" and its dead
  // flag): each part is said once.
  const said = new Set<string>();
  const once = parts.filter((part) => {
    const key = part.trim().toLowerCase();
    if (said.has(key)) return false;
    said.add(key);
    return true;
  });
  return { text: `${who}: ${once.join(", ") || t("no effect")}`, tone: bad ? "bad" : "info" };
}

function concentrationLine(t: T, value: unknown): ResultLine | null {
  if (!isRecord(value)) {
    return null;
  }
  const spell = scalar(value.spell) ?? t("their spell");
  const rolled = typeof value.rolled === "number" ? t("rolled {count}", { count: value.rolled }) : null;
  const dc = typeof value.dc === "number" ? t("DC {count}", { count: value.dc }) : null;
  const held = value.held === true || value.kept === true || value.broken === false;
  const broken = value.held === false || value.kept === false || value.broken === true;
  const verdict = held ? t("held", { context: "result.concentration.held" }) : broken ? t("broken") : null;
  const parts = [rolled && dc ? t("{rolled} against {dc}", { rolled, dc }) : rolled ?? dc, verdict].filter(Boolean).join(", ");
  const detail = parts ? `: ${parts}` : "";
  return {
    text: t("Concentration on {spell}{detail}", { spell, detail }),
    tone: broken ? "bad" : "info",
  };
}

export function describeAdjudicationResult(result: unknown, t: T = enT): ResultLine[] {
  if (!isRecord(result)) {
    return [{ text: t("Done.", { context: "result.done" }), tone: "good" }];
  }
  const lines: ResultLine[] = [];
  const used = new Set<string>();
  const take = (key: string) => {
    used.add(key);
    return result[key];
  };

  // The roll, when there was one.
  const total = take("total");
  const success = take("success");
  if (typeof total === "number") {
    const verdict = typeof success === "boolean" ? (success ? t(", success") : t(", failure")) : "";
    lines.push({ text: t("Rolled {count}", { count: total }) + verdict, tone: success === false ? "bad" : "info" });
  } else if (typeof success === "boolean") {
    lines.push({ text: success ? t("Success") : t("Failure"), tone: success ? "good" : "bad" });
  }
  const hit = take("hit");
  if (typeof hit === "boolean") {
    const crit = take("crit") === true;
    lines.push({ text: hit ? (crit ? t("Critical hit") : t("Hit", { context: "result.hit" })) : t("Miss"), tone: hit ? "good" : "info" });
  }

  // What the hit points did.
  const damage = take("damage") ?? take("damageApplied") ?? take("damageRolled");
  used.add("damageApplied");
  used.add("damageRolled");
  if (typeof damage === "number") {
    lines.push({ text: t("{count} damage", { count: damage }), tone: "info" });
  }
  const hp = scalar(take("hp"));
  if (hp) {
    lines.push({ text: t("HP now {hp}", { hp }), tone: "info" });
  }
  const health = scalar(take("health"));
  if (health) {
    lines.push({ text: t.locale === "ru" && Object.hasOwn(HEALTH_COLORS, health) ? healthStateLabel(t, health as HealthState) : health, tone: "info" });
  }
  const absorbed = take("tempHpAbsorbed");
  if (typeof absorbed === "number" && absorbed > 0) {
    lines.push({ text: t("Temporary hit points absorbed {count}", { count: absorbed }), tone: "info" });
  }
  const broken = take("concentrationBroken");
  if (typeof broken === "string" && broken) {
    lines.push({ text: t("Concentration on {spell} broken", { spell: broken }), tone: "bad" });
  }
  const concentration = concentrationLine(t, take("concentration"));
  if (concentration) {
    lines.push(concentration);
  }
  const enemyConcentration = concentrationLine(t, take("enemyConcentration"));
  if (enemyConcentration) {
    lines.push(enemyConcentration);
  }
  if (take("dead") === true) {
    lines.push({ text: t("Dead"), tone: "bad" });
  } else if (take("dropped") === true) {
    lines.push({ text: t("Down at 0 HP"), tone: "bad" });
  }
  const dying = scalar(take("dying"));
  if (dying) {
    lines.push({ text: t("Dying: {who}", { who: dying }), tone: "bad" });
  }

  // The save the effect forced, in the words a table uses: "DEX save, DC 15".
  const dc = take("dc");
  if (typeof dc === "number") {
    const ability = scalar(result.saveAbility);
    lines.push({ text: ability ? t("{ability} save, DC {count}", { ability: ability.toUpperCase(), count: dc }) : t("Save DC {count}", { count: dc }), tone: "info" });
  }

  // The engine's own sentences.
  for (const key of SENTENCE_KEYS) {
    const text = scalar(take(key));
    if (text) {
      lines.push({ text, tone: "info" });
    }
  }

  for (const { key, tone } of SENTENCE_LISTS) {
    const list = take(key);
    if (Array.isArray(list)) {
      for (const text of list) {
        if (typeof text === "string" && text.trim()) {
          lines.push({ text: text.trim(), tone });
        }
      }
    }
  }

  // One line per creature an area or a split touched.
  for (const key of ["results", "targets", "hits", "rows"]) {
    const rows = take(key);
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const line = isRecord(row) ? describeRow(t, row) : null;
        if (line) {
          lines.push(line);
        }
      }
    }
  }
  if (take("encounterOver") === true) {
    lines.push({ text: t("The fight is over."), tone: "good" });
  }
  // A round number on its own reads as a label; with a sentence that already
  // names the round it is said once.
  const round = take("round");
  if (typeof round === "number" && !lines.some((line) => line.text.toLowerCase().includes(`round ${round}`))) {
    lines.push({ text: t("Round {count}", { count: round }), tone: "info" });
  }

  // Anything else a handler said in words, labelled by its key.
  const fieldLabel = (key: string) => t.locale === "ru" ? translateContext("ru", words(key), "result.field") : words(key);
  for (const [key, value] of Object.entries(result)) {
    if (used.has(key) || QUIET.has(key) || /Ids?$/.test(key)) {
      continue;
    }
    const text = scalar(value);
    if (text) {
      lines.push({ text: typeof value === "string" && /\s/.test(value) ? text : `${fieldLabel(key)}: ${text}`, tone: "info" });
    } else if (value === true) {
      lines.push({ text: fieldLabel(key), tone: "info" });
    }
  }
  const readable = lines
    .map((line) => ({ ...line, text: forAPerson(t, line.text) }))
    .filter((line) => line.text);
  return readable.length ? readable : [{ text: t("Done.", { context: "result.done" }), tone: "good" }];
}

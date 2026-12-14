// Only system-message boundaries call this formatter. Narration and user
// text are never scanned, and no stored record or machine instruction changes.
import { translate, translatePlural, type Locale } from "./translate";
import { timeSystemNote } from "./time-notes-logic";
import { LEAD_NOTE_PREFIX, JOIN_NOTE_PREFIX, systemNoteWords } from "@/lib/campaign-types";
import { contentName } from "@/lib/content/names";
import { displayText } from "./display";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { joinedIdentityName } from "./game-terms-logic";
type Calendar = Parameters<typeof timeSystemNote>[2];

function translateSystemNote(t: (key: string, vars?: Record<string, string | number>) => string, raw: string, locale: Locale): string {
  if (raw === "The fight is over.") return t("The fight is over.");
  let m = /^Chapter (\d+)(?:, "([^"]+)",)? comes to a close\.(.*)$/.exec(raw);
  if (m) {
    const head = m[2]
      ? t("Chapter {n}, \"{title}\", comes to a close.", { n: m[1], title: m[2] })
      : t("Chapter {n} comes to a close.", { n: m[1] });
    return `${head}${m[3]}`;
  }
  m = /^Act ([IVXLCDM\d]+)(?:, "([^"]+)",)? comes to a close\.(.*)$/.exec(raw);
  if (m) {
    const head = m[2]
      ? t("Act {n}, \"{title}\", comes to a close.", { n: m[1], title: m[2] })
      : t("Act {n} comes to a close.", { n: m[1] });
    return `${head}${m[3]}`;
  }
  m = /^Act ([IVXLCDM\d]+)(?:, "([^"]+)",)? begins\.(.*)$/.exec(raw);
  if (m) {
    const head = m[2]
      ? t("Act {n}, \"{title}\", begins.", { n: m[1], title: m[2] })
      : t("Act {n} begins.", { n: m[1] });
    return `${head}${m[3]}`;
  }
  let out = raw;
  out = out.replace(/It is now ([^.!?\n]+?)'s turn \(round (\d+)\)\./g, (_, ch, r) =>
    t("It is now {character}'s turn (round {n}).", { character: ch, n: r }),
  );
  out = out.replace(/It is now ([^.!?\n]+?)'s turn\./g, (_, ch) =>
    t("It is now {character}'s turn.", { character: ch }),
  );
  out = out.replace(/([A-Z][^.\n]+?) acts before ([^.]+)\./g, (_, enemy, ch) =>
    t("{enemy} acts before {character}.", { enemy, character: ch }),
  );
  out = out.replace(/Skipped enemy turns resolve automatically:/g, () =>
    t("Skipped enemy turns resolve automatically:"),
  );
  out = out.replace(
    /([^:;]+) attacks ([^:]+?) with ([^(:]+) \(([^)]+) vs AC (\d+): (HIT|CRIT|MISS)(?: for ([^)]+))?\)\./g,
    (_, enemy, target, weapon, roll, ac, outcome, dmg) => {
      const weaponLabel = locale === "ru" ? displayText(locale, contentName("items", weapon.trim(), locale)) : weapon.trim();
      const damageLabel = locale === "ru" && dmg ? dmg.replace(/\b(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\b/g, (type: string) => damageTypeWord(type, locale)).replace(/\band\b/g, t("and")) : dmg;
      const outcomeFr =
        outcome === "HIT" ? t("HIT") : outcome === "CRIT" ? t("CRIT") : t("MISS");
      return dmg
        ? t("{enemy} attacks {target} with {weapon} ({roll} vs AC {ac}: {outcome} for {dmg}).", {
            enemy: enemy.trim(),
            target: target.trim(),
            weapon: weaponLabel,
            roll,
            ac,
            outcome: outcomeFr,
            dmg: damageLabel,
          })
        : t("{enemy} attacks {target} with {weapon} ({roll} vs AC {ac}: {outcome}).", {
            enemy: enemy.trim(),
            target: target.trim(),
            weapon: weaponLabel,
            roll,
            ac,
            outcome: outcomeFr,
          });
    },
  );
  out = out.replace(/^Combat begins\. Initiative order: /, () => `${t("Combat begins. Initiative order:")} `);
  return out;
}


export function systemDisplayText(content: string, locale: Locale, calendar?: Calendar): string {
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  if (content.startsWith(LEAD_NOTE_PREFIX)) {
    const raw = content.slice(LEAD_NOTE_PREFIX.length);
    return raw === "Introduce the newly joined character into the scene now." ? t(raw) : raw;
  }
  let raw = systemNoteWords(content);
  const session = /^Session (\d+) (begins|ends)\.$/.exec(raw);
  if (session) return t(session[2] === "begins" ? "Session {n} begins." : "Session {n} ends.", { n: session[1] });
  if (locale === "ru" && content.startsWith(JOIN_NOTE_PREFIX)) {
    const joined = /^(.*), a (.+), joins the party(?:, taking the place of (.*), who fell)?\.(.*) Introduce them into the scene at the next natural moment\.$/.exec(raw);
    if (joined) {
      const who = joinedIdentityName(joined[2], locale);
      const replaced = joined[3] ? t(", taking the place of {name}, who fell", { name: joined[3] }) : "";
      const story = joined[4].replace(/^ Their backstory: /, t(" Their backstory: "));
      return t("{name}, {identity}, joins the party{replaced}.", { name: joined[1], identity: who, replaced }) + story + " " + t("Introduce them into the scene at the next natural moment.");
    }
  }
  if (locale === "ru") {
    // v0.43.2 stores these system-party lines in the campaign's language.
    // Older English lines can be projected at this system-only boundary;
    // the names stay literal, and no record or instruction is rewritten.
    const lent = /^([^\n]+?) plays ([^\n]+?) for now, in ([^\n]+)'s place\.$/.exec(raw);
    if (lent && raw.split(" plays ").length === 2 && raw.split(" for now, in ").length === 2) return t("{who} plays {name} for now, in {owner}'s place.", { who: lent[1], name: lent[2], owner: lent[3] });
    const returned = /^([^\n]+?) is back in ([^\n]+)'s hands\.$/.exec(raw);
    if (returned && raw.split(" is back in ").length === 2) return t("{name} is back in {owner}'s hands.", { name: returned[1], owner: returned[2] });
    const sessionReturn = /^The session is over: ([^\n]+) back in their own players' hands\.$/.exec(raw);
    if (sessionReturn) return t("The session is over: {names} back in their own players' hands.", { names: sessionReturn[1] });
    const companion = /^(?:(.+) brings a companion into the party|A companion joins the party): (.+), a (.+)\. Introduce them into the scene at the next natural moment\.$/.exec(raw);
    if (companion) return (companion[1]
      ? t("{bringer} brings a companion into the party: {name}, {identity}.", { bringer: companion[1], name: companion[2], identity: joinedIdentityName(companion[3], locale) })
      : t("A companion joins the party: {name}, {identity}.", { name: companion[2], identity: joinedIdentityName(companion[3], locale) })) + " " + t("Introduce them into the scene at the next natural moment.");
    const over = /^The fight is over\. (.+) (?:is|are) still dying: their death saves roll as time passes until they are stabilized\.$/.exec(raw);
    if (over) return t("The fight is over. {names} are still dying: their death saves roll as time passes until they are stabilized.", { names: over[1] });
  }
  raw = translateSystemNote(t, raw, locale);
  if (locale === "ru") {
    raw = raw.replace(/([^.!?\n]+?)'s turn is over\./g, (_, name) => t("{name}'s turn is over.", { name: name.trim() }));
    raw = raw.replace(/^The GM moved the turn on(?: from (.+?))?\./, (_, name) => name ? t("The GM moved the turn on from {name}.", { name }) : t("The GM moved the turn on."));
  }
  return timeSystemNote(locale, raw, calendar);
}

const CHANGE_NOUNS: Record<string, readonly [string, string]> = {
  "character sheet": ["лист персонажа", "листа персонажей"], "NPC": ["NPC", "NPC"], bond: ["связь", "связи"], quest: ["задание", "задания"], "timeline entry": ["запись хронологии", "записи хронологии"], place: ["место", "места"], shop: ["лавка", "лавки"], whisper: ["шёпот", "шёпота"], note: ["заметка", "заметки"], "fact of the world": ["факт о мире", "факта о мире"], faction: ["фракция", "фракции"], "lore entry": ["сведение о мире", "сведения о мире"], "roll asked for": ["запрос броска", "запроса броска"], companion: ["спутник", "спутника"], seat: ["место игрока", "места игроков"], creature: ["существо", "существа"], token: ["фишка", "фишки"], effect: ["эффект", "эффекта"], "dropped item": ["брошенный предмет", "брошенных предмета"], record: ["запись", "записи"],
};

// Journal summaries contain only registered table counts, never object names.
// Reject the whole parse if an atom is unknown instead of altering free prose.
export function journalChangeText(raw: string, locale: Locale): string {
  if (locale !== "ru") return raw;
  const match = /^The (story|fight) changes(?:: (.+))?\.$/.exec(raw);
  if (!match) return raw;
  if (!match[2]) return translate(locale, "The fight changes.");
  const words = match[2].split(/, | and /);
  const out: string[] = [];
  const plural: Record<string, string> = { "character sheets": "character sheet", NPCs: "NPC", bonds: "bond", quests: "quest", "timeline entries": "timeline entry", places: "place", shops: "shop", whispers: "whisper", notes: "note", "facts of the world": "fact of the world", factions: "faction", "lore entries": "lore entry", "rolls asked for": "roll asked for", companions: "companion", seats: "seat", creatures: "creature", tokens: "token", effects: "effect", "dropped items": "dropped item", records: "record" };
  for (const word of words.filter(Boolean)) {
    if (["the scene", "the map", "the board", "the order of turns"].includes(word)) { out.push(translate(locale, word, { context: "journal.change" })); continue; }
    const count = /^(\d+) (.+)$/.exec(word);
    if (!count) return raw;
    const noun = plural[count[2]] ?? count[2];
    if (!CHANGE_NOUNS[noun]) return raw;
    out.push(translatePlural(locale, `{count} ${noun}`, `{count} ${Object.keys(plural).find(key => plural[key] === noun) ?? noun}`, { count: Number(count[1]) }));
  }
  return translate(locale, match[1] === "story" ? "The story changes: {list}." : "The fight changes: {list}.", { list: out.join(", ") });
}

export function chronicleDisplayText(content: string, locale: Locale, calendar?: Calendar): string {
  const label = content.startsWith(LEAD_NOTE_PREFIX) ? translate(locale, "Party lead") + ": " : "";
  return label + systemDisplayText(content, locale, calendar);
}

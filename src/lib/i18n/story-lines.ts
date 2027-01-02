// The story's own notes in the chat, in the reader's language (issue #1499):
// who left the party, whose romance moved, what a dispute settled, the news,
// the weather, a pact come out. The engine writes them in English where they
// are made, because the model reads the same lines on its next turn, and
// MessageParts.tsx reads them here as it shows them.
//
// Many carry a person's or the model's own words: a dispute's reason, a secret
// deed. Those are shown exactly as written and never read as a line of the
// engine's, so a slot for them runs to the end of the note, or to words only
// the engine writes. A piece of news is read by the world's own table
// (world-fact-lines.ts). A note this file does not know stays as it is.
//
// scripts/test-story-lines.mjs checks each sentence against its producer.
// Pure and database-free: the browser loads it.
import { contentName } from "@/lib/content/names";
import { PLAN_WORDS, TACTIC_WORDS, TRIGGER_WORDS } from "@/lib/dm/pact-logic";
import { translateHaltedReason } from "@/lib/halted-reason-logic";
import { compileLine, type EngineLine } from "@/lib/i18n/line-patterns";
import { factWords } from "@/lib/i18n/line-readers";
import { hasMessage, hasPlural, translatePlural, type Locale, type TranslateVars } from "@/lib/i18n/translate";
import { coinLabel } from "@/lib/srd/currency";

type T = ((english: string, vars?: TranslateVars) => string) & { locale?: Locale };

// A name does not run over the end of a sentence or past a colon, so a note
// that opens with another sentence, or that quotes someone, is never taken
// for a very long name. "St. Ivo" and "Dr. Vex" are still names.
const NAME = "(?:(?!(?<!(?<!\\p{L})\\p{Lu}\\p{L}?)\\. |: )[^\\n])+?";
const FREE = "[^]+";
const COUNT = "\\d+";
const SHAPES: Record<string, string> = {
  ...Object.fromEntries(["n", "dc", "total", "won", "needed", "lost", "allowed", "count", "xp", "hp", "gold"].map((slot) => [slot, COUNT])),
  title: "[^\\n]+?",
  feature: "[^\\n]+?",
  act: "[IVXLCDM\\d]+",
  text: FREE,
  staged: FREE,
  reason: "[^\\n]+",
  standing: "hunted|disliked|suspected|noticed|trusted|honoured",
};

// ---- the tables ----

// Notes that are one line from end to end; the first that fits is the one.
// `{text}` is somebody's own words, kept to the end of the note.
const WHOLE: EngineLine[] = [
  "Midnight: {poison} takes {name} ({hp} poison damage).",
  "The monsters act: {text}",
  "Lair action (initiative 20, round {n}): {text}",
  "Word spreads of what the party did at {place}.",
  "Word spreads of what {who} did at {place}.",
  "Word spreads that the party brought down {faction}.",
  "Word spreads that {who} brought down {faction}.",
  "The party is no longer {rank} of {faction}.",
  "The party is now {rank} of {faction}.",
  "The party divides {xp} experience between {names}.",
  "The story rewinds to the start of Chapter {n}.",
  "The romance between {name} and {other} is over.",
  "Things have cooled between {name} and {other}: they are no longer drawn to each other.",
  "Things have cooled between {name} and {other}: they are no longer courting.",
  "Things have cooled between {name} and {other}: they are no longer partners.",
  "Things have cooled between {name} and {other}: they are no longer betrothed.",
  "Things have cooled between {name} and {other}: they are no longer married.",
  "A fight began before the party's coordinated plan was resolved.",
  "The party's coordinated plan sat untouched and lapsed.",
  "The lead set the party's coordinated plan aside.",
  "A fight began before the party's coordinated plan was resolved; none of it was carried out ({staged}).",
  "The party's coordinated plan sat untouched and lapsed; none of it was carried out ({staged}).",
  "The lead set the party's coordinated plan aside; none of it was carried out ({staged}).",
  "The Game Master could not answer that out of character. Ask again, or carry on.",
  "The Game Master could not answer that out of character ({reason}). Ask again, or carry on.",
  "Act {act}, \"{title}\", begins: the saga of \"{saga}\".",
  "Act {act} begins: the saga of \"{saga}\".",
  "Act {act}, \"{title}\", begins: part {part} of {parts} of \"{quest}\", \"{saga}\".",
  "Act {act} begins: part {part} of {parts} of \"{quest}\", \"{saga}\".",
  "A goal in this fight, \"{title}\": {won} of {needed}.",
  "A goal in this fight, \"{title}\": {won} of {needed}, {lost} of {allowed} failures.",
  ...["Exploration", "Negotiation", "Chase", "Ritual or task"].map(
    (kind) => `${kind} in progress, "{title}", round {n}: {won} of {needed} successes, {lost} of {allowed} failures.`,
  ),
  "\"{title}\" is called off.",
  "\"{title}\" is called off: {text}.",
  "A player withdrew their dispute of the last ruling.",
  ...["{title}: {won} of {needed}", "{title}: {won} of {needed}, {lost} of {allowed} failures"].flatMap((count) => [
    `${count}. Done: {text}.`,
    `${count}. Done.`,
    `${count}. It fails: {text}.`,
    `${count}. It fails.`,
    `${count}.`,
  ]),
];

// Notes that open on a name. Several may stand in one note.
const NAMED: EngineLine[] = [
  "{name} said yes to {other}: they are now openly courting.",
  "{name} turned {other} down. {other} does not ask again for now.",
  "{name}'s advance toward {other} was withdrawn. Nothing changed between them.",
  "{name} gave {other} no answer, and the moment passed. Nothing changed between them.",
  "{name} and {other} felt something unspoken pass between them.",
  "{name} and {other} began openly courting.",
  "{name} and {other} became partners.",
  "{name} and {other} were betrothed.",
  "{name} and {other} were married.",
  "{name} is free of {poison}.",
  "{name} shows the symptoms of {disease}.",
  "{name}'s long-term madness passes.",
  "{name} breaks free of {holder}'s {feature} as the hour ends.",
  "{name} breaks free of {holder}'s {feature} as hour {n} ends.",
  "{feature}: {name} regains {hp} hit points.",
  "{name} turns against the party.",
  "{name} fights beside the party again.",
  "{name} is dominated: the GM plays {name} until the charm ends.",
  "{name} was a temporary ally and leaves the party now that the fight is over.",
  "{who} were temporary allies and leave the party now that the fight is over.",
  "{name} no longer takes {other}'s orders in a fight: what the party has done stands between them. The GM plays their turns now.",
  "{name} walked out on the party.",
  "{name} was sent away by the party.",
  "{name} broke off from the fight and fled the field.",
  "{name} slipped away in the night.",
  "{name} slipped away while the party was split up.",
  "{name} slipped away.",
  "{name} left to report the party.",
  "{name} left to report the party to {faction}.",
  "{name} turned on the party and left to raise a force against them.",
  "{name} turned on the party in the night, and left to return with help.",
  "{name} turned on the party at its weakest, and left to return with help.",
  "{name} fell fighting the party.",
  "{name} fought the party and got away.",
  "{name} crawled away in the night, beaten.",
  "{name}'s player withdrew their dispute of the last ruling.",
  "{name} argues at the fire, loud enough for everyone, that the party has lost its way, and presses {other} to say so too.",
  "{name} refuses to fight unpaid.",
  "{name} refuses a spell for {other}.",
  "{name} refuses a potion for {other}.",
  "{name} refuses an order from their commander.",
  "{name} refuses an order from {other}.",
  "{name} takes their share and fights.",
  "{name} wants their share before they fight: {gold} gp.",
  "{name} now stands as {rank} in the favour of {god}.",
  "{name} no longer stands as {rank} in the favour of {god}.",
  "{name} is open.",
];

// What follows a pact's opening on its card, and what a caught deed is.
const PACT: EngineLine[] = [
  "The pact strikes.",
  "{name} turns against the party.",
  "{name} turns on the party.",
  "{name} turns on {other}.",
  "{name} had only been playing along with the pact.",
  "{name} goes with the pact.",
  "{name} caught {thief} with a hand in the party's packs.",
  "{name} caught {thief} reaching for {other}'s {item}.",
  "{name} caught {thief} in the act: {text}.",
  "{name} took {other}'s purse ({price}) in the night.",
  "{name} took {other}'s {item} in the night.",
  "{name} went through the party's packs and found nothing worth taking.",
  "{name} saw {thief} turning the party from the road in time.",
  "{name} led the party off the road: it has lost a day and is somewhere it never meant to be.",
  "{name} had taken {other}'s {item}.",
];

// The dice an overruled ruling leaves standing (dispute-logic.ts standingCheckLine).
const CHECKS: EngineLine[] = [
  "{name}'s {skill} check of {total} is judged against DC {dc}: a success.",
  "{name}'s {skill} check of {total} is judged against DC {dc}: a failure.",
  "{name}'s {skill} check of {total} (rolled against DC {dc}) is kept.",
  "{name}'s {skill} check of {total} is kept.",
];

// ---- reading a note ----

// A table's patterns: each line as a whole note, and as the sentence a note
// starts with, its end the note's own or a space before the next one.
type Compiled = { whole: RegExp; lead: RegExp; shows: readonly string[] };
const compiled = new Map<readonly EngineLine[], Compiled[]>();

function patterns(lines: readonly EngineLine[]): Compiled[] {
  let found = compiled.get(lines);
  if (!found) {
    found = lines.map((line) => {
      const { re, shows } = compileLine(line, SHAPES, NAME);
      return { whole: re, lead: new RegExp(`${re.source.slice(0, -1)}(?=$| )`, "u"), shows };
    });
    compiled.set(lines, found);
  }
  return found;
}

// The names of the rules this file meets; any other name is a table's own.
const AFFLICTIONS = new Set(["Cackle Fever", "Sewer Plague", "Sight Rot", "Midnight Tears", "Pale Tincture"]);

function shown(slot: string, value: string, t: T): string {
  const locale = t.locale ?? "en";
  if (slot === "poison" || slot === "disease") return AFFLICTIONS.has(value) ? t(value) : value;
  if (slot === "item") return contentName("items", value, locale);
  if (slot === "price") return value.replace(/(?<=\d )(gp|sp|cp)\b/g, (code) => coinLabel(code as "gp", locale));
  if (slot === "standing" || slot === "skill") return t(value);
  if (slot === "reason") return translateHaltedReason(t, value);
  if (slot === "who") return listed(t, value);
  // Only a plan that has an order numbers its steps, from the first one on.
  // The number and the name after it are the engine's, the deed is not.
  if (slot === "staged" && /^step \d+, /.test(value)) {
    return value.replace(/(^|; )step (\d+), (?=[^:;]+: )/g, (_, before: string, n: string) => `${before}${t("step {n}", { n })}, `);
  }
  return value;
}

// "Bram and Mira", "Bram, Mira, and Tovin": the last "and" is the language's.
function listed(t: T, names: string): string {
  return names.replace(/,? and (?=(?:(?! and ).)*$)/, () => t(" and "));
}

// The catalog's sentences, or null in a language that lacks one: some of
// these keys are not the engine's words, and would show beside English ones.
function say(t: T, keys: readonly string[], vars: TranslateVars = {}): string | null {
  return keys.every((key) => hasMessage(t.locale, key)) ? keys.map((key) => t(key, vars)).join(" ") : null;
}

function sayFound(t: T, shows: readonly string[], found: RegExpExecArray): string | null {
  return say(t, shows, Object.fromEntries(Object.entries(found.groups ?? {}).map(([slot, value]) => [slot, shown(slot, value, t)])));
}

function wholeOf(table: readonly EngineLine[], t: T, text: string): string | null {
  for (const { whole, shows } of patterns(table)) {
    const found = whole.exec(text);
    if (found) return sayFound(t, shows, found);
  }
  return null;
}

// The table's sentence the text starts with, and how far it runs: the
// shortest that fits, so a sentence never takes the one before it for a name.
function sentence(table: readonly EngineLine[], t: T, text: string): { said: string; length: number } | null {
  let best: { found: RegExpExecArray; shows: readonly string[] } | null = null;
  for (const { lead, shows } of patterns(table)) {
    const found = lead.exec(text);
    if (found && (!best || found[0].length < best.found[0].length)) best = { found, shows };
  }
  const said = best && sayFound(t, best.shows, best.found);
  return best && said ? { said, length: best.found[0].length } : null;
}

// A note of nothing but the table's sentences, or null.
function allOf(table: readonly EngineLine[], t: T, text: string): string | null {
  const out: string[] = [];
  let rest = text;
  while (rest) {
    const next = sentence(table, t, rest);
    if (!next) return null;
    out.push(next.said);
    rest = rest.slice(next.length).trimStart();
  }
  return out.length ? out.join(" ") : null;
}

const reads = (t: T) => Boolean(t.locale && t.locale !== "en");
const named = (source: string) => new RegExp(source.replaceAll("<NAME>", NAME), "u");

// ---- the notes made of parts ----

// A settled dispute (dispute-logic.ts disputeTranscriptLine). The reason is
// the player's own words, and may quote a ruling itself: the last one is the
// table's.
const DISPUTE = named(
  "^(?:(?<name><NAME>)'s player|A player) disputed the last ruling(?:: \"(?<reason>[^]*)\")?\\. (?<how>The table voted|The steerer ruled): the ruling (?:(?<upheld>stands as narrated\\.)|is overruled\\. Treat it as never having happened and continue from the moment before it; the steerer may revert the turn\\.|is overruled, and the dice rolled under it stand\\. (?<checks>[^\\n]+) Tell that moment again from them, and do not roll them again; the steerer may revert the turn\\.)$",
);

function disputeLine(t: T, raw: string): string | null {
  const parts = DISPUTE.exec(raw)?.groups;
  if (!parts) return null;
  const { name, reason, how, upheld, checks } = parts;
  const who = name === undefined ? "A player" : "{name}'s player";
  const about = say(t, [`${who} disputed the last ruling${reason === undefined ? "." : ": \"{reason}\"."}`], { name: name ?? "", reason: reason ?? "" });
  const ruled = say(t, [`${how}: ${upheld ? "the ruling stands as narrated." : checks ? "the ruling is overruled, and the dice rolled under it stand." : "the ruling is overruled."}`]);
  const dice = checks ? allOf(CHECKS, t, checks) : "";
  const next = upheld
    ? ""
    : say(t, [
        checks
          ? "Tell that moment again from them, and do not roll them again; the steerer may revert the turn."
          : "Treat it as never having happened and continue from the moment before it; the steerer may revert the turn.",
      ]);
  if (about === null || ruled === null || dice === null || next === null) return null;
  return [about, ruled, dice, next].filter(Boolean).join(" ");
}

// Word from elsewhere (news-logic.ts arrivalNewsLine, sharedNewsLine).
const NEWS: EngineLine[] = [
  "Word reaches you: {text}",
  "Word reaches you in {place}, {count} pieces of news: {text}",
  "Word reaches you in {place}: {text}",
];

// The pieces stand one after the other, each ending its sentence. When the
// note breaks at more places than it has pieces, one of them holds several
// sentences and nothing says which: then all stay as written.
function newsLine(t: T, raw: string): string | null {
  for (const { whole, shows } of patterns(NEWS)) {
    const found = whole.exec(raw)?.groups;
    if (!found) continue;
    const { place = "", count = "1", text } = found;
    const pieces = count === "1" ? [text] : text.split(/(?<=[.!?…]["”’)]?) /u);
    const told = pieces.length === Number(count) ? pieces.map((piece) => factWords(t, piece)).join(" ") : text;
    return say(t, shows, { place, count, text: told });
  }
  return null;
}

// An act that ends its saga, or a part of a long main quest (arc.ts
// announceActs). The recap is the model's.
const SAGA_ENDS = /^Act ([IVXLCDM\d]+)(?:, "([^"\n]+)",)? comes to a close, and with it (?:the saga of|part (\d+) of (\d+) of "([^\n]+?)":) "([^\n]+?)"\.(?= |$)/;

function sagaLine(t: T, raw: string): string | null {
  const found = SAGA_ENDS.exec(raw);
  if (!found) return null;
  const [lead, act, title = "", part = "", parts = "", quest = "", saga] = found;
  const ends = part ? "part {part} of {parts} of \"{quest}\": \"{saga}\"" : "the saga of \"{saga}\"";
  const said = say(t, [`Act {act}${title ? ", \"{title}\"," : ""} comes to a close, and with it ${ends}.`], { act, title, part, parts, quest, saga });
  return said === null ? null : `${said}${raw.slice(lead.length)}`;
}

// The party's standing after a deed is spoken of (place-credit.ts settle):
// the lead, then a word for each faction.
const STANDINGS = /^(Word spreads [^\n]+\.) The party is now ((?:hunted|disliked|suspected|noticed|trusted|honoured) by |unknown to )([^\n]+)\.$/;

function standingLine(t: T, raw: string): string | null {
  const found = STANDINGS.exec(raw);
  if (!found) return null;
  const lead = wholeOf(WHOLE, t, found[1]);
  if (lead === null) return null;
  const factions = `${found[2]}${found[3]}`.split(/, (?=(?:(?:hunted|disliked|suspected|noticed|trusted|honoured) by|unknown to) )/);
  const said = factions.map((entry) => {
    const [, standing, faction] = /^(\w+) (?:by|to) (.+)$/.exec(entry)!;
    return standing === "unknown"
      ? say(t, ["The party is now unknown to {faction}."], { faction })
      : say(t, ["The party is now {standing} by {faction}."], { standing: t(standing), faction });
  });
  return said.includes(null) ? null : [lead, ...said].join(" ");
}

// A resolved plan (coordination-logic.ts resolvedNote). What a companion was
// asked is a player's text, and another asking could be inside it: with two
// or more of them, all are left as written.
const PLAN = /^(?:The party acts together; the GM resolves the plan as one moment\.|The party acts in order: ([^\n]+?)\. The GM resolves the plan as one scene, step by step\.)(?= |$)/;
const ASKED = named("^ (?<name><NAME>) asked (?<other><NAME>) to (?<text>[^]+)\\.$");

function planLines(t: T, raw: string): string | null {
  const found = PLAN.exec(raw);
  if (!found) return null;
  const order = found[1]
    ?.split(/; (?=\d+\. )/)
    .map((step) => {
      const [, turn, names, together] = /^(\d+\. )?(.+?)( together)?$/.exec(step) ?? [];
      const said = listed(t, names ?? step);
      return `${turn ?? ""}${together ? t("{names} together", { names: said }) : said}`;
    })
    .join("; ");
  const head = order
    ? say(t, ["The party acts in order: {order}.", "The GM resolves the plan as one scene, step by step."], { order })
    : say(t, ["The party acts together; the GM resolves the plan as one moment."]);
  if (head === null) return null;
  let rest = raw.slice(found[0].length);
  const passed = / Passed: ([^\n.:]+)\.$/.exec(rest);
  if (passed) rest = rest.slice(0, passed.index);
  const asked = rest.split(" asked ").length === 2 ? ASKED.exec(rest)?.groups : undefined;
  if (asked) {
    const name = asked.name === "The party" ? t("The party") : asked.name;
    rest = ` ${t("{name} asked {other} to {text}.", { name, other: asked.other, text: asked.text })}`;
  }
  return `${head}${rest}${passed ? ` ${t("Passed: {names}.", { names: passed[1] })}` : ""}`;
}

// The sky as weather.ts describeWeather writes it, a whole sentence for each
// part, since no two languages hang them on one another the same way. What
// follows is the GM's reason.
const WEATHER =
  /^Weather: (bitterly cold|cold|mild|warm|hot), (a clear sky|a low grey overcast|driving rain|light rain|a storm|heavy snow|falling snow|thick fog|a hard wind under a clear sky)(, a gale blowing|, a breeze)?(; visibility is very poor|; visibility is poor)?\.(?= |$)/;

function weatherLine(t: T, raw: string): string | null {
  const found = WEATHER.exec(raw);
  if (!found) return null;
  const [lead, air, sky, wind, sight] = found;
  const said = say(t, [
    `Weather: ${sky}.`,
    `The air is ${air}.`,
    ...(wind ? [wind === ", a breeze" ? "A breeze is blowing." : "A gale is blowing."] : []),
    ...(sight ? [`Visibility is ${sight.endsWith("very poor") ? "very poor" : "poor"}.`] : []),
  ]);
  return said === null ? null : `${said}${raw.slice(lead.length)}`;
}

// ---- what the chat calls ----

// One of the story's notes in the reader's language, or null when it is not one.
export function storyLine(t: T, raw: string): string | null {
  if (!reads(t)) return null;
  const text = raw.trimEnd();
  return (
    disputeLine(t, text) ??
    newsLine(t, text) ??
    sagaLine(t, text) ??
    standingLine(t, text) ??
    planLines(t, text) ??
    weatherLine(t, text) ??
    wholeOf(WHOLE, t, text) ??
    allOf(NAMED, t, text)
  );
}

const DOWNTIME = /^(\d+) (day|week)s? of downtime passes\./;
const NIGHTS = / Each day ended in a night's long rest \(long rests taken: ([^\n]+)\)\.$/;

// The story's sentences inside a note whose other sentences are read
// elsewhere (days of downtime, the nights slept through them).
export function storyClauses(t: T, raw: string): string {
  if (!reads(t)) return raw;
  return raw
    .replace(DOWNTIME, (whole, n: string, unit: string) => {
      const [one, other] = [`{count} ${unit}`, `{count} ${unit}s`];
      const count = Number(n);
      const duration = hasPlural(t.locale!, one, other) ? translatePlural(t.locale!, one, other, { count }) : t(count === 1 ? `{n} ${unit}` : `{n} ${unit}s`, { n });
      return say(t, ["{duration} of downtime passes."], { duration }) ?? whole;
    })
    .replace(NIGHTS, (whole, rests: string) => {
      const said = say(t, ["Each day ended in a night's long rest (long rests taken: {rests})."], { rests: rests.replace(/ one(?=, |$)/g, " 1") });
      return said === null ? whole : ` ${said}`;
    });
}

// ---- a pact come out ----

// The plan in pact-logic.ts's own words, and the sentence each is told as.
const PLANS: Record<string, string> = {
  [PLAN_WORDS.leave]: "They meant to leave the party together.",
  [PLAN_WORDS.sabotage]: "They meant to weaken the party, then leave together.",
  [PLAN_WORDS.strike]: "They meant to turn on the party together.",
  [`${TACTIC_WORDS.theft}, then leave together`]: "They meant to steal the party's best thing in the night, then leave together.",
  [`${TACTIC_WORDS.false_trail}, then leave together`]: "They meant to lead the party off the road and slip away, then leave together.",
  [`${TACTIC_WORDS.denounce}, then leave together`]: "They meant to denounce the party to the power it answers to, then leave together.",
};
const MOMENTS: Record<string, string> = {
  [TRIGGER_WORDS.night_watch]: "The moment they chose: the night watch of a long rest.",
  [TRIGGER_WORDS.road]: "The moment they chose: on the road.",
  [TRIGGER_WORDS.fight]: "The moment they chose: in a fight, on the leader's own turn (or as the party sleeps).",
};
const escaped = (words: Record<string, string>) => Object.keys(words).map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
const PACT_HEAD = named(
  `^(?:(?<by><NAME>) told the party of the pact|(?<open>The pact is out in the open|The pact caught a spy and moved at once|The pact made its move)): (?<members>[^\\n]+?), meaning to (?<plan>${escaped(PLANS)}), (?<moment>${escaped(MOMENTS)})\\.(?= |$)`,
);
// A secret deed in its player's words: it runs to the engine's next secret or
// to the end, whatever it says.
const SECRET = named(
  "^(?<name><NAME>) had, in secret: (?<text>(?:(?! had, in secret: )[^])+?)(?<harm>\\. Its harm is resolved now, with the real tools)?\\.(?=$| [^\\n.:]+ had, in secret: )",
);

// The text of the reveal card, after its marker: what is not known stays as
// written, from there to the end.
export function pactLine(t: T, raw: string): string {
  if (!reads(t)) return raw;
  const out: string[] = [];
  let rest = raw.trimEnd();
  const head = PACT_HEAD.exec(rest);
  if (head?.groups) {
    const { by, open, members, plan, moment } = head.groups;
    const said = say(t, [by === undefined ? `${open}: {members}.` : "{by} told the party of the pact: {members}.", PLANS[plan], MOMENTS[moment]], { by: by ?? "", members });
    if (said === null) return raw;
    out.push(said);
    rest = rest.slice(head[0].length).trimStart();
  }
  while (rest) {
    const secret = SECRET.exec(rest);
    const { name = "", text = "", harm } = secret?.groups ?? {};
    const said = secret && say(t, ["{name} had, in secret: {text}.", ...(harm ? ["Its harm is resolved now, with the real tools."] : [])], { name, text });
    const next = said && secret ? { said, length: secret[0].length } : sentence(PACT, t, rest);
    if (!next) break;
    out.push(next.said);
    rest = rest.slice(next.length).trimStart();
  }
  return rest ? [...out, rest].join(" ") : out.join(" ");
}

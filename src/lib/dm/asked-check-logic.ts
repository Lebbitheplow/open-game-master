// A check a player asks for by name, read from their words (issue 1219).
// Pure: no database, no model.
//
// A player asked for Stealth, for Perception and for their wolf's Perception
// before the party went on, and the AI told each outcome in prose ("your wolf
// lifts its muzzle without a growl") and moved the party, with no roll. Two
// things let that through:
//   - the question gate (player-word.ts deedUnasked, swayUnasked) held "Can I
//     make a Stealth check?" to be only a question, and refused the roll the
//     player was asking for;
//   - nothing in the turn noticed a check the player named that no tool
//     rolled (turn.ts sends the model back once, askedCheckPrompt).
// So a line asks for a check when it asks for dice outright ("Can I roll for
// it?", "a Perception check", "jet de Discrétion", "tirada de Sigilo",
// "Wahrnehmungswurf"), or, for the gate, when it names the very skill the
// call would roll.
//
// Audit 2026-12-06 (B1): the first reader took any dice word for the ask, in
// any sentence. "Das ist ein schwerer Vorwurf" holds "wurf", "¿Tienes alguna
// prueba de eso?" asks for proof, "un jet d'eau" is a fountain, "His history
// checks out" names no check, and "Do I have to roll for that?" asks the GM
// about the rules: each was read as a check asked for, and the server ordered
// the roll. So a dice word now counts only in a sentence that asks to roll
// (ASKS_TO), a check counts by itself only when named as one (NAMED_CHECK),
// and a sentence that asks what the rules need (RULES_QUESTION) asks for
// nothing.

import skillsJson from "@/lib/srd/skills.json";
import { textKey } from "@/lib/language/text-logic";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Each skill by the names a table writes it, beside the SRD's English and the
// official French SRD's (skills.json): the Spanish and German books' own. A
// name may open a longer word, as German writes the check
// ("Heimlichkeitswurf", "Wahrnehmungsprobe").
const SKILL_NAMES: Record<string, readonly string[]> = {
  acrobatics: ["acrobacias", "akrobatik"],
  animal_handling: ["trato con animales", "mit tieren umgehen", "umgang mit tieren"],
  arcana: ["arcanos", "arkane kunde"],
  athletics: ["atletismo", "athletik"],
  deception: ["engaño", "täuschen", "täuschung"],
  history: ["historia", "geschichte"],
  insight: ["perspicacia", "motiv erkennen"],
  intimidation: ["intimidación", "einschüchtern", "einschüchterung"],
  investigation: ["investigación", "nachforschungen"],
  medicine: ["medicina", "medizin", "heilkunde"],
  nature: ["naturaleza", "naturkunde", "natur"],
  perception: ["percepción", "wahrnehmung"],
  performance: ["interpretación", "auftreten"],
  persuasion: ["persuasión", "überzeugen"],
  religion: ["religión", "religion"],
  sleight_of_hand: ["juego de manos", "fingerfertigkeit"],
  stealth: ["sigilo", "heimlichkeit"],
  survival: ["supervivencia", "überlebenskunst", "überleben"],
};

// The abilities, in English, German, French and Spanish.
const ABILITY_NAMES = [
  ...["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"],
  ...["Stärke", "Geschicklichkeit", "Konstitution", "Intelligenz", "Weisheit"],
  ...["Force", "Dextérité", "Sagesse", "Charisme"],
  ...["Fuerza", "Destreza", "Constitución", "Inteligencia", "Sabiduría", "Carisma"],
];

// The English names a check goes by: every skill, and every ability.
const CHECK_NAMES = [...skillsJson.skills.map((skill) => skill.name), "Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"]
  .map(escape)
  .join("|");

// Every name a check goes by, in any of the four languages, longest first.
const ANY_NAME = [...new Set([...skillsJson.skills.flatMap((skill) => [skill.name, skill.fr, ...(SKILL_NAMES[skill.id] ?? [])]), ...ABILITY_NAMES].map((name) => textKey(name)))]
  .sort((a, b) => b.length - a.length)
  .map(escape)
  .join("|");

// A check named as one, which asks for it wherever it stands: "a Perception
// check", "a Dex save", "a skill check", "a saving throw"; French "jet de
// Discrétion", "test de Force"; Spanish "tirada de Sigilo", "prueba de
// Atletismo", "tirar Percepción"; German "Athletikprobe", "Athletik-Wurf",
// "Rettungswurf". The word after "jet de", "test de" or "prueba de" must be a
// skill, an ability or the dice ("jet de pierre", "prueba de eso" name none),
// and a German compound must open with one ("Vorwurf", "Mutprobe",
// "Steinwurf" do not). The verb forms "checks", "saves" and "rolls" name no
// check here: "His history checks out", "Medicine saves lives".
const NAMED_CHECK = new RegExp(
  [
    String.raw`(?<!\p{L})(?:${CHECK_NAMES}|str|dex|con|int|wis|cha|skill|ability)(?:\s*\((?:${CHECK_NAMES})\))?\s+(?:check|save|saving\s+throw|roll)(?!\p{L})`,
    String.raw`(?<!\p{L})saving\s+throws?(?!\p{L})`,
    String.raw`(?<!\p{L})(?:jets?|tests?)\s+d(?:e\s+|['’]\s*)(?:${ANY_NAME}|sauvegarde|compétence|caractéristique|dés)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:tiradas?|pruebas?)\s+de\s+(?:${ANY_NAME}|salvación|habilidad|característica|dados)(?!\p{L})`,
    String.raw`(?<!\p{L})tir(?:ar|o|amos)\s+(?:${ANY_NAME})(?!\p{L})`,
    String.raw`(?<!\p{L})(?:${ANY_NAME})s?[-\s]?(?:rettungs)?(?:wurf|würfe|proben?|check)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:rettungs|fertigkeits|attributs|würfel)(?:wurf|würfe|proben?)(?!\p{L})`,
  ].join("|"),
  "iu",
);

// A check marked the way a player writes it beside what their character
// does: the skill alone in brackets, with or without what rides it. A full
// campaign's players wrote "Is she keeping something from me? (Insight)",
// "(Stealth, with Guidance)", "(Athletics, Tobin helping)", "(Persuasion or
// Intimidation, to move the crowd)", "(thieves' tools and Perception)" and
// "Arcana, to finish the rite and bind the Tidefather." about a dozen times,
// and each was told with no roll (arc run 2026-12-26, F10, F13, F132, F154):
// NAMED_CHECK wants the word "check" and DICE_WORD a request to roll. The
// name must open the bracket (or follow "or" / "and" inside it) and be
// followed by its end, a comma, or what a check is made for, on or with:
// "(history of the bell)", "(the Persuasion can wait)" and "(perception is
// everything)" mark nothing. Out of a bracket the name must open the
// sentence and be all of it, or be followed by a comma and its purpose.
const AFTER_MARK = String.raw`(?:\s*[)\]},;:/.]|\s+(?:checks?|rolls?|or|and|to|on|by|with|vs\.?|against|dc)(?!\p{L}))`;
const MARKED_CHECK = new RegExp(
  [
    String.raw`[(\[]\s*(?:(?:an?|my|the)\s+)?(?:${ANY_NAME})(?!\p{L})${AFTER_MARK}`,
    String.raw`[(\[][^()\[\]]{0,40}?(?<!\p{L})(?:or|and)\s+(?:${ANY_NAME})(?!\p{L})${AFTER_MARK}`,
    String.raw`^[^\p{L}\p{N}]{0,3}(?:${ANY_NAME})(?!\p{L})\s*(?:[,:]\s*(?:to|for|with|on|by|vs\.?|against|dc|and\s+(?:if|when|once|then))(?!\p{L})|[.!]?\s*$)`,
  ].join("|"),
  "iu",
);

// A dice word, which asks for dice only in a sentence that asks to roll.
// English: "roll" with what is rolled or why after it ("roll for it", "roll
// to climb", "roll Stealth", "roll a d20"; "I roll under the table" and "I
// roll to the side" ask for nothing), and checks, saves or rolls in the
// plural ("Can we all make Stealth checks?"). German "würfeln", "Wurf", "eine
// Probe"; French "un jet" (not "jet de", which needs its skill) and "les
// dés"; Spanish "tirada", "los dados", and "tirar" alone or with "para"
// ("tirar para trepar"; "tirar de la cuerda" pulls, "tirar la antorcha"
// throws). An English "probe" alone asks for nothing.
const DICE_WORD = new RegExp(
  [
    String.raw`(?<!\p{L})roll(?:s|ing)?\s+(?:for(?!\s+cover(?!\p{L}))|to\s+(?!(?:the|a|an|my|his|her|their|its|one|safety|cover)(?!\p{L}))\p{L}|dice|the\s+dice|initiative|a?\s*d\d+|(?:a|an|my|his|her|their|its)\s+(?:${CHECK_NAMES}|check|save|die)(?!\p{L})|(?:${CHECK_NAMES})(?!\p{L}))`,
    String.raw`(?<!\p{L})(?:${CHECK_NAMES}|str|dex|con|int|wis|cha|skill|ability)(?:\s*\((?:${CHECK_NAMES})\))?\s+(?:checks|saves|rolls)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:würfel\p{L}*|würfle|wurf|(?:eine|die|der)\s+probe)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:jets?(?!\s+d(?:e(?!\p{L})|['’]))|dés)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:tiradas?|dados|tir(?:ar|o|amos)(?=\s+para(?!\p{L})|\s*(?:[?.!,]|$)))(?!\p{L})`,
  ].join("|"),
  "iu",
);

// What makes a sentence ask to roll: leave to ("Can I", "May I", "Let me"),
// a wish ("I'd like to", "I want to"), or the player rolling ("I roll",
// "Wren rolls", "Roll for it"); "kann ich", "darf ich", "ich möchte", "ich
// würfle", "dann würfle ich"; "je peux", "puis-je", "je lance"; "puedo",
// "quiero", "tiro".
const ASKS_TO = new RegExp(
  [
    String.raw`(?<!\p{L})(?:can|could|may|might)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:let\s+(?:me|us)|let['’]s)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:i|we)(?:(?:['’]d|\s+would)\s+(?:like|love)\s+to|\s+(?:want|wish|try|attempt)\s+to|['’]ll|\s+will)(?!\p{L})`,
    String.raw`(?<!\p{L})i['’]m\s+(?:going\s+to|gonna)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:(?:i|we)\s+(?:\p{L}+ly\s+)?roll|(?:i['’]m|i\s+am|we['’]re|we\s+are)\s+rolling|\p{L}+\s+rolls)(?!\p{L})`,
    String.raw`(?:^|[,;:]\s*)["“„«‘']?(?:please\s+)?roll(?:ing)?(?!\p{L})`,
    String.raw`(?<!\p{L})(?:kann|darf|könnte|dürfte|möchte|will|können|dürfen|könnten|dürften|möchten|wollen)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:ich\s+würf(?:le|el)|würf(?:le|el)\s+ich|wir\s+würfeln|würfeln\s+wir|lass\s+mich)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:je\s+peux|puis-je|on\s+peut|peut-on|je\s+pourrais|pourrais-je|je\s+voudrais|j['’]aimerais|je\s+veux|je\s+lance|je\s+fais|je\s+tente)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:puedo|podemos|podr[ií]a|quiero|queremos|quisiera|me\s+gustar[ií]a|tiro|tiramos|hago|intento)(?!\p{L})`,
  ].join("|"),
  "iu",
);

// A sentence that asks what the rules need, or what a check would be, asks
// the GM and requests nothing: "Do I have to roll for that?", "What would I
// need to roll?", "Would that be an Athletics check?", "How hard is the
// check?"; "Muss ich dafür würfeln?", "Was müsste ich würfeln?", "Wäre das
// eine Athletikprobe?"; "Faut-il faire un jet ?", "Est-ce que je dois ...?";
// "¿Tengo que tirar?", "¿Hay que hacer una tirada?". The GM says what it
// takes, and the player then chooses.
const RULES_QUESTION = new RegExp(
  [
    String.raw`(?<!\p{L})(?:do|would|will)\s+(?:i|we)\s+(?:have|need)\s+to(?!\p{L})`,
    String.raw`(?<!\p{L})(?:what|which)\s+(?:would|do|should|must|will)\s+(?:i|we)(?!\p{L})`,
    String.raw`(?<!\p{L})would\s+(?:that|it|this)\s+be(?!\p{L})`,
    String.raw`(?<!\p{L})how\s+(?:hard|difficult)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:muss\s+(?:ich|man)|müssen\s+wir|was\s+(?:müsste|muss|würde)\s+ich|wäre\s+(?:das|es)|wie\s+(?:schwer|schwierig))(?!\p{L})`,
    String.raw`(?<!\p{L})(?:faut-il|dois-je|est-ce\s+qu(?:e\s+je\s+dois|['’]il\s+faut))(?!\p{L})`,
    String.raw`(?<!\p{L})(?:tengo|tenemos|hay)\s+que(?!\p{L})`,
  ].join("|"),
  "iu",
);

// The sentences of a line that may ask for something: all but its questions
// about the rules.
function requestSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?。！？؟\n])\s*/)
    .map((part) => part.trim())
    .filter((part) => part && !RULES_QUESTION.test(part));
}

const SKILL_PATTERNS = skillsJson.skills.map((skill) => ({
  id: skill.id,
  pattern: new RegExp(`(?<!\\p{L})(?:${[skill.name, skill.fr, ...(SKILL_NAMES[skill.id] ?? [])].map((name) => escape(textKey(name))).join("|")})`, "u"),
}));

// The skills a line names, by id, in any of those languages.
function skillsNamed(text: string): Set<string> {
  const said = textKey(text);
  return new Set(SKILL_PATTERNS.filter((entry) => entry.pattern.test(said)).map((entry) => entry.id));
}

// The tables whose check words this module knows.
const KNOWN_LANGUAGES: ReadonlySet<string> = new Set(["english", "german", "french", "spanish"]);

const NAMES_CHECK = new RegExp(String.raw`(?<!\p{L})(?:${ANY_NAME}|initiative|iniciativa)`, "u");

// A roll named in the fewest words a GM uses: the bare word for a check or
// its dice ("Make a check.", "Roll!", "Mach eine Probe.", "Wirf!", "Fais un
// test.", "Tira."), dice by their notation ("a d20", "1W20"), and a
// difficulty by its letters ("DC 12", "SG 15", "DD 12", "CD 13"). NAMED_CHECK
// and DICE_WORD read a player's line, where "check" and "roll" alone ask for
// nothing; a GM's ask is often no more than that, and held to their lists
// "Make a check, DC 12." named no roll: the sentence stayed in the story and
// the player waited on a card that never came. Wide on purpose: a word too
// many here only keeps a roll the reader asked for, as before.
const ROLL_WORD = new RegExp(
  [
    String.raw`(?<![\p{L}\p{N}])(?:\d{0,2}[dw]\d{1,3}|(?:dc|sg|dd|cd)\s*\d{1,2})(?![\p{L}\p{N}])`,
    String.raw`(?<!\p{L})(?:checks?|saves?|rolls?|dice)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:proben?|prüfung(?:en)?|tests?|w[uü]rf\p{L}*|würf\p{L}*|wirf|werft)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:jets?|dés?|lance[zr]?|sauvegardes?)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:pruebas?|tiradas?|tira[dnr]?|salvaci[oó]n(?:es)?|dados?)(?!\p{L})`,
  ].join("|"),
  "iu",
);

// Whether the narrator's words that a reader took for a roll ask name a roll
// at all: a check, an ability, initiative or the dice. Play-test 2026-12-19:
// "Was möchte Sera tun?", closing a refusal, was read as a Perception check
// and rolled, and the refusal was told as its result. At a table in another
// language the reader's reading stands (true).
export function namesRoll(quote: string, language: string): boolean {
  if (!KNOWN_LANGUAGES.has(language)) {
    return true;
  }
  return NAMED_CHECK.test(quote) || DICE_WORD.test(quote) || ROLL_WORD.test(quote) || NAMES_CHECK.test(textKey(quote));
}

// Whether a line asks for dice outright: a sentence of it names a check as
// one, or asks to roll with a dice word in it.
const asksInSentence = (sentence: string) => NAMED_CHECK.test(sentence) || MARKED_CHECK.test(sentence) || (ASKS_TO.test(sentence) && DICE_WORD.test(sentence));

export function asksForDice(text: string): boolean {
  return requestSentences(text).some(asksInSentence);
}

// The part of a line that asks, for the note that quotes it: the whole line
// where it is short, else from the sentence before the one that asks. A
// player marks the check at the end of what their character does ("...Is
// she keeping something from me? (Insight)"), so the head of a long line
// held everything but the ask.
const QUOTE_MAX = 160;
function askingPart(line: string): string {
  const whole = line.trim();
  if (whole.length <= QUOTE_MAX) {
    return whole;
  }
  const sentences = whole.split(/(?<=[.!?。！？؟\n])\s*/).map((part) => part.trim()).filter(Boolean);
  const at = sentences.findIndex((sentence) => !RULES_QUESTION.test(sentence) && asksInSentence(sentence));
  const from = sentences.slice(Math.max(0, at - 1)).join(" ");
  return (from.length <= QUOTE_MAX ? from : sentences.slice(Math.max(0, at)).join(" ")).slice(0, QUOTE_MAX);
}

// Whether a line asks for the check a call would roll: it names that check's
// skill ("Can I use Acrobatics to cross?", "Kann ich auf Heimlichkeit
// würfeln?"), or asks for dice and names no other skill ("Could I roll to
// climb it?"). At a table that is a request, and the GM lets the player roll
// it. A question about a Perception check asks for no Athletics, "How do we
// get up there?" names no check and stays a question, and so does a question
// about the rules ("Would that be an Athletics check?").
export function asksForCheck(text: string, skill?: string): boolean {
  const asking = requestSentences(text).join("\n");
  const named = skillsNamed(asking);
  const id = textKey(skill ?? "").replace(/ /g, "_");
  return (id !== "" && named.has(id)) || (named.size === 0 && asksForDice(asking));
}

// Skills a GM picks among for one try: a check asked for by one of them is
// answered by a roll of another. Every other skill answers for itself alone.
const NEAR_SKILLS: ReadonlyArray<readonly string[]> = [
  ["athletics", "acrobatics"],
  ["stealth", "sleight_of_hand"],
  ["perception", "investigation"],
  ["arcana", "history", "nature", "religion", "medicine"],
  ["persuasion", "deception", "intimidation", "performance"],
  ["survival", "animal_handling", "nature"],
];
const answersSkill = (rolled: string | null, asked: string) => rolled === null || rolled === asked || NEAR_SKILLS.some((near) => near.includes(rolled) && near.includes(asked));

// What makes a part of an ask wait on the rest of it: "(Perception, then
// Sleight of Hand)", "(Perception, and Investigation if I get that far)".
const LATER = /(?<!\p{L})(?:then|dann|puis|ensuite|luego|después)(?!\p{L})/iu;
const WAITS = /(?<!\p{L})(?:if|once|when|unless|wenn|falls|sobald|si|quand|lorsque|cuando)(?!\p{L})/iu;
const EITHER = /(?<!\p{L})(?:or|oder|ou|o)(?!\p{L})/iu;
const BRACKETED = /[(\[]([^()\[\]]*)[)\]]/gu;

// The checks a line asks for by name, each as the skills any one of which
// answers it: "(Stealth and Athletics.)" asks for two, "(Stealth, or Survival
// for the water)" for one of either. Empty where it names none outright ("Can
// I roll for it?"): any roll answers that.
function checksOwed(line: string): string[][] {
  return requestSentences(line).filter(asksInSentence).flatMap((sentence) => {
    const marked = [...sentence.matchAll(BRACKETED)].filter((found) => MARKED_CHECK.test(found[0])).map((found) => found[1]);
    return (marked.length ? marked : [sentence]).flatMap((ask) => {
      const due = ask.split(LATER)[0];
      if (EITHER.test(due)) {
        const named = [...skillsNamed(due)];
        return named.length ? [named] : [];
      }
      return due.split(/[,;]|(?<!\p{L})(?:and|und|et|y)(?!\p{L})/iu).filter((part) => !WAITS.test(part)).flatMap((part) => [...skillsNamed(part)].map((skill) => [skill]));
    });
  });
}

// The tools whose call rolls or settles a check: once the turn made one, the
// model answered the ask, with the dice or with the engine's ruling against
// it (`refused`: a question that asks for no deed, a character who cannot
// act). A call the engine sent back as a mistake (`retry`: a skill it could
// not read) rolled nothing and ruled nothing: the model told the check in
// prose after one, and the mistaken call counted as the check made (audit
// 2026-12-06 A10).
export const CHECK_TOOLS: ReadonlySet<string> = new Set(["request_roll", "group_check", "check_notice", "social_check", "scene_check", "take_action", "npc_reaction"]);

// `skills`: the check still owed, by any one of these; left out where the ask
// names none.
export type AskedCheck = { characterId: string; name: string; quote: string; skills?: readonly string[] };

// A call of the turn as the asks are held against it. `rolledFor`: the party
// characters it rolls for, by id; null for a call that names nobody, which
// is made for the whole party (group_check and check_notice with no
// characterIds) or for nobody in particular (npc_reaction). `skill`: the one
// it names, where it names one.
export type CheckCall = { name: string; result: Record<string, unknown> | null; rolledFor?: readonly string[] | null; skill?: string | null };

// The checks the players asked for that nothing this turn rolled. Each ask
// is held to its own character: it is answered by a check roll the turn
// recorded for them (`rolledFor`, by character id), or by a check's tool
// called for them that the engine ran or ruled against. `asked`: each
// player's character with their own lines since the GM last spoke. `calls`:
// the turn's calls with the engine's answers, null for a call of the reply
// being read, which has not run yet.
//
// Before, any die the turn rolled and any check's tool called for anyone
// answered every ask at the table. Four players posted, Pip's Stealth was
// rolled, and Tobin's "(Insight)" and Ilvane's "(Arcana)" were told with no
// dice in the same reply (arc run 2026-12-26, F13). And each is held to the
// skill it names: "(Stealth and Athletics.)" was answered by the one, and a
// roll made for something else the hero did answered "(Perception.)" (epic run
// 2027-01-01, #6).
export function checksAskedUnrolled(
  asked: readonly { characterId: string; name: string; lines: readonly string[] }[],
  calls: readonly CheckCall[],
  rolledFor: ReadonlyArray<{ characterId: string; skill?: string | null }>,
): AskedCheck[] {
  return asked.flatMap((entry) => {
    const rolled = [
      ...rolledFor.filter((roll) => roll.characterId === entry.characterId).map((roll) => roll.skill ?? null),
      ...calls.filter((call) => CHECK_TOOLS.has(call.name) && call.result?.retry !== true && (!call.rolledFor || call.rolledFor.includes(entry.characterId))).map((call) => call.skill ?? null),
    ];
    for (const line of entry.lines.filter(asksForDice)) {
      const ask = { characterId: entry.characterId, name: entry.name, quote: askingPart(line) };
      const named = checksOwed(line);
      const owed = named.find((skills) => !rolled.some((skill) => skills.some((one) => answersSkill(skill, one))));
      if (owed) {
        return [{ ...ask, skills: owed }];
      }
      if (!named.length && !rolled.length) {
        return [ask];
      }
    }
    return [];
  });
}

// The rolls the server makes itself for checks asked and still unrolled, when
// no call with tools is left for the model to make them in (audit 2026-12-06
// A6): one for each ask whose line names exactly one skill. An ask that names
// none ("Can I roll for it?") or several is the GM's to read, and rolls
// nothing here.
export function askedCheckRolls(asked: readonly AskedCheck[]): { characterId: string; skill: string }[] {
  return asked.flatMap((entry) => {
    const named = entry.skills ?? [...skillsNamed(entry.quote)];
    return named.length === 1 ? [{ characterId: entry.characterId, skill: named[0] }] : [];
  });
}

// Sent once a turn when the reply told a check a player asked for with no
// roll. It leaves the ruling to the model: a check whose outcome is certain
// is narrated, as a table's GM would say so.
export function askedCheckPrompt(asked: readonly AskedCheck[]): string {
  const who = asked.map((entry) => `${entry.name} ("${entry.quote}", characterId=${entry.characterId})`).join(" and ");
  return `[System] ${who} asked for a check, and nothing this turn rolled it, so what your reply told of it has not happened. Call request_roll for it now (group_check when several try it together; petName with its owner's characterId for a familiar's or beast companion's check), then narrate from the result. If you must first ask the player what exactly they try, ask it and stop; only if no roll could change the outcome, narrate that plainly instead.`;
}

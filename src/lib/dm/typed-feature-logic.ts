// A limited class feature the player used in plain words, with no card from
// the Hand: "I use Divine Sense to read the hall." A card is spent by the
// engine before the narrator is asked (turn-cards.ts directCards); the typed
// line was left to the model, which told what the sense felt and spent
// nothing (arc run 2026-12-28). The words and the sheet's own counter say
// everything the call needs, so the server makes it, as it does for the card.
//
// Only a plain use counts, and a doubt leaves the line to the model as before:
// a question, a condition, a refusal, words said aloud, someone else's use and
// a feature aimed at a creature the line names are all left alone.
//
// Pure: the line, the counters and their names in, the counter out.
import { containsPhrase, namesPattern } from "@/lib/language/text-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import type { ResourceDef } from "@/lib/srd/class-resources";
import { declaringWords } from "@/lib/dm/player-word-logic";
import { saysName } from "@/lib/dm/slotless-cast-logic";

// A counter a bare use_resource carries out whole: used on the character's own
// turn, with no option to pick, no amount and no creature to name.
const WHOLE_EFFECTS = new Set(["narrative", "heal_self", "temp_hp", "condition", "buff"]);

export function wholeUse(def: ResourceDef): boolean {
  return (
    !def.passive &&
    !def.options &&
    // A free casting's counter (match: []) is spent by the spell's own tool.
    def.match.length > 0 &&
    (def.action === "action" || def.action === "bonus" || def.action === "none") &&
    WHOLE_EFFECTS.has(def.effect.kind) &&
    !(def.effect.kind === "buff" && (def.effect.target !== "self" || Boolean(def.effect.variants?.length)))
  );
}

// The features that read a place, so "on the chapel" after the name is where
// the character looks and not a creature the call would have to name.
const SENSES = new Set(["divine_sense", "sub_eyes_of_the_grave", "sub_magic_awareness", "sub_detect_portal"]);

// What the name stands as while its sentence is read: a word no language has.
const NAMED = "xfeaturex";
const QUOTED = /["“”«»„][^"“”«»„]*["“”«»„]?/g;
const SENTENCE = /[^.!?\n]+[.!?]*/g;

const USES = "use|invoke|activate|trigger|expend|spend|open|enter|call (?:up)?on|draw (?:up)?on|go into|fly into";
const USES_THIRD = "uses|invokes|activates|triggers|expends|spends|opens|enters|calls (?:up)?on|draws (?:up)?on|goes into|flies into";
const USING = "using|invoking|activating|calling (?:up)?on|drawing (?:up)?on";
// What may stand between "I" and the verb, and still be the use itself.
const LEADS =
  "(?:(?:['’]ll|['’]m going to|['’]d like to|['’]m|will|am going to|am|want to|would like to|try to|decide to|have to|now|then|also|quickly|quietly|silently|immediately|first|just|simply|briefly|once more|again)\\s*)*";
const DETERMINER = "(?:(?:my|the|a|an|his|her|their|its|another|one use of|a use of|a charge of|the power of)\\s+){0,2}";
// A sentence with one of these says when, whether or who, not that it is done
// now: "Next turn I use Second Wind" spent it a round early.
const UNSETTLED =
  /\b(?:if|when|whenever|unless|until|before|after|once (?:i|we|he|she|they|the)|should|could|can|can['’]t|might|may|maybe|perhaps|ask|asks|asking|tell|tells|telling|suggest|remind|remember|consider|considering|think|thinking|wonder|wondering|hope|wish|hold off|ready to|prepare to|prepared to|about to|as soon as|next (?:turn|round|time)|(?:each|every) time|later|tomorrow|how|whether|or)\b/i;
const AIMED = new RegExp(`${NAMED}\\s+(?:on|onto|upon|at|against)\\s+(?!(?:me|myself|himself|herself|themselves)\\b)`, "i");

function englishUse(sentence: string, own: readonly string[], sense: boolean): boolean {
  if (UNSETTLED.test(sentence) || (!sense && AIMED.test(sentence))) {
    return false;
  }
  const named = `\\s+${DETERMINER}${NAMED}\\b`;
  const forms = [
    // "I use …", "I'll use …", "I would like to use …".
    new RegExp(`\\bi\\b\\s*${LEADS}(?:${USES})${named}`, "i"),
    // "Using …, I look around", "Use …" as an order to one's own character.
    new RegExp(`^\\s*(?:${USES}|${USING})${named}`, "i"),
  ];
  if (forms.some((form) => form.test(sentence))) {
    return true;
  }
  // "I kneel and use …", "I close my eyes, using …".
  const mine = /\bi\b/i.test(sentence);
  if (mine && new RegExp(`(?:\\band|\\bthen|,)\\s+${LEADS}(?:${USES}|${USING})${named}`, "i").test(sentence)) {
    return true;
  }
  // "Ode uses …", by Ode's own player.
  return own.some((name) => containsPhrase(sentence, name)) && new RegExp(`\\b(?:${USES_THIRD}|${USING})${named}`, "i").test(sentence);
}

// The languages with a first person of their own verb read here. In any other
// a typed use stays the model's, as it was.
const SPOKEN: Partial<Record<TableLanguage, { uses: string; unsettled: string }>> = {
  dutch: { uses: "gebruik|activeer|roep", unsettled: "als|wanneer|voordat|nadat|zodra|kan|zou|misschien|of|volgende|straks|later|morgen" },
  french: { uses: "utilise|active|invoque|emploie|déclenche", unsettled: "si|quand|lorsque|avant|après|peux|pourrais|devrais|peut-être|ou|prochaine?|plus tard|demain|dès que|chaque fois" },
  german: { uses: "nutze|benutze|verwende|aktiviere|setze|rufe", unsettled: "wenn|falls|bevor|nachdem|sobald|kann|könnte|sollte|würde|vielleicht|oder|nächste[nrs]?|später|morgen|jedes mal" },
  italian: { uses: "uso|utilizzo|attivo|invoco|impiego", unsettled: "se|quando|prima|dopo|posso|potrei|dovrei|forse|o|prossim[oa]|più tardi|domani|appena" },
  portuguese: { uses: "uso|utilizo|ativo|invoco", unsettled: "se|quando|antes|depois|posso|poderia|deveria|talvez|ou|próxim[oa]|mais tarde|amanhã|assim que" },
  russian: { uses: "использую|применяю|активирую|призываю", unsettled: "если|когда|прежде|после|могу|мог|могла|стоит|может|или|следующ\\p{L}*|позже|потом|завтра" },
  spanish: { uses: "uso|utilizo|activo|invoco|empleo", unsettled: "si|cuando|antes|después|puedo|podría|debería|quizás?|o|próxim[oa]|más tarde|luego|mañana|en cuanto" },
};
const whole = (source: string) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${source})(?![\\p{L}\\p{M}\\p{N}])`, "iu");

// Whether a sentence says when, whether or who, and not that it is done now:
// "If he comes at me I use Wild Shape".
export function unsettled(sentence: string, language: TableLanguage): boolean {
  const words = SPOKEN[language];
  return language === "english" ? UNSETTLED.test(sentence) : Boolean(words) && whole(words!.unsettled).test(sentence);
}

export type TypedCounter = { def: ResourceDef; names: readonly string[] };

// The one counter the line plainly spends, or null. Two features in one line
// are the model's to order.
export function typedFeature(line: string, counters: readonly TypedCounter[], own: readonly string[], language: TableLanguage): string | null {
  const plain = line.replace(QUOTED, " ");
  const used = counters.filter(({ def, names }) =>
    (plain.match(SENTENCE) ?? []).some((sentence) => {
      if (/[?？]/.test(sentence)) {
        return false;
      }
      if (language === "english") {
        const told = sentence.replace(namesPattern(names, "giu"), NAMED);
        return told !== sentence && englishUse(declaringWords([told], language), own, SENSES.has(def.id));
      }
      const words = SPOKEN[language];
      const left = declaringWords([sentence], language);
      return Boolean(words) && names.some((name) => saysName(left, name, language)) && whole(words!.uses).test(left) && !whole(words!.unsettled).test(left);
    }),
  );
  return used.length === 1 ? used[0].def.id : null;
}

// Whether a call spends again what the engine already spent for the player's
// own words or card this turn: the same feature of the same character, the
// same option, at the same creature.
type Spend = { characterId?: unknown; counter: string | null; variant?: unknown; target?: unknown };
export function sameSpend(a: Spend, b: Spend): boolean {
  const same = (left: unknown, right: unknown) => (left ?? null) === (right ?? null);
  return Boolean(a.counter) && a.counter === b.counter && a.characterId === b.characterId && same(a.variant, b.variant) && same(a.target, b.target);
}

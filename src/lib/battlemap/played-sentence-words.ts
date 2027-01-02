// The sentence a played card posts in the chat, in the reader's language.
//
// The Hand writes it in English (hand-play.ts composeSentence) because the
// engine and the narrator read it, and it is stored that way for good. Only
// what is shown changes, here: the words around the names go through the
// catalog, with the same keys as the aim bar's own preview
// (composeDisplaySentence), and the names through the name tables.
//
// A line a player typed must never be touched. So this reads a message only
// when it carries the card that wrote it (CampaignMessage.intent, which the
// message box never sends), and only when the whole line is the one that card
// writes: its spell, its item and its target are taken from the card and have
// to stand where the card puts them. Anything else is null, and the line is
// shown as it was stored.
import { chipName } from "@/lib/battlemap/hand-display";
import { contentName } from "@/lib/content/names";
import type { MessageIntent } from "@/lib/dm/intent-logic";
import { READIED_WORDS } from "@/lib/dm/readied-kinds";
import { hasMessage } from "@/lib/i18n/translate";
import { pluralOf, translate, type Locale } from "@/lib/messages-logic";
import { resourceName } from "@/lib/srd/class-resources";
import { resourceDisplayName } from "@/lib/srd/class-resources-fr";

type T = (key: string, vars?: Record<string, string | number>) => string;
type Share = { id: string; name?: string; count: number };

// The creatures sharing one casting: "Goblin 1 (2 darts) and Goblin 2 (1 dart)",
// or "Kara, Rook and Sefa" with no unit. English with the English `t`.
export function shareWords(list: Share[], unit: string | null, t: T): string {
  const tp = pluralOf(t);
  const held = (count: number) =>
    unit === "dart" ? tp("{count} dart", "{count} darts", { count }) : unit === "ray" ? tp("{count} ray", "{count} rays", { count }) : unit === "strike" ? tp("{count} strike", "{count} strikes", { count }) : tp("{count} beam", "{count} beams", { count });
  const names = list.map((share) => (unit ? `${share.name ?? share.id} (${held(share.count)})` : share.name ?? share.id));
  return names.length > 1 ? t("{head} and {tail}", { head: names.slice(0, -1).join(", "), tail: names.at(-1) ?? "" }) : names[0] ?? "";
}

const enT: T = (key, vars) => translate("en", key, vars);

// What the card calls its targets in English, beside what the reader calls
// them. Several shapes, since the message does not say which unit was shared.
function targetWords(intent: MessageIntent, t: T): Array<[english: string, shown: string]> {
  const out: Array<[string, string]> = [];
  const shares = intent.shares ?? [];
  if (shares.length) for (const unit of [null, "dart", "ray", "beam", "strike"]) out.push([shareWords(shares, unit, enT), shareWords(shares, unit, t)]);
  if (intent.targetKind === "self") out.push(["myself", t("myself")]);
  else if (intent.targetName) out.push([intent.targetName, intent.targetName]);
  return out;
}

// Takes " at X" (or "on", "for") off the front of `text` when X is the card's
// own target; what follows comes back as `rest`.
function takeTarget(text: string, words: readonly ("at" | "on" | "for")[], intent: MessageIntent, t: T): { shown: string; rest: string } {
  for (const word of words) {
    for (const [english, shown] of targetWords(intent, t)) {
      const lead = ` ${word} ${english}`;
      if (text.startsWith(lead) && !/^[\p{L}\p{N}]/u.test(text.slice(lead.length))) return { shown: ` ${t(`${word} {who}`, { who: shown })}`, rest: text.slice(lead.length) };
    }
  }
  return { shown: "", rest: text };
}

// Takes a " (…)" off the front of `text`, brackets inside it included.
function takeBrackets(text: string): { inside: string | null; rest: string } {
  if (!text.startsWith(" (")) return { inside: null, rest: text };
  let depth = 0;
  for (let i = 1; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    if (text[i] === ")") depth -= 1;
    if (depth === 0) return { inside: text.slice(2, i), rest: text.slice(i + 1) };
  }
  return { inside: null, rest: text };
}

const wordIn = (t: T, locale: Locale, word: string) => (hasMessage(locale, word) ? t(word) : word);

// The pick in brackets: the creatures a summoning calls, or a form's own label.
function pickedWords(t: T, locale: Locale, inside: string, intent: MessageIntent): string {
  const creature = (name: string) => contentName("monsters", name, locale);
  if (intent.mix) {
    const parts = intent.mix.map((entry) => `${entry.count} ${creature(entry.variant)}`);
    return parts.length > 1 ? t("{head} and {tail}", { head: parts.slice(0, -1).join(", "), tail: parts.at(-1) ?? "" }) : parts[0];
  }
  const many = /^(.+), (\d+) of them$/.exec(inside);
  if (many) return t("{label}, {count} of them", { label: creature(many[1]), count: many[2] });
  return intent.card === "spell" && intent.variant ? creature(inside) : wordIn(t, locale, inside);
}

// The squares picked on the board (hand-area.ts pickWords), as `text` whole.
function laidWords(t: T, text: string): string | null {
  if (text === "around me" || text === "centred on you") return t(text);
  const square = String.raw`(\(-?\d+,-?\d+\))`;
  const wall = new RegExp(`^from ${square} toward ${square}$`).exec(text);
  if (wall) return t("from {at} toward {toward}", { at: wall[1], toward: wall[2] });
  const one = new RegExp(`^(toward|from|to|centred on) ${square}$`).exec(text);
  return one ? t(`${one[1]} {square}`, { square: one[2] }) : null;
}

const slotWords = (t: T, level: string | undefined) => (level ? ` ${t("using a level {level} slot", { level })}` : "");

function spellSentence(t: T, locale: Locale, raw: string, intent: MessageIntent): string | null {
  const name = intent.spell;
  if (!name) return null;
  const spell = contentName("spells", name, locale);
  // The summoning door's two halves of a long casting (hand-summon.ts).
  const begin = `I begin casting ${name}`;
  if (raw.startsWith(begin)) {
    const slot = /^(?: using a level (\d+) slot)?\.$/.exec(raw.slice(begin.length));
    return slot ? t("I begin casting {spell}{slot}.", { spell, slot: slotWords(t, slot[1]) }) : null;
  }
  const finish = `I finish casting ${name}`;
  if (raw.startsWith(finish)) {
    const made = takeBrackets(raw.slice(finish.length));
    return made.rest === "." ? t("I finish casting {spell}{picked}.", { spell, picked: made.inside ? ` (${pickedWords(t, locale, made.inside, intent)})` : "" }) : null;
  }
  const lead = `I cast ${name}`;
  if (!raw.startsWith(lead)) return null;
  let rest = raw.slice(lead.length);
  // Divine Smite riding on the spell's own strike closes the line.
  let smite = "";
  const riding = /\. If it hits, I use Divine Smite(?: with a level (\d+) slot)?\.$/.exec(rest);
  if (riding) {
    smite = ` ${riding[1] ? t("If it hits, I use Divine Smite with a level {level} slot.", { level: riding[1] }) : t("If it hits, I use Divine Smite.")}`;
    rest = rest.slice(0, riding.index + 1);
  }
  let ring = "";
  if (intent.item && rest.startsWith(` from my ${intent.item}`)) {
    ring = ` ${t("from my {item}", { item: contentName("items", intent.item, locale) })}`;
    rest = rest.slice(` from my ${intent.item}`.length);
  }
  const pick = takeBrackets(rest);
  const target = takeTarget(pick.rest, ["at", "on"], intent, t);
  const tail = /^(?: (.+?))??( as a bonus action| as a reaction)?(?: using a level (\d+) slot)?( as a ritual)?\.$/.exec(target.rest);
  if (!tail) return null;
  const laid = tail[1] ? laidWords(t, tail[1]) : "";
  if (laid === null) return null;
  return (
    t("I cast {spell}{ring}{picked}{where}{laid}{how}{slot}.", {
      spell,
      ring,
      picked: pick.inside ? ` (${pickedWords(t, locale, pick.inside, intent)})` : "",
      where: target.shown,
      laid: laid ? ` ${laid}` : "",
      how: tail[2] ? ` ${t(tail[2].trim())}` : tail[4] ? ` ${t("as a ritual")}` : "",
      slot: slotWords(t, tail[3]),
    }) + smite
  );
}

function reactionSentence(t: T, locale: Locale, raw: string, intent: MessageIntent): string | null {
  if (intent.spell) {
    const lead = `I cast ${intent.spell}${intent.item ? ` from my ${intent.item}` : ""}`;
    if (!raw.startsWith(lead)) return null;
    const target = takeTarget(raw.slice(lead.length), ["at", "for"], intent, t);
    const tail = /^ as a reaction(?: using a level (\d+) slot)?\.$/.exec(target.rest);
    if (!tail) return null;
    const spell = contentName("spells", intent.spell, locale);
    return intent.item
      ? t("I cast {spell} from my {item}{at} as a reaction.", { spell, item: contentName("items", intent.item, locale), at: target.shown })
      : t("I cast {spell}{at} as a reaction{slot}.", { spell, at: target.shown, slot: slotWords(t, tail[1]) });
  }
  const lead = `I use ${intent.feature}`;
  if (!intent.feature || !raw.startsWith(lead)) return null;
  const target = takeTarget(raw.slice(lead.length), ["at", "for"], intent, t);
  return target.rest === " as my reaction." ? t("I use {feature}{at} as my reaction.", { feature: chipName(intent.feature, locale), at: target.shown }) : null;
}

// A feature card's name as its face shows it: the pool it spends when the
// card is named after it, else the feature's own name.
function featureWord(t: T, locale: Locale, name: string, resourceId: string | undefined): string {
  if (resourceId && resourceName(resourceId) === name) return resourceDisplayName(resourceId, locale) ?? name;
  const chip = chipName(name, locale);
  if (chip !== name) return chip;
  return hasMessage(locale, name, "table.hand.action") ? t(name, { context: "table.hand.action" }) : wordIn(t, locale, name);
}

// The feature and who it lands on, out of "Lay on Hands (Cure) on Bram":
// the target is the card's own and stands last, the pick in brackets before it.
function featureNamed(t: T, locale: Locale, text: string, intent: MessageIntent): { named: string; where: string } {
  let named = text;
  let where = "";
  for (const [english, shown] of intent.targetKind === "self" && !intent.shares?.length ? [] : targetWords(intent, t)) {
    if (!named.endsWith(` on ${english}`)) continue;
    named = named.slice(0, -` on ${english}`.length);
    where = ` ${t("on {who}", { who: shown })}`;
    break;
  }
  const bracket = named.indexOf(" (");
  const pick = bracket > 0 ? takeBrackets(named.slice(bracket)) : null;
  const picked = pick?.inside && !pick.rest ? pick.inside : null;
  const name = picked ? named.slice(0, bracket) : named;
  return { named: `${featureWord(t, locale, name, intent.resourceId)}${picked ? ` (${pickedWords(t, locale, picked, intent)})` : ""}`, where };
}

function featureSentence(t: T, locale: Locale, raw: string, intent: MessageIntent): string | null {
  // A pool spent by amount from the folded hand (hand-out-of-fight-logic.ts
  // attachedSentence): the number is the card's own, so the line is read
  // only when it closes with that number. A number the player typed into a
  // fight card's sentence is their words, and is left as stored.
  if (intent.amount) {
    const close = new RegExp(`^I use (.+) for ${intent.amount} ([^.]+)\\.$`).exec(raw);
    if (!close) return null;
    const spent = featureNamed(t, locale, close[1], intent);
    return t("I use {named}{where} for {amount} {unit}.", { ...spent, amount: intent.amount, unit: wordIn(t, locale, close[2]) });
  }
  // The Open Hand rider chosen for a flurry closes the line.
  const rider = / If it hits, Open Hand Technique [^.]+\.$/.exec(raw)?.[0] ?? "";
  const whole = /^I use (.+?)( as a bonus action)?\.$/.exec(raw.slice(0, raw.length - rider.length));
  if (!whole) return null;
  const { named, where } = featureNamed(t, locale, whole[1], intent);
  return t("I use {named}{where}{how}.", {
    named,
    where,
    how: whole[2] ? ` ${t("as a bonus action")}` : "",
  }) + (rider ? ` ${t(rider.trim())}` : "");
}

function gearSentence(t: T, locale: Locale, raw: string, intent: MessageIntent): string | null {
  const who = intent.targetKind === "self" ? "" : intent.targetName ?? "";
  const item = (name: string) => (name === "it" ? t("it") : contentName("items", name, locale));
  const between = (head: string, tail: string) => (raw.startsWith(head) && raw.endsWith(tail) && raw.length > head.length + tail.length ? raw.slice(head.length, raw.length - tail.length) : null);
  if (intent.action === "hand") {
    const given = between("I hand my ", ` to ${who || "my ally"}.`);
    return given ? t("I hand my {item} to {who}.", { item: item(given), who: who || t("my ally") }) : null;
  }
  if (intent.action !== "use") return null;
  const poured = who ? between(`I give ${who} my `, " to drink.") : null;
  if (poured) return t("I give {who} my {item} to drink.", { who, item: item(poured) });
  const spoken = between("I speak the command word of my ", ".");
  if (spoken) return t("I speak the command word of my {item}.", { item: item(spoken) });
  const drunk = between("I drink my ", ".");
  if (drunk) return t("I drink my {item}.", { item: item(drunk) });
  const usedOn = who ? between("I use my ", ` on ${who}.`) : null;
  if (usedOn) return t("I use my {item} on {who}.", { who, item: item(usedOn) });
  const used = between("I use my ", ".");
  return used ? t("I use my {item}.", { item: item(used) }) : null;
}

function basicSentence(t: T, locale: Locale, raw: string, intent: MessageIntent): string | null {
  if (intent.action === "escape") {
    const hold = /^I try to break free of (.+)\.$/.exec(raw);
    return hold ? t("I try to break free of {spell}.", { spell: contentName("spells", hold[1], locale) }) : null;
  }
  if (intent.action === "ready" && intent.trigger) {
    // The trigger is the player's own words: kept as they wrote it.
    const trigger = intent.trigger.replace(/\.$/, "");
    const held = intent.readyAction ? READIED_WORDS[intent.readyAction] : intent.readySpell ?? "an attack";
    if (raw !== `I ready ${held} for when ${trigger}.`) return null;
    return t("I ready {held} for when {trigger}.", { held: intent.readySpell && !intent.readyAction ? contentName("spells", held, locale) : t(held), trigger });
  }
  if (intent.action === "grapple" || intent.action === "shove") {
    const who = intent.targetName ?? "the nearest enemy";
    const lead = intent.action === "grapple" ? `I try to grapple ${who}` : `I shove ${who}`;
    if (!raw.startsWith(lead)) return null;
    const tail = /^(?: as a bonus action \((.+)\))?\.$/.exec(raw.slice(lead.length));
    if (!tail) return null;
    const shown = intent.targetName ?? t("the nearest enemy");
    if (!tail[1]) return intent.action === "grapple" ? t("I try to grapple {who}.", { who: shown }) : t("I shove {who}.", { who: shown });
    const bonus = ` ${t("as a bonus action ({route})", { route: wordIn(t, locale, tail[1]) }).trim()}`;
    return intent.action === "grapple" ? t("I try to grapple {who}{bonus}.", { who: shown, bonus }) : t("I shove {who}{bonus}.", { who: shown, bonus });
  }
  return null;
}

// The line in the reader's language, or null when it is not one a card
// writes. The attack, the plain basic actions and the gear drawn or stowed
// are read by the chat itself (MessageParts.tsx translatePlayerAction), which
// knew them before the message carried its card.
export function playedSentenceWords(t: T, locale: Locale, content: string, intent: MessageIntent | null | undefined): string | null {
  if (locale === "en" || !intent) return null;
  const raw = content.trim();
  switch (intent.card) {
    case "spell":
      return spellSentence(t, locale, raw, intent);
    case "reaction":
      return reactionSentence(t, locale, raw, intent);
    case "feature":
      return featureSentence(t, locale, raw, intent);
    case "rider":
      return intent.rider && raw === `I use ${intent.rider} on my next hit.` ? t("I use {rider} on my next hit.", { rider: chipName(intent.rider, locale) }) : null;
    case "gear":
      return gearSentence(t, locale, raw, intent);
    case "basic":
      return basicSentence(t, locale, raw, intent);
    default:
      return null;
  }
}

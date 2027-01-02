// The milestones of a character's chronicle, in the reader's language (issue
// #1499): the Log tab at the table (EventLog.tsx) and "Story so far" on the
// character's page (SheetSections.tsx). The engine keeps them in English,
// since the model reads them back when it closes a chapter. It writes its own
// milestones there too, in whatever words it likes, and those stay as written:
// a sentence is read here only where the engine's words leave no doubt.
//
// scripts/test-chronicle-lines.mjs checks each sentence against its producer.
import { contentName } from "@/lib/content/names";
import { compileLine, readLine, type EngineLine } from "@/lib/i18n/line-patterns";
import { auditReasonWords, type LineT } from "@/lib/i18n/line-readers";
import type { Locale } from "@/lib/i18n/translate";
import { coinLabel } from "@/lib/srd/currency";

// Someone's name: not a common noun the model opened its own sentence with
// ("The old duke"), and never past the end of a sentence or a colon ("St. Ivo"
// is still a name).
const NAME = "(?!(?:The )?\\p{Ll})(?:(?!(?<!(?<!\\p{L})\\p{Lu}\\p{L}?)\\. |: )[^\\n])+?";
// A thing from a pack, by its name and its count. "Acquired the deed to the
// tavern." is the model's sentence, not an item's name.
const ITEM = "(?!(?:the|a|an|his|her|their|its|some) )[^\\n]+?";
// A spell opens on a capital: "Learned the spell of binding." is the model's.
const SPELL = "(?!\\p{Ll})[^\\n]+?";
const PRICE = "\\d+ (?:gp|sp|cp)(?: \\d+ (?:sp|cp))*";
// One side of a trade: the engine ends that line without a full stop, which
// tells it from a sentence of the model's.
const SIDE = "[^\\n]*?[^\\n.!?]";
// Whom a trade is with: an item of it may hold either word ("Ticket to
// Saltmere"), so the name ends the search for them.
const PARTNER = "(?!(?:The )?\\p{Ll})(?:(?! to | for |: )[^\\n])+?";
const FREE = "[^]+";
const SHAPES = { level: "\\d+", item: ITEM, price: PRICE, spell: SPELL, shop: "[^\\n]+?", partner: PARTNER, give: SIDE, want: SIDE, put: SIDE, took: SIDE, things: SIDE, cause: FREE, reason: FREE, note: FREE };

// How a companion went, as the party saw it (departure-logic.ts departureHow,
// departure.ts, turncoat.ts): the chat's own sentences for it.
const WENT = [
  "walked out on the party",
  "broke off from the fight and fled the field",
  "slipped away in the night",
  "slipped away while the party was split up",
  "slipped away",
  "left to report the party to {faction}",
  "left to report the party",
  "turned on the party and left to raise a force against them",
  "turned on the party in the night, and left to return with help",
  "turned on the party at its weakest, and left to return with help",
  "was sent away by the party",
  "fell fighting the party",
  "fought the party and got away",
  "crawled away in the night, beaten",
];

// A step in a romance (relationship-subject.ts), written without a full stop.
// The storyteller may add what happened after a colon: {note}, which follows
// the sentence as it was written.
const STEPS = [
  "{name} and {other} felt something unspoken pass between them",
  "{name} and {other} began openly courting",
  "{name} and {other} became partners",
  "{name} and {other} were betrothed",
  "{name} and {other} were married",
  "{name} and {other} grew closer",
];

export const CHRONICLE_SENTENCES: readonly EngineLine[] = [
  "{name} travels with the party as an ally the GM plays.",
  "{name} reached level {level}.",
  "Reached enough experience for level {level}.",
  "Came back to a party that had reached level {level}, with the experience for it.",
  { says: "{name} joined the party as an AI companion (party).", shows: "{name} joined the party as an AI companion." },
  { says: "{name} joined the party as an AI companion (guest).", shows: "{name} joined the party as a temporary ally." },
  "{name} came back to the party.",
  "{name} left the party.",
  "{name} left the party: their player left the table.",
  { says: "{name} left the party: the party lead sent them on their way", shows: "{name} left the party: the party lead sent them on their way." },
  { says: "{name} left the party: the fight ended", shows: "{name} was a temporary ally and leaves the party now that the fight is over." },
  ...WENT.map((how) => ({ says: `{name} left the party: ${how.charAt(0).toUpperCase()}${how.slice(1)}`, shows: `{name} ${how}.` })),
  "{name} left the party: {reason}",
  "Died: killed outright by massive damage.",
  "Died: killed outright.",
  "Died: wounds suffered while dying.",
  "Died: failed death saving throws.",
  "Died: failed death saving throws, held off until their rage ended.",
  "Died: exhaustion.",
  "Died: the doom upon them.",
  "Died: {cause}.",
  "Acquired {item}.",
  "Identified {item}.",
  "Learned the cantrip {spell}.",
  "Learned the spell {spell}.",
  "Copied {spell} into the spellbook.",
  "Bought {item} for {price}.",
  "Bought {item} for {price} at {shop}.",
  "Sold {item} for {price} at {shop}.",
  "{name} puts {put} in the party stash and takes {took}.",
  "{name} puts {things} in the party stash.",
  "{name} takes {things} from the party stash.",
  // One side of a trade may be nothing, which is a gift.
  { says: "{name} offers {give} to {partner} for nothing", shows: "{name} gives {give} to {partner}" },
  { says: "{name} offers nothing to {partner} for {want}", shows: "{partner} gives {want} to {name}" },
  "{name} offers {give} to {partner} for {want}",
  ...STEPS.flatMap((step) => [
    { says: step, shows: `${step}.` },
    { says: `${step}: {note}`, shows: `${step}.` },
  ]),
  ...[
    "{other} betrayed {name}",
    "{name} and {other} fell out for good",
    "{name} and {other} ended their romance",
    "{name} and {other} were broken apart by a betrayal",
    "{other}, who mattered to {name}, died",
    "{name} and {other} parted ways on good terms",
    "{other}'s warmth toward {name} was an act all along",
  ].map((step) => ({ says: step, shows: `${step}.` })),
];

const SENTENCES = CHRONICLE_SENTENCES.map((line) => compileLine(line, SHAPES, NAME));

// What an unknown thing turned out to be: read only when the rules know the
// item, since "The stranger turned out to be her brother." has the same shape.
const REVEALED = "{from} turned out to be {item}.";
const REVEAL = compileLine(REVEALED, { from: "[^\\n]+?", item: ITEM });

// "Rope x2, Torch, 5 gp 3 sp", each thing in the reader's words. An item's
// name may hold a comma itself, so the longest run the tables know is one.
function things(list: string, locale: Locale): string {
  const parts = list.split(", ");
  const out: string[] = [];
  for (let at = 0; at < parts.length; ) {
    let end = parts.length;
    let words = "";
    for (; end > at; end -= 1) {
      words = thing(parts.slice(at, end).join(", "), locale);
      if (words !== parts.slice(at, end).join(", ")) break;
    }
    if (end === at) end = at + 1;
    out.push(words);
    at = end;
  }
  return out.join(", ");
}

const PRICED = new RegExp(`^${PRICE}$`, "u");

function thing(words: string, locale: Locale): string {
  if (PRICED.test(words)) return words.replace(/[a-z]+/g, (code) => coinLabel(code as "gp", locale));
  const [, name, count] = /^(.+?)( x\d+)?$/u.exec(words) ?? [];
  return name ? `${contentName("items", name, locale)}${count ?? ""}` : words;
}

function shown(slot: string, value: string, t: LineT, locale: Locale): string {
  if (slot === "spell") return contentName("spells", value, locale);
  // A death's cause is a spell, or the reason its last blow left in the log.
  if (slot === "cause") {
    const spell = contentName("spells", value, locale);
    return spell === value ? auditReasonWords(t, value) : spell;
  }
  if (["item", "price", "give", "want", "put", "took", "things"].includes(slot)) return things(value, locale);
  return value;
}

export function chronicleLine(t: LineT, summary: string): string {
  const { locale } = t;
  if (!locale || locale === "en") return summary;
  const text = summary.trim();
  const found = REVEAL.re.exec(text)?.groups;
  if (found) {
    const item = contentName("items", found.item, locale);
    if (item !== found.item) return t(REVEALED, { from: found.from, item });
  }
  let note = "";
  const said = readLine(SENTENCES, text, t, (slot, value) => {
    if (slot === "note") note = value;
    return shown(slot, value, t, locale);
  });
  if (said === null) return summary;
  return note ? `${said} ${note.charAt(0).toUpperCase()}${note.slice(1)}` : said;
}

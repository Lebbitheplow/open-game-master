// A reply that opens on the narrator's own plan, taken back to where the story
// begins.
//
// The last call of a turn that was refused something goes out with its tools
// closed. A narrator that still had something to work out worked it out in the
// reply, and the table read fifteen paragraphs of "Let me resend correctly. But
// wait: the 'Clay-Coated Labourer' is not a tracked enemyId" before the
// labourer said a word (full campaign of 2027-01-01). Cutting single sentences
// (narration-tidy-logic.ts withoutToolTalk) took six of them, left the rest and
// left one cut in the middle: "is an NPC tracked via ."
//
// So the opening is judged as a whole: two sentences of planning or more before
// the story, and every paragraph up to the first with none goes. English whatever
// the table's language, since it is the model's own thought. Words somebody
// says aloud are never read: "Let me think about this," says the harbourmaster.
//
// Pure, so scripts/test-planning-talk.mjs loads it directly.
import { QUOTE } from "./quote-logic.ts";
import { DM_TOOL_NAME_PATTERN } from "./tool-text.ts";

const SENTENCE = /[^.!?\n]+[.!?]*/gu;

const TOOLS = DM_TOOL_NAME_PATTERN.split("|").filter((name) => name.includes("_")).join("|");
// Words of the plan that no scene says of itself, outside a line of speech: the
// narrator speaks of itself there as "I" in none of its tellings.
const PLANNING = new RegExp(
  [
    `\\b(?:${TOOLS})\\b`,
    "\\b(?:target|character|enemy|caster|attacker)(?:Enemy|Character)?Ids?\\b",
    "\\blet me (?:not )?(?:re-?send|re-?consider|re-?think|think|retry|try (?:that|this|it|again)|do (?:that|this|it|the|\\w+_\\w+)|handle|use|fix|force|narrate|write|call|roll|resolve|check|process|now|just|first|go with|keep)\\b",
    "\\bI (?:need to|should|must|can't|cannot|could|will|have to|can|already|don't|am going to) (?:now |just |also |then |still |not )?(?:use|call|fix|narrate|roll|resolve|send|resend|re-send|handle|write|set|register|force|apply|check|tell|describe|be careful)\\b",
    "\\bI['’]ll (?:now |just |also |then )?(?:use|call|fix|narrate|roll|resolve|send|handle|write|set|register|apply|check|describe|keep|go with)\\b",
    "\\b(?:an?|the|tracked|this|that|another) NPCs?\\b|\\bNPC interaction\\b",
    "\\bthe players? (?:all |also |both |each )?(?:declared|posted|wrote|asked for|want(?:s|ed)?)\\b",
    "\\b(?:scene|single|cleanest|next) beat\\b",
    "\\bthe (?:engine|tool|server|system) (?:said|says|refused|rejected|told|wants|needs|already)\\b",
    "\\bthe natural (?:resolution|path)\\b",
    "\\b(?:grapple|deception|persuasion|stealth|attack|ability|skill|insight) (?:roll|check|attempt) (?:against|on|for|needs|requires)\\b",
    "\\b(?:attitude is|is a combatant|n['’]t a combatant|enemy list|tracked enemy)\\b",
  ].join("|"),
  "iu",
);
// The least that is a plan and not a slip of one line, which the other cuts see to.
const PLANNING_SENTENCES = 2;

// One of the server's own lines copied out: tool-text.ts cuts those, whole.
const SERVER_LINE = /^\s*\[/;

const unspoken = (text: string) => text.replace(QUOTE, " ");

export function planningSentences(text: string): number {
  return SERVER_LINE.test(text) ? 0 : (unspoken(text).match(SENTENCE) ?? []).filter((sentence) => PLANNING.test(sentence)).length;
}

export function withoutPlanningOpening(text: string): string {
  const paragraphs = text.split(/\n[ \t]*\n+/);
  const plans = paragraphs.map(planningSentences);
  const story = plans.findIndex((count) => !count);
  const end = story < 0 ? plans.length : story;
  const planned = plans.slice(0, end).reduce((sum, count) => sum + count, 0);
  return planned < PLANNING_SENTENCES ? text : paragraphs.slice(end).join("\n\n").trim();
}

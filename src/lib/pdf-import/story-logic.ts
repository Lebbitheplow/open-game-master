import { matchKey } from "./ai-logic.ts";
import { titleCase } from "./book-title-logic.ts";
import { slug, type Draft, type DraftRecord } from "./draft-logic.ts";
import { startsList } from "./runs-logic.ts";
import { foldScenes, type ToldScene } from "./scene-merge-logic.ts";
import { areaLabel, areaOf } from "./tables-logic.ts";
import { ABOUT, APPENDIX, BACKSTORY, CLOSING, fold, HOOKS, LISTING, NUMBERED, OPENING, OVERVIEW, THE_STORY } from "./title-words-logic.ts";

// The story of an imported adventure: what happened before it, what the
// players may be told, and the scenes it plays through. The layout pass
// finds chapters and rooms and the model (when there is one) finds scenes,
// but neither promised a table the two things it opens on: a player's
// one-shot came in with no backstory anywhere the GM would look, its
// premise the credits page, and no story arc, since every card was a place.
// This runs last, over whatever the first two found, and works the same
// with and without a model. Pure.

type BookSection = Draft["sections"][number];
// A section, or a bold title on a line of its own inside one: a document
// typed with bold headings at the body's size has only those.
type StorySection = BookSection & { runIn?: boolean };

const BACKSTORY_MAX = 4_000;
const SCENE_MAX = 3_000;
const MAX_SCENES = 40;
// Fewer letters than this under a Background heading is a form's field (a
// pregenerated hero's "Background: Soldier"), not the story.
const BACKSTORY_MIN = 120;
const SCENE_MIN = 80;
const PREMISE_MAX = 480;

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
// "Medium humanoid (elf), neutral": a stat block's second line, or a
// section that is nothing but one.
const STAT_LINE = /^(?:tiny|small|medium|large|huge|gargantuan)\b[^.\n]{0,60},\s*(?:any|unaligned|lawful|neutral|chaotic|typically)/i;

const isStat = (section: StorySection) => {
  const text = section.text.trim();
  return STAT_LINE.test(plain(text.slice(0, 200))) || /^\[Stat block: [^\]]*\]$/.test(text) || /armor class/i.test(text.slice(0, 80));
};

// Words as they read, without what the layout pass put in: its notes of a
// lifted stat block or table, its rules, a running time.
const readable = (text: string) =>
  text
    .replace(/\[(?:Stat block|Roll table): [^\]]*\]/g, "")
    .replace(/^\*\*Estimated[^\n]{0,80}?\d+ ?(?:minutes?|hours?)\b(?:\*\*)?\.?[ \t]*/gim, "")
    // "If you are a player, stop reading here! The rest is for the GM only."
    .replace(/(?:\*\*)?\bIf you(?:['\u2019]re| are)[^.!]{0,60}\bplayer\b[^.!]{0,60}\bstop reading\b[^.!]{0,60}[.!](?:\s*The rest\b[^.!]{0,120}[.!])?(?:\*\*)?/gi, "")
    .replace(/[-_]{4,}/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

// Whole paragraphs up to `max`; the last one is cut at a sentence.
function clipProse(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const paragraph = head.lastIndexOf("\n\n");
  if (paragraph > max * 0.6) return head.slice(0, paragraph).trim();
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf(".\n"), head.lastIndexOf('." '), head.lastIndexOf("! "), head.lastIndexOf("? "));
  return (sentence > max * 0.4 ? head.slice(0, sentence + 1) : head.slice(0, head.lastIndexOf(" "))).trim();
}

// The book's sections with their run-in titles opened out, in order.
export function storySections(draft: Pick<Draft, "sections">): StorySection[] {
  const out: StorySection[] = [];
  for (const section of draft.sections) {
    let current: StorySection = { ...section, text: "" };
    out.push(current);
    const text: string[] = [];
    const close = () => {
      current.text = text.join("\n\n").trim();
      text.length = 0;
    };
    for (const paragraph of section.text.split(/\n{2,}/)) {
      // "**Background**" alone on its line, or "**Background.** The..."
      // where the label is one of the story's own.
      const alone = /^\*\*([^*]{3,80})\*\*$/.exec(paragraph.trim());
      const label = alone ? null : /^\*\*([^*]{3,60}?)[.:]?\*\*[.:]?\s+(?=\S)/.exec(paragraph);
      const named = label && (BACKSTORY.test(fold(label[1])) || OVERVIEW.test(fold(label[1]))) ? label : null;
      const title = alone?.[1] ?? named?.[1];
      // A bold sentence ("If you are a player, stop reading here!") is a
      // notice, not a heading.
      if (!title || /[.!?](?:\s|$)/.test(title.trim())) {
        text.push(paragraph);
        continue;
      }
      close();
      const name = plain(title).replace(/[.:]$/, "");
      current = { ...section, title: name, path: [...section.path, name], level: Math.max(4, section.level + 1), text: "", runIn: true };
      out.push(current);
      if (named) text.push(paragraph.slice(named[0].length));
    }
    close();
  }
  return out;
}

const under = (section: StorySection, test: (title: string) => boolean) => section.path.some((title) => test(fold(title)));
// ("Mission 2" printed after the stat blocks of the first is the story
// again, whatever the bookmarks hang it under.)
const inAppendix = (section: StorySection) => {
  const from = section.path.findLastIndex((title) => NUMBERED.test(fold(title)));
  return section.path.slice(Math.max(0, from)).some((title) => APPENDIX.test(fold(title)));
};

// A section's words and those of the sections set under it.
function wholeText(sections: StorySection[], at: number): string {
  const first = sections[at];
  const parts = [first.text];
  for (let next = at + 1; next < sections.length; next += 1) {
    const section = sections[next];
    if (section.level <= first.level || !first.path.every((title, depth) => section.path[depth] === title)) break;
    if (isStat(section)) continue;
    parts.push(`**${section.title}**\n\n${section.text}`);
  }
  return readable(parts.filter((part) => part.trim()).join("\n\n"));
}

const GUESSED = "Background";
const letters = (text: string) => plain(text).length;

// A heading "Background" or "History" late in a short book is a form's
// field or a skill on the heroes' sheets printed at its back.
const TOLD_BY = 0.6;

export type FoundBackstory = { title: string; text: string; pages: number[]; sections: number[]; sure: boolean };

// What happened before the adventure: the sections the book gives that
// name, else its own summary, else its opening prose. `sure` is false for
// the last two, and the review says which it took.
export function findBackstory(draft: Pick<Draft, "sections">): FoundBackstory | null {
  const sections = storySections(draft);
  const last = Math.max(1, ...sections.map((section) => section.pageEnd));
  const found = (test: RegExp) =>
    sections
      .map((section, at) => ({ section, at }))
      .filter(({ section }) => section.id !== 0 || section.runIn)
      .filter(({ section }) => test.test(fold(section.title)) && !inAppendix(section) && !areaOf(section.title) && (last < 5 || section.pageStart <= last * TOLD_BY));
  const taken = (entries: Array<{ section: StorySection; at: number }>, sure: boolean): FoundBackstory | null => {
    const out: Array<{ section: StorySection; text: string }> = [];
    for (const { section, at } of entries) {
      // One inside another already taken is part of it.
      if (out.some((kept) => section.path.length > kept.section.path.length && kept.section.path.every((title, depth) => section.path[depth] === title))) continue;
      // An overview's words are its own: under it may sit the whole book.
      const text = sure ? wholeText(sections, at) : readable(section.text);
      if (letters(text) >= BACKSTORY_MIN) out.push({ section, text });
    }
    const chosen = out.slice(0, 3);
    if (!chosen.length) return null;
    return {
      // The GM looks for a background, whatever the book called its summary.
      title: sure ? titleCase(chosen[0].section.title).slice(0, 110) : GUESSED,
      text: chosen.map(({ section, text }, index) => (index ? `**${titleCase(section.title)}**\n\n${text}` : text)).join("\n\n"),
      pages: [...new Set(chosen.flatMap(({ section }) => [section.pageStart]))].sort((a, b) => a - b),
      sections: chosen.map(({ section }) => section.id),
      sure,
    };
  };
  const named = taken(found(BACKSTORY), true) ?? taken(found(OVERVIEW), false) ?? taken(found(THE_STORY), false);
  if (named) return named;
  const opening = sections.find(
    (section) => !ABOUT.test(fold(section.title)) && !HOOKS.test(fold(section.title)) && !inAppendix(section) && !areaOf(section.title) && !isStat(section) && letters(readable(section.text)) >= 200 && !looksLikeCredits(section.text),
  );
  return opening ? { title: GUESSED, text: readable(opening.text), pages: [opening.pageStart], sections: [opening.id], sure: false } : null;
}

// A page that asks for a subscription is no scene.
const looksLikeAdvert = (text: string) => text.length < 900 && /\b(?:newsletter|subscribe|subscription|patreon|kickstarter|follow us|mailing list)\b/i.test(text);
const looksLikeCredits = (text: string) => (text.slice(0, 1_500).match(/\b(?:designers?|editors?|editing|layout|art director|cartograph(?:y|er)|illustrat(?:ors?|ions?)|playtesters?|copyright|all rights reserved|trademarks?|isbn|published by|written by)\b|\u00a9/gi) ?? []).length >= 3;

// Words written to the GM, which a sidebar in a tinted box is full of.
const TO_THE_GM = /\b(?:characters?|players?|dungeon master|game master|dm|gm|this adventure|adventure module|d20|dc \d|saving throws?|ability checks?|hit points|rules)\b/i;

// The first words the book reads to the players, looked for up to the end
// of its first scene: past that they are the adventure itself.
export function firstReadAloud(draft: Pick<Draft, "sections">, firstScene?: StorySection): string {
  for (const section of storySections(draft)) {
    if (firstScene && section.id > firstScene.id && !firstScene.path.every((title, depth) => section.path[depth] === title)) break;
    if (under(section, (title) => ABOUT.test(title)) || inAppendix(section) || areaOf(section.title) || isStat(section)) continue;
    for (const paragraph of section.text.split(/\n{2,}/)) {
      if (!paragraph.startsWith(">")) continue;
      const words = plain(paragraph.replace(/^> ?/gm, ""));
      // A tinted stat block or sidebar has labels in it.
      if (words.length >= 80 && !/^\p{Ll}/u.test(words) && !paragraph.includes("**") && !TO_THE_GM.test(words) && !/:$/.test(words)) return words;
    }
  }
  return "";
}

// ---- the scenes ----

// A scan's specks, and a line of a creature's numbers set in bold.
const readsAsTitle = (title: string) => {
  const letters = (title.match(/[\p{L}\s]/gu) ?? []).length;
  return letters >= title.length * 0.6 && !/armou?r class|hit points|\bto hit\b|^challenge \d|https?:|\bSTR\b/i.test(title);
};

// `whole` is every word of it, where `body` is what its card has room for.
type Scene = { section: StorySection; body: string; whole: string; place: string };

// A tinted box is what the GM reads out, unless it speaks to the GM: a
// sidebar on running the scene is tinted too.
function boxWords(paragraph: string): string {
  const words = plain(paragraph.replace(/^> ?/gm, ""));
  if (paragraph.replace(/^> ?/, "").startsWith("**") || startsList(words) || /^sidebar\b/i.test(words)) return words;
  return TO_THE_GM.test(words) || words.length < 40 ? words : `Read aloud: ${words}`;
}

// A small title and the words under it are one paragraph of the card.
function joinTitles(paragraphs: Array<{ title: boolean; words: string }>): string[] {
  const out: string[] = [];
  let title = "";
  for (const paragraph of paragraphs) {
    if (paragraph.title) {
      if (title) out.push(title);
      title = titleCase(paragraph.words);
      continue;
    }
    if (title && !paragraph.words.startsWith("Read aloud:")) out.push(`${title.replace(/[.:]$/, "")}: ${paragraph.words.replace(/^\u2022 /, "")}`);
    else out.push(...(title ? [title] : []), paragraph.words);
    title = "";
  }
  return title ? [...out, title] : out;
}

// A section's words with those under its own small titles ("Setup",
// "Appeal to Reward"), each title kept.
function titledText(sections: StorySection[], at: number): string {
  const parts = [sections[at].text];
  for (let next = at + 1; !sections[at].runIn && sections[next]?.runIn && sections[next].id === sections[at].id; next += 1) parts.push(`**${sections[next].title}**\n\n${sections[next].text}`);
  return readable(parts.filter((part) => part.trim()).join("\n\n"));
}

function sceneBody(sections: StorySection[], at: number, rooms: string[], spanned?: string): string {
  const own = readable(sections[at].text);
  // Rooms set under it are its places already: name them, as the book lists
  // them, after its own words.
  const text = rooms.length ? [own, `Its places: ${rooms.slice(0, 16).join(", ")}${rooms.length > 16 ? ` and ${rooms.length - 16} more` : ""}.`].filter(Boolean).join("\n\n") : letters(own) >= SCENE_MIN ? titledText(sections, at) : spanned ? readable(spanned) : wholeText(sections, at);
  const paragraphs = joinTitles(
    text
      .split(/\n{2,}/)
      .map((paragraph) => ({ title: /^\*\*[^*]{2,70}\*\*$/.test(paragraph.trim()), words: paragraph.startsWith(">") ? boxWords(paragraph) : plain(paragraph) }))
      .filter((paragraph) => paragraph.words),
  );
  // The arc's line of a scene is its first paragraph: what happens there
  // before what is read aloud of it, when the book says both.
  const first = paragraphs.findIndex((paragraph) => !paragraph.startsWith("Read aloud:") && paragraph.length >= 40);
  if (first > 0 && paragraphs[0].startsWith("Read aloud:")) paragraphs.unshift(...paragraphs.splice(first, 1));
  return clipProse(paragraphs.join("\n\n"), SCENE_MAX);
}

// The words under a section's own small titles.
function partsOf(sections: StorySection[], at: number): string {
  let next = at + 1;
  while (sections[next]?.runIn && sections[next].id === sections[at].id) next += 1;
  return sections.slice(at, next).map((section) => readable(section.text)).join("\n\n");
}

// The scenes the book's own headings make. A book that numbers them
// ("Encounter 1", "Chapter 2") says so itself; one that does not is read at
// the shallowest depth where two or more headings hold a scene's words.
export function findScenes(draft: Pick<Draft, "sections" | "records"> & { title?: string }, backstory: FoundBackstory | null): Scene[] {
  const sections = storySections(draft);
  const placeNames = new Set(draft.records.filter((record) => record.kind === "location" && record.data.areaKey).map((record) => matchKey(record.name)));
  const bookName = fold(draft.title ?? "");
  const unled = (title: string) => title.replace(/^(?:the|an?) /, "");
  // A creature's or a person's own heading is about them, not a scene.
  const entries = new Set(draft.records.filter((record) => record.kind === "monster" || record.kind === "npc").map((record) => matchKey(record.name)));
  const places = new Set(draft.records.filter((record) => record.kind === "location").map((record) => matchKey(record.name)));
  const roomsOf = (title: string) => draft.records.filter((record) => record.kind === "location" && record.data.areaKey && matchKey(String(record.data.partOf)) === matchKey(title)).map((record) => record.name.replace(/^\S+\.\s+/, ""));
  const storyTitle = (section: StorySection) => {
    const title = fold(section.title);
    // A numbered title is a room when the book's rooms were read, and a
    // step of the story ("2. The River") when they were not.
    const area = areaOf(section.title);
    if (area && placeNames.has(matchKey(areaLabel(area)))) return false;
    if (unled(title) === unled(bookName) || (section.pageStart <= 2 && /\b(?:adventure|one shot|module|scenario|by)\b/.test(title) && /^(?:an?|by|the .* adventure$)\b/.test(title))) return false;
    return !BACKSTORY.test(title) && !OVERVIEW.test(title) && !THE_STORY.test(title) && !HOOKS.test(title) && !ABOUT.test(title) && !placeNames.has(matchKey(section.title)) && !startsList(section.title);
  };
  // A heading whose words all stand under small titles of its own ("Setup",
  // "Choice") is the scene, and they its parts.
  const parted = (section: StorySection, at: number) => !section.runIn && sections[at + 1]?.runIn === true && sections[at + 1].id === section.id && letters(partsOf(sections, at)) >= SCENE_MIN;
  // "Encounter 1" as a bare title over sections set as large as itself: they
  // are its words, up to the next.
  const span = (at: number): string => {
    const parts: string[] = [];
    for (let next = at + 1; next < sections.length && next <= at + 30; next += 1) {
      const section = sections[next];
      if (section.level < sections[at].level || NUMBERED.test(fold(section.title)) || APPENDIX.test(fold(section.title))) break;
      if (!isStat(section)) parts.push(`**${section.title}**\n\n${section.text}`);
    }
    return parts.join("\n\n");
  };
  const spanned = new Map<number, string>();
  sections.forEach((section, at) => {
    if (!section.runIn && NUMBERED.test(fold(section.title)) && letters(wholeText(sections, at)) < SCENE_MIN) spanned.set(at, span(at));
  });
  // Set over smaller headings that hold its words, a chapter is a scene
  // though it has none of its own.
  const parent = (section: StorySection, at: number) => !section.runIn && (sections[at + 1]?.level ?? 0) > section.level && letters(wholeText(sections, at)) >= 200;
  // The back of a book whose appendices are headings like any other: what
  // follows one is in it, until the story numbers its next part.
  const last = Math.max(1, ...sections.map((section) => section.pageEnd));
  const behind = new Set<number>();
  let back = false;
  for (const section of sections) {
    const title = fold(section.title);
    if (NUMBERED.test(title)) back = false;
    else if (/^(?:appendi|anhang|annexe|apendice|anexo)/.test(title) && section.pageStart > last * 0.4) back = true;
    if (back) behind.add(section.id);
  }
  const candidates = sections
    .map((section, at) => ({ section, at, title: fold(section.title), rooms: roomsOf(section.title) }))
    .filter(({ section }) => (section.id !== 0 || section.runIn) && !(backstory && !backstory.sure && backstory.sections.includes(section.id) && !section.runIn))
    .filter(({ section }) => storyTitle(section) && !inAppendix(section) && !isStat(section) && !looksLikeCredits(section.text) && !looksLikeAdvert(section.text))
    .filter(({ section }) => !section.path.slice(0, -1).some((title) => BACKSTORY.test(fold(title)) || HOOKS.test(fold(title)) || LISTING.test(fold(title))))
    .filter(({ section }) => !entries.has(matchKey(section.title)) && !behind.has(section.id) && readsAsTitle(section.title))
    .filter(({ section, at, title, rooms }) => letters(readable(section.text)) >= SCENE_MIN || rooms.length > 0 || parted(section, at) || parent(section, at) || (NUMBERED.test(title) && (letters(wholeText(sections, at)) >= SCENE_MIN || letters(spanned.get(at) ?? "") >= SCENE_MIN)));

  let chosen: typeof candidates = [];
  const numbered = candidates.filter(({ title }) => NUMBERED.test(title));
  for (const level of [1, 2, 3, 4, 5]) {
    const here = numbered.filter(({ section }) => section.level === level);
    if (here.length < 2) continue;
    const from = here[0].at;
    // Beside them, the opening and the ending the book did not number.
    chosen = candidates.filter((entry) => here.includes(entry) || (entry.section.level <= level && (OPENING.test(entry.title) || CLOSING.test(entry.title)) && (entry.at < from || entry.at > here[here.length - 1].at)));
    break;
  }
  if (!chosen.length) {
    for (const level of [1, 2, 3, 4, 5]) {
      const here = candidates.filter(({ section }) => section.level === level);
      if (here.length < 2) continue;
      chosen = here;
      break;
    }
  }
  return chosen.slice(0, MAX_SCENES).map(({ section, at, rooms }) => ({ section, body: sceneBody(sections, at, rooms, spanned.get(at)), whole: spanned.get(at) || wholeText(sections, at), place: rooms.length || places.has(matchKey(section.title)) ? titleCase(section.title) : "" }));
}

// ---- laying it into the draft ----

const HAPPENS = new Set(["event", "npc_moment", "encounter"]);

// The draft with its story in it: a backstory card that opens the
// storyboard (and stays in front of the GM as pinned lore), a premise the
// players may read, and scenes when nothing else gave any. Run once the
// model is done, or in its place; run again, it changes nothing.
export function withStory(draft: Draft): Draft {
  const records = draft.records.map((record) => ({ ...record, data: { ...record.data }, check: [...record.check] }));
  const out: Draft = { ...draft, records };
  const used = new Set(records.map((record) => record.key));
  const keyFor = (base: string) => {
    let key = base;
    for (let n = 2; used.has(key); n += 1) key = `${base}-${n}`;
    used.add(key);
    return key;
  };
  const beats = () => records.filter((record) => record.kind === "beat");

  // A folder of world notes is no adventure: only a page it names as history
  // is one, and its other pages are not scenes in an order.
  const notes = draft.format === "notes";
  const found = findBackstory(draft);
  const backstory = notes && !found?.sure ? null : found;
  const told = beats().filter((record) => record.data.beatKind === "backstory");
  // The book's own section wins over the model's retelling; the model's
  // over a guess from the summary or the opening.
  if (backstory && (backstory.sure || !told.length)) {
    const same = beats().find((record) => matchKey(record.name) === matchKey(backstory.title));
    const body = clipProse(
      backstory.text
        .split(/\n{2,}/)
        .map((paragraph) => plain(paragraph.replace(/^> ?/gm, "")))
        .filter(Boolean)
        .join("\n\n"),
      BACKSTORY_MAX,
    );
    const check = backstory.sure ? [] : ["The book has no section named Background, so this is its own summary or opening. If the story before the adventure is told elsewhere, put it here."];
    const data = { beatKind: "backstory", body, place: "", npc: "", order: -2 };
    if (same) {
      same.data = { ...same.data, ...data };
      same.check = check;
    } else records.push({ key: keyFor(`beat:${slug(backstory.title)}`), kind: "beat", name: backstory.title, pages: backstory.pages, source: backstory.text.slice(0, 1_200), check, include: true, from: "book", data });
    // Its whole words stay the GM's lore, pinned so the storyteller has them
    // at hand from the first scene.
    for (const record of records) {
      if (record.kind === "lore" && backstory.sections.includes(Number(record.data.section)) && Number(record.data.section) !== 0) record.data = { ...record.data, category: "history", pinned: true };
    }
  }

  // The book's headings are the story wherever they make one; what a model
  // tells of the same scenes is added to them.
  const scenes = notes ? [] : findScenes(draft, backstory);
  if (scenes.length >= 2) {
    const made = new Set<string>();
    const told: ToldScene[] = [];
    for (const [index, scene] of scenes.entries()) {
      const name = titleCase(scene.section.title).slice(0, 120);
      const same = beats().find((record) => record.from === "book" && !made.has(record.key) && record.data.beatKind !== "backstory" && matchKey(record.name) === matchKey(name));
      const was = same?.data ?? {};
      const data = { beatKind: HAPPENS.has(String(was.beatKind)) ? was.beatKind : "event", body: scene.body, place: scene.place || was.place || "", npc: was.npc ?? "", order: scene.section.pageStart * 1_000 + index };
      const record: DraftRecord = same ?? { key: keyFor(`beat:${slug(name)}`), kind: "beat", name, pages: [scene.section.pageStart], source: scene.section.text.slice(0, 1_200), check: [], include: true, from: "book", data };
      record.data = same ? { ...same.data, ...data } : data;
      if (!same) records.push(record);
      made.add(record.key);
      told.push({ record, text: scene.whole });
    }
    // The layout's chapter cards stood for the story until it had scenes;
    // the ones left are stat blocks and notes with a big heading.
    out.records = foldScenes(records, told, backstory?.sure ? backstory.text : "").filter((record) => record.kind !== "beat" || record.from !== "book" || record.data.beatKind !== "setting" || made.has(record.key));
  }
  // A creature's name set as large as a chapter's is no card of the story,
  // whoever found the scenes.
  out.records = out.records.filter((record) => record.kind !== "beat" || record.from !== "book" || record.data.beatKind !== "setting" || !STAT_LINE.test(plain(String(record.data.body ?? "").slice(0, 200))));
  // What came before opens the board, on whichever page it was told: the
  // book's own background, then the model's.
  for (const record of out.records) if (record.kind === "beat" && record.data.beatKind === "backstory" && record.data.order !== -2) record.data.order = -1;
  sortBeats(out.records);

  // Notes have no line to name them by: their opening is whatever the GM wrote
  // down first, and a premise is on every player's screen.
  out.premise = notes ? clipProse(plain(draft.pitch ?? ""), PREMISE_MAX) : premiseOf(draft, scenes[0]?.section);
  return out;
}

// The review lists a kind in the order its records come: the story's cards
// in the story's order.
function sortBeats(records: DraftRecord[]): void {
  const places = records.flatMap((record, index) => (record.kind === "beat" ? [index] : []));
  const ordered = places.map((index) => records[index]).sort((a, b) => Number(a.data.order ?? 0) - Number(b.data.order ?? 0));
  places.forEach((index, at) => {
    records[index] = ordered[at];
  });
}

// What the players may read before play. A campaign's premise is on every
// player's screen, and an adventure's background is where it gives itself
// away, so this is only ever the model's spoiler-free pitch, words the book
// itself reads to the players, or a plain line naming the adventure.
function premiseOf(draft: Draft, firstScene?: StorySection): string {
  const pitch = plain(draft.pitch ?? "");
  if (pitch) return clipProse(pitch, PREMISE_MAX);
  const aloud = firstReadAloud(draft, firstScene);
  if (aloud) return clipProse(aloud, PREMISE_MAX);
  // A scan has no story to name.
  if (!draft.sections.some((section) => section.text.trim()) && !draft.records.length) return "";
  const party = draft.party ? ` for characters of level ${draft.party.level}${draft.party.levelTo ? ` to ${draft.party.levelTo}` : ""}` : "";
  return `${draft.title}, an adventure${party}.`.slice(0, PREMISE_MAX);
}

// How many of a book's pages hold no words: a scan with no text layer is
// pictures of pages, and an import that says nothing of it looks like a
// book with no story.
export function wordlessPages(pages: Array<{ runs: Array<{ s: string }> }>): { pages: number; of: number } {
  const few = pages.filter((page) => page.runs.reduce((sum, run) => sum + run.s.replace(/\s/g, "").length, 0) < 20).length;
  return { pages: few, of: pages.length };
}

// How many of a book's pages had their letters told by their shapes, and on
// how many some could not be (reading.ts lettering).
export type Lettering = { shapes: number; lost: number; of: number };
export function letteringOf(pages: Array<{ lettering?: "shapes" | "lost" }>): Lettering | null {
  const lost = pages.filter((page) => page.lettering === "lost").length;
  const shapes = pages.filter((page) => page.lettering === "shapes").length;
  return lost || shapes ? { shapes, lost, of: pages.length } : null;
}

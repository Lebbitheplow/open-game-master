// The story so far a player who joins a table in play is shown above the
// ways to a hero (src/lib/story-so-far-logic.ts, StorySoFar.tsx). Before,
// they had the whole transcript to read and nothing shorter. It is built
// from what the Story tab already shows every member, so the second half
// holds the door it reads through to that: a member with no hero is
// answered, with nothing of the secret arc, and a stranger is not.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";

const world = await openWorld({ campaign: { title: "The Lantern Road" }, gameSettings: { midGameJoinOpen: true } });
const { storySoFar, STORY_SO_FAR_LIMITS } = await import("../src/lib/story-so-far-logic.ts");
const { closeChapterRow, ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

function chapter(index, overrides = {}) {
  return {
    id: `chapter-${index}`,
    index,
    title: `Title ${index}`,
    summary: `Summary of chapter ${index}. It ran long.`,
    highlights: [`Highlight of chapter ${index}.`],
    seqEnd: index * 10,
    status: "closed",
    act: null,
    saga: null,
    ...overrides,
  };
}
const open = (index, overrides = {}) => chapter(index, { status: "open", title: "", summary: "", highlights: [], seqEnd: null, ...overrides });

await test("a table whose first chapter is still open has no catch-up", () => {
  assert.deepEqual(storySoFar({ chapters: [open(1)] }), { passages: [], earlier: 0, openChapter: 1 });
  assert.deepEqual(storySoFar({ chapters: [] }), { passages: [], earlier: 0, openChapter: null });
});

await test("the newest closed chapter is told whole, the ones before it in a line each", () => {
  const story = storySoFar({ chapters: [chapter(2, { summary: "They crossed the ford.\n\nThe *mill* burned behind them." }), chapter(1), open(3)] });
  assert.equal(story.openChapter, 3);
  assert.equal(story.earlier, 0);
  assert.deepEqual(
    story.passages.map((passage) => [passage.kind, passage.index, passage.whole, passage.paragraphs]),
    [
      ["chapter", 1, false, ["Highlight of chapter 1."]],
      // Every paragraph, with the emphasis marks the GM writes in taken off.
      ["chapter", 2, true, ["They crossed the ford.", "The mill burned behind them."]],
    ],
  );
  assert.equal(story.passages[1].title, "Title 2");
});

await test("a chapter with no highlight gives its summary's opening, and one with no summary its highlights", () => {
  const long = `${"The road ran on under the rain. ".repeat(12)}`.trim();
  const story = storySoFar({
    chapters: [chapter(1, { highlights: [], summary: long }), chapter(2, { summary: "", highlights: ["The gate fell.", "Oren was knighted."] })],
  });
  const [brief, whole] = story.passages;
  assert.ok(brief.paragraphs[0].length <= 240 && brief.paragraphs[0].startsWith("The road ran on"), brief.paragraphs[0]);
  assert.deepEqual(whole.paragraphs, ["The gate fell.", "Oren was knighted."]);
});

await test("a chapter that recorded nothing is left out, as is one the table snapshot sent without its text", () => {
  const story = storySoFar({ chapters: [chapter(1, { summary: " ", highlights: [] }), chapter(2), chapter(3, { summary: "", highlights: [], abridged: true })] });
  assert.deepEqual(story.passages.map((passage) => passage.index), [2]);
  assert.equal(story.passages[0].whole, true, "the newest one that says anything is the one told whole");
});

await test("a chapter the model failed to summarise is headed by its number alone, not the server's English stand-in title", () => {
  // chapter-close.ts closes it as "Chapter 2" with the server's own record
  // of it: a French reader saw "Chapitre 2 : Chapter 2".
  const story = storySoFar({ chapters: [chapter(1), chapter(2, { title: "Chapter 2", highlights: [] }), open(3)] });
  assert.deepEqual(story.passages.map((passage) => passage.title), ["Title 1", ""]);
  assert.equal(storySoFar({ chapters: [chapter(4, { title: "Chapter 4 of the Saga" })] }).passages[0].title, "Chapter 4 of the Saga", "a title the model wrote stays");
});

await test("an act that ended is told by its recap, once, in place of its chapters", () => {
  const acts = [
    { act: 1, sagaIndex: 1, title: "The Road North", recap: "You left Harrow and reached the pass.", status: "done" },
    { act: 2, sagaIndex: 1, title: "The Pass", recap: "", status: "current" },
  ];
  const story = storySoFar({
    chapters: [chapter(1, { act: 1, saga: 1 }), chapter(2, { act: 1, saga: 1 }), chapter(3, { act: 2, saga: 1 }), chapter(4, { act: 2, saga: 1 }), open(5, { act: 2, saga: 1 })],
    acts,
  });
  assert.deepEqual(
    story.passages.map((passage) => (passage.kind === "act" ? `act ${passage.act}: ${passage.title}` : `chapter ${passage.index}${passage.whole ? " whole" : ""}`)),
    ["act 1: The Road North", "chapter 3", "chapter 4 whole"],
  );
  assert.deepEqual(story.passages[0].paragraphs, ["You left Harrow and reached the pass."]);
});

await test("the act the story is in stays in chapters even once its recap is written, and an act with no recap keeps its chapters", () => {
  // The last chapter closed the act: the next one has no closed chapter yet.
  const ended = storySoFar({
    chapters: [chapter(1, { act: 1, saga: 1 }), chapter(2, { act: 1, saga: 1 }), open(3, { act: 2, saga: 1 })],
    acts: [{ act: 1, sagaIndex: 1, title: "The Road North", recap: "You reached the pass.", status: "done" }],
  });
  assert.deepEqual(ended.passages.map((passage) => passage.kind), ["chapter", "chapter"]);
  const unrecapped = storySoFar({
    chapters: [chapter(1, { act: 1, saga: 1 }), chapter(2, { act: 2, saga: 1 })],
    acts: [{ act: 1, sagaIndex: 1, title: "The Road North", recap: "", status: "done" }],
  });
  assert.deepEqual(unrecapped.passages.map((passage) => passage.kind), ["chapter", "chapter"]);
});

await test("an act of an earlier saga is not taken for the same number in this one", () => {
  const story = storySoFar({
    chapters: [chapter(1, { act: 1, saga: 1 }), chapter(2, { act: 1, saga: 2 })],
    acts: [
      { act: 1, sagaIndex: 1, title: "Old Wars", recap: "The first saga's first act.", status: "done" },
      { act: 1, sagaIndex: 2, title: "New Roads", recap: "", status: "current" },
    ],
  });
  assert.deepEqual(story.passages.map((passage) => passage.kind), ["act", "chapter"]);
  assert.equal(story.passages[0].title, "Old Wars");
});

await test("a long campaign with no acts keeps the last few lines and counts the rest", () => {
  const chapters = Array.from({ length: 14 }, (_, at) => chapter(at + 1));
  const story = storySoFar({ chapters });
  assert.equal(story.passages.length, STORY_SO_FAR_LIMITS.whole + STORY_SO_FAR_LIMITS.brief);
  assert.equal(story.earlier, 14 - story.passages.length);
  assert.equal(story.passages[0].index, 6);
  assert.equal(story.passages.at(-1).index, 14);
  assert.deepEqual(story.passages.filter((passage) => passage.whole).map((passage) => passage.index), [14]);
});

await test("a start point tells only the chapters that closed after it (issue 997's missed session)", () => {
  const chapters = [chapter(1), chapter(2), chapter(3), open(4)];
  // The reader last saw line 15: chapter 1 closed at 10, before it.
  const story = storySoFar({ chapters, fromSeq: 15 });
  assert.deepEqual(story.passages.map((passage) => passage.index), [2, 3]);
  assert.deepEqual(storySoFar({ chapters, fromSeq: 30 }).passages, [], "nothing closed since");
});

// The door the catch-up reads through: GET /chapters, the Story tab's own.
const first = ensureOpenChapter(world.campaignId);
const second = closeChapterRow(first.id, { title: "The Toll Bridge", summary: "The party paid the warden in songs.", highlights: ["A toll paid in songs."], seqEnd: 12, act: 1, saga: 1 }).opened;
closeChapterRow(second.id, { title: "The Drowned Mill", summary: "The mill gave up its dead, and the party took the low road.", highlights: ["The mill gave up its dead."], seqEnd: 30, act: 2, saga: 1 });
campaigns.setStoryArc(
  world.campaignId,
  normalizeStoryArc({
    premise: "SECRET-PREMISE the warden serves the drowned king",
    antagonist: "SECRET-VILLAIN",
    acts: 2,
    beats: [
      { text: "SECRET-BEAT the bridge falls", status: "done", act: 1 },
      { text: "SECRET-BEAT the king wakes", status: "active", act: 2 },
    ],
    actRecaps: [{ act: 1, sagaIndex: 1, title: "The River Road", recap: "You followed the river to the toll bridge and paid your way across." }],
  }),
);
const route = await world.route("campaigns/[campaignId]/chapters");
const read = async (user) => {
  world.signIn(user);
  const response = await route.GET(new Request(`http://test/api/campaigns/${world.campaignId}/chapters`), { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, body: await response.json() };
};

await test("a member who joined in play and has no hero is answered, with nothing of the secret arc", async () => {
  const newcomer = world.addUser("newcomer");
  const joined = campaigns.joinByInviteCode(newcomer.id, world.campaign().inviteCode);
  assert.ok(!("error" in joined), `the table in play lets a newcomer in: ${joined.error}`);
  const answer = await read(newcomer);
  assert.equal(answer.status, 200);
  const story = storySoFar(answer.body);
  assert.deepEqual(
    story.passages.map((passage) => [passage.kind, passage.title, passage.paragraphs]),
    [
      ["act", "The River Road", ["You followed the river to the toll bridge and paid your way across."]],
      ["chapter", "The Drowned Mill", ["The mill gave up its dead, and the party took the low road."]],
    ],
  );
  assert.equal(story.openChapter, 3);
  assert.doesNotMatch(JSON.stringify(answer.body), /SECRET-/, "the arc's premise, villain and beats stay with the GM");
});

await test("someone who is not at the table is turned away", async () => {
  const answer = await read(world.addUser("stranger"));
  assert.ok(answer.status === 403 || answer.status === 404, `status ${answer.status}`);
  assert.equal(answer.body.chapters, undefined);
});

console.log(`test-story-so-far: ${passed} passed`);
world.close();

import type { Campaign } from "@/lib/db/campaigns";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { requestUtilityMessage } from "@/lib/dm/model";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { generateStoryImage } from "@/lib/image-generate";
import { toEnglishForImage } from "@/lib/image-english";
import { enqueueMediaJob } from "@/lib/media-queue";
import { presetFor } from "@/lib/worlds/preset";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";
import { copyIntoUploads } from "@/lib/portrait";
import { imagesAvailable } from "@/lib/capabilities";
import { pictureFailureReason } from "@/lib/dm/images";
import { worldView } from "@/lib/db/world-forge";
import { draftKnown, draftMessages, forgeMessages, paintPrompt, readForgeNotes, readForgeReply, replyJson, type ForgePreview } from "@/lib/worldforge/forge";
import { entriesNamed, hasAnswer, interviewKnown, interviewMessages, interviewNotes, readQuestion, type InterviewStyle, type InterviewTurn } from "@/lib/worldforge/interview";
import { findQuote } from "@/lib/worldforge/session-proposals-logic";
import type { FoundRow } from "@/lib/worldforge/forge-reading";
import { canonAdmits } from "@/lib/worldforge/canon";
import { askMessages, askPassages, citedPassages, type AskOmitted, type AskPassage } from "@/lib/worldforge/ask";
import { buildMessages } from "@/lib/worldforge/ask-build";
import { splitSuggestions } from "@/lib/worldforge/ask-words";
import { mentionSegments } from "@/lib/worldforge/text";
import { parseRef, typeFor } from "@/lib/worldforge/model";
import { recordsChanged } from "@/lib/workshop/record-events";
import { accountOf } from "@/lib/worldforge/account";
import { failPaintJob, finishPaintJob, openPaintJob, paintStatus, refusedPaintJob, startPaintJob, type PaintJob } from "@/lib/db/world-paint-jobs";
import { DRAFT_ASKS, draftKind } from "@/lib/worldforge/adapters";
import type { BoundRecord } from "@/lib/db/world-bindings";
import { resolveMonster } from "@/lib/bestiary/index";
import { describeMonster } from "@/lib/bestiary/monster-draft";
import { getHomebrew, tableAuthors } from "@/lib/db/homebrew";
import { getNpcById } from "@/lib/db/npcs";
import { npcRoleLabel } from "@/lib/placeholders";
import { npcIdentity } from "@/lib/portrait-prompt";
import { artDirection, portraitDirection, typedStyle } from "@/lib/art-direction";
import { settingHere } from "@/lib/realms/realm-here";
import { sheetNamesById } from "@/lib/db/sheets";
import { boundaryNegativeTerms } from "@/lib/dm/safety-logic";
import { lorePictureKind, lorePictureNegative, lorePicturePrompt, lorePictureText, type LorePictureKind } from "@/lib/lore-picture-logic";
import type { AspectPreset } from "@/lib/types";
import { raceWords } from "@/lib/npc-race";
import { describeHomebrew } from "@/lib/homebrew/gear";

// WorldForge's AI tools against the workshop's own models: the forge (notes
// into entries and links, previewed, nothing written), ask the world, draft
// an entry, paint an entry. Each is optional equipment: a server with no
// text model answers with the model's error and the panel never offers the
// button in the first place (src/lib/use-capabilities.ts).

type Failure = { error: string };

// One answer from the workshop's model; the world outline
// (src/lib/dm/world-outline.ts) asks through it too.
export async function ask(campaign: Campaign, [system, ...rest]: Array<{ role: "system" | "user"; content: string }>): Promise<string | Failure> {
  const { message, error } = await requestUtilityMessage(
    campaign.settings,
    [{ ...system, content: withLanguage(system.content, campaign.gameSettings.tableLanguage) }, ...rest],
    { meta: { task: "world_ai" }, timeoutMs: arcTextTimeoutMs() },
  );
  if (error) return { error: "The model could not be reached." };
  const text = stripReasoningArtifacts(String(message?.content ?? "")).trim();
  return text || { error: "The model returned nothing usable." };
}

// `reading`: the page is reading a text a part at a time
// (src/lib/worldforge/forge-reading.ts) and this is one of them, `found` what
// the parts before it listed and `from` the next row's number. A part with
// nothing in it is then an answer like any other. An app older than that
// sends none, and gets the list it has always got.
export type Reading = { found: FoundRow[]; from: number };

export async function forgeFromNotes(campaign: Campaign, text: string, hint: string, { reading, answers }: { reading?: Reading; answers?: string[] } = {}): Promise<{ preview: ForgePreview } | Failure> {
  const { doc, entities } = worldView(campaign.id);
  const world = entities.map((entity) => ({ ref: entity.ref, name: entity.name, aliases: entity.aliases }));
  const interview = Boolean(answers);
  if (!reading) {
    const reply = await ask(campaign, forgeMessages(text, doc.types, world.map((entity) => entity.name), hint, { interview }));
    if (typeof reply !== "string") return reply;
    const preview = readForgeReply(replyJson(reply), doc, world);
    return preview.entities.length || preview.links.length ? { preview } : { error: NOTHING_FOUND };
  }
  // The entries this part names come first in what the model is told, so in
  // a world of thousands they are never the ones the list leaves out.
  const here = entriesNamed(doc, entities.filter((entity) => canonAdmits(entity.entry.canon, "play")), text);
  const named = new Set(here.every);
  const names = [...world.filter((entity) => named.has(entity.ref)), ...world.filter((entity) => !named.has(entity.ref))].map((entity) => entity.name);
  const messages = forgeMessages(text, doc.types, names, hint, { interview, notes: true, about: here.lines, found: reading.found.map((row) => row.name) });
  // An answer that is no list at all is asked for once more: skipping the
  // part would lose what it says without a word.
  let body: ReturnType<typeof replyJson> = null;
  for (let tries = 0; tries < 2 && !body; tries += 1) {
    const reply = await ask(campaign, messages);
    if (typeof reply !== "string") return reply;
    body = replyJson(reply);
  }
  if (!body) return { error: "The model returned nothing usable." };
  const everyone = [...world, ...reading.found.map((row) => ({ ref: row.key, name: row.name, aliases: row.aliases }))];
  const lines = (answers ?? [text]).flatMap((said) => said.split("\n")).map((line, at) => ({ seq: at, who: "", text: line }));
  const quoteFor = (quote: string, of: string[]) => findQuote(lines, quote, of)?.text ?? "";
  const preview = readForgeReply(body, doc, everyone, reading.from);
  return {
    preview: {
      entities: preview.entities.map((entity) => ({ ...entity, quote: quoteFor("", [entity.name, ...entity.aliases]) })),
      links: preview.links,
      notes: readForgeNotes(body, everyone, quoteFor),
    },
  };
}

const NOTHING_FOUND = "The model found nothing it could turn into entries.";

// The forge's interview (src/lib/worldforge/interview.ts): the next question
// for a game master who has an idea and no notes. It reads the world and the
// talk so far and writes nothing; the talk itself is kept by the screen.
export async function interviewQuestion(campaign: Campaign, topic: string, turns: InterviewTurn[], manner: { style?: InterviewStyle; custom?: string } = {}): Promise<{ question: string } | Failure> {
  const { doc, entities } = worldView(campaign.id);
  const said = [topic, ...turns.map((turn) => turn.text)].join("\n");
  const reply = await ask(campaign, interviewMessages({ worldName: campaign.title, known: interviewKnown(doc, entities, said), topic, turns, ...manner }));
  if (typeof reply !== "string") return reply;
  const question = readQuestion(reply);
  return question ? { question } : { error: "The model returned nothing usable." };
}

// The talk read as the forge reads notes, into the same preview.
export async function forgeFromInterview(campaign: Campaign, topic: string, turns: InterviewTurn[], hint: string, reading?: Reading): Promise<{ preview: ForgePreview } | Failure> {
  if (!hasAnswer(turns)) return { error: "Answer a question first, so there is something to forge." };
  // A line quoted from the talk is one the game master said, never a question.
  return forgeFromNotes(campaign, interviewNotes(topic, turns), hint, { reading, answers: turns.filter((turn) => turn.role === "answers").map((turn) => turn.text) });
}

// Ask (src/lib/worldforge/ask.ts, audit WF-15): the passages that match the
// question, read the way search_lore reads in play; the answer, with the
// passages it cites as its sources, every passage it was given, and the
// matches left out for space. `refs` are the entries the answer names or
// cites. Only the DM asks (the route needs story authority), and what is
// read is the world the DM already sees.
//
// `build`: help with building (src/lib/worldforge/ask-build.ts). The same
// passages are read; the answer then ends in suggestions, which are sent
// apart as `suggested` and are no part of `answer`. A source is a passage
// the answer cites for what the world holds, never one a suggestion names.
// Nothing is written either way.
export type AskAnswer = { answer: string; refs: string[]; sources: AskPassage[]; read: AskPassage[]; omitted: AskOmitted; suggested?: string };

export async function askTheWorld(campaign: Campaign, question: string, { build = false }: { build?: boolean } = {}): Promise<AskAnswer | Failure> {
  const { doc, entities } = worldView(campaign.id);
  const retrieval = askPassages(doc, entities, question, campaign.gameSettings.tableLanguage, undefined, undefined, sheetNamesById(campaign.id));
  const whole = await ask(campaign, (build ? buildMessages : askMessages)(retrieval, question, campaign.title));
  if (typeof whole !== "string") return whole;
  const { said, suggested } = build ? splitSuggestions(whole) : { said: whole, suggested: "" };
  // A model that wrote only suggestions said nothing of the world.
  const reply = said;
  const sources = citedPassages(reply, retrieval.passages);
  const named = entities.map((entity) => ({ ref: entity.ref, name: entity.name, aliases: entity.aliases }));
  const refs = [...new Set([...sources.map((source) => source.ref).filter(Boolean), ...mentionSegments(whole, named).filter((segment) => segment.ref).map((segment) => segment.ref!)])];
  return { answer: reply, refs, sources, read: retrieval.passages, omitted: retrieval.omitted, ...(build ? { suggested } : {}) };
}

// Draft, through the adapter for the entry's kind (src/lib/worldforge/adapters.ts):
// a person is asked for a voice and wants, a creature for habits and signs,
// an item for its making and its cost. A creature or item that links to a
// stat block or a Homebrew entry is told its rules, so the article agrees
// with what the table plays.
export async function draftEntry(campaign: Campaign, ref: string, hint: string): Promise<{ text: string } | Failure> {
  const { doc, entities } = worldView(campaign.id);
  const entity = entities.find((entry) => entry.ref === ref);
  if (!entity) return { error: "No such entry in this workshop." };
  const type = typeFor(doc, entity.shelf, entity.entry.typeId);
  const known = draftKnown(doc, entities, entity);
  const found = entity.bound.filter((record) => record.found);
  const reply = await ask(
    campaign,
    draftMessages({
      worldName: campaign.title,
      name: entity.name,
      typeName: type.name,
      known,
      hiddenTruth: entity.entry.hiddenTruth,
      hint,
      asks: DRAFT_ASKS[draftKind(entity.shelf, type, found)],
      rules: found.map((record) => boundRules(campaign, record)).filter(Boolean),
    }),
  );
  return typeof reply === "string" ? { text: reply.slice(0, 12_000) } : reply;
}

// One line on a linked stat block or item, in the words its own tool uses.
function boundRules(campaign: Campaign, record: BoundRecord): string {
  if (record.kind === "monster") {
    const monster = resolveMonster(record.ref, campaign.gameSettings, { userIds: tableAuthors(campaign.id) });
    if (!monster) return "";
    const stats = monster.stats;
    const attacks = stats.attacks.map((attack) => `${attack.name} (${attack.type})`).join(", ");
    return [
      `${record.name} is a ${stats.size ?? "Medium"} ${stats.type ?? "creature"}, ${describeMonster({ name: record.name, stats, extraDamagePerRound: 0 })}`,
      attacks ? `attacks: ${attacks}` : "",
      stats.traits.length ? `traits: ${stats.traits.slice(0, 4).join(" ")}` : "",
    ]
      .filter(Boolean)
      .join("; ")
      .slice(0, 800);
  }
  if (record.kind === "item" && record.ownId) {
    const item = tableAuthors(campaign.id).map((author) => getHomebrew(author, record.ownId)).find(Boolean);
    return item ? `${item.name}: ${describeHomebrew("item", item.data)}`.slice(0, 600) : "";
  }
  return record.kind === "item" ? `${record.name}, an item from the rulebook.` : "";
}

// Paint (audit WF-16): a job on the serial media queue (one GPU, shared with
// the DM model), kept as a row from queued to the DM's decision
// (src/lib/db/world-paint-jobs.ts). The finished picture waits beside the
// entry's own until the DM accepts it. A server with no image backend gets a
// failed job saying so, and nothing is queued. A second Paint while one is
// queued or working answers that one. Like every picture the server paints
// (portraits, covers, scenes, maps), it is not counted against the account's
// upload allowance, which is for files people send.
export const NO_IMAGE_BACKEND =
  "This server has no image backend set up, so nothing was painted. An admin can choose one in Admin > Image generation. Until then, Edit takes an uploaded picture.";

export type Painting = { job: PaintJob; already: boolean } | { error: string; status: number; job?: PaintJob };

// `partyWords`: paint a person or a place from these words alone, the ones
// the party may read of them ("Paint from this entry" on the Codex,
// src/lib/codex/codex.ts codexPictureWords), not from the GM's article, its
// one-line note or what the person does, which can be the story's secret.
export async function paintEntry(campaign: Campaign, ref: string, account: { id: string }, options: { partyWords?: string } = {}): Promise<Painting> {
  const { doc, entities } = worldView(campaign.id);
  const entity = entities.find((entry) => entry.ref === ref);
  if (!entity) return { error: "No such entry.", status: 404 };
  const previous = entity.portrait;
  if (!(await imagesAvailable())) {
    return { error: NO_IMAGE_BACKEND, status: 409, job: refusedPaintJob(campaign.id, ref, account.id, previous, NO_IMAGE_BACKEND) };
  }
  const running = paintStatus(campaign.id, ref, previous).jobs.find((job) => job.state === "queued" || job.state === "working");
  if (running) return { job: running, already: true };
  const opened = openPaintJob(campaign.id, ref, account.id, previous);
  if (opened.already) return opened;
  const type = typeFor(doc, entity.shelf, entity.entry.typeId);
  // A face is painted in the table's look for faces, as a portrait is
  // (issue 1237, src/lib/art-direction.ts portraitDirection); anything else
  // only takes the genre's name, or a relic comes out as a cloaked figure.
  const face = entity.shelf === "npc" ? portraitDirection(campaign.settings, presetFor(campaign.gameSettings), campaign.theme) : null;
  const style = face ? face.style : `${campaign.gameSettings.genre.replace(/_/g, " ")} setting`;
  // A face starts from who they are at a glance, which the Cast keeps beside
  // the words (issue 569: a woman painted as a man because only the tagline
  // and the article were read).
  const party = options.partyWords !== undefined && (entity.shelf === "npc" || entity.shelf === "location") ? options.partyWords : null;
  const npc = entity.shelf === "npc" ? getNpcById(parseRef(ref)?.id ?? "") : null;
  // What they do is left out of a picture painted from the party's words:
  // the codex never tells a player their trade (an assassin's).
  const who = npc ? npcIdentity({ gender: npc.gender, race: raceWords(npc.race), role: party === null ? npcRoleLabel(npc.role) : "" }) : "";
  // Only the words the party may read are painted: an article or a lore
  // body can fence a GM's secret (:::secret), and the picture may be shown
  // to the table, so the secret never reaches the prompt.
  const openText = party ?? lorePictureText(accountOf(entity), 2_000);
  const about = [who ? `${who}.` : "", party === null ? entity.tagline : "", openText].filter(Boolean).join(" ");
  // The table's boundary leaves out what it leaves out of every scene
  // (images.ts), and the creatures the project may not draw are left out
  // (docs/art/creature-art-guidance.md).
  const negative = lorePictureNegative(boundaryNegativeTerms(campaign.gameSettings.safety?.boundaries ?? "standard"));
  // A lore entry is painted from its own words in the look the table gave
  // its scenes (art-direction.ts), the picture its readers see beside the
  // text, rather than in a genre's name alone.
  // A place painted from the party's words is a landscape in that same look,
  // as a lore entry about a region is.
  const lore = entity.shelf === "lore" ? loreLook(campaign, lorePictureKind(type.loreCategory, type.id)) : party !== null && entity.shelf === "location" ? loreLook(campaign, "landscape") : null;
  const id = opened.job.id;
  void enqueueMediaJob(`world picture ${ref}`, async () => {
    // Cancelled while it waited: nothing to paint.
    if (!startPaintJob(id)) return;
    try {
      let prompt: string;
      let aspect: AspectPreset = entity.shelf === "location" ? "landscape" : "square";
      if (lore) {
        const english = await toEnglishForImage(campaign, { title: entity.name, text: lorePictureText(openText), look: lore.typed });
        prompt = lorePicturePrompt({ kind: lore.kind, title: english.title, text: english.text, style: lore.typed ? english.look : lore.style });
        if (lore.kind === "landscape") aspect = "landscape";
      } else {
        // A face's look may hold the table's own words (its typed style, its
        // theme), which need English too; the rest is English already.
        const english = await toEnglishForImage(campaign, { type: type.name, about, look: face?.typed ? style : "" });
        prompt = paintPrompt(entity.shelf, english.type, english.about, face?.typed ? english.look : style);
      }
      const image = await generateStoryImage(configuredDefaultStorySettings(), { prompt, mode: "fast", aspect, negative });
      finishPaintJob(id, copyIntoUploads(image.url).url);
    } catch (error) {
      console.error(`[worldforge] picture failed for ${ref}:`, error);
      failPaintJob(id, `The image backend did not paint it: ${pictureFailureReason(error)}`);
    }
    // A picture finished (or failed) after the request that asked for it:
    // the tools showing this entry hear of it now.
    const painted = parseRef(ref);
    if (painted) recordsChanged(campaign.id, painted.shelf, "world");
  });
  return opened;
}

// The look a lore entry is painted in: the table's scene style (its pick, or
// its setting's words), with the words a table typed itself kept apart for
// the English rewrite, and the framing its kind of entry gets.
function loreLook(campaign: Campaign, kind: LorePictureKind): { style: string; typed: string; kind: LorePictureKind } {
  const typed = typedStyle(campaign.settings, "scene");
  return {
    style: artDirection(campaign.settings, presetFor(settingHere(campaign))).scene,
    typed,
    kind,
  };
}

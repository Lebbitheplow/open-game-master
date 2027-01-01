import { fieldsByName } from "@/lib/dm/cast-foes";
import { recordRoll } from "@/lib/dm/roll-record";
import { checkParts, checkSaid, dieParts, dieSaid, npcTarget, saidCheckParts, sheetTarget } from "@/lib/roll-parts";
import { z } from "zod";
import { reactionBias } from "@/lib/dm/safety-logic";
import { reputationDcOffset } from "@/lib/dm/faction-logic";
import { standingWith } from "@/lib/dm/faction-standing";
import { getFaction } from "@/lib/db/factions";
import { getParty } from "@/lib/db/party";
import type { Campaign } from "@/lib/db/campaigns";
import { keptForNote } from "@/lib/dm/arc-secrets-logic";
import { getSheetById, sheetNamesById } from "@/lib/db/sheets";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { listActiveFacts } from "@/lib/db/facts";
import { renderWitnessNote } from "@/lib/dm/witness-logic";
import {
  describedAs,
  getNpcByName,
  rememberNpcAlias,
  listCastNpcs,
  listNpcs,
  nearestNpcName,
  patchNpcAgency,
  setNpcAttitude,
  setNpcPlace,
  setNpcStatBlock,
  setNpcState,
  upsertNpc,
  type Attitude,
  type Npc,
} from "@/lib/db/npcs";
import { plannedAttitude, type ArcNpc } from "@/lib/dm/arc-logic";
import { sameUnderTitle, withoutDeadNote } from "@/lib/dm/entity-logic";
import { companionNpcFor } from "@/lib/db/companion-npcs";
import { meetNpc } from "@/lib/dm/party-bonds";
import { attractionFromTold, attractionWords, openToMore, TOLD_ATTRACTION } from "@/lib/attraction";
import { owedAfter } from "@/lib/dm/amends-logic";
import { agencyFragment, derivePersonality, driftPersonality, nearestNpcHint } from "@/lib/dm/npc-logic";
import { ensureRelationship, patchRelationship } from "@/lib/db/relationships";
import {
  applyApproval,
  approvalRollModifier,
  demoteRomance,
  friendshipTier,
  SOCIAL_CHECK_SWING,
  TIER_LABEL,
} from "@/lib/dm/relationship-logic";
import { outwardApproval } from "@/lib/dm/scheme-logic";
import { publishRelationshipsUpdated } from "@/lib/dm/relationship-tools";
import type { DmTurn } from "@/lib/db/dm-turns";
import { TOLD_GENDER_HELP, TOLD_GENDERS, toldGender } from "@/lib/gender";
import { TOLD_RACE_HELP, raceWords, storedRace, unreadRace } from "@/lib/npc-race";
import { rollExpression } from "@/lib/dice";
import { swayUnasked } from "@/lib/dm/player-word";
import {
  approachSkill,
  reactionAttitude,
  resolveSocialCheck,
  socialCheckDc,
  ATTITUDE_SHOWS,
} from "@/lib/dm/social";
import { resolvedAdvantage, resolveRollExpression, resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { heldDieWaits, rollExtrasFor, spendRollCarriers } from "@/lib/dm/forced-save";
import { rollCharacterD20 } from "@/lib/dm/character-roll";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { blockNow, creatureBlockOf, creatureCalled, npcCreature } from "@/lib/dm/npc-creature";
import type { RollArgs } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { waypointProperty } from "@/lib/dm/waypoint-logic";
import { badArguments, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import { nameList } from "@/lib/dm/party-split-logic";
import { stepTakenThisExchange } from "@/lib/dm/step-exchange";
import { fittedText } from "@/lib/dm/fitted-text";
import { cowedWords, keptByParty, npcCowedBy, npcStateKeepsInView, npcStateWords } from "@/lib/dm/npc-state-logic";
import { getClock } from "@/lib/db/clock";
import { mindsNow } from "@/lib/dm/mind-hold";
import { attitudeUnder, beyondWords, charmFor, knownWords, mindWords, warmerThan, type MindHold } from "@/lib/dm/mind-hold-logic";
import { noteBelievedLie, socialEdge } from "@/lib/dm/genre-b-mystery-dossier";

// The social-interaction engine: NPC disposition was pure narration with no
// state, so a shopkeeper the party bullied yesterday greeted them warmly today
// and a Charisma check "succeeded" whenever the model felt like it. set_npc
// records who an NPC is and how they feel; npc_reaction seeds a first meeting
// from a real 2d6 roll; social_check runs a Persuasion/Deception/Intimidation
// check against a DC set by the current attitude and shifts that attitude on a
// decisive result. This module imports the roll engine and the sheet layer.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const SOCIAL_TOOL_NAMES = ["set_npc", "npc_reaction", "social_check"] as const;

const ATTITUDE_ENUM = ["hostile", "indifferent", "friendly"] as const;

export const socialTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "set_npc",
      description:
        "Register or update a named NPC the party deals with, so the server tracks who they are and their attitude. Call it again when the story itself (not a check) changes how they feel.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          ...waypointProperty,
          name: { type: "string", description: "The NPC's name, unique within the campaign." },
          attitude: {
            type: "string",
            enum: [...ATTITUDE_ENUM],
            description:
              "How they currently feel about the party. Default: 'indifferent'. On someone already registered it marks them met, their feelings tracked per character from then on: give it only for someone in the scene, never to preset how an unmet NPC feels.",
          },
          trait: {
            type: "string",
            description: "A short note on their personality or bond, for your own recall.",
          },
          location: { type: "string", description: "Where they are usually found." },
          gender: {
            type: "string",
            enum: [...TOLD_GENDERS],
            description: `${TOLD_GENDER_HELP} Give it when you register someone new; omit it on later calls.`,
          },
          race: { type: "string", description: TOLD_RACE_HELP },
          drawnTo: {
            type: "array",
            items: { type: "string", enum: TOLD_ATTRACTION },
            description: "Who they could fall for, once the story shows it. The first value given is kept.",
          },
          goal: {
            type: "string",
            description:
              "Something they mean to get done now (a scheme, an errand, a hunt), never a daily duty. The server advances it between chapters.",
          },
          ambition: {
            type: "string",
            description: "Their long-term defining want, once revealed.",
          },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "npc_reaction",
      description:
        "Roll a first-meeting reaction for a new NPC when it is uncertain how they take the party. The server rolls 2d6 plus modifier into a starting attitude and registers the NPC with it. Call it instead of simply deciding how a stranger feels; skip it when the story already fixes their stance (a sworn enemy, a hired ally). Someone already met or set is not rolled again: the result reports how they feel.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          ...waypointProperty,
          name: { type: "string", description: "The new NPC's name." },
          modifier: {
            type: "integer",
            minimum: -10,
            maximum: 10,
            description:
              "A small +/- for the situation (a good first impression, a fearsome reputation). Usually -2 to +2.",
          },
          trait: { type: "string", description: "Short personality note." },
          location: { type: "string", description: "Where they are found." },
          gender: { type: "string", enum: [...TOLD_GENDERS], description: TOLD_GENDER_HELP },
        },
        required: ["name", "gender"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "social_check",
      description:
        "Resolve one character trying to sway a tracked NPC with words: friendly is easy, hostile is hard, and the attitude shifts at most once per exchange. Call it BEFORE narrating how the NPC responds; narrate exactly what it reports. The NPC must already exist (set_npc or npc_reaction first).",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          ...waypointProperty,
          characterId: { type: "string", description: "Exact characterId from GAME STATE." },
          npc: { type: "string", description: "The exact name of the tracked NPC." },
          approach: {
            type: "string",
            enum: ["persuade", "deceive", "intimidate"],
            description: "How they try to sway the NPC; picks the skill rolled.",
          },
          reason: { type: "string", description: "Short note on what they want from the NPC." },
        },
        required: ["characterId", "npc", "approach"],
      },
    },
  },
];

// ---- agency bootstrap shared by set_npc and npc_reaction ----

// The plan's person somebody is, or undefined: by the same name, by a name the
// row already answers to, or by the row's name with a title beside it that the
// row's own words bear out.
export function plannedPerson(campaign: Pick<Campaign, "storyArc">, person: { name: string; aliases: readonly string[]; described: string }): ArcNpc | undefined {
  // A planned name's note that they are dead is no part of the name
  // (entity-logic.ts withoutDeadNote).
  const answersTo = new Set([person.name, ...person.aliases].map((name) => textKey(withoutDeadNote(name).name)));
  return campaign.storyArc?.cast?.find((entry) => {
    const planned = withoutDeadNote(entry.name).name;
    return entry.status !== "gone" && (answersTo.has(textKey(planned)) || sameUnderTitle({ name: planned, described: entry.role }, { name: person.name, described: person.described }));
  });
}

// The attitude the plan starts one of its people with, or undefined for
// anybody else (arc-logic.ts plannedAttitude).
function attitudeInPlan(campaign: Pick<Campaign, "storyArc">, name: string, described: string): Attitude | undefined {
  const planned = plannedPerson(campaign, { name, aliases: [], described });
  return planned && campaign.storyArc ? plannedAttitude(campaign.storyArc, planned) : undefined;
}

// Fills in what registration can derive for free: a deterministic starting
// personality, the session goal / ambition the model supplied, and a link
// to the story arc's planned cast when the name matches (which also seeds
// the ambition from the cast agenda the arc pass wrote).
function bootstrapAgency(
  campaign: Pick<Campaign, "storyArc">,
  npc: Npc,
  supplied: { goal?: string; ambition?: string },
): Npc {
  const patch: Parameters<typeof patchNpcAgency>[1] = {};
  if (!npc.agency.personality) {
    patch.personality = derivePersonality(npc.name, npc.attitude, npc.trait);
  }
  // The plan's person ("Ferryman Corl" for Corl, "a weathered old ferryman"): the
  // planner named the cast after the table had met them, and a second row
  // was made for the longer name (arc run 2026-12-26, F207). A planned name's
  // note that they are dead is, once linked, their condition.
  // Found by name every time, not only for a row with no link yet: a sequel
  // numbers its cast from one again, so a link made under the last saga
  // names somebody else's entry in this one (the run's Vesh was linked to
  // the entry that had become her dead mentor's, arc run 2026-12-26).
  const named = plannedPerson(campaign, { name: npc.name, aliases: npc.aliases, described: describedAs(npc) });
  const cast = named && named.id !== npc.arcCastId ? named : undefined;
  if (cast) {
    patch.arcCastId = cast.id;
    const planned = withoutDeadNote(cast.name);
    // Their planned name is another name of theirs from here on.
    rememberNpcAlias(npc.id, cast.name);
    if (planned.dead && npc.state.condition !== "dead") {
      setNpcState(npc.id, { ...npc.state, condition: "dead" });
    }
  }
  const goals = { ...npc.agency.goals };
  let goalsChanged = false;
  if (supplied.goal?.trim()) {
    const text = supplied.goal.trim().slice(0, 200);
    if (goals.session?.text !== text) {
      goals.session = { text, progress: 0, target: 3 };
      goalsChanged = true;
    }
  }
  const ambition = supplied.ambition?.trim() || (!goals.ambition ? cast?.agenda?.trim() : "");
  if (ambition && goals.ambition !== ambition) {
    goals.ambition = ambition.slice(0, 300);
    goalsChanged = true;
  }
  if (goalsChanged) {
    patch.goals = goals;
  }
  if (!Object.keys(patch).length) {
    return npc;
  }
  return patchNpcAgency(npc.id, patch) ?? npc;
}

// Someone a line of narration was given to who has no row yet (one of the
// story plan's cast, or a newcomer the prose names), registered as set_npc
// registers a name with nothing more said: the narrator brought them on stage
// without the call, and a speaker with no row has no face, no voice and no
// place in the people panel (issue 1027). A planned person is linked to the
// plan's cast and starts as it plans them; anybody else's attitude stays the
// default until the story or a social_check moves it.
export function registerSpeakingNpc(campaign: Pick<Campaign, "id" | "storyArc">, name: string): Npc {
  return bootstrapAgency(campaign, upsertNpc({ campaignId: campaign.id, name, ...(getNpcByName(campaign.id, name) ? {} : { attitude: attitudeInPlan(campaign, name, "") }) }), {});
}

// ---- set_npc ----

const setNpcSchema = z.object({
  name: z.string().min(1).max(80),
  attitude: z.enum(["hostile", "indifferent", "friendly"]).optional(),
  trait: fittedText(300).optional(),
  location: z.string().max(120).optional(),
  gender: z.enum(TOLD_GENDERS).optional(),
  race: z.string().max(40).optional(),
  drawnTo: z.array(z.string().max(40)).max(6).optional(),
  goal: fittedText(300).optional(),
  ambition: fittedText(300).optional(),
});

export function handleSetNpc(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof setNpcSchema>;
  try {
    args = setNpcSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: set_npc needs at least a name.", error, rawArguments);
  }
  // gender is optional so an update need not restate it, which leaves a
  // registration free to forget it: the result then asks, never refuses.
  const before = getNpcByName(campaign.id, args.name, args.trait ?? "");
  const untold = !args.gender && !before;
  // A friend by a spell is not written down as one: the spell's end would leave
  // them the party's friend for good (epic run 2027-01-01, #13).
  const charmed = before?.state.minds?.length ? mindsNow(campaign.id, before).find((hold) => hold.kind === "friend" || hold.kind === "indifferent") : undefined;
  const spellbound = charmed && before && args.attitude && warmerThan(args.attitude, before.attitude) ? charmed : undefined;
  if (spellbound) {
    args = { ...args, attitude: undefined };
  }
  // A race the SRD list does not have is left unrecorded and said so, never
  // refused: registering the NPC matters more than their face. One who is no
  // person has a stat block instead of a race (issue 1785).
  const unread = unreadRace(args.race);
  const creature = unread ? creatureCalled(campaign, args.race ?? "") : null;
  const unknownRace = unread && !creature;
  const recorded = bootstrapAgency(
    campaign,
    upsertNpc({
      campaignId: campaign.id,
      name: args.name,
      // Somebody of the plan's cast, new here with nothing said of how they
      // feel, starts as the plan has them.
      attitude: args.attitude ?? (before ? undefined : attitudeInPlan(campaign, args.name, args.trait ?? "")),
      trait: args.trait,
      location: args.location,
      gender: toldGender(args.gender),
      race: storedRace(args.race),
      // Written once (upsertNpc): the first answer is who they are.
      attraction: attractionFromTold(args.drawnTo),
    }),
    { goal: args.goal, ambition: args.ambition },
  );
  // A block an author gave them stays: the story's word fills a blank.
  const registered = creature && !recorded.statBlock ? (setNpcStatBlock(recorded.id, creature.slug) ?? recorded) : recorded;
  // Told what an ally is once the fight is on, their row is it from here.
  const stands = creatureBlockOf(campaign, registered);
  const inFight = stands !== null && blockNow(campaign, registered.id, stands);
  if (inFight) {
    publishEncounter(campaign.id);
  }
  // The story bringing someone already registered into the party's dealings
  // (issue 580): an attitude it shifts, or one given for someone the party
  // has not met yet (the patron a bundle prepared as friendly, now
  // travelling with them). That is meeting them: marked met, as Npc.metAt
  // always said an attitude the story shifted would, and every character's
  // bond with them opens. Never on the first registration, which is also how
  // the GM notes a villain or a patron the party has only heard of.
  // A restated "indifferent" is the default, which says nothing about the
  // scene, so it alone is not a meeting: a stranger stays one for the
  // reaction roll.
  const shifted = Boolean(before && args.attitude && (args.attitude !== before.attitude || (!before.metAt && args.attitude !== "indifferent")));
  // The story moving how they feel ends a threat's hold on them: they are no
  // longer only cowed (social_check intimidate, npc-state-logic.ts).
  if (before?.state.cowed && args.attitude && args.attitude !== before.attitude) {
    const { cowed: lifted, ...rest } = before.state;
    void lifted;
    setNpcState(before.id, rest);
  }
  const met = shifted ? meetNpc(campaign, registered, true) : { npc: registered, opened: 0 };
  if (met.opened) {
    publishRelationshipsUpdated(campaign.id);
  }
  const npc = met.npc;
  const parted = before && args.location ? partedFromParty(campaign, before, args.location) : "";
  return {
    ok: true,
    npc: npc.name,
    attitude: npc.attitude,
    ...(npc.agency.goals.session ? { goal: npc.agency.goals.session.text } : {}),
    note: `${npc.name} is tracked as ${npc.attitude}. Their attitude persists until the story or a social_check changes it.${
      spellbound ? ` The warmer attitude was not written down: ${npc.name} is ${mindWords(spellbound, getClock(campaign.id).instant)}. Their own attitude comes back when it ends.` : ""
    }${parted}${
      shifted ? ` The party has met them now, and how ${npc.name} feels about each character is tracked from here.` : ""
    }${before ? "" : keptForNote(campaign.storyArc, npc.name)}${untold ? " Their gender is not recorded: pass gender on a set_npc for them (Unknown if the story has not shown it)." : ""}${
      creature ? ` They are a creature (${creature.name}) and fight with its own stat block, on whichever side they stand.` : ""
    }${inFight ? ` ${npc.name} is the ${stands?.name} in this fight too, from now on.` : ""}${
      unknownRace ? ` "${args.race}" is not a race the server knows, so none is recorded; give one of the SRD races (human, elf, dwarf, half-orc...) or omit it.` : ""
    }`,
  };
}

// Someone set down at a place the party is not, while the record had them
// travelling with it: they stay there. withParty kept would walk them to
// the party's next place on its next move and stand them in its fights
// there, which is how a magistrate left at the lock workshop, and the
// prisoner she held, turned up at every fight after it (issue 1466). A
// prisoner of the party goes where it goes all the same: what to send
// for them is said. "" when nothing changes.
function partedFromParty(campaign: Campaign, before: Npc, location: string): string {
  const party = [...sheetNamesById(campaign.id).values()];
  // "With the party", "on the road with Mike": a place that says it is
  // the party's own.
  if (!textKey(location) || containsPhrase(location, "party") || party.some((name) => containsPhrase(location, name))) {
    return "";
  }
  const partyPlaces = [getCurrentLocation(campaign.id)?.name ?? "", ...getParty(campaign.id).away.map((group) => group.place)].filter((place) => textKey(place));
  if (!partyPlaces.length || partyPlaces.some((place) => containsPhrase(location, place) || containsPhrase(place, location))) {
    return "";
  }
  if (before.state.withParty) {
    setNpcState(before.id, { ...before.state, withParty: false });
    // Their own prisoners are where they are: the magistrate's prisoner
    // stays in her custody at the workshop.
    const names = new Set([before.name, ...before.aliases].map(textKey));
    for (const held of listNpcs(campaign.id)) {
      if (held.id !== before.id && held.state.custody === "captive" && !held.state.withParty && names.has(textKey(held.state.heldBy))) {
        setNpcPlace(held.id, { location });
      }
    }
    return ` They no longer travel with the party, and nor do the prisoners they hold: they stay at ${location.trim()} when it moves on, and are in no fight of its elsewhere. If they do go along, send npc_state withParty true.`;
  }
  if (before.state.custody === "captive" && keptByParty(before.state.heldBy, party)) {
    return ` They are still the party's prisoner on the record and go where it goes: if they were handed over or left at ${location.trim()}, send npc_state with heldBy for whoever holds them now, or custody free.`;
  }
  return "";
}

// ---- npc_reaction ----

const reactionSchema = z.object({
  name: z.string().min(1).max(80),
  modifier: z.coerce.number().int().min(-10).max(10).optional(),
  trait: fittedText(300).optional(),
  location: z.string().max(120).optional(),
  gender: z.enum(TOLD_GENDERS),
});

export function handleNpcReaction(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
): ToolResult {
  let args: z.infer<typeof reactionSchema>;
  try {
    args = reactionSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: npc_reaction needs a name and a gender (Female, Male, Nonbinary or Unknown).", error, rawArguments);
  }
  // A reaction roll decides how a stranger takes the party, once. Someone
  // the party has dealt with keeps the attitude play gave them, and so does
  // someone whose attitude was set before they were met (the story's
  // villain, the author's patron, a friendly keeper): only a stranger whose
  // attitude is still the default is rolled. A known name is answered with
  // how they feel, not refused, since the model asked how to play them.
  const known = getNpcByName(campaign.id, args.name);
  if (known && (known.metAt || known.attitude !== "indifferent")) {
    const met = meetNpc(
      campaign,
      upsertNpc({ campaignId: campaign.id, name: args.name, trait: args.trait, location: args.location, gender: toldGender(args.gender) }),
    );
    if (met.opened) {
      publishRelationshipsUpdated(campaign.id);
    }
    const npc = met.npc;
    return {
      ok: true,
      npc: npc.name,
      attitude: npc.attitude,
      rolled: false,
      note: known.metAt
        ? `${npc.name} already knows the party and is ${npc.attitude}; a first impression is not rolled twice. Narrate them true to it: a social_check, or set_npc when the story itself changes how they feel, moves it.`
        : `${npc.name}'s attitude was already set before this meeting: ${npc.attitude}. ${ATTITUDE_SHOWS[npc.attitude]} Narrate the greeting in that light: a social_check, or set_npc when the story itself changes how they feel, moves it.`,
    };
  }
  // Somebody the plan already knows is not a stranger to be rolled for.
  const planned = plannedPerson(campaign, { name: known?.name ?? args.name, aliases: known?.aliases ?? [], described: known ? describedAs(known) : (args.trait ?? "") });
  if (planned && campaign.storyArc) {
    const attitude = plannedAttitude(campaign.storyArc, planned);
    const met = meetNpc(campaign, upsertNpc({ campaignId: campaign.id, name: args.name, attitude, trait: args.trait, location: args.location, gender: toldGender(args.gender) }));
    if (met.opened) {
      publishRelationshipsUpdated(campaign.id);
    }
    const npc = bootstrapAgency(campaign, met.npc, {});
    return {
      ok: true,
      npc: npc.name,
      attitude,
      rolled: false,
      note: `${npc.name} is one of the story's own people${planned.role ? ` (${planned.role})` : ""}, so nothing was rolled: the plan starts them ${attitude} toward the party. ${ATTITUDE_SHOWS[attitude]}${planned.agenda ? ` Secret, what they want: ${planned.agenda.replace(/[.\s]+$/, "")}.` : ""} Narrate the greeting true to that, and give none of the secret away.`,
    };
  }
  const modifier = args.modifier ?? 0;
  // A penalty is written as 2d6-3, never 2d6+-3, which no dice parser reads.
  const outcome = rollExpression(modifier ? `2d6${modifier < 0 ? "-" : "+"}${Math.abs(modifier)}` : "2d6");
  recordRoll({
    campaignId: campaign.id,
    characterId: null,
    requestedBy: "dm",
    kind: "custom",
    parts: dieParts(dieSaid("reaction_roll", { of: npcTarget({ name: args.name }) })),
    result: outcome,
    turn,
    // Thrown here, on the server's dice.
    landing: null,
  });
  // Strictness leans the stranger a step (docs/vtt-parity-implementation-
  // plan.md 9.2): warmer when lenient, warier when harsh.
  const attitude = shiftAttitude(reactionAttitude(outcome.total), reactionBias(campaign.gameSettings.gm?.strictness ?? "standard"));
  const registered = upsertNpc({
    campaignId: campaign.id,
    name: args.name,
    attitude,
    trait: args.trait,
    location: args.location,
    gender: toldGender(args.gender),
  });
  // The roll is the meeting, and every character's bond with them opens.
  const met = meetNpc(campaign, registered);
  if (met.opened) {
    publishRelationshipsUpdated(campaign.id);
  }
  const npc = bootstrapAgency(campaign, met.npc, {});
  return {
    ok: true,
    npc: npc.name,
    roll: outcome.total,
    attitude,
    note: `${npc.name} reacts as ${attitude} (2d6${modifier ? ` with ${modifier >= 0 ? "+" : ""}${modifier}` : ""} = ${outcome.total}), which outranks the trait you gave them. ${ATTITUDE_SHOWS[attitude]} Narrate the greeting in that light.`,
  };
}

// ---- social_check ----

const socialCheckSchema = z.object({
  characterId: z.string(),
  npc: z.string().min(1),
  approach: z.enum(["persuade", "deceive", "intimidate"]),
  reason: z.string().optional(),
});

export function handleSocialCheck(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: z.infer<typeof socialCheckSchema>;
  try {
    args = socialCheckSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: social_check needs characterId, npc, and approach.", error, rawArguments);
  }
  const stale = resolveSheetRef(args.characterId, sheets, sheetsById);
  const sheet = stale ? getSheetById(stale.id) ?? stale : null;
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, sheets);
  }
  // Swaying answers an attempt; a player who only asked a question or
  // listened made none, and is answered in character
  // (src/lib/dm/player-word.ts).
  const unasked = swayUnasked(campaign.id, turn, sheet, approachSkill(args.approach) ?? undefined);
  if (unasked) {
    return unasked;
  }
  // A lasting companion is reached through the row behind their sheet
  // (#503 Phase 0.1), so a companion can be talked round like anyone else.
  const companion = sheets.find((entry) => entry.isCompanion && textKey(entry.name) === textKey(args.npc));
  const npc = (companion ? companionNpcFor(companion) : null) ?? getNpcByName(campaign.id, args.npc);
  if (!npc) {
    return {
      error: `No tracked NPC named "${args.npc}".${nearestNpcHint(nearestNpcName(campaign.id, args.npc))} Register them with set_npc or npc_reaction first.`,
      retry: true,
    };
  }
  const skill = approachSkill(args.approach);
  if (!skill) {
    return { error: "approach must be persuade, deceive, or intimidate.", retry: true };
  }

  // Held carriers (Bardic Inspiration, Help, Guidance) and lasting effects
  // ride this check like any other, and the carrier is spent by it.
  // A faction's member leans on the party's standing with that faction
  // (docs/vtt-parity-implementation-plan.md section 6).
  // A god's priest leans on the speaker's own favour with that god.
  const order = npc.factionId ? getFaction(npc.factionId) : null;
  const factionOffset = order && order.campaignId === campaign.id ? reputationDcOffset(standingWith(campaign.id, order, sheet.id)) : 0;
  // The files a mystery character keeps on this person (genre-b-mystery-dossier.ts).
  const edge = socialEdge(campaign.id, sheet, npc.name, args.approach);
  // What a spell has made of them (mind-hold.ts): nobody talks a sleeper round,
  // one who obeys needs no talking, and the charmer finds a friend.
  const minds = mindsNow(campaign.id, npc);
  const spell = mindsAtCheck(npc.name, npc.attitude, minds, sheet, getClock(campaign.id).instant);
  if ("error" in spell) {
    return spell;
  }
  const facing = spell.attitude;
  const reasons = [...(edge.advantage ? [edge.notes[0]] : []), ...(spell.advantage ? [spell.advantage] : [])];
  const dc = Math.max(5, socialCheckDc(facing) + factionOffset + edge.dcShift);
  const waits = heldDieWaits(sheet, dc);
  // The check is made with them, so what rides a check with their kind
  // rides it (a Belt of Dwarvenkind with a dwarf, issue #1416).
  const resolved = resolveRollExpression(
    { kind: "skill_check", skill, creature: npcCreature(campaign, npc), ...(reasons.length ? { advantage: "advantage", advantageReason: reasons[0] } : {}) } as unknown as RollArgs,
    sheet,
    { ...rollExtrasFor(campaign, sheet, "skill_check"), keepHeldDie: waits },
  );
  if ("error" in resolved || "autoFail" in resolved) {
    return "error" in resolved ? resolved : { error: `${sheet.name} cannot make that check.`, refused: "rules" };
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  // Attitude is how this NPC feels about the PARTY; the approval meter is how
  // they feel about THIS character. Standing with someone makes them easier
  // to sway, bounded to +/-4 so a friendship never trivializes a hard ask.
  const relationship = ensureRelationship({
    campaignId: campaign.id,
    characterId: sheet.id,
    characterName: sheet.name,
    subjectKind: npc.companionSheetId ? "companion" : "npc",
    subjectName: npc.name,
    subjectId: companion?.id ?? npc.id,
  });
  // An NPC keeping up an act is swayed as the warmth they show would be
  // (src/lib/dm/scheme-logic.ts): the roll's modifier is on the table.
  const standing = approvalRollModifier(outwardApproval(relationship));
  const standingModifier = spell.befriended ? Math.max(0, standing) : standing;
  // "Aria: persuasion on Mira", said in fields.
  const parts = saidCheckParts(resolved.parts ?? checkParts({ skill }), checkSaid("sway", { of: npcTarget(npc) }), sheetTarget(sheet));
  // The player's own d20 (src/lib/dm/character-roll.ts): on physical dice
  // they roll it (issue #896), and a roll that falls short waits on what
  // they hold.
  const rolled = rollCharacterD20(campaign, sheet, {
    kind: "skill_check",
    expression: standingModifier === 0 ? resolved.expression : `${resolved.expression}${standingModifier > 0 ? "+" : ""}${standingModifier}`,
    advantage: resolvedAdvantage(resolved),
    parts,
    dc,
    ...(args.reason ? { reason: args.reason } : {}),
    settleHeldDie: waits,
  });
  recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "skill_check",
    advantage: resolvedAdvantage(resolved),
    parts,
    dc,
    result: rolled,
    turn,
  });
  // Talking someone round, or failing to, is dealing with them; the first
  // time opens every character's bond with them, not only this one's.
  if (meetNpc(campaign, npc).opened) {
    publishRelationshipsUpdated(campaign.id);
  }

  const outcome = resolveSocialCheck(rolled.total - edge.dcShift, facing, skill);
  if (outcome.success && args.approach === "deceive") {
    noteBelievedLie(campaign, sheet, npc);
  }
  // The one-shift-per-exchange guard: an attitude that already moved this
  // turn does not move again, so the model cannot ratchet a hostile NPC to
  // friendly with a burst of checks in a single reply. At the console every
  // call is a fresh turn, so a person could run the check again until it
  // moved them all the way; there the shift holds until the GM's next
  // narration (issue 638's guard, src/lib/dm/step-exchange.ts).
  const alreadyShifted = stepTakenThisExchange(campaign.id, npc.lastShiftTurn, turn);
  let finalAttitude = facing;
  let shifted = false;
  let approval = relationship.approval;
  if (spell.borrowed) {
    // How they take it is the spell's doing, and is over when the spell is:
    // nothing of it is written down as their own.
  } else if (outcome.shifted && !alreadyShifted) {
    const updated = setNpcAttitude(npc.id, outcome.attitude, turn.id);
    if (updated) {
      finalAttitude = updated.attitude;
      shifted = true;
      // A decisive exchange moves this character's own standing with them and
      // drifts the NPC's personality, under the same per-exchange guard.
      // Being talked around warms someone; being bullied or caught out does
      // the opposite, and the meter is where that is remembered.
      approval = applyApproval(
        approval,
        outcome.direction === "down" ? -SOCIAL_CHECK_SWING : SOCIAL_CHECK_SWING,
      );
      // Being bullied is a wrong an amends can repair (issue 642).
      const moved = patchRelationship(relationship.id, { approval, owed: owedAfter(relationship.owed, approval - relationship.approval) });
      // A romance the meter no longer holds slips back, as it does under a
      // beat (beat-landing.ts): bullied below a rung's grace, a courtship
      // stayed "courting" until some later beat noticed (issue 640). An act
      // reads the warmth it shows, which the patch moved with the meter.
      if (moved && moved.romance !== "none") {
        patchRelationship(moved.id, { romance: demoteRomance(moved.romance, outwardApproval(moved)) });
      }
      publishRelationshipsUpdated(campaign.id);
      const personality =
        npc.agency.personality ?? derivePersonality(npc.name, npc.attitude, npc.trait);
      patchNpcAgency(npc.id, {
        personality: driftPersonality(personality, args.approach, outcome.direction ?? "up"),
      });
    }
  } else if ((outcome.soured || outcome.warmed) && !alreadyShifted) {
    // The attitude holds, and this character's own standing with them moves:
    // half a swing for a plain win, a whole one for a refusal that stung.
    setNpcAttitude(npc.id, npc.attitude, turn.id);
    approval = applyApproval(approval, outcome.warmed ? Math.ceil(SOCIAL_CHECK_SWING / 2) : -SOCIAL_CHECK_SWING);
    const moved = patchRelationship(relationship.id, { approval, ...(outcome.soured ? { owed: owedAfter(relationship.owed, approval - relationship.approval) } : {}) });
    if (moved && moved.romance !== "none") {
      patchRelationship(moved.id, { romance: demoteRomance(moved.romance, outwardApproval(moved)) });
    }
    publishRelationshipsUpdated(campaign.id);
  } else if (outcome.resented && !alreadyShifted) {
    // Bullied into it: what a decisive persuasion would have warmed, a
    // decisive threat costs, in this character's own standing with them and
    // in their composure. The attitude holds, and the turn is stamped so one
    // exchange is resented once.
    setNpcAttitude(npc.id, npc.attitude, turn.id);
    approval = applyApproval(approval, -SOCIAL_CHECK_SWING);
    const moved = patchRelationship(relationship.id, { approval, owed: owedAfter(relationship.owed, approval - relationship.approval) });
    if (moved && moved.romance !== "none") {
      patchRelationship(moved.id, { romance: demoteRomance(moved.romance, outwardApproval(moved)) });
    }
    publishRelationshipsUpdated(campaign.id);
    patchNpcAgency(npc.id, { personality: driftPersonality(npc.agency.personality ?? derivePersonality(npc.name, npc.attitude, npc.trait), "intimidate", "down") });
  }
  // Cowed while the threat holds, which is while the party is still where
  // it was made (npc-state-logic.ts npcCowedBy): GAME STATE keeps saying so,
  // so the next turn does not play them as won over. Being swayed another
  // way, or a threat that fails, lifts it.
  const state = getNpcByName(campaign.id, npc.name)?.state ?? npc.state;
  if (outcome.complies) {
    setNpcState(npc.id, { ...state, cowed: { by: sheet.name, place: getCurrentLocation(campaign.id)?.name ?? "" } });
  } else if (state.cowed && (args.approach === "intimidate" || outcome.success)) {
    const { cowed: lifted, ...rest } = state;
    void lifted;
    setNpcState(npc.id, rest);
  }

  return {
    ok: true,
    npc: npc.name,
    character: sheet.name,
    skill,
    roll: rolled.total,
    ...(standingModifier !== 0 ? { standingModifier } : {}),
    dc,
    success: outcome.success,
    startingAttitude: facing,
    attitude: finalAttitude,
    attitudeShifted: shifted ? outcome.direction : null,
    ...(outcome.complies ? { complies: true } : {}),
    standing: friendshipTier(approval),
    ...(edge.notes.length || spell.advantage ? { features: [...edge.notes, ...(spell.advantage ? [spell.advantage] : [])] } : {}),
    note: buildSocialNote(sheet.name, npc.name, outcome.success, shifted, finalAttitude, outcome.direction, !spell.borrowed && alreadyShifted && outcome.shifted, approval, turn.actor === "human_dm", outcome.complies) + spell.note,
  };
}

// How a spell on their mind meets this hero's check: refused, or the attitude
// they meet them with, the charmer's advantage, and what the note adds.
function mindsAtCheck(
  name: string,
  attitude: Attitude,
  minds: readonly MindHold[],
  sheet: CharacterSheet,
  now: number,
): ToolError | { attitude: Attitude; advantage: string | null; befriended: boolean; borrowed: boolean; note: string } {
  const deaf = beyondWords(minds);
  if (deaf) {
    return { error: `${name} is ${mindWords(deaf, now)}, so there is nobody to talk round. Nothing was rolled.`, refused: "rules" };
  }
  const ordered = minds.find((hold) => hold.kind === "obeys" && hold.byId === sheet.id);
  if (ordered) {
    return { error: `${name} is under ${sheet.name}'s ${ordered.spell} and does as ordered: no check is made for it. Tell what they do. Nothing was rolled.`, refused: "rules" };
  }
  const charm = charmFor(minds, sheet.id);
  const facing = attitudeUnder(attitude, minds, sheet.id);
  const befriended = charm?.kind === "friend";
  const borrowed = befriended || facing !== attitude;
  return {
    attitude: facing,
    advantage: charm ? `${name} is charmed by ${sheet.name} (${charm.spell}): advantage on social checks` : null,
    befriended,
    borrowed,
    note: borrowed ? ` That is the spell's doing: ${name}'s own attitude toward the party is still ${attitude}, and comes back when it ends.` : "",
  };
}

function buildSocialNote(
  character: string,
  npc: string,
  success: boolean,
  shifted: boolean,
  attitude: Attitude,
  direction: "up" | "down" | null,
  guarded: boolean,
  approval: number,
  // A person at the console is told when the attitude can move again.
  atConsole = false,
  // An intimidation that worked.
  complies = false,
): string {
  // A failed check has to reach the table: a failed Persuasion was answered
  // by the person "standing at the gap, watching", and the players never
  // learned they had been refused (arc run 2026-12-26, F180).
  const base = complies
    ? `${character} cows ${npc}: the check beats the DC. ${npc} does what was demanded, unwilling, while the threat holds (while ${character} is here to make it good), out of fear and not goodwill. Their attitude toward the party stays ${attitude}: never narrate them as won over or as a friend.`
    : success
      ? `${character} gets through to ${npc}: the check beats the DC. Narrate ${npc} yielding as far as ${attitude} disposition allows.`
      : `${character} fails to sway ${npc}. Narrate ${npc} refusing, in words or in what they do, so the table sees the answer.`;
  const standing = ` ${npc} stands ${TIER_LABEL[friendshipTier(approval)]} toward ${character} personally.`;
  if (shifted) {
    return `${base} ${npc} is now ${attitude} toward the party (${direction === "up" ? "warmer" : "more hostile"}).${standing}`;
  }
  if (guarded) {
    return atConsole
      ? `${base} ${npc}'s attitude already moved this scene, so it holds at ${attitude} until your next narration.${standing}`
      : `${base} ${npc}'s attitude already moved this exchange, so it holds at ${attitude}.${standing}`;
  }
  return `${base}${standing}`;
}

// A compact roster for the GAME STATE block: tracked NPCs, their attitude
// toward the party, and a bounded agency fragment (personality leans, goals,
// pressure). How they feel about individual characters is the approval meter
// and renders in its own section.
// `romance`: who they are drawn to rides only at a romance table.
export function npcRosterForPrompt(campaignId: string, options: { romance?: boolean } = {}): Array<{
  name: string;
  attitude: Attitude;
  trait: string;
  location: string;
  agency: string;
  aliases: string[];
  witnessNote: string;
  statBlock: string;
  fitted: boolean;
  identity: string;
  state: string;
  inView: boolean;
  met: boolean;
}> {
  // Facts are read once for the whole roster; witness notes are per-NPC.
  const facts = listActiveFacts(campaignId).map((fact) => ({
    category: fact.category as string,
    subject: fact.subject,
    fact: fact.fact,
    witnessedBy: fact.witnessedBy,
  }));
  // While the party is split up, who each group elsewhere is, by its place:
  // an NPC who travels with the party and stands there is with them, and not
  // in the scene (npc-state-logic.ts npcStateWords).
  const now = getClock(campaignId).instant;
  const names = sheetNamesById(campaignId);
  const groups = getParty(campaignId).away.map((group) => ({ place: textKey(group.place), who: nameList(group.ids.flatMap((id) => names.get(id) ?? [])) }));
  const apartFrom = (npc: Npc) => (npc.state.withParty && npc.location.trim() ? (groups.find((group) => group.place && group.who && group.place === textKey(npc.location))?.who ?? "") : "");
  // Archived NPCs stay out of the prompt until someone names them again
  // (src/lib/dm/npc-archive-logic.ts). They are never deleted. A companion
  // in the party is in the Party block, not here.
  const partyPlace = getCurrentLocation(campaignId)?.name ?? "";
  // Where the party has stood: someone there has been met, rolls or not.
  const here = new Set(listLocations(campaignId).filter((place) => place.visited || place.isCurrent).map((place) => textKey(place.name)));
  return listCastNpcs(campaignId)
    .filter((npc) => !npc.archived)
    .map((npc) => ({
    name: npc.name,
    attitude: npc.attitude,
    trait: npc.trait,
    location: npc.location,
    agency: agencyFragment(npc.agency),
    // Other spellings this NPC has answered to, so the model knows the
    // short form in the transcript and the full name here are one person.
    aliases: npc.aliases,
    // What this NPC has no on-screen reason to know (witness-logic.ts).
    witnessNote: renderWitnessNote(npc.name, facts),
    // The stat block they fight with (start_encounter takes their name).
    statBlock: npc.statBlock,
    // Hostile with none: start_encounter takes their name all the same and
    // fits a block to the party (src/lib/dm/cast-foes.ts, issue 1567).
    fitted: !npc.statBlock && npc.attitude === "hostile" && fieldsByName(npc),
    // Their gender and their people, and at a romance table who they are
    // drawn to (issue 501), so romance follows who people are and the
    // narration does not call the elf whose face the board draws a human.
    // Blank says nothing.
    identity: npcIdentity(npc, options.romance ?? false),
    // Prisoner, bound, down, with the party (npc_state): said every turn, so
    // nobody forgets the man tied on the cart (src/lib/dm/npc-state-logic.ts).
    // And cowed, while the threat that cowed them holds.
    state: [npcStateWords(npc.state, apartFrom(npc)), ...[npcCowedBy(npc.state, partyPlace, (a, b) => textKey(a) === textKey(b))].flatMap((by) => (by ? [cowedWords(by)] : [])), ...mindsNow(campaignId, npc).map((hold) => mindWords(hold, now)), ...(npc.state.known ? [knownWords(npc.state.known)] : [])].filter(Boolean).join(", "),
    inView: npcStateKeepsInView(npc.state),
    met: Boolean(npc.metAt) || npcStateKeepsInView(npc.state) || Boolean(npc.location && here.has(textKey(npc.location))),
  }));
}

function npcIdentity(npc: Npc, romance: boolean): string {
  const drawn = romance ? attractionWords(npc.attraction) : "";
  // Romance is exclusive unless someone is open to more (issue 642).
  const open = romance && openToMore(npc.attraction) ? "open to more than one partner" : "";
  return [npc.gender, raceWords(npc.race), drawn ? `drawn to ${drawn}` : "", open].filter(Boolean).join(", ");
}

const ATTITUDE_LADDER = ["hostile", "indifferent", "friendly"] as const;

function shiftAttitude(attitude: (typeof ATTITUDE_LADDER)[number], steps: number): (typeof ATTITUDE_LADDER)[number] {
  const index = Math.max(0, Math.min(ATTITUDE_LADDER.length - 1, ATTITUDE_LADDER.indexOf(attitude) + steps));
  return ATTITUDE_LADDER[index];
}

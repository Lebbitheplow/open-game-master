import { z } from "zod";
import { wordedCard } from "@/lib/dm/roll-card";
import { initiativeParts } from "@/lib/roll-parts";
import { allocateSeq, campaignSeats, countPartySlots, type Campaign } from "@/lib/db/campaigns";
import { createSheet, getSheetById, listSheets, markSheetAsCompanion, recordFormerSheetIds, setCompanionCommander } from "@/lib/db/sheets";
import { defaultCommander } from "@/lib/dm/companion-command";
import { createCompanionUser, deleteCompanionUser } from "@/lib/db/users";
import {
  endRelationshipsWithSubject,
  partRelationshipsWithSubject,
  rejoinRelationshipsWithSubject,
  returnRelationshipsToNpc,
} from "@/lib/db/relationships";
import { insertCharacterEvent } from "@/lib/db/character-events";
import { getActiveEncounter, saveEncounter, type OrderEntry } from "@/lib/db/encounters";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import {
  getBattleMapForEncounter,
  insertToken,
  listTokens,
} from "@/lib/db/battle-maps";
import { findSpawnTiles } from "@/lib/battlemap/tactics";
import { occupiedTiles } from "@/lib/battlemap/view";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { spliceIntoOrder } from "@/lib/dm/encounter-logic";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { takeOffBoard } from "@/lib/dm/leave-board";
import { insertCampaignMessage } from "@/lib/db/messages";
import { publishEphemeral, publishPersisted, publishWithSeq } from "@/lib/events";
import { publishCast } from "@/lib/dm/cast";
import { openPartyBonds } from "@/lib/dm/party-bonds";
import { defaultRng } from "@/lib/dice";
import { characterInitiativeExpression } from "@/lib/dm/contest-roll";
import {
  DRACONIC_ANCESTRY_IDS,
  findDraconicAncestry,
  rollDraconicAncestry,
  takesDraconicAncestry,
} from "@/lib/srd/racial-grants";
import { abilityMod, findClass, findRace, SRD_SKILLS, suggestedStartingHp, type SrdClass } from "@/lib/srd";
import { classGrantsFor, offeredBackgrounds, workshopClassIdNamed } from "@/lib/characters/catalog";
import { tableAuthors } from "@/lib/db/homebrew";
import { abilityPriority, companionBackground, companionSkillPicks, skillIdOf } from "@/lib/srd/companion-build";
import { startingKitFor } from "@/lib/srd/starting-kit";
import { legalCompanionSheet, settleCompanionPicks } from "@/lib/dm/companion-level";
import { portraitStatus, queueCompanionPortrait } from "@/lib/portrait";
import { settingClassIds } from "@/lib/classes";
import { TOLD_GENDER_HELP, TOLD_GENDERS, toldGender } from "@/lib/gender";
import { attractionFromTold, TOLD_ATTRACTION } from "@/lib/attraction";
import { portraitOnFile, companionNpcFor, lastingCompanion, rememberDepartingSheet } from "@/lib/db/companion-npcs";
import { setCampaignVoice } from "@/lib/db/voices";
import { getNpcByName, listNpcs, setNpcState, type Npc } from "@/lib/db/npcs";
import { companionAlready, personNamed, standsInFight } from "@/lib/dm/one-body";
import { stateAfterFight } from "@/lib/dm/party-npcs-fight-logic";
import { returningCompanion, settleReturn } from "@/lib/dm/companion-return";
import { rosterCompanion } from "@/lib/dm/authored-companion";
import { presetFor, packFor } from "@/lib/worlds/preset";
import { packIds } from "@/lib/worlds/reskin-logic";
import {
  lastingCompanionBlock,
  resolveCompanionMode,
  type CompanionMode,
  type LastingCompanionBlock,
} from "@/lib/schemas/game-settings";
import { hasHumanDm } from "@/lib/dm/viewer";
import {
  createSheetSchema,
  type Ability,
  type CharacterSheet,
  type CreateSheetInput,
} from "@/lib/schemas/sheet";
import { badArguments, toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { creatureCalled, creatureDescribed } from "@/lib/dm/npc-creature";
import { textKey } from "@/lib/language/text-logic";
import { unknownSheetRef } from "@/lib/dm/rolls";
import { goneSummon } from "@/lib/dm/summon-gone";
import { removeSummon } from "@/lib/dm/summon-store";
import { ALIGNMENT_CODES, VALUES_PARAMETER, valuesArgSchema } from "@/lib/dm/companion-values-logic";
import { setCompanionValues } from "@/lib/db/companion-conscience";
import { seedAgenda } from "@/lib/dm/companion-agenda";
import { classWords } from "@/lib/sheet-words";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { fittedText, fittedLine } from "@/lib/dm/fitted-text";

// AI companion party members: sheets the DM recruits, plays, and dismisses.
// A companion is a full character sheet owned by an unloginable bot user,
// so every combat/rules engine treats it exactly like a player character;
// this module only handles recruiting, dismissal, and level-ups. Must not
// import turn.ts, loop.ts, encounter-tools.ts, enemy-damage.ts, or
// mutations.ts (they all import this).

export type { CompanionMode };

// Local copy of enemy-damage's publishEncounter: importing it would close
// an import cycle (mutations -> companion-tools -> enemy-damage -> mutations).
function publishEncounterState(campaignId: string) {
  publishPersisted(campaignId, "encounter_updated", {
    encounter: activePublicEncounter(campaignId),
  });
}

// Party slots, not member rows: a DM seat is not a player, so a table of one
// player and a person running it is still a table that "auto" should give a
// full companion to. Counting the DM as a second player was what quietly
// dropped a human-run duo down to guests-only.
export function companionMode(campaign: Campaign): CompanionMode {
  return resolveCompanionMode(
    campaign.gameSettings,
    countPartySlots(campaign.id),
    hasHumanDm(campaignSeats(campaign)),
  );
}

export function listCompanions(sheets: CharacterSheet[]): CharacterSheet[] {
  return sheets.filter((sheet) => sheet.isCompanion);
}

// Why a lasting party companion cannot join this table now, with the way
// to allow one (game-settings.ts lastingCompanionBlock, issue 209); null
// when one can. The mode and the cap, read the way companionMode reads them.
export function lastingCompanionProblem(campaign: Campaign): LastingCompanionBlock | null {
  const partyCompanions = listCompanions(listSheets(campaign.id)).filter(
    (sheet) => sheet.companionKind !== "guest",
  ).length;
  return lastingCompanionBlock(
    campaign.gameSettings,
    countPartySlots(campaign.id),
    partyCompanions,
    hasHumanDm(campaignSeats(campaign)),
  );
}

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const COMPANION_TOOL_NAMES = new Set(["add_companion", "dismiss_companion"]);

// A pack's class ids, filtered to the ones findClass can actually resolve.
// This list becomes the add_companion allowlist and the text of the retry
// error, so an id the catalog does not have would tell the model to call again
// with a class that can never validate: an unwinnable retry loop. Packs in the
// repo are checked by scripts/test-world-packs.mjs, but one loaded through
// WORLD_PACKS_DIR is unvetted.
export function packClassIds(settings: Campaign["gameSettings"]): string[] {
  return packIds(packFor(settings), "classes").filter((id) => findClass(id));
}

export function companionTools(campaign: Campaign, inEncounter = false): ToolDef[] {
  const tools = companionToolDefs(campaign);
  // What a party member holds to is settled out of a fight: an ally who
  // joins mid-fight takes their class's, and the fight's tool set stays lean.
  if (inEncounter) {
    for (const tool of tools) {
      const properties = tool.function.parameters.properties as Record<string, unknown> | undefined;
      if (tool.function.name === "add_companion" && properties) {
        delete properties.alignment;
        delete properties.values;
      }
    }
  }
  return tools;
}

function companionToolDefs(campaign: Campaign): ToolDef[] {
  const mode = companionMode(campaign);
  if (mode === "off") {
    return [];
  }
  const preset = presetFor(campaign.gameSettings);
  const classIds = settingClassIds(
    campaign.gameSettings.genre,
    packClassIds(campaign.gameSettings),
  );
  const classDescription = classIds.length
    ? `Class id from this world's catalog. Only these belong in this setting: ${classIds.join(", ")}. Anything else is refused.`
    : "Class id from this world's catalog ('fighter', 'cleric').";
  const raceDescription = preset.companionRaces.length
    ? `SRD race id. ${preset.raceHint} Allowed here: ${preset.companionRaces.join(", ")} (anything else becomes human).`
    : `SRD race id ('human', 'hill_dwarf', 'high_elf'). ${preset.raceHint}`;
  const kindDescription =
    mode === "full"
      ? "'party' for a lasting member until dismissed; 'guest' for a scene-scoped ally. A guest leaves when the scene ends."
      : "Only 'guest' is allowed at this table: a scene-scoped ally (a soldier helping defend the town) who leaves when the scene or battle ends. Lasting party companions are disabled.";
  return [
    {
      type: "function",
      function: {
        name: "add_companion",
        description: `Write a new AI-controlled ally into the story with a REAL character sheet (stats, HP, equipment, initiative, a map token); you play them fully. Call it BEFORE narrating them joining: an ally that never went through add_companion cannot act or fight. Name, race and class fit this world (${preset.name.toLowerCase()}).`,
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string", description: "The companion's in-world name." },
            race: { type: "string", description: raceDescription },
            ancestry: {
              type: "string",
              enum: DRACONIC_ANCESTRY_IDS,
              description: "A dragonborn's draconic ancestry, when the story names one. Omit it and the server rolls one.",
            },
            class: { type: "string", description: classDescription },
            gender: { type: "string", enum: [...TOLD_GENDERS], description: TOLD_GENDER_HELP },
            drawnTo: {
              type: "array",
              items: { type: "string", enum: TOLD_ATTRACTION },
              description: "Who they could fall for, once the story shows it.",
            },
            level: {
              type: "integer",
              minimum: 1,
              maximum: 20,
              description: "Default: the party's average level.",
            },
            personality: {
              type: "string",
              description:
                "Short personality and voice brief you will roleplay from (2-3 traits, a quirk, how they talk).",
            },
            kind: { type: "string", enum: ["party", "guest"], description: kindDescription },
            spells: {
              type: "array",
              items: { type: "string" },
              description: "Casters only: the spells they know (level-appropriate).",
            },
            // What a party member holds to (issue 503).
            alignment: {
              type: "string",
              enum: [...ALIGNMENT_CODES],
              description: "Their alignment, when the story has shown it; with their class it sets what a party member holds to.",
            },
            values: VALUES_PARAMETER,
            agenda: {
              type: "object",
              properties: { employer: { type: "string" }, aim: { type: "string" } },
              description: "Party only, a secret from every player: who secretly employs them and what they want of the party. The server brings the order in time.",
            },
          },
          required: ["name", "class", "gender", "personality", "kind"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "dismiss_companion",
        description:
          "Write a companion out of the story: they part ways, their scene ends, or they died and the story moves on. Call it BEFORE narrating the departure; their sheet, initiative slot, and token are removed.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            characterId: { type: "string", description: "The companion: exact characterId from GAME STATE." },
            reason: { type: "string", description: "Short in-fiction reason for the departure." },
          },
          required: ["characterId"],
        },
      },
    },
  ];
}

const addArgsSchema = z.object({
  name: z.string().trim().min(1).max(60),
  race: z.string().trim().max(60).optional(),
  ancestry: z.string().trim().max(40).optional(),
  class: z.string().trim().min(1).max(60),
  gender: z.enum(TOLD_GENDERS),
  drawnTo: z.array(z.string().max(40)).max(6).optional(),
  level: z.number().int().min(1).max(20).optional(),
  personality: fittedLine(500),
  kind: z.enum(["party", "guest"]).default("guest"),
  spells: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  // The GM's console only (src/lib/dm/catalog-party.ts): the model's tool set
  // sits at the line where a 48K window drops to the trimmed set, so the
  // model is not offered these, and the engine chooses for it.
  background: z.string().trim().max(60).optional(),
  skills: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  alignment: z.enum(ALIGNMENT_CODES).optional(),
  values: valuesArgSchema.optional(),
  agenda: z.object({ employer: z.string().trim().max(80).optional(), aim: fittedText(200).optional() }).optional(),
});

const dismissArgsSchema = z.object({
  characterId: z.string().trim().min(1),
  reason: fittedText(300).optional(),
});

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

// The average level of the real players' characters, or 1 with none.
function partyAverageLevel(sheets: CharacterSheet[]): number {
  const levels = sheets.filter((sheet) => !sheet.isCompanion).map((sheet) => sheet.level);
  return levels.length ? Math.max(1, Math.min(20, Math.round(levels.reduce((sum, level) => sum + level, 0) / levels.length))) : 1;
}
function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function resolveClass(raw: string): SrdClass | null {
  const direct = findClass(slugify(raw));
  if (direct) {
    return direct;
  }
  return findClass(raw.trim().toLowerCase()) ?? null;
}

export function handleAddCompanion(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
): ToolResult {
  const mode = companionMode(campaign);
  if (mode === "off") {
    return { error: "Companions are disabled for this campaign.", retry: true };
  }
  let args: z.infer<typeof addArgsSchema>;
  try {
    args = addArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: add_companion needs name, class, gender (Female, Male, Nonbinary or Unknown), personality, and kind ('party' or 'guest').", error, rawArguments);
  }
  if (args.values?.some((held) => held.value === "faction_loyalty" && !held.faction)) {
    return { error: "A faction_loyalty value names its faction: send faction with it, or leave that value out. Nothing was added.", retry: true };
  }

  const already = companionAlready(campaign.id, args.name);
  if (already) {
    return {
      error: `${already.name} is at this table already, on a sheet of their own (characterId=${already.id}). Nothing was added. ${
        already.companionKind === "guest" && args.kind === "party" && mode === "full"
          ? "To keep them on as a lasting member, send them off with dismiss_companion and add them again."
          : "Somebody else of that name joins under one that tells the two apart."
      }`,
      retry: true,
    };
  }
  // A sheet is a person's: a race, a class, a weapon in the hand. A manticore
  // recruited here came out a human fighter with a sword (issue 1785). It
  // joins as a tracked NPC, who fights beside the party as its own block.
  const people = findRace(slugify(args.race ?? ""));
  const creature =
    (args.race && !people ? creatureCalled(campaign, args.race) : null) ??
    creatureDescribed(campaign, { name: args.name, ...(people ? {} : { trait: args.personality }) });
  // One who left the party, or whom the table's authors wrote, has a sheet.
  const joinsAt = args.level ?? partyAverageLevel(sheets);
  const written = creature && args.kind === "party" ? (returningCompanion(campaign, args.name, joinsAt) ?? rosterCompanion(campaign, args.name, joinsAt)) : null;
  if (creature && !written) {
    return {
      error: `${args.name} is a creature (${creature.name}), and a companion's sheet is a person's: a race, a class and weapons. Nothing was added. Bring them along as what they are: set_npc {"name":${JSON.stringify(args.name)},"race":${JSON.stringify(creature.name)}}, then npc_state {"name":${JSON.stringify(args.name)},"withParty":true}. They go where the party goes and fight beside it with the ${creature.name}'s own stat block. If that is only what a person is called, send another name.`,
      retry: true,
    };
  }
  // Someone of the story who is in this fight already gets no second body in
  // it: what has happened to them here stays on the one they have.
  const standing = standsInFight(campaign, args.name);
  if (standing) {
    return {
      error: `${standing.displayName} is already in this fight (enemyId=${standing.id}), so a sheet now would put a second one of them on the board. Nothing was added. Play them there with the enemy tools; they can join with a sheet once the fight is over.`,
      retry: true,
    };
  }

  const notes: string[] = [];
  let kind = args.kind;
  if (mode === "guests" && kind === "party") {
    kind = "guest";
    notes.push(
      "Lasting party companions are disabled at this table, so they joined as a scene-scoped guest; dismiss them when their scene ends.",
    );
  }

  // Party members and scene guests have separate caps: a temporary ally
  // showing up for one fight never blocks a lasting companion, or the reverse.
  const existing = listCompanions(listSheets(campaign.id)).filter(
    (sheet) => (sheet.companionKind === "guest" ? "guest" : "party") === kind,
  );
  const cap =
    kind === "guest" ? campaign.gameSettings.maxGuests : campaign.gameSettings.maxCompanions;
  if (existing.length >= cap) {
    const one = existing.length === 1;
    const label = kind === "guest" ? (one ? "guest ally" : "guest allies") : one ? "companion" : "companions";
    return {
      error: `The party already has ${existing.length} ${label} (limit ${cap}): ${existing.map((sheet) => sheet.name).join(", ")}. One is dismissed before another joins. Ask the players which.`,
      retry: true,
    };
  }

  // A party companion who left is the same person coming back: the sheet
  // they left with, at the table's level now (#503 Phase 0.4).
  if (kind === "party") {
    const back = returningCompanion(campaign, args.name, args.level ?? partyAverageLevel(sheets));
    if (back) {
      const { sheet, hadEncounter } = finalizeNewCompanion(campaign, back.level, back.input, kind, args.personality, null, back.formerSheetIds);
      settleReturn(campaign, back);
      return {
        ok: true,
        characterId: sheet.id,
        name: sheet.name,
        returned: true,
        summary: `${sheet.name} returns: the same ${classWords(sheet.class)} they were when they left, now level ${sheet.level}. HP ${sheet.maxHp}, AC ${sheet.ac}.`,
        note: `They are back with the sheet they left with${back.leftAtLevel !== back.level ? `, brought from level ${back.leftAtLevel} to ${back.level}` : ""}, and every bond with them picks up where it stopped. ${hadEncounter ? "They have an initiative slot and a map token. " : ""}Narrate their return in their own voice.`,
      };
    }
  }

  // One the table's authors wrote for its Party roster joins as written (a guest ally is in no library).
  const roster = kind === "party" ? rosterCompanion(campaign, args.name, args.level ?? partyAverageLevel(sheets)) : null;
  if (roster && "error" in roster) {
    return roster;
  }
  if (roster) {
    const { sheet, hadEncounter } = finalizeNewCompanion(campaign, args.level ?? partyAverageLevel(sheets), roster.input, kind, args.personality, roster.libraryCharacterId);
    return {
      ok: true,
      characterId: sheet.id,
      name: sheet.name,
      fromRoster: true,
      summary: `${sheet.name} joins from the Party roster: a level ${sheet.level} ${classWords(sheet.class)}, as written. HP ${sheet.maxHp}, AC ${sheet.ac}.`,
      note: `${hadEncounter ? "They have an initiative slot and a map token. " : ""}Their sheet is the one the roster holds; the class and personality sent were not needed. Introduce them in their own voice.`,
    };
  }

  const preset = presetFor(campaign.gameSettings);
  // By id, or by the name of one of the table's own workshop classes.
  const namedClass = findClass(slugify(args.class)) ? null : workshopClassIdNamed(args.class, tableAuthors(campaign.id));
  const klass = resolveClass(namedClass ?? args.class);
  if (!klass) {
    return {
      error: `Unknown class "${args.class}". Use a class id from this world's catalog (e.g. fighter, cleric, rogue, wizard).`,
      retry: true,
    };
  }
  // Off-genre classes are refused outright: a high-fantasy paladin walking
  // into a cyberpunk campaign breaks the world harder than a retry costs.
  const allowedClasses = settingClassIds(
    campaign.gameSettings.genre,
    packClassIds(campaign.gameSettings),
  );
  // The table's own workshop classes belong to its world, as the builder
  // offers them to its players in any setting (issue #833); another
  // table's are not this table's to recruit from.
  const workshopClass = klass.id.startsWith("homebrew-");
  const tableClass = workshopClass && classGrantsFor(klass.id, tableAuthors(campaign.id)) !== null;
  if (workshopClass && !tableClass) {
    return {
      error: `Unknown class "${args.class}". Use a class id from this world's catalog (e.g. fighter, cleric, rogue, wizard).`,
      retry: true,
    };
  }
  if (allowedClasses.length && !allowedClasses.includes(klass.id) && !tableClass) {
    return {
      error: `${klass.name} does not belong in this world (${preset.name}). Call add_companion again with one of: ${allowedClasses.join(", ")}.`,
      retry: true,
    };
  }

  // Races coerce instead of refusing: the allowed set is the genre's list plus
  // whatever the players themselves are playing, so a table running an elf in a
  // neon city keeps that door open.
  const race = findRace(slugify(args.race ?? "")) ?? findRace("human");
  if (!race) {
    return { error: "No usable race found.", retry: true };
  }
  const playerRaces = sheets.filter((sheet) => !sheet.isCompanion).map((sheet) => sheet.race);
  const allowedRaces = preset.companionRaces.length
    ? new Set([...preset.companionRaces, ...playerRaces])
    : null;
  let chosenRace = race;
  if (args.race && race.id === "human" && slugify(args.race) !== "human") {
    notes.push(`Unknown race "${args.race}"; they are human instead.`);
  } else if (allowedRaces && !allowedRaces.has(race.id)) {
    chosenRace = findRace("human") ?? race;
    notes.push(
      `${race.name} does not belong in this world, so they are human instead. ${preset.raceHint}`,
    );
  }

  // Level matches the party (average of the real players' characters).
  const level = Math.max(1, Math.min(20, args.level ?? partyAverageLevel(sheets)));

  // Standard array by class priority, then racial ASI.
  const priority = abilityPriority(klass);
  const abilities = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } as Record<Ability, number>;
  priority.forEach((ability, index) => {
    abilities[ability] = STANDARD_ARRAY[index] ?? 8;
  });
  for (const [ability, bonus] of Object.entries(chosenRace.asi)) {
    abilities[ability as Ability] += bonus ?? 0;
  }

  // The class's starting equipment with the book's first option of every
  // choice (src/lib/srd/starting-kit.ts): what a player's character of the
  // class is handed. The armor engine derives the armor class from it when
  // the sheet is written; the figure here is only a starting point.
  const equipment = startingKitFor(klass, null).items;
  const ac = 10 + abilityMod(abilities.dex);

  // Where they come from and what they are good at: the background named,
  // else the one their scores suit, and the class's skills (and the race's
  // open picks) chosen for the companion as a player would choose them.
  const backgrounds = offeredBackgrounds(tableAuthors(campaign.id), false);
  const named = args.background
    ? backgrounds.find((entry) => textKey(entry.id) === textKey(slugify(args.background ?? "")) || textKey(entry.name) === textKey(args.background ?? ""))
    : undefined;
  const genre = campaign.gameSettings.genre;
  const fitting = backgrounds.filter((entry) => !entry.genres?.length || (genre ? entry.genres.includes(genre) : false));
  const steered = genre ? backgrounds.filter((entry) => entry.genres?.includes(genre)) : [];
  if (args.background && !named) {
    return {
      error: `"${args.background}" is not a background this table offers. Call add_companion again with one of: ${(steered.length ? steered : fitting).map((entry) => entry.name).join(", ")}; or leave background out and one is chosen for them.`,
      retry: true,
    };
  }
  const background = named ?? companionBackground(steered.length ? steered : fitting, abilities);
  const fixedSkills = [...(background?.skills ?? []), ...(chosenRace.skills ?? [])];
  const classSkills = companionSkillPicks({
    from: klass.skillChoices.from,
    count: klass.skillChoices.count,
    abilities,
    taken: fixedSkills,
    wanted: args.skills,
  });
  const raceSkills = chosenRace.skillChoice
    ? companionSkillPicks({
        from: chosenRace.skillChoice.from?.length ? chosenRace.skillChoice.from : SRD_SKILLS.map((entry) => entry.id),
        count: chosenRace.skillChoice.count,
        abilities,
        taken: [...fixedSkills, ...classSkills],
        wanted: args.skills,
      })
    : [];
  const passedSkills = (args.skills ?? []).filter((name) => {
    const id = skillIdOf(name);
    return !id || ![...fixedSkills, ...classSkills, ...raceSkills].includes(id);
  });
  if (passedSkills.length) {
    notes.push(
      `${passedSkills.join(", ")} ${passedSkills.length === 1 ? "is" : "are"} not among the skills a ${klass.name}${background ? ` with the ${background.name} background` : ""} picks from, or past the number they pick, so ${passedSkills.length === 1 ? "it was" : "they were"} left off.`,
    );
  }
  const skills = [...classSkills, ...raceSkills];

  // A dragonborn's ancestry: the one the recruiter names, else a roll on the
  // SRD's table, so an engine-made dragonborn is not always red.
  const ancestry = takesDraconicAncestry(chosenRace.id)
    ? (findDraconicAncestry(args.ancestry) ?? rollDraconicAncestry(defaultRng))
    : null;
  if (ancestry && args.ancestry && !findDraconicAncestry(args.ancestry)) {
    notes.push(`"${args.ancestry}" is not a draconic ancestry, so one was rolled: ${ancestry.dragon}.`);
  }

  const draft = createSheetSchema.parse({
    name: args.name,
    race: chosenRace.id,
    class: klass.id,
    background: background?.id ?? "",
    // What they hold to starts from it (src/lib/dm/companion-values-logic.ts).
    alignment: args.alignment ?? "",
    gender: toldGender(args.gender) ?? "",
    attraction: attractionFromTold(args.drawnTo) ?? { genders: [], note: "" },
    abilities,
    // A figure to start from; the legality check derives the real one by
    // the table's hit point method, and the armor engine the armor class.
    maxHp: suggestedStartingHp(klass.id, chosenRace.id, abilities.con, level),
    ac,
    speed: chosenRace.speed,
    hitDice: { die: `d${klass.hitDie}`, total: level, spent: 0 },
    proficiencies: {
      saves: klass.saves,
      skills,
      expertise: [],
      languages: chosenRace.languages.length ? chosenRace.languages : ["Common"],
      tools: [],
      armor: klass.armor,
      weapons: klass.weapons,
    },
    equipment,
    gold: 10,
    spellcasting: null,
    backstory: args.personality,
    ...(ancestry ? { racialChoices: { ancestry: ancestry.id } } : {}),
  });
  // The same door a player's character comes through: the improvements the
  // class has earned by this level, a spell list its tables allow, and every
  // derived number written by the server.
  const legal = legalCompanionSheet({
    campaign,
    level,
    sheet: draft,
    wantedSpells: args.spells ?? [],
  });
  if (!legal.ok) {
    return toolError(legal);
  }
  notes.push(...legal.notes);
  const input = legal.sheet;

  const { sheet, hadEncounter } = finalizeNewCompanion(campaign, level, input, kind, args.personality);
  // What the DM says they hold to replaces what class and alignment gave.
  const row = kind === "party" && args.values ? companionNpcFor(sheet) : null;
  if (row && args.values) {
    setCompanionValues(row.id, args.values);
  }
  // A hidden employer, the DM's or the arc's (issue 503 Phase 8).
  if (kind === "party") {
    seedAgenda(campaign, sheet, args.agenda);
  }

  return {
    ok: true,
    characterId: sheet.id,
    name: sheet.name,
    summary: `${sheet.name}, ${chosenRace.name} ${klass.name} ${level} (${kind} companion). HP ${sheet.maxHp}, AC ${sheet.ac}.`,
    note: `They are real now: full sheet, ${hadEncounter ? "an initiative slot and a map token, " : ""}and you control them. Narrate their arrival with their own voice.${notes.length ? ` ${notes.join(" ")}` : ""}`,
  };
}

// Shared creation for every companion path (the DM's add_companion and the
// party lead's manual build): a bot user, the sheet, the companion mark, a
// portrait for lasting members, a story event, and, mid-fight, a real
// initiative slot and a map token beside the party. Returns the sheet and
// whether an encounter was live so callers can word their own responses.
export function finalizeNewCompanion(
  campaign: Campaign,
  level: number,
  input: CreateSheetInput,
  kind: "party" | "guest",
  personality: string,
  // The library entry this companion is kept as: its builder's, or the one
  // it was brought from. "Save to my characters" and the campaign's end
  // write its progress back there (src/lib/characters/keep-companion.ts).
  libraryCharacterId: string | null = null,
  // A companion coming back: the sheets they held here before
  // (src/lib/dm/companion-return.ts), recorded on the new one.
  formerSheetIds: readonly string[] = [],
): { sheet: CharacterSheet; hadEncounter: boolean } {
  const botUser = createCompanionUser(input.name);
  // Someone the party already met keeps the face they were met with; a sheet
  // that brings its own portrait keeps that one. One who comes back wears
  // what the table saw of them last: away from the party that was their row's.
  const knownFace = () => portraitOnFile(campaign.id, input.name, personality);
  const portrait = formerSheetIds.length ? (knownFace() ?? input.portrait) : (input.portrait ?? knownFace());
  const created = createSheet(campaign.id, botUser.id, level, { ...input, portrait }, libraryCharacterId, { companion: true });
  const marked = markSheetAsCompanion(created.id, kind, personality) ?? created;
  // And the voice they were heard in: a sheet's voice is kept apart from an
  // NPC's (src/lib/tts-roster.ts), so without it the reader cast them anew.
  const voice = getNpcByName(campaign.id, input.name, personality)?.voice;
  if (voice) {
    setCampaignVoice(campaign.id, `pc:${created.id}`, created.name, voice);
  }
  // The class features' picks it owes, a fighting style or invocations.
  settleCompanionPicks(campaign, marked.id);
  // At a one-player table the AI runs, a party companion follows that player
  // in fights (src/lib/dm/companion-command.ts).
  const commanded = setCompanionCommander(marked.id, defaultCommander(campaign, kind)) ?? marked;
  const sheet = formerSheetIds.length ? (recordFormerSheetIds(commanded.id, formerSheetIds) ?? commanded) : commanded;
  publishPersisted(campaign.id, "sheet_updated", { sheet });
  // A companion the party once travelled with can be written back in; every
  // standing with them picks up exactly where it stopped. A bond a death
  // closed opens again only for the companion who died coming back, never a
  // namesake (issue 657).
  let bondsMoved = rejoinRelationshipsWithSubject(campaign.id, sheet.name, sheet.id, formerSheetIds.length > 0).length;
  // A lasting companion has a person behind the sheet: personality axes a
  // deed weighs against, and who they are drawn to (#503 Phase 0.1). They
  // travel with everyone, so every character's bond with them opens now
  // rather than at the first roll or moment that named one (issue 580).
  if (kind === "party") {
    companionNpcFor(sheet);
    bondsMoved += openPartyBonds(campaign, { kind: "companion", name: sheet.name, id: sheet.id });
  }
  if (bondsMoved) {
    publishEphemeral(campaign.id, "relationships_updated", {});
  }
  insertCharacterEvent({
    libraryCharacterId,
    campaignCharacterId: sheet.id,
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    kind: "story",
    summary: `${sheet.name} joined the party as an AI companion (${kind}).`,
  });
  // Guests are transient and the render queue shares the one iGPU with the DM
  // model, so only lasting party members are worth a portrait; a sheet built
  // with its own portrait already (manual build) keeps it.
  // The sheet as built carries what the campaign sheet does not keep: a
  // manual build's appearance and a dragonborn's ancestry. A library entry
  // still painting its own face lands it here when it finishes (portrait.ts
  // mirrors to its campaign copies), so a second render would only race it.
  const libraryPainting = libraryCharacterId ? portraitStatus(libraryCharacterId) : null;
  if (kind === "party" && !sheet.portrait && libraryPainting !== "queued" && libraryPainting !== "generating") {
    queueCompanionPortrait(campaign, sheet, {
      personality,
      appearance: input.appearance,
      ancestry: input.racialChoices?.ancestry,
      // A GM-written companion's backstory is its brief, already the
      // personality; a built one's is its own.
      backstory: input.backstory && input.backstory !== personality ? input.backstory : undefined,
      knownFace,
    });
  }

  // Mid-combat arrival: a real initiative slot and a token beside the party,
  // exactly like add_enemies does for the other side.
  const encounter = getActiveEncounter(campaign.id);
  if (encounter) {
    const initiative = wordedCard(campaign, null, sheet.id, "initiative", initiativeParts(), characterInitiativeExpression(campaign, sheet, abilityMod(sheet.abilities.dex)), null).total;
    const entry: OrderEntry = {
      kind: "pc",
      characterId: sheet.id,
      userId: botUser.id,
      name: sheet.name,
      initiative,
    };
    if (encounter.orderReady) {
      const spliced = spliceIntoOrder(encounter.order, encounter.turnIndex, [entry]);
      encounter.order = spliced.order;
      encounter.turnIndex = spliced.turnIndex;
      saveEncounter(encounter);
      publishEncounterState(campaign.id);
    } else {
      // The order is still being collected and counts every fielded
      // character, companions included: the roll is staged with the rest, or
      // the order waits on a card nobody was ever dealt. The last player's
      // roll builds and sorts it (recordInitiativeRoll).
      encounter.order.push(entry);
      saveEncounter(encounter);
    }
    const map = getBattleMapForEncounter(encounter.id);
    if (map) {
      const tokens = listTokens(map.id);
      const spot = findSpawnTiles(
        map.terrain,
        map.width,
        map.height,
        // Whole spaces, so the companion is never set down inside a Large one.
        occupiedTiles(map, tokens, null, tokenFootprint),
        1,
        tokens.filter((token) => token.kind === "pc").map((token) => ({ x: token.x, y: token.y })),
        tokens.filter((token) => token.kind === "enemy").map((token) => ({ x: token.x, y: token.y })),
      )[0];
      if (spot) {
        insertToken({
          mapId: map.id,
          campaignId: campaign.id,
          kind: "pc",
          refId: sheet.id,
          name: sheet.name,
          x: spot.x,
          y: spot.y,
        });
        publishBattleMapUpdate(campaign.id);
      }
    }
  }

  return { sheet, hadEncounter: Boolean(encounter) };
}

export function handleDismissCompanion(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
): ToolResult {
  let args: z.infer<typeof dismissArgsSchema>;
  try {
    args = dismissArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: dismiss_companion needs characterId.", error, rawArguments);
  }
  const needle = textKey(args.characterId);
  const sheet =
    sheets.find((candidate) => candidate.id === args.characterId) ??
    sheets.find((candidate) => textKey(candidate.name) === needle) ??
    null;
  // The steed that just fell is what the call asked for already.
  const gone = sheet && getSheetById(sheet.id) ? null : goneSummon(campaign.id, args.characterId);
  if (gone) {
    return { ok: true, dismissed: gone.name, note: `${gone.name} had already disappeared, so there was nothing left to dismiss. Narrate on.` };
  }
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, sheets);
  }
  if (!sheet.isCompanion) {
    return { error: `${sheet.name} is a player's character and cannot be dismissed.`, retry: true };
  }
  // A creature a spell called goes as its spell ends: its rider is set down,
  // and it is nobody who left the party.
  if (sheet.summon) {
    removeSummon(campaign, sheet);
    return { ok: true, dismissed: sheet.name, note: `${sheet.name} disappears; its sheet is gone. Narrate it.` };
  }
  removeCompanion(campaign, sheet, args.reason);

  return {
    ok: true,
    dismissed: sheet.name,
    note: `${sheet.name} is out of the party; their sheet is gone. Narrate the departure.`,
  };
}

// A lasting companion leaving by its own conscience (issue 503,
// src/lib/dm/departure.ts): the same removal as a dismissal, its sheet kept
// on the row behind it, and `how` (what the table saw, never the plan it
// held) told with the sheet's going, so the Party panel dims its card and
// moves it to the Gone list.
export function departCompanion(campaign: Campaign, sheet: CharacterSheet, reason: string, how: string) {
  removeCompanion(campaign, sheet, reason, how);
}

// The whole removal: initiative slot, map token, story event, sheet, and the
// bot user behind it. Shared by dismiss_companion and the end-of-fight sweep.
// A lasting companion's going is told with `departed` (how they went: their
// conscience's words, or a plain parting), so the Party panel shows it.
function removeCompanion(campaign: Campaign, sheet: CharacterSheet, reason?: string, how?: string) {
  // Mid-combat: pull them out of the order and off the map cleanly.
  takeOffBoard(campaign.id, sheet.id);

  insertCharacterEvent({
    libraryCharacterId: null,
    campaignCharacterId: sheet.id,
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    kind: "story",
    summary: `${sheet.name} left the party${reason ? `: ${reason}` : "."}`,
  });
  // Their sheet goes, but what the party felt for them does not: a bond with
  // a departing companion is parted, not ended, so it comes back whole if
  // the story brings them back (src/lib/db/relationships.ts). Nor does who
  // they were: a lasting companion's sheet is kept on the row behind them
  // (#503 Phase 0.4), so a return is the same person. One who fell is dead,
  // not away: a parted bond counted the chapters they were gone and asked
  // the GM to bring them back into the story (issue 580). Their bonds close
  // on the death, and open again if they are brought back to life.
  // A guest who is someone from the world (a town NPC drafted for one fight,
  // issue 637) goes back to being that NPC: still about, still reachable, so
  // their bonds stay as they were rather than parting. A bond opened while
  // they fought named the guest sheet, which is going, and read as a
  // companion's: it names the NPC again. A guest with no row of their own,
  // or a former companion back for one fight, is away again.
  rememberDepartingSheet(sheet);
  const person = npcBehindGuest(campaign, sheet);
  // What befell them as a guest is in their own record too, as it is for one
  // who fought beside the party with no sheet (party-npcs-fight.ts): one who
  // fell would walk into the party's next fight unhurt.
  const after = person ? stateAfterFight(person.state, { status: sheet.deathSaves?.dead ? "dead" : "alive", currentHp: sheet.currentHp }) : null;
  if (person && after && after.condition !== person.state.condition) {
    setNpcState(person.id, after);
  }
  const home = sheet.deathSaves?.dead ? null : person;
  const bonds = sheet.deathSaves?.dead
    ? endRelationshipsWithSubject(campaign.id, sheet.name, (bond) => `${sheet.name}, who travelled with ${bond.characterName}, fell`)
    : home
      ? returnRelationshipsToNpc(campaign.id, sheet.name, home.id)
      : partRelationshipsWithSubject(campaign.id, sheet.name);
  if (bonds.length) {
    publishEphemeral(campaign.id, "relationships_updated", {});
  }
  const lasting = lastingCompanion(sheet);
  publishPersisted(campaign.id, "sheet_deleted", {
    sheetId: sheet.id,
    userId: sheet.userId,
    ...(lasting ? { departed: { name: sheet.name, how: how ?? (sheet.deathSaves?.dead ? "Fell" : "Left the party") } } : {}),
  });
  // The bot user owns nothing but this sheet; the FK cascade removes it.
  deleteCompanionUser(sheet.userId);
  // Their row joins the cast now, with their face, so the line they leave
  // on finds it without a reload (issue 660).
  if (lasting) {
    publishCast(campaign.id);
  }
}

// A guest ally who stands for an NPC the world already holds, one that was
// never a lasting companion: when they leave the party they are only that NPC
// again. A lasting companion's row (companionSheetId) means someone who
// travelled with the party; once gone they are away, guest or not.
function npcBehindGuest(campaign: Campaign, sheet: CharacterSheet): Npc | null {
  if (sheet.companionKind !== "guest") {
    return null;
  }
  const npc = getNpcByName(campaign.id, sheet.name) ?? personNamed(listNpcs(campaign.id), sheet.name);
  return npc && !npc.companionSheetId ? npc : null;
}

// Called when a fight ends: scene-scoped guests are exactly that, so the
// server writes them out instead of letting temporary allies quietly become
// permanent party members. Returns their names for the DM to narrate.
export function dismissGuestCompanions(campaign: Campaign, reason: string): string[] {
  // A creature a spell made stays while the spell lasts, fight or no fight
  // (src/lib/dm/summon-store.ts sends it away).
  const guests = listCompanions(listSheets(campaign.id)).filter(
    (sheet) => sheet.companionKind === "guest" && !sheet.summon,
  );
  if (!guests.length) {
    return [];
  }
  for (const guest of guests) {
    removeCompanion(campaign, guest, reason);
  }
  const names = guests.map((guest) => guest.name);
  // Every seat reads this line, so it says what happened and nothing more:
  // its "Narrate the goodbye." was the GM's cue, printed in every player's
  // chat (issue 668). The GM hears it in the fight's result
  // (guestsDismissed, src/lib/dm/enemy-damage.ts).
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph: "system-party",
    content:
      names.length === 1
        ? `${names.join("")} was a temporary ally and leaves the party now that the fight is over.`
        : `${names.join(" and ")} were temporary allies and leave the party now that the fight is over.`,
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
  return names;
}

export function applyCompanionCall(
  campaign: Campaign,
  toolName: string,
  rawArguments: string,
  sheets: CharacterSheet[],
): ToolResult {
  if (toolName === "add_companion") {
    return handleAddCompanion(campaign, rawArguments, sheets);
  }
  if (toolName === "dismiss_companion") {
    return handleDismissCompanion(campaign, rawArguments, sheets);
  }
  return { error: `Unknown companion tool ${toolName}.`, retry: true };
}

// A companion's level-up lives beside the legality check it goes through
// (src/lib/dm/companion-level.ts); exported from here because this is where
// every caller has always found it.
export { autoLevelCompanion } from "@/lib/dm/companion-level";

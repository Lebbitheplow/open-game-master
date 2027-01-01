// One fixed table, built as each kind of narrator reads it: the cases of
// scripts/test-prompt-other-tables.mjs.
//
// A provider reaches the prompt builder through four fields of the game state
// (src/lib/dm/turn-state.ts): stateAfterRules (every provider but an agent
// program), momentApart (a custom address), momentAfterHistory (asked for by
// the environment) and ruleContext (the compact and short-rules profiles).
// A custom address whose server keeps a slot for the table sets readAhead as
// well; that table is the one whose order may change, and is not here.
//
// Nothing in the state comes from the clock or a random id: every id, name
// and date is written here, so the same commit builds the same bytes.
import { createHash } from "node:crypto";
import { openWorld } from "./enforce-world.mjs";

const digest = (message) => createHash("sha256").update(`${message.role}\u0000${String(message.content ?? "")}`).digest("hex").slice(0, 16);

export async function promptTableCases() {
  const { buildDmMessages } = await import("../../src/lib/dm/prompt.ts");
  const { ruleContextFor } = await import("../../src/lib/dm/rule-context.ts");
  const { TOOL_GROUPS } = await import("../../src/lib/dm/tool-profiles.ts");
  const { normalizeStoryArc } = await import("../../src/lib/dm/arc-logic.ts");
  const { getCampaignById, listMembers } = await import("../../src/lib/db/campaigns.ts");
  const { listSheets } = await import("../../src/lib/db/sheets.ts");

  const world = await openWorld();
  world.addHero({ name: "Kara", class: "fighter", level: 3 });
  world.addHero({
    name: "Iris",
    class: "cleric",
    level: 3,
    spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 1 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds", "Bless"], cantrips: ["Sacred Flame"] },
  });
  const made = listSheets(world.campaignId);
  const userOf = new Map(made.map((sheet, index) => [sheet.userId, `user-${index + 1}`]));
  const sheets = made.map((sheet, index) => ({ ...sheet, id: `hero-${index + 1}`, userId: userOf.get(sheet.userId), campaignId: "prompt-fixture", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }));
  const members = listMembers(world.campaignId)
    .filter((member) => userOf.has(member.userId))
    .map((member) => ({ ...member, campaignId: "prompt-fixture", userId: userOf.get(member.userId), username: `player-${userOf.get(member.userId)}`, activeCharacterId: sheets.find((sheet) => sheet.userId === userOf.get(member.userId))?.id ?? "", joinedAt: "2026-01-01T00:00:00.000Z" }));
  const PEOPLE = ["Marla", "Osric", "Tamsin", "Bertram", "Ysolde", "Corvin"];
  const campaign = {
    ...getCampaignById(world.campaignId),
    id: "prompt-fixture",
    ownerUserId: "user-1",
    title: "The Drowned Coast",
    description: "A drowned coast, and the thing the millers feed under the wheel.",
    scene: "The Eel Pot at dusk",
    clock: { calendar: "standard", instant: 1_140 },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    storyArc: normalizeStoryArc({
      version: 3,
      premise: "A drowned coast, and the thing the millers feed under the wheel.",
      stakes: "The tide takes a village each new moon.",
      antagonist: "The Reeve of the Low Water",
      beats: Array.from({ length: 8 }, (_, i) => ({
        text: `The party learns the ${i + 1}th part of what the bell was cast for`,
        status: i < 2 ? "done" : i === 2 ? "active" : "pending",
        act: 1,
        ...(i === 2 ? { waypoints: [{ kind: "place", text: "Reach the chapel", done: true }, { kind: "npc", text: "Speak with Garrick", done: false }] } : {}),
      })),
      acts: 1,
      finale: "The wheel is stopped.",
      saga: null,
      cast: PEOPLE.slice(0, 3).map((name, i) => ({ id: `c${i}`, name, role: "villager", agenda: "keeps what they saw to themselves", status: "active", notes: "" })),
      events: PEOPLE.map((name, i) => ({ id: `ev${i + 1}`, kind: "setpiece", name: `${name}'s errand`, detail: `${name} asks for help with a matter at the ${["ford", "mill", "chapel"][i % 3]}.`, trigger: `The party speaks with ${name}.`, actHint: null, status: "pending" })),
      subArcs: [],
      worldArcs: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
  };

  const line = (seq, authorType, content, who = "hero-1") => ({ id: `m${seq}`, seq, authorType, characterId: authorType === "player" ? who : null, content, intent: null });
  // Long enough to be cut at a tight window, and ending on two lines the
  // turn answers.
  const history = [];
  for (let turn = 0; turn < 24; turn += 1) {
    history.push(line(history.length + 1, "player", `I ask ${PEOPLE[turn % PEOPLE.length]} what they saw at the wheel on the ${turn + 1}th night, and whether the bell rang. `.repeat(3).trim(), turn % 2 ? "hero-2" : "hero-1"));
    history.push(line(history.length + 1, "dm", `${PEOPLE[turn % PEOPLE.length]} turns the cup and says the ford is no place to be after dark; the water came up on the ${turn + 1}th night and took the lower street. `.repeat(4).trim()));
  }
  history.push(line(history.length + 1, "player", "Osric, is the ferryman's errand done?"));
  history.push(line(history.length + 1, "player", '"And who rings the bell now?"', "hero-2"));

  const npc = (name, location) => ({ name, location, attitude: "indifferent", trait: "speaks low and never of the wheel", agency: "", aliases: [], witnessNote: "", statBlock: "", identity: "", state: "", inView: false });
  const base = {
    campaign,
    members,
    sheets,
    encounter: null,
    recentRolls: [{ characterId: "hero-1", kind: "skill_check", detail: "perception", total: 14, dc: 12, success: true, visibility: "public", breakdown: { crit: null } }],
    storySummary: "They came by the coast road and took rooms at the Eel Pot.",
    toolTokens: 9_000,
    npcs: PEOPLE.map((name, i) => npc(name, i < 3 ? "The Eel Pot" : "The mill")),
    recentPlayerLine: "Osric, is the ferryman's errand done?",
    npcMomentText: "Osric turns the cup. Osric, is the ferryman's errand done?",
    currentLocation: { name: "The Eel Pot", layoutDescription: "A low common room over the quay.", connections: ["The mill road", "The quay"], partOf: "" },
    visitedLocationNames: ["The Eel Pot", "The mill"],
    enemySuggestions: [{ slug: "wolf", name: "Marsh wolf", cr: 0.25 }],
    facts: [
      { category: "npc", subject: "Osric", fact: "Osric lost a brother to the tide.", pinned: false, knownBy: "party" },
      { category: "world", subject: "the reeve", fact: "He feeds the wheel.", pinned: false, knownBy: "dm" },
    ],
    // The newest sealed and not yet summed up: its row is told.
    chapters: [
      { id: "c1", index: 1, title: "The Ferry", summary: "They crossed at dusk and the bell rang once.", oneLiner: "" },
      { id: "c2", index: 2, title: "The Ford", summary: "", oneLiner: "" },
    ],
    publicNotes: [{ pinned: true, title: "The mark", body: "A wheel with a spoke missing, on every door of the lower street." }],
    pins: [{ text: "Kara owes the ferryman a silver." }],
    relationships: ["Kara and Marla: cordial"],
    recentWhispers: [{ to: "player-user-2", content: "The key is warm." }],
    houseRulesBlock: "HOUSE RULES (set by the party lead; they override the standard rules):\n- Flanking: Two allies on opposite sides of a foe flank it.\nA flanker has +2 to hit, never advantage.\nLarge creatures need three flankers.\n- Potions: Drinking one is a bonus action.",
    loreBlock: "WORLD LORE (established by the party lead; treat as canon. The entries picked for this moment are the nearest matches, nearest first; use only those that bear on it):\n- [history] The Drowned Bell (SECRET: the party does not know this): The bell was cast from a drowned saint's chains.\nHe has sold three villages to the water already.\n- [geography] The Ford: The ford is safe only while the mill wheel turns.",
    worldBlock: "From the world's WorldForge (GM-only; the party has not learned these, so let them surface through play and never state them outright):\n- Secret: the cellar door (about The Eel Pot)",
    languagesBlock: "Languages in play:\n- Low Tide (the millers), sounds like: wet gravel. Of the party, no hero understands it.",
    offers: [
      { summary: "a brass key for Kara", characterName: "Kara", status: "pending", outcome: "", minutesAgo: null },
      { summary: "5 gp to Iris", characterName: "Iris", status: "approved", outcome: "", minutesAgo: 3 },
    ],
    coordinationBlock: "THE PARTY'S PLAN (agreed by its players; resolve it as one):\n- Kara holds the door\n- Iris reads the ledger",
    splitBlock: "PARTY SPLIT: Iris is at The mill. End it with move_party.",
    directorNotes: ["The fog thickens over the quay."],
    conversation: { with: "Osric", answering: ["Kara"] },
    pendingPlayerWhispers: [{ from: "Iris", content: "I pocket the key." }],
    directorBlock: "DIRECTOR (one turn): let the bell ring once before the scene ends.",
    factCue: "On record about the ferryman: he charges a silver a head.",
    groundItems: ["a dropped torch"],
    storytellerLines: ["- Marla is ready to make a move."],
    foesAbout: "Still about: a wounded wolf.",
  };
  const encounter = {
    round: 2,
    orderReady: true,
    order: [{ name: "Kara", current: true }, { name: "Marsh wolf", current: false }, { name: "Iris", current: false }],
    awaitingInitiative: [],
    turnBudget: "has an action, a bonus action and 30 ft of movement",
    movementLeft: null,
    awaitingPlayer: null,
    enemies: [
      { enemyId: "enemy-1", name: "Marsh wolf", status: "alive", hp: "7/11", ac: 13, attacks: [{ name: "Bite", toHit: 4, damage: "2d4+2", type: "piercing" }], traits: ["Pack Tactics"], conditions: [], resist: "", immune: "", vulnerable: "" },
    ],
    map: null,
  };
  const everyGroup = Object.keys(TOOL_GROUPS);
  const rulesFor = (groups, brief, inEncounter) =>
    ruleContextFor({ sheets, inEncounter, groups, arc: true, recall: true, map: false, legendary: false, moreTools: !brief, brief });
  const kinds = {
    // A cloud provider and the Ollama provider read the same: the state after
    // the rules as one message.
    "chat provider (cloud, Ollama)": () => ({ stateAfterRules: true }),
    // One names who is not at a fight itself (src/lib/dm/fight-placement.ts).
    "agent program": () => ({ campaign: { ...base.campaign, settings: { ...base.campaign.settings, textProvider: "harness" } } }),
    "state asked after the transcript": () => ({ stateAfterRules: true, momentAfterHistory: true }),
    // A custom address whose server did not show that it keeps a slot.
    "custom address": () => ({ stateAfterRules: true, momentApart: true }),
    "compact profile": (fight) => ({ stateAfterRules: true, momentApart: true, ruleContext: rulesFor(everyGroup.slice(0, 2), false, fight) }),
    "short rules": (fight) => ({ stateAfterRules: true, momentApart: true, ruleContext: rulesFor(everyGroup, true, fight) }),
  };
  // Loose: the whole transcript rides. Middle: it is cut at its allowance, by
  // steps where the fight is told last. Tight: the state leaves it almost no
  // room. 16K: what the compact profile packs for the smallest window.
  const windows = { loose: 100_000, middle: 22_000, tight: 14_000, "16K": 6_500 };
  const cases = [];
  for (const [kind, flags] of Object.entries(kinds)) {
    for (const fight of [false, true]) {
      for (const [windowName, contextLimitTokens] of Object.entries(windows)) {
        // The 16K window is the compact profile's.
        if (windowName === "16K" && kind !== "compact profile") {
          continue;
        }
        const state = { ...base, ...flags(fight), contextLimitTokens, ...(fight ? { encounter } : {}) };
        const messages = buildDmMessages(state, history);
        cases.push({
          name: `${kind}, ${fight ? "in a fight" : "out of a fight"}, ${windowName} window`,
          messages: messages.map((message) => ({ role: message.role, chars: String(message.content ?? "").length, digest: digest(message) })),
        });
      }
    }
  }
  return cases;
}

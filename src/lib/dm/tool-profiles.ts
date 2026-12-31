// Which of the DM's actions a call is offered, and how much of each one's
// description rides (docs/agent-context-efficiency-audit-2026-10-17.md F02).
//
// The full set is ~22K tokens out of a fight and ~27K in one: more than a
// 16K window holds before a word of rules, and most of a 32K one. The
// compact profile offers a core that covers ordinary play (rolls, movement,
// social checks, the sheet's everyday changes; in a fight the combat tools),
// opens the groups the table's state or the players' words call for (a shop
// at hand, a horse, a structured scene), and keeps every other action one
// call away: more_tools names the groups, and opening one offers its tools
// from the next reply on. Each offered tool keeps its name, its parameters
// and their kinds, with descriptions cut to their first sentence; more_tools
// returns any tool's full description on request. Nothing is taken off the
// table: a tool from a group never opened still runs when called by name,
// and the server checks every call as it always has.
//
// The full profile is unchanged and stays the profile for any window that
// holds it (src/lib/dm/model-tuning-logic.ts decides).
//
// Pure, so scripts/test-tool-profiles.mjs can drive it.

export type ToolProfile = "full" | "lean" | "compact";

export type ToolDefLike = {
  type?: string;
  function: { name: string; description?: string; parameters?: unknown };
};

// The scene list is long enough to crowd other tools out of a small
// window. Offer it once per call, keeping the choices unique to ambience.
// A tool offered without move_party keeps its own complete list. Leave
// the original schemas intact for the server's argument checks.
export function shareSceneChoices(tools: ToolDefLike[]): ToolDefLike[] {
  type Schema = { properties?: Record<string, { enum?: string[] }> };
  const move = tools.find((tool) => tool.function.name === "move_party");
  const scenes = (move?.function.parameters as Schema)?.properties?.scene?.enum;
  if (!scenes?.length) return tools;
  return tools.map((tool) => {
    const { name, parameters } = tool.function;
    if (name !== "update_location" && name !== "set_ambience") return tool;
    const key = name === "set_ambience" ? "bed" : "scene";
    const schema = parameters as Schema;
    const choices = schema.properties?.[key]?.enum;
    if (!choices || !scenes.every((scene) => choices.includes(scene))) return tool;
    const extra = choices.filter((id) => !scenes.includes(id));
    const description = ["A move_party scene", ...extra].join(", ") + ".";
    const properties = { ...schema.properties, [key]: { type: "string", description } };
    return { ...tool, function: { ...tool.function, parameters: { ...schema, properties } } };
  });
}

// Offered in every compact call.
const CORE_ALWAYS = [
  "request_roll",
  "request_player_input",
  "record_event",
  "send_whisper",
  "recall_story",
  "search_lore",
  "read_card",
  "write_campaign_note",
  "complete_beat",
  "run_prepared_encounter",
  "heal",
  "use_resource",
  "use_item",
  "set_condition",
  "clear_condition",
  "set_npc",
  "check_notice",
  "group_check",
];

// Out of a fight: moving, meeting people, the purse and the pack.
const CORE_EXPLORE = [
  "move_party",
  "update_location",
  "start_encounter",
  "npc_reaction",
  "social_check",
  "grant_item",
  "remove_item",
  "modify_gold",
  "purchase",
  "party_award",
  "take_rest",
];

// In a fight: every action a round needs.
const CORE_COMBAT = [
  "pc_attack",
  "enemy_attack",
  "cast_at_enemy",
  "cast_at_player",
  "aoe_damage",
  "take_action",
  "use_reaction",
  "end_turn",
  "move_token",
  "end_encounter",
  "add_enemies",
  "enemy_flees",
  "apply_damage",
  "stabilize",
];

export type ToolGroupId =
  | "spells"
  | "outside"
  | "companions"
  | "sheet"
  | "tactics"
  | "legendary"
  | "hazards"
  | "world"
  | "explore"
  | "binder"
  | "factions"
  | "shop"
  | "settlement"
  | "party"
  | "effects"
  | "scenes"
  | "sound"
  | "mounts"
  | "custody"
  | "gear"
  | "pets"
  | "relationships"
  | "picture"
  | "secrets"
  | "core"
  | "fight";

// The fight's core less the tools another group already names (cast_at_enemy
// in spells, use_reaction in hazards, apply_damage and stabilize in sheet):
// out of a fight none of these is in the set, so the group is never named
// there.
const FIGHT_ONLY = CORE_COMBAT.filter((name) => !["cast_at_enemy", "use_reaction", "apply_damage", "stabilize"].includes(name));

export const TOOL_GROUPS: Record<ToolGroupId, { summary: string; tools: readonly string[] }> = {
  // Opened by itself when anyone at the table casts (ProfileSignals.caster).
  spells: { summary: "a character's spells: buffs and summons, a saving-throw spell at one enemy, a slot spent on a utility spell", tools: ["cast_buff", "cast_at_enemy", "use_spell_slot"] },
  // The exploring core, closed in a fight and one call away there.
  outside: { summary: "moving the party, items and gold, XP, social checks, a rest", tools: CORE_EXPLORE },
  companions: { summary: "adding or dismissing an AI companion", tools: ["add_companion", "dismiss_companion"] },
  sheet: {
    summary: "sheet changes: damage outside a fight, stabilizing, revealing an item, learning a spell, a story change",
    tools: ["apply_damage", "stabilize", "reveal_item", "learn_spell", "update_sheet"],
  },
  tactics: {
    summary: "fight extras: flying or climbing, telegraphing an enemy's intent",
    tools: ["set_movement", "declare_intent"],
  },
  legendary: { summary: "legendary actions, legendary resistance and lair actions", tools: ["legendary_action", "legendary_resist", "lair_action"] },
  hazards: { summary: "falls, traps, drowning, suffocation, extreme heat and cold", tools: ["apply_hazard", "use_reaction"] },
  world: {
    summary: "treasure hoards, overland travel, passing time, weather, breaking objects, a title card",
    tools: ["roll_treasure", "damage_object", "travel", "pass_time", "set_weather", "show_title"],
  },
  explore: { summary: "downtime, lifestyles, lifting, diseases, madness, poisons", tools: ["lift", "set_lifestyle", "downtime", "afflict"] },
  binder: { summary: "handouts, the quest log, clues and clocks", tools: ["show_handout", "dismiss_handout", "set_quest", "tick_objective", "story_mark"] },
  factions: { summary: "faction standing and notes", tools: ["adjust_reputation", "faction_note"] },
  // Buying and selling is purchase, in the exploring core (issue #471).
  shop: { summary: "opening a shop and haggling over its prices", tools: ["open_shop", "haggle"] },
  settlement: { summary: "inventing a settlement", tools: ["generate_settlement"] },
  party: { summary: "the party's shared pack and purse", tools: ["party_stash"] },
  effects: { summary: "a lasting blessing, curse or boon that is not a condition", tools: ["set_effect", "clear_effect"] },
  scenes: { summary: "chases, heists, skill challenges", tools: ["start_scene", "scene_check", "end_scene"] },
  sound: { summary: "the table's music and sound stings", tools: ["set_ambience", "play_sting"] },
  mounts: { summary: "mounting and dismounting", tools: ["mount_up", "dismount"] },
  // Opened by itself out of a fight while anyone is tracked
  // (ProfileSignals.trackedNpcs): a table with nobody to hold has no use for
  // it, and its tokens would crowd a small window.
  custody: { summary: "captives, escorts", tools: ["npc_state"] },
  gear: { summary: "drawing, donning, dropping, picking up or handing over an item", tools: ["handle_item"] },
  // A pet's damage is apply_damage's (issue #471), which a table with pets
  // is offered with this group.
  pets: { summary: "familiars, pets and animal companions", tools: ["summon_pet", "pet_attack", "dismiss_pet", "apply_damage"] },
  relationships: { summary: "bonds, romance and their endings", tools: ["relationship_beat", "romance_advance", "relationship_end", "relationship_scheme"] },
  picture: { summary: "a picture of the scene", tools: ["generate_image"] },
  // Opened by itself while the board keeps something from the players
  // (ProfileSignals.boardSecrets); one call away to hide something first.
  secrets: { summary: "hiding or showing a creature, marker or secret door on the map, changing its ground", tools: ["hide_or_reveal", "shift_ground"] },
  // The cores, last so a tool another group names opens that group first
  // (groupOfTool). Every compact call offers them whole but the narrowest,
  // the essentials step of compactToolsThatFit (src/lib/dm/turn.ts), where
  // these two are what more_tools names to get them back: before they were
  // groups, heal, set_condition, use_resource, take_action, move_token,
  // end_encounter and the rest sat in no list the model was shown, on every
  // 16K table but a lone level 1 fighter (gap sweep 2026-11-09).
  core: { summary: "healing, conditions, uses, items, checks, NPCs, notes", tools: CORE_ALWAYS },
  fight: { summary: "the rest of a round: areas, saves, actions, moving, foes joining or fleeing, the end", tools: FIGHT_ONLY },
};

export const MORE_TOOLS = "more_tools";

// The least a compact call offers beside a group it has just opened, when the
// window holds no more: the model asked for that group to use it now.
export const ESSENTIAL_TOOLS = ["request_roll", "request_player_input", "record_event", "send_whisper"];
// And in a fight, the actions no round runs without.
export const ESSENTIAL_COMBAT_TOOLS = ["pc_attack", "enemy_attack", "end_turn"];
// What an exploring call gives up before the group the players' words (or
// the model) opened: lookups, notes and a prepared fight. A 16K window has
// had a few dozen tokens to spare, so one more argument on a core tool used
// to push the shop out of the call where a player says "buy" (issue 746);
// the moment's group is what the reply needs, and these still run when
// called by name.
export const EXPLORE_SPARE_TOOLS = [
  "recall_story",
  "search_lore",
  "read_card",
  "write_campaign_note",
  "run_prepared_encounter",
];
// What a fight's call can spare when its window is tight, before it falls to
// the essentials: lookups and notes, noticing and group checks, a new NPC, a
// prepared fight. Each still runs when called by name.
export const COMBAT_SPARE_TOOLS = [...EXPLORE_SPARE_TOOLS, "set_npc", "check_notice", "group_check"];

const GROUP_IDS = Object.keys(TOOL_GROUPS) as ToolGroupId[];
// A merged tool sits in every group its siblings sat in (apply_damage in the
// sheet's and the pets'), so it is offered wherever one of them was.
const GROUPED = new Map<string, ToolGroupId[]>();
for (const id of GROUP_IDS) {
  for (const name of TOOL_GROUPS[id].tools) {
    GROUPED.set(name, [...(GROUPED.get(name) ?? []), id]);
  }
}

// The first group a tool sits in: the one a card that names it opens.
export function groupOfTool(name: string): ToolGroupId | null {
  return GROUPED.get(name)?.[0] ?? null;
}

export function isToolGroup(value: string): value is ToolGroupId {
  return (GROUP_IDS as string[]).includes(value);
}

// What the table holds and the players just said, for the groups a compact
// call opens without being asked.
export type ProfileSignals = {
  inEncounter: boolean;
  // A shop is open where the party stands.
  shopOpen?: boolean;
  mounts?: boolean;
  // Out of a fight, someone is tracked whose body npc_state records.
  trackedNpcs?: boolean;
  pets?: boolean;
  scene?: boolean;
  quests?: boolean;
  // An enemy in the fight has legendary or lair actions.
  legendary?: boolean;
  // Someone at the table casts spells.
  caster?: boolean;
  // An NPC is ready to make a romantic move (issue 501, src/lib/dm/advance-
  // tick.ts): romance_advance is offered while the window is open.
  advanceReady?: boolean;
  // A faction is in play (src/lib/dm/faction-attention.ts factionsInPlay).
  factions?: boolean;
  // The board up keeps a creature, a marker or a secret door from the
  // players (src/lib/dm/board-secrets.ts boardSecretsNow).
  boardSecrets?: boolean;
  // The newest player lines at an English table, read for the English words
  // of ENGLISH_INTENT (none at another table), and the tool a card played
  // from the Hand names.
  englishPlayerText?: string;
  cardTool?: string | null;
};

// English words in the players' newest lines that call for a group, read
// only at an English table. Deliberately plain: a miss costs one more_tools
// call, a false hit a few hundred tokens. An extra: at a table in another
// language every group these would open is that one more_tools call away.
const ENGLISH_INTENT: Array<[ToolGroupId, RegExp]> = [
  // Trading words, and the places that sell: walking into a smithy has to
  // offer open_shop before the DM describes its shelf.
  ["shop", /\b(buy|buys|buying|bought|sell|sells|selling|sold|shop|shops|shopping|merchants?|wares|browse|browsing|haggle|haggling|barter|bartering|prices?|(?:black|weapon)?smiths?|smithy|smithies|forges?|armou?rers?|stores?|stalls?|stand|stands|vendors?|traders?|trading post|markets?|marketplace|bazaars?|apothecary|apothecaries|herbalists?|alchemists?|outfitters?|provisioners?|fletchers?)\b/i],
  ["world", /\b(travel|journey|road|ride (?:to|north|south|east|west)|march|wagons?|carriages?|coach|caravan|sail(?:s|ed|ing)?|voyage|ferry|boat|ship|days? (?:later|pass)|wait (?:until|for)|treasure|hoard|loot|break (?:down|open|the)|smash|weather)\b/i],
  ["explore", /\b(craft|crafting|downtime|research|train(?:ing)?|lifestyle|carouse|lift|drag|push|haul|disease|poison(?:ed)?|madness)\b/i],
  ["hazards", /\b(trap|traps|fall|falls|jump|leap|climb|drown|swim|lava|fire|burning|freezing|suffocat\w*)\b/i],
  ["mounts", /\b(horse|horses|mount|mounts|saddle|steed|pony)\b/i],
  ["custody", /\b(prisoners?|captives?|tie (?:him|her|them) up|bind (?:him|her|them)|untie|shackles?|knock (?:him|her|them) out)\b/i],
  // A player asking to change weapons says swap, switch or equip far more
  // often than draw or stow: "swap my dagger for the shortsword" opened no
  // group, and the storyteller narrated a change it never made (issue 1105).
  ["gear", /\b(drops?|dropping|draws?|drawing|sheathes?|unsheathes?|stows?|shield|picks? up|swap(?:s|ped|ping)?|switch(?:es|ed|ing)?|(?:un)?equip(?:s|ped|ping)?|wield(?:s|ed|ing)?|put(?:s|ting)? away|(?:take|takes|taking|took) out|(?:hand|give)(?:s|ed)? (?:it|him|her|them|over|my|the|his|their))\b/i],
  ["relationships", /\b(romance|kiss|flirt|court|befriend|friendship)\b/i],
  ["pets", /\b(familiar|pet|animal companion)\b/i],
  ["binder", /\b(quest|quests|handout|map of|letter|journal|clue|clues)\b/i],
  ["factions", /\b(faction|guild|reputation)\b/i],
  ["effects", /\b(curse|cursed|blessing|boon)\b/i],
  ["scenes", /\b(chase|heist|infiltrat\w*)\b/i],
  ["sheet", /\b(learn (?:the )?spell|copy (?:the )?spell|level up|rename)\b/i],
];

export function autoGroups(signals: ProfileSignals): Set<ToolGroupId> {
  const groups = new Set<ToolGroupId>();
  if (signals.shopOpen) groups.add("shop");
  if (signals.mounts) groups.add("mounts");
  if (signals.trackedNpcs) groups.add("custody");
  if (signals.pets) groups.add("pets");
  if (signals.scene) groups.add("scenes");
  if (signals.quests) groups.add("binder");
  if (signals.inEncounter && signals.legendary) groups.add("legendary");
  if (signals.caster) groups.add("spells");
  if (signals.advanceReady) groups.add("relationships");
  if (signals.factions) groups.add("factions");
  if (signals.boardSecrets) groups.add("secrets");
  const text = signals.englishPlayerText ?? "";
  for (const [group, pattern] of ENGLISH_INTENT) {
    if (pattern.test(text)) groups.add(group);
  }
  const carded = signals.cardTool ? groupOfTool(signals.cardTool) : null;
  if (carded) groups.add(carded);
  return groups;
}

// The names a compact call offers, out of the full set it would offer.
export function compactToolNames(
  fullNames: readonly string[],
  signals: ProfileSignals,
  opened: Iterable<ToolGroupId>,
): Set<string> {
  const groups = new Set<ToolGroupId>([...autoGroups(signals), ...opened]);
  const core = new Set([...CORE_ALWAYS, ...(signals.inEncounter ? CORE_COMBAT : CORE_EXPLORE)]);
  // Out of a fight the exploring core is the core, not a group to open.
  if (!signals.inEncounter) groups.add("outside");
  const offered = new Set<string>();
  for (const name of fullNames) {
    const inGroups = GROUPED.get(name) ?? [];
    // A tool no group names is core: a new tool is never hidden by omission.
    if (core.has(name) || !inGroups.length || inGroups.some((group) => groups.has(group))) {
      offered.add(name);
    }
  }
  return offered;
}

// The groups the call does not already offer, for more_tools to name.
export function closedGroups(fullNames: readonly string[], offered: ReadonlySet<string>): ToolGroupId[] {
  return GROUP_IDS.filter((id) => TOOL_GROUPS[id].tools.some((name) => fullNames.includes(name) && !offered.has(name)));
}

// The groups and what each holds ride in the group argument's description,
// which no reader caps: in the function's description they ran to 1,609
// characters with every group closed, past the 1,024 OpenAI's Chat
// Completions (and the hosts that copy its validation) take for one, and the
// 400 cost the table its turn (gap sweep 2026-11-09).
export function moreToolsTool(closed: readonly ToolGroupId[]): ToolDefLike {
  return {
    type: "function",
    function: {
      name: MORE_TOOLS,
      description: "More actions than the ones listed here. Name a group and its actions are offered from your next reply on; call it before narrating anything that needs them.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          group: { type: "string", enum: [...closed], description: `The group whose actions you need: ${closed.map((id) => `${id} (${TOOL_GROUPS[id].summary})`).join("; ")}.` },
          tool: { type: "string", description: "An action's name, to read its full instructions." },
        },
      },
    },
  };
}

function firstSentence(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const match = /^(.+?[.!?])(?=\s|$)/.exec(clean);
  const sentence = match ? match[1] : clean;
  return sentence.length > max ? `${sentence.slice(0, max).replace(/\s+\S*$/, "")}...` : sentence;
}

function compactSchema(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(compactSchema);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, field]) => [
      key,
      key === "description" && typeof field === "string" ? firstSentence(field, 100) : compactSchema(field),
    ]),
  );
}

// Arguments the compact set leaves off its tools: each is a choice the Hand
// makes for the player and sends itself (a card the engine resolves with no
// model call), and a 16K window has no room for it. A model that names one
// anyway is still heard: the server reads every argument it knows.
export const COMPACT_OMITS: Record<string, string[]> = {
  // The creatures of the user's choice an area feature takes (Order's Demand,
  // Champion Challenge, Conquering Presence, Dreadful Aspect); without it, every foe in reach.
  // And someone with no sheet a healing feature is used on (issue 1681): with
  // it a shop turn's group no longer fitted the 16K core. Their name in
  // targetCharacterId does the same (feature-on-npc.ts strangerNamed).
  use_resource: ["targetEnemyIds", "onNpc"],
  // The monster an enemy rides (issue 1055), a field of each entry of the
  // list: the 16K core had under ten tokens to spare when it came (a shop
  // turn's group no longer fitted beside it), and a pair fielded at the
  // console or by a larger model is told in GAME STATE all the same.
  // And who stands outside a building with the foes (issue 1787): one left out
  // of the fight is named in absent, which it keeps. And who opens a door to
  // come in (issue 740): left unsaid, they are in the room and roll the same.
  start_encounter: ["enemies[].mount", "enemies[].controlled", "building.outside", "behindDoor"],
  run_prepared_encounter: ["behindDoor"],
  add_enemies: ["enemies[].mount", "enemies[].controlled"],
  // Where an enemy steps down from its mount (issue 1091): with neither, the
  // nearest open square beside it.
  dismount: ["x", "y"],
  // The light on what a check by sight looks at (place-light.ts
  // rollerLight): with it a shop turn's group no longer fitted the 16K core.
  // The question a check in the dark asks names it, and is heard.
  request_roll: ["seenIn"],
  group_check: ["seenIn"],
  // What goods no list has are, and a scroll's spell (issue 1317): with them
  // a shop turn's group no longer fitted the 16K core. A purchase of such
  // goods is refused by the gate naming both (ai-gate.ts itemFacts), and the
  // retry that sends them is read.
  purchase: ["items[].tags", "items[].spell"],
  // The players' yes to a forced march, and when a rest ends: with them a
  // shop turn's group no longer fitted the 16K core. The refusal that puts the
  // march's price to the table names the first, and the server reads the
  // second off the players' own posts (rest-plan.ts).
  travel: ["forcedMarch"],
  take_rest: ["until"],
};

// Arguments only a table with a pet can use (ProfileSignals.pets): a call to
// a table with none leaves them off, on every profile (turn.ts dmTurnTools).
// heal's petName alone is about 20 tokens, and the 16K core had less than
// that to spare once it came (a shop turn's group no longer fitted beside
// it); request_roll's (a pet's own check, issue 1219) left a 48K window under
// the trimmed set's spare room.
export const COMPACT_PET_FIELDS: Record<string, string[]> = {
  heal: ["petName"],
  request_roll: ["petName"],
};

// `tool` as a table with no pet is offered it.
export function withoutPetFields<T extends ToolDefLike>(tool: T): T {
  const omit = COMPACT_PET_FIELDS[tool.function.name];
  const schema = tool.function.parameters as { properties?: Record<string, unknown> } | undefined;
  if (!omit || !schema?.properties) {
    return tool;
  }
  return { ...tool, function: { ...tool.function, parameters: { ...schema, properties: Object.fromEntries(Object.entries(schema.properties).filter(([key]) => !omit.includes(key))) } } };
}

// Who is not where a fight breaks out, how far off it opens and on what ground:
// read from the story by the app at a table where it can
// (src/lib/dm/fight-placement.ts), which offers its narrator none of these. A
// call that names one anyway is still read. Who lay in wait stays, though the
// app reads that too: enemies the narrator has only now thought of springing on
// the party are in no line of the story yet.
export const PLACEMENT_FIELDS: Record<string, string[]> = {
  start_encounter: ["absent", "behindDoor", "building.outside", "distanceFeet", "scene"],
  run_prepared_encounter: ["absent", "behindDoor", "building.outside", "distanceFeet", "scene"],
};

// The building's words, where they would speak of the fields left out above.
const BUILDING_ALONE: Record<string, string> = {
  start_encounter: "Party inside a building, enemies outside on enemySide. A besieged house, a barricaded inn: the door faces them, and the result says how far off they stand.",
};

// `tool` as a table whose app places people is offered it.
export function withoutPlacementFields<T extends ToolDefLike>(tool: T): T {
  const omit = PLACEMENT_FIELDS[tool.function.name];
  if (!omit) {
    return tool;
  }
  const parameters = withoutFields(omit, tool.function.parameters) as { properties?: Record<string, object> } | undefined;
  const words = BUILDING_ALONE[tool.function.name];
  const building = parameters?.properties?.building;
  return {
    ...tool,
    function: { ...tool.function, parameters: words && building ? { ...parameters, properties: { ...parameters.properties, building: { ...building, description: words } } } : parameters },
  };
}

function withoutOmitted(name: string, parameters: unknown): unknown {
  return withoutFields(COMPACT_OMITS[name], parameters);
}

function withoutFields(omit: readonly string[] | undefined, parameters: unknown): unknown {
  const schema = parameters as { properties?: Record<string, unknown>; required?: string[] } | undefined;
  if (!omit || !schema?.properties) {
    return parameters;
  }
  const kept = Object.entries(schema.properties).filter(([key]) => !omit.includes(key));
  // "list[].field" names a field of a list's entries, "group.field" one of a
  // group's own.
  const under = (prefix: string) => omit.flatMap((entry) => (entry.startsWith(prefix) ? [entry.slice(prefix.length)] : []));
  return {
    ...schema,
    properties: Object.fromEntries(kept.map(([key, value]) => [key, withoutGroupFields(withoutEntryFields(value, under(`${key}[].`)), under(`${key}.`))])),
    ...(schema.required ? { required: schema.required.filter((key) => !omit.includes(key)) } : {}),
  };
}

function withoutGroupFields(group: unknown, fields: string[]): unknown {
  const schema = group as { properties?: Record<string, unknown> } | undefined;
  if (!fields.length || !schema?.properties) {
    return group;
  }
  return { ...schema, properties: Object.fromEntries(Object.entries(schema.properties).filter(([key]) => !fields.includes(key))) };
}

function withoutEntryFields(list: unknown, fields: string[]): unknown {
  const schema = list as { items?: { properties?: Record<string, unknown> } } | undefined;
  if (!fields.length || !schema?.items?.properties) {
    return list;
  }
  return { ...schema, items: { ...schema.items, properties: Object.fromEntries(Object.entries(schema.items.properties).filter(([key]) => !fields.includes(key))) } };
}

// A tool with its descriptions cut to their first sentence; names, kinds,
// enums and what is required are untouched, but for the few arguments
// COMPACT_OMITS names. The cut is safe because every
// description is written to be cut: its first sentence stands alone, within
// the caps above, and carries what the model must get right (what the tool
// does or the field is, and the values, codes or ids the engine reads); what
// follows is detail, examples and edge cases a cut may drop.
// scripts/test-tool-descriptions.mjs holds it.
export function compactTool<T extends ToolDefLike>(tool: T): T {
  // more_tools is the compact profile's own and already short; its group
  // argument lists what each group holds, which a cut to one sentence would
  // lose.
  if (tool.function.name === MORE_TOOLS) {
    return tool;
  }
  return {
    ...tool,
    function: {
      ...tool.function,
      ...(tool.function.description ? { description: firstSentence(tool.function.description, 200) } : {}),
      ...(tool.function.parameters ? { parameters: compactSchema(withoutOmitted(tool.function.name, tool.function.parameters)) } : {}),
    },
  };
}

type FieldSchema = { description?: string; items?: { properties?: Record<string, FieldSchema> } };

// The whole of one tool's instructions, as more_tools returns them. A list
// of entries (pc_attack's attacks) has its entries' fields as list[].field.
export function toolHelp(tool: ToolDefLike): Record<string, unknown> {
  const parameters = tool.function.parameters as { properties?: Record<string, FieldSchema> } | undefined;
  return {
    tool: tool.function.name,
    instructions: tool.function.description ?? "",
    parameters: Object.fromEntries(
      Object.entries(parameters?.properties ?? {}).flatMap(([name, schema]) => [
        [name, schema.description ?? ""],
        ...Object.entries(schema.items?.properties ?? {}).map(([field, inner]) => [`${name}[].${field}`, inner.description ?? ""]),
      ]),
    ),
  };
}

// What a more_tools call asked for.
export function readMoreToolsCall(rawArguments: string): { group: ToolGroupId | null; tool: string | null } {
  let args: { group?: unknown; tool?: unknown } = {};
  try {
    args = JSON.parse(rawArguments || "{}") as typeof args;
  } catch {
    // An unreadable call asks for nothing; the result says what it can ask.
  }
  const group = typeof args.group === "string" && isToolGroup(args.group.trim().toLowerCase()) ? (args.group.trim().toLowerCase() as ToolGroupId) : null;
  const tool = typeof args.tool === "string" && args.tool.trim() ? args.tool.trim() : null;
  return { group, tool };
}

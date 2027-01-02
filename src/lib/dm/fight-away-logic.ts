import { textKey, words } from "@/lib/language/text-logic";

// Who a fight goes on without (issue 740). start_encounter's `absent` names
// the party characters too far off to reach the fight within a few rounds,
// unaware of it, or shut off from it with no way through: a barred door, a
// wall, another floor. They roll no initiative, take no slot in the order and
// stand on no token until an initiative roll brings them in. An NPC travelling
// with the party is named the same way, and npc_state withParty brings them
// (fight-away.ts). "Away" here so it does not read as encounter-summary.ts
// absentFighters, who fought and have left the party since.
//
// A shut door or hatch they can open themselves does not keep anyone out: they
// roll initiative with the rest and act on their own turn. `behindDoor` names
// them, so that until that turn nothing reaches them through it (issue 1787: a
// hero in the cistern under a closed trapdoor was struck through the floor).

type Named = { id: string; name: string };
// Somebody of the Cast, who answers to more than one name.
type Known = Named & { aliases?: readonly string[] };

export type AwayNames = { ids: string[] } | { error: string };

// A whole name (or a sheet's id) first, so "Alice" still names Alice beside
// an Alice Smith. Only then one word of a name.
function namedBy(asked: string, roster: readonly Named[]): Named[] {
  const key = textKey(asked);
  if (!key) {
    return [];
  }
  const whole = roster.filter((sheet) => sheet.id === asked || textKey(sheet.name) === key);
  return whole.length ? whole : roster.filter((sheet) => words(sheet.name).some((word) => textKey(word) === key));
}

// The sheets `absent` names, or what is wrong with it. Who leaves a fight is
// never guessed: a name that fits nobody or several refuses the whole call.
// One entry may hold several names ("Alice, Bob"), unless it is a whole name
// that has the comma in it ("Alice, the Brave"). `cast`: the NPCs who may
// stand with the party, asked only for a name no character answers to.
// `field`: the argument being read, for the refusal.
export function resolveAwayNames(asked: readonly string[], roster: readonly Named[], cast: readonly Known[] = [], field = "absent"): AwayNames {
  const called = cast.flatMap((npc) => [npc.name, ...(npc.aliases ?? [])].map((name) => ({ id: npc.id, name })));
  const find = (name: string): Named[] => {
    const heroes = namedBy(name, roster);
    return heroes.length ? heroes : [...new Map(namedBy(name, called).map((npc) => [npc.id, { ...npc, name: cast.find((each) => each.id === npc.id)?.name ?? npc.name }])).values()];
  };
  const ids = new Set<string>();
  const unknown: string[] = [];
  const ambiguous: string[] = [];
  for (const entry of asked) {
    const names = find(entry).length ? [entry] : entry.split(/[,;]/).map((name) => name.trim()).filter(Boolean);
    for (const name of names) {
      const matches = find(name);
      if (matches.length === 1) {
        ids.add(matches[0].id);
      } else if (matches.length) {
        ambiguous.push(`"${name}" could be ${matches.map((sheet) => sheet.name).join(" or ")}`);
      } else {
        unknown.push(name);
      }
    }
  }
  const refusals = [
    ...(unknown.length ? [`No party character is called ${unknown.map((name) => `"${name}"`).join(", ")}. The party is: ${roster.map((sheet) => sheet.name).join(", ")}.`] : []),
    ...(ambiguous.length ? [`In ${field}, ${ambiguous.join("; ")}: send the whole name.`] : []),
  ];
  return refusals.length ? { error: `${refusals.join(" ")} No fight was started.` } : { ids: [...ids] };
}

// The sheets at the fight. The caller already holds the encounter, so asking
// costs no read, which is why this is not inside fieldedSheets: most of its
// callers ask about the party outside any fight, and each would pay for a
// lookup and answer a question it did not ask.
export function atTheFight<T extends { id: string }>(encounter: { awayIds: readonly string[] }, sheets: T[]): T[] {
  return encounter.awayIds.length ? sheets.filter((sheet) => !encounter.awayIds.includes(sheet.id)) : sheets;
}

// Whether they are still behind a door they can open, in the order and not yet
// in the room.
export function behindDoor(encounter: { legendary: { door?: readonly string[] } }, id: string): boolean {
  return encounter.legendary.door?.includes(id) ?? false;
}

// Whether no blow reaches them: the fight goes on without them, or a shut door
// is still between.
export function beyondReach(encounter: { awayIds: readonly string[]; legendary: { door?: readonly string[] } }, id: string): boolean {
  return encounter.awayIds.includes(id) || behindDoor(encounter, id);
}

// Why, and what to do about it, for the GM.
export function beyondReachWords(names: readonly string[], door: boolean, reach: string): string {
  const one = names.length === 1;
  return door
    ? `${names.join(" and ")} ${one ? "is" : "are"} still behind a shut door, so ${reach}. ${one ? "They come" : "Each comes"} in on their own turn.`
    : `${names.join(" and ")} ${one ? "is" : "are"} not at this fight, so ${reach}. Bring them in first with their initiative roll (request_roll kind=initiative) if the story has brought them here.`;
}

// A creature a spell made goes where its maker goes: left at the fight it
// would roll, stand on the board and act for someone who is not there.
export function withFollowers(ids: readonly string[], sheets: ReadonlyArray<{ id: string; summon?: { casterId: string } | null }>): string[] {
  return [...new Set([...ids, ...sheets.filter((sheet) => sheet.summon && ids.includes(sheet.summon.casterId)).map((sheet) => sheet.id)])];
}

// What a call reaches: who does it, who it lands on, and whether it comes
// from or lands on the fight itself (an enemy, the board).
type Reach = { actor: string; marks: string[]; fight: boolean };

const refs = (...values: unknown[]): string[] =>
  values.flatMap((value) => (typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap((entry) => refs(entry && typeof entry === "object" ? (entry as { characterId?: unknown }).characterId : entry)) : [])).filter(Boolean);
const said = (value: unknown): string => (typeof value === "string" ? value : "");

function reachOf(name: string, args: Record<string, unknown>): Reach | null {
  switch (name) {
    case "aoe_damage": {
      const actor = said(args.casterCharacterId);
      const enemies = refs(args.enemyIds);
      const marks = [...refs(args.characterIds), ...said(args.targets).split(",").map((part) => part.trim()).filter(Boolean), ...enemies];
      return { actor, marks, fight: !actor || enemies.length > 0 || !marks.length };
    }
    case "legendary_action":
      return { actor: "", marks: refs(args.targetCharacterId), fight: true };
    case "declare_intent":
      return { actor: "", marks: refs(args.target), fight: true };
    case "cast_at_player":
      // With no enemy behind it, it is a hazard, and one can be where they are.
      return args.casterEnemyId ? { actor: "", marks: refs(args.characterId), fight: true } : null;
    case "set_condition":
      return args.sourceEnemyId || args.sourceCharacterId ? { actor: said(args.sourceCharacterId), marks: refs(args.characterId), fight: Boolean(args.sourceEnemyId) } : null;
    case "cast_buff":
      return { actor: said(args.characterId), marks: refs(args.targetCharacterIds), fight: Boolean(args.targetEnemyId) };
    case "heal":
      return { actor: said(args.casterId), marks: refs(args.characterId, args.targets), fight: false };
    case "stabilize":
      return { actor: said(args.healerId), marks: refs(args.characterId), fight: false };
    case "use_item":
    case "use_resource":
    case "take_action":
    case "use_reaction":
      return { actor: said(args.characterId), marks: refs(args.targetCharacterId), fight: Boolean(args.targetEnemyId) };
    case "handle_item":
      return { actor: said(args.characterId), marks: refs(args.toCharacterId), fight: false };
    case "pc_attack":
    case "cast_at_enemy":
    case "pet_attack":
      return { actor: said(args.characterId), marks: [], fight: true };
    default:
      return null;
  }
}

// Whether this tool can cross between the fight and someone away, asked first
// so the rest of the tools pay for no read of the encounter.
export function canCrossAway(name: string, args: Record<string, unknown>): boolean {
  return reachOf(name, args) !== null;
}

// No token means no reach for the engine to measure, so a call naming someone
// away landed as if they stood there: a blast, a hold, a touch from across
// the map. Reach does not cross the edge of the fight, either way. Two who are
// away may be together, and what the story does where they are (apply_damage,
// apply_hazard, afflict, a condition or effect with nobody at the fight behind
// it) is no reach from the fight, so it stays the GM's.
// `door`: those of them who are only behind a door they will open.
export function awayRefusal(name: string, args: Record<string, unknown>, away: readonly Named[], door: ReadonlySet<string> = new Set()): string | null {
  const reach = reachOf(name, args);
  const named = (ref: string) => away.find((sheet) => sheet.id === ref || textKey(sheet.name) === textKey(ref));
  if (!reach || !away.length) {
    return null;
  }
  const actor = named(reach.actor);
  if (actor) {
    return reach.fight || reach.marks.some((mark) => !named(mark)) ? `${beyondReachWords([actor.name], door.has(actor.id), "this cannot reach it")} Nothing was rolled or spent.` : null;
  }
  const marks = [...new Map(reach.marks.flatMap((mark) => named(mark) ?? []).map((each) => [each.id, each])).values()];
  return marks.length && (reach.fight || reach.actor)
    ? `${beyondReachWords(marks.map((mark) => mark.name), marks.every((mark) => door.has(mark.id)), "this cannot reach them")} Name someone who is there. Nothing was rolled or spent.`
    : null;
}

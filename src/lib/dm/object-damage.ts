// Breaking things: the DMG's object table, a real attack roll against the
// object's armor class, and damage that stays on the object between blows.
//
// SRD 5.1 (Gamemastering, Objects): an object has an Armor Class by its
// material and hit points by its size; objects are immune to poison and
// psychic damage. Before this the tool took the model's damage, rolled no
// attack, and forgot every blow, so a door took whatever cumulative number
// the model remembered to pass.
//
// A named object keeps the damage it has taken on the campaign clock
// (`objects`), so a second blow on "the oak door" adds to the first, and so
// does what the first call naming it decided it is (its AC, hit points and
// damage threshold): a later call that leaves the material out does not
// turn the iron gate into the default wooden one. A broken object stays
// broken, so a blow at its splinters breaks nothing a second time.

import { boardAfterBreaking } from "@/lib/dm/moving-parts-worked";
import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getClock, setClock } from "@/lib/db/clock";
import { getCurrentLocation } from "@/lib/db/locations";
import type { ObjectRecord } from "@/lib/dm/march-state";
import type { RollAttacker } from "@/lib/db/rolls";
import { objectTarget, swingParts, thrownSaid, type WordedParts } from "@/lib/roll-parts";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { d20Expression, isValidExpression, rollExpression, type Advantage, type RollResult } from "@/lib/dice";
import { ragingMeleeBonus, type AttackProfile } from "@/lib/dm/attack-logic";
import { exhaustionRollState, mergeAdvantage } from "@/lib/dm/condition-logic";
import { wearsUntrainedArmor } from "@/lib/srd/armor";
import { heavyInSmallHands } from "@/lib/dm/attack-burdens";
import { hasHalflingLuck } from "@/lib/srd/feature-effects";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { rollCharacterD20 } from "@/lib/dm/character-roll";
import { recordRoll } from "@/lib/dm/roll-record";
import { sourceDamageThrown } from "@/lib/dm/roll-card";
import { harmSource } from "@/lib/roll-sources";
import { critDamageExpression } from "@/lib/dm/encounter-logic";
import { buildAttackProfile } from "@/lib/dm/pc-attack-profile";
import { objectProfile, type ObjectMaterial, type ObjectSize } from "@/lib/srd/objects";
import { breakWallSection, sectionHit, wallSectionFor } from "@/lib/dm/zone-walls";
import { badArguments, toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { unknownSheetRef } from "@/lib/dm/rolls";
import { freeFromNet, NET_AC, NET_HP, netObject, nettedId } from "@/lib/dm/net-hold";
import { breakManacles, MANACLES_AC, MANACLES_HP, manaclesKey, manaclesObject } from "@/lib/dm/manacles";
import { freeFromHold, heldId, holdObject } from "@/lib/dm/creature-hold";
import { damageAdjust } from "@/lib/dm/damage-logic";
import { vesselObject } from "@/lib/dm/genie-vessel";
import { playMoment } from "@/lib/dm/table-sounds";
import { breakSound } from "@/lib/ambience/moment-sounds-logic";

export const OBJECT_MATERIALS: ObjectMaterial[] = [
  "cloth", "paper", "rope", "crystal", "glass", "ice", "wood", "bone", "stone", "iron", "steel", "mithral", "adamantine",
];
export const OBJECT_SIZES: ObjectSize[] = ["tiny", "small", "medium", "large"];

const objectSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  // A sectioned wall's section (src/lib/dm/zone-walls.ts).
  section: z.coerce.number().int().min(1).max(99).optional(),
  // Manacles: the creature whose set is struck, when several are bound
  // (manacles.ts manaclesObject).
  bound: z.string().trim().min(1).max(80).optional(),
  material: z.enum(OBJECT_MATERIALS as [ObjectMaterial, ...ObjectMaterial[]]).optional(),
  size: z.enum(OBJECT_SIZES as [ObjectSize, ...ObjectSize[]]).optional(),
  fragile: z.coerce.boolean().optional(),
  damage: z.string().max(30).optional(),
  damageType: z.string().max(30).optional(),
  characterId: z.string().max(80).optional(),
  weapon: z.string().max(80).optional(),
  improvised: z.coerce.boolean().optional(),
  ac: z.coerce.number().int().min(1).max(30).optional(),
  hp: z.coerce.number().int().min(1).max(1000).optional(),
  // SRD 5.1 (Objects): a big object's damage threshold. A blow below it is
  // superficial and takes nothing off; one at or above it lands whole.
  threshold: z.coerce.number().int().min(1).max(100).optional(),
  reason: z.string().optional(),
});

// An object is the one of that name where the party is: "the door" broken
// in the crypt is not the door of the next inn, nor of the material the
// crypt's was. A place's id is cut to its first eight characters so the key
// fits the clock's 60 (src/lib/dm/march-state.ts); a table with no place
// set keeps the name alone.
function keyOf(campaignId: string, name: string): string {
  const place = getCurrentLocation(campaignId)?.id.slice(0, 8) ?? "";
  return `${place ? `${place}:` : ""}${textKey(name)}`.slice(0, 60);
}

// A roll at an object, on record. A character's own attack and damage come
// through rollCharacterD20, so the door reads whose dice they were: entered
// at the table, they are stored and sent as the player's.
function cardRoll(campaign: Campaign, turn: DmTurn | null, characterId: string | null, kind: "attack" | "damage", parts: WordedParts, result: RollResult, attacker: RollAttacker) {
  recordRoll({ campaignId: campaign.id, characterId, requestedBy: "dm", kind, parts, result, attacker, turn });
}

// What the clock keeps of a named object, or null for one never named.
function objectRecord(campaignId: string, name: string): ObjectRecord | null {
  return getClock(campaignId).objects?.[keyOf(campaignId, name)] ?? null;
}

function recordObject(campaignId: string, name: string, record: ObjectRecord) {
  const current = getClock(campaignId);
  const objects = { ...(current.objects ?? {}) };
  // Written last, so the 40 kept are the ones most lately struck.
  const key = keyOf(campaignId, name);
  delete objects[key];
  objects[key] = record;
  const kept = Object.entries(objects).slice(-40);
  setClock(campaignId, { ...current, objects: Object.fromEntries(kept) });
}

function forgetObject(campaignId: string, name: string) {
  const current = getClock(campaignId);
  const objects = { ...(current.objects ?? {}) };
  delete objects[keyOf(campaignId, name)];
  setClock(campaignId, { ...current, objects });
}

// SRD 5.1, Objects: "Objects are immune to poison and psychic damage"; and
// a net is cut by slashing damage alone (SRD 5.1, Net). Written once, for a
// blow struck and for the odds of one.
const OBJECTS_SHRUG_OFF = /^(poison|psychic)$/;
const cutsNet = (damageType: string) => damageType === "slashing";

// What a character's blows can do to an object, asked before any is struck
// (`odds` below): whether their weapon can harm it at all, why not when it
// cannot, and what one blow comes to on average, the misses counted in.
export type ObjectOdds = { canHarm: boolean; why: string; perBlow: number; hpLeft: number; type: string };

// `odds`: answer what the blows of this call could do, and strike nothing
// (world-tools.ts handleDamageObject, a thing broken with time to spare).
export function damageObject(
  campaign: Campaign | null,
  turn: DmTurn | null,
  rawArguments: string,
  odds = false,
): ToolResult {
  let args: z.infer<typeof objectSchema>;
  try {
    args = objectSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments for damage_object.", error, rawArguments);
  }
  // A section of a Wall of Ice has its own numbers (src/lib/dm/zone-walls.ts).
  const section = campaign && args.name ? wallSectionFor(campaign.id, args.name, args.section) : null;
  if (section && "error" in section) {
    return section;
  }
  // A net holding a creature has the net's own numbers, kept per creature
  // it holds (net-hold.ts).
  const net = campaign && args.name && !section ? netObject(campaign.id, args.name) : null;
  if (net && "error" in net) {
    return net;
  }
  // Manacles are iron with 15 hit points (SRD 5.1); broken, the creature
  // they bind is free (manacles.ts).
  const shackle = campaign && args.name && !section && !net ? manaclesObject(campaign.id, args.name, args.bound) : null;
  if (shackle && "error" in shackle) {
    return shackle;
  }
  // A creature's webbing holding someone has the block's numbers
  // (creature-hold.ts), kept per creature it holds.
  const web = campaign && args.name && !section && !net && !shackle ? holdObject(campaign.id, args.name) : null;
  if (web && "error" in web) {
    return web;
  }
  // A Genie warlock's vessel has its warlock's numbers (genie-vessel.ts).
  const vessel = campaign && args.name && !section && !net && !shackle && !web ? vesselObject(campaign.id, args.name) : null;
  // Each section keeps its own damage between blows.
  const kept = section ? `${section.zoneId} ${section.section}` : net ? `net ${nettedId(net.netted)}` : shackle ? (manaclesKey(shackle.bound) ?? args.name) : web ? `hold ${heldId(web.held)}` : vessel ? vessel.key : args.name;
  const record = campaign && kept ? objectRecord(campaign.id, kept) : null;
  const profile = objectProfile(args.material ?? "wood", args.size ?? "medium", args.fragile);
  // A section's numbers are its wall's; an object already named keeps the
  // numbers its first call decided; only a new one reads this call's.
  const ac = section?.ac ?? (net ? NET_AC : undefined) ?? (shackle ? MANACLES_AC : undefined) ?? web?.hold.ac ?? vessel?.ac ?? record?.ac ?? args.ac ?? profile.ac;
  const hp = section?.hp ?? (net ? NET_HP : undefined) ?? (shackle ? MANACLES_HP : undefined) ?? web?.hold.hp ?? vessel?.hp ?? record?.hp ?? args.hp ?? profile.hp;
  const threshold = record ? record.threshold : args.threshold;
  const already = record?.taken ?? 0;
  const restated =
    vessel && ((args.ac !== undefined && args.ac !== ac) || (args.hp !== undefined && args.hp !== hp) || args.material !== undefined || args.size !== undefined)
      ? `${vessel.owner}'s vessel is a Tiny object of their own numbers: AC ${ac} (their spell save DC), ${hp} HP (warlock level + proficiency bonus)`
      : record && !section && !net && !shackle && !web && ((args.ac !== undefined && args.ac !== ac) || (args.hp !== undefined && args.hp !== hp) || args.material !== undefined || args.size !== undefined)
      ? `kept as it was first described: AC ${ac}, ${hp} HP${threshold ? `, damage threshold ${threshold}` : ""}`
      : null;
  if (record?.broken) {
    return {
      ok: true,
      ac,
      hp,
      damage: 0,
      broken: true,
      damageTaken: hp,
      hpLeft: 0,
      note: `${args.name ?? "That object"} is already broken; there is nothing left to break. Narrate what is left of it.`,
    };
  }

  let dealt: number | null = null;
  let type = (args.damageType ?? "").trim().toLowerCase();
  const notes: string[] = [];
  const sheet = args.characterId ? getSheetById(args.characterId) : null;
  if (args.characterId && (!sheet || (campaign && sheet.campaignId !== campaign.id))) {
    return campaign ? unknownSheetRef("characterId", args.characterId, listSheets(campaign.id)) : { error: "Unknown characterId; use one from GAME STATE.", retry: true };
  }
  if (sheet && campaign) {
    // The character's own attack, from their sheet: the roll has to beat the
    // object's AC before any damage lands.
    const built = buildAttackProfile(campaign.id, sheet, { weapon: args.weapon, improvised: args.improvised });
    if ("error" in built) {
      return toolError(built);
    }
    // The character's own attack roll (src/lib/dm/character-roll.ts): on
    // physical dice their player rolls it, and a miss waits on what they hold.
    // What the attacker's own state does to any attack roll of theirs, as
    // on a creature (pc-attack-situation.ts): exhaustion 3 or more, armor
    // worn untrained, a heavy weapon in Small hands. Halfling Lucky rerolls
    // a natural 1. The object's roll was a plain d20 whatever they were.
    const own = objectSwingState(sheet, built.profile);
    notes.push(...own.notes);
    if (odds) {
      // The weapon's own dice at their least, most and middle, with no die
      // thrown: a crit is the most a blow can deal.
      const bonus = ragingMeleeBonus(sheet, built.profile);
      const dice = bonus ? `${built.profile.damageExpression}+${bonus}` : built.profile.damageExpression;
      const most = Math.max(0, rollExpression(critDamageExpression(dice), (sides) => sides).total);
      const usual = Math.max(0, (rollExpression(dice, () => 1).total + rollExpression(dice, (sides) => sides).total) / 2);
      const kind = type || built.profile.damageType || "";
      const through = (amount: number) => (web ? damageAdjust(amount, kind, "", web.hold.immune ?? "", web.hold.vulnerable ?? "", { magical: false, spell: false }).amount : amount);
      const why = OBJECTS_SHRUG_OFF.test(kind)
        ? `objects are immune to ${kind} damage`
        : net && !cutsNet(kind)
          ? "only slashing damage cuts a net"
          : through(most) <= 0
            ? `it is immune to ${kind || "that"} damage`
            : threshold && through(most) < threshold
              ? `its damage threshold is ${threshold}, and the hardest blow of ${built.profile.weapon} deals ${through(most)}`
              : "";
      // A natural 20 always hits and a natural 1 never does.
      const chance = Math.min(0.95, Math.max(0.05, (21 + built.profile.toHit - ac) / 20));
      // Under a threshold only the hard blows count: a rough share of them.
      const counted = threshold && through(usual) < threshold ? through(most) / 4 : through(usual);
      const reading: ObjectOdds = { canHarm: !why, why, perBlow: chance * counted, hpLeft: Math.max(0, hp - already), type: kind };
      return { ok: true, odds: reading };
    }
    // The weapon swung and the object it is swung at, as fields
    // (src/lib/roll-parts.ts): the roll's words are made from them, and the
    // character's last attack roll is what a fight's guess at the hand in
    // use reads. An object nobody named reads "an object", in the reader's
    // language.
    const swung = swingParts(built.profile, { kind: "object", ...(args.name ? { name: args.name } : {}) });
    const attack = rollCharacterD20(campaign, sheet, {
      kind: "attack",
      parts: swung,
      expression: d20Expression(built.profile.toHit, own.advantage).replace(/^(\d+d20(?:k[hl]\d+)?)/, hasHalflingLuck(sheet) ? "$1r1" : "$1"),
      advantage: own.advantage,
      attack: { ac },
    });
    const striker: RollAttacker = { kind: "sheet", id: sheet.id, name: sheet.name };
    cardRoll(campaign, turn, sheet.id, "attack", swung, attack, striker);
    const natural = attack.natural ?? 0;
    const hit = natural !== 1 && (natural === 20 || attack.total >= ac);
    if (!hit) {
      if (campaign && kept && !record) {
        recordObject(campaign.id, kept, { taken: 0, ac, hp, ...(threshold ? { threshold } : {}) });
      }
      return {
        ok: true,
        ac,
        hp,
        attack: attack.total,
        hit: false,
        ...(args.name ? { damageTaken: already } : {}),
        note: `The attack (${attack.total}) misses AC ${ac}; the object takes nothing.`,
      };
    }
    // Rage's bonus is for any melee weapon attack using Strength (SRD 5.1,
    // Rage), a door's as much as a goblin's.
    const rage = ragingMeleeBonus(sheet, built.profile);
    const base = rage ? `${built.profile.damageExpression}+${rage}` : built.profile.damageExpression;
    if (rage) {
      notes.push(`raging: +${rage} melee damage`);
    }
    const expression = natural === 20 ? critDamageExpression(base) : base;
    const damage = rollCharacterD20(campaign, sheet, { kind: "damage", expression, parts: swung });
    cardRoll(campaign, turn, sheet.id, "damage", swung, damage, striker);
    dealt = Math.max(0, damage.total);
    type = type || built.profile.damageType;
  } else if (args.damage) {
    if (/^-?\d+$/.test(args.damage.trim())) {
      dealt = Number(args.damage.trim());
    } else if (isValidExpression(args.damage)) {
      const rolled = rollExpression(args.damage);
      // Harm no character dealt (a hazard, a falling block): the roll of
      // the words the GM gave for it, else the GM's own dice.
      if (campaign) {
        sourceDamageThrown(campaign, turn, harmSource(null, args.reason), { targets: [objectTarget(args.name)] }, thrownSaid("plain", args.damage.trim(), { type }), rolled);
      }
      dealt = rolled.total;
    } else {
      return { error: `Invalid damage "${args.damage}".`, retry: true };
    }
  }
  // Said as a field too: blow after blow of it stops at the first
  // (world-tools.ts handleDamageObject).
  const immune = dealt !== null && OBJECTS_SHRUG_OFF.test(type);
  if (immune) {
    notes.push(`objects are immune to ${type} damage`);
    dealt = 0;
  }
  dealt = section && dealt ? sectionHit(section, dealt, type, notes) : dealt;
  // "Dealing 5 slashing damage to the net": no other kind cuts it.
  if (net && dealt && !cutsNet(type)) {
    notes.push(`only slashing damage cuts a net, and this was ${type || "untyped"}`);
    dealt = 0;
  }
  // The webbing's own defences, as its block prints them (creature-hold.ts).
  if (web && dealt) {
    const met = damageAdjust(dealt, type, "", web.hold.immune ?? "", web.hold.vulnerable ?? "", { magical: false, spell: false });
    if (met.note) {
      notes.push(`the ${web.hold.name}: ${met.note}`);
    }
    dealt = met.amount;
  }
  if (dealt !== null && threshold && dealt > 0 && dealt < threshold) {
    notes.push(`${dealt} is under its damage threshold of ${threshold}: superficial, nothing comes off`);
    dealt = 0;
  }
  if (restated) {
    notes.push(restated);
  }
  const taken = already + (dealt ?? 0);
  const broken = dealt !== null && taken >= hp;
  // Named once is decided: a call that only asks what the object is still
  // fixes its numbers for the blows after it.
  if (campaign && kept && (dealt !== null || !record)) {
    recordObject(campaign.id, kept, { taken: broken ? hp : taken, ac, hp, ...(threshold ? { threshold } : {}), ...(broken ? { broken: true } : {}) });
  }
  // A net cut and webbing torn make no noise worth one; manacles are iron.
  if (campaign && broken && !net && !web) {
    playMoment(campaign, breakSound(section ? "ice" : shackle ? "iron" : (args.material ?? "wood")));
  }
  // What it does to the board: a smashed door is a way through, a smashed
  // chain drops the bridge (moving-parts-worked.ts).
  if (campaign && args.name && broken && kept === args.name) {
    notes.push(...boardAfterBreaking(campaign, args.name, sheet?.id ?? null, turn));
  }
  if (campaign && section && broken) {
    notes.push(breakWallSection(campaign, section));
  }
  // Cut through, the net frees the creature unharmed and is destroyed; the
  // next net thrown at it starts whole.
  if (campaign && net && broken) {
    notes.push(freeFromNet(campaign, net.netted, true));
    forgetObject(campaign.id, `net ${nettedId(net.netted)}`);
  }
  if (campaign && shackle?.bound && broken) {
    notes.push(breakManacles(campaign, shackle.bound));
    forgetObject(campaign.id, manaclesKey(shackle.bound) ?? "");
  }
  if (campaign && web && broken) {
    notes.push(freeFromHold(campaign, web.held, true));
    forgetObject(campaign.id, `hold ${heldId(web.held)}`);
  }
  return {
    ok: true,
    ac,
    hp,
    ...(dealt !== null ? { damage: dealt, broken } : {}),
    ...(args.name ? { damageTaken: broken ? hp : taken, hpLeft: Math.max(0, hp - taken) } : {}),
    ...(notes.length ? { notes } : {}),
    ...(immune ? { immune: true } : {}),
    note:
      dealt === null
        ? `That object has AC ${ac} and ${hp} HP; a hit needs to beat AC ${ac} and enough damage to matter.`
        : broken
          ? `${dealt} damage brings it to ${taken} of its ${hp} HP: it breaks. Narrate it giving way.`
          : `${dealt} damage holds (${taken} of ${hp} HP taken${args.name ? "; the server keeps the count for the next blow" : ""}).`,
  };
}

// The attack roll's state from the attacker alone, for a swing at an object:
// no creature on the other side to see, dodge or lie prone.
function objectSwingState(sheet: CharacterSheet, profile: AttackProfile): { advantage: Advantage; notes: string[] } {
  const exhaustion = exhaustionRollState(sheet.exhaustion ?? 0, "attack");
  const untrained = wearsUntrainedArmor(sheet);
  const smallWithHeavy = heavyInSmallHands(sheet, profile);
  return {
    advantage: mergeAdvantage([exhaustion.advantage, ...(untrained || smallWithHeavy ? ["disadvantage" as const] : [])]),
    notes: [
      ...(exhaustion.note ? [exhaustion.note] : []),
      ...(untrained ? [`${sheet.name} wears armor they are not trained in: disadvantage`] : []),
      ...(smallWithHeavy ? [`${profile.weapon} is a heavy weapon and ${sheet.name} is Small: disadvantage`] : []),
    ],
  };
}

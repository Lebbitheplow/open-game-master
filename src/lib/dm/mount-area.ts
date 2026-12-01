// An area that catches a rider catches the mount under them: it stands in the
// same square. Until now an area reached the rider alone, so a fireball left
// the horse untouched and Mounted Combatant's third benefit had nothing to
// act on: "If your mount is subjected to an effect that allows it to make a
// Dexterity saving throw to take only half damage, it instead takes no damage
// if it succeeds on the saving throw, and only half damage if it fails."
//
// The mount makes the area's Dexterity save with its own modifier and takes
// the blast by the save: all of it on a failure, half on a success where the
// effect halves, none where it does not. A rider with the feat moves each of
// those one step down, as Evasion does for a character (aoe-characters.ts).
// A mount at 0 goes down and its rider comes off as from a mount knocked
// prone (mount-combat.ts strikeMount does the same for an attack).
//
// Only Dexterity saves are rolled: a mount on record keeps Armor Class and hit
// points (srd/mounts.ts MountState) and no ability scores, and the SRD mounts'
// Dexterity is written here. An area that asks another save leaves the mount
// to the GM, as before. A mount that is a creature's sheet (mount-link.ts)
// saves with its sheet's Dexterity and takes the blast on its sheet.

import { saveAuraBeside } from "@/lib/dm/aura";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getMounts, setMount } from "@/lib/db/mounts";
import { recordRoll } from "@/lib/dm/roll-record";
import { forcedSaveParts, keptTarget, saveParts, type SaveSaid } from "@/lib/roll-parts";
import { rollExpression } from "@/lib/dice";
import { getSheetById } from "@/lib/db/sheets";
import { hurtSteed, riderOfDownedMount } from "@/lib/dm/mount-combat";
import { mountVitals } from "@/lib/dm/mount-link";
import { mountedPet } from "@/lib/dm/pet-mount";
import { publishPersisted } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SaveAbility } from "@/lib/bestiary/statblock";
import { holdsFeat } from "@/lib/srd/feat-use";
import { computeSheetDerived } from "@/lib/srd";
import { partsTaken, partsTotal, type DamagePart } from "@/lib/dm/aoe-parts";

// Dexterity modifiers of the SRD 5.1 mounts (Dexterity 10 where not listed:
// riding horse, pony, draft horse, elk, mule; and a beast the GM named).
const MOUNT_DEX: Record<string, number> = { warhorse: 1, camel: -1, mastiff: 2, elephant: -1, griffon: 2 };

export function areaOnMount(input: {
  campaign: Campaign;
  turn: DmTurn;
  rider: CharacterSheet;
  ability: SaveAbility;
  dc: number;
  halfOnSave: boolean;
  // The blast's whole, before any save, and its parts by type.
  total: number;
  parts?: DamagePart[];
  // A spell's blast is magical, and a spell to what resists spells.
  spell?: boolean;
  magical?: boolean;
  reason: string;
  // What the area's save says of itself (src/lib/roll-parts.ts saveSaid):
  // the mount is named in front of it.
  said: SaveSaid;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
}): Record<string, unknown> | null {
  const { campaign, turn, rider } = input;
  const mount = getMounts(campaign.id)[rider.id];
  const vitals = mount ? mountVitals(mount) : null;
  if (input.ability !== "dex" || input.total <= 0 || !mount || !vitals || vitals.hp <= 0) {
    return null;
  }
  // A ridden drake is the rider's pet, which the area strikes as a pet
  // (pet-save.ts areaOnPets): struck here too, it took the blast twice.
  if (mountedPet(rider, mount)) {
    return null;
  }
  const steed = mount.sheetId ? getSheetById(mount.sheetId) : null;
  // Aura of Protection covers "a friendly creature within 10 feet" (SRD
  // 5.1, Paladin), and the mount shares its rider's square (aura.ts
  // saveAuraBeside). The steed's save took only its Dexterity before.
  const aura = saveAuraBeside(campaign.id, rider)?.bonus ?? 0;
  // A creature's sheet saves as its sheet does: its Dexterity and the save
  // proficiency its block lists. It took the bare modifier before.
  const bonus = (steed ? computeSheetDerived(steed).saves.dex : (MOUNT_DEX[mount.ref] ?? 0)) + aura;
  const outcome = rollExpression(`1d20${bonus < 0 ? bonus : `+${bonus}`}`);
  recordRoll({
    campaignId: campaign.id,
    characterId: null,
    requestedBy: "dm",
    kind: "saving_throw",
    parts: forcedSaveParts(saveParts(input.ability), input.said, keptTarget("mount", mount)),
    dc: input.dc,
    result: outcome,
    turn,
    // Thrown here, on the server's dice.
    landing: null,
  });
  const success = outcome.total >= input.dc;
  const feat = input.halfOnSave && holdsFeat(rider, "Mounted Combatant");
  const share = feat ? (success ? 0 : 0.5) : success ? (input.halfOnSave ? 0.5 : 0) : 1;
  const damage = Math.floor(input.total * share);
  const row = {
    mount: mount.name,
    save: outcome.total,
    ...(aura ? { aura: `Aura of Protection: +${aura} on the mount's save` } : {}),
    success,
    damage,
    ...(feat ? { mountedCombatant: success ? "no damage" : "half damage" } : {}),
  };
  if (damage <= 0) {
    return row;
  }
  // A creature's sheet meets the blast by its type, through its own
  // defenses (a steed immune to fire takes none of a fireball): it took the
  // share untyped.
  const landing = share === 1 || !input.parts?.length ? input.parts : partsTaken(input.parts, "half");
  const typed = landing && landing.filter((part) => part.amount > 0).length > 1 ? { parts: landing.filter((part) => part.amount > 0).map((part) => ({ amount: part.amount, type: part.type ?? "" })) } : { type: landing?.find((part) => part.amount > 0)?.type };
  const struck = mount.sheetId
    ? hurtSteed(campaign, turn.id, mount.sheetId, { amount: landing ? partsTotal(landing) : damage, ...typed, ...(input.spell ? { spell: true } : {}), ...(input.spell || input.magical ? { magical: true } : {}), reason: input.reason })
    : null;
  const hp = struck ? struck.hp : Math.max(0, vitals.hp - damage);
  const landed = struck && struck.landed !== damage ? { damageApplied: struck.landed, ...(struck.resistance ? { resistance: struck.resistance } : {}) } : {};
  if (!mount.sheetId) {
    setMount(campaign.id, rider.id, { ...mount, hp });
  }
  if (hp > 0) {
    publishPersisted(campaign.id, "mounts_updated", { mounts: getMounts(campaign.id) });
    return { ...row, ...landed, mountHp: `${hp}/${vitals.maxHp}` };
  }
  const fall = riderOfDownedMount({ campaign, turn, rider, mountName: mount.name, sheetId: mount.sheetId, sheets: input.sheets, sheetsById: input.sheetsById });
  return { ...row, ...landed, mountDown: `${mount.name} drops to 0 hit points.`, fall };
}

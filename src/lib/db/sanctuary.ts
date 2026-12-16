import { randomUUID } from "node:crypto";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { textKey } from "@/lib/language/text-logic";
import type { SheetPet } from "@/lib/schemas/sheet";
import { mountProfile, type MountState } from "@/lib/srd/mounts";
import { dayOf, residentKey, type MomentKind, type ResidentKind } from "@/lib/sanctuary/sanctuary-logic";

// How creatures reach a player's sanctuary: the table writes them, and these
// notes keep a copy for the player. A pet lives on one campaign's sheet and a
// mount in one campaign's map, and both vanish there when dismissed; the
// sanctuary remembers them past that, past the campaign's end, in every
// campaign the player plays.
//
// Three doors, all on the server and none in the GM's prompt, so the feature
// costs a local model's context nothing:
//   - patchSheet (sheets.ts), the one writer of a sheet's pets: a creature
//     bound for the first time arrives, and one dropped to 0 hit points
//     remembers the fall.
//   - setMount (mounts.ts): a mount ridden arrives, and each day of riding
//     is remembered.
//   - pet_attack (pet-tools.ts): a fight it joined, a foe it brought down.
//
// A note never stops the write that called it: the table's state matters
// more than the keepsake, so a failure here is logged and passed by.
//
// Reads, care and visits live in sanctuary-read.ts.

type Owner = {
  sheetId: string;
  campaignId: string;
  userId: string;
  characterName: string;
  pets: SheetPet[];
};

function ownerOf(sheetId: string): Owner | null {
  const row = getDatabase()
    .prepare(`SELECT id, campaign_id, user_id, name, is_companion, pets_json FROM character_sheets WHERE id = ?`)
    .get(sheetId) as { id: string; campaign_id: string; user_id: string; name: string; is_companion: number | null; pets_json: string | null } | undefined;
  // An AI companion's creature belongs to no player.
  if (!row || row.is_companion === 1) {
    return null;
  }
  return { sheetId: row.id, campaignId: row.campaign_id, userId: row.user_id, characterName: row.name, pets: parseJson<SheetPet[]>(row.pets_json, []) };
}

function campaignTitle(campaignId: string): string {
  const row = getDatabase().prepare(`SELECT title FROM campaigns WHERE id = ?`).get(campaignId) as { title?: string } | undefined;
  return row?.title ?? "";
}

type Arrival = {
  userId: string;
  campaignId: string;
  characterId: string;
  characterName: string;
  source: "pet" | "mount";
  kind: ResidentKind;
  name: string;
  form: string;
  creatureType?: string | null;
};

// The resident a creature is, made on its first appearance with the memory
// of meeting. A later appearance only refreshes what changed (a familiar
// called back in a new shape), so the turn journal keeps nothing for a write
// that changed nothing.
export function settleResident(arrival: Arrival): string {
  const db = getDatabase();
  const key = residentKey({ campaignId: arrival.campaignId, characterId: arrival.characterId, source: arrival.source, name: arrival.name });
  const found = db
    .prepare(`SELECT id, kind, name, form, creature_type, character_name FROM sanctuary_residents WHERE user_id = ? AND source_key = ?`)
    .get(arrival.userId, key) as { id: string; kind: string; name: string; form: string; creature_type: string | null; character_name: string } | undefined;
  if (found) {
    const creatureType = arrival.creatureType ?? null;
    if (found.kind !== arrival.kind || found.name !== arrival.name || found.form !== arrival.form || found.creature_type !== creatureType || found.character_name !== arrival.characterName) {
      db.prepare(`UPDATE sanctuary_residents SET kind = ?, name = ?, form = ?, creature_type = ?, character_name = ? WHERE id = ?`).run(
        arrival.kind,
        arrival.name,
        arrival.form,
        creatureType,
        arrival.characterName,
        found.id,
      );
    }
    return found.id;
  }
  const id = randomUUID();
  const at = nowIso();
  db.prepare(
    `INSERT INTO sanctuary_residents (id, user_id, source_key, kind, name, form, creature_type, origin_campaign_id, campaign_title, character_id, character_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, arrival.userId, key, arrival.kind, arrival.name, arrival.form, arrival.creatureType ?? null, arrival.campaignId, campaignTitle(arrival.campaignId), arrival.characterId, arrival.characterName, at);
  remember(id, "met", "met", "", arrival.campaignId);
  return id;
}

// One memory, once: the same fight, the same day's ride or the same fall
// read twice is still one memory.
export function remember(residentId: string, kind: MomentKind, ref: string, detail: string, campaignId: string | null): void {
  getDatabase()
    .prepare(`INSERT OR IGNORE INTO sanctuary_moments (id, resident_id, kind, detail, ref, origin_campaign_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(randomUUID(), residentId, kind, detail.slice(0, 120), ref, campaignId, nowIso());
}

function petArrival(owner: Owner, pet: SheetPet): Arrival {
  return {
    userId: owner.userId,
    campaignId: owner.campaignId,
    characterId: owner.sheetId,
    characterName: owner.characterName,
    source: "pet",
    kind: pet.kind,
    name: pet.name,
    form: pet.form,
    creatureType: pet.creatureType ?? null,
  };
}

function guarded(what: string, work: () => void): void {
  try {
    work();
  } catch (error) {
    console.error(`[sanctuary] ${what} not kept:`, error);
  }
}

// From patchSheet, after a write that set the sheet's pets.
export function noteSheetPets(sheet: { id: string; campaignId: string; userId: string; name: string; isCompanion?: boolean }, before: readonly SheetPet[], after: readonly SheetPet[]): void {
  if (sheet.isCompanion || !after.length) {
    return;
  }
  guarded("a pet", () => {
    const owner: Owner = { sheetId: sheet.id, campaignId: sheet.campaignId, userId: sheet.userId, characterName: sheet.name, pets: [...after] };
    for (const pet of after) {
      const prior = before.find((entry) => textKey(entry.name) === textKey(pet.name));
      const fell = Boolean(prior && prior.hp > 0 && pet.hp <= 0);
      if (prior && !fell && prior.form === pet.form && prior.kind === pet.kind) {
        continue;
      }
      const id = settleResident(petArrival(owner, pet));
      if (fell) {
        remember(id, "fell", dayOf(new Date()), "", sheet.campaignId);
      }
    }
  });
}

// What a mount is called when nobody named it: its stat block's name.
function mountForm(mount: MountState): string {
  return mountProfile(mount.ref)?.name ?? mount.name;
}

// From setMount, when a rider climbs on. A drake its ranger rides is the
// drake the sanctuary already knows, not a second creature.
export function noteMount(campaignId: string, characterId: string, mount: MountState): void {
  guarded("a mount", () => {
    const owner = ownerOf(characterId);
    if (!owner) {
      return;
    }
    const pet = owner.pets.find((entry) => textKey(entry.name) === textKey(mount.name));
    const id = pet
      ? settleResident(petArrival(owner, pet))
      : settleResident({
          userId: owner.userId,
          campaignId,
          characterId,
          characterName: owner.characterName,
          source: "mount",
          kind: "mount",
          name: mount.name,
          form: mountForm(mount),
        });
    remember(id, "rode", dayOf(new Date()), "", campaignId);
  });
}

// From pet_attack: the creature fought in this fight, and perhaps brought
// a foe down.
export function notePetFight(input: { campaignId: string; ownerSheetId: string; petName: string; encounterId: string; felled?: { id: string; name: string } | null }): void {
  guarded("a fight", () => {
    const owner = ownerOf(input.ownerSheetId);
    const pet = owner?.pets.find((entry) => entry.name === input.petName);
    if (!owner || !pet) {
      return;
    }
    const id = settleResident(petArrival(owner, pet));
    remember(id, "fought", input.encounterId, "", input.campaignId);
    if (input.felled) {
      remember(id, "felled", `${input.encounterId}:${input.felled.id}`, input.felled.name, input.campaignId);
    }
  });
}

// The creatures a player's characters hold right now, brought in on a visit:
// the ones bound before the sanctuary existed, and any a write missed.
export function adoptCurrentCreatures(userId: string): void {
  guarded("a resident", () => {
    const db = getDatabase();
    const sheets = db
      .prepare(`SELECT id, campaign_id, user_id, name, pets_json FROM character_sheets WHERE user_id = ? AND COALESCE(is_companion, 0) = 0`)
      .all(userId) as Array<{ id: string; campaign_id: string; user_id: string; name: string; pets_json: string | null }>;
    if (!sheets.length) {
      return;
    }
    const mountsByCampaign = new Map<string, Record<string, MountState>>();
    const mountsOf = (campaignId: string) => {
      if (!mountsByCampaign.has(campaignId)) {
        const row = db.prepare(`SELECT mounts_json FROM campaigns WHERE id = ?`).get(campaignId) as { mounts_json?: string } | undefined;
        mountsByCampaign.set(campaignId, parseJson<Record<string, MountState>>(row?.mounts_json ?? "{}", {}) ?? {});
      }
      return mountsByCampaign.get(campaignId) ?? {};
    };
    db.transaction(() => {
      for (const sheet of sheets) {
        const owner: Owner = { sheetId: sheet.id, campaignId: sheet.campaign_id, userId: sheet.user_id, characterName: sheet.name, pets: parseJson<SheetPet[]>(sheet.pets_json, []) };
        for (const pet of owner.pets) {
          if (pet?.name && pet.form) settleResident(petArrival(owner, pet));
        }
        const mount = mountsOf(sheet.campaign_id)[sheet.id];
        if (mount?.name && !owner.pets.some((pet) => textKey(pet.name) === textKey(mount.name))) {
          settleResident({ userId, campaignId: sheet.campaign_id, characterId: sheet.id, characterName: sheet.name, source: "mount", kind: "mount", name: mount.name, form: mountForm(mount) });
        }
      }
    })();
  });
}

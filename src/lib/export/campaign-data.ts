import { campaignAppearance } from "@/lib/appearance-themes";
import { exploredByParty, getBattleMapForEncounter, listHiddenRefIds, type BattleMap } from "@/lib/db/battle-maps";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { codexMarks, markKey } from "@/lib/db/codex";
import { campaignThemeLook } from "@/lib/db/custom-themes";
import { publicEncounter } from "@/lib/db/encounter-view";
import { listEndedFights, listEnemies, type Encounter } from "@/lib/db/encounters";
import { listLocations, type CampaignLocation } from "@/lib/db/locations";
import { listAllMessages, type CampaignMessage } from "@/lib/db/messages";
import { listCastNpcs, listNpcs, npcNamedIn, sameTitledNpc, type Npc } from "@/lib/db/npcs";
import { overworldView } from "@/lib/db/overworld";
import { getParty } from "@/lib/db/party";
import { listQuests } from "@/lib/db/quests";
import { listRealms } from "@/lib/db/realms";
import { listAwaySheets, listSheets } from "@/lib/db/sheets";
import { listShops, shopStandsAt } from "@/lib/db/shops";
import { travellingPicture, type PictureBudget } from "@/lib/db/species-picture-travel";
import { defaultSkinFor } from "@/lib/battlemap/skins";
import { shownTerrain } from "@/lib/battlemap/unseen";
import { readCodexBook } from "@/lib/codex/codex";
import { withoutDeadNote } from "@/lib/dm/entity-logic";
import { isKnockedOut } from "@/lib/dm/knockout";
import { readTableLine } from "@/lib/dm/party-split-logic";
import { utterancesOf } from "@/lib/dm/speech";
import { stageRecords } from "@/lib/dm/stage";
import { alreadyThere } from "@/lib/dm/whereabouts";
import { questsVisibleTo } from "@/lib/dm/quest-logic";
import type { ExportReader } from "@/lib/export/export-collect";
import {
  CAMPAIGN_DATA_FORMAT,
  CAMPAIGN_DATA_VERSION,
  emptyOpenChapter,
  foeEnd,
  lastSaid,
  placesToTell,
  seenTerrain,
  shopsOnce,
  splitsFrom,
  storyFrom,
  type BoardData,
  type CampaignData,
  type FightData,
  type HeroData,
  type ItemData,
  type PersonData,
  type PlaceData,
  type PlaceRefData,
  type RealmData,
} from "@/lib/export/campaign-data-logic";
import { textKey } from "@/lib/language/text-logic";
import { asTheyLie } from "@/lib/overworld/filing-logic";
import { regionRoutes } from "@/lib/overworld/places";
import { placesShownToPlayers } from "@/lib/overworld/place-visibility";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { raceWords } from "@/lib/sheet-words";
import { isWorn, matchArmor } from "@/lib/srd/armor";
import { matchWeapon, weaponBase } from "@/lib/srd/weapons";
import { isUploadedImagePath } from "@/lib/uploads";

// The campaign data file, read from the database and cut to what one reader
// may see through the rules the table's own screens use: places as the
// Region map shows them (placesShownToPlayers), people as the Codex lists
// them (readCodexBook), the party's quests (questsVisibleTo), a fight as its
// tracker showed it (publicEncounter), and its board without the squares the
// party never saw. A sheet leaves out what is its player's own: notes, hopes,
// backstory, and who plays it.

function itemOf(item: EquipmentItem, all: readonly EquipmentItem[]): ItemData {
  const row = { name: item.name, qty: item.qty, worn: isWorn(item, all) };
  if (item.identified === false) {
    return { ...row, unidentified: true };
  }
  const weapon = matchWeapon(item);
  const armor = weapon ? null : matchArmor(item);
  return { ...row, ...(weapon ? { weapon: weaponBase(weapon) } : {}), ...(armor ? { armor: armor.name } : {}) };
}

// What the portraits may take of the file, as text. A face's 1024-pixel copy
// is about 130 KB of it, so this is room for a few hundred; the party's come
// first.
const PORTRAIT_CHARS = 48 * 1024 * 1024;

// A stored portrait as the file carries it. Only a picture this server saved
// is ever read (src/lib/uploads.ts), whatever a row says.
function portraitOf(url: string | undefined, budget: PictureBudget): string | null {
  return (isUploadedImagePath(url) && travellingPicture(url, budget)) || null;
}

function heroOf(sheet: CharacterSheet, budget: PictureBudget): HeroData {
  const magic = sheet.spellcasting;
  return {
    id: sheet.id,
    name: sheet.name,
    kind: sheet.isCompanion ? (sheet.companionKind === "guest" ? "guest" : "companion") : "player",
    dead: Boolean(sheet.deathSaves?.dead),
    race: sheet.race,
    raceName: raceWords(sheet),
    class: sheet.class,
    subclass: sheet.subclass,
    classes: sheet.classes.map((entry) => ({ class: entry.id, subclass: entry.subclass, level: entry.level })),
    level: sheet.level,
    background: sheet.backgroundLabel ?? sheet.background,
    alignment: sheet.alignment,
    gender: sheet.gender,
    portrait: portraitOf(sheet.portrait?.url, budget),
    abilities: sheet.abilities,
    maxHp: sheet.maxHp,
    ac: sheet.ac,
    speed: sheet.speed,
    feats: sheet.feats,
    features: sheet.features.map((feature) => feature.name),
    equipment: sheet.equipment.map((item) => itemOf(item, sheet.equipment)),
    gold: sheet.gold,
    copper: sheet.copper,
    spells: magic ? { ability: magic.ability, cantrips: magic.cantrips, known: magic.known, prepared: magic.prepared, spellbook: magic.spellbook ?? [] } : null,
  };
}

// Everyone who was ever of the party, by the id a record of theirs may hold:
// those here, those whose player left the table, and a companion since
// parted from, whose sheet is gone and whose Cast row remembers it. A
// creature a spell made is none of them.
function partyEver(campaignId: string, sheets: readonly CharacterSheet[]): Map<string, { id: string; name: string }> {
  const ever = new Map<string, { id: string; name: string }>();
  for (const npc of listNpcs(campaignId)) {
    if (npc.companionSheetId) {
      ever.set(npc.companionSheetId, { id: npc.companionSheetId, name: npc.name });
    }
  }
  for (const sheet of [...listAwaySheets(campaignId), ...sheets]) {
    if (sheet.summon) {
      continue;
    }
    for (const id of [...(sheet.formerSheetIds ?? []), sheet.id]) {
      ever.set(id, { id: sheet.id, name: sheet.name });
    }
  }
  return ever;
}

function placesOf(campaign: Campaign, shown: readonly CampaignLocation[], people: ReadonlySet<string>, personId: (id: string) => string, gm: boolean): PlaceData[] {
  const byName = new Map(shown.map((place) => [textKey(place.name), place.id]));
  const shops = shopsOnce(listShops(campaign.id), (shop) => people.has(personId(shop.keeperNpcId)));
  return shown.map((place) => {
    const known = gm || place.visited || place.isCurrent;
    return {
      id: place.id,
      name: place.name,
      realm: place.realmId,
      partOf: (place.parentName && byName.get(textKey(place.parentName))) || null,
      visited: place.visited,
      current: place.isCurrent,
      // Of a place nobody has been to the players know the name; what waits
      // there is the GM's until they stand in it.
      description: known ? place.layoutDescription : "",
      scene: known ? (place.ambience?.bed ?? "") : "",
      connections: place.connections.flatMap((name) => byName.get(textKey(name)) ?? []),
      shops: known
        ? shops
            .filter((shop) => shopStandsAt(shop, place))
            .map((shop) => ({ name: shop.name, kind: shop.kind, size: shop.size, keeper: people.has(personId(shop.keeperNpcId)) ? personId(shop.keeperNpcId) : null }))
        : [],
      ...(gm && place.hidden && !place.visited ? { hidden: true as const } : {}),
    };
  });
}

function realmsOf(campaignId: string, shown: ReadonlySet<string>, gm: boolean): RealmData[] {
  return listRealms(campaignId)
    .filter((realm) => gm || realm.discovered)
    .map((realm) => {
      const { map, locations } = overworldView(campaignId, gm, realm.id);
      const placed = locations.filter((place) => shown.has(place.id));
      return {
        id: realm.id,
        name: realm.name,
        width: map.width,
        height: map.height,
        terrain: map.terrain,
        anchors: Object.fromEntries(placed.flatMap((place) => (place.anchor ? [[place.id, { x: place.anchor.x, y: place.anchor.y }]] : []))),
        routes: regionRoutes(placed).map((route) => ({ from: route.a, to: route.b })),
        paths: map.paths.map((path) => ({ kind: path.kind, label: path.label, points: path.points })),
        labels: map.labels.map((label) => ({ x: label.x, y: label.y, text: label.text })),
      };
    });
}

function whereaboutsOf(recorded: string, rows: readonly Npc[], stage: ReturnType<typeof stageRecords>, places: readonly CampaignLocation[]): string {
  const last = rows.flatMap((npc) => {
    const seen = stage.get(npc.id);
    return seen && npc.updatedAt <= seen.at && npc.state.custody !== "captive" && npc.state.condition !== "dead" ? [seen] : [];
  }).sort((a, b) => b.seq - a.seq)[0];
  const place = last?.locationId ? places.find((one) => one.id === last.locationId) : undefined;
  return place && !alreadyThere(recorded, place, places) ? place.name : recorded;
}

// The people of the file, and for a table that holds one person under two
// records (a name, and that name with a title beside it: db/npcs.ts
// sameTitledNpc) which record each of them is told under: the older one.
// The rows stay two at the table, where only the lead merges people; a
// reader of the file meets one person, with both names and everything
// either record holds.
function peopleOf(
  campaign: Campaign,
  reader: ExportReader,
  messages: readonly CampaignMessage[],
  shown: ReadonlySet<string>,
  gm: boolean,
  budget: PictureBudget,
  fallen: ReadonlySet<string>,
): { people: PersonData[]; toldAs: Map<string, string> } {
  const book = readCodexBook(campaign, { userId: reader.userId, steersStory: gm, storyteller: gm && reader.storytellerSecrets });
  const rows = new Map(listCastNpcs(campaign.id).map((npc) => [npc.id, npc]));
  // The people the plan names as dead from the start, by name: the link a
  // row keeps to the plan's cast is by an id a sequel hands to someone else.
  const plannedDead = new Set((campaign.storyArc?.cast ?? []).map((entry) => withoutDeadNote(entry.name)).filter((planned) => planned.dead).map((planned) => textKey(planned.name)));
  const listed = book.entries.flatMap((entry) => {
    const npc = entry.kind === "person" ? rows.get(entry.id) : undefined;
    return npc ? [{ entry, npc }] : [];
  });
  const byAge = [...listed].sort((a, b) => Number(a.npc.createdAt > b.npc.createdAt) - Number(a.npc.createdAt < b.npc.createdAt));
  const toldAs = new Map<string, string>();
  byAge.forEach((later, index) => {
    const earlier = byAge.slice(0, index).find((one) => sameTitledNpc(one.npc, later.npc));
    if (earlier) {
      toldAs.set(later.npc.id, toldAs.get(earlier.npc.id) ?? earlier.npc.id);
    }
  });
  // For a table played before the record followed the scenes (whereabouts.ts):
  // the place they last spoke in, when nothing was written of them since.
  const stage = stageRecords(campaign.id);
  const places = listLocations(campaign.id);
  const said = new Map<string, string[]>();
  for (const message of messages) {
    if (!message.speech?.length) {
      continue;
    }
    // The record keeps the lines of every take of a passage; only the take
    // that stands was read at the table, and only its quotes are read here.
    for (const { line, speaker } of utterancesOf(message.content, message.speech)) {
      if (speaker.kind === "npc") {
        const id = toldAs.get(speaker.id) ?? speaker.id;
        said.set(id, [...(said.get(id) ?? []), line]);
      }
    }
  }
  const people = listed
    .filter(({ npc }) => !toldAs.has(npc.id))
    .map(({ entry, npc }) => {
      const twins = listed.filter((one) => toldAs.get(one.npc.id) === npc.id);
      const records = [{ entry, npc }, ...twins];
      // Where the story named them, the place it named them at last being
      // the last of the list.
      const latest = records.reduce((best, one) => ((one.entry.seen?.last.seq ?? -1) > (best.entry.seen?.last.seq ?? -1) ? one : best));
      const last = latest.entry.seen?.last.placeId ?? null;
      const seenAt = [...new Set(records.flatMap((one) => one.entry.places.map((place) => place.id)))].filter((id) => shown.has(id));
      const first = <T,>(pick: (npc: Npc) => T): T => pick(records.find((one) => Boolean(pick(one.npc)))?.npc ?? npc);
      // The name without a note that they are dead: that is their status.
      const told = withoutDeadNote(npc.name);
      const aliases = [...new Set(records.flatMap((one) => [one.npc.name, ...one.npc.aliases]).map((name) => withoutDeadNote(name).name))].filter((name) => textKey(name) !== textKey(told.name));
      // What the record says is the GM's to know, unless the table saw it:
      // a death in a fight, or a name (theirs, or the plan's for them) that
      // said so from the start.
      const dead = records.some(
        (one) =>
          [one.npc.name, ...one.npc.aliases].some((name) => withoutDeadNote(name).dead || plannedDead.has(textKey(withoutDeadNote(name).name))) ||
          (one.npc.state.condition === "dead" && (gm || fallen.has(one.npc.id))),
      );
      return {
        id: npc.id,
        name: told.name,
        status: dead ? ("dead" as const) : ("alive" as const),
        gender: first((one) => one.gender),
        race: first((one) => one.race),
        portrait: portraitOf(first((one) => one.portraitUrl), budget),
        seenAt: last && seenAt.includes(last) ? [...seenAt.filter((id) => id !== last), last] : seenAt,
        said: lastSaid(said.get(npc.id) ?? []),
        ...(gm
          ? {
              ...(aliases.length ? { aliases } : {}),
              role: first((one) => one.role),
              attitude: npc.attitude,
              trait: first((one) => one.trait),
              whereabouts: whereaboutsOf(first((one) => one.location), records.map((one) => one.npc), stage, places),
              ...(records.every((one) => one.entry.unknown) ? { unknown: true as const } : {}),
            }
          : {}),
      };
    });
  return { people, toldAs };
}

function boardOf(campaign: Campaign, map: BattleMap | null, gm: boolean): BoardData | null {
  if (!map) {
    return null;
  }
  const seen = gm ? null : exploredByParty(map.id, map.width * map.height);
  if (seen && !seen.size) {
    return null;
  }
  const drawn = seen
    ? seenTerrain(shownTerrain({ engine: map.terrain, drawn: map.drawnTerrain, width: map.width, height: map.height, found: new Set(map.found) }), seen)
    : map.drawnTerrain;
  return {
    width: map.width,
    height: map.height,
    terrain: drawn,
    theme: map.theme,
    ambient: map.ambient,
    outdoors: map.outdoors,
    skin: map.skin.id || defaultSkinFor(campaign.gameSettings.genre, map.theme),
    lights: map.lights
      .filter((light) => !seen || seen.has(light.y * map.width + light.x))
      .map((light) => ({ x: light.x, y: light.y, bright: light.brightRadius, dim: light.dimRadius })),
  };
}

function fightOf(
  campaign: Campaign,
  fight: Encounter,
  gm: boolean,
  ever: ReadonlyMap<string, { id: string; name: string }>,
  people: ReadonlyMap<string, string>,
  cast: ReadonlyMap<string, Npc>,
  personId: (id: string) => string,
  place: PlaceRefData | null,
): FightData {
  const map = getBattleMapForEncounter(fight.id);
  const enemies = listEnemies(fight.id);
  const rows = new Map(enemies.map((enemy) => [enemy.id, enemy]));
  const persons = new Map(enemies.map((enemy) => [enemy.id, enemy.npcId ? personId(enemy.npcId) : ""]));
  const view = publicEncounter(fight, enemies, { enemyNumbers: gm, hiddenRefIds: map ? listHiddenRefIds(map.id) : [] });
  // The initiative order holds everyone who fought; a fight that ended before
  // there was one has its after-the-fight card.
  const ordered = fight.order.flatMap((entry) => (entry.kind === "pc" ? [entry.characterId] : []));
  const fought = ordered.length ? ordered : (fight.summaryCard?.fighters ?? []).map((fighter) => fighter.characterId);
  const heroes = new Map(fought.flatMap((id) => (ever.has(id) ? [[ever.get(id)!.id, ever.get(id)!]] : [])));
  return {
    id: fight.id,
    at: fight.createdAt,
    place,
    outcome: fight.outcome,
    rounds: fight.round,
    heroes: [...heroes.values()],
    foes: view.enemies.map((enemy) => {
      const person = persons.get(enemy.id) ?? "";
      // A cast person under another name is a secret the players' copy keeps.
      const named = people.has(person) && (gm || people.get(person) === enemy.name);
      const row = rows.get(enemy.id);
      // The side the fight kept for the row (combat-sides-logic.ts), not a
      // spell's hold: a creature the party dominated was fought and turned.
      const ally = fight.sides[enemy.id] === "party";
      const state = named ? cast.get(person)?.state : undefined;
      const end = foeEnd({
        status: enemy.status,
        knockedOut: Boolean(row && isKnockedOut(row)),
        ally,
        outcome: fight.outcome,
        routed: Boolean(row?.broken),
        held: state?.custody === "captive" && state.condition !== "dead" ? (state.restraint === "none" ? "captured" : "bound") : null,
      });
      return {
        name: enemy.name,
        side: ally ? ("ally" as const) : ("foe" as const),
        status: enemy.status,
        ...(end ? { end } : {}),
        type: enemy.type,
        cr: enemy.cr,
        ...(enemy.slug ? { creature: enemy.slug } : {}),
        ...(named ? { person } : {}),
        ...(gm ? { maxHp: enemy.maxHp, ac: enemy.ac, ...(enemy.hidden ? { hidden: true as const } : {}) } : {}),
      };
    }),
    ending: fight.endReason,
    board: boardOf(campaign, map, gm),
  };
}

export function collectCampaignData(campaignId: string, reader: ExportReader): CampaignData | null {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }
  const gm = reader.gmCopy && reader.steersStory;
  const sheets = listSheets(campaignId);
  const messages = listAllMessages(campaignId);
  const marks = codexMarks(campaignId);
  const every = listLocations(campaignId).sort((a, b) => Number(a.createdAt > b.createdAt) - Number(a.createdAt < b.createdAt));
  const party = getParty(campaignId);
  const allShops = listShops(campaignId);
  const awayAt = new Set(party.away.map((group) => textKey(group.place)));
  // A place the GM took out of the players' Codex is out of their copy too,
  // and a place that is only a name is in nobody's (placesToTell).
  const places = placesToTell(
    gm ? every : placesShownToPlayers(every).filter((place) => !marks.get(markKey("place", place.id))?.hidden),
    (place) => awayAt.has(textKey(place.name)) || allShops.some((shop) => shopStandsAt(shop, place)),
  );
  const shown = new Set(places.map((place) => place.id));
  const byName = new Map(places.flatMap((place) => [...place.aliases, place.name].map((name) => [textKey(name), place] as const)));
  const placeNamed = (name: string): PlaceRefData => {
    const place = byName.get(textKey(name));
    return { id: place?.id ?? null, name: place?.name ?? name };
  };
  const placeById = (id: string | null | undefined): PlaceRefData | null => {
    const place = places.find((candidate) => candidate.id === id);
    return place ? { id: place.id, name: place.name } : null;
  };
  const portraits: PictureBudget = { remaining: PORTRAIT_CHARS, skipped: 0 };
  const heroes = sheets.filter((sheet) => !sheet.summon).map((sheet) => heroOf(sheet, portraits));
  const ended = listEndedFights(campaignId);
  // The people a fight killed where the table could see: the record's word
  // for a death the players' copy may tell.
  const fallen = new Set(ended.flatMap((fight) => listEnemies(fight.id).flatMap((enemy) => (enemy.npcId && enemy.status === "dead" ? [enemy.npcId] : []))));
  const { people, toldAs } = peopleOf(campaign, reader, messages, shown, gm, portraits, fallen);
  // The id a person of the file goes by, for a record of theirs told under another.
  const personId = (id: string) => toldAs.get(id) ?? id;
  const names = new Map(people.map((person) => [person.id, person.name]));
  const ever = partyEver(campaignId, sheets);
  const cast = new Map(listCastNpcs(campaignId).map((npc) => [npc.id, npc]));
  const moves = messages.filter((message) => message.locationId);
  const fights = ended.map((fight) =>
    fightOf(
      campaign,
      fight,
      gm,
      ever,
      names,
      cast,
      personId,
      // A fight from before its place was kept: the last place a passage had
      // moved the party to by the time it was over.
      placeById(fight.locationId ?? moves.filter((message) => message.createdAt <= fight.updatedAt).at(-1)?.locationId),
    ),
  );
  const roster = [...new Map([...ever.values()].map((hero) => [hero.id, hero])).values()];
  const lines = messages.flatMap((message) => {
    const line = message.authorType === "system" && message.glyph === "system-party" ? readTableLine(message.content, roster) : null;
    return line ? [{ at: message.createdAt, line }] : [];
  });
  const settings = campaign.gameSettings;
  const everyChapter = listChapters(campaignId);
  const chapters = everyChapter.filter((chapter) => !emptyOpenChapter(chapter));
  const castRows = [...cast.values()];
  return {
    format: CAMPAIGN_DATA_FORMAT,
    version: CAMPAIGN_DATA_VERSION,
    exportedAt: new Date().toISOString(),
    copy: gm ? "gm" : "player",
    campaign: {
      title: campaign.title,
      description: campaign.description ?? "",
      genre: settings.genre,
      theme: campaign.theme ?? "",
      // Never "genre" or a custom theme's id: neither means anything to a
      // program outside this server.
      appearance: campaignAppearance({ genre: settings.genre, appearanceTheme: campaignThemeLook(campaign)?.base ?? settings.appearanceTheme }),
      difficulty: campaign.difficulty,
      language: settings.tableLanguage,
      startingLevel: campaign.startingLevel,
      status: campaign.status,
    },
    party: heroes,
    shared: { copper: party.copper, items: party.inventory.map((item) => ({ name: item.name, qty: item.qty })) },
    realms: realmsOf(campaignId, shown, gm),
    places: placesOf(campaign, asTheyLie(places), new Set(names.keys()), personId, gm),
    people,
    quests: questsVisibleTo(listQuests(campaignId), gm).map((quest) => ({
      id: quest.id,
      title: quest.title,
      status: quest.status,
      objectives: quest.objectives.map((objective) => ({ text: objective.text, done: objective.done })),
      ...(quest.visibility === "dm" || quest.status === "hidden" ? { secret: true as const } : {}),
    })),
    fights,
    splits: splitsFrom(lines, fights, placeNamed),
    chapters: chapters.map((chapter) => ({ number: chapter.index, title: chapter.title, summary: chapter.summary, closed: chapter.status === "closed", act: chapter.act, saga: chapter.act ? (chapter.saga ?? 1) : null })),
    // The act under way counts as played before its chapter has a name.
    story: storyFrom(campaign.storyArc, everyChapter, gm, (entry) => {
      // By name, a name they answer to, or their name with a title beside
      // it: never by the id a row keeps of the plan's cast, which a sequel
      // hands to someone else.
      const row = npcNamedIn(castRows, withoutDeadNote(entry.name).name, entry.role);
      return row && names.has(personId(row.id)) ? personId(row.id) : null;
    }),
    portraitsLeftOut: portraits.skipped,
  };
}

export function renderCampaignData(data: CampaignData): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

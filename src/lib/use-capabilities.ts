"use client";

import { useSyncExternalStore } from "react";
import { localeOfServerLanguage } from "@/lib/i18n/locale";
import { setServerLocale } from "@/lib/locale";
import { pageOrigin } from "@/lib/navigation";

// What this server can do, as the UI sees it. One fetch per page load is
// shared by every panel that asks (the campaign creator, the character
// builder, the NPC forge, the map panel, the DM console), so a page with
// six AI-aware controls costs one request, not six.
//
// null means "not answered yet or the endpoint failed", and every consumer
// treats null as "offer everything": a flaky capability check must never
// hide a working feature. Only a positive "not configured" hides a control.

export type ClientCapabilities = {
  // The server's own language (global config serverLanguage), from hosts
  // newer than 0.36.0.
  language?: string;
  story: { configured: boolean; reachable: boolean; model?: string };
  utility: { configured: boolean };
  // needsModel (images and tts) arrives from servers newer than 0.26.4.
  images: { configured: boolean; reachable: boolean; backend: string; openaiPlace?: string; needsModel?: boolean };
  // provider and place arrive from servers newer than 0.24.5.
  tts: { builtin?: boolean; configured: boolean; reachable: boolean; provider?: "kokoro" | "openai" | "off"; place?: string; needsModel?: boolean };
  // backend and wantsWav arrive from servers newer than 0.23.11.
  stt: { configured: boolean; backend?: "whisper" | "builtin" | "openai" | "none"; wantsWav?: boolean };
  // transcribes arrives from servers newer than 0.26.4.
  voice: { enabled: boolean; mode: string; transcribes?: boolean };
  // features arrives from servers newer than 0.31.0 (src/lib/capabilities.ts
  // SERVER_FEATURES); an older host sends none.
  features?: { appearanceThemes?: boolean; customThemes?: boolean; customThemeLowerCorners?: boolean; popScares?: boolean; levelUpChanges?: boolean; originSpellSwap?: boolean; companionPortrait?: boolean; keepCompanion?: boolean; companionTraining?: boolean; unknownGear?: boolean; moreExpertise?: boolean; storyHopes?: boolean; builderMulticlass?: boolean; sessions?: boolean; fallenHeroes?: boolean; enemyActions?: boolean; handBlasts?: boolean; handShares?: boolean; handItemCasts?: boolean; agentLinks?: boolean; mcpOAuth?: boolean; moveWithAction?: boolean; shakeAwake?: boolean; mountCard?: boolean; opportunitySmite?: boolean; magicAmmo?: boolean; flurryAims?: boolean; gmCompanionTurns?: boolean; openRelationships?: boolean; npcRace?: boolean; fightAbsent?: boolean; fightInBuilding?: boolean; improvisedActions?: boolean; actionParts?: boolean; manaclesBound?: boolean; chargeRuns?: boolean; petStrikes?: boolean; setTraps?: boolean; scrollCopy?: boolean; petSaves?: boolean; enemyHazards?: boolean; frigidWater?: boolean; itemLockBonus?: boolean; fightSetups?: boolean; turnTrace?: boolean; diceScripts?: boolean; testFightAllies?: boolean; fightSimulator?: boolean; adventureBook?: boolean; resolveAsPlayed?: boolean; fightEvents?: boolean; fightGround?: boolean; legendaryCards?: boolean; gmDominatedTurns?: boolean; reactionHits?: boolean; companionReactions?: boolean; typedReactions?: boolean; summonPicker?: boolean; suppliesMeal?: boolean; afterRollChoice?: boolean; opportunityAsk?: boolean; portentWatch?: boolean; beforeRollWatch?: boolean; chronalWatch?: boolean; saveWatch?: boolean; turnHold?: boolean; owedPicks?: boolean; subclassChoices?: boolean; speciesSpells?: boolean; optionPools?: boolean; speciesSpeeds?: boolean; speciesPictures?: boolean; customSpellLists?: boolean; pdfImport?: boolean; deployOpening?: boolean; handSquareLight?: boolean; ownZoneFeet?: boolean; carriedTravel?: boolean; mysticArcanum?: boolean; multiclassTools?: boolean; persona?: boolean; embeddingLanguage?: boolean; petHealing?: boolean; familiarHelp?: boolean; takeBackMove?: boolean; carriedDeck?: boolean; diceByRollType?: boolean; featureSearch?: boolean; itemHeals?: boolean; weaponOnHit?: boolean; itemCastFields?: boolean; itemRunsAs?: boolean; itemWhenUsed?: boolean; spellAreaShape?: boolean; monsterAbilityTiming?: boolean; workshopUses?: boolean; featureEffects?: boolean; lentCharacters?: boolean; askPlan?: boolean; leaveTable?: boolean; embeddingEnglishAvailability?: boolean; purchaseGoods?: boolean; turkishTableLanguage?: boolean; chasmTerrain?: boolean; homebrewAdjust?: boolean; homebrewVersions?: boolean; fitEncounter?: boolean; describeChange?: boolean; realms?: boolean; gmTableTools?: boolean; mapSecrets?: boolean; sanctuary?: boolean; discordPosts?: boolean; boardPcStyles?: boolean; playerSuggest?: boolean; builtinKokoro?: boolean; pasteStatBlock?: boolean; entryProvenance?: boolean; documentImport?: boolean; creatureDraft?: boolean; storyPrep?: boolean; loreKeys?: boolean; playerView?: boolean; recordVersions?: boolean; workshopCoauthors?: boolean; sessionProposals?: boolean; fileFormats?: boolean; worldHandouts?: boolean; featureActions?: boolean; savedStarters?: boolean; tableRepeats?: boolean; loreDice?: boolean; registryDetails?: boolean; factionRanks?: boolean; livingWorld?: boolean; evolvingItems?: boolean; bossPhases?: boolean; transcriptView?: boolean; codex?: boolean; sessionUpload?: boolean; sessionRecaps?: boolean; discordRecaps?: boolean; lorePictures?: boolean; codexPictures?: boolean; characterTallies?: boolean; speakerSeparation?: boolean; placeRealmMove?: boolean; placeCredit?: boolean; privateFavour?: boolean; hiddenFactions?: boolean; godFromLore?: boolean; takeOutOfFight?: boolean; cardSecrets?: boolean; extraFeats?: boolean; castOnNpc?: boolean; storyTranslation?: boolean; forgeInterview?: boolean; interviewStyles?: boolean; movingParts?: boolean; kingdoms?: boolean; enemyRally?: boolean; forgeReading?: boolean; campaignData?: boolean; healthSilences?: boolean; partyStash?: boolean; storyPlanStatus?: boolean; customLanguages?: boolean; sealedWriting?: boolean; languageDictionary?: boolean; storyEnding?: boolean; partyGather?: boolean; placeCorrection?: boolean; fightReadied?: boolean; castRenew?: boolean; fightAside?: boolean; secretToldTo?: boolean; chapterEvents?: boolean; spareBook?: boolean; attackOverchannel?: boolean; cubeStorms?: boolean; entrySay?: boolean; itemBaseAc?: boolean; kindledWeapons?: boolean; restUntil?: boolean; questPay?: boolean; petNames?: boolean; petTokens?: boolean; featureOnNpc?: boolean; partyWeb?: boolean; partyWebView?: boolean; askBuild?: boolean; chapterDates?: boolean; usualCompany?: boolean; leadWays?: boolean; enemyItems?: boolean; factionFights?: boolean; factionLeadWays?: boolean; groupTies?: boolean; cultureTies?: boolean; pastTies?: boolean; kingdomRulers?: boolean; factionReach?: boolean; librarySongs?: boolean; ritualBookPicks?: boolean; owedOnSheet?: boolean; bookContents?: boolean; quickBook?: boolean; groupStandings?: boolean; steadyAim?: boolean };
};

let cached: ClientCapabilities | null = null;
// The host that gave the answer. The apps draw these screens against
// whichever host they entered, on one page: for 30 seconds after entering
// host B every panel was shown what host A can do (audit F6).
let cachedHost = "";
let inflight: { host: string; request: Promise<ClientCapabilities | null> } | null = null;
const listeners = new Set<(value: ClientCapabilities | null) => void>();

// Probe results are cached server-side for 30 seconds; asking again sooner
// buys nothing, so the client keeps its answer at least that long.
const REFRESH_MS = 30_000;
let fetchedAt = 0;

// This host's last answer, or null: another host's answer is none here.
function held(): ClientCapabilities | null {
  return cachedHost === pageOrigin() ? cached : null;
}

function load(force = false): Promise<ClientCapabilities | null> {
  const host = pageOrigin();
  if (!force && held() && Date.now() - fetchedAt < REFRESH_MS) {
    return Promise.resolve(cached);
  }
  if (inflight?.host === host) {
    return inflight.request;
  }
  const request: Promise<ClientCapabilities | null> = fetch("/api/capabilities", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .then((data: ClientCapabilities | null) => {
      // An answer that lands after the app moved on is the old host's.
      if (pageOrigin() !== host) {
        return held();
      }
      if (data && typeof data === "object" && data.story && data.images) {
        cached = data;
        cachedHost = host;
        fetchedAt = Date.now();
        // The host's language is the menus' default for a reader who chose
        // none: the apps have no root layout to hand it over (locale.tsx).
        setServerLocale(localeOfServerLanguage(data.language));
        for (const listener of listeners) {
          listener(cached);
        }
      }
      return held();
    })
    .catch(() => held())
    .finally(() => {
      if (inflight?.request === request) {
        inflight = null;
      }
    });
  inflight = { host, request };
  return request;
}

// What this host can do, asked at most once in 30 seconds: for code that
// reads the answer once instead of drawing it.
export function loadCapabilities(): Promise<ClientCapabilities | null> {
  return load();
}

const unanswered = () => null;

// Joins the listeners and asks, once an answer is more than 30 seconds old.
function follow(changed: () => void): () => void {
  listeners.add(changed);
  void load();
  return () => {
    listeners.delete(changed);
  };
}

// Read as a store rather than copied into state: an answer that landed after
// a panel was drawn and before it had joined the listeners was missed, and
// what waits for the host's word ("Leave it" in World Health, a secret told
// to one character) stayed hidden until the page was loaded again.
export function useCapabilities(): ClientCapabilities | null {
  return useSyncExternalStore(follow, held, unanswered);
}

// Every fresh answer, for code that acts on a change instead of drawing it
// (useDictation ends a live take when speech-to-text goes away). Returns the
// unsubscribe.
export function subscribeCapabilities(listener: (value: ClientCapabilities | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// The two questions the builders ask. Both read "unknown" as "offered" so a
// paint button only disappears on a positive answer from the server.

// Does the host have the route or field a control needs? The apps' own
// screens can be newer than the host they are opened on, and a host from
// before a control sends no flag for it: the control stays hidden there
// rather than failing, and the app keeps its own screens (no host gate in the
// apps). Unknown (null) offers it, as everything here does.
export type HostFeature = keyof NonNullable<ClientCapabilities["features"]>;
export function hostOffers(capabilities: ClientCapabilities | null, feature: HostFeature): boolean {
  return capabilities === null || capabilities.features?.[feature] === true;
}

// Is there an image backend to paint portraits, maps and scenes with?
export function offersImages(capabilities: ClientCapabilities | null): boolean {
  return capabilities === null || capabilities.images.configured;
}

// Can voice chat be written down? A table's Transcription switch, the call's
// 30-second rings and the "being transcribed" notices all wait on it. An
// older server that does not say is taken at its word, as before.
export function transcribesVoice(capabilities: ClientCapabilities | null): boolean {
  return capabilities?.voice.transcribes !== false;
}

// Is there a text model for suggestions, drafts and the AI storyteller?
export function offersStoryModel(capabilities: ClientCapabilities | null): boolean {
  return capabilities === null || capabilities.story.configured;
}

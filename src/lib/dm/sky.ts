// The sky over the table: the campaign clock and its weather, read as one
// scene state for the prompt and every client (docs/vtt-parity-
// implementation-plan.md section 2). refreshSky is called by everything
// that moves the clock (travel, rests, pass_time) and by set_weather; it
// rolls a new sky when a dawn was crossed or a long leg passed, stores it
// on the clock, publishes the persisted scene_state, and lets the room's
// ambience follow a storm.
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getClock, setClock } from "@/lib/db/clock";
import { breakDown, seasonOf, type CampaignClock } from "@/lib/dm/calendar";
import { skyMomentOf, sunLight } from "@/lib/dm/sun-logic";
import { publishSceneState } from "@/lib/dm/scene-state";
import { followWeatherAmbience } from "@/lib/dm/ambience-tools";
import { climateForGenre, describeWeather, rollWeather, type Climate } from "@/lib/srd/weather";
import { dayPartOf, type SceneState, type Weather } from "@/lib/scene/state";
import { climateOfRealm, realmScope } from "@/lib/realms/realm-here";

// The climate over the party: on a table of several realms, the climate of
// the one they stand in (its own, its world pack's, else the genre's; issue
// 1352), so an Elemental Plane is not temperate because home is.
export function campaignClimate(campaign: Pick<Campaign, "gameSettings"> & { id?: string }): Climate {
  const scope = campaign.id ? realmScope(campaign.id) : null;
  return scope === null ? climateForGenre(campaign.gameSettings?.genre) : climateOfRealm({ id: campaign.id!, gameSettings: campaign.gameSettings }, scope);
}

// The scene state as the clock stands now. Pure over the clock and the
// climate, so the snapshot and the publisher agree.
export function sceneFromClock(clock: CampaignClock, climate: Climate): SceneState {
  // By the sun of the season, as the board and the checks read it
  // (sun-logic.ts): the screens draw the light the engine rolls in.
  const sky = skyMomentOf(clock);
  return {
    hour: sky.hour,
    dayPart: dayPartOf(sky.hour, sky.sun),
    isDark: sunLight(sky) === "dark",
    weather: clock.weather,
    climate,
    summary: describeWeather(clock.weather),
    at: Date.now(),
  };
}

export function currentScene(campaign: Campaign): SceneState {
  return sceneFromClock(getClock(campaign.id), campaignClimate(campaign));
}

// Whether the sky should be rolled again after the clock moved: on the
// first read ever, at each dawn crossed, and after four hours on the road.
// Rough weather (rain, snow, a storm, a gale) is rolled again too each time
// the clock crosses a two-hour mark: it blows over in hours, not at the next
// dawn. A storm set at noon held through every short step to the next day
// (fork PR 1019, 2026-11-17). Fair weather still waits for dawn.
export function skyIsDue(before: CampaignClock, after: CampaignClock, minutes: number): boolean {
  if (!after.weather) {
    return true;
  }
  const dayBefore = Math.floor(before.instant / (24 * 60));
  const dayAfter = Math.floor(after.instant / (24 * 60));
  if (dayAfter > dayBefore || minutes >= 4 * 60) {
    return true;
  }
  const { sky, wind } = after.weather;
  const rough = sky === "storm" || sky === "rain" || sky === "snow" || wind === "gale";
  return rough && Math.floor(after.instant / 120) > Math.floor(before.instant / 120);
}

export function refreshSky(
  campaignId: string,
  // `fresh`: roll a sky that owes nothing to the last one, as on arriving in
  // a realm under another climate (the sky over the sea is not the sky over
  // the plane of fire the party just stepped into).
  input: { before?: CampaignClock; minutes?: number; force?: Weather | null; fresh?: boolean } = {},
): SceneState | null {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }
  const clock = getClock(campaignId);
  const climate = campaignClimate(campaign);
  let weather = clock.weather;
  const previous = clock.weather;
  if (input.force !== undefined) {
    weather = input.force;
  } else if (input.fresh || skyIsDue(input.before ?? clock, clock, input.minutes ?? 0)) {
    const season = seasonOf(clock.calendar, breakDown(clock.calendar, clock.instant).month);
    weather = rollWeather(climate, season, input.fresh ? null : clock.weather);
  }
  if (weather !== clock.weather) {
    setClock(campaignId, { ...clock, weather });
  }
  const scene = sceneFromClock({ ...clock, weather }, climate);
  publishSceneState(campaignId, scene);
  if (weather && (!previous || previous.sky !== weather.sky || previous.wind !== weather.wind)) {
    followWeatherAmbience(campaign, weather);
  }
  return scene;
}

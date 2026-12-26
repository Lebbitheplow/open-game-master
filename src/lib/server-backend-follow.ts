// Campaigns that follow the server's text and picture servers when the admin
// moves them.
//
// A campaign copies configuredDefaultStorySettings() when it is made. Nothing
// updated the copy, so an admin who changed provider had a panel whose test
// passed and campaigns that still called the old address with no key, or sent
// the new provider the old one's model name: "The model is unavailable" on
// every turn, Ask and Suggest (issue 1605). The addresses are read live for a
// player's campaign (src/lib/db/settings.ts serverBackend), but not its model,
// and nothing is for an admin's own.
//
// Which field was copied and which was chosen is told by comparing with what
// the server had before, so that is written down here, and compared again
// after an admin's save and at start-up, for a change made in the
// environment.
import { getAppSetting, getGlobalConfig, setAppSetting } from "@/lib/db/app-settings";
import { getDatabase, parseJson } from "@/lib/db/core";
import { normalizeSettings } from "@/lib/db/settings";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";
import { isDeviceWorld, serverEnv } from "@/lib/server-env";
import { followServerBackend, SERVER_BACKEND_FIELDS, type ServerBackend } from "@/lib/server-backend-follow-logic";

const LAST_BACKEND_KEY = "campaigns_follow_backend";

function serverBackendNow(): ServerBackend {
  const defaults = configuredDefaultStorySettings();
  const named = getGlobalConfig().text.customBaseUrl || serverEnv("OPENAI_COMPAT_BASE_URL").trim();
  const now = Object.fromEntries(SERVER_BACKEND_FIELDS.map((field) => [field, defaults[field]])) as ServerBackend;
  // The shipped address counts only where the server really runs on it: with
  // the agent program or Ollama as the storyteller and no address set, it is
  // nowhere to send a campaign.
  return named || defaults.textProvider === "custom" ? now : { ...now, customBaseUrl: "" };
}

// Moves the campaigns that were on the server's old text or picture server to
// the one it has now, and answers their ids. Safe to run at any time: with
// nothing changed it moves nothing.
export function followServerBackends(): string[] {
  // A world an app hosts reads the device's backend live (settings.ts).
  if (isDeviceWorld()) {
    return [];
  }
  const current = serverBackendNow();
  const db = getDatabase();
  return db.transaction(() => {
    // The first time nothing is written down. An admin's campaign with a blank
    // address was then on no server at all (0.50.0 refused every call), so the
    // key and the model still in its row belong to one it has left, and must
    // not go to the server's: no address stands for that.
    const was: ServerBackend = { ...current, customBaseUrl: "", ...getAppSetting<Partial<ServerBackend>>(LAST_BACKEND_KEY, {}) };
    // "No AI storyteller" is no text server to move to: only the picture
    // server counts then, and the last text server stays written down for
    // when there is one again.
    const now: ServerBackend =
      current.textProvider === "none" ? { ...was, comfyUrl: current.comfyUrl, comfyCheckpoint: current.comfyCheckpoint } : current;
    const rows = db
      .prepare(
        `SELECT c.id, c.settings_json, u.is_admin AS owner_is_admin
           FROM campaigns c LEFT JOIN users u ON u.id = c.owner_user_id`,
      )
      .all() as Array<{ id: string; settings_json: string; owner_is_admin: number | null }>;
    // Not updateStorySettings: that dates the campaign, and every table on
    // the server would jump to the top of its players' lists.
    const save = db.prepare(`UPDATE campaigns SET settings_json = ? WHERE id = ?`);
    const moved: string[] = [];
    for (const row of rows) {
      // Without the owner, so a player's campaign shows the address it was
      // saved with rather than the server's of today.
      const settings = normalizeSettings(parseJson(row.settings_json, {}), { forStorage: true });
      const change = followServerBackend(settings, Number(row.owner_is_admin ?? 0) === 1, was, now);
      if (Object.keys(change).length) {
        save.run(JSON.stringify({ ...settings, ...change }), row.id);
        moved.push(row.id);
      }
    }
    // An address the server no longer names is still where its old campaigns
    // are, so it stays written down with its model; and while the agent
    // program tells the story or helps, so does the text server before it,
    // whose campaigns were left on it.
    const seen: ServerBackend = {
      ...now,
      ...(now.customBaseUrl ? {} : { customBaseUrl: was.customBaseUrl, customModel: was.customModel }),
      ...(now.textProvider === "harness" ? { textProvider: was.textProvider } : {}),
      ...(now.utilityProvider === "harness"
        ? { utilityProvider: was.utilityProvider, utilityModel: was.utilityModel, utilityBaseUrl: was.utilityBaseUrl }
        : {}),
    };
    if (JSON.stringify(seen) !== JSON.stringify(getAppSetting<unknown>(LAST_BACKEND_KEY, null))) {
      setAppSetting(LAST_BACKEND_KEY, seen);
    }
    return moved;
  })();
}

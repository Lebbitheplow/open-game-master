import { withLanguage } from "@/lib/dm/table-language-logic";
import { getCampaignById } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { requestUtilityMessage } from "@/lib/dm/model";
import { trackUtilityCall } from "@/lib/dm/call-tracker";
import { renderArcForPrompt, storyRests, type StoryArc } from "@/lib/dm/arc-logic";
import { parseWorldArcsJson, withoutHeroRungs, type WorldArc } from "@/lib/dm/world-arc-logic";
import { listSheets } from "@/lib/db/sheets";
import { tableTermsLines, TABLE_LIMITS_RULE } from "@/lib/dm/table-terms-logic";
import { listLocations } from "@/lib/db/locations";
import { listFactions } from "@/lib/db/factions";

// World-arc generation: the one model call the world-simulation engine ever
// makes. It runs when a campaign has no unresolved world arcs (at arc
// generation, and again after the party resolves the clocks in play), so it
// fires at most once per act in practice. Every rung is authored here, up
// front; advancing them later is pure dice (world-tick-logic.ts).

const GENERATE_SYSTEM = `You are planning the OFF-SCREEN side of an AI GM's secret story arc for a D&D 5e campaign: 1 or 2 world arcs, storylines that advance on their own whether or not the party engages (a cult's summoning nearing completion, a warlord's march, a plague's spread, a rival expedition closing in). Keep it brief and answer quickly.

Reply with ONLY a strict JSON array, no code fences, shaped exactly: [{"name": string, "driver": string, "rungs": string[], "places": [{"rung": int, "place": string, "state": "held"|"besieged"|"razed"|"ruined"|"plagued"|"abandoned"|null, "faction": string, "reveal": boolean}]}]

name: the arc's short name. driver: who or what pushes it forward (a faction or figure, not the party). rungs: 5 to 7 ordered escalation stages, each ONE sentence describing a world change observable in play (rumors, prices, refugees, omens, troop movements), from first whisper to full catastrophe or triumph. The last rung is what happens if nobody ever stops it.
places (optional, at most 3 per arc, [] when no rung changes a place): what reaching rung number "rung" (0 is the first) does to a place. "place" is one of the known places listed below, or a new place's name with "reveal": true when that rung brings a place onto the map (a ruin unearthed, a camp raised). "state" is what the place becomes, or null for a reveal alone; "held" needs "faction", the name of who holds it (one of the known factions when one fits).

Rules: grow the arcs out of the campaign's own antagonist, factions, and unfinished threads rather than inventing an unrelated world; at most one arc may belong to the main antagonist. Do not include the party in any rung; these are what the WORLD does. The arcs share one world: no rung contradicts a rung of another arc or what the story arc plans, and none settles how the story arc ends. Every string under 220 characters. Players never see this.

${TABLE_LIMITS_RULE} An arc can be a harvest, a festival, a trade war or a rival's ambition as well as a threat.`;

function knownPlacesLine(campaignId: string): string {
  const places = listLocations(campaignId)
    .filter((location) => !location.parentName)
    .slice(0, 20)
    .map((location) => location.name);
  const factions = listFactions(campaignId)
    .slice(0, 12)
    .map((faction) => faction.name);
  return [
    places.length ? `Known places: ${places.join(", ")}` : "",
    factions.length ? `Known factions: ${factions.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function generateWorldArcs(
  campaignId: string,
  arc: StoryArc,
): Promise<WorldArc[]> {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return [];
  }
  const chapters = listChapters(campaignId)
    .filter((chapter) => chapter.status === "closed")
    .slice(-4)
    .map((chapter) => `${chapter.index}. "${chapter.title}"`)
    .join("\n");
  const { message, error } = await trackUtilityCall(campaignId, "world", () =>
    requestUtilityMessage(
      campaign.settings,
      [
        { role: "system", content: withLanguage(GENERATE_SYSTEM, campaign.gameSettings.tableLanguage) },
        {
          role: "user",
          content: [
            `The story arc these world arcs orbit:\n${renderArcForPrompt(arc)}`,
            chapters ? `Chapters played so far:\n${chapters}` : "",
            // Named so a rung's place effect lands on a place the map has
            // (src/lib/world/place-changes.ts); a bounded list, newest first.
            knownPlacesLine(campaignId),
            // The clocks ran on the arc alone, and a peaceful table's off-screen
            // world still marched toward catastrophe (issue 1321).
            tableTermsLines(campaign),
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
      ],
      { timeoutMs: arcTextTimeoutMs() },
    ),
  );
  if (error) {
    if (process.env.DM_DEBUG) {
      console.log("[dm-debug] world arc generation: model call failed");
    }
    return [];
  }
  // A rung that names a player's hero is not the world's to write.
  const arcs = withoutHeroRungs(
    parseWorldArcsJson(typeof message?.content === "string" ? message.content : ""),
    listSheets(campaignId).filter((sheet) => !sheet.isCompanion).map((sheet) => sheet.name),
  );
  if (!arcs.length && process.env.DM_DEBUG) {
    console.log(
      "[dm-debug] world arc generation: unparseable reply:",
      String(message?.content ?? "").slice(0, 400),
    );
  }
  return arcs;
}

// Tops up a story arc that has no live off-screen clocks. Failure returns
// the arc unchanged; generation simply retries at the next chapter close.
export async function ensureWorldArcs(campaignId: string, arc: StoryArc): Promise<StoryArc> {
  const campaign = getCampaignById(campaignId);
  if (!campaign?.gameSettings.worldSimulation) {
    return arc;
  }
  // A story at rest has no off-screen side: the next one gets its own as it
  // begins (arc.ts continueStory).
  if (storyRests(arc) || arc.worldArcs.some((worldArc) => worldArc.status !== "resolved")) {
    return arc;
  }
  try {
    const generated = await generateWorldArcs(campaignId, arc);
    if (!generated.length) {
      return arc;
    }
    // Resolved clocks stay on record (their consequences are history);
    // fresh ones join alongside under non-colliding ids.
    const kept = arc.worldArcs.filter((worldArc) => worldArc.status === "resolved");
    const merged = [...kept];
    for (const worldArc of generated) {
      let index = merged.length + 1;
      while (merged.some((existing) => existing.id === `wa${index}`)) {
        index += 1;
      }
      merged.push({ ...worldArc, id: `wa${index}` });
    }
    // The newest three: cut from the front, three settled clocks left no
    // room for a new one.
    return { ...arc, worldArcs: merged.slice(-3) };
  } catch (error) {
    if (process.env.DM_DEBUG) {
      console.log("[dm-debug] world arc generation threw:", error);
    }
    return arc;
  }
}

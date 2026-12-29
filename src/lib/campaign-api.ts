import { currentUser, unauthorized } from "@/lib/auth";
import { capsFor as capsForCampaign, getCampaignForUser, type Campaign } from "@/lib/db/campaigns";
import { storytellerSees, type ViewerCaps } from "@/lib/dm/viewer";
import { hiddenFromSeat } from "@/lib/table-delivery";
import type { User } from "@/lib/db/users";
import { getDeparture } from "@/lib/db/departures";
import { isMemberMuted } from "@/lib/db/moderation";
import { fillUsageScope, openUsageScope } from "@/lib/usage/scope";
import { translate } from "@/lib/messages-logic";
import { requestT } from "@/lib/request-locale";

export type MemberContext = { user: User; campaign: Campaign };

// A guard's refusal words: the request's language when the route hands the
// request over (panels and alerts show the server's words raw), English
// otherwise, so a route not yet converted keeps its bytes.
function refusalT(request: Request | undefined): (key: string, vars?: Record<string, string | number>) => string {
  if (!request) {
    return (key, vars) => translate("en", key, vars);
  }
  return requestT(request);
}

// Resolves the logged-in user and their membership in a campaign, or the
// error Response the route should return. Routes whose refusals surface in
// alerts pass the request, so a French reader's panel says so in French.
export async function requireMember(
  campaignId: string,
  request?: Request,
): Promise<MemberContext | Response> {
  // Opened before the first await so it is the route's (src/lib/usage/scope.ts).
  const scope = openUsageScope();
  const user = await currentUser(scope);
  if (!user) {
    return unauthorized();
  }
  const t = refusalT(request);
  if (user.mustChangePassword) {
    // Admin reset a temp password for this account; nothing else works until
    // the user sets their own via /api/auth/change-password.
    return Response.json({ error: t("Set a new password to continue.") }, { status: 403 });
  }
  const campaign = getCampaignForUser(campaignId, user.id);
  if (!campaign) {
    // A player who left the table, or was removed from it (issue 997), is
    // told so plainly: "not found" read as the table being gone, or as a
    // broken link. The status stays the one every other stranger gets.
    if (getDeparture(campaignId, user.id)) {
      return Response.json(
        { error: t("You are no longer at this table. Your character is kept in your own characters."), left: true },
        { status: 404 },
      );
    }
    return Response.json({ error: t("Campaign not found.") }, { status: 404 });
  }
  // Everything this request goes on to ask of a model, a painter or a
  // speech server is this campaign's in the usage ledger.
  fillUsageScope(scope, { campaignId: campaign.id, userId: user.id });
  return { user, campaign };
}

export function isErrorResponse(value: MemberContext | Response): value is Response {
  return value instanceof Response;
}

export function isLead(context: MemberContext): boolean {
  return context.user.id === context.campaign.leadUserId;
}

// What this member may see and do, decided once in src/lib/dm/viewer.ts.
// What a member's own request is answered with, as their seat is sent the
// table: a creature the GM keeps off the board is "someone unseen" in the
// answer too, for a seat that does not see the whole map
// (src/lib/table-delivery.ts hiddenFromSeat). The stream alone used to make
// that replacement, so the answer to a roller's own dice named the creature
// the card on their screen had kept from them.
export function forSeat<T>(context: MemberContext, value: T): T {
  return hiddenFromSeat(context.campaign.id, capsFor(context).fullMap, value);
}

export function capsFor(context: MemberContext): ViewerCaps {
  return capsForCampaign(context.campaign, context.user.id);
}

export function isDm(context: MemberContext): boolean {
  return capsFor(context).role === "dm";
}

// The inline counterpart to requireStoryAuthority, for routes that serve
// everyone but reveal or accept more from whoever runs the story: secret
// facts, note approval, pin curation, the digital dice fallback.
export function steersStory(context: MemberContext): boolean {
  return capsFor(context).steersStory;
}

// Whether this member reads the GM's side (src/lib/dm/viewer.ts,
// secretStory): the untold news, the cast not met, hidden places and quests,
// the world's truths, a roll made for the GM. Every route that shows a
// member more than a player is shown asks this, never steersStory: the lead
// of an AI-run table who plays unspoiled (issue 1688) steers and does not
// read.
export function seesGmSide(context: MemberContext): boolean {
  return capsFor(context).secretStory;
}

// The words a lead who plays unspoiled is refused with, by every door to the
// GM's side: where the switch is, so the refusal is also the way in.
function unspoiledRefusal(request: Request | undefined): Response {
  return Response.json(
    { error: refusalT(request)("You are playing unspoiled, so the Game Master's side is hidden. Turn it off in the Lead tab to look."), unspoiled: true },
    { status: 403 },
  );
}

// Story authority AND the GM's side: the arc, the context trace, the world
// and its secrets, clues and clocks, the lore's hidden half, the next
// session's sheet. Reading and writing alike: nobody edits a secret they are
// not shown, and an edit answers with what it changed. The controls that
// only keep a table running stay behind requireStoryAuthority.
export async function requireGmSide(campaignId: string, request?: Request): Promise<MemberContext | Response> {
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return seesGmSide(context) ? context : unspoiledRefusal(request);
}

// The prep as its holder reads it: the prepared fights, the map library, a
// shop's hidden shelf and the cast who may keep one. Prep authority, less a
// lead who plays unspoiled.
export function seesPrep(context: MemberContext): boolean {
  const caps = capsFor(context);
  return caps.role === "dm" || caps.secretStory;
}

export async function requirePrepSight(campaignId: string, request?: Request): Promise<MemberContext | Response> {
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return seesPrep(context) ? context : unspoiledRefusal(request);
}

// The tier above steersStory (src/lib/dm/viewer.ts, storyteller secrets):
// what is kept even from the lead who steers an AI table.
export function seesStorytellerSecrets(context: MemberContext): boolean {
  return storytellerSees(capsFor(context));
}

// Membership plus the right to speak. A member the party lead has muted
// keeps reading the table but every route that puts words in front of other
// players (actions, asks, side chats) goes through here and is refused.
export async function requireVoice(campaignId: string, request?: Request): Promise<MemberContext | Response> {
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (isMemberMuted(campaignId, context.user.id)) {
    return Response.json(
      { error: refusalT(request)("The party lead has muted you at this table.") },
      { status: 403 },
    );
  }
  return context;
}

// Membership plus party-lead check. The lead owns the table: campaign info,
// settings, invites, and who holds which seat. This is deliberately NOT the
// story-authority check, because at a human-DM table the lead is a player.
export async function requireLead(campaignId: string, request?: Request): Promise<MemberContext | Response> {
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (!isLead(context)) {
    return Response.json({ error: refusalT(request)("Only the party lead can do that.") }, { status: 403 });
  }
  return context;
}

// Membership plus the DM seat. 403s for everyone in an AI-run campaign,
// where there is no such seat.
export async function requireDm(campaignId: string, request?: Request): Promise<MemberContext | Response> {
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (!isDm(context)) {
    return Response.json({ error: refusalT(request)("Only the Game Master can do that.") }, { status: 403 });
  }
  return context;
}

// Prep authority (#154): the prepared fights, the map library and the
// Market's shops and shelves (#171). The DM
// seat at a table a person runs, and the party lead of an AI-narrated
// campaign, who steers the story there and is the only person who could
// bring the prep in (/api/campaigns/[id]/import follows the same rule). A
// lead at a human-DM table is a player and stays out, as does every other
// player: prepared fights are the story's secrets.
export async function requirePrepAuthority(campaignId: string, request?: Request): Promise<MemberContext | Response> {
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (!hasPrepAuthority(context)) {
    const t = refusalT(request);
    return Response.json(
      {
        error: context.campaign.dmUserId
          ? t("Only the Game Master can do that.")
          : t("Only the party lead can do that."),
      },
      { status: 403 },
    );
  }
  return context;
}

// The inline counterpart, for a route that serves every member but shows
// the prep tools only to whoever holds them (the Market panel, #171).
export function hasPrepAuthority(context: MemberContext): boolean {
  const caps = capsFor(context);
  return caps.role === "dm" || caps.steersStory;
}

// Story authority: floor control, lead directions, the secret arc, the
// context trace, force-ending an encounter. In an AI campaign this is the
// party lead, exactly as before. Once a person runs the game it is the DM,
// and the lead loses it, because those secrets are now the DM's to keep.
export async function requireStoryAuthority(
  campaignId: string,
  request?: Request,
): Promise<MemberContext | Response> {
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (!capsFor(context).steersStory) {
    const t = refusalT(request);
    return Response.json(
      {
        error: context.campaign.dmUserId
          ? t("Only the Game Master can do that.")
          : t("Only the party lead can do that."),
      },
      { status: 403 },
    );
  }
  return context;
}

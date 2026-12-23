"use client";

import { diceChoiceLabel } from "@/lib/dice/dice-choice-words";
import { Bot, Check, Crown, LogOut, Trash2, UserPlus, UserX, Users, Volume2, VolumeX, Wrench } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { GameIcon } from "@/components/ui/GameIcon";
import { LobbyIcon } from "@/components/ui/LobbyIcon";
import { Tooltip } from "@/components/ui/Tooltip";
import { UserAvatar, ui } from "@/lib/ui";
import { useLocale, useT, useTp } from "@/lib/locale";
import { ExtraFeatAsk } from "@/app/campaigns/[campaignId]/ExtraFeatAsk";
import type { CampaignMember } from "@/lib/campaign-types";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { classDisplayNameFor, classLevelWords, speciesAndClassWords } from "@/lib/characters/class-words";


// Small gold badge on a party row: DM, co-DM, party lead, owner, real dice.
function SeatBadge({ children, tip }: { children: ReactNode; tip?: string }) {
  const badge = (
    <span className="lobby-seat-badge inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] text-amber-200">
      {children}
    </span>
  );
  return tip ? <Tooltip content={tip}>{badge}</Tooltip> : badge;
}

// A seat action on a party row: make lead, make DM, make or remove co-DM.
function SeatAction({
  tip,
  onClick,
  children,
}: {
  tip: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip content={tip}>
      <button
        type="button"
        onClick={onClick}
        // A finger-sized target at phone width, as the kit's own controls are
        // (min-h-10); the compact chip from the small breakpoint up.
        className="motion-press inline-flex min-h-10 items-center gap-1 rounded-full border border-stone-700/70 px-3 py-1 text-[11px] text-stone-400 hover:border-amber-500/40 hover:bg-stone-900 hover:text-amber-100 sm:min-h-0 sm:px-2.5"
      >
        {children}
      </button>
    </Tooltip>
  );
}

// The lobby's party list: every member with their seat badges, ready state
// and, for whoever may hand seats around, the controls to do it. Below it,
// for whoever steers the story, the companions prepared for the party.
export function LobbyParty({
  campaign,
  members,
  sheets,
  canMakeLead,
  humanDmTable,
  canAssignSeats,
  seatError,
  onMakeLead,
  onAssignSeat,
  canMute,
  onMute,
  mayLeave,
  onLeave,
  meUserId = "",
  showParty,
  showCompanions,
  partyCompanions,
  canBuildCompanion,
  onBuildCompanion,
  onDismissCompanion,
  campaignId,
  steersStory,
  onAdjust,
  className,
  style,
  companionsClassName,
  companionsStyle,
  inPlay = false,
  joinsOpen = true,
}: {
  campaign: {
    maxPlayers: number;
    leadUserId: string;
    dmUserId: string | null;
    assistantDmUserId: string | null;
  };
  members: CampaignMember[];
  sheets: CharacterSheet[];
  // The lead or the owner may hand the lead seat on.
  canMakeLead: boolean;
  // A running campaign's prep (issue 530): nobody readies up any more, and
  // an open seat is offered only while the table admits players mid-game.
  inPlay?: boolean;
  joinsOpen?: boolean;
  // A human sits in the DM seat ("human" and "assisted" alike), so the list
  // shows who holds it.
  humanDmTable: boolean;
  // The seat route's answer (primary DM or owner), asked of the server so a
  // button it would refuse is never rendered.
  canAssignSeats: boolean;
  seatError: string;
  onMakeLead: (userId: string) => void;
  onAssignSeat: (seat: "dm" | "assistant", userId: string | null) => void;
  // The lead or the owner may silence a player at this table.
  canMute: boolean;
  onMute: (userId: string, muted: boolean) => void;
  // Leaving the table for good (issue 997): which rows offer it, for a
  // player's own way out or for whoever removes a player. Absent on a host
  // that has no such route.
  mayLeave?: (userId: string) => boolean;
  onLeave?: (userId: string) => void;
  meUserId?: string;
  // A solo campaign has no party list, but its player may still keep
  // companions, so the two sections are switched separately.
  showParty: boolean;
  showCompanions: boolean;
  partyCompanions: CharacterSheet[];
  canBuildCompanion: boolean;
  onBuildCompanion: () => void;
  onDismissCompanion: (characterId: string) => void;
  campaignId: string;
  steersStory: boolean;
  // Whoever runs the story corrects a hero's sheet before play, and gives it
  // an extra feat (issue 1542): the party panel's own Adjust dialog.
  onAdjust?: (sheetId: string) => void;
  // The lobby's layout hooks (order on the phone, entrance stagger). The
  // companions section takes the party's unless it is given its own.
  className?: string;
  style?: CSSProperties;
  companionsClassName?: string;
  companionsStyle?: CSSProperties;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  return (
    <>
      {showParty ? (
      <section className={cn("lobby-party reveal mb-6", className)} style={style}>
        <div className="lobby-head mb-3">
          <LobbyIcon glyph="tab-party" />
          <h2 className="lobby-head-title">
            {t("Party · {count}/{max}", { count: members.length, max: campaign.maxPlayers })}
          </h2>
          <span className="lobby-head-rule motion-rule" aria-hidden="true" />
        </div>
        <ul className="stagger space-y-2">
          {members.map((member, index) => {
            const owned = sheets.filter((entry) => entry.userId === member.userId && !entry.isCompanion);
            const sheet = owned.find((entry) => entry.id === member.activeCharacterId) ?? owned[0];
            return (
              <li
                key={member.userId}
                data-ready={member.ready ? "" : undefined}
                style={{ "--i": Math.min(index, 8) } as CSSProperties}
                className={cn(ui.card, "lobby-seat px-4 py-3")}
              >
                {/* Who they are and what they hold on the left, where they
                    stand on the right; the seat powers sit on their own line
                    under a hairline so a badge is never mistaken for a button. */}
                <div className="flex items-center gap-3">
                  <span className="lobby-medallion" data-ready={member.ready ? "" : undefined}>
                    <span className="lobby-medallion-face block">
                      <UserAvatar url={member.avatar?.url} userId={member.userId} size="size-full" />
                    </span>
                    {sheet ? (
                      <span className="lobby-medallion-emblem" title={classLevelWords(sheet, (id) => classDisplayNameFor(id, locale))}>
                        <GameIcon
                          icon={{ kind: "family", key: `class-${sheet.class.toLowerCase()}` }}
                          size="size-6"
                        />
                      </span>
                    ) : null}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium text-stone-100">
                      <span className="truncate">{member.username}</span>
                      {humanDmTable && member.userId === campaign.dmUserId ? (
                        <SeatBadge>{t("GM")}</SeatBadge>
                      ) : null}
                      {humanDmTable && member.userId === campaign.assistantDmUserId ? (
                        <SeatBadge>{t("co-GM")}</SeatBadge>
                      ) : null}
                      {member.userId === campaign.leadUserId ? (
                        <SeatBadge>
                          <Crown className="size-3" /> {t("party lead")}
                        </SeatBadge>
                      ) : member.role === "owner" ? (
                        <SeatBadge>{t("owner")}</SeatBadge>
                      ) : null}
                    </p>
                    <p className="truncate text-sm text-stone-400">
                      {sheet
                        ? `${sheet.name} · ${speciesAndClassWords(sheet, locale)}`
                        : t("No character yet")}
                    </p>
                  </div>
                  <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {member.muted ? (
                      <SeatBadge tip={t("Muted by the party lead")}>
                        <VolumeX className="size-3" /> {t("muted")}
                      </SeatBadge>
                    ) : null}
                    {member.useRealDice || member.holdRolls ? (
                      <SeatBadge tip={t("Rolls some or all of their own dice: the game waits for those rolls")}>
                        {diceChoiceLabel(t, member, true)}
                      </SeatBadge>
                    ) : null}
                    {inPlay ? null : (
                    <span
                      // Keyed by the state so the pill remounts and pops when
                      // a player readies up or backs out.
                      key={member.ready ? "ready" : "waiting"}
                      className={cn(
                        "lobby-pop inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]",
                        member.ready
                          ? "border border-amber-400/50 bg-amber-400/15 text-amber-100"
                          : "border border-stone-700/70 bg-stone-900/60 text-stone-400",
                      )}
                    >
                      {member.ready ? <Check className="size-3" /> : null}
                      {member.ready ? t("ready", { context: "table.lobby.readyBadge" }) : t("not ready")}
                    </span>
                    )}
                  </span>
                </div>
                {(() => {
                  const mayLead = canMakeLead && member.userId !== campaign.leadUserId;
                  const maySeat = humanDmTable && canAssignSeats && member.userId !== campaign.dmUserId;
                  const mayMute = canMute && member.userId !== campaign.leadUserId && member.role !== "owner";
                  const mayGo = Boolean(onLeave && mayLeave?.(member.userId));
                  const adjusts = onAdjust ? owned : [];
                  if (!mayLead && !maySeat && !mayMute && !mayGo && !adjusts.length) {
                    return null;
                  }
                  return (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-stone-700/40 pt-2.5">
                      {adjusts.map((hero) => (
                        <SeatAction
                          key={hero.id}
                          tip={t("Change {name}'s scores, items, spells and feats, or give an extra feat", { name: hero.name })}
                          onClick={() => onAdjust?.(hero.id)}
                        >
                          <Wrench className="size-3" /> {adjusts.length > 1 ? t("adjust {name}", { name: hero.name }) : t("adjust hero")}
                        </SeatAction>
                      ))}
                      {mayLead ? (
                        <SeatAction
                          tip={t("Hand the party lead to this player")}
                          onClick={() => onMakeLead(member.userId)}
                        >
                          <Crown className="size-3" /> {t("make lead")}
                        </SeatAction>
                      ) : null}
                      {maySeat ? (
                        <>
                          <SeatAction
                            tip={t("Hand this player the GM seat and the game")}
                            onClick={() => onAssignSeat("dm", member.userId)}
                          >
                            {t("make GM")}
                          </SeatAction>
                          {member.userId === campaign.assistantDmUserId ? (
                            <SeatAction
                              tip={t("Take back the co-GM seat")}
                              onClick={() => onAssignSeat("assistant", null)}
                            >
                              {t("remove co-GM")}
                            </SeatAction>
                          ) : (
                            <SeatAction
                              tip={t("Seat this player as co-GM: every GM power except handing out seats")}
                              onClick={() => onAssignSeat("assistant", member.userId)}
                            >
                              {t("make co-GM")}
                            </SeatAction>
                          )}
                        </>
                      ) : null}
                      {mayMute ? (
                        <SeatAction
                          tip={
                            member.muted
                              ? t("Let this player speak at the table again")
                              : t("Mute: this player reads along but cannot act, ask or side-chat")
                          }
                          onClick={() => onMute(member.userId, !member.muted)}
                        >
                          {member.muted ? (
                            <>
                              <Volume2 className="size-3" /> {t("unmute")}
                            </>
                          ) : (
                            <>
                              <VolumeX className="size-3" /> {t("mute")}
                            </>
                          )}
                        </SeatAction>
                      ) : null}
                      {mayGo ? (
                        <SeatAction
                          tip={
                            member.userId === meUserId
                              ? t("Leave this table for good; your character stays yours")
                              : t("Remove this player from the table for good; their character goes with them")
                          }
                          onClick={() => onLeave?.(member.userId)}
                        >
                          {member.userId === meUserId ? (
                            <>
                              <LogOut className="size-3" /> {t("leave table")}
                            </>
                          ) : (
                            <>
                              <UserX className="size-3" /> {t("remove")}
                            </>
                          )}
                        </SeatAction>
                      ) : null}
                    </div>
                  );
                })()}
                {owned.map((hero) => (
                  <ExtraFeatAsk key={hero.id} campaignId={campaignId} sheet={hero} steersStory={steersStory} className="mt-2.5" />
                ))}
                {owned.length > 1 ? (
                  <p className="mt-2 text-xs text-stone-400">
                    {t("Characters: {names}", { names: owned.map((entry) => entry.name).join(", ") })}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        {/* Open seats read as an invitation rather than as nothing. */}
        {members.length < campaign.maxPlayers && (!inPlay || joinsOpen) ? (
          <p className="reveal mt-2 rounded-xl border border-dashed border-stone-700/70 px-4 py-2.5 text-center text-xs text-stone-500">
            {tp("{count} open seat. Share the room code to fill it.", "{count} open seats. Share the room code to fill them.", { count: campaign.maxPlayers - members.length })}
          </p>
        ) : null}
        {seatError ? <p className="motion-shake mt-2 text-sm text-red-400">{seatError}</p> : null}
      </section>
      ) : null}

      {showCompanions ? (
        <section className={cn("reveal mb-6", companionsClassName ?? className)} style={companionsStyle ?? style}>
          <div className="lobby-head mb-3">
            <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full border border-sky-500/40 bg-stone-950 text-sky-300">
              {humanDmTable ? <Users className="size-3.5" /> : <Bot className="size-3.5" />}
            </span>
            <h2 className="lobby-head-title">{t("Companions")}</h2>
            <span className="lobby-head-rule motion-rule" aria-hidden="true" />
          </div>
          {partyCompanions.length ? (
            <ul className="stagger mb-2 space-y-2">
              {partyCompanions.map((companion, index) => (
                <li
                  key={companion.id}
                  style={{ "--i": Math.min(index, 8) } as CSSProperties}
                  className={cn(ui.card, "lobby-seat flex items-center justify-between gap-3 px-4 py-2.5")}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {companion.portrait ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={companion.portrait.url}
                        alt=""
                        className="size-10 shrink-0 rounded-lg border border-sky-500/30 object-cover"
                      />
                    ) : (
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-stone-700/60 bg-stone-900">
                        {humanDmTable ? (
                          <Users className="size-4 text-sky-300" />
                        ) : (
                          <Bot className="size-4 text-sky-300" />
                        )}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium text-stone-100">{companion.name}</p>
                      <p className="truncate text-sm text-stone-400">
                        {speciesAndClassWords(companion, locale)}
                      </p>
                    </div>
                  </div>
                  <Tooltip content={t("Remove this companion")}>
                    <button
                      type="button"
                      onClick={() => onDismissCompanion(companion.id)}
                      aria-label={t("Remove {name}", { name: companion.name })}
                      className="motion-nudge rounded-full border border-stone-700/70 p-2 text-stone-500 hover:border-red-500/40 hover:text-red-400"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </Tooltip>
                </li>
              ))}
            </ul>
          ) : null}
          {canBuildCompanion ? (
            <button
              type="button"
              onClick={onBuildCompanion}
              className="motion-press flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-stone-700 px-3 py-3 text-sm text-stone-300 hover:border-sky-700/60 hover:bg-stone-900 hover:text-sky-200"
            >
              <UserPlus className="size-4" /> {t("Add a companion")}
            </button>
          ) : (
            <p className="text-center text-xs text-stone-500">
              {t("The party has its full number of companions.")}
            </p>
          )}
        </section>
      ) : null}
    </>
  );
}

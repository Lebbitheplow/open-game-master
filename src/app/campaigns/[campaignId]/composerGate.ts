import { isFloorExempt } from "@/lib/campaign-types";
import { heroFell } from "@/lib/characters/fallen-logic";
import type { InputKind } from "@/app/campaigns/[campaignId]/Composer";
import type { Floor } from "@/lib/db/campaigns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { spotlightNames } from "@/lib/dm/spotlight-logic";
import { lentOut } from "@/lib/lent-character-logic";

// Whether this player may send right now, and what the box should say while
// they wait. Four things can hold the composer: the opening narration is
// still playing for this user, the lead has the floor held, it is somebody
// else's turn in combat, or the spotlight is on other players. Table talk
// (OOC) and lead directions never wait on the floor, and neither does the
// Ask strip, which does not come through this composer at all.
//
// The words live in the dictionaries (table.gate.*); like home/types.ts's
// agoLabel, the reading takes the translator from the component that draws
// it, so a language switch rewords the box with everything else.
// Pure otherwise: SessionView memoizes the lists it hands in.
export function composerGate(
  t: (key: string, vars?: Record<string, string | number>) => string,
  {
    floor,
    sheets,
    meUserId,
    kind,
    myName,
    leadPrivate,
    openingNarrationPlaying,
    enemyTurns = false,
    playsTurn = false,
    actingId = "",
    aside = false,
  }: {
  floor: Floor;
  sheets: CharacterSheet[];
  meUserId: string;
  kind: InputKind;
  myName: string;
  leadPrivate: boolean;
  // The campaign's first DM passage is being read aloud to this user.
  openingNarrationPlaying: boolean;
  // The fight's floor is held for the enemies' turns (PublicEncounter
  // enemyTurns), not for table talk.
  enemyTurns?: boolean;
  // The GM seat plays the turn the floor is on, though the floor names
  // someone else: a companion nobody commands at a table a person runs
  // (src/lib/player-characters.ts gmTurnCompanion).
  playsTurn?: boolean;
  // The character this player is acting as. Under "All active" a spotlight
  // names heroes, so one of theirs it does not name waits (issue 1185).
  actingId?: string;
  // The host takes a short line said out of turn in a fight
  // (src/lib/dm/fight-aside-logic.ts), and this player has a hero in it.
  aside?: boolean;
}) {
  const exempt = isFloorExempt(kind);
  // A hero who fell answers nothing: the spotlight names the living, so a
  // player who brought in a new hero is waited on by the new hero alone.
  const living = sheets.filter((sheet) => !heroFell(sheet));
  const spotlighted =
    floor.mode === "spotlight"
      ? living.filter((sheet) => !sheet.isCompanion && spotlightNames(floor, sheet))
      : [];
  const floorBlocked =
    floor.mode === "spotlight" &&
    !exempt &&
    (!floor.userIds.includes(meUserId) ||
      Boolean(floor.characterIds?.length && actingId && !floor.characterIds.includes(actingId)));
  // Held responses: the lead has not opened the floor after the last DM
  // narration.
  // A short line may be said while somebody else acts in a fight, or while
  // the enemies take their turns: Say stays open, and says what it is.
  const offTurn = floor.mode === "initiative" && !floor.userIds.includes(meUserId) && !playsTurn;
  const asideOpen = aside && kind === "say" && (offTurn || (floor.mode === "hold" && floor.next.mode === "initiative" && enemyTurns));
  const holdBlocked = floor.mode === "hold" && !exempt && !asideOpen;
  // Combat: only the current-turn player acts; everyone else waits.
  const initiativeBlocked = offTurn && !exempt && !asideOpen;
  const heldSpotlightNames =
    floor.mode === "hold" && floor.next.mode === "spotlight"
      ? living
          .filter(
            (sheet) =>
              floor.mode === "hold" &&
              floor.next.mode === "spotlight" &&
              !sheet.isCompanion &&
              spotlightNames(floor.next, sheet),
          )
          .map((sheet) => sheet.name)
      : [];
  // The opening narration gets the table's attention. A question about it is
  // exactly the kind of thing someone wants to ask while it plays, and the
  // Ask strip is never blocked, so this only has to spare OOC.
  const narrationBlocked = openingNarrationPlaying && kind !== "ooc";
  // The player's own character is in somebody else's hands for a while
  // (issue 997): that person plays them, and the box says so rather than
  // taking a move the server will refuse. Table talk stays open.
  const lentSheet = !exempt ? sheets.find((sheet) => sheet.id === actingId && lentOut(sheet, meUserId)) : undefined;
  const inputBlocked = floorBlocked || holdBlocked || initiativeBlocked || narrationBlocked || Boolean(lentSheet);
  const placeholder = narrationBlocked
    ? t("The Game Master is setting the scene... (OOC still open)")
    : lentSheet
      ? t("Another player has {name} for now. Take them back in the Party tab to play... (OOC still open)", { name: lentSheet.name })
    : holdBlocked
      ? floor.mode === "hold" && floor.next.mode === "initiative" && enemyTurns
        ? t("The enemies are taking their turns... (OOC still open)")
        : t("The party lead has the floor held for discussion... (OOC still open)")
      : initiativeBlocked
        ? t("{name}'s turn in combat... (OOC still open)", { name: floor.mode === "initiative" ? floor.currentName : t("Another hero") })
        : floorBlocked
          ? t("Waiting on {names}... (OOC still open)", { names: spotlighted.map((sheet) => sheet.name).join(", ") })
          : kind === "do"
            ? t("What does {name} do?", { name: myName })
            : kind === "say"
              ? asideOpen && !narrationBlocked && !lentSheet
                ? t("Not your turn: {name} can still say a short line. It spends nothing.", { name: myName })
                : t("What does {name} say?", { name: myName })
              : kind === "narrate"
                ? t("Narrate the scene. The server still rolls every die.")
                : kind === "ooc"
                  ? t("Out-of-character note to the table")
                  : leadPrivate
                    ? t("Tell the GM privately what to do with the next turn")
                    : t("Steer the story: a direction the GM must weave in");
  return { inputBlocked, placeholder, spotlighted, heldSpotlightNames, asideOpen: asideOpen && !inputBlocked };
}

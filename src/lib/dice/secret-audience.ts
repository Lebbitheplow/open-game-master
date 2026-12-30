// Who reads a secret roll, said plainly for this seat.
// `leadReads` false: the lead of this AI-run table plays unspoiled (issue
// 1688) and is sent a secret roll no more than any other player.
export function secretAudience(seat: { dmSeat: boolean; steersStory: boolean; aiTable: boolean; leadReads?: boolean }, t: (key: string) => string): string {
  if (seat.dmSeat) return t("Only you see it. The table is not told a die was rolled.");
  if (seat.aiTable) {
    return seat.steersStory || seat.leadReads === false
      ? t("Only you and the AI storyteller see it.")
      : t("Only you, the AI storyteller and the party lead see it.");
  }
  return t("Only you and the GM see it. The rest of the table is not told.");
}

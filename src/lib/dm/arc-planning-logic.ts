// When the story's plan could not be written (arc-planning.ts keeps the
// record and tells the lead). A full campaign began with no story arc at
// all: the plan's reply was unreadable twice, and only the server's log
// said so (2026-12-26). Pure: the words the lead reads, and nothing else.

// What was being planned: the whole saga, the next act of one, or a sequel.
export type PlanningWhat = "saga" | "act" | "sequel";
// Why it failed: the storyteller did not answer, or answered with nothing
// that reads as a plan after it was asked again.
export type PlanningReason = "unreachable" | "unreadable";

export type PlanningFailure = { at: string; what: PlanningWhat; reason: PlanningReason };

const WHAT: Record<PlanningWhat, string> = {
  saga: "the story's plan could not be written",
  act: "the story's next act could not be planned",
  sequel: "the story's next saga could not be planned",
};

const REASON: Record<PlanningReason, string> = {
  unreachable: "the storyteller could not be reached",
  unreadable: "the storyteller's answer was not a plan that could be read, twice over",
};

// The line the lead reads in their notifications, with the campaign named:
// they may be at another table when it lands.
export function planningFailureNotice(title: string, failure: Pick<PlanningFailure, "what" | "reason">): string {
  const next =
    failure.what === "saga"
      ? "Play goes on without one. Open Chapters, then the GM story arc, to plot it again."
      : "Play goes on, and it is tried again when the chapter closes. Open Chapters, then the GM story arc, to ask now.";
  return `${title}: ${WHAT[failure.what]}, because ${REASON[failure.reason]}. ${next}`;
}

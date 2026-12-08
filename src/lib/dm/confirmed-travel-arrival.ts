import { saidAloud } from "@/lib/dm/ooc-question";
import { trimUnconfirmedArrival } from "@/lib/language/text-logic";

export function withoutUnconfirmedArrival(text: string, playerLine: string, actual: string | null, language: string): string {
  return saidAloud(playerLine) || playerLine.startsWith("(ooc)")
    ? text
    : trimUnconfirmedArrival(text, playerLine, actual, language);
}

// A swing or a bonus action the narration offers a hero who has none left
// (full arc run 2026-12-28, #61): "Isk has one more swing in him this turn"
// after his last. The offer goes, by the engine's own count (turn-left.ts); a
// sentence that goes on to something else keeps the rest. English only, as the
// other readings of the prose that work by phrase are; elsewhere the count in
// the tool result is what keeps the offer away. Pure.

import { cutPieces, enoughLeft } from "./quote-logic.ts";

const PIECE = /[^.!?？\n]+(?:[.!?？]+(?:["'”’“«)\]*_])*)?[ \t]*/gu;
const HAS = "(?:(?:still |now )?(?:has|have|holds?|keeps?)|(?:has|have) still)";
const BLOW = "(?:swings?|strikes?|attacks?|blows?|shots?)";
const LEFT = "(?: left| remaining| coming| to make| to give| this turn| on this turn| in (?:him|her|them|it|hand))";
// "One more swing", or "one swing" with a word that says it is still to come:
// a hero who "has one shot in the cylinder" or "two cuts on her arm" is
// offered nothing.
const SWING = new RegExp(`(?<!\\p{L})${HAS} (?:only |just )?(?:(?:one|two|\\d) more ${BLOW}${LEFT}*|(?:one|two|another|a second|a third|\\d) ${BLOW}${LEFT}+)`, "iu");
const BONUS_LEFT = "(?: left| still| in hand| to spend| to use| this turn| remaining| unspent)*";
const BONUS = new RegExp(`(?<!\\p{L})${HAS} (?:his|her|their|your|a|the) bonus action${BONUS_LEFT}`, "iu");
// The same offered last of several: "still has her movement and her bonus
// action", where the rest stands.
const BONUS_TOO = new RegExp(`,? and (?:so is )?(?:his|her|their|your|a|the) bonus action${BONUS_LEFT}(?=[.!?])`, "iu");
const OF_THE_TURN = new RegExp(`(?<!\\p{L})(?:${HAS} [^.!?]*(?:move|movement|action)|movement is still)(?!\\p{L})`, "iu");
// A question that hangs on the offer just cut.
const ASKS_OF_IT = /^\s*(?:what (?:does|will) \p{L}+ (?:make of|do with) (?:it|them)|where does (?:it|the next one) (?:go|land))[^.!?]*\?/iu;
const SPOKEN = /["“”]/;

export type SpentTurn = { names: readonly string[]; attacks: boolean; bonus: boolean };

export function withoutSpentOffers(parts: readonly string[], spent: SpentTurn): string[] {
  const offers = [...(spent.attacks ? [SWING] : []), ...(spent.bonus ? [BONUS] : [])];
  if (!offers.length) {
    return [...parts];
  }
  const who = new RegExp(`^[\\s*_]*(?:and |but )?(?:${[...spent.names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "he", "she", "they", "you"].join("|")})(?!\\p{L})`, "iu");
  const kept = parts.map((part) => {
    let out = "";
    let hanging = false;
    let at = 0;
    for (const piece of cutPieces(part, PIECE)) {
      out += part.slice(at, piece.index);
      at = piece.index + piece.text.length;
      const mine = !SPOKEN.test(piece.text) && who.test(piece.text);
      const said = mine && spent.bonus && OF_THE_TURN.test(piece.text) ? piece.text.replace(BONUS_TOO, "") : piece.text;
      const offer = mine ? offers.map((pattern) => pattern.exec(said)).find((match) => match && match.index < 60) : null;
      if (offer) {
        const rest = said.slice(offer.index + offer[0].length);
        const more = /^,\s+(?:and\s+)?(?=(?:an?|his|her|their|your) )/iu.exec(rest);
        const goesOn = /^\s*,\s*(?:and|but)\s+(?=\p{L})/iu.exec(rest);
        if (more && /(?:action|movement|move)(?!\p{L})/iu.test(rest) && !goesOn) {
          // One of several things left: the others are still offered.
          out += `${said.slice(0, offer.index)}${/^[^\d]*?(?:has|have|holds?|keeps?)(?: still)?/iu.exec(offer[0])?.[0] ?? "has"} ${rest.slice(more[0].length)}`;
          continue;
        }
        const told = goesOn ? rest.slice(goesOn[0].length) : "";
        out += told ? `${told[0].toUpperCase()}${told.slice(1)}` : "";
        hanging = true;
        continue;
      }
      if (hanging && ASKS_OF_IT.test(said)) {
        continue;
      }
      hanging = false;
      out += said;
    }
    out += part.slice(at);
    return out === part ? part : out.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  });
  const left = kept.filter((part) => part.trim());
  return left.length && enoughLeft(parts.join("\n\n"), left.join("\n\n")) ? left : [...parts];
}

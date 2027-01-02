// A rules line written for the GM model, as the table reads it. The
// registry's condition summaries and the spells' mechanics notes are read by
// the model (a tool result, GAME STATE) and shown to players (a condition
// chip, a Hand card) from one string, so a chip read "Resolve it with
// pc_attack, weapon 'Spiritual Weapon'" (issue 659). What names a GM tool
// (a snake_case word such as pc_attack) is the model's alone: the clause
// inside brackets that names one is dropped, and so is a sentence that still
// names one, while the rules words around them stay.
//
// Pure: a string in, a string out.

const TOOL = /\b[a-z]+(?:_[a-z]+)+\b/;
// A tool named after its verb ("Clenched Fist via pc_attack"): the verb's
// object stays, "via pc_attack" goes.
const VIA_TOOL = /\s+(?:via|with|through)\s+[a-z]+(?:_[a-z]+)+\b/g;
// The model's argument for the attack, "weapon 'Spiritual Weapon'".
const WEAPON_ARG = /^weapon\s+["'].*["']$/i;

// The argument of a cast call that carries the caster's choice, as a spell's
// note names it for the model ("Pass variant with the beast form", "Name the
// word in condition:"). The player makes that choice on the card, so to them
// the line says to choose, and the argument's name goes. A note that only
// says which argument holds it, "(variant)", loses the bracket.
const CHOICES: Array<[RegExp, string]> = [
  [/\bPass variant with the chosen /g, "Choose the "],
  [/\bPass variant with /g, "Choose "],
  [/\bPass condition:/g, "Choose one:"],
  [/\bName the (word|curse) in condition:/g, "Choose the $1:"],
  [/\(name it in variant:/g, "(choose which:"],
  [/ \(pass variant\)/g, " (choose one)"],
  [/ \((?:variant|pass condition)\)/g, ""],
  [/: pass condition "[^"]*"/g, ""],
  // A square of the board, by the call's own arguments (Forcecage).
  [/ at atX\/atY \(else [^()]*\)/g, ""],
];

function bracketed(inner: string): string {
  const items = inner
    .replace(VIA_TOOL, "")
    .split(/,\s*/)
    .map((item) => item.trim())
    .filter((item) => item && !TOOL.test(item) && !WEAPON_ARG.test(item) && !/^resolve(?:d| it)?$/i.test(item));
  return items.join(", ");
}

export function forPlayers(written: string): string {
  const text = CHOICES.reduce((line, [argument, said]) => line.replace(argument, said), written);
  if (!TOOL.test(text)) {
    return text;
  }
  const kept = text.replace(/\s*\(([^()]*)\)/g, (whole, inner: string) => {
    if (!TOOL.test(inner) && !WEAPON_ARG.test(inner.trim())) {
      return whole;
    }
    const left = bracketed(inner);
    return left ? ` (${left})` : "";
  });
  const sentences = kept.split(/(?<=[.!?])\s+/).filter((sentence) => sentence.trim() && !TOOL.test(sentence));
  return sentences.join(" ").replace(/\s+([,.;:])/g, "$1").trim();
}

// A bracket that only says which field of a tool call names the creature,
// "(targetCharacterId)", "(name it in targetCharacterId)": the card beside
// the words has the chip for it. The field's name is the same in every
// language, so a translated line loses its bracket too. A bracket that says
// more than the field (a reach, a save) stays whole.
const FIELD_ONLY = /\s*\((?:[^(),;:]*\s)?target(?:Character|Enemy)Id\)/g;

export function withoutFieldNotes(text: string): string {
  return text.replace(FIELD_ONLY, "");
}

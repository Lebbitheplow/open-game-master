// The classes letter-pairs.ts counts: the 26 letters whatever their case or
// accent, a break between words (a space, a mark), and a digit. Pure, no
// imports: the table's builder runs it too.

export const BREAK = 26;
export const DIGIT = 27;
export const PAIR_CLASSES = 28;

const FOLDED: Record<string, string> = { ß: "s", æ: "a", œ: "o", ø: "o", ı: "i", ł: "l", đ: "d", ð: "d", þ: "t" };

export function foldLetter(letter: string): string {
  const plain = letter.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return FOLDED[plain] ?? plain;
}

// One already folded character's class.
export function wordClass(folded: string): number {
  const code = folded.charCodeAt(0);
  if (code >= 97 && code <= 122) return code - 97;
  return code >= 48 && code <= 57 ? DIGIT : BREAK;
}

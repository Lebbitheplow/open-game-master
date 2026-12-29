// Pages of a book set by hand, as the reader hands them over (src/lib/
// pdf-import/reading.ts): lines of words where a page printed them, and the
// pictures on it. For the suites that need the reading and not a PDF.

export const FONTS = [{ name: "Serif", bold: false, italic: false }, { name: "Serif-Bold", bold: true, italic: false }];
const WIDE = 0.5;
// Lines of words top down: a string is a paragraph of the book's own size,
// ["words", { z, bold, x, y, gap }] anything else.
export function page(n, lines, more = {}) {
  const runs = [];
  let y = 80;
  for (const line of lines) {
    const [text, { z = 10, bold = false, x = 60, gap = z * 0.9, y: at } = {}] = Array.isArray(line) ? line : [line];
    y = at ?? y + gap;
    const fits = Math.floor((552 - x) / (z * WIDE));
    let row = "";
    const put = () => {
      runs.push({ s: row, x, y, w: row.length * z * WIDE, z, f: bold ? 1 : 0 });
      y += z * 1.25;
      row = "";
    };
    for (const word of text.split(" ")) {
      if (row && row.length + 1 + word.length > fits) put();
      row = row ? `${row} ${word}` : word;
    }
    put();
  }
  return { n, w: 612, h: 792, runs, boxes: [], pictures: [], ...more };
}
export const title = (text, z = 20) => [text, { z, bold: true, gap: z * 1.4 }];
export const book = (pages, more = {}) => ({ fileName: "book.pdf", title: "The Test", pageCount: pages.length, outline: [], fonts: FONTS, pages, ...more });
export const picture = (id, more = {}) => ({ id, x: 80, y: 160, w: 450, h: 450, pw: 900, ph: 900, hash: "", drawn: false, scan: false, ...more });
export const upload = (number, one, more = {}) => ({ picture: one, page: number, width: 900, height: 900, grid: null, ...more });

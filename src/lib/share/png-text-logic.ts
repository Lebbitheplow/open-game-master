// What a shared PNG says about itself in its own bytes: made with Open Game
// Master and where, and, when a picture on it came from the image
// generator, the IPTC "made with AI" marker in its XMP packet, which the
// big platforms read to label a post. Written as text chunks before the
// image data, so every viewer still shows the picture unchanged. Pure
// (scripts/test-share-card.mjs).

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

// The IPTC term for a picture composited with generated art.
export const AI_SOURCE_TYPE = "http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia";

let table: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (table) return table;
  table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

export function crc32(bytes: Uint8Array): number {
  const t = crcTable();
  let c = 0xffffffff;
  for (const byte of bytes) c = t[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const latin1 = (text: string) => Uint8Array.from(Array.from(text, (char) => char.charCodeAt(0) & 0xff));

// tEXt: a Latin-1 keyword and value.
export function textChunk(keyword: string, value: string): Uint8Array {
  return chunk("tEXt", Uint8Array.from([...latin1(keyword), 0, ...latin1(value)]));
}

// iTXt: an uncompressed UTF-8 value (the XMP packet must be one).
export function itxtChunk(keyword: string, value: string): Uint8Array {
  const utf8 = new TextEncoder().encode(value);
  return chunk("iTXt", Uint8Array.from([...latin1(keyword), 0, 0, 0, 0, 0, ...utf8]));
}

export function xmpPacket(input: { ai: boolean; credit: string; url: string }): string {
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const source = input.ai ? ` Iptc4xmpExt:DigitalSourceType="${AI_SOURCE_TYPE}"` : "";
  return (
    `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    `<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"` +
    ` xmp:CreatorTool="${escape(input.credit)}" xmp:BaseURL="${escape(input.url)}"${source}/>` +
    `</rdf:RDF></x:xmpmeta><?xpacket end="r"?>`
  );
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 33 && SIGNATURE.every((byte, index) => bytes[index] === byte);
}

// The PNG with the credit (and the AI marker when `ai`) written in, right
// after the IHDR chunk. Bytes that are not a PNG come back as they were.
export function withShareText(bytes: Uint8Array, input: { ai: boolean; credit: string; url: string }): Uint8Array {
  if (!isPng(bytes)) return bytes;
  const ihdrLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8);
  const afterIhdr = 8 + 12 + ihdrLength;
  const extra = [
    textChunk("Software", input.credit),
    textChunk("Source", input.url),
    itxtChunk("XML:com.adobe.xmp", xmpPacket(input)),
  ];
  const size = extra.reduce((total, part) => total + part.length, 0);
  const out = new Uint8Array(bytes.length + size);
  out.set(bytes.subarray(0, afterIhdr), 0);
  let at = afterIhdr;
  for (const part of extra) {
    out.set(part, at);
    at += part.length;
  }
  out.set(bytes.subarray(afterIhdr), at);
  return out;
}

// Reads the tEXt and iTXt chunks back: the test's way to see what was written.
export function readPngText(bytes: Uint8Array): Record<string, string> {
  const found: Record<string, string> = {};
  if (!isPng(bytes)) return found;
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  let at = 8;
  while (at + 8 <= bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === "tEXt" || type === "iTXt") {
      const zero = data.indexOf(0);
      const keyword = String.fromCharCode(...data.subarray(0, zero));
      const valueStart = type === "tEXt" ? zero + 1 : zero + 5;
      found[keyword] = type === "tEXt" ? String.fromCharCode(...data.subarray(valueStart)) : new TextDecoder().decode(data.subarray(valueStart));
    }
    if (type === "IEND") break;
    at += 12 + length;
  }
  return found;
}

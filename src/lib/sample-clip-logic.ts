// The pure half of src/lib/sample-clip.ts: reading the clip a speech test
// sends back, and naming why a clip that arrived did not play.

// The type and bytes inside a data: URL, or null when it holds nothing
// playable. The narration test answers with one (/api/admin/tts-test).
export function dataUrlParts(dataUrl: string): { type: string; bytes: Uint8Array<ArrayBuffer> } | null {
  const head = /^data:([^;,]*)((?:;[^;,]*)*),/i.exec(dataUrl);
  if (!head) {
    return null;
  }
  const body = dataUrl.slice(head[0].length);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    if (head[2].split(";").some((part) => part.toLowerCase() === "base64")) {
      const binary = atob(body);
      bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
    } else {
      bytes = new Uint8Array(new TextEncoder().encode(decodeURIComponent(body)));
    }
  } catch {
    return null;
  }
  if (!bytes.length) {
    return null;
  }
  return { type: head[1] || "audio/mpeg", bytes };
}

// "blocked": the browser wants a gesture before it makes sound.
// "unplayable": the page could not load or decode the clip.
export type SampleFailure = "blocked" | "unplayable";

// Why play() refused, or null when it was only this page stopping the clip
// (a second test started before the first one played).
export function sampleFailure(error: unknown): SampleFailure | null {
  const name = error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
  if (name === "AbortError") {
    return null;
  }
  return name === "NotAllowedError" ? "blocked" : "unplayable";
}

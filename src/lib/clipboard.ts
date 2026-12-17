// navigator.clipboard exists only in secure contexts, and plain-http LAN
// installs are a supported deployment, so copying falls back to the old
// hidden-textarea trick when the API is missing. Returns whether it worked.
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Secure-context or permission failure; try the fallback below.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

// Whether this page can put a picture on the clipboard: a secure page in a
// browser that has ClipboardItem. A plain-http table has no picture copy at
// all (the textarea trick carries text only), so the share dialog saves the
// picture there instead (src/lib/share/deliver.ts).
export function canCopyImage(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard?.write === "function"
  );
}

// A PNG on the clipboard, and with it `text` when given, so a composer that
// takes no text of its own (Facebook, Discord) still gets the share's caption
// pasted in. A browser that takes one kind per copy gets the picture alone.
export async function copyImage(png: Blob, text?: string): Promise<boolean> {
  if (!canCopyImage() || png.type !== "image/png") return false;
  try {
    const kinds: Record<string, Blob> = { "image/png": png };
    if (text) kinds["text/plain"] = new Blob([text], { type: "text/plain" });
    await navigator.clipboard.write([new ClipboardItem(kinds)]);
    return true;
  } catch {
    return text ? copyImage(png) : false;
  }
}

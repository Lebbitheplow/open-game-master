import fs from "node:fs";
import path from "node:path";

// One line of the settings file as a name and its value, or null where the
// line sets nothing: a blank, a comment, or text with no "=" or no name before
// it. A value wrapped whole in one kind of quote is read without the quotes.
function assignment(line: string): [string, string] | null {
  const text = line.trim();
  const equals = text.indexOf("=");
  if (!text || text.startsWith("#") || equals < 0) {
    return null;
  }
  const name = text.slice(0, equals).trim();
  const value = text.slice(equals + 1).trim();
  if (!name) {
    return null;
  }
  const quoted = ['"', "'"].some((quote) => value.startsWith(quote) && value.endsWith(quote));
  return [name, quoted ? value.slice(1, -1) : value];
}

// The settings file's variables, read the first time one is asked for and
// kept for the life of the process. A name set twice keeps its last value.
let fromFile: Record<string, string> | undefined;

function settingsFile(): Record<string, string> {
  if (!fromFile) {
    // ODM_ENV_FILE points a server at another settings file: the browser
    // runner names one that does not exist, so this machine's own models and
    // keys never reach its scenarios (an empty value in process.env falls
    // back to the file, so blanking a key there could not keep it out).
    const file = process.env.ODM_ENV_FILE
      ? path.resolve(/*turbopackIgnore: true*/ process.env.ODM_ENV_FILE)
      : path.join(/*turbopackIgnore: true*/ process.cwd(), ".env.server");
    const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : [];
    fromFile = Object.fromEntries(lines.map(assignment).filter((pair) => pair !== null));
  }
  return fromFile;
}

// A server variable: the process's own, else the settings file's, else the
// fallback. An empty value counts as unset at each step.
export function serverEnv(key: string, fallback = ""): string {
  return process.env[key] || settingsFile()[key] || fallback;
}

// A world the desktop or Android app is hosting, rather than a server
// someone set up and administers. Both shells launch their bundled server
// with ODM_DEVICE_WORLD=1. One reader for every route, so the providers
// probe, the signup rule and the admin panel can never disagree about it.
export function isDeviceWorld(): boolean {
  return serverEnv("ODM_DEVICE_WORLD") === "1";
}

// Finding an agent program on this machine. The server is rarely started from
// the admin's own shell: a systemd unit hands it PATH=/usr/bin:/bin, and a
// desktop app started from the launcher inherits the desktop's, so a program
// installed to ~/.local/bin is invisible to a plain PATH lookup. The order is
// the admin's explicit path, then PATH, then the login shell's PATH, then the
// folders the installers actually use.

import { spawn } from "node:child_process";
import { accessSync, closeSync, constants, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { hostPlatform, onWindows } from "../host-platform.ts";
import type { HarnessAvailability } from "./types.ts";

// Where the vendors' installers and the common package managers put binaries.
export function knownInstallDirs(home: string, platform: string = hostPlatform()): string[] {
  // Joined with the separator of the platform asked about, not the host's,
  // so the answer is the same wherever it is computed.
  const p = platform === "win32" ? path.win32 : path.posix;
  if (platform === "win32") {
    const appData = process.env.APPDATA || p.join(home, "AppData", "Roaming");
    const localAppData = process.env.LOCALAPPDATA || p.join(home, "AppData", "Local");
    return [
      p.join(appData, "npm"),
      p.join(localAppData, "Programs", "claude"),
      // Codex's own Windows installer (chatgpt.com/codex/install.ps1).
      p.join(localAppData, "Programs", "OpenAI", "Codex", "bin"),
      // The Antigravity CLI's installer (antigravity.google/cli/install.ps1).
      p.join(localAppData, "agy", "bin"),
      p.join(home, ".local", "bin"),
      p.join(home, ".bun", "bin"),
      p.join(home, ".opencode", "bin"),
      p.join(home, ".grok", "bin"),
      p.join(localAppData, "Microsoft", "WinGet", "Links"),
      p.join(home, "scoop", "shims"),
    ];
  }
  return [
    p.join(home, ".local", "bin"),
    p.join(home, ".claude", "local"),
    p.join(home, ".npm-global", "bin"),
    p.join(home, ".bun", "bin"),
    p.join(home, ".opencode", "bin"),
    p.join(home, ".grok", "bin"),
    p.join(home, ".cargo", "bin"),
    p.join(home, ".volta", "bin"),
    p.join(home, "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/home/linuxbrew/.linuxbrew/bin",
  ];
}

// nvm and fnm keep one bin folder per Node version; the newest is the one a
// login shell would pick.
function nodeManagerDirs(home: string): string[] {
  const out: string[] = [];
  for (const base of [path.join(home, ".nvm", "versions", "node"), path.join(home, ".local", "share", "fnm", "node-versions")]) {
    try {
      const entries = readdirSync(/*turbopackIgnore: true*/ base);
      entries
        .sort()
        .reverse()
        .forEach((entry) => {
          out.push(path.join(base, entry, "bin"), path.join(base, entry, "installation", "bin"));
        });
    } catch {
      // No such manager.
    }
  }
  return out;
}

function executable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) {
      return false;
    }
    if (!onWindows()) {
      accessSync(file, constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function candidatesIn(dir: string, name: string): string[] {
  if (!onWindows()) {
    return [path.join(dir, name)];
  }
  const exts = (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  // The runnable names first: npm leaves a bare `claude` beside `claude.cmd`
  // that is a shell script, and Windows cannot start it.
  return [...exts.map((ext) => path.join(dir, name + ext.toLowerCase())), path.join(dir, name)];
}

type LoginPathCache = { value: Promise<string>; at: number };
declare global {
  var __odmLoginShellPath: LoginPathCache | undefined;
}

// The PATH an interactive login shell would have. Cached for ten minutes;
// a shell that hangs on a prompt is cut off after three seconds. The lookup
// is cached while it runs, so the programs probed at once share one shell.
export function loginShellPath(): Promise<string> {
  if (onWindows()) {
    return Promise.resolve("");
  }
  const cached = globalThis.__odmLoginShellPath;
  if (cached && Date.now() - cached.at < 10 * 60_000) {
    return cached.value;
  }
  const shell = process.env.SHELL || (existsSync("/bin/bash") ? "/bin/bash" : "/bin/sh");
  const value = new Promise<string>((resolve) => {
    // Its own session, with no terminal: an interactive shell takes the
    // terminal it shares for job control, and a second one started meanwhile
    // (every program is probed at once) stops the server with SIGTTIN.
    const child = spawn(shell, ["-ilc", 'printf "__ODM_PATH__%s__ODM_END__" "$PATH"'], {
      env: { HOME: os.homedir(), USER: process.env.USER ?? "", SHELL: shell, TERM: "dumb" } as unknown as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "ignore"],
      detached: true,
    });
    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    const answer = () => {
      const match = /__ODM_PATH__([\s\S]*?)__ODM_END__/.exec(stdout);
      resolve(match ? match[1] : "");
    };
    // Whatever arrived by then is the answer: something the profile started
    // can hold the pipe open long after the shell is done.
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      answer();
    }, 3_000);
    child.on("close", () => {
      clearTimeout(timer);
      answer();
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve("");
    });
  });
  globalThis.__odmLoginShellPath = { value, at: Date.now() };
  return value;
}

// The PATH a program is started with: the folder it was found in first, then
// the login shell's PATH, so its own helpers (node, git) resolve the way they
// do in the admin's terminal.
export async function childPath(binary: string): Promise<string> {
  const parts = [path.dirname(binary), await loginShellPath(), process.env.PATH ?? ""]
    .join(path.delimiter)
    .split(path.delimiter)
    .filter(Boolean);
  return [...new Set(parts)].join(path.delimiter);
}

// `names` in order of preference: a name found in any folder beats the next
// name found in an earlier one (opencode's `opencode2` is 2.x even where a
// 1.x `opencode` comes first on PATH).
export async function findBinary(names: readonly string[], explicit = ""): Promise<string | null> {
  const home = os.homedir();
  if (explicit.trim()) {
    const resolved = path.resolve(explicit.trim().replace(/^~(?=$|[\\/])/, home));
    return executable(resolved) ? resolved : null;
  }
  const dirs = [
    ...(process.env.PATH ?? "").split(path.delimiter),
    ...(await loginShellPath()).split(path.delimiter),
    ...knownInstallDirs(home),
    ...nodeManagerDirs(home),
  ].filter(Boolean);
  for (const name of names) {
    for (const dir of [...new Set(dirs)]) {
      for (const candidate of candidatesIn(dir, name)) {
        if (executable(candidate)) {
          return candidate;
        }
      }
    }
  }
  return null;
}

// Why a program could not run here even if it were installed. A container
// cannot start programs on its host, and a Flatpak or Snap app is sandboxed
// away from them; the admin page says so instead of reporting "not found".
// "container" is only a verdict about the host's programs: status.ts still
// looks inside the container, and a program installed there runs (issue
// #132).
export function hostAvailability(deviceWorldOnPhone = false): HarnessAvailability {
  if (deviceWorldOnPhone) {
    return "phone";
  }
  if (process.env.FLATPAK_ID || process.env.SNAP) {
    return "sandboxed-package";
  }
  if (process.env.ODM_IN_CONTAINER === "1" || existsSync("/.dockerenv")) {
    return "container";
  }
  try {
    if (/docker|containerd|kubepods/.test(readFileSync("/proc/1/cgroup", "utf8"))) {
      return "container";
    }
  } catch {
    // Not Linux, or no procfs.
  }
  return "ok";
}

// What an npm .cmd shim runs: a script for node, or a program of its own.
// Pure apart from the two file checks it is handed, and written with Windows
// paths wherever it runs, so scripts/test-harness-logic.mjs can feed it real
// shims on the Linux CI too.
export function npmShimTarget(
  text: string,
  shimDir: string,
  files: { exists: (file: string) => boolean; firstLine: (file: string) => string },
): { script: string } | { exe: string } | null {
  const inDir = (relative: string) => path.win32.resolve(shimDir, relative.replace(/^\\/, ""));
  const js = /"%(?:~dp0|dp0%)\\?([^"%]+\.(?:js|cjs|mjs))"/i.exec(text) ?? /"([^"]+\.(?:js|cjs|mjs))"/i.exec(text);
  if (js) {
    const script = inDir(js[1]);
    if (files.exists(script)) {
      return { script };
    }
  }
  // A node script without an extension: Grok Build's npm package points its
  // shim at bin\grok, which starts "#!/usr/bin/env node". Read for the
  // shebang, because the same shim also names "%dp0%\node.exe" and others
  // name programs of their own.
  for (const named of text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+)"/gi)) {
    if (path.win32.extname(named[1])) {
      continue;
    }
    const script = inDir(named[1]);
    if (files.exists(script) && /^#!.*\bnode\b/.test(files.firstLine(script))) {
      return { script };
    }
  }
  // A program of its own, never the node.exe an npm shim looks for beside
  // itself: that would run node with the program's arguments.
  for (const named of text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.exe)"/gi)) {
    const exe = inDir(named[1]);
    if (!/^node\.exe$/i.test(path.win32.basename(exe)) && files.exists(exe)) {
      return { exe };
    }
  }
  return null;
}

function firstLineOf(file: string): string {
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(200);
    const read = readSync(fd, head, 0, head.length, 0);
    return head.subarray(0, read).toString("utf8").split(/\r?\n/)[0];
  } finally {
    closeSync(fd);
  }
}

// A .cmd shim on Windows cannot be started without a shell (Node refuses with
// EINVAL), and a shell would re-parse every argument. npm's shims name the
// real script on their last line; running that script with node skips the
// shell entirely.
export function resolveWindowsShim(binary: string): { command: string; prefix: string[] } {
  if (!onWindows() || !/\.(cmd|bat)$/i.test(binary)) {
    return { command: binary, prefix: [] };
  }
  try {
    const target = npmShimTarget(readFileSync(binary, "utf8"), path.dirname(binary), {
      exists: (file) => existsSync(file) && statSync(file).isFile(),
      firstLine: firstLineOf,
    });
    if (target && "script" in target) {
      return { command: process.execPath, prefix: [target.script] };
    }
    if (target) {
      return { command: target.exe, prefix: [] };
    }
  } catch {
    // Fall through to the shim itself.
  }
  return { command: binary, prefix: [] };
}

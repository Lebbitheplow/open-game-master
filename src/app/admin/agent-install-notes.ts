import type { Translate } from "@/app/admin/model-blanks";

// What the agent program cards say about installing, one wording for Admin
// and the guided setup.

// Shown where a program is not found. People who use Codex, Claude Code or
// Grok Build in the vendor's desktop app take that for the program: the app
// keeps its own copy in a folder of its own, which no other program can run,
// so the card still reads "Not installed" and they cannot see why.
export function desktopAppNote(t: Translate, name: string): string {
  return t(
    "Have {name} in a desktop app? That copy doesn't count: Open Game Master runs the command-line program, installed with this command. It signs in with the same account.",
    { name },
  );
}

// Shown under the model pickers of an installed program. The program decides
// which models a sign-in is offered, and an older version is offered older
// ones: Codex 0.158 listed four models where 0.174, on the same sign-in,
// listed eight. Each install command fetches the newest version.
export function newerModelsNote(t: Translate, name: string): string {
  return t("A model missing from this list? Newer models come with a newer {name}: run its install command again to update it.", { name });
}

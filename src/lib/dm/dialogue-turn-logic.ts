// A turn that is only a question put to a companion, answered without the
// model's thinking (play-test 2026-12-19, Qwen3.6-35B on a home GPU).
//
// Thinking is asked on every call that may call a tool: without it the
// model narrates past its tools. A question to a companion ("Nim, wie geht
// es dir?") needs no tool, and the thought before its answer took 30–35 s
// of a 35 s reply (2,222 tokens thinking against 79 without). Such a turn's
// first call goes without it. Its fallbacks stand: a call that makes a tool
// call is followed by calls that think, and a deed its prose settles with
// no roll is sent back as on any turn.
//
// Read from the players' own lines, in any table language: every line asks
// something (a question mark), says little beside what it quotes, and one
// of them names a companion. Pure.

import { QUOTE } from "./quote-logic.ts";

const QUESTION = /[?？¿؟]/u;
// Words outside quotation marks a question to a companion runs to ("Kara
// dreht sich zu Nim um und fragt leise, ob ..."); more is a scene of its
// own, which thinks as before.
const MOST_WORDS = 24;

export function companionQuestionOnly(lines: readonly string[], companionNames: readonly string[]): boolean {
  // The whole name or any word of it ("Nim", "Ashveil" for Nim Ashveil).
  const names = companionNames.flatMap((name) => [name.trim(), ...name.trim().split(/\s+/)]).filter((name) => name.length >= 3);
  if (!lines.length || !names.length) {
    return false;
  }
  const asks = lines.every((line) => {
    const outside = line.replace(QUOTE, " ");
    return QUESTION.test(line) && outside.split(/\s+/).filter(Boolean).length <= MOST_WORDS;
  });
  const named = lines.some((line) => names.some((name) => new RegExp(`(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, "u").test(line)));
  return asks && named;
}

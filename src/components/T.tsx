"use client";

import { Fragment, type ReactNode } from "react";
import { useT } from "@/lib/locale";
import type { MessageKey } from "@/lib/messages-logic";

// One translated line as a node, for text inside a server component: the
// legal pages render on the server, where no hook can run, so their words
// arrive through this client leaf instead. A sentence with a link or a bold
// lead in it stays one line for the translator, the element standing in a
// {slot} the translation may move: "The {terms} cover..." can read with the
// link at the end in another language, where fragments around it could not.
export function T({
  k,
  vars,
  slots,
}: {
  k: MessageKey;
  vars?: Record<string, string | number>;
  slots?: Record<string, ReactNode>;
}) {
  const t = useT();
  const text = t(k, vars);
  if (!slots) return <>{text}</>;
  return (
    <>
      {text.split(/\{(\w+)\}/).map((part, index) =>
        index % 2 === 0 ? part : <Fragment key={index}>{slots[part] ?? `{${part}}`}</Fragment>,
      )}
    </>
  );
}

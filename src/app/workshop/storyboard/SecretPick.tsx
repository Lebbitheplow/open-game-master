"use client";

import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { Field } from "@/app/workshop/kit";
import { LINK_GLYPH } from "@/app/workshop/storyboard/beat-fields";
import type { Beat, BoardInventory, BoardNode } from "@/lib/workshop/board";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// "Use a secret from your world", on a "Something hidden" card: the card and
// a secret already written in WorldForge made one (src/lib/db/card-secrets.ts),
// so nobody writes it twice. Nothing at all while the world has no secrets.
//
// Picking fills the card with the secret's words at once, so what will be
// saved is what is on screen. Clearing a pick that was never saved puts the
// typed words back.

export function SecretPick({
  edit,
  onChange,
  secrets = [],
  others,
}: {
  edit: Beat;
  onChange: (beat: Beat) => void;
  secrets: BoardInventory["secrets"];
  others: BoardNode[];
}) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "cardSecrets");
  const [typed, setTyped] = useState<Pick<Beat, "id" | "title" | "body"> | null>(null);
  const picked = edit.links.secretId;
  // One card a secret on a board, so one another card uses is not offered.
  const taken = new Set(others.map((other) => other.links.secretId));
  const free = secrets.filter((secret) => secret.id === picked || !taken.has(secret.id));
  if (edit.kind !== "secret" || !offered || (!free.length && !picked)) return null;
  const missing = Boolean(picked) && !secrets.some((secret) => secret.id === picked);
  const own = typed?.id === edit.id ? typed : null;

  function pick(secretId: string) {
    const links = { ...edit.links };
    delete links.secretId;
    const secret = secrets.find((entry) => entry.id === secretId);
    if (secret) {
      if (!picked) setTyped({ id: edit.id, title: edit.title, body: edit.body });
      onChange({ ...edit, title: secret.name, body: secret.body, links: { ...links, secretId } });
    } else {
      setTyped(null);
      onChange({ ...edit, ...(own ? { title: own.title, body: own.body } : {}), links });
    }
  }

  return (
    <div className="reveal" data-testid="secret-pick">
      <Field label={t("Use a secret from your world")}>
        <Select
          label={t("Use a secret from your world")}
          value={picked ?? ""}
          onChange={pick}
          options={[
            { value: "", label: t("None: this card has its own words") },
            ...(picked && missing ? [{ value: picked, label: t("Missing: no longer in this workshop or its shared one"), disabled: true }] : []),
            ...free.map((secret) => ({
              value: secret.id,
              label: secret.name,
              icon: { kind: "glyph" as const, key: LINK_GLYPH.secretId },
              ...(secret.from ? { group: t("From {from}", { from: secret.from }) } : {}),
            })),
          ]}
        />
        {picked ? (
          <p key={missing ? "missing" : own ? "new" : "linked"} className={missing ? "reveal mt-1 text-[11px] text-amber-300/80" : "reveal mt-1 text-[11px] leading-snug text-stone-400"}>
            {missing
              ? t("The secret this card used is gone. The card keeps its words and clues.")
              : own
                ? t("Once saved, the card and the secret are one: the same words, the same clues. What the card said before stays in its earlier versions.")
                : t("This card and the secret in WorldForge are one. Change the words in either place and both say the same.")}
          </p>
        ) : null}
      </Field>
    </div>
  );
}

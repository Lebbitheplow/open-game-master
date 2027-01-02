"use client";

import { Check, Quote, Sparkles } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { ForgeInterview, NO_TALK, keepTalk, keptTalk, type Talk } from "./ForgeInterview";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { KitButton, PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { forgeReport, type ForgeApplied } from "@/lib/worldforge/forge";
import { FORGE_PARTS, type ForgeNoteRow, type ForgeRow } from "@/lib/worldforge/forge-reading";
import type { ForgeApi } from "./useForge";
import type { WorldApi, WorldState } from "./useWorld";
import { TypeChip, typeOf } from "./world-ui";
import { useT } from "@/lib/locale";

// A tick box on its own: for a finger, 40 px to press round it; for a mouse
// the label adds nothing to the row (display: contents).
const TICK = "contents pointer-coarse:flex pointer-coarse:size-10 pointer-coarse:shrink-0 pointer-coarse:items-center pointer-coarse:justify-center";

// The forge, after WorldForge's: paste notes (a session recap, a page of a
// setting, another tool's brainstorm) and the model lists what in them
// deserves an entry and how those things stand with each other. Nothing is
// written until the DM ticks what to keep, and the forge only adds: a name
// the world already has shows as there, never rewritten. Unticked names can
// be kept as names to write later. Links alone, between entries the world
// already has, can be kept too, and the report after says exactly what was
// and was not applied (audit WF-08): every entry, link and name left out,
// with why. Drafting a world from an idea is a different operation, in the
// Outline view (OutlineView.tsx); the forge keeps to what the notes say.
//
// There are two ways in. Notes, above, for a game master who has them. An
// interview (ForgeInterview.tsx) for one who has an idea and nothing
// written: the model asks, they answer, and the forge reads the talk into
// the same list to tick. A host older than the interview has only the notes.
//
// A long text is read a part at a time and the list grows as it goes
// (useForge.ts). What it says about an entry the world has is offered as a
// note, put after the entry's own words when ticked.
export function ForgeView({ api, forge: reader, world, onOpen }: { api: WorldApi; forge: ForgeApi; world: WorldState; onOpen: (ref: string) => void }) {
  const t = useT();
  const { doc, entities } = world;
  const interviews = hostOffers(useCapabilities(), "forgeInterview");
  // A talk kept from before opens the forge on it, so a game master who
  // looked something up in the wiki comes back to their interview.
  const [talk, setTalkState] = useState<Talk>(() => (typeof window === "undefined" ? NO_TALK : keptTalk(api.campaignId)));
  const [way, setWay] = useState<"notes" | "interview">(() => (talk.turns.length ? "interview" : "notes"));
  const interview = interviews && way === "interview";
  const setTalk = (next: Talk) => {
    setTalkState(next);
    keepTalk(api.campaignId, next);
  };
  const longer = hostOffers(useCapabilities(), "forgeReading");
  const { text, hint, list, reading, parts, left } = reader;
  const rows = list?.rows ?? null;
  const links = list?.links ?? [];
  const notes = list?.notes ?? [];
  const [keeping, setKeeping] = useState(false);
  const busy = keeping || reading !== null;
  const [stubTheRest, setStubTheRest] = useState(true);
  const [report, setReport] = useState<ReturnType<typeof forgeReport> | null>(null);
  const nameOf = (key: string) => rows?.find((row) => row.key === key)?.name ?? entities.find((entity) => entity.ref === key)?.name ?? key;

  async function forge() {
    setReport(null);
    await reader.forge(interview ? talk : undefined);
  }

  async function keep() {
    if (!rows) return;
    const chosen = rows.filter((row) => row.keep && !row.existing);
    setKeeping(true);
    // Every ticked link goes, with the names on screen: one whose end was
    // not kept is reported as left out, not dropped without a word.
    const result = await api.ai("apply", {
      entities: chosen,
      links: links.filter((link) => link.keep).map((link) => ({ ...link, fromName: nameOf(link.from), toName: nameOf(link.to) })),
      stubs: stubTheRest ? rows.filter((row) => !row.keep && !row.existing).map((row) => row.name) : [],
      notes: notes.filter((note) => note.keep && note.text.trim()),
    });
    setKeeping(false);
    if (!result) return;
    setReport(forgeReport(result as unknown as ForgeApplied));
    // What was forged is done with: the notes read so far, or the talk.
    if (reader.forgedFrom === "interview") setTalk(NO_TALK);
    reader.done();
  }

  const set = (at: number, patch: Partial<ForgeRow>) => reader.setList((current) => current && { ...current, rows: current.rows.map((row, index) => (index === at ? { ...row, ...patch } : row)) });
  const setNote = (at: number, patch: Partial<ForgeNoteRow>) => reader.setList((current) => current && { ...current, notes: current.notes.map((note, index) => (index === at ? { ...note, ...patch } : note)) });

  return (
    <div className="flex flex-col gap-3" data-testid="forge">
      {interviews ? (
        <SegmentedControl
          size="sm"
          className="self-start"
          optionClassName="h-10 sm:h-7"
          label={t("How to tell the forge about the world")}
          value={way}
          onChange={setWay}
          options={[
            { value: "notes", label: t("Paste notes") },
            { value: "interview", label: t("Be interviewed") },
          ]}
        />
      ) : null}
      <p className="text-sm text-stone-400">
        {interview
          ? t("No notes yet? The forge asks you about the world one question at a time. When you have said enough, it lists what deserves an entry and you choose what to keep.")
          : t("Paste notes about the world and the forge lists what deserves an entry, and how those things stand with each other. You choose what to keep.")}
      </p>
      {interview ? (
        <ForgeInterview api={api} talk={talk} onTalk={setTalk} busy={busy} onForge={forge} />
      ) : (
        <>
          <textarea className={cn(ui.input, "min-h-36")} placeholder={t("The warden Ivo keeps the sea wall at Gullhaven. Nobody knows he sold the sluice codes to the Grey Lantern smugglers...")} aria-label={t("Notes to forge")} maxLength={longer ? undefined : 20_000} readOnly={reading !== null} value={text} onChange={(event) => reader.setText(event.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <input className={cn(ui.input, "pk-tap max-w-md flex-1 text-xs")} placeholder={t("Steer it (optional): only the people, say")} aria-label={t("Steer the forge")} maxLength={300} value={hint} onChange={(event) => reader.setHint(event.target.value)} />
            <KitButton tone="primary" busy={reading !== null} disabled={busy || !text.trim() || (left > 0 && reader.full)} onClick={forge} data-tour="world-forge">
              {reading ? null : <Sparkles className="size-3.5" />} {left > 0 && !reading ? t("Read the rest") : t("Forge")}
            </KitButton>
          </div>
          {parts.length > 1 && !reading && !left && !rows ? (
            <p className="text-xs text-stone-400" data-testid="forge-length">
              {parts.length > FORGE_PARTS
                ? t("A long text: the forge reads it in {count} parts, up to {most} at a time. What it has not read stays here for the next press.", { count: parts.length, most: FORGE_PARTS })
                : t("A long text: the forge reads it in {count} parts, one after another, and the list grows as it goes.", { count: parts.length })}
            </p>
          ) : null}
        </>
      )}
      {reading && reading.parts > 1 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-stone-700/70 px-3 py-2" data-testid="forge-reading">
          <p className="min-w-0 flex-1 text-xs text-stone-300" role="status">
            {reader.stopping
              ? t("Stopping after part {part} of {count}.", { part: reading.part, count: reading.parts })
              : t("Reading part {part} of {count}. It goes on while you look at the rest of the world.", { part: reading.part, count: reading.parts })}
          </p>
          <KitButton tone="small" disabled={reader.stopping} onClick={reader.stop}>{t("Stop here")}</KitButton>
        </div>
      ) : null}
      {api.error ? <PanelError>{api.error}</PanelError> : null}
      {reader.nothing ? <p className="text-sm text-stone-400" role="status">{t("The forge found nothing in it to make an entry of.")}</p> : null}
      {left > 0 && !reading && !interview ? (
        <p className="text-xs text-amber-200" role="status" data-testid="forge-left">
          {reader.full
            ? t("Read {part} of {count} parts, and the list is long enough to go through. Add what you want to keep, then forge the rest: it stays in the box.", { part: parts.length - left, count: parts.length })
            : t("Read {part} of {count} parts. Read the rest now, or add what you want to keep first: the rest stays in the box.", { part: parts.length - left, count: parts.length })}
        </p>
      ) : null}
      {report ? (
        <div className={cn("motion-pop flex flex-col gap-0.5 rounded-lg border px-3 py-2 text-xs text-stone-200", report.partial ? "border-amber-600/50 bg-amber-900/15" : "border-emerald-700/40 bg-emerald-900/15")} role="status" data-testid="forge-report">
          {report.lines.map((line, at) => (
            <p key={at} className={line.left ? "text-amber-200" : undefined}>{line.text}</p>
          ))}
        </div>
      ) : null}

      {rows ? (
        <section className="flex flex-col gap-2 animate-fade-up" aria-label="What the forge found">
          {/* The list is changed by one hand at a time: the author's once the reading is done. */}
          <fieldset disabled={reading !== null} className="flex min-w-0 flex-col gap-2">
          <h3 className="eyebrow text-[10px] text-amber-400/80">Found {rows.length}: tick what to keep</h3>
          <ul className="flex flex-col gap-1.5">
            {rows.map((row, index) => (
              <li key={row.key} className={cn("panel wf-rise flex flex-col gap-1.5 rounded-lg p-2.5", !row.keep && "opacity-60")} style={{ "--i": index } as React.CSSProperties}>
                <div className="flex flex-wrap items-center gap-2">
                  <label className={cn(TICK, "pointer-coarse:-ml-2.5")}>
                    <input type="checkbox" className="accent-amber-400" aria-label={`Keep ${row.name}`} checked={row.keep} disabled={Boolean(row.existing)} onChange={(event) => set(index, { keep: event.target.checked })} />
                  </label>
                  <input className={cn(ui.input, "pk-tap w-48 py-1 text-sm")} aria-label="Name" maxLength={80} value={row.name} disabled={Boolean(row.existing)} onChange={(event) => set(index, { name: event.target.value })} />
                  {row.existing ? (
                    <button type="button" onClick={() => onOpen(row.existing)} className="pk-chip text-[11px] text-stone-400 pointer-coarse:min-h-10">already in the world</button>
                  ) : (
                    <div className="w-44">
                      <Select label="Type" size="sm" value={row.typeId} onChange={(typeId) => set(index, { typeId })} options={doc.types.map((type) => ({ value: type.id, label: type.name }))} />
                    </div>
                  )}
                  {row.existing ? <TypeChip type={typeOf(doc, entities.find((entity) => entity.ref === row.existing)!)} /> : null}
                </div>
                {!row.existing ? (
                  <textarea className={cn(ui.input, "min-h-12 text-xs")} aria-label={`${row.name}, summary`} maxLength={2_000} value={row.summary} onChange={(event) => set(index, { summary: event.target.value })} />
                ) : null}
                {row.hiddenTruth && !row.existing ? <p className="text-xs text-red-300">Hidden truth: {row.hiddenTruth}</p> : null}
                {row.quote && !row.existing ? <Said line={row.quote} /> : null}
              </li>
            ))}
          </ul>
          {links.length ? (
            <>
              <h3 className="eyebrow mt-1 text-[10px] text-amber-400/80">Links</h3>
              <ul className="flex flex-col gap-1">
                {links.map((link, index) => (
                  <li key={`${link.from}-${link.to}-${link.label}`} className="wf-rise flex items-center gap-2 text-sm text-stone-300" style={{ "--i": index } as React.CSSProperties}>
                    <label className={TICK}>
                      <input type="checkbox" className="accent-amber-400" aria-label={`Keep ${nameOf(link.from)} ${link.label} ${nameOf(link.to)}`} checked={link.keep} onChange={(event) => reader.setList((current) => current && { ...current, links: current.links.map((entry, at) => (at === index ? { ...entry, keep: event.target.checked } : entry)) })} />
                    </label>
                    {nameOf(link.from)} <span className="text-stone-500">{link.label}</span> {nameOf(link.to)}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {notes.length ? (
            <section className="flex flex-col gap-1.5" aria-label={t("More about what the world has")}>
              <h3 className="eyebrow mt-1 text-[10px] text-amber-400/80">{t("More about what the world has")}</h3>
              <p className="text-xs text-stone-400">{t("Each goes after what its entry already says. Nothing written there is replaced.")}</p>
              <ul className="flex flex-col gap-1.5">
                {notes.map((note, index) => (
                  <li key={index} className={cn("panel wf-rise flex flex-col gap-1.5 rounded-lg p-2.5", !note.keep && "opacity-60")} style={{ "--i": index } as React.CSSProperties} data-testid="forge-note">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className={cn(TICK, "pointer-coarse:-ml-2.5")}>
                        <input type="checkbox" className="accent-amber-400" aria-label={t("Keep the note on {name}", { name: note.name })} checked={note.keep} onChange={(event) => setNote(index, { keep: event.target.checked })} />
                      </label>
                      <button type="button" onClick={() => onOpen(note.ref)} className="pk-chip pk-tap text-xs text-stone-200">{note.name}</button>
                      {note.secret ? <span className="text-xs text-red-300">{t("Goes to its hidden truth")}</span> : null}
                    </div>
                    <textarea className={cn(ui.input, "min-h-12 text-xs")} aria-label={t("The note on {name}", { name: note.name })} maxLength={600} value={note.text} onChange={(event) => setNote(index, { text: event.target.value })} />
                    <Said line={note.quote} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <label className="flex items-center gap-2 text-xs text-stone-400 pointer-coarse:min-h-10">
            <input type="checkbox" className="accent-amber-400" checked={stubTheRest} onChange={(event) => setStubTheRest(event.target.checked)} />
            Keep the unticked names in To write
          </label>
          <div className="flex justify-end gap-2">
            <KitButton tone="small" onClick={reader.drop}>Throw it away</KitButton>
            <KitButton tone="primary" busy={keeping} disabled={busy || !(rows.some((row) => row.keep && !row.existing) || links.some((link) => link.keep) || notes.some((note) => note.keep && note.text.trim()))} onClick={keep}>
              {keeping ? null : <Check className="size-3.5" />} Add the ticked
            </KitButton>
          </div>
          </fieldset>
        </section>
      ) : null}
    </div>
  );
}

// The line of the author's own text a row came from.
function Said({ line }: { line: string }) {
  return (
    <blockquote className="flex items-start gap-1.5 border-l-2 border-stone-700 pl-2 text-xs italic text-stone-400" data-testid="forge-quote">
      <Quote className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{line}</span>
    </blockquote>
  );
}

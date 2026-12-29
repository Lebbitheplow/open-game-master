"use client";

import { Check, Loader2, RefreshCw, ShieldCheck, ShieldHalf, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { shellHost } from "@/lib/shell-host";
import { ui } from "@/lib/ui";
import { PageSection } from "@/components/PageShell";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { Switch } from "@/components/ui/Switch";
import { CopyLine } from "@/components/CopyLine";
import { Field, SelectField } from "@/app/admin/AdminSettingsFields";
import { useT, useTp } from "@/lib/locale";
import type { MessageKey } from "@/lib/messages-logic";
import { blanks } from "@/app/admin/model-blanks";
import { desktopAppNote, newerModelsNote } from "@/app/admin/agent-install-notes";
import type { AdminConfigDraftPatch } from "@/app/admin/merge-config-draft";
import { HarnessTestPanel } from "@/app/admin/HarnessTestPanel";
import { SpeedField } from "@/app/admin/SpeedField";
import { agentSpeedEligibility } from "@/lib/speed-tier";
import type { SpeedChannel, SpeedNote } from "@/lib/speed-status";
import { effortChoices, utilityEffortChoices, withOfferedEffort } from "@/lib/harness/effort-choices";
import type { HarnessConfig, HarnessId, HarnessStatus } from "@/lib/harness/types";
import { useRecheckOnReturn } from "@/app/admin/recheck-on-return";
import { LoadingBlock } from "@/components/PageSkeleton";

type Payload = {
  statuses: HarnessStatus[];
  config: HarnessConfig;
  usage: { utilization: number; resetsAt?: number; window?: string } | null;
  activeSessions: number;
  recent: Array<{ tool: string; ok: boolean; ms: number; createdAt: string; campaignId: string | null }>;
};

const MARKS: Record<HarnessId, string> = { claude: "CC", codex: "Cx", opencode: "oc", grok: "Gk", pi: "π", antigravity: "Ag" };

// The efforts the chosen models offer (src/lib/harness/effort-choices.ts). A
// saved effort they do not list, after the program's list changed, stays
// shown with the reason it runs at the model's own default.
function EffortField({
  status,
  draft,
  onChange,
}: {
  status: HarnessStatus;
  draft: HarnessConfig;
  onChange: (effort: HarnessConfig["effort"]) => void;
}) {
  const t = useT();
  const offered = effortChoices(status, draft);
  const stale = !offered.includes(draft.effort);
  return (
    <SelectField
      label={t("Effort")}
      hint={stale ? t("The chosen models have no {effort} setting and run at their own default.", { effort: draft.effort, context: "admin.harness.effort.staleNamed" }) : undefined}
      value={draft.effort}
      onChange={onChange}
      options={(stale ? [...offered, draft.effort] : offered).map((effort) => ({
        value: effort,
        label: effort ? effort[0].toUpperCase() + effort.slice(1) : t("The program's own default"),
      }))}
    />
  );
}

// The bookkeeping model's effort: its own list, blank following the story's.
function UtilityEffortField({
  status,
  draft,
  onChange,
}: {
  status: HarnessStatus;
  draft: HarnessConfig;
  onChange: (effort: HarnessConfig["utilityEffort"]) => void;
}) {
  const t = useT();
  const offered = utilityEffortChoices(status, draft);
  const stale = !offered.includes(draft.utilityEffort);
  return (
    <SelectField
      label={t("Bookkeeping effort")}
      hint={stale ? t("The bookkeeping model has no {effort} setting and runs at its own default.", { effort: draft.utilityEffort, context: "admin.harness.utilityEffort.staleNamed" }) : t("Summaries, the reader and Ask rarely need the story's reasoning; a lighter effort answers sooner.")}
      value={draft.utilityEffort}
      onChange={onChange}
      options={(stale ? [...offered, draft.utilityEffort] : offered).map((effort) => ({
        value: effort,
        label: effort ? effort[0].toUpperCase() + effort.slice(1) : t("The same as the story"),
      }))}
    />
  );
}

// The status pill's word, keyed by the machine state the status carries;
// its tone travels with the same branches.
const STATUS_KEYS: Record<string, MessageKey> = {
  notAvailable: "Not available here",
  notInstalled: "Not installed",
  signIn: "Sign in needed",
  installed: "Installed",
  ready: "Ready",
};

function statusKey(status: HarnessStatus): MessageKey {
  if (status.availability !== "ok") return STATUS_KEYS.notAvailable;
  if (!status.installed) return STATUS_KEYS.notInstalled;
  if (status.auth.state === "signed-out") return STATUS_KEYS.signIn;
  if (status.auth.state === "unknown") return STATUS_KEYS.installed;
  return STATUS_KEYS.ready;
}

function statusTone(status: HarnessStatus): "ready" | "warn" | "off" {
  if (status.availability !== "ok") return "off";
  if (!status.installed) return "off";
  if (status.auth.state === "signed-out" || status.auth.state === "unknown") return "warn";
  return "ready";
}

// The admin's agent program (docs/archive/harness-mcp-plan.md 6): a card per program
// this server knows how to run, each saying whether it is installed, signed
// in and locked down, then the models and limits for the chosen one. Saved on
// its own, so choosing a program never rides along with an unrelated edit.
export function AdminHarnessSection({
  textProvider,
  imagesBackend = "",
  onConfig,
  speedNotes = {},
}: {
  textProvider: string;
  // The server's default picture backend, to say whether the tables already
  // paint with the agent.
  imagesBackend?: string;
  onConfig: (patch: AdminConfigDraftPatch) => void;
  // What the last Fast calls ran at (issue 255).
  speedNotes?: Partial<Record<SpeedChannel, SpeedNote>>;
}) {
  const t = useT();
  const tp = useTp();
  const BLANK = blanks(t);
  const [data, setData] = useState<Payload | null>(null);
  const [draft, setDraft] = useState<HarnessConfig | null>(null);
  // null follows the saved default provider; a flip is held until saved.
  const [defaultOverride, setDefaultOverride] = useState<boolean | null>(null);
  const useAsDefault = defaultOverride ?? textProvider === "harness";
  const [refreshing, setRefreshing] = useState(false);
  // A program that cannot play the full rules (HarnessStatus.reducedTools)
  // is left off the list until the admin asks to add it.
  const [addReduced, setAddReduced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const phone = shellHost()?.platform === "android";

  const load = useCallback(
    (refresh = false) =>
      fetch(`/api/admin/harness?${refresh ? "refresh=1&" : ""}${phone ? "platform=android" : ""}`)
        .then((response) => (response.ok ? (response.json() as Promise<Payload>) : null))
        .then((payload) => {
          if (payload) {
            setData(payload);
            setDraft((current) => current ?? payload.config);
          }
        })
        .catch(() => undefined),
    [phone],
  );

  useEffect(() => {
    let live = true;
    fetch(`/api/admin/harness${phone ? "?platform=android" : ""}`)
      .then((response) => (response.ok ? (response.json() as Promise<Payload>) : null))
      .then((payload) => {
        if (live && payload) {
          setData(payload);
          setDraft((current) => current ?? payload.config);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [phone]);

  // The server asks the saved program again on every load.
  useRecheckOnReturn(useCallback(() => void load(false), [load]));

  if (!data || !draft) {
    return (
      <PageSection id="admin-harness" heading={t("Agent program")} glyph="ui-agent">
        <LoadingBlock className="h-28 rounded-xl" label={t("Looking for agent programs")} />
      </PageSection>
    );
  }

  const chosen = data.statuses.find((status) => status.id === draft.id) ?? null;
  // imagesVerifiedAt is the server's own mark (a test picture sets it), never
  // an edit: comparing it made a passing picture test read as unsaved
  // changes and grey out "Test the table".
  const comparable = ({ imagesVerifiedAt: _verified, ...rest }: HarnessConfig) => {
    void _verified;
    return JSON.stringify(rest);
  };
  const dirty = comparable(draft) !== comparable(data.config) || useAsDefault !== (textProvider === "harness");
  const savedChoice = Boolean(data.config.id) && data.config.id === draft.id && !dirty;
  const everywhereUnavailable = data.statuses.every((status) => status.availability !== "ok");

  async function refresh() {
    setRefreshing(true);
    try {
      await load(true);
    } finally {
      setRefreshing(false);
    }
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const { imagesVerifiedAt: _verified, ...harness } = draft;
      void _verified;
      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          harness,
          ...(useAsDefault
            ? { text: { provider: "harness" } }
            : textProvider === "harness"
              ? { text: { provider: "" } }
              : {}),
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        setError(body?.error ?? t("Could not save."));
        return;
      }
      // Only what this save changed goes into the panel's draft (PR 221):
      // the harness block and the storyteller choice, as the server now holds
      // them. Unsaved edits in the other sections stay as typed.
      onConfig({ harness: body.config.harness, text: { provider: body.config.text.provider } });
      setData((current) => (current ? { ...current, config: body.config.harness } : current));
      setDraft(body.config.harness);
      setDefaultOverride(null);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
      void load();
    } finally {
      setSaving(false);
    }
  }

  // The test's "Paint the tables' pictures with it" changed the saved
  // settings on the server: both this section's draft and the panel's copy
  // take them up, or the next save here or there would switch it back off.
  async function adopted() {
    const settings = await fetch("/api/admin/settings")
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
    if (settings?.config) {
      onConfig({
        harness: { images: settings.config.harness.images },
        images: { defaultBackend: settings.config.images.defaultBackend },
      });
      setDraft(settings.config.harness as HarnessConfig);
      setData((current) => (current ? { ...current, config: settings.config.harness } : current));
    }
    void load(true);
  }

  const models = chosen?.models ?? [];
  const usage = data.usage;
  // Programs that cannot play the full rules stay off the list unless one
  // is already chosen or the admin adds them on purpose: Open Game Master
  // does not support, test or recommend them.
  const listed = data.statuses.filter((status) => !status.reducedTools || addReduced || status.id === draft.id || status.id === data.config.id);
  const unlisted = data.statuses.filter((status) => !listed.includes(status));

  return (
    <PageSection id="admin-harness" heading={t("Agent program")} glyph="ui-agent">
      <p className="mb-3 text-xs text-stone-500">
        {t("Let an agent you already have, Claude Code, Codex, opencode, Grok Build or Pi, narrate the tables on its own sign-in. It is started with none of its own tools: the only thing it can touch is the table's rules engine, turn by turn, under the same rules and caps as the built-in storyteller. Open Game Master never asks for or stores its password or key.")}
      </p>
      {everywhereUnavailable ? (
        <p className="reveal mb-3 rounded-lg border border-amber-700/40 bg-amber-950/30 p-3 text-xs text-amber-200">
          {data.statuses[0]?.message}
        </p>
      ) : null}

      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-stone-400">{t("Choose the program")}</span>
        <button type="button" onClick={refresh} disabled={refreshing} className={ui.btnSmall} aria-busy={refreshing}>
          <RefreshCw className={refreshing ? "size-3.5 animate-spin" : "size-3.5"} /> {t("Check again")}
        </button>
      </div>
      <div role="radiogroup" aria-label={t("Agent program")} className="hx-cards stagger">
        {listed.map((status) => {
          const pill = statusTone(status);
          const pillText = t(statusKey(status));
          const picked = draft.id === status.id;
          return (
            <button
              key={status.id}
              type="button"
              role="radio"
              aria-checked={picked}
              data-unavailable={status.availability !== "ok" || !status.installed}
              className="hx-card"
              onClick={() => setDraft({ ...draft, id: picked ? "" : status.id, model: picked ? draft.model : "", utilityModel: picked ? draft.utilityModel : "" })}
            >
              <span className="flex items-center gap-2.5">
                <span className="hx-mark" aria-hidden="true">
                  {MARKS[status.id]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-stone-100">{status.label}</span>
                  <span className="block truncate text-[11px] text-stone-500">
                    {status.version ? `v${status.version}` : status.installed ? t("installed") : t("—")}
                    {status.auth.plan ? ` · ${status.auth.plan}` : ""}
                  </span>
                </span>
              </span>
              <span key={pillText} className="hx-pill reveal-pop self-start" data-tone={pill}>
                {pillText}
              </span>
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                <span className="hx-chip">
                  {status.lockdown === "removed" ? <ShieldCheck className="size-3.5" /> : <ShieldHalf className="size-3.5" />}
                  {status.lockdown === "removed" ? t("Own tools removed") : t("Own tools boxed in")}
                  {status.lockdownProven ? "" : t(" (untested)")}
                </span>
                <span className="hx-chip">
                  {status.nativeImages === "no" ? t("No pictures") : status.nativeImages === "verified" ? t("Paints (checked)") : t("Paints (untested)")}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {unlisted.length ? (
        <p className="mt-2 text-xs leading-5 text-stone-500">
          {tp(
            "{names} cannot play the full rules, so it is left off the list. ",
            "{names} cannot play the full rules, so they are left off the list. ",
            { count: unlisted.length, names: unlisted.map((status) => status.label).join(", ") },
          )}
          <button type="button" className={ui.btnSmall} onClick={() => setAddReduced(true)}>
            {t("Add it anyway", { context: "admin.harness.addReduced" })}
          </button>
        </p>
      ) : null}

      {chosen ? (
        <div key={chosen.id} className="reveal-height mt-4">
          <div className="space-y-3">
            {chosen.reducedTools ? (
              <p role="alert" className="flex gap-2 rounded-lg border border-amber-700/40 bg-amber-950/30 p-3 text-xs leading-5 text-amber-200">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {t("{name} cannot play the full rules: it holds fewer tools than the table's full set, so it plays on a reduced tool set and rules. Open Game Master does not support or test this, and fights and other rules may not run properly. For real play, choose another program.", { name: chosen.label })}
                </span>
              </p>
            ) : null}
            {chosen.message ? <p className="text-xs text-amber-300/90">{chosen.message}</p> : null}
            {chosen.availability === "ok" && !chosen.installed ? (
              <>
                <Field label={t("Install it on this machine, then check again")} hint={desktopAppNote(t, chosen.label)}>
                  <CopyLine text={chosen.installHint ?? ""} label={t("install command")} />
                </Field>
                <Field label={t("Then sign it in on this machine")}>
                  <CopyLine text={chosen.signInHint ?? ""} label={t("sign-in command")} />
                </Field>
              </>
            ) : null}
            {chosen.installed && chosen.auth.state === "signed-out" ? (
              <Field label={t("Sign it in on this machine, then check again")}>
                <CopyLine text={chosen.signInHint ?? ""} label={t("sign-in command")} />
              </Field>
            ) : null}
            {chosen.installed ? (
              <p className="text-xs text-stone-500">
                {chosen.path}
                {chosen.auth.account ? t(" · signed in as {account}", { account: chosen.auth.account }) : ""}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                label={t("Story model")}
                value={draft.model}
                onChange={(model) => setDraft(withOfferedEffort(chosen, { ...draft, model }))}
                options={[
                  { value: "", label: BLANK.programDefault },
                  ...models.map((model) => ({ value: model.id, label: model.deprecated ? `${model.label}${t(" (deprecated)")}` : model.label })),
                  ...(draft.model && !models.some((model) => model.id === draft.model)
                    ? [{ value: draft.model, label: draft.model }]
                    : []),
                ]}
              />
              <SelectField
                label={t("Bookkeeping model")}
                hint={t("Summaries, compaction and Ask. A cheaper model does these well.")}
                value={draft.utilityModel}
                onChange={(utilityModel) => setDraft(withOfferedEffort(chosen, { ...draft, utilityModel }))}
                options={[
                  { value: "", label: BLANK.utility },
                  ...[...models].sort((a, b) => Number(Boolean(b.cheap)) - Number(Boolean(a.cheap))).map((model) => ({
                    value: model.id,
                    label: `${model.cheap ? `${model.label}${t(" (light)")}` : model.label}${model.deprecated ? t(" (deprecated)") : ""}`,
                  })),
                  ...(draft.utilityModel && !models.some((model) => model.id === draft.utilityModel)
                    ? [{ value: draft.utilityModel, label: draft.utilityModel }]
                    : []),
                ]}
              />
              {chosen.id === "claude" || chosen.id === "codex" ? (
                <>
                  <SpeedField
                    label={t("Story speed")}
                    value={draft.speed}
                    onChange={(speed) => setDraft({ ...draft, speed })}
                    eligibility={agentSpeedEligibility(t, { harnessId: chosen.id, model: draft.model, models })}
                    note={speedNotes["agent-story"]}
                  />
                  <SpeedField
                    label={t("Bookkeeping speed")}
                    value={draft.utilitySpeed}
                    onChange={(utilitySpeed) => setDraft({ ...draft, utilitySpeed })}
                    eligibility={agentSpeedEligibility(t, { harnessId: chosen.id, model: draft.utilityModel || draft.model, models })}
                    note={speedNotes["agent-utility"]}
                  />
                </>
              ) : null}
              {chosen.id === "claude" || chosen.id === "codex" || chosen.id === "opencode" || chosen.id === "pi" || chosen.id === "antigravity" ? (
                <>
                  <EffortField status={chosen} draft={draft} onChange={(effort) => setDraft({ ...draft, effort })} />
                  <UtilityEffortField status={chosen} draft={draft} onChange={(utilityEffort) => setDraft({ ...draft, utilityEffort })} />
                </>
              ) : null}
              <SelectField
                label={t("Who may use it")}
                value={draft.campaigns}
                onChange={(campaigns) => setDraft({ ...draft, campaigns })}
                options={[
                  { value: "all" as const, label: t("Every campaign on this server") },
                  { value: "admins" as const, label: t("Only campaigns an administrator leads") },
                ]}
              />
              <Field group label={t("Tables at once")} hint={t("Turns that run side by side; others wait their turn.")}>
                <NumberStepper
                  label={t("Tables at once")}
                  min={1}
                  max={8}
                  step={1}
                  value={draft.maxConcurrent}
                  onChange={(next) => setDraft({ ...draft, maxConcurrent: Math.min(8, Math.max(1, Math.round(Number(next)) || 1)) })}
                />
              </Field>
              <Field group label={t("Longest turn (seconds)")} hint={t("A turn that runs longer stops and can be retried.")}>
                <NumberStepper
                  label={t("Longest turn")}
                  min={60}
                  max={900}
                  step={30}
                  suffix={t("s")}
                  value={draft.turnTimeoutSec}
                  onChange={(next) =>
                    setDraft({ ...draft, turnTimeoutSec: Math.min(900, Math.max(60, Math.round(Number(next)) || 240)) })
                  }
                />
              </Field>
            </div>
            {chosen.installed && models.length > 0 && chosen.installHint ? (
              <Field label={t("Update {name}", { name: chosen.label })} hint={newerModelsNote(t, chosen.label)}>
                <CopyLine text={chosen.installHint} label={t("install command")} />
              </Field>
            ) : null}
            {chosen.nativeImages !== "no" ? (
              <label className="flex items-center gap-3 text-sm text-stone-300">
                <Switch
                  label={t("Let it paint for the tables")}
                  on={draft.images === "native"}
                  disabled={chosen.nativeImages !== "verified"}
                  onChange={(on) => setDraft({ ...draft, images: on ? "native" : "off" })}
                />
                <span>
                  {t("Let it paint for the tables")}
                  <span className="block text-xs text-stone-500">
                    {chosen.nativeImages === "verified"
                      ? t("Tables can choose it as their image backend.")
                      : t("Available once a test picture below comes back.")}
                  </span>
                </span>
              </label>
            ) : null}
            <Field label={t("Path to the program (advanced)")} hint={t("Blank finds it on its own, even when the server was started without your shell's PATH.")}>
              <input
                className={ui.input}
                value={draft.binaryPath}
                onChange={(event) => setDraft({ ...draft, binaryPath: event.target.value })}
                placeholder={chosen.path ?? ""}
              />
            </Field>
            <label className="flex items-center gap-3 text-sm text-stone-300">
              <Switch label={t("Narrate new campaigns with it")} on={useAsDefault} onChange={setDefaultOverride} />
              <span>
                {t("Narrate new campaigns with it")}
                <span className="block text-xs text-stone-500">
                  {t("Existing campaigns keep their storyteller; switch one in its Settings tab, under Story AI.")}
                </span>
              </span>
            </label>
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={ui.btnPrimary} onClick={save} disabled={saving || !dirty} aria-busy={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null} {t("Save agent settings")}
        </button>
        {saved ? (
          <span role="status" className="inline-flex items-center gap-1 text-sm text-emerald-400">
            <Check className="tick-in size-4" /> {t("Saved", { context: "admin.harness.savedToast" })}
          </span>
        ) : null}
        {error ? (
          <span role="alert" className="motion-shake text-sm text-red-400">
            {error}
          </span>
        ) : null}
      </div>

      {chosen && data.config.id === chosen.id ? (
        <HarnessTestPanel
          saved={savedChoice}
          paints={chosen.nativeImages !== "no"}
          picturesVerified={Boolean(data.config.imagesVerifiedAt)}
          picturesForTables={data.config.images === "native" && imagesBackend === "harness"}
          onVerified={() => void load(true)}
          onAdopted={() => void adopted()}
        />
      ) : null}

      {usage ? (
        <div className="mt-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-400">
            <span>{t("Plan used{window}", { window: usage.window ? ` (${usage.window.replace(/_/g, " ")})` : "" })}</span>
            <span key={Math.round(usage.utilization * 100)} className="count-pop">
              {Math.round(usage.utilization * 100)}%
            </span>
          </div>
          <div className="hx-meter" data-high={usage.utilization >= 0.85}>
            <span className="bar-ease" style={{ width: `${Math.min(100, Math.round(usage.utilization * 100))}%` }} />
          </div>
        </div>
      ) : null}
      {data.activeSessions > 0 ? (
        <p className="mt-2 text-xs text-stone-500">
          <span className="breathe">{tp("Narrating 1 table now.", "Narrating {count} tables now.", { count: data.activeSessions })}</span>
        </p>
      ) : null}
    </PageSection>
  );
}

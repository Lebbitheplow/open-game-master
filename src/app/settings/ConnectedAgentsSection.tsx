"use client";
import type { Locale } from "../../lib/i18n/translate.ts";

import { LoadFailed } from "@/app/campaigns/[campaignId]/PanelKit";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { Link2, Loader2, Plug, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ui } from "@/lib/ui";
import { localeTag } from "@/lib/messages-logic";
import { useLocale, useT } from "@/lib/locale";
import { EmptyState } from "@/components/EmptyState";
import { PageSection } from "@/components/PageShell";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { AgentConnectLines } from "@/components/AgentConnectLines";
import { AssistantLink } from "@/components/AssistantLink";
import { PlayerReceiverSetup, type ReceiverInfo } from "@/app/settings/PlayerReceiverSetup";
import { PlayerPollLinkSetup } from "@/app/settings/PlayerPollLinkSetup";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { stopWordsForPlayer, type StopReason } from "@/lib/agents/webhook-seat-logic";
import { pluralOf } from "@/lib/messages-logic";
import { LoadingBlock } from "@/components/PageSkeleton";

type Grant = {
  id: string;
  name: string;
  scopes: string[];
  campaignId: string | null;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
};

type Campaign = { id: string; title: string };

// The labels live in the dictionaries under `agents.scope.<id>.*`, so the
// setup wizard's agent step and this page say the same words in any language.
export const AGENT_SCOPE_IDS = ["read", "play", "characters", "campaigns", "dm"] as const;
export type AgentScopeId = (typeof AGENT_SCOPE_IDS)[number];
export const AGENT_SCOPE_CHOICES: ReadonlyArray<{ id: AgentScopeId }> = AGENT_SCOPE_IDS.map((id) => ({ id }));

// What a connection's receiver or poll link wakes, and one that stopped on
// its own and why (issue 654). From hosts that send `agentLinks`.
type AgentLink = { id: string; grantId: string; campaignId: string; delivery: "poll" | "push"; characterName: string; pending: number; failed: number };
type StoppedLink = { grantId: string; campaignId: string; delivery: "poll" | "push"; reason: StopReason; stoppedAt: string; characterName: string };

// The link's line lives in the dictionaries (agents.link.*); like the pure
// sentence builders elsewhere, the reading takes the translator from the
// component that draws it.
function linkLine(t: (key: string, vars?: Record<string, string | number>) => string, link: AgentLink): string {
  const tp = pluralOf(t);
  const what = link.delivery === "poll" ? t("Poll link") : t("Receiver");
  const trouble = link.failed > 0
    ? tp(" · {count} wake-up could not be delivered", " · {count} wake-ups could not be delivered", { count: link.failed })
    : link.pending > 0 ? t(" · {count} waiting to be delivered", { count: link.pending }) : "";
  return `${what}: ${t("wakes the agent for {name}", { name: link.characterName })}${trouble}`;
}

export function agentScopeLabel(t: (key: string) => string, id: AgentScopeId): string {
  return ({ "read": t("Read"), "play": t("Play"), "characters": t("Characters"), "campaigns": t("Campaigns"), "dm": t("Game Master") } as Record<string, string>)[id] ?? String(id);
}
export function agentScopeHint(t: (key: string) => string, id: AgentScopeId): string {
  return ({ "read": t("Your campaigns, characters, quests and lore, as you see them."), "play": t("Act, speak and roll at a table as your character."), "characters": t("Create, edit and delete your library characters."), "campaigns": t("Create campaigns and change the ones you lead."), "dm": t("Run the rules engine and narrate, only where you hold the GM seat.") } as Record<string, string>)[id] ?? String(id);
}

function makeWhen(t: (key: string) => string, locale: string): (iso: string | null) => string {
  return (iso: string | null) => {
    if (!iso) return t("never");
    return new Date(iso).toLocaleDateString(localeTag(locale as Locale), { month: "short", day: "numeric", year: "numeric" });
  };
}

// Connected agents (docs/archive/harness-mcp-plan.md 7): your own Claude Code, Codex
// or other MCP client acting as you on this server, with exactly what your
// account can do in the browser and nothing more. The token is shown once.
export function ConnectedAgentsSection() {
  const t = useT();
  const locale = useLocale();
  const when = makeWhen(t, locale);
  const [grants, setGrants] = useState<Grant[] | null>(null);
  // A refused or failed read is shown in the server's words with a way to
  // ask again, never as "nothing here yet" (issue 140).
  const { loaded, loadError, settle } = useLoadStatus();
  const [reloads, setReloads] = useState(0);
  const [mcpUrl, setMcpUrl] = useState("");
  const [pollLinks, setPollLinks] = useState(false);
  // The row whose poll link box is open, to make a first link or replace one.
  const [pollFor, setPollFor] = useState<string | null>(null);
  const [assistantUrl, setAssistantUrl] = useState("");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["read", "play"]);
  const [campaignId, setCampaignId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState<{ id: string; token: string; name: string; receiver: ReceiverInfo | null } | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [links, setLinks] = useState<AgentLink[]>([]);
  const [stoppedLinks, setStoppedLinks] = useState<StoppedLink[]>([]);
  const capabilities = useCapabilities();
  const showsLinks = hostOffers(capabilities, "agentLinks");
  // An app that adds a server by its address alone (a Claude custom
  // connector) signs in with OAuth (src/lib/agents/oauth.ts). Without this
  // line nothing on the page says that address is all such an app needs.
  const showsOAuth = hostOffers(capabilities, "mcpOAuth");

  useEffect(() => {
    readLoad<{ grants?: Grant[]; mcpUrl?: string; assistantUrl?: string; pollLinks?: boolean; links?: AgentLink[]; stoppedLinks?: StoppedLink[] }>(t, fetch("/api/profile/agents"), t("The connected agents")).then((outcome) => {
      settle(outcome);
      if (outcome.payload) {
        setGrants(outcome.payload.grants ?? []);
        setLinks(Array.isArray(outcome.payload.links) ? outcome.payload.links : []);
        setStoppedLinks(Array.isArray(outcome.payload.stoppedLinks) ? outcome.payload.stoppedLinks : []);
        setMcpUrl(outcome.payload.mcpUrl ?? "");
        setPollLinks(outcome.payload.pollLinks === true);
        setAssistantUrl(outcome.payload.assistantUrl ?? "");
      }
    });
    fetch("/api/campaigns")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const list = (data?.campaigns ?? []) as Array<{ id: string; title: string }>;
        setCampaigns(list.map((campaign) => ({ id: campaign.id, title: campaign.title })));
      })
      .catch(() => undefined);
  }, [ reloads, settle, t ]);
  async function create() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/profile/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), scopes, campaignId: campaignId || null }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error ?? t("Could not connect an agent."));
        return;
      }
      setGrants((current) => [data.grant, ...(current ?? [])]);
      setMcpUrl(data.mcpUrl ?? mcpUrl);
      setAssistantUrl(data.assistantUrl ?? assistantUrl);
      setFresh({ id: data.grant.id, token: data.token, name: data.grant.name, receiver: data.receiver ?? null });
      setCreating(false);
      setName("");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    const response = await fetch(`/api/profile/agents/${id}`, { method: "DELETE" });
    if (response.ok) {
      // The row plays its leave before it goes.
      setLeaving(id);
      setTimeout(() => {
        setGrants((current) => (current ?? []).filter((grant) => grant.id !== id));
        setLeaving(null);
      }, 180);
    }
  }

  const campaignTitle = (id: string | null) => campaigns.find((campaign) => campaign.id === id)?.title ?? t("one campaign");

  return (
    <PageSection
      heading={t("Connected agents")}
      glyph="system-share"
      intro={`${t("Let your own Claude Code, Codex or other MCP client act as you here: read your campaigns, play your character, or run a table where you are the Game Master. It gets exactly the access your account has, only the parts you tick, and never your password or the server's settings.")}${assistantUrl ? t(" Let ChatGPT, Claude, Grok and Meta Muse act as you too, through the link shown when you connect.") : ""}`}
    >
      {fresh ? (
        <div className="hx-token mb-4 space-y-2 rounded-xl border border-amber-600/40 bg-amber-950/20 p-3">
          <p className="text-sm text-amber-100">
            <strong>{fresh.name}</strong> {t("is ready. This is the only time its token is shown; copy the line for your agent now.")}
          </p>
          <AssistantLink base={assistantUrl} token={fresh.token} />
          <AgentConnectLines grantId={fresh.id} token={fresh.token} mcpUrl={mcpUrl} />
          {fresh.receiver ? <PlayerReceiverSetup key={fresh.id} receiver={fresh.receiver} mcpUrl={mcpUrl} /> : null}
          {fresh.receiver?.pollLinks && fresh.receiver.character ? (
            <PlayerPollLinkSetup key={fresh.id} grantId={fresh.id} characterName={fresh.receiver.character.name} />
          ) : null}
          <button type="button" className={ui.btnSmall} onClick={() => setFresh(null)}>
            {t("I have copied it")}
          </button>
        </div>
      ) : null}

      {grants === null ? (
        <LoadingBlock className="h-12 rounded-xl" label={t("Loading connected agents")} />
      ) : grants.length === 0 && !creating ? (
        (loadError ? (
          <LoadFailed
            error={loadError}
            onRetry={() => setReloads((current) => current + 1)}
          />
        ) : loaded ? (
          <EmptyState
            size="sm"
            art="board"
            title={t("No agents connected.")}
          />
        ) : null)
      ) : (
        <ul className="stagger space-y-2">
          {grants.map((grant) => (
            <li key={grant.id} className={leaving === grant.id ? "plate-row reveal-leave" : "plate-row"}>
              <span className="medallion grid size-9 place-items-center">
                <Plug className="size-4 text-amber-200" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-stone-200">{grant.name}</span>
                <span className="block truncate text-[11px] text-stone-500">
                  {grant.scopes.map((scope) => agentScopeLabel(t, scope as AgentScopeId)).join(", ")}
                  {grant.campaignId ? ` · ${campaignTitle(grant.campaignId)}` : ""} ·{" "}
                  {t("last used {last} · expires {expires}", { last: when(grant.lastUsedAt), expires: when(grant.expiresAt) })}
                </span>
                {showsLinks
                  ? links.filter((link) => link.grantId === grant.id).map((link) => (
                    <span key={link.id} className="block text-xs text-stone-400">
                      {linkLine(t, link)}
                    </span>
                  ))
                  : null}
                {showsLinks
                  ? stoppedLinks.filter((stop) => stop.grantId === grant.id).slice(0, 1).map((stop) => (
                    <span key={`${stop.grantId}-${stop.stoppedAt}`} role="status" className="block text-xs text-amber-200">
                      {stopWordsForPlayer(t, stop.reason, stop.delivery, { character: stop.characterName, date: when(stop.stoppedAt) })}
                    </span>
                  ))
                  : null}
              </span>
              {pollLinks && grant.campaignId && grant.scopes.includes("read") && grant.scopes.includes("play") ? (
                <button type="button" className={ui.btnSmall} onClick={() => setPollFor(pollFor === grant.id ? null : grant.id)}>
                  <Link2 className="size-3.5" /> {t("Poll link")}
                </button>
              ) : null}
              <button type="button" className={ui.btnSmall} onClick={() => revoke(grant.id)}>
                <Trash2 className="size-3.5" /> {t("Revoke")}
              </button>
              {pollFor === grant.id ? (
                <div className="basis-full pt-2">
                  <PlayerPollLinkSetup
                    key={grant.id}
                    grantId={grant.id}
                    characterName={links.find((link) => link.grantId === grant.id)?.characterName ?? t("your character")}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {creating ? (
        <div className="reveal-height mt-3">
          <div className="space-y-3 rounded-xl border border-stone-800 p-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-stone-400">{t("Name")}</span>
              <input
                className={ui.input}
                value={name}
                maxLength={60}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("Claude Code on my laptop")}
              />
            </label>
            <div className="space-y-2">
              <span className="block text-xs font-medium text-stone-400">{t("What it may do")}</span>
              {AGENT_SCOPE_CHOICES.map((scope) => {
                const on = scopes.includes(scope.id);
                return (
                  <label key={scope.id} className="flex items-start gap-3 text-sm text-stone-300">
                    <Switch
                      label={agentScopeLabel(t, scope.id)}
                      on={on}
                      onChange={(next) =>
                        setScopes((current) => (next ? [...current, scope.id] : current.filter((entry) => entry !== scope.id)))
                      }
                    />
                    <span>
                      {agentScopeLabel(t, scope.id)}
                      <span className="block text-xs text-stone-500">{agentScopeHint(t, scope.id)}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <div role="group" aria-label={t("Limit to one campaign")}>
              <span className="mb-1 block text-xs font-medium text-stone-400">{t("Limit to one campaign")}</span>
              <Select
                value={campaignId}
                onChange={setCampaignId}
                label={t("Limit to one campaign")}
                options={[{ value: "", label: t("Any campaign I belong to") }, ...campaigns.map((campaign) => ({ value: campaign.id, label: campaign.title }))]}
              />
            </div>
            {error ? (
              <p role="alert" className="motion-shake text-sm text-red-400">
                {error}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={ui.btnPrimary}
                onClick={create}
                disabled={busy || !name.trim() || scopes.length === 0}
                aria-busy={busy}
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />} {t("Connect")}
              </button>
              <button type="button" className={ui.btnSecondary} onClick={() => setCreating(false)}>
                {t("Cancel")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button type="button" className={`${ui.btnSmall} mt-3`} onClick={() => setCreating(true)}>
          <Plug className="size-3.5" /> {t("Connect an agent")}
        </button>
      )}
      {showsOAuth && mcpUrl ? (
        <p className="mt-3 break-all text-xs text-stone-500">
          {t("A Claude custom connector, or another app that asks only for a server address, needs no token: give it {url} and approve it on the page it opens here.", { url: mcpUrl })}
        </p>
      ) : null}
    </PageSection>
  );
}

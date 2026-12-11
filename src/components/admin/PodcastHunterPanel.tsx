"use client";

import { useEffect, useState } from "react";
import {
  Compass,
  Loader2,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Globe,
  ShieldCheck,
  Radar,
  Square,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  INDIAN_SPOKEN_LANGUAGES,
  PODCAST_GENRES,
  PRIORITY_HUNT_LANGUAGES,
} from "@/lib/constants";
import type { HuntMode, HuntRunResult } from "@/lib/podcast_hunter";
import {
  approveHuntCandidateAction,
  bulkApproveHuntCandidatesAction,
  dismissHuntCandidateAction,
  getDeepHuntStatusAction,
  runSmartPodcastHuntAction,
  startBackgroundDeepHuntAction,
  stopBackgroundDeepHuntAction,
  type DeepHuntJobState,
  type EcosystemGapSummary,
  type HuntCandidateRow,
} from "@/app/actions/podcast_hunter";

const TARGET_LANGUAGES = [
  "All",
  ...PRIORITY_HUNT_LANGUAGES,
  ...INDIAN_SPOKEN_LANGUAGES.filter((l) => !PRIORITY_HUNT_LANGUAGES.includes(l)),
];

function formatCompactNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function PodcastHunterPanel({
  initialGaps,
  initialCandidates,
}: {
  initialGaps: EcosystemGapSummary;
  initialCandidates: HuntCandidateRow[];
}) {
  const [gaps, setGaps] = useState<EcosystemGapSummary>(initialGaps);
  const [candidates, setCandidates] = useState<HuntCandidateRow[]>(initialCandidates);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [mode, setMode] = useState<HuntMode>("regional_gaps");
  const [targetLanguage, setTargetLanguage] = useState("All");
  const [targetGenre, setTargetGenre] = useState("All");
  const [customKeyword, setCustomKeyword] = useState("");
  const [maxQueries, setMaxQueries] = useState(4);

  const [isHunting, setIsHunting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error" | "info"; text: string } | null>(
    null
  );
  const [lastRun, setLastRun] = useState<HuntRunResult | null>(null);
  const [deepJob, setDeepJob] = useState<DeepHuntJobState | null>(null);
  const [deepQuota, setDeepQuota] = useState<number>(1500);
  const [isStartingDeep, setIsStartingDeep] = useState(false);

  // Poll live background Deep Hunt status when active
  useEffect(() => {
    let active = true;
    const syncStatus = async () => {
      try {
        const res = await getDeepHuntStatusAction();
        if (!active || !res?.success) return;
        setDeepJob(res.state);
        if (res.candidates) setCandidates(res.candidates);
        if (res.gaps) setGaps(res.gaps);
      } catch {
        // Ignore transient poll errors
      }
    };
    syncStatus();
    const interval = setInterval(() => {
      if (deepJob?.running) syncStatus();
    }, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [deepJob?.running]);

  const handleStartDeepSweep = async (
    deepMode: "regional_gaps" | "regional_all" | "whitespace_genres" | "all_tiers"
  ) => {
    setIsStartingDeep(true);
    setBanner(null);
    try {
      const res = await startBackgroundDeepHuntAction({
        mode: deepMode,
        maxQuota: deepQuota,
        targetLanguage,
        targetGenre,
      });
      if (!res.success || !res.state) {
        setBanner({ type: "error", text: res.error || "Could not start Deep Sweep." });
        return;
      }
      setDeepJob(res.state);
      setBanner({
        type: "info",
        text: `${res.state.modeLabel} started in the background (budget cap: ${deepQuota} YouTube API units). Discoveries appear automatically below every few seconds — safe to navigate away or leave running.`,
      });
    } finally {
      setIsStartingDeep(false);
    }
  };

  const handleStopDeepSweep = async () => {
    const res = await stopBackgroundDeepHuntAction();
    if (res?.state) setDeepJob(res.state);
  };

  // Per-row editable White-Glove metadata cache
  type DraftRow = {
    show_name: string;
    genre: string;
    primary_language: string;
    spotify_url: string;
    apple_url: string;
    contact_email: string;
    manager_name: string;
    manager_email: string;
    manager_phone: string;
    notes: string;
    sendInvite: boolean;
  };
  const [drafts, setDrafts] = useState<Record<string, Partial<DraftRow>>>({});

  const getDraft = (row: HuntCandidateRow): DraftRow => {
    const o = drafts[row.playlist_id] || {};
    return {
      show_name: o.show_name ?? row.show_name ?? "",
      genre: o.genre ?? row.genre ?? "Interview & Talk Shows",
      primary_language: o.primary_language ?? row.primary_language ?? "Hindi",
      spotify_url: o.spotify_url ?? (row.spotify_url || ""),
      apple_url: o.apple_url ?? (row.apple_url || ""),
      contact_email: o.contact_email ?? (row.contact_email || ""),
      manager_name: o.manager_name ?? (row.manager_name || ""),
      manager_email: o.manager_email ?? (row.manager_email || ""),
      manager_phone: o.manager_phone ?? (row.manager_phone || ""),
      notes: o.notes ?? (row.notes || ""),
      sendInvite: o.sendInvite ?? false,
    };
  };

  const updateDraft = (playlistId: string, patch: Partial<DraftRow>) => {
    setDrafts((prev) => ({
      ...prev,
      [playlistId]: { ...(prev[playlistId] || {}), ...patch },
    }));
  };

  const handleHunt = async () => {
    if (mode === "custom" && !customKeyword.trim()) {
      setBanner({ type: "error", text: "Please enter a keyword/topic for Custom search mode." });
      return;
    }

    setIsHunting(true);
    setBanner({
      type: "info",
      text: "Hunting YouTube for authentic Indian podcasts (deduplicating existing shows & filtering Shorts/music)...",
    });

    try {
      const res = await runSmartPodcastHuntAction({
        mode,
        targetLanguage,
        targetGenre,
        customKeyword,
        maxQueries,
      });

      if (!res.success || !res.result) {
        setBanner({ type: "error", text: res.error || "Podcast hunt failed." });
        return;
      }

      setLastRun(res.result);
      if (res.candidates) setCandidates(res.candidates);
      if (res.gaps) setGaps(res.gaps);
      setBanner({
        type: "success",
        text: `Hunt finished (~${res.result.estimatedQuotaUnits} YouTube API units): discovered ${res.result.discoveredCount} new authentic podcast(s), skipped ${res.result.skippedExistingOrBlocked} already-indexed/blocked, rejected ${res.result.rejectedNonPodcast} Shorts/music/stale items.`,
      });
    } catch (err: any) {
      setBanner({ type: "error", text: err?.message || "Unexpected error during hunt." });
    } finally {
      setIsHunting(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === candidates.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(candidates.map((c) => c.playlist_id)));
    }
  };

  const handleApproveSingle = async (row: HuntCandidateRow) => {
    const d = getDraft(row);
    setRowBusyId(row.playlist_id);
    setBanner(null);
    try {
      const res = await approveHuntCandidateAction({
        playlistId: row.playlist_id,
        showName: d.show_name,
        genre: d.genre,
        primaryLanguage: d.primary_language,
        spotifyUrl: d.spotify_url,
        appleUrl: d.apple_url,
        contactEmail: d.contact_email,
        managerName: d.manager_name,
        managerEmail: d.manager_email,
        managerPhone: d.manager_phone,
        notes: d.notes,
        sendInvite: d.sendInvite,
      });
      if (!res.success) {
        setBanner({ type: "error", text: res.error || "Failed to approve podcast." });
        return;
      }
      setCandidates((prev) => prev.filter((c) => c.playlist_id !== row.playlist_id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(row.playlist_id);
        return next;
      });
      setBanner({ type: "success", text: res.message || "Podcast published live!" });
    } finally {
      setRowBusyId(null);
    }
  };

  const handleDismiss = async (ids: string[]) => {
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      const res = await dismissHuntCandidateAction(ids);
      if (!res.success) {
        setBanner({ type: "error", text: res.error || "Dismiss failed." });
        return;
      }
      const drop = new Set(ids);
      setCandidates((prev) => prev.filter((c) => !drop.has(c.playlist_id)));
      setSelectedIds((prev) => new Set([...prev].filter((id) => !drop.has(id))));
      setBanner({
        type: "info",
        text: `Dismissed ${ids.length} candidate(s). Future hunts will automatically skip them.`,
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkApprove = async () => {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      const res = await bulkApproveHuntCandidatesAction(ids);
      if (!res.success) {
        setBanner({ type: "error", text: res.error || "Bulk approve failed." });
        return;
      }
      const approved = new Set(ids);
      setCandidates((prev) => prev.filter((c) => !approved.has(c.playlist_id)));
      setSelectedIds(new Set());
      setBanner({
        type: "success",
        text: `Approved & published ${ids.length} podcast(s) directly to live rankings!`,
      });
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <section
      id="podcast-hunter"
      className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5 text-dentsu" />
            <h2 className="text-xl font-bold font-heading text-foreground">
              Smart Indian Podcast Hunter &amp; White-Glove Queue
            </h2>
            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-dentsu/10 text-dentsu">
              {candidates.length} Pending Review
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Hunts under-indexed regional languages, whitespace advertiser genres, and rising Indian podcasts on YouTube while auto-blocking Shorts, music &amp; already-indexed shows.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 font-semibold">
            Heavyweights: {gaps.tierCounts.Heavyweights}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-400 font-semibold">
            Mainstream: {gaps.tierCounts.Mainstream}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold">
            Rising Stars: {gaps.tierCounts["Rising Stars"]}
          </span>
        </div>
      </div>

      {/* Ecosystem Coverage Gaps Strip */}
      <div className="bg-muted/40 border border-border rounded-xl p-4 space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          <Globe className="w-3.5 h-3.5 text-dentsu" />
          Lowest-Indexed Indian Regional Languages (Click to target hunt)
        </div>
        <div className="flex flex-wrap gap-2">
          {gaps.thinRegionalLanguages.slice(0, 8).map((item) => (
            <button
              key={item.language}
              type="button"
              onClick={() => {
                setMode("regional_gaps");
                setTargetLanguage(item.language);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                targetLanguage === item.language && mode === "regional_gaps"
                  ? "bg-dentsu text-white border-dentsu"
                  : "bg-background hover:bg-muted text-foreground border-border"
              }`}
            >
              {item.language}: <span className="font-bold">{item.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Hunt Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <div className="space-y-1">
          <label className="text-xs font-semibold text-muted-foreground">Strategy Mode</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as HuntMode)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="regional_gaps">Regional &amp; Vernacular Gaps</option>
            <option value="whitespace_genres">Whitespace Advertiser Genres</option>
            <option value="all_tiers">All-Tier Balanced Sweep</option>
            <option value="custom">Custom Topic / Show Hunt</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-muted-foreground">
            Target Language ({INDIAN_SPOKEN_LANGUAGES.length} Indian Languages)
          </label>
          <select
            value={targetLanguage}
            onChange={(e) => setTargetLanguage(e.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            {TARGET_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l === "All" ? "Auto (Lowest Indexed)" : l}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-muted-foreground">Target Genre</label>
          <select
            value={targetGenre}
            onChange={(e) => setTargetGenre(e.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="All">Auto (Whitespace Priority)</option>
            {PODCAST_GENRES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-muted-foreground">
            {mode === "custom" ? "Custom Keyword *" : "Search Depth (Quota Safe)"}
          </label>
          {mode === "custom" ? (
            <Input
              value={customKeyword}
              onChange={(e) => setCustomKeyword(e.target.value)}
              placeholder="e.g. Gujarati finance"
            />
          ) : (
            <select
              value={maxQueries}
              onChange={(e) => setMaxQueries(Number(e.target.value))}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value={3}>Light (3 queries ~330 units)</option>
              <option value={4}>Standard (4 queries ~435 units)</option>
              <option value={6}>Deep (6 queries ~640 units)</option>
            </select>
          )}
        </div>

        <Button
          type="button"
          onClick={handleHunt}
          disabled={isHunting || Boolean(deepJob?.running)}
          className="h-10 bg-dentsu hover:bg-dentsu/90 text-white font-semibold cursor-pointer"
        >
          {isHunting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              Hunting...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 mr-2" />
              Hunt New Podcasts
            </>
          )}
        </Button>
      </div>

      {/* Deep Background Sweep Bar (No SSH / No Gateway Timeout) */}
      <div className="bg-muted/30 border border-border rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <Radar className="w-3.5 h-3.5 text-dentsu" />
              One-Click Deep Background Sweep (Multi-Language × All Tiers)
            </div>
            <p className="text-xs text-muted-foreground">
              Runs asynchronously on the server with quota guardrails (no browser timeout) and streams discovered shows straight into your Review Queue below.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={deepQuota}
              onChange={(e) => setDeepQuota(Number(e.target.value))}
              disabled={Boolean(deepJob?.running)}
              className="h-9 rounded-md border border-input bg-background px-2.5 text-xs font-medium"
            >
              <option value={800}>Budget: ~800 units (~7 langs)</option>
              <option value={1500}>Standard: ~1,500 units (~13 langs)</option>
              <option value={3000}>Deep: ~3,000 units (~27 langs)</option>
            </select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isStartingDeep || Boolean(deepJob?.running)}
              onClick={() => handleStartDeepSweep("regional_gaps")}
              className="cursor-pointer"
            >
              Deep Priority Regional
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isStartingDeep || Boolean(deepJob?.running)}
              onClick={() => handleStartDeepSweep("regional_all")}
              className="cursor-pointer"
            >
              Deep 137-Language Sweep
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isStartingDeep || Boolean(deepJob?.running)}
              onClick={() => handleStartDeepSweep("whitespace_genres")}
              className="cursor-pointer"
            >
              Deep Genre Sweep
            </Button>
            {deepJob?.running && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={handleStopDeepSweep}
                className="cursor-pointer"
              >
                <Square className="w-3 h-3 mr-1" />
                Stop Sweep
              </Button>
            )}
          </div>
        </div>

        {deepJob && (deepJob.running || deepJob.finishedAt) && (
          <div className="text-xs bg-background border border-border rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {deepJob.running && <Loader2 className="w-3.5 h-3.5 animate-spin text-dentsu" />}
              <span className="font-semibold text-foreground">{deepJob.modeLabel || "Deep Sweep"}</span>
              <span className="text-muted-foreground">
                · {deepJob.running ? `Scanning: ${deepJob.currentTarget}` : `Status: ${deepJob.currentTarget}`}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground font-mono">
              <span>Queries: {deepJob.queriesDone}/{deepJob.totalQueries}</span>
              <span>Quota: ~{deepJob.quotaUsed}/{deepJob.maxQuota}</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                +{deepJob.discoveredCount} new
              </span>
              <span>Skipped: {deepJob.skippedCount}</span>
              <span>Filtered: {deepJob.rejectedCount}</span>
            </div>
            {deepJob.error && <div className="w-full text-destructive">{deepJob.error}</div>}
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`p-3 rounded-lg text-sm border flex items-start gap-2 ${
            banner.type === "success"
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
              : banner.type === "error"
              ? "bg-destructive/10 text-destructive border-destructive/20"
              : "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20"
          }`}
        >
          <ShieldCheck className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <div>
            <div>{banner.text}</div>
            {lastRun && lastRun.queriesExecuted > 0 && banner.type === "success" && (
              <div className="text-xs opacity-80 mt-1">
                Deep offline sweeps across all 12 Indian languages can also be run via{" "}
                <code>node scripts/deep_hunt_india_podcasts.mjs</code>.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Staged Candidate Review Queue */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
              Discovered Candidates Staging Queue ({candidates.length})
            </h3>
            {candidates.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                className="text-xs text-dentsu hover:underline font-medium cursor-pointer"
              >
                {selectedIds.size === candidates.length ? "Clear Selection" : "Select All"}
              </button>
            )}
          </div>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={bulkBusy}
                onClick={handleBulkApprove}
                className="bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                Approve Selected ({selectedIds.size})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={bulkBusy}
                onClick={() => handleDismiss(Array.from(selectedIds))}
                className="text-destructive border-destructive/30 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5 mr-1.5" />
                Dismiss Selected
              </Button>
            </div>
          )}
        </div>

        {candidates.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-border rounded-xl text-sm text-muted-foreground">
            No staged podcast candidates right now. Click <strong>Hunt New Podcasts</strong> above to discover fresh Indian shows across missing regional languages and genres.
          </div>
        ) : (
          <div className="border border-border rounded-xl divide-y divide-border overflow-hidden">
            {candidates.map((row) => {
              const d = getDraft(row);
              const isExpanded = expandedId === row.playlist_id;
              const isBusy = rowBusyId === row.playlist_id;

              return (
                <div key={row.playlist_id} className="bg-background">
                  <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(row.playlist_id)}
                        onChange={() => toggleSelect(row.playlist_id)}
                        className="mt-1.5 h-4 w-4 rounded border-input cursor-pointer"
                      />
                      {row.thumbnail_url && (
                        <img
                          src={row.thumbnail_url}
                          alt={row.show_name}
                          className="w-12 h-12 rounded-lg object-cover border border-border flex-shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-foreground truncate max-w-md">
                            {d.show_name}
                          </span>
                          <a
                            href={`https://www.youtube.com/playlist?list=${row.playlist_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
                          >
                            YouTube <ExternalLink className="w-3 h-3" />
                          </a>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              row.tier === "Heavyweights"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                                : row.tier === "Mainstream"
                                ? "bg-blue-500/15 text-blue-700 dark:text-blue-400"
                                : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                            }`}
                          >
                            {row.tier}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-1">
                          <span>{d.primary_language}</span>
                          <span>• {d.genre}</span>
                          <span>• {row.total_episodes} eps</span>
                          <span>• {formatCompactNum(row.subscriber_count)} subs</span>
                          <span>• {formatCompactNum(row.average_views_per_episode)} avg views/ep</span>
                          <span>• Aud Eff {(row.aud_eff * 100).toFixed(2)}%</span>
                          <span className="font-semibold text-foreground">
                            DPN {row.final_score.toFixed(1)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setExpandedId(isExpanded ? null : row.playlist_id)
                        }
                        className="cursor-pointer"
                      >
                        White-Glove Edit
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5 ml-1" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 ml-1" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleApproveSingle(row)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                            Approve
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={bulkBusy || isBusy}
                        onClick={() => handleDismiss([row.playlist_id])}
                        title="Dismiss & exclude from future hunts"
                        className="text-destructive hover:text-destructive cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Inline White-Glove Onboarding Metadata Drawer */}
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-2 bg-muted/20 border-t border-border space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Show Name
                          </label>
                          <Input
                            value={d.show_name}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { show_name: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Primary Genre
                          </label>
                          <select
                            value={d.genre}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { genre: e.target.value })
                            }
                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                          >
                            {PODCAST_GENRES.map((g) => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Language (Indian Directory)
                          </label>
                          <Input
                            list="indian-spoken-languages"
                            value={d.primary_language}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { primary_language: e.target.value })
                            }
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Spotify Podcast URL
                          </label>
                          <Input
                            value={d.spotify_url}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { spotify_url: e.target.value })
                            }
                            placeholder="https://open.spotify.com/show/..."
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Apple Podcasts URL
                          </label>
                          <Input
                            value={d.apple_url}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { apple_url: e.target.value })
                            }
                            placeholder="https://podcasts.apple.com/..."
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Creator / Owner Email
                          </label>
                          <Input
                            type="email"
                            value={d.contact_email}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { contact_email: e.target.value })
                            }
                            placeholder="creator@example.com"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Manager Name
                          </label>
                          <Input
                            value={d.manager_name}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { manager_name: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Manager Email
                          </label>
                          <Input
                            type="email"
                            value={d.manager_email}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { manager_email: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground">
                            Manager Phone
                          </label>
                          <Input
                            value={d.manager_phone}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { manager_phone: e.target.value })
                            }
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium text-muted-foreground">
                          Discovery &amp; White-Glove Notes
                        </label>
                        <Textarea
                          rows={2}
                          value={d.notes}
                          onChange={(e) =>
                            updateDraft(row.playlist_id, { notes: e.target.value })
                          }
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(d.sendInvite)}
                            onChange={(e) =>
                              updateDraft(row.playlist_id, { sendInvite: e.target.checked })
                            }
                            className="rounded border-input"
                          />
                          Send White-Glove Claim Invite email (uses Creator / Owner Email if provided)
                        </label>
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleApproveSingle(row)}
                          className="bg-dentsu hover:bg-dentsu/90 text-white cursor-pointer"
                        >
                          {isBusy ? "Publishing..." : "Save White-Glove Metadata & Publish Live"}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <datalist id="indian-spoken-languages">
        {INDIAN_SPOKEN_LANGUAGES.map((lang) => (
          <option key={lang} value={lang} />
        ))}
      </datalist>
    </section>
  );
}

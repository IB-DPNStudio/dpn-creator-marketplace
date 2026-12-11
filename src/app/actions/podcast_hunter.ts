"use server";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { revalidatePath, revalidateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { isSuperAdmin } from "@/utils/admin";
import {
  buildHuntQueryPlan,
  executePodcastHuntSweep,
  WHITESPACE_GENRE_QUERIES,
  type HuntMode,
} from "@/lib/podcast_hunter";
import { PRIORITY_HUNT_LANGUAGES } from "@/lib/constants";
import { classifyPodcastTier, computeRowMetrics } from "@/lib/strategy_insights";

const getAdminClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase admin credentials");
  return createSupabaseClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
};

async function requireHunterAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  const adminDbClient = getAdminClient();
  if (!isSuperAdmin(user.email)) {
    const { data: profile } = await adminDbClient
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profile?.role !== "super_admin" && profile?.role !== "dpn_sales") {
      throw new Error("Unauthorized: Only admins can perform podcast discovery actions.");
    }
  }

  return { user, adminDbClient };
}

export interface EcosystemGapSummary {
  totalActiveShows: number;
  pendingCandidateCount: number;
  tierCounts: { Heavyweights: number; Mainstream: number; "Rising Stars": number };
  languageCounts: Array<{ language: string; count: number; avgAudEff: number }>;
  thinRegionalLanguages: Array<{ language: string; count: number }>;
  thinWhitespaceGenres: Array<{ genre: string; count: number }>;
}

export interface HuntCandidateRow {
  playlist_id: string;
  channel_id: string | null;
  show_name: string;
  description: string | null;
  primary_language: string;
  genre: string;
  tier: "Heavyweights" | "Mainstream" | "Rising Stars";
  subscriber_count: number;
  average_views_per_episode: number;
  average_likes_per_episode: number;
  average_comments_per_episode: number;
  like_rate: number;
  comment_rate: number;
  aud_eff: number;
  total_episodes: number;
  final_score: number;
  thumbnail_url: string | null;
  spotify_url: string | null;
  apple_url: string | null;
  contact_email: string | null;
  manager_name: string | null;
  manager_email: string | null;
  manager_phone: string | null;
  notes: string | null;
  created_at: string;
}

export async function fetchEcosystemGapSummary(adminDbClientParam?: any): Promise<EcosystemGapSummary> {
  const adminDbClient = adminDbClientParam || getAdminClient();
  let all: any[] = [];
  let from = 0;
  const pageSize = 1000;

  while (true) {
    const { data, error } = await adminDbClient
      .from("playlist_podcasts")
      .select(
        "playlist_id, primary_language, genre, average_views_per_episode, average_likes_per_episode, average_comments_per_episode, status, is_included"
      )
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all = all.concat(data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  const active = all.filter((r) => r.is_included === true);
  const pendingCandidateCount = all.filter((r) => r.status === "hunt_candidate").length;

  const tierCounts = { Heavyweights: 0, Mainstream: 0, "Rising Stars": 0 };
  const langMap = new Map<string, { count: number; effSum: number }>();
  const genreMap = new Map<string, number>();

  for (const row of active) {
    const m = computeRowMetrics(row);
    tierCounts[m.tier] += 1;

    const lang = (row.primary_language || "Unknown").trim() || "Unknown";
    const curL = langMap.get(lang) || { count: 0, effSum: 0 };
    curL.count += 1;
    curL.effSum += m.audEff;
    langMap.set(lang, curL);

    const g = (row.genre || "General").trim() || "General";
    genreMap.set(g, (genreMap.get(g) || 0) + 1);
  }

  const languageCounts = Array.from(langMap.entries())
    .map(([language, v]) => ({
      language,
      count: v.count,
      avgAudEff: v.count > 0 ? v.effSum / v.count : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const regionalLanguages = PRIORITY_HUNT_LANGUAGES.filter(
    (l) => l !== "Hindi" && l !== "English"
  );
  const thinRegionalLanguages = regionalLanguages
    .map((language) => ({
      language,
      count: langMap.get(language)?.count || 0,
    }))
    .sort((a, b) => a.count - b.count);

  const thinWhitespaceGenres = Object.keys(WHITESPACE_GENRE_QUERIES)
    .map((genre) => ({
      genre,
      count: genreMap.get(genre) || 0,
    }))
    .sort((a, b) => a.count - b.count);

  return {
    totalActiveShows: active.length,
    pendingCandidateCount,
    tierCounts,
    languageCounts,
    thinRegionalLanguages,
    thinWhitespaceGenres,
  };
}

export async function fetchHuntCandidates(adminDbClientParam?: any): Promise<HuntCandidateRow[]> {
  const adminDbClient = adminDbClientParam || getAdminClient();
  const { data: rows, error } = await adminDbClient
    .from("playlist_podcasts")
    .select(
      "playlist_id, channel_id, show_name, description, primary_language, genre, total_episodes, average_views_per_episode, average_likes_per_episode, average_comments_per_episode, final_score, thumbnail_url, contact_email, manager_name, manager_email, manager_phone, notes, created_at"
    )
    .eq("status", "hunt_candidate")
    .order("final_score", { ascending: false })
    .limit(100);

  if (error) throw error;
  if (!rows || rows.length === 0) return [];

  const channelIds = [...new Set(rows.map((r: any) => r.channel_id).filter(Boolean))];
  const channelMap = new Map<string, any>();
  for (let i = 0; i < channelIds.length; i += 100) {
    const chunk = channelIds.slice(i, i + 100);
    const { data: chData } = await adminDbClient
      .from("podcasts")
      .select("channel_id, subscriber_count, spotify_url, apple_url")
      .in("channel_id", chunk);
    for (const ch of chData || []) {
      if (ch.channel_id) channelMap.set(ch.channel_id, ch);
    }
  }

  return rows.map((r: any) => {
    const ch = channelMap.get(r.channel_id);
    const avgViews = Number(r.average_views_per_episode || 0);
    const avgLikes = Number(r.average_likes_per_episode || 0);
    const avgComments = Number(r.average_comments_per_episode || 0);
    const likeRate = avgViews > 0 ? avgLikes / avgViews : 0;
    const commentRate = avgViews > 0 ? avgComments / avgViews : 0;
    const audEff = avgViews > 0 ? (avgLikes + avgComments) / avgViews : 0;

    return {
      playlist_id: r.playlist_id,
      channel_id: r.channel_id,
      show_name: r.show_name || "Untitled Podcast",
      description: r.description || "",
      primary_language: r.primary_language || "Hindi",
      genre: r.genre || "Interview & Talk Shows",
      tier: classifyPodcastTier(avgViews),
      subscriber_count: Number(ch?.subscriber_count || 0),
      average_views_per_episode: avgViews,
      average_likes_per_episode: avgLikes,
      average_comments_per_episode: avgComments,
      like_rate: likeRate,
      comment_rate: commentRate,
      aud_eff: audEff,
      total_episodes: Number(r.total_episodes || 0),
      final_score: Number(r.final_score || 0),
      thumbnail_url: r.thumbnail_url || null,
      spotify_url: ch?.spotify_url || null,
      apple_url: ch?.apple_url || null,
      contact_email: r.contact_email || null,
      manager_name: r.manager_name || null,
      manager_email: r.manager_email || null,
      manager_phone: r.manager_phone || null,
      notes: r.notes || null,
      created_at: r.created_at,
    };
  });
}

export interface DeepHuntJobState {
  running: boolean;
  cancelRequested: boolean;
  modeLabel: string;
  startedAt: string | null;
  finishedAt: string | null;
  queriesDone: number;
  totalQueries: number;
  quotaUsed: number;
  maxQuota: number;
  discoveredCount: number;
  skippedCount: number;
  rejectedCount: number;
  currentTarget: string;
  error: string | null;
}

const g = globalThis as unknown as { __dpnDeepHuntState?: DeepHuntJobState };

function getDeepHuntState(): DeepHuntJobState {
  if (!g.__dpnDeepHuntState) {
    g.__dpnDeepHuntState = {
      running: false,
      cancelRequested: false,
      modeLabel: "",
      startedAt: null,
      finishedAt: null,
      queriesDone: 0,
      totalQueries: 0,
      quotaUsed: 0,
      maxQuota: 1500,
      discoveredCount: 0,
      skippedCount: 0,
      rejectedCount: 0,
      currentTarget: "",
      error: null,
    };
  }
  return g.__dpnDeepHuntState;
}

export async function getDeepHuntStatusAction() {
  const { adminDbClient } = await requireHunterAdmin();
  const state = { ...getDeepHuntState() };
  const [candidates, gaps] = await Promise.all([
    fetchHuntCandidates(adminDbClient),
    fetchEcosystemGapSummary(adminDbClient),
  ]);
  return { success: true, state, candidates, gaps };
}

export async function stopBackgroundDeepHuntAction() {
  await requireHunterAdmin();
  const state = getDeepHuntState();
  if (state.running) {
    state.cancelRequested = true;
    state.currentTarget = "Stopping after current query...";
  }
  return { success: true, state: { ...state } };
}

export async function startBackgroundDeepHuntAction(options: {
  mode: "regional_gaps" | "regional_all" | "whitespace_genres" | "all_tiers";
  maxQuota?: number;
  targetLanguage?: string;
  targetGenre?: string;
}) {
  try {
    const { adminDbClient } = await requireHunterAdmin();
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) {
      return { success: false, error: "YOUTUBE_API_KEY is not configured on the server." };
    }

    const state = getDeepHuntState();
    if (state.running) {
      return {
        success: false,
        error: "A Deep Sweep is already running in the background. Watch live progress below.",
      };
    }

    const maxQuota = Math.max(300, Math.min(options.maxQuota || 1500, 4000));
    const gaps = await fetchEcosystemGapSummary(adminDbClient);

    const languageCounts: Record<string, number> = {};
    for (const l of gaps.languageCounts) languageCounts[l.language] = l.count;

    const genreCounts: Record<string, number> = {};
    for (const gg of gaps.thinWhitespaceGenres) genreCounts[gg.genre] = gg.count;

    const estMaxQueries = Math.max(1, Math.floor(maxQuota / 110));
    const plan = buildHuntQueryPlan({
      mode: options.mode,
      languageCounts,
      genreCounts,
      targetLanguage: options.targetLanguage,
      targetGenre: options.targetGenre,
      maxQueries: estMaxQueries,
      queriesPerLanguage: 1, // Maximize breadth across regional languages within budget
    });

    const modeLabels: Record<string, string> = {
      regional_gaps: "Deep Priority Regional Sweep",
      regional_all: "Full 137-Language Deep Sweep",
      whitespace_genres: "Deep Genre Whitespace Sweep",
      all_tiers: "Deep All-Tier Ecosystem Sweep",
    };

    Object.assign(state, {
      running: true,
      cancelRequested: false,
      modeLabel: modeLabels[options.mode] || options.mode,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      queriesDone: 0,
      totalQueries: plan.length,
      quotaUsed: 0,
      maxQuota,
      discoveredCount: 0,
      skippedCount: 0,
      rejectedCount: 0,
      currentTarget: plan[0] ? `${plan[0].targetLanguage || plan[0].targetGenre || plan[0].query}` : "Initializing...",
      error: null,
    });

    // Detached background runner avoids gateway timeouts cleanly
    (async () => {
      try {
        for (let i = 0; i < plan.length; i++) {
          if (state.cancelRequested || state.quotaUsed + 110 > state.maxQuota) {
            break;
          }
          const spec = plan[i];
          state.currentTarget =
            spec.targetLanguage || spec.targetGenre || spec.query;

          const stepRes = await executePodcastHuntSweep({
            apiKey,
            adminDbClient,
            queryPlan: [spec],
            dryRun: false,
          });

          state.queriesDone = i + 1;
          state.quotaUsed += stepRes.estimatedQuotaUnits;
          state.discoveredCount += stepRes.discoveredCount;
          state.skippedCount += stepRes.skippedExistingOrBlocked;
          state.rejectedCount += stepRes.rejectedNonPodcast;
        }
      } catch (err: any) {
        console.error("Background Deep Hunt error:", err);
        state.error = err?.message || "Background deep hunt encountered an error.";
      } finally {
        state.running = false;
        state.finishedAt = new Date().toISOString();
        state.currentTarget = state.cancelRequested ? "Stopped by admin" : "Complete";
        try {
          revalidatePath("/admin/podcasts");
          revalidatePath("/admin");
        } catch {
          // Ignore revalidation errors outside request scope
        }
      }
    })();

    return { success: true, state: { ...state } };
  } catch (err: any) {
    console.error("Failed to start background deep hunt:", err);
    return { success: false, error: err?.message || "Failed to start deep sweep." };
  }
}

export async function runSmartPodcastHuntAction(options: {
  mode: HuntMode;
  targetLanguage?: string;
  targetGenre?: string;
  customKeyword?: string;
  maxQueries?: number;
}) {
  try {
    const { adminDbClient } = await requireHunterAdmin();
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) {
      return { success: false, error: "YOUTUBE_API_KEY is not configured in the server environment." };
    }

    const gaps = await fetchEcosystemGapSummary(adminDbClient);
    const languageCounts: Record<string, number> = {};
    for (const l of gaps.languageCounts) languageCounts[l.language] = l.count;

    const genreCounts: Record<string, number> = {};
    for (const g of gaps.thinWhitespaceGenres) genreCounts[g.genre] = g.count;

    const queryPlan = buildHuntQueryPlan({
      mode: options.mode,
      languageCounts,
      genreCounts,
      targetLanguage: options.targetLanguage,
      targetGenre: options.targetGenre,
      customKeyword: options.customKeyword,
      maxQueries: Math.min(Math.max(options.maxQueries || 4, 1), 6),
    });

    const result = await executePodcastHuntSweep({
      apiKey,
      adminDbClient,
      queryPlan,
      dryRun: false,
    });

    const candidates = await fetchHuntCandidates(adminDbClient);
    const updatedGaps = await fetchEcosystemGapSummary(adminDbClient);

    revalidatePath("/admin/podcasts");
    revalidatePath("/admin");

    return {
      success: true,
      result,
      candidates,
      gaps: updatedGaps,
    };
  } catch (err: any) {
    console.error("Error in runSmartPodcastHuntAction:", err);
    return { success: false, error: err?.message || "Failed to execute podcast hunt." };
  }
}

export async function approveHuntCandidateAction(input: {
  playlistId: string;
  showName: string;
  genre: string;
  primaryLanguage: string;
  spotifyUrl?: string;
  appleUrl?: string;
  contactEmail?: string;
  managerName?: string;
  managerEmail?: string;
  managerPhone?: string;
  notes?: string;
  sendInvite?: boolean;
}) {
  try {
    const { adminDbClient } = await requireHunterAdmin();

    const { data: existing, error: fetchErr } = await adminDbClient
      .from("playlist_podcasts")
      .select("channel_id")
      .eq("playlist_id", input.playlistId)
      .single();
    if (fetchErr || !existing) throw new Error("Candidate playlist not found.");

    let ownerId: string | null = null;
    let inviteStatusMessage = "";
    let finalStatus = "seeded";

    const cleanEmail = input.contactEmail?.trim() || null;
    if (input.sendInvite && cleanEmail) {
      const { data: existingProfiles } = await adminDbClient
        .from("profiles")
        .select("id, role")
        .eq("email", cleanEmail);

      if (existingProfiles && existingProfiles.length > 0) {
        ownerId = existingProfiles[0].id;
        finalStatus = "approved_partner";
      } else {
        const inviteRes = await adminDbClient.auth.admin.inviteUserByEmail(cleanEmail, {
          redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL || "https://dpnranker.com"}/auth/callback`,
          data: { role: "creator" },
        });
        if (!inviteRes.error && inviteRes.data?.user?.id) {
          ownerId = inviteRes.data.user.id;
          finalStatus = "approved_partner";
          inviteStatusMessage = ` (White-Glove invite sent to ${cleanEmail})`;
        } else if (inviteRes.error) {
          inviteStatusMessage = ` (Saved to live ranker; invite skipped: ${inviteRes.error.message})`;
        }
      }
    }

    const cleanSpotify = input.spotifyUrl?.trim() || null;
    const cleanApple = input.appleUrl?.trim() || null;

    const { error: updErr } = await adminDbClient
      .from("playlist_podcasts")
      .update({
        show_name: input.showName.trim(),
        genre: input.genre,
        primary_language: input.primaryLanguage.trim() || "Hindi",
        contact_email: cleanEmail,
        manager_name: input.managerName?.trim() || null,
        manager_email: input.managerEmail?.trim() || null,
        manager_phone: input.managerPhone?.trim() || null,
        notes: input.notes?.trim() || null,
        ...(ownerId ? { owner_id: ownerId } : {}),
        status: finalStatus,
        is_included: true,
        updated_at: new Date().toISOString(),
      })
      .eq("playlist_id", input.playlistId);

    if (updErr) throw updErr;

    if (existing.channel_id) {
      await adminDbClient
        .from("podcasts")
        .upsert(
          {
            channel_id: existing.channel_id,
            show_name: input.showName.trim(),
            genre: input.genre,
            primary_language: input.primaryLanguage.trim() || "Hindi",
            ...(cleanSpotify !== null ? { spotify_url: cleanSpotify } : {}),
            ...(cleanApple !== null ? { apple_url: cleanApple } : {}),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "channel_id" }
        );
    }

    revalidateTag("labs-playlists", { expire: 0 });
    revalidatePath("/rankings");
    revalidatePath("/labs");
    revalidatePath("/admin/podcasts");
    revalidatePath("/admin");

    return {
      success: true,
      message: `Published "${input.showName.trim()}" to live rankings${inviteStatusMessage}.`,
    };
  } catch (err: any) {
    console.error("Error in approveHuntCandidateAction:", err);
    return { success: false, error: err?.message || "Failed to approve podcast." };
  }
}

export async function bulkApproveHuntCandidatesAction(playlistIds: string[]) {
  try {
    const { adminDbClient } = await requireHunterAdmin();
    if (!playlistIds.length) return { success: false, error: "No candidates selected." };

    const { error } = await adminDbClient
      .from("playlist_podcasts")
      .update({
        status: "seeded",
        is_included: true,
        updated_at: new Date().toISOString(),
      })
      .in("playlist_id", playlistIds)
      .eq("status", "hunt_candidate");

    if (error) throw error;

    revalidateTag("labs-playlists", { expire: 0 });
    revalidatePath("/rankings");
    revalidatePath("/labs");
    revalidatePath("/admin/podcasts");
    revalidatePath("/admin");

    return { success: true, count: playlistIds.length };
  } catch (err: any) {
    console.error("Error in bulkApproveHuntCandidatesAction:", err);
    return { success: false, error: err?.message || "Bulk approve failed." };
  }
}

export async function dismissHuntCandidateAction(playlistIds: string[]) {
  try {
    const { adminDbClient } = await requireHunterAdmin();
    if (!playlistIds.length) return { success: false, error: "No candidates specified." };

    const { error } = await adminDbClient
      .from("playlist_podcasts")
      .update({
        status: "rejected_hunt",
        is_included: false,
        updated_at: new Date().toISOString(),
      })
      .in("playlist_id", playlistIds)
      .eq("status", "hunt_candidate");

    if (error) throw error;

    revalidatePath("/admin/podcasts");
    revalidatePath("/admin");

    return { success: true, count: playlistIds.length };
  } catch (err: any) {
    console.error("Error in dismissHuntCandidateAction:", err);
    return { success: false, error: err?.message || "Failed to dismiss candidate(s)." };
  }
}

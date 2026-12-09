"use server";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { revalidatePath, unstable_cache, updateTag } from "next/cache";
import { calculatePlaylistScore, PlaylistScoreInput } from "@/lib/score_playlist";
import { createClient } from "@/utils/supabase/server";
import { isSuperAdmin } from "@/utils/admin";

// Admin client using service role key
const getAdminClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase admin credentials");
  return createSupabaseClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
};

/**
 * Ensures the caller is an authenticated admin (either hardcoded super admin
 * email or a user with role `super_admin` / `dpn_sales` in `profiles`).
 */
async function requireLabsAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  const adminDbClient = getAdminClient();
  if (!isSuperAdmin(user.email)) {
    const { data: profile } = await adminDbClient
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profile?.role !== "super_admin" && profile?.role !== "dpn_sales") {
      throw new Error("Unauthorized: Only super admins can perform this action.");
    }
  }

  return { user, adminDbClient };
}

const genreMapping: Record<string, string> = {
  "Geopolitics": "News & Current Affairs",
  "Government & Politics": "News & Current Affairs",
  "Government & Politcs": "News & Current Affairs",
  "Lifestyle": "Society & Culture",
  "Spirituality": "Religion & Spirituality",
  "Self-help": "Society & Culture",
  "Spirituality & Wellness": "Religion & Spirituality",
  "Podcast": "Society & Culture",
  "Entertainment": "Comedy & Entertainment",
};

function normalizeGenre(g: string): string {
  if (!g) return "General";
  const trimmed = g.trim();
  if (genreMapping[trimmed]) return genreMapping[trimmed];
  return trimmed;
}


async function fetchLabsPlaylistsFromDb(statusKey: string) {
  const statusIn = statusKey ? statusKey.split(',') : undefined;
  const adminDbClient = getAdminClient();
  let allData: any[] = [];
  let from = 0;
  const step = 999;
  let hasMore = true;

  while (hasMore) {
    let query = adminDbClient
      .from("playlist_podcasts")
      .select("id, playlist_id, channel_id, show_name, description, primary_language, country, genre, total_episodes, latest_episode_date, average_days_between_episodes, total_views, average_views_per_episode, average_likes_per_episode, average_comments_per_episode, manual_boost, manual_penalty, is_included, notes, final_score, score_breakdown, created_at, updated_at, thumbnail_url, owner_id, status, contact_email, manager_name, manager_email, manager_phone, podcast_history(*)")
      .eq("is_included", true)
      .order("final_score", { ascending: false })
      .range(from, from + step);

    if (statusIn && statusIn.length > 0) {
      query = query.in("status", statusIn);
    }

    const { data, error } = await query;
    if (error) throw error;
    
    if (data && data.length > 0) {
      allData = allData.concat(data);
      from += step + 1;
    } else {
      hasMore = false;
    }
  }

  const data = allData;
  
  // Filter out playlists older than 90 days
  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
  
  const filteredData = (data || []).filter(p => {
    if (!p.latest_episode_date) return false;
    if (p.total_episodes < 6) return false;
    return new Date(p.latest_episode_date) >= ninetyDaysAgo;
  });

  // Fetch channel names and descriptions from the main podcasts table
  const channelIds = [...new Set(filteredData.map(p => p.channel_id).filter(Boolean))];
  let channelMap = new Map();
  let channelDescMap = new Map();
  let channelThumbMap = new Map();
  let channelSubMap = new Map();
  let channelSpotifyMap = new Map();
  let channelAppleMap = new Map();
  
  if (channelIds.length > 0) {
    // Chunk the requests to avoid URL length limits or PostgREST constraints
    const chunkSize = 100;
    for (let i = 0; i < channelIds.length; i += chunkSize) {
      const chunk = channelIds.slice(i, i + chunkSize);
      const { data: podData } = await adminDbClient
        .from("podcasts")
        .select("channel_id, show_name, description, thumbnail_url, subscriber_count, spotify_url, apple_url")
        .in("channel_id", chunk);
        
      if (podData) {
        podData.forEach(p => {
          if (p.channel_id) {
            if (p.show_name) channelMap.set(p.channel_id, p.show_name);
            if (p.description) channelDescMap.set(p.channel_id, p.description);
            if (p.thumbnail_url) channelThumbMap.set(p.channel_id, p.thumbnail_url);
            if (p.subscriber_count !== undefined && p.subscriber_count !== null) {
              channelSubMap.set(p.channel_id, p.subscriber_count);
            }
            if (p.spotify_url) channelSpotifyMap.set(p.channel_id, p.spotify_url);
            if (p.apple_url) channelAppleMap.set(p.channel_id, p.apple_url);
          }
        });
      }
    }
  }

  return filteredData.map(p => ({
    ...p,
    channel_name: channelMap.get(p.channel_id) || "YouTube Channel",
    channel_description: channelDescMap.get(p.channel_id) || "",
    channel_thumbnail_url: channelThumbMap.get(p.channel_id) || null,
    subscriber_count: channelSubMap.get(p.channel_id) || 0,
    spotify_url: (p as any).spotify_url || channelSpotifyMap.get(p.channel_id) || null,
    apple_url: (p as any).apple_url || (p as any).apple_podcasts_url || channelAppleMap.get(p.channel_id) || null,
    podcast_history: p.podcast_history || []
  }));
}

const getCachedLabsPlaylists = unstable_cache(
  async (statusKey: string) => fetchLabsPlaylistsFromDb(statusKey),
  ["labs-playlists"],
  { revalidate: 1800, tags: ["labs-playlists"] }
);

export async function getLabsPlaylists(statusIn?: string[]) {
  const statusKey = statusIn && statusIn.length > 0 ? [...statusIn].sort().join(',') : '';
  return getCachedLabsPlaylists(statusKey);
}

export async function addOrUpdatePlaylistRank(inputData: any) {
  try {
    const adminDbClient = getAdminClient();
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) throw new Error("Missing YouTube API Key");

    const playlistUrlOrId = inputData.playlistUrlOrId.trim();
    let playlistId = playlistUrlOrId;

    if (playlistUrlOrId.includes("list=")) {
      const url = new URL(playlistUrlOrId);
      playlistId = url.searchParams.get("list") || playlistId;
    }

    // 1. Fetch Playlist Info
    const pRes = await fetch(`https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&id=${playlistId}&key=${apiKey}`);
    const pData = await pRes.json();
    if (!pData.items || pData.items.length === 0) {
      throw new Error("Playlist not found on YouTube.");
    }

    const snippet = pData.items[0].snippet;
    const showName = inputData.title || snippet.title;
    const description = inputData.description || snippet.description;
    const channelId = inputData.channelId || snippet.channelId;
    const thumbnailUrl = snippet.thumbnails?.maxres?.url || snippet.thumbnails?.standard?.url || snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || null;

    // Immediate Shorts Title Check: Avoid consuming quota if obviously a shorts playlist
    if (/shorts/i.test(showName) || /#shorts/i.test(description)) {
      await adminDbClient.from("playlist_podcasts").upsert({
        playlist_id: playlistId,
        channel_id: channelId,
        show_name: showName,
        description: description,
        thumbnail_url: thumbnailUrl,
        status: 'rejected_shorts',
        is_included: false,
        updated_at: new Date().toISOString()
      }, { onConflict: 'playlist_id' });
      return { success: true, is_shorts_playlist: true, playlistId };
    }

    // Immediate Music / Songs / Jukebox Check: Disqualify music tracks and movie songs to preserve podcast authenticity
    const isMusicChannel = channelId === 'UCFFbwnve3yF62-tVXkTyHqg'; // Zee Music Company, etc.
    const musicTitleRegex = /\b(movie songs?|video songs?|audio songs?|full album|jukebox|soundtrack|song promo|official song|lyrical video|audio tracks?|full movie songs?|bhojpuri songs?|punjabi songs?|tamil songs?|telugu songs?|hindi songs?|marathi songs?|devotional songs?|dj remix|bhajan jukebox|aarti sangrah|romantic songs?|patriotic songs?|new bollywood songs?|lofi songs?)\b/i;

    if (isMusicChannel || musicTitleRegex.test(showName)) {
      await adminDbClient.from("playlist_podcasts").upsert({
        playlist_id: playlistId,
        channel_id: channelId,
        show_name: showName,
        description: description,
        thumbnail_url: thumbnailUrl,
        status: 'rejected_music',
        is_included: false,
        updated_at: new Date().toISOString()
      }, { onConflict: 'playlist_id' });
      return { success: true, is_music_playlist: true, playlistId };
    }

    let defaultLanguage = 'Unknown';
    let defaultCountry = 'Unknown';
    let defaultGenre = 'General';

    if (channelId) {
      // Fetch channel statistics to update subscriber count
      try {
        const cRes = await fetch(`https://www.googleapis.com/youtube/v3/channels?part=statistics,snippet&id=${channelId}&key=${apiKey}`);
        const cData = await cRes.json();
        
        if (cData.items && cData.items.length > 0) {
          const channelStats = cData.items[0];
          const subCount = parseInt(channelStats.statistics?.subscriberCount || '0');
          const channelThumb = channelStats.snippet?.thumbnails?.high?.url || channelStats.snippet?.thumbnails?.default?.url;
          
          await adminDbClient.from("podcasts").upsert({
            channel_id: channelId,
            show_name: inputData.channelName || showName,
            subscriber_count: subCount,
            thumbnail_url: channelThumb || thumbnailUrl,
            ...(inputData.spotifyUrl !== undefined ? { spotify_url: inputData.spotifyUrl || null } : {}),
            ...(inputData.appleUrl !== undefined ? { apple_url: inputData.appleUrl || null } : {}),
            updated_at: new Date().toISOString()
          }, { onConflict: 'channel_id' });
        }
      } catch (err) {
        console.error("Failed to fetch/upsert channel stats:", err);
      }

      const { data: existingPlaylist } = await adminDbClient
        .from("playlist_podcasts")
        .select("primary_language, country, genre")
        .eq("playlist_id", playlistId)
        .maybeSingle();

      if (existingPlaylist && existingPlaylist.genre && existingPlaylist.genre !== 'General') {
        defaultGenre = normalizeGenre(existingPlaylist.genre);
      } else {
        const { data: pod } = await adminDbClient
          .from("podcasts")
          .select("primary_language, country, genre")
          .eq("channel_id", channelId)
          .maybeSingle();
        if (pod && pod.genre) defaultGenre = normalizeGenre(pod.genre);
      }

      if (existingPlaylist && existingPlaylist.primary_language && existingPlaylist.primary_language !== 'Unknown') {
        defaultLanguage = existingPlaylist.primary_language;
      } else {
        const { data: pod } = await adminDbClient
          .from("podcasts")
          .select("primary_language, country, genre")
          .eq("channel_id", channelId)
          .maybeSingle();
        if (pod && pod.primary_language) defaultLanguage = pod.primary_language;
      }

      if (existingPlaylist && existingPlaylist.country && existingPlaylist.country !== 'Unknown') {
        defaultCountry = existingPlaylist.country;
      } else {
        const { data: pod } = await adminDbClient
          .from("podcasts")
          .select("primary_language, country, genre")
          .eq("channel_id", channelId)
          .maybeSingle();
        if (pod && pod.country) defaultCountry = pod.country;
      }
    }

    // 2. Fetch Playlist Items for stats
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let totalEpisodes = 0;
    let latestEpisodeDate: string | null = null;
    let averageDaysBetween = 0;
    let vDataLength = 0;
    
    let allPlaylistItems: any[] = [];
    let pageToken = '';
    let pageCount = 0;
    const MAX_PAGES = 50; // Max 2500 items to avoid rate limits and capture the end of large playlists
    
    if (inputData.fastRefresh && channelId) {
      try {
        const tRes = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=id&playlistId=${playlistId}&maxResults=1&key=${apiKey}`);
        const tData = await tRes.json();
        totalEpisodes = tData.pageInfo?.totalResults || 0;
        
        const uploadsPlaylistId = "UU" + channelId.substring(2);
        const itemsRes = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails,snippet&playlistId=${uploadsPlaylistId}&maxResults=50&key=${apiKey}`);
        const itemsData = await itemsRes.json();
        
        if (itemsData.items) {
          allPlaylistItems = itemsData.items;
        }
      } catch (err) {
         console.error("Fast refresh failed, falling back to full fetch", err);
      }
    }
    
    // Fetch up to 50 most recent playlist items to strictly preserve YouTube API daily quota (1 quota unit instead of up to 50)
    if (allPlaylistItems.length === 0) {
      const itemsRes = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails,snippet&playlistId=${playlistId}&maxResults=50&key=${apiKey}`);
      const itemsData = await itemsRes.json();
      
      if (itemsData.items && itemsData.items.length > 0) {
        allPlaylistItems = itemsData.items;
        totalEpisodes = itemsData.pageInfo?.totalResults || allPlaylistItems.length;
      }
    }

    if (allPlaylistItems.length > 0) {
      // Sort all fetched items by publishedAt descending to get the newest 50
      allPlaylistItems.sort((a, b) => new Date(b.snippet.publishedAt).getTime() - new Date(a.snippet.publishedAt).getTime());
      
      // Take top 50 most recent
      const recentItems = allPlaylistItems.slice(0, 50);
      
      latestEpisodeDate = recentItems[0].snippet.publishedAt;
      
      const videoIds = recentItems.map((i: any) => i.contentDetails.videoId).join(',');
      const vRes = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=statistics,contentDetails&id=${videoIds}&key=${apiKey}`);
      const vData = await vRes.json();
      vDataLength = vData.items ? vData.items.length : 0;

      let shortsCount = 0;

      if (vData.items) {
        for (const v of vData.items) {
          totalViews += parseInt(v.statistics?.viewCount || '0');
          totalLikes += parseInt(v.statistics?.likeCount || '0');
          totalComments += parseInt(v.statistics?.commentCount || '0');

          // Parse duration for Shorts detection
          const duration = v.contentDetails?.duration || '';
          const match = duration.match(/PT(\d+H)?(\d+M)?(\d+S)?/);
          if (match) {
            const h = (parseInt(match[1]) || 0) * 3600;
            const m = (parseInt(match[2]) || 0) * 60;
            const s = (parseInt(match[3]) || 0);
            const totalSeconds = h + m + s;
            // A short is typically <= 60s. Give a small buffer (65s) for YT parsing anomalies
            if (totalSeconds <= 65) {
              shortsCount++;
            }
          }
        }
      }

      // Check if > 50% are Shorts
      if (vDataLength > 0 && (shortsCount / vDataLength) > 0.5) {
        // Intercept: this is a Shorts playlist
        await adminDbClient.from("playlist_podcasts").upsert({
          playlist_id: playlistId,
          channel_id: channelId,
          show_name: showName,
          description: description,
          thumbnail_url: thumbnailUrl,
          status: 'rejected_shorts', // Flag as rejected
          updated_at: new Date().toISOString()
        }, { onConflict: 'playlist_id' });
        
        return { success: true, is_shorts_playlist: true, playlistId };
      }

      // Calculate average days between episodes (up to 50 recent)
      if (recentItems.length > 1) {
        const firstDate = new Date(recentItems[0].snippet.publishedAt).getTime();
        const lastDate = new Date(recentItems[recentItems.length - 1].snippet.publishedAt).getTime();
        const diffDays = Math.abs(firstDate - lastDate) / (1000 * 3600 * 24);
        averageDaysBetween = diffDays / (recentItems.length - 1);
      }
    }

    const numSampled = vDataLength > 0 ? vDataLength : 1;
    const avgViews = totalViews / numSampled;
    const avgLikes = totalLikes / numSampled;
    const avgComments = totalComments / numSampled;

    // 3. Score calculation
    const scoreInput: PlaylistScoreInput = {
      playlist_id: playlistId,
      total_episodes: totalEpisodes,
      latest_episode_date: latestEpisodeDate,
      average_days_between_episodes: averageDaysBetween,
      total_views: totalViews,
      average_views_per_episode: avgViews,
      average_likes_per_episode: avgLikes,
      average_comments_per_episode: avgComments,
      manual_boost: parseFloat(inputData.manualBoost || '0'),
      manual_penalty: parseFloat(inputData.manualPenalty || '0'),
      show_name: showName,
      description: description,
      sample_video_titles: allPlaylistItems.slice(0, 50).map((i: any) => i.snippet.title),
    };

    const { final_score, breakdown, explanations } = calculatePlaylistScore(scoreInput);
    
    // Inject latest 5 video IDs into explanations so frontend can fetch them instantly without playlist pagination
    const latestVideoIds = allPlaylistItems.slice(0, 5).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
    const updatedExplanations = {
      ...explanations,
      latest_video_ids: latestVideoIds,
      sample_videos: allPlaylistItems.slice(0, 5).map((i: any) => ({ title: i.snippet?.title, description: i.snippet?.description }))
    };

    // 4. Check if it exists and Upsert DB
    const { data: existing } = await adminDbClient
      .from("playlist_podcasts")
      .select("playlist_id")
      .eq("playlist_id", playlistId)
      .maybeSingle();
    const wasUpdated = !!existing;

    const { error } = await adminDbClient
      .from("playlist_podcasts")
      .upsert({
        playlist_id: playlistId,
        channel_id: channelId,
        show_name: showName,
        description: description,
        thumbnail_url: thumbnailUrl,
        primary_language: inputData.language || defaultLanguage,
        country: inputData.country || defaultCountry,
        genre: normalizeGenre(inputData.genre || defaultGenre),
        total_episodes: totalEpisodes,
        latest_episode_date: latestEpisodeDate,
        average_days_between_episodes: averageDaysBetween,
        total_views: totalViews,
        average_views_per_episode: avgViews,
        average_likes_per_episode: avgLikes,
        average_comments_per_episode: avgComments,
        manual_boost: scoreInput.manual_boost,
        manual_penalty: scoreInput.manual_penalty,
        is_included: inputData.isIncluded !== false,
        notes: inputData.notes || '',
        final_score: final_score,
        score_breakdown: breakdown,
        explanations: updatedExplanations
      }, { onConflict: 'playlist_id' });

    if (error) throw error;

    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
    const ninetyDaysAgoStr = ninetyDaysAgo.toISOString();
    const isDisqualified = !latestEpisodeDate || new Date(latestEpisodeDate) < ninetyDaysAgo;

    const { count } = await adminDbClient
      .from("playlist_podcasts")
      .select("*", { count: 'exact', head: true })
      .gt("final_score", final_score)
      .eq("is_included", true)
      .gte("latest_episode_date", ninetyDaysAgoStr)
      .gte("total_episodes", 6);

    const calculatedRank = (count || 0) + 1;

    try {
      updateTag("labs-playlists");
      revalidatePath("/labs");
      revalidatePath("/");
      revalidatePath("/rankings");
      revalidatePath("/dashboard");
    } catch (e) {
      // Ignore static generation store missing error during ingestion scripts
    }
    return { 
      success: true,
      playlist_id: playlistId,
      show_name: showName,
      final_score: final_score,
      global_rank: isDisqualified ? null : calculatedRank,
      is_disqualified: isDisqualified,
      was_updated: wasUpdated
    };
  } catch (err: any) {
    console.error("Error in addOrUpdatePlaylistRank:", err);
    return { success: false, error: err.message };
  }
}

export async function deleteLabsPlaylist(playlistId: string) {
  try {
    const { adminDbClient } = await requireLabsAdmin();
    const { error } = await adminDbClient
      .from("playlist_podcasts")
      .delete()
      .eq("playlist_id", playlistId);
      
    if (error) throw error;
    
    updateTag("labs-playlists");
    revalidatePath("/labs");
    revalidatePath("/");
    revalidatePath("/rankings");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: any) {
    console.error("Error deleting playlist:", err);
    return { success: false, error: err.message };
  }
}

export async function fetchPlaylistSampleVideos(playlistId: string) {
  try {
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) throw new Error("Missing YouTube API Key");

    const adminDbClient = getAdminClient();
    const { data } = await adminDbClient.from("playlist_podcasts").select("explanations, channel_id").eq("playlist_id", playlistId).single();
    
    let videoIdsStr = "";
    
    // 1. Live Fetch: Try to get the channel's actual latest uploads (this is guaranteed to be newest first)
    if (data?.channel_id) {
      try {
        const uploadsPlaylistId = "UU" + data.channel_id.substring(2);
        const itemsRes = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${uploadsPlaylistId}&maxResults=5&key=${apiKey}`);
        const itemsData = await itemsRes.json();
        if (itemsData.items && itemsData.items.length > 0) {
          videoIdsStr = itemsData.items.map((item: any) => item.contentDetails.videoId).join(',');
        }
      } catch (e) {
        // Fallback below
      }
    }
    
    // 2. Cache Fallback: If live fetch failed, use cached ids from ingestion
    if (!videoIdsStr && data?.explanations?.latest_video_ids && data.explanations.latest_video_ids.length > 0) {
      videoIdsStr = data.explanations.latest_video_ids.join(',');
    } 
    
    // 3. Absolute Fallback: Fetch playlist items (often returns oldest first depending on creator sorting)
    if (!videoIdsStr) {
      const itemsRes = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${playlistId}&maxResults=5&key=${apiKey}`);
      const itemsData = await itemsRes.json();
      
      if (!itemsData.items || itemsData.items.length === 0) {
        return { success: true, videos: [] };
      }
      videoIdsStr = itemsData.items.map((item: any) => item.contentDetails.videoId).join(',');
    }

    if (videoIdsStr) {
      const vRes = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${videoIdsStr}&key=${apiKey}`);
      const vData = await vRes.json();
      
      if (vData.items) {
        // Sort them by published date descending to ensure newest first
        const sortedItems = vData.items.sort((a: any, b: any) => new Date(b.snippet.publishedAt).getTime() - new Date(a.snippet.publishedAt).getTime());
        
        const videos = sortedItems.map((vStat: any) => ({
          title: vStat.snippet.title,
          videoId: vStat.id,
          thumbnail: vStat.snippet.thumbnails?.maxres?.url || vStat.snippet.thumbnails?.standard?.url || vStat.snippet.thumbnails?.high?.url || vStat.snippet.thumbnails?.medium?.url || vStat.snippet.thumbnails?.default?.url,
          publishedAt: vStat.snippet.publishedAt,
          views: parseInt(vStat.statistics?.viewCount || '0'),
          likes: parseInt(vStat.statistics?.likeCount || '0'),
          comments: parseInt(vStat.statistics?.commentCount || '0')
        }));
        return { success: true, videos };
      }
    }
    
    return { success: true, videos: [] };
  } catch (err: any) {
    console.error("Error fetching sample videos:", err);
    return { success: false, error: err.message };
  }
}
export async function updateLabsPlaylistGenre(playlistId: string, genre: string) {
  try {
    const { adminDbClient } = await requireLabsAdmin();
    const { error } = await adminDbClient
      .from("playlist_podcasts")
      .update({ genre: normalizeGenre(genre) })
      .eq("playlist_id", playlistId);
      
    if (error) throw error;
    
    updateTag("labs-playlists");
    revalidatePath("/labs");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function updateLabsPlaylistLanguage(playlistId: string, language: string) {
  try {
    const { adminDbClient } = await requireLabsAdmin();
    const { error } = await adminDbClient
      .from("playlist_podcasts")
      .update({ primary_language: language })
      .eq("playlist_id", playlistId);
      
    if (error) throw error;
    
    updateTag("labs-playlists");
    revalidatePath("/labs");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function updateLabsPlaylistBoost(playlistId: string, boost: number, penalty: number) {
  try {
    const { adminDbClient } = await requireLabsAdmin();
    const { data: p, error: fetchErr } = await adminDbClient
      .from("playlist_podcasts")
      .select("*")
      .eq("playlist_id", playlistId)
      .single();

    if (fetchErr || !p) throw new Error("Playlist not found");

    const scoreInput: PlaylistScoreInput = {
      playlist_id: p.playlist_id,
      total_episodes: p.total_episodes,
      latest_episode_date: p.latest_episode_date,
      average_days_between_episodes: p.average_days_between_episodes,
      total_views: p.total_views,
      average_views_per_episode: p.average_views_per_episode,
      average_likes_per_episode: p.average_likes_per_episode,
      average_comments_per_episode: p.average_comments_per_episode,
      manual_boost: boost,
      manual_penalty: penalty,
      show_name: p.show_name || "",
      description: p.description || "",
      sample_video_titles: p.sample_video_titles || []
    };

    const { final_score, breakdown, explanations } = calculatePlaylistScore(scoreInput);

    const updatedExplanations = {
      ...explanations,
      latest_video_ids: p.explanations?.latest_video_ids || []
    };

    const { error: updateErr } = await adminDbClient
      .from("playlist_podcasts")
      .update({
        manual_boost: boost,
        manual_penalty: penalty,
        final_score: final_score,
        score_breakdown: breakdown,
        explanations: updatedExplanations
      })
      .eq("playlist_id", playlistId);

    if (updateErr) throw updateErr;

    try {
      updateTag("labs-playlists");
      revalidatePath("/labs");
      revalidatePath("/");
      revalidatePath("/rankings");
      revalidatePath("/dashboard");
    } catch (e) {}

    return { success: true };
  } catch (err: any) {
    console.error("Error in updateLabsPlaylistBoost:", err);
    return { success: false, error: err.message };
  }
}

export async function updateLabsPlaylistPlatformLinks(
  channelId: string | null,
  spotifyUrl: string,
  appleUrl: string
) {
  try {
    const { adminDbClient } = await requireLabsAdmin();

    if (!channelId) {
      throw new Error("Missing channel_id for this show.");
    }

    const cleanSpotify = spotifyUrl.trim() || null;
    const cleanApple = appleUrl.trim() || null;

    const { error } = await adminDbClient
      .from("podcasts")
      .update({
        spotify_url: cleanSpotify,
        apple_url: cleanApple,
        updated_at: new Date().toISOString(),
      })
      .eq("channel_id", channelId);

    if (error) throw error;

    try {
      updateTag("labs-playlists");
      revalidatePath("/labs");
      revalidatePath("/");
      revalidatePath("/rankings");
      revalidatePath("/dashboard");
    } catch (e) {}

    return { success: true, spotifyUrl: cleanSpotify, appleUrl: cleanApple };
  } catch (err: any) {
    console.error("Error in updateLabsPlaylistPlatformLinks:", err);
    return { success: false, error: err.message };
  }
}

export async function discoverPodcastPlatformLinks(showName: string, channelDescription: string = '') {
  let appleUrl: string | null = null;
  let spotifyUrl: string | null = null;

  // 1. Scan channel description for Spotify link
  const spotifyMatch = (channelDescription || '').match(/https?:\/\/(open\.spotify\.com\/show\/[a-zA-Z0-9]+)/i);
  if (spotifyMatch) {
    spotifyUrl = `https://${spotifyMatch[1]}`;
  }

  // 2. Discover Apple Podcasts via iTunes Search API
  try {
    const cleanName = showName.replace(/podcast|show|hindi|all episodes/gi, '').trim() || showName;
    const itunesRes = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(cleanName)}&entity=podcast&limit=1`, {
      headers: { 'User-Agent': 'DPN-Ranker/1.0' }
    });
    if (itunesRes.ok) {
      const itunesData = await itunesRes.json();
      if (itunesData.results && itunesData.results.length > 0) {
        appleUrl = itunesData.results[0].trackViewUrl || null;
      }
    }
  } catch (err) {
    console.error("iTunes discovery failed:", err);
  }

  return { spotifyUrl, appleUrl };
}



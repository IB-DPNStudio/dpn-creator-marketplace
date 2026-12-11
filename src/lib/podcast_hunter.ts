import {
  INDIAN_SPOKEN_LANGUAGES,
  PODCAST_GENRES,
  PRIORITY_HUNT_LANGUAGES,
} from "./constants";
import { calculatePlaylistScore } from "./score_playlist";
import { classifyPodcastTier, type PodcastTier } from "./strategy_insights";

export type HuntMode = "regional_gaps" | "regional_all" | "whitespace_genres" | "all_tiers" | "custom";

export interface HuntQuerySpec {
  query: string;
  targetLanguage?: string;
  targetGenre?: string;
  targetTier?: PodcastTier;
}

export interface DiscoveredPodcastSummary {
  playlist_id: string;
  channel_id: string;
  show_name: string;
  primary_language: string;
  genre: string;
  tier: PodcastTier;
  subscriber_count: number;
  average_views_per_episode: number;
  aud_eff: number;
  final_score: number;
  total_episodes: number;
  thumbnail_url: string | null;
}

export interface HuntRunResult {
  queriesExecuted: number;
  estimatedQuotaUnits: number;
  rawPlaylistsSeen: number;
  skippedExistingOrBlocked: number;
  rejectedNonPodcast: number;
  discoveredCount: number;
  candidates: DiscoveredPodcastSummary[];
}

export const KNOWN_MUSIC_CHANNEL_IDS = new Set([
  "UCFFbwnve3yF62-tVXkTyHqg", // Zee Music Company
  "UCq-Fj5jknLsUf-MWSy4_brA", // T-Series
  "UC3MLnUsiLFq57KErkB9CENQ", // Sony Music India
  "UC_A7K2dXFsTMAciGmnNxy-Q", // Saregama Music
  "UCJrDMFOiOU48kbz8f6zE2FA", // Tips Official
  "UCbTLwN10NoCU4WDzLf1JMOA", // YRF
]);

export const MUSIC_TITLE_REGEX =
  /\b(movie songs?|video songs?|audio songs?|full album|jukebox|soundtrack|song promo|official song|lyrical video|audio tracks?|full movie songs?|bhojpuri songs?|punjabi songs?|tamil songs?|telugu songs?|hindi songs?|marathi songs?|devotional songs?|dj remix|bhajan jukebox|aarti sangrah|romantic songs?|patriotic songs?|new bollywood songs?|lofi songs?|mashup|unplugged cover|music video)\b/i;

export const SHORTS_REGEX = /(#shorts|\bshorts\b|\byoutube shorts\b|\breels\b)/i;

export const NEWS_CLIP_SPAM_REGEX =
  /\b(breaking news|news bulletin|headlines today|live news|top 100 news|morning news|afternoon bulletin|speed news)\b/i;

export const INDIAN_LANGUAGE_HUNT_MATRIX: Record<string, string[]> = {
  Marathi: ["Marathi podcast full episode", "मराठी पॉडकास्ट interview", "Marathi talk show podcast"],
  Tamil: ["Tamil podcast full episode", "தமிழ் பாட்காஸ்ட்", "Tamil conversation podcast"],
  Telugu: ["Telugu podcast interview", "తెలుగు పాడ్‌కాస్ట్", "Telugu talk show podcast"],
  Malayalam: ["Malayalam podcast full episode", "മലയാളം പോഡ്‌കാസ്റ്റ്", "Malayalam talk podcast"],
  Kannada: ["Kannada podcast interview", "ಕನ್ನಡ ಪಾಡ್‌ಕಾಸ್ಟ್", "Kannada talk show podcast"],
  Bengali: ["Bengali podcast full episode", "বাংলা পডকাস্ট", "Bangla podcast talk show"],
  Gujarati: ["Gujarati podcast interview", "ગુજરાતી પોડકાસ્ટ", "Gujarati talk show podcast"],
  Punjabi: ["Punjabi podcast full episode", "ਪੰਜਾਬੀ ਪੋਡਕਾਸਟ", "Punjabi talk show podcast"],
  Bhojpuri: ["Bhojpuri podcast full episode", "Bhojpuri interview talk show"],
  Haryanvi: ["Haryanvi podcast full episode", "Haryanvi interview talk show"],
  Assamese: ["Assamese podcast full episode", "অসমীয়া পডকাষ্ট"],
  Odia: ["Odia podcast full episode", "Odia talk show podcast"],
  Rajasthani: ["Rajasthani podcast interview", "Marwari Rajasthani podcast"],
  Konkani: ["Konkani podcast full episode", "Konkani talk show"],
  Maithili: ["Maithili podcast full episode", "Maithili talk show"],
  Kashmiri: ["Kashmiri podcast full episode", "Kashmiri conversation show"],
  Nepali: ["Nepali Indian podcast full episode", "Sikkim Darjeeling Nepali podcast"],
  Tulu: ["Tulu podcast interview", "Tulu talk show"],
  Manipuri: ["Manipuri Meitei podcast full episode", "Manipur podcast"],
  Dogri: ["Dogri podcast Jammu interview"],
  Santali: ["Santali podcast interview", "Santali talk show"],
  Bodo: ["Bodo podcast Assam interview"],
  Sindhi: ["Sindhi podcast interview India"],
  Hindi: ["Hindi podcast full episode 2025 2026", "indie hindi podcast india"],
  English: ["Indian English podcast full episode", "India business tech podcast playlist"],
  Urdu: ["Urdu Hindi literary podcast India", "Urdu storytelling podcast playlist"],
};

export function getQueriesForLanguage(lang: string): string[] {
  if (INDIAN_LANGUAGE_HUNT_MATRIX[lang]) return INDIAN_LANGUAGE_HUNT_MATRIX[lang];
  if (lang === "Panjabi") return INDIAN_LANGUAGE_HUNT_MATRIX.Punjabi;
  return [`${lang} podcast India`, `${lang} interview talk show`];
}

export const WHITESPACE_GENRE_QUERIES: Record<string, string[]> = {
  "Business & Finance": ["Indian finance startup podcast playlist", "business podcast India founders"],
  Technology: ["Indian tech AI startup podcast playlist", "developer engineering podcast India"],
  Defence: ["India defence geopolitics podcast playlist", "military history India podcast"],
  History: ["Indian history podcast playlist", "ancient India history podcast episodes"],
  "Health & Fitness": ["India health nutrition longevity podcast playlist", "wellness podcast India"],
  "Crime and Thriller": ["Indian true crime podcast playlist", "true crime India storytelling podcast"],
  Politics: ["Indian politics policy podcast playlist", "public policy India podcast"],
  Science: ["India science space ISRO podcast playlist", "science explained podcast India"],
  "True Stories": ["Indian real stories podcast playlist", "real life stories podcast India"],
  "Religion & Spirituality": ["Indian spirituality vedanta podcast playlist", "Gita philosophy podcast India"],
  Astrology: ["Vedic astrology jyotish podcast playlist India"],
  Cinema: ["Indian cinema filmmaking podcast playlist", "Bollywood screenplay podcast"],
};

const TIER_DIVERSITY_QUERIES: HuntQuerySpec[] = [
  { query: "indie indian podcast full episodes", targetTier: "Rising Stars" },
  { query: "regional language podcast India interview", targetTier: "Rising Stars" },
  { query: "top Indian video podcast playlist 2025 2026", targetTier: "Mainstream" },
  { query: "Indian entrepreneur creator podcast episodes", targetTier: "Mainstream" },
  { query: "best Indian podcasts long form conversation", targetTier: "Heavyweights" },
];

export function parseIso8601DurationSeconds(iso?: string | null): number {
  if (!iso) return 0;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return 0;
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  return hours * 3600 + mins * 60 + secs;
}

const EXTRA_LANG_KEYWORD_PATTERNS: Array<[RegExp, string]> = INDIAN_SPOKEN_LANGUAGES.filter(
  (l) => !["Hindi", "English"].includes(l)
).map((lang) => {
  const escaped = lang.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return [new RegExp(`\\b${escaped}\\b`, "i"), lang];
});

export function inferIndianLanguage(text: string, fallback = "Hindi"): string {
  const combined = text || "";
  const lower = combined.toLowerCase();

  // Check Devanagari script sub-languages before defaulting to Hindi
  if (/[\u0900-\u097F]/.test(combined)) {
    if (/\b(marathi|मराठी|pune|mumbai|maharashtra)\b/i.test(combined)) return "Marathi";
    if (/\b(bhojpuri|भोजपुरी)\b/i.test(combined)) return "Bhojpuri";
    if (/\b(maithili|मैथिली)\b/i.test(combined)) return "Maithili";
    if (/\b(konkani|कोंकणी)\b/i.test(combined)) return "Konkani";
    if (/\b(nepali|नेपाली)\b/i.test(combined)) return "Nepali";
    if (/\b(haryanvi|हरियाणवी)\b/i.test(combined)) return "Haryanvi";
    if (/\b(rajasthani|राजस्थानी|marwari|मारवाड़ी)\b/i.test(combined)) return "Rajasthani";
    if (/\b(dogri|डोगरी)\b/i.test(combined)) return "Dogri";
    if (/\b(sanskrit|संस्कृत)\b/i.test(combined)) return "Sanskrit";
    return "Hindi";
  }
  if (/[\u0B80-\u0BFF]/.test(combined)) return "Tamil";
  if (/[\u0C00-\u0C7F]/.test(combined)) return "Telugu";
  if (/[\u0D00-\u0D7F]/.test(combined)) return "Malayalam";
  if (/[\u0C80-\u0CFF]/.test(combined)) return "Kannada";
  if (/[\u0980-\u09FF]/.test(combined)) {
    return /\b(assamese|অসমীয়া)\b/i.test(combined) ? "Assamese" : "Bengali";
  }
  if (/[\u0A80-\u0AFF]/.test(combined)) return "Gujarati";
  if (/[\u0A00-\u0A7F]/.test(combined)) return "Punjabi";
  if (/[\u0B00-\u0B7F]/.test(combined)) return "Odia";
  if (/[\u1C50-\u1C7F]/.test(combined)) return "Santali";
  if (/[\uABC0-\uABFF]/.test(combined)) return "Meitei";

  if (/\b(panjabi|punjabi)\b/.test(lower)) return "Punjabi";
  if (/\bbangla\b/.test(lower)) return "Bengali";
  if (/\boriya\b/.test(lower)) return "Odia";
  if (/\bcoorgi|kodava\b/.test(lower)) return "Coorgi (Kodava)";
  for (const [rx, lang] of EXTRA_LANG_KEYWORD_PATTERNS) {
    if (rx.test(lower)) return lang;
  }
  if (/\b(hindi|hinglish)\b/.test(lower)) return "Hindi";
  if (/\benglish\b/.test(lower)) return "English";

  // Avoid mislabeling Hindi/English shows returned on regional queries if no regional cue appeared
  if (fallback && !["Hindi", "English"].includes(fallback)) {
    return "Hindi";
  }
  return fallback;
}

export function inferPodcastGenre(text: string, fallback = "Interview & Talk Shows"): string {
  const lower = (text || "").toLowerCase();
  const rules: Array<[RegExp, string]> = [
    [/\b(finance|stock|invest|startup|founder|entrepreneur|business|money|vc|marketing)\b/, "Business & Finance"],
    [/\b(tech|ai|software|coding|developer|engineering|saas|cyber)\b/, "Technology"],
    [/\b(defence|military|army|navy|geopolitics|strateg|security|war)\b/, "Defence"],
    [/\b(history|ancient|empire|mughal|freedom|heritage)\b/, "History"],
    [/\b(politic|election|parliament|policy|governance|minister)\b/, "Politics"],
    [/\b(news|current affairs|journalis|world affairs)\b/, "News & Current Affairs"],
    [/\b(crime|murder|mystery|thriller|detective|investigation)\b/, "Crime and Thriller"],
    [/\b(horror|ghost|paranormal|haunted|scary)\b/, "Horror"],
    [/\b(health|fitness|nutrition|doctor|mental health|gym|medical|wellness)\b/, "Health & Fitness"],
    [/\b(spiritual|vedanta|gita|bhakti|meditation|astrology|jyotish|religion|dharma)\b/, "Religion & Spirituality"],
    [/\b(astrolog|jyotish|zodiac|horoscope|kundli)\b/, "Astrology"],
    [/\b(comedy|roast|standup|funny|humor|satire)\b/, "Comedy & Entertainment"],
    [/\b(cricket|ipl|football|sports|athlete|olympic)\b/, "Sports"],
    [/\b(cinema|movie|film|bollywood|tollywood|kollywood|actor|director)\b/, "Cinema"],
    [/\b(science|isro|physics|space|cosmos|biology)\b/, "Science"],
    [/\b(travel|backpack|solo trip|destination)\b/, "Travel"],
    [/\b(gaming|esports|gamer)\b/, "Gaming"],
    [/\b(auto|car|bike|ev|motorsport)\b/, "Automobile"],
    [/\b(true stor|real stor|biography|life journey)\b/, "True Stories"],
  ];

  for (const [rx, genre] of rules) {
    if (rx.test(lower) && PODCAST_GENRES.includes(genre)) {
      return genre;
    }
  }
  return PODCAST_GENRES.includes(fallback) ? fallback : "Interview & Talk Shows";
}

export function isAuthenticallyPodcastTitle(title: string, description: string, channelId?: string): boolean {
  if (channelId && KNOWN_MUSIC_CHANNEL_IDS.has(channelId)) return false;
  if (SHORTS_REGEX.test(title) || /#shorts/i.test(description)) return false;
  if (MUSIC_TITLE_REGEX.test(title)) return false;
  if (NEWS_CLIP_SPAM_REGEX.test(title) && !/podcast|talk|show|unfiltered|conversation/i.test(title)) {
    return false;
  }
  return true;
}

export function buildHuntQueryPlan(options: {
  mode: HuntMode;
  languageCounts?: Record<string, number>;
  genreCounts?: Record<string, number>;
  targetLanguage?: string;
  targetGenre?: string;
  customKeyword?: string;
  maxQueries?: number;
  queriesPerLanguage?: number;
}): HuntQuerySpec[] {
  const maxQueries = Math.max(1, Math.min(options.maxQueries ?? 4, 150));
  const perLangCap = Math.max(1, options.queriesPerLanguage ?? 3);
  const plan: HuntQuerySpec[] = [];

  if (options.mode === "custom" && options.customKeyword?.trim()) {
    const base = options.customKeyword.trim();
    plan.push({
      query: /podcast/i.test(base) ? base : `${base} podcast India`,
      targetLanguage: options.targetLanguage && options.targetLanguage !== "All" ? options.targetLanguage : undefined,
      targetGenre: options.targetGenre && options.targetGenre !== "All" ? options.targetGenre : undefined,
    });
    if (maxQueries > 1) {
      plan.push({
        query: `${base} full episode interview`,
        targetLanguage: options.targetLanguage && options.targetLanguage !== "All" ? options.targetLanguage : undefined,
        targetGenre: options.targetGenre && options.targetGenre !== "All" ? options.targetGenre : undefined,
      });
    }
    return plan.slice(0, maxQueries);
  }

  if (options.mode === "regional_gaps" || options.mode === "regional_all") {
    const baseLangs =
      options.mode === "regional_all"
        ? [
            ...PRIORITY_HUNT_LANGUAGES,
            ...INDIAN_SPOKEN_LANGUAGES.filter((l) => !PRIORITY_HUNT_LANGUAGES.includes(l)),
          ]
        : PRIORITY_HUNT_LANGUAGES;
    const orderedLangs =
      options.targetLanguage && options.targetLanguage !== "All"
        ? [options.targetLanguage, ...baseLangs.filter((l) => l !== options.targetLanguage)]
        : [...baseLangs].sort(
            (a, b) => (options.languageCounts?.[a] || 0) - (options.languageCounts?.[b] || 0)
          );

    for (const lang of orderedLangs) {
      const queries = getQueriesForLanguage(lang).slice(0, perLangCap);
      for (const q of queries) {
        if (plan.length < maxQueries) {
          plan.push({ query: q, targetLanguage: lang });
        }
      }
      if (plan.length >= maxQueries) break;
    }
    return plan.slice(0, maxQueries);
  }

  if (options.mode === "whitespace_genres") {
    const genres = Object.keys(WHITESPACE_GENRE_QUERIES);
    const orderedGenres =
      options.targetGenre && options.targetGenre !== "All"
        ? [options.targetGenre, ...genres.filter((g) => g !== options.targetGenre)]
        : [...genres].sort((a, b) => (options.genreCounts?.[a] || 0) - (options.genreCounts?.[b] || 0));

    for (const genre of orderedGenres) {
      const queries = WHITESPACE_GENRE_QUERIES[genre] || [`India ${genre} podcast`];
      for (const q of queries) {
        if (plan.length < maxQueries) {
          plan.push({
            query: options.targetLanguage && options.targetLanguage !== "All" ? `${q} ${options.targetLanguage}` : q,
            targetLanguage: options.targetLanguage && options.targetLanguage !== "All" ? options.targetLanguage : undefined,
            targetGenre: genre,
          });
        }
      }
      if (plan.length >= maxQueries) break;
    }
    return plan.slice(0, maxQueries);
  }

  // all_tiers default sweep: mix Tier diversity + thinnest regional language + whitespace genre
  const thinLang = Object.keys(INDIAN_LANGUAGE_HUNT_MATRIX).sort(
    (a, b) => (options.languageCounts?.[a] || 0) - (options.languageCounts?.[b] || 0)
  )[0];
  if (thinLang && INDIAN_LANGUAGE_HUNT_MATRIX[thinLang]?.[0]) {
    plan.push({ query: INDIAN_LANGUAGE_HUNT_MATRIX[thinLang][0], targetLanguage: thinLang });
  }
  const thinGenre = Object.keys(WHITESPACE_GENRE_QUERIES).sort(
    (a, b) => (options.genreCounts?.[a] || 0) - (options.genreCounts?.[b] || 0)
  )[0];
  if (thinGenre && WHITESPACE_GENRE_QUERIES[thinGenre]?.[0]) {
    plan.push({ query: WHITESPACE_GENRE_QUERIES[thinGenre][0], targetGenre: thinGenre });
  }
  for (const tq of TIER_DIVERSITY_QUERIES) {
    if (plan.length < maxQueries) plan.push(tq);
  }
  return plan.slice(0, maxQueries);
}

/**
 * Executes a quota-bounded discovery sweep against YouTube Data API v3,
 * filtering out known/blocked shows, Shorts, music jukeboxes, shallow playlists (<6 eps),
 * stale playlists (>90 days), and short-form video lists (<8 min avg duration).
 */
export async function executePodcastHuntSweep(params: {
  apiKey: string;
  adminDbClient: any;
  queryPlan: HuntQuerySpec[];
  dryRun?: boolean;
}): Promise<HuntRunResult> {
  const { apiKey, adminDbClient, queryPlan, dryRun = false } = params;

  // 1. Pre-load existing & rejected playlist IDs at zero YouTube quota cost
  const { data: existingRows, error: existingErr } = await adminDbClient
    .from("playlist_podcasts")
    .select("playlist_id");
  if (existingErr) throw existingErr;

  const knownPlaylistIds = new Set<string>((existingRows || []).map((r: any) => r.playlist_id));

  let estimatedQuotaUnits = 0;
  let rawPlaylistsSeen = 0;
  let skippedExistingOrBlocked = 0;
  let rejectedNonPodcast = 0;

  const candidateSpecs = new Map<string, HuntQuerySpec>();

  // 2. Run search.list (100 units per query)
  for (const spec of queryPlan) {
    const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
    searchUrl.searchParams.set("part", "snippet");
    searchUrl.searchParams.set("type", "playlist");
    searchUrl.searchParams.set("regionCode", "IN");
    searchUrl.searchParams.set("maxResults", "25");
    searchUrl.searchParams.set("q", spec.query);
    searchUrl.searchParams.set("key", apiKey);

    const res = await fetch(searchUrl.toString(), { cache: "no-store" });
    estimatedQuotaUnits += 100;
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json?.error?.message || `YouTube search failed (${res.status})`);
    }

    for (const item of json.items || []) {
      const playlistId = item?.id?.playlistId;
      if (!playlistId) continue;
      rawPlaylistsSeen += 1;

      if (knownPlaylistIds.has(playlistId) || candidateSpecs.has(playlistId)) {
        skippedExistingOrBlocked += 1;
        continue;
      }

      const title = item?.snippet?.title || "";
      const desc = item?.snippet?.description || "";
      const chId = item?.snippet?.channelId || "";

      if (!isAuthenticallyPodcastTitle(title, desc, chId)) {
        rejectedNonPodcast += 1;
        continue;
      }

      candidateSpecs.set(playlistId, spec);
    }
  }

  const candidateIds = Array.from(candidateSpecs.keys());
  if (candidateIds.length === 0) {
    return {
      queriesExecuted: queryPlan.length,
      estimatedQuotaUnits,
      rawPlaylistsSeen,
      skippedExistingOrBlocked,
      rejectedNonPodcast,
      discoveredCount: 0,
      candidates: [],
    };
  }

  // 3. Batch-fetch playlists details (50 per 1 quota unit!)
  const playlistMeta = new Map<string, any>();
  for (let i = 0; i < candidateIds.length; i += 50) {
    const chunk = candidateIds.slice(i, i + 50);
    const pUrl = `https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&id=${chunk.join(",")}&key=${apiKey}`;
    const pRes = await fetch(pUrl, { cache: "no-store" });
    estimatedQuotaUnits += 1;
    const pJson = await pRes.json();
    for (const item of pJson.items || []) {
      playlistMeta.set(item.id, item);
    }
  }

  // Keep valid depth (>= 6 items) playlists before inspecting episodes
  const qualifiedPlaylists = Array.from(playlistMeta.values()).filter((p) => {
    const count = Number(p?.contentDetails?.itemCount || 0);
    if (count < 6) {
      rejectedNonPodcast += 1;
      return false;
    }
    const title = p?.snippet?.title || "";
    const desc = p?.snippet?.description || "";
    const chId = p?.snippet?.channelId || "";
    if (!isAuthenticallyPodcastTitle(title, desc, chId)) {
      rejectedNonPodcast += 1;
      return false;
    }
    return true;
  });

  // Cap deep episode inspection per interactive run to protect quota cleanly (max 15 new shows per sweep)
  const toInspect = qualifiedPlaylists.slice(0, 15);

  // 4. Batch-fetch channel subscriber counts (50 per 1 quota unit!)
  const uniqueChannelIds = [...new Set(toInspect.map((p) => p?.snippet?.channelId).filter(Boolean))];
  const channelMap = new Map<string, any>();
  for (let i = 0; i < uniqueChannelIds.length; i += 50) {
    const chunk = uniqueChannelIds.slice(i, i + 50);
    const cUrl = `https://www.googleapis.com/youtube/v3/channels?part=statistics,snippet&id=${chunk.join(",")}&key=${apiKey}`;
    const cRes = await fetch(cUrl, { cache: "no-store" });
    estimatedQuotaUnits += 1;
    const cJson = await cRes.json();
    for (const ch of cJson.items || []) {
      channelMap.set(ch.id, ch);
    }
  }

  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

  const discovered: DiscoveredPodcastSummary[] = [];

  // 5. Inspect 1st page of episodes (up to 25 items) + video stats/duration (1 + 1 units per candidate)
  for (const pItem of toInspect) {
    const playlistId = pItem.id as string;
    const snippet = pItem.snippet;
    const spec = candidateSpecs.get(playlistId)!;
    const channelId = snippet.channelId as string;
    const channelObj = channelMap.get(channelId);
    const subscriberCount = Number(channelObj?.statistics?.subscriberCount || 0);

    const itemsUrl = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${playlistId}&maxResults=25&key=${apiKey}`;
    const itemsRes = await fetch(itemsUrl, { cache: "no-store" });
    estimatedQuotaUnits += 1;
    const itemsJson = await itemsRes.json();
    const videoIds = (itemsJson.items || [])
      .map((it: any) => it?.contentDetails?.videoId)
      .filter(Boolean)
      .slice(0, 25);

    if (videoIds.length < 6) {
      rejectedNonPodcast += 1;
      continue;
    }

    const vUrl = `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet,contentDetails&id=${videoIds.join(",")}&key=${apiKey}`;
    const vRes = await fetch(vUrl, { cache: "no-store" });
    estimatedQuotaUnits += 1;
    const vJson = await vRes.json();
    const videos = vJson.items || [];
    if (videos.length < 4) {
      rejectedNonPodcast += 1;
      continue;
    }

    let totalDurationSec = 0;
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    const dates: number[] = [];
    const sampleTitles: string[] = [];

    for (const v of videos) {
      totalDurationSec += parseIso8601DurationSeconds(v?.contentDetails?.duration);
      totalViews += Number(v?.statistics?.viewCount || 0);
      totalLikes += Number(v?.statistics?.likeCount || 0);
      totalComments += Number(v?.statistics?.commentCount || 0);
      if (v?.snippet?.publishedAt) {
        dates.push(new Date(v.snippet.publishedAt).getTime());
      }
      if (v?.snippet?.title && sampleTitles.length < 5) {
        sampleTitles.push(v.snippet.title);
      }
    }

    const avgDurationSec = totalDurationSec / videos.length;
    // Long-form authenticity guard: reject playlists averaging < 8 minutes (clips/Shorts/songs)
    if (avgDurationSec < 480) {
      rejectedNonPodcast += 1;
      continue;
    }

    dates.sort((a, b) => b - a);
    const latestEpisodeDate = dates[0] ? new Date(dates[0]).toISOString() : null;
    if (!latestEpisodeDate || new Date(latestEpisodeDate) < ninetyDaysAgo) {
      rejectedNonPodcast += 1;
      continue;
    }

    let avgDaysBetween = 7;
    if (dates.length > 1) {
      let gapSum = 0;
      for (let i = 0; i < dates.length - 1; i++) {
        gapSum += (dates[i] - dates[i + 1]) / (1000 * 3600 * 24);
      }
      avgDaysBetween = Math.max(1, Math.round(gapSum / (dates.length - 1)));
    }

    const totalEpisodes = Number(pItem?.contentDetails?.itemCount || videos.length);
    const avgViews = Math.round(totalViews / videos.length);
    const avgLikes = Math.round(totalLikes / videos.length);
    const avgComments = Math.round(totalComments / videos.length);
    const audEff = avgViews > 0 ? (avgLikes + avgComments) / avgViews : 0;

    const contextText = `${snippet.title} ${snippet.description} ${sampleTitles.join(" ")}`;
    const inferredLang = inferIndianLanguage(contextText, spec.targetLanguage || "Hindi");
    const inferredGenre = inferPodcastGenre(contextText, spec.targetGenre || "Interview & Talk Shows");

    const scoreResult = calculatePlaylistScore({
      playlist_id: playlistId,
      total_episodes: totalEpisodes,
      latest_episode_date: latestEpisodeDate,
      average_days_between_episodes: avgDaysBetween,
      total_views: totalViews,
      average_views_per_episode: avgViews,
      average_likes_per_episode: avgLikes,
      average_comments_per_episode: avgComments,
      manual_boost: 0,
      manual_penalty: 0,
      show_name: snippet.title,
      description: snippet.description || "",
      sample_video_titles: sampleTitles,
    });

    const thumbnailUrl =
      snippet.thumbnails?.maxres?.url ||
      snippet.thumbnails?.high?.url ||
      snippet.thumbnails?.medium?.url ||
      snippet.thumbnails?.default?.url ||
      null;

    if (!dryRun) {
      if (channelId && channelObj) {
        const channelThumb =
          channelObj.snippet?.thumbnails?.high?.url ||
          channelObj.snippet?.thumbnails?.default?.url ||
          thumbnailUrl;
        await adminDbClient.from("podcasts").upsert(
          {
            channel_id: channelId,
            show_name: channelObj.snippet?.title || snippet.title,
            subscriber_count: subscriberCount,
            thumbnail_url: channelThumb,
            primary_language: inferredLang,
            country: "India",
            genre: inferredGenre,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "channel_id" }
        );
      }

      await adminDbClient.from("playlist_podcasts").upsert(
        {
          playlist_id: playlistId,
          channel_id: channelId,
          show_name: snippet.title,
          description: snippet.description || "",
          primary_language: inferredLang,
          country: "India",
          genre: inferredGenre,
          total_episodes: totalEpisodes,
          latest_episode_date: latestEpisodeDate,
          average_days_between_episodes: avgDaysBetween,
          total_views: totalViews,
          average_views_per_episode: avgViews,
          average_likes_per_episode: avgLikes,
          average_comments_per_episode: avgComments,
          manual_boost: 0,
          manual_penalty: 0,
          is_included: false,
          status: "hunt_candidate",
          notes: `Hunted via query "${spec.query}" · Avg episode ${Math.round(avgDurationSec / 60)} min · Sample: ${sampleTitles[0] || ""}`,
          final_score: scoreResult.final_score,
          score_breakdown: scoreResult.breakdown,
          thumbnail_url: thumbnailUrl,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "playlist_id" }
      );
    }

    discovered.push({
      playlist_id: playlistId,
      channel_id: channelId,
      show_name: snippet.title,
      primary_language: inferredLang,
      genre: inferredGenre,
      tier: classifyPodcastTier(avgViews),
      subscriber_count: subscriberCount,
      average_views_per_episode: avgViews,
      aud_eff: audEff,
      final_score: scoreResult.final_score,
      total_episodes: totalEpisodes,
      thumbnail_url: thumbnailUrl,
    });
  }

  return {
    queriesExecuted: queryPlan.length,
    estimatedQuotaUnits,
    rawPlaylistsSeen,
    skippedExistingOrBlocked,
    rejectedNonPodcast,
    discoveredCount: discovered.length,
    candidates: discovered.sort((a, b) => b.final_score - a.final_score),
  };
}

#!/usr/bin/env node
/**
 * Deep Indian Podcast Ecosystem Hunter (CLI Batch Script)
 *
 * Performs deep multi-language x multi-genre x multi-tier YouTube discovery across India
 * without hitting Next.js web timeout limits, deduplicating against Supabase before
 * consuming per-episode quota, and staging passing podcasts as `hunt_candidate`
 * (`is_included = false`) for Admin White-Glove Review on /admin/podcasts.
 *
 * Usage:
 *   node scripts/deep_hunt_india_podcasts.mjs --mode=regional --max-quota=1500
 *   node scripts/deep_hunt_india_podcasts.mjs --languages=Marathi,Tamil,Telugu --dry-run
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const eq = line.indexOf("=");
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const clean = arg.replace(/^--/, "");
    const eq = clean.indexOf("=");
    return eq === -1 ? [clean, "true"] : [clean.slice(0, eq), clean.slice(eq + 1)];
  })
);

const MODE = args.mode || "regional"; // regional | genres | all
const MAX_QUOTA = Math.max(100, Number(args["max-quota"] || 1500));
const DRY_RUN = args["dry-run"] === "true";
const LANG_FILTER = args.languages
  ? args.languages.split(",").map((s) => s.trim()).filter(Boolean)
  : null;

const LANGUAGE_MATRIX = {
  Marathi: ["Marathi podcast full episode", "मराठी पॉडकास्ट interview", "Marathi talk show podcast"],
  Tamil: ["Tamil podcast full episode", "தமிழ் பாட்காஸ்ட்", "Tamil business story podcast"],
  Telugu: ["Telugu podcast interview", "తెలుగు పాడ్‌కాస్ట్", "Telugu talk show podcast"],
  Malayalam: ["Malayalam podcast full episode", "മലയാളം പോഡ്‌കാസ്റ്റ്", "Malayalam talk podcast"],
  Kannada: ["Kannada podcast interview", "ಕನ್ನಡ ಪಾಡ್‌కాಸ್ಟ್", "Kannada talk show podcast"],
  Bengali: ["Bengali podcast full episode", "বাংলা পডকাস্ট", "Bangla podcast talk show"],
  Gujarati: ["Gujarati podcast interview", "ગુજરાતી પોડકાસ્ટ", "Gujarati business podcast"],
  Punjabi: ["Punjabi podcast full episode", "ਪੰਜਾਬੀ ਪੋਡਕਾਸਟ", "Punjabi talk show podcast"],
  Bhojpuri: ["Bhojpuri podcast full episode", "Bhojpuri interview talk show"],
  Haryanvi: ["Haryanvi podcast full episode", "Haryanvi interview talk show"],
  Assamese: ["Assamese podcast full episode", "অসমীয়া পডকাষ্ট"],
  Odia: ["Odia podcast full episode", "Odia conversation podcast"],
  Rajasthani: ["Rajasthani podcast interview", "Marwari Rajasthani podcast"],
  Konkani: ["Konkani podcast full episode"],
  Maithili: ["Maithili podcast full episode"],
  Kashmiri: ["Kashmiri podcast full episode"],
  Nepali: ["Nepali Indian podcast full episode"],
  Tulu: ["Tulu podcast interview"],
  Manipuri: ["Manipuri Meitei podcast full episode"],
  Hindi: ["Indie Hindi podcast full episode 2025 2026", "Hindi finance tech defence podcast"],
  English: ["Indian English podcast full episode", "India founders AI history podcast playlist"],
};

const ALL_INDIAN_SPOKEN_LANGUAGES = [
  "Adi","Ahirani","Aka","Angami","Angika","Ao","Apabhramsha","Apatani","Arabic","Assamese","Awadhi",
  "Badaga","Bagheli","Bagri","Bajjika","Balti","Banjari","Barela","Bengali","Bhatri","Bhili","Bhojpuri",
  "Bhoti","Bhotia","Bodo","Brahui","Braj Bhasha","Bundeli","Byari","Chakma","Chaudhari","Chhattisgarhi",
  "Chinali","Chokri","Coorgi (Kodava)","Dangi","Deori","Desia","Dogri","English","Gadaba","Gaddi",
  "Gamit","Garhwali","Garo","Gojri","Gondi","Gujarati","Gujari","Halbi","Haryanvi","Hindi","Hmar",
  "Ho","Jad","Jaunsari","Kachchhi","Kangri","Kannada","Kashmiri","Khandeshi","Kharia","Khasi",
  "Kinnauri","Kodava","Kokborok","Kokna","Konkani","Korku","Korwa","Koya","Kuki","Kumaoni",
  "Kurmali","Kurukh","Kuvi","Ladakhi","Lahnda","Lepcha","Limbu","Lisu","Lotha","Magahi","Maithili",
  "Malayalam","Malto","Malvi","Manipuri","Marathi","Marwari","Meitei","Mewari","Mizo","Mundari",
  "Naga","Nagpuri","Nepali","Nicobarese","Nihali","Nishi","Nyishi","Odia","Pahari","Pali","Pangwali",
  "Pawri","Phom","Pnar","Punjabi","Rajasthani","Rajbanshi","Rongmei","Sadri","Sambalpuri","Sanskrit",
  "Santali","Saurashtra","Savara","Sema","Sherpa","Shina","Sindhi","Sirmauri","Sourashtra","Surjapuri",
  "Tamang","Tamil","Telugu","Thadou","Toda","Tulu","Urdu","Vaagri","Varhadi","Wagdi","Wancho","Zeliang"
];

const GENRE_QUERIES = [
  { genre: "Business & Finance", q: "Indian finance startup founders podcast playlist" },
  { genre: "Technology", q: "Indian tech AI engineering podcast playlist" },
  { genre: "Defence", q: "India defence geopolitics military podcast playlist" },
  { genre: "History", q: "Indian history heritage podcast episodes" },
  { genre: "Crime and Thriller", q: "Indian true crime mystery podcast playlist" },
  { genre: "Health & Fitness", q: "India health nutrition wellness podcast playlist" },
  { genre: "Politics", q: "Indian politics public policy podcast playlist" },
  { genre: "Science", q: "India science space podcast playlist" },
  { genre: "Cinema", q: "Indian cinema filmmaking podcast playlist" },
];

const KNOWN_MUSIC_CHANNEL_IDS = new Set([
  "UCFFbwnve3yF62-tVXkTyHqg",
  "UCq-Fj5jknLsUf-MWSy4_brA",
  "UC3MLnUsiLFq57KErkB9CENQ",
  "UC_A7K2dXFsTMAciGmnNxy-Q",
  "UCJrDMFOiOU48kbz8f6zE2FA",
  "UCbTLwN10NoCU4WDzLf1JMOA",
]);

const MUSIC_TITLE_REGEX =
  /\b(movie songs?|video songs?|audio songs?|full album|jukebox|soundtrack|song promo|official song|lyrical video|audio tracks?|full movie songs?|bhojpuri songs?|punjabi songs?|tamil songs?|telugu songs?|hindi songs?|marathi songs?|devotional songs?|dj remix|bhajan jukebox|aarti sangrah|romantic songs?|patriotic songs?|new bollywood songs?|lofi songs?|mashup|unplugged cover|music video)\b/i;

const SHORTS_REGEX = /(#shorts|\bshorts\b|\byoutube shorts\b|\breels\b)/i;
const NEWS_CLIP_SPAM_REGEX =
  /\b(breaking news|news bulletin|headlines today|live news|top 100 news|morning news|afternoon bulletin|speed news)\b/i;

function parseDurationSec(iso = "") {
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

function inferLanguage(text, fallback) {
  if (/[\u0900-\u097F]/.test(text)) {
    return /\b(marathi|मराठी|pune|mumbai|maharashtra)\b/i.test(text) ? "Marathi" : "Hindi";
  }
  if (/[\u0B80-\u0BFF]/.test(text)) return "Tamil";
  if (/[\u0C00-\u0C7F]/.test(text)) return "Telugu";
  if (/[\u0D00-\u0D7F]/.test(text)) return "Malayalam";
  if (/[\u0C80-\u0CFF]/.test(text)) return "Kannada";
  if (/[\u0980-\u09FF]/.test(text)) return "Bengali";
  if (/[\u0A80-\u0AFF]/.test(text)) return "Gujarati";
  if (/[\u0A00-\u0A7F]/.test(text)) return "Punjabi";
  if (/[\u0B00-\u0B7F]/.test(text)) return "Odia";
  const lower = (text || "").toLowerCase();
  const kw = [
    [/\bmarathi\b/, "Marathi"],
    [/\btamil\b/, "Tamil"],
    [/\btelugu\b/, "Telugu"],
    [/\bmalayalam\b/, "Malayalam"],
    [/\bkannada\b/, "Kannada"],
    [/\bbengali\b|\bbangla\b/, "Bengali"],
    [/\bgujarati\b/, "Gujarati"],
    [/\bpunjabi\b/, "Punjabi"],
    [/\bodia\b|\boriya\b/, "Odia"],
    [/\bhindi\b|\bhinglish\b/, "Hindi"],
    [/\benglish\b/, "English"],
  ];
  for (const [rx, lang] of kw) {
    if (rx.test(lower)) return lang;
  }
  if (fallback && !["Hindi", "English"].includes(fallback)) {
    return "Hindi";
  }
  return fallback;
}

function inferGenre(text, fallback = "Interview & Talk Shows") {
  const l = (text || "").toLowerCase();
  if (/\b(finance|stock|invest|startup|founder|entrepreneur|business)\b/.test(l)) return "Business & Finance";
  if (/\b(tech|ai|software|coding|developer)\b/.test(l)) return "Technology";
  if (/\b(defence|military|army|navy|geopolitics)\b/.test(l)) return "Defence";
  if (/\b(history|ancient|empire|heritage)\b/.test(l)) return "History";
  if (/\b(politic|election|policy|parliament)\b/.test(l)) return "Politics";
  if (/\b(crime|murder|mystery|thriller)\b/.test(l)) return "Crime and Thriller";
  if (/\b(health|fitness|nutrition|doctor|wellness)\b/.test(l)) return "Health & Fitness";
  if (/\b(spiritual|vedanta|gita|bhakti|meditation)\b/.test(l)) return "Religion & Spirituality";
  if (/\b(comedy|roast|standup|funny)\b/.test(l)) return "Comedy & Entertainment";
  if (/\b(cinema|movie|film|bollywood)\b/.test(l)) return "Cinema";
  return fallback;
}

function classifyTier(avgViews) {
  if (avgViews >= 500000) return "Heavyweights";
  if (avgViews >= 100000) return "Mainstream";
  return "Rising Stars";
}

function computeDpnScore(avgViews, avgLikes, avgComments, totalEpisodes, latestIso, avgGapDays) {
  const viewsScore = avgViews > 0 ? Math.min(1, Math.log1p(avgViews) / Math.log1p(100000)) : 0;
  const likesScore = avgLikes > 0 ? Math.min(1, Math.log1p(avgLikes) / Math.log1p(10000)) : 0;
  const commentsScore = avgComments > 0 ? Math.min(1, Math.log1p(avgComments) / Math.log1p(1000)) : 0;
  const engRate = avgViews > 0 ? (avgLikes + avgComments) / avgViews : 0;

  let effScore = 0;
  if (avgViews >= 500000) {
    if (engRate > 0 && engRate <= 0.005) effScore = (engRate / 0.005) * 0.4;
    else if (engRate <= 0.01) effScore = 0.4 + ((engRate - 0.005) / 0.005) * 0.3;
    else if (engRate <= 0.018) effScore = 0.7 + ((engRate - 0.01) / 0.008) * 0.2;
    else if (engRate > 0.018) effScore = 0.9 + Math.min(0.1, ((engRate - 0.018) / 0.01) * 0.1);
  } else if (avgViews >= 100000) {
    if (engRate > 0 && engRate <= 0.01) effScore = (engRate / 0.01) * 0.5;
    else if (engRate <= 0.025) effScore = 0.5 + ((engRate - 0.01) / 0.015) * 0.4;
    else if (engRate > 0.025) effScore = 0.9 + Math.min(0.1, ((engRate - 0.025) / 0.015) * 0.1);
  } else {
    effScore = Math.min(1, engRate / 0.05);
  }

  const daysSince = latestIso ? (Date.now() - new Date(latestIso).getTime()) / (1000 * 3600 * 24) : 90;
  const freshness = Math.max(0, 1 - daysSince / 90);
  const depth = Math.min(totalEpisodes, 50) / 50;
  const consistency = avgGapDays <= 21 ? 1.0 : avgGapDays <= 45 ? 0.8 : 0.4;
  const confidence = Math.min(1, totalEpisodes / 10);

  const raw =
    viewsScore * 0.2 +
    effScore * 0.2 +
    freshness * 0.2 +
    depth * 0.15 +
    consistency * 0.1 +
    confidence * 0.05 +
    likesScore * 0.05 +
    commentsScore * 0.05;

  return Number((raw * 100).toFixed(1));
}

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!apiKey || !sbUrl || !sbKey) {
    console.error("Missing YOUTUBE_API_KEY, NEXT_PUBLIC_SUPABASE_URL, or SUPABASE_SERVICE_ROLE_KEY in .env.local");
    process.exit(1);
  }

  const supabase = createClient(sbUrl, sbKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Pre-load known/rejected IDs
  const knownIds = new Set();
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("playlist_podcasts")
      .select("playlist_id")
      .range(from, from + 999);
    if (error) throw error;
    if (!data || data.length === 0) break;
    data.forEach((r) => knownIds.add(r.playlist_id));
    if (data.length < 1000) break;
    from += 1000;
  }

  // Build query list
  const queries = [];
  if (MODE === "regional" || MODE === "regional-all" || MODE === "all") {
    const langs =
      LANG_FILTER ||
      (MODE === "regional-all" ? ALL_INDIAN_SPOKEN_LANGUAGES : Object.keys(LANGUAGE_MATRIX));
    for (const lang of langs) {
      const qs = LANGUAGE_MATRIX[lang] || [`${lang} podcast India`];
      for (const q of qs) {
        queries.push({ q, lang, genre: null });
      }
    }
  }
  if (MODE === "genres" || MODE === "all") {
    for (const item of GENRE_QUERIES) {
      queries.push({ q: item.q, lang: null, genre: item.genre });
    }
  }

  console.log(
    `[DPN Deep Hunt] Mode=${MODE} | Known IDs=${knownIds.size} | Candidate Queries=${queries.length} | Max Quota=${MAX_QUOTA} | DryRun=${DRY_RUN}`
  );

  let quotaUsed = 0;
  let totalDiscovered = 0;
  const summaryByTier = { Heavyweights: 0, Mainstream: 0, "Rising Stars": 0 };
  const summaryByLang = {};
  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

  for (const spec of queries) {
    if (quotaUsed + 110 > MAX_QUOTA) {
      console.log(`[Quota Guard] Reached ${quotaUsed}/${MAX_QUOTA} budget. Stopping cleanly.`);
      break;
    }

    const sUrl = new URL("https://www.googleapis.com/youtube/v3/search");
    sUrl.searchParams.set("part", "snippet");
    sUrl.searchParams.set("type", "playlist");
    sUrl.searchParams.set("regionCode", "IN");
    sUrl.searchParams.set("maxResults", "25");
    sUrl.searchParams.set("q", spec.q);
    sUrl.searchParams.set("key", apiKey);

    const sRes = await fetch(sUrl.toString());
    quotaUsed += 100;
    const sJson = await sRes.json();
    if (!sRes.ok) {
      console.error(`Search error for "${spec.q}":`, sJson?.error?.message || sRes.status);
      continue;
    }

    const freshIds = [];
    for (const item of sJson.items || []) {
      const pid = item?.id?.playlistId;
      if (!pid || knownIds.has(pid)) continue;
      const title = item?.snippet?.title || "";
      const desc = item?.snippet?.description || "";
      const chId = item?.snippet?.channelId || "";
      if (KNOWN_MUSIC_CHANNEL_IDS.has(chId) || SHORTS_REGEX.test(title) || MUSIC_TITLE_REGEX.test(title)) {
        continue;
      }
      if (NEWS_CLIP_SPAM_REGEX.test(title) && !/podcast|talk|show|conversation/i.test(title)) {
        continue;
      }
      knownIds.add(pid);
      freshIds.push(pid);
    }

    if (freshIds.length === 0) continue;

    const pRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&id=${freshIds.slice(0, 50).join(",")}&key=${apiKey}`
    );
    quotaUsed += 1;
    const pJson = await pRes.json();

    for (const pItem of pJson.items || []) {
      if (quotaUsed + 4 > MAX_QUOTA) break;
      const totalEpisodes = Number(pItem?.contentDetails?.itemCount || 0);
      if (totalEpisodes < 6) continue;

      const pid = pItem.id;
      const snip = pItem.snippet;
      const itRes = await fetch(
        `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${pid}&maxResults=25&key=${apiKey}`
      );
      quotaUsed += 1;
      const itJson = await itRes.json();
      const vids = (itJson.items || []).map((x) => x?.contentDetails?.videoId).filter(Boolean).slice(0, 25);
      if (vids.length < 6) continue;

      const vRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet,contentDetails&id=${vids.join(",")}&key=${apiKey}`
      );
      quotaUsed += 1;
      const vJson = await vRes.json();
      const videos = vJson.items || [];
      if (videos.length < 4) continue;

      let durSum = 0;
      let viewsSum = 0;
      let likesSum = 0;
      let commSum = 0;
      const dates = [];
      for (const v of videos) {
        durSum += parseDurationSec(v?.contentDetails?.duration);
        viewsSum += Number(v?.statistics?.viewCount || 0);
        likesSum += Number(v?.statistics?.likeCount || 0);
        commSum += Number(v?.statistics?.commentCount || 0);
        if (v?.snippet?.publishedAt) dates.push(new Date(v.snippet.publishedAt).getTime());
      }

      if (durSum / videos.length < 480) continue; // < 8 min avg duration guard
      dates.sort((a, b) => b - a);
      const latestIso = dates[0] ? new Date(dates[0]).toISOString() : null;
      if (!latestIso || new Date(latestIso) < ninetyDaysAgo) continue;

      const avgViews = Math.round(viewsSum / videos.length);
      const avgLikes = Math.round(likesSum / videos.length);
      const avgComments = Math.round(commSum / videos.length);
      const avgGap =
        dates.length > 1 ? Math.max(1, Math.round((dates[0] - dates[dates.length - 1]) / (dates.length - 1) / (1000 * 3600 * 24))) : 7;

      const lang = inferLanguage(`${snip.title} ${snip.description}`, spec.lang || "Hindi");
      const genre = inferGenre(`${snip.title} ${snip.description}`, spec.genre || "Interview & Talk Shows");
      const tier = classifyTier(avgViews);
      const score = computeDpnScore(avgViews, avgLikes, avgComments, totalEpisodes, latestIso, avgGap);

      summaryByTier[tier] += 1;
      summaryByLang[lang] = (summaryByLang[lang] || 0) + 1;
      totalDiscovered += 1;

      if (!DRY_RUN) {
        await supabase.from("playlist_podcasts").upsert(
          {
            playlist_id: pid,
            channel_id: snip.channelId,
            show_name: snip.title,
            description: snip.description || "",
            primary_language: lang,
            country: "India",
            genre,
            total_episodes: totalEpisodes,
            latest_episode_date: latestIso,
            average_days_between_episodes: avgGap,
            total_views: viewsSum,
            average_views_per_episode: avgViews,
            average_likes_per_episode: avgLikes,
            average_comments_per_episode: avgComments,
            is_included: false,
            status: "hunt_candidate",
            notes: `Deep Hunt CLI "${spec.q}" · Avg ${Math.round(durSum / videos.length / 60)}m`,
            final_score: score,
            thumbnail_url: snip.thumbnails?.high?.url || snip.thumbnails?.default?.url || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "playlist_id" }
        );
      }

      console.log(`  + [${tier}] ${snip.title} (${lang} | ${genre} | DPN ${score} | Avg ${avgViews})`);
    }
  }

  console.log("\n=== Deep Hunt Complete ===");
  console.log({
    quotaUsed,
    totalDiscovered,
    summaryByTier,
    summaryByLang,
    stagedInDb: !DRY_RUN,
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

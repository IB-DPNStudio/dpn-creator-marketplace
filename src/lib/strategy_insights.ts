export type PodcastTier = "Heavyweights" | "Mainstream" | "Rising Stars";

export interface StrategyPlaylistRow {
  playlist_id: string;
  channel_id?: string | null;
  show_name?: string | null;
  primary_language?: string | null;
  genre?: string | null;
  total_episodes?: number | null;
  average_views_per_episode?: number | null;
  average_likes_per_episode?: number | null;
  average_comments_per_episode?: number | null;
  final_score?: number | null;
  subscriber_count?: number | null;
  spotify_url?: string | null;
  apple_url?: string | null;
}

export interface ComputedPlaylistMetrics {
  tier: PodcastTier;
  avgViews: number;
  avgLikes: number;
  avgComments: number;
  likeRate: number;
  commentRate: number;
  audEff: number;
  subscribers: number;
  hasSpotify: boolean;
  hasApple: boolean;
  hasAudioPlatform: boolean;
}

export interface TierSummaryRow {
  tier: PodcastTier;
  label: string;
  count: number;
  share: number;
  totalAvgViews: number;
  avgViewsPerShow: number;
  avgScore: number;
  avgLikeRate: number;
  avgCommentRate: number;
  avgAudEff: number;
}

export interface DimensionSummaryRow {
  name: string;
  count: number;
  share: number;
  avgViewsPerShow: number;
  avgScore: number;
  avgAudEff: number;
  audioCoverage: number;
}

export interface StrategySummary {
  totalShows: number;
  totalAvgViewsReach: number;
  totalSubscribers: number;
  avgDpnScore: number;
  avgLikeRate: number;
  avgCommentRate: number;
  avgAudEff: number;
  omnichannelCount: number;
  omnichannelShare: number;
  youtubeOnlyCount: number;
  languageCount: number;
  genreCount: number;
  tiers: TierSummaryRow[];
  languages: DimensionSummaryRow[];
  genres: DimensionSummaryRow[];
  strategicTakeaways: string[];
}

const TIER_LABELS: Record<PodcastTier, string> = {
  Heavyweights: "Heavyweights (500k+ Avg Views/Ep)",
  Mainstream: "Mainstream (100k-500k Avg Views/Ep)",
  "Rising Stars": "Rising Stars (<100k Avg Views/Ep)",
};

export function classifyPodcastTier(avgViews: number): PodcastTier {
  if (avgViews >= 500000) return "Heavyweights";
  if (avgViews >= 100000) return "Mainstream";
  return "Rising Stars";
}

export function computeRowMetrics(row: StrategyPlaylistRow): ComputedPlaylistMetrics {
  const avgViews = Number(row.average_views_per_episode || 0);
  const avgLikes = Number(row.average_likes_per_episode || 0);
  const avgComments = Number(row.average_comments_per_episode || 0);
  const likeRate = avgViews > 0 ? avgLikes / avgViews : 0;
  const commentRate = avgViews > 0 ? avgComments / avgViews : 0;
  const audEff = avgViews > 0 ? (avgLikes + avgComments) / avgViews : 0;
  const subscribers = Number(row.subscriber_count || 0);
  const hasSpotify = Boolean(row.spotify_url && row.spotify_url.trim());
  const hasApple = Boolean(row.apple_url && row.apple_url.trim());

  return {
    tier: classifyPodcastTier(avgViews),
    avgViews,
    avgLikes,
    avgComments,
    likeRate,
    commentRate,
    audEff,
    subscribers,
    hasSpotify,
    hasApple,
    hasAudioPlatform: hasSpotify || hasApple,
  };
}

function buildDimensionSummary(
  rows: Array<{ row: StrategyPlaylistRow; m: ComputedPlaylistMetrics }>,
  getKey: (row: StrategyPlaylistRow) => string
): DimensionSummaryRow[] {
  const total = rows.length || 1;
  const buckets = new Map<
    string,
    {
      count: number;
      sumViews: number;
      sumScore: number;
      sumAudEff: number;
      audioCount: number;
    }
  >();

  for (const { row, m } of rows) {
    const key = getKey(row);
    const cur = buckets.get(key) || {
      count: 0,
      sumViews: 0,
      sumScore: 0,
      sumAudEff: 0,
      audioCount: 0,
    };
    cur.count += 1;
    cur.sumViews += m.avgViews;
    cur.sumScore += Number(row.final_score || 0);
    cur.sumAudEff += m.audEff;
    if (m.hasAudioPlatform) cur.audioCount += 1;
    buckets.set(key, cur);
  }

  return Array.from(buckets.entries())
    .map(([name, agg]) => ({
      name,
      count: agg.count,
      share: agg.count / total,
      avgViewsPerShow: agg.sumViews / agg.count,
      avgScore: agg.sumScore / agg.count,
      avgAudEff: agg.sumAudEff / agg.count,
      audioCoverage: agg.audioCount / agg.count,
    }))
    .sort((a, b) => b.count - a.count);
}

export function buildStrategySummary(
  rows: StrategyPlaylistRow[],
  fullIndexBenchmark?: StrategySummary
): StrategySummary {
  const enriched = rows.map((row) => ({ row, m: computeRowMetrics(row) }));
  const totalShows = enriched.length;
  const denom = totalShows || 1;

  let totalAvgViewsReach = 0;
  let totalSubscribers = 0;
  let sumScore = 0;
  let sumLikeRate = 0;
  let sumCommentRate = 0;
  let sumAudEff = 0;
  let omnichannelCount = 0;

  for (const { row, m } of enriched) {
    totalAvgViewsReach += m.avgViews;
    totalSubscribers += m.subscribers;
    sumScore += Number(row.final_score || 0);
    sumLikeRate += m.likeRate;
    sumCommentRate += m.commentRate;
    sumAudEff += m.audEff;
    if (m.hasAudioPlatform) omnichannelCount += 1;
  }

  const tierOrder: PodcastTier[] = ["Heavyweights", "Mainstream", "Rising Stars"];
  const tiers: TierSummaryRow[] = tierOrder.map((tier) => {
    const slice = enriched.filter((x) => x.m.tier === tier);
    const count = slice.length;
    const d = count || 1;
    const sumViews = slice.reduce((acc, x) => acc + x.m.avgViews, 0);
    const tScore = slice.reduce((acc, x) => acc + Number(x.row.final_score || 0), 0);
    const tLike = slice.reduce((acc, x) => acc + x.m.likeRate, 0);
    const tComm = slice.reduce((acc, x) => acc + x.m.commentRate, 0);
    const tEff = slice.reduce((acc, x) => acc + x.m.audEff, 0);

    return {
      tier,
      label: TIER_LABELS[tier],
      count,
      share: count / denom,
      totalAvgViews: sumViews,
      avgViewsPerShow: count > 0 ? sumViews / d : 0,
      avgScore: count > 0 ? tScore / d : 0,
      avgLikeRate: count > 0 ? tLike / d : 0,
      avgCommentRate: count > 0 ? tComm / d : 0,
      avgAudEff: count > 0 ? tEff / d : 0,
    };
  });

  const languages = buildDimensionSummary(enriched, (r) => {
    const raw = (r.primary_language || "Unknown").trim();
    return raw || "Unknown";
  });

  const genres = buildDimensionSummary(enriched, (r) => {
    const raw = (r.genre || "General").trim();
    return raw || "General";
  });

  const avgDpnScore = totalShows > 0 ? sumScore / denom : 0;
  const avgLikeRate = totalShows > 0 ? sumLikeRate / denom : 0;
  const avgCommentRate = totalShows > 0 ? sumCommentRate / denom : 0;
  const avgAudEff = totalShows > 0 ? sumAudEff / denom : 0;
  const omnichannelShare = totalShows > 0 ? omnichannelCount / denom : 0;

  // Dynamic Strategic Takeaways tailored for media buyers & ecosystem strategists
  const takeaways: string[] = [];

  const heavy = tiers.find((t) => t.tier === "Heavyweights");
  const mainstream = tiers.find((t) => t.tier === "Mainstream");
  const rising = tiers.find((t) => t.tier === "Rising Stars");

  if (totalShows > 0 && heavy && mainstream && rising) {
    const heavyReachShare =
      totalAvgViewsReach > 0 ? ((heavy.totalAvgViews / totalAvgViewsReach) * 100).toFixed(1) : "0.0";
    takeaways.push(
      `Scale vs. Community Arbitrage: Heavyweights (${heavy.count} shows, ${(heavy.share * 100).toFixed(1)}% of index) capture ${heavyReachShare}% of total per-episode reach, while Mainstream & Rising Stars (${mainstream.count + rising.count} shows) deliver ${(rising.avgAudEff * 100).toFixed(2)}% avg Audience Efficiency — making mid-tier/indie clusters high-ROI vehicles for host-read conversions.`
    );
  }

  const regionalLanguages = languages.filter(
    (l) => !["Hindi", "English", "Unknown"].includes(l.name)
  );
  const regionalCount = regionalLanguages.reduce((acc, l) => acc + l.count, 0);
  const topRegional = [...regionalLanguages].sort((a, b) => b.avgAudEff - a.avgAudEff)[0];
  if (totalShows > 0) {
    const nonHindiEnglishPct = ((regionalCount / totalShows) * 100).toFixed(1);
    const regionalHighlight = topRegional
      ? ` Notable high-engagement vernacular pocket: ${topRegional.name} (${topRegional.count} shows, ${(topRegional.avgAudEff * 100).toFixed(2)}% Aud Eff).`
      : " Regional vernacular supply remains thinly indexed relative to Hindi/English — prime first-mover opportunity for regional Dentsu hunts.";
    takeaways.push(
      `Linguistic Evolution in India: Non-Hindi/English regional podcasts currently account for ${regionalCount} shows (${nonHindiEnglishPct}% of selection).${regionalHighlight}`
    );
  }

  const whitespaceGenres = genres.filter(
    (g) => g.name !== "General" && g.count >= 5 && g.count <= Math.max(40, totalShows * 0.08)
  );
  const topEfficiencyGenre = [...whitespaceGenres].sort((a, b) => b.avgAudEff - a.avgAudEff)[0];
  if (topEfficiencyGenre) {
    takeaways.push(
      `Advertiser Category Whitespace: "${topEfficiencyGenre.name}" stands out with ${topEfficiencyGenre.count} indexed shows averaging ${(topEfficiencyGenre.avgAudEff * 100).toFixed(2)}% Audience Efficiency and ${Math.round(topEfficiencyGenre.avgViewsPerShow).toLocaleString()} avg views/episode — strong community affinity with lower sponsor saturation.`
    );
  }

  takeaways.push(
    `Omnichannel Audio + Video Footprint: ${omnichannelCount} of ${totalShows} shows (${(omnichannelShare * 100).toFixed(1)}%) are mapped across YouTube video + audio platforms (Spotify / Apple Podcasts), enabling bundled cross-screen host-read + dynamic audio sponsorship buys.`
  );

  if (fullIndexBenchmark && fullIndexBenchmark.totalShows > totalShows) {
    takeaways.push(
      `Selection vs. Full India Benchmark: This filtered slice averages ${avgDpnScore.toFixed(1)} DPN Score and ${(avgAudEff * 100).toFixed(2)}% Aud Eff, compared to the full ${fullIndexBenchmark.totalShows.toLocaleString()}-show Indian index average of ${fullIndexBenchmark.avgDpnScore.toFixed(1)} DPN Score and ${(fullIndexBenchmark.avgAudEff * 100).toFixed(2)}% Aud Eff.`
    );
  }

  return {
    totalShows,
    totalAvgViewsReach,
    totalSubscribers,
    avgDpnScore,
    avgLikeRate,
    avgCommentRate,
    avgAudEff,
    omnichannelCount,
    omnichannelShare,
    youtubeOnlyCount: Math.max(0, totalShows - omnichannelCount),
    languageCount: languages.filter((l) => l.name !== "Unknown").length,
    genreCount: genres.filter((g) => g.name !== "General").length,
    tiers,
    languages,
    genres,
    strategicTakeaways: takeaways,
  };
}

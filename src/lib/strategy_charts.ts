import type { StrategySummary } from "./strategy_insights";

export interface RenderedChartImage {
  key: string;
  title: string;
  pngBytes: Uint8Array;
  width: number;
  height: number;
}

const CHART_WIDTH = 1120;
const CHART_HEIGHT = 600;

function createHiDpiCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = CHART_WIDTH;
  canvas.height = CHART_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to acquire 2D canvas context for chart rendering.");
  }

  // White card backdrop with crisp subtle border
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, CHART_WIDTH, CHART_HEIGHT);
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, CHART_WIDTH - 2, CHART_HEIGHT - 2);

  // Subtle top Dentsu orange accent bar
  ctx.fillStyle = "#FF5333";
  ctx.fillRect(0, 0, CHART_WIDTH, 8);

  return { canvas, ctx };
}

function drawHeader(ctx: CanvasRenderingContext2D, title: string, subtitle: string) {
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 28px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(title, 36, 54);

  ctx.fillStyle = "#64748B";
  ctx.font = "18px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(subtitle, 36, 84);
}

function truncateLabel(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return String(Math.round(n));
}

async function canvasToUint8Array(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Failed to encode canvas chart as PNG.");
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Chart 1: Tier Evolution — Show Share (%) vs Avg Audience Efficiency (%)
 */
async function renderTierRoiChart(summary: StrategySummary): Promise<RenderedChartImage> {
  const { canvas, ctx } = createHiDpiCanvas();
  drawHeader(
    ctx,
    "1. Ecosystem Scale vs. Community Engagement by Tier",
    "Show Count Share vs. Avg Audience Efficiency ((Likes + Comments) / Views)"
  );

  const left = 100;
  const top = 140;
  const plotW = CHART_WIDTH - 200;
  const plotH = CHART_HEIGHT - 240;

  const tiers = summary.tiers;
  const maxCount = Math.max(...tiers.map((t) => t.count), 1);
  const maxEffPct = Math.max(...tiers.map((t) => t.avgAudEff * 100), 1);

  // Gridlines
  ctx.strokeStyle = "#F1F5F9";
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 4; i++) {
    const y = top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + plotW, y);
    ctx.stroke();
  }

  // Axis baseline
  ctx.strokeStyle = "#CBD5E1";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(left, top + plotH);
  ctx.lineTo(left + plotW, top + plotH);
  ctx.stroke();

  const groupW = plotW / tiers.length;
  const barW = 74;
  const gap = 18;

  tiers.forEach((t, idx) => {
    const centerX = left + groupW * idx + groupW / 2;

    // Bar 1: Show Count (Slate Navy)
    const h1 = (t.count / maxCount) * (plotH - 20);
    const x1 = centerX - barW - gap / 2;
    const y1 = top + plotH - h1;
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(x1, y1, barW, h1);

    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 18px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${t.count} (${(t.share * 100).toFixed(0)}%)`, x1 + barW / 2, y1 - 10);

    // Bar 2: Avg Audience Efficiency % (Dentsu Coral/Orange)
    const effPct = t.avgAudEff * 100;
    const h2 = (effPct / maxEffPct) * (plotH - 20);
    const x2 = centerX + gap / 2;
    const y2 = top + plotH - h2;
    ctx.fillStyle = "#FF5333";
    ctx.fillRect(x2, y2, barW, h2);

    ctx.fillStyle = "#C2410C";
    ctx.fillText(`${effPct.toFixed(2)}%`, x2 + barW / 2, y2 - 10);

    // X-axis label
    ctx.fillStyle = "#334155";
    ctx.font = "bold 20px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(t.tier, centerX, top + plotH + 34);
    ctx.fillStyle = "#64748B";
    ctx.font = "16px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(`Avg ${formatCompact(t.avgViewsPerShow)} views/ep`, centerX, top + plotH + 58);
  });

  // Legend
  ctx.textAlign = "left";
  ctx.fillStyle = "#1E293B";
  ctx.fillRect(left, CHART_HEIGHT - 44, 20, 16);
  ctx.fillStyle = "#334155";
  ctx.font = "17px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Indexed Show Count (Share %)", left + 28, CHART_HEIGHT - 30);

  ctx.fillStyle = "#FF5333";
  ctx.fillRect(left + 320, CHART_HEIGHT - 44, 20, 16);
  ctx.fillStyle = "#334155";
  ctx.fillText("Avg Audience Efficiency (%)", left + 348, CHART_HEIGHT - 30);

  return {
    key: "tier_roi",
    title: "Tier Scale vs Engagement",
    pngBytes: await canvasToUint8Array(canvas),
    width: CHART_WIDTH,
    height: CHART_HEIGHT,
  };
}

/**
 * Chart 2: India's Linguistic Shift (Top 8 Languages by Show Count + Avg Views)
 */
async function renderLanguageChart(summary: StrategySummary): Promise<RenderedChartImage> {
  const { canvas, ctx } = createHiDpiCanvas();
  drawHeader(
    ctx,
    "2. India's Linguistic Shift — Supply & Per-Episode Scale",
    "Top indexed languages ranked by show volume alongside avg views/episode"
  );

  const items = summary.languages.slice(0, 8);
  const left = 220;
  const top = 128;
  const plotW = CHART_WIDTH - 360;
  const plotH = CHART_HEIGHT - 175;
  const maxCount = Math.max(...items.map((l) => l.count), 1);
  const rowH = plotH / Math.max(items.length, 1);

  items.forEach((lang, idx) => {
    const y = top + idx * rowH;
    const barH = Math.min(34, rowH * 0.58);
    const barY = y + (rowH - barH) / 2;
    const w = Math.max(8, (lang.count / maxCount) * plotW);

    ctx.fillStyle = "#1E293B";
    ctx.font = "bold 18px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(truncateLabel(lang.name, 18), left - 16, barY + barH - 8);

    const isVernacular = !["Hindi", "English", "Unknown"].includes(lang.name);
    ctx.fillStyle = isVernacular ? "#0EA5E9" : "#334155";
    ctx.fillRect(left, barY, w, barH);

    ctx.fillStyle = "#0F172A";
    ctx.font = "17px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(
      `${lang.count} shows (${(lang.share * 100).toFixed(1)}%) · ${formatCompact(lang.avgViewsPerShow)} avg views`,
      left + w + 12,
      barY + barH - 8
    );
  });

  // Legend
  ctx.textAlign = "left";
  ctx.fillStyle = "#334155";
  ctx.fillRect(36, CHART_HEIGHT - 36, 18, 14);
  ctx.fillStyle = "#475569";
  ctx.font = "16px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("National (Hindi / English)", 62, CHART_HEIGHT - 24);

  ctx.fillStyle = "#0EA5E9";
  ctx.fillRect(290, CHART_HEIGHT - 36, 18, 14);
  ctx.fillStyle = "#475569";
  ctx.fillText("Regional / Vernacular India", 316, CHART_HEIGHT - 24);

  return {
    key: "language_shift",
    title: "Language Distribution",
    pngBytes: await canvasToUint8Array(canvas),
    width: CHART_WIDTH,
    height: CHART_HEIGHT,
  };
}

/**
 * Chart 3: Genre Supply vs Advertiser Whitespace (Top 8 Genres by Avg Aud Eff %)
 */
async function renderGenreWhitespaceChart(summary: StrategySummary): Promise<RenderedChartImage> {
  const { canvas, ctx } = createHiDpiCanvas();
  drawHeader(
    ctx,
    "3. Genre Engagement & Advertiser Whitespace",
    "Genres with >= 3 shows ordered by Avg Audience Efficiency (%)"
  );

  const qualified = summary.genres.filter((g) => g.name !== "General" && g.count >= 3);
  const items = (qualified.length > 0 ? qualified : summary.genres)
    .slice()
    .sort((a, b) => b.avgAudEff - a.avgAudEff)
    .slice(0, 8);

  const left = 270;
  const top = 128;
  const plotW = CHART_WIDTH - 420;
  const plotH = CHART_HEIGHT - 175;
  const maxEff = Math.max(...items.map((g) => g.avgAudEff), 0.01);
  const rowH = plotH / Math.max(items.length, 1);

  items.forEach((genre, idx) => {
    const y = top + idx * rowH;
    const barH = Math.min(34, rowH * 0.58);
    const barY = y + (rowH - barH) / 2;
    const w = Math.max(8, (genre.avgAudEff / maxEff) * plotW);

    ctx.fillStyle = "#1E293B";
    ctx.font = "bold 17px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(truncateLabel(genre.name, 24), left - 16, barY + barH - 8);

    ctx.fillStyle = idx < 3 ? "#10B981" : "#64748B";
    ctx.fillRect(left, barY, w, barH);

    ctx.fillStyle = "#0F172A";
    ctx.font = "17px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(
      `${(genre.avgAudEff * 100).toFixed(2)}% Aud Eff · ${genre.count} shows`,
      left + w + 12,
      barY + barH - 8
    );
  });

  ctx.textAlign = "left";
  ctx.fillStyle = "#10B981";
  ctx.fillRect(36, CHART_HEIGHT - 36, 18, 14);
  ctx.fillStyle = "#475569";
  ctx.font = "16px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Top 3 High-Engagement Whitespace Categories", 62, CHART_HEIGHT - 24);

  return {
    key: "genre_whitespace",
    title: "Genre Whitespace",
    pngBytes: await canvasToUint8Array(canvas),
    width: CHART_WIDTH,
    height: CHART_HEIGHT,
  };
}

/**
 * Chart 4: Omnichannel Maturity (YouTube + Spotify/Apple vs YouTube-Only)
 */
async function renderOmnichannelChart(summary: StrategySummary): Promise<RenderedChartImage> {
  const { canvas, ctx } = createHiDpiCanvas();
  drawHeader(
    ctx,
    "4. Omnichannel Video + Audio Distribution",
    "Share of indexed podcasts mapped to Spotify / Apple Podcasts for bundled media buys"
  );

  const cx = 300;
  const cy = 345;
  const outerR = 165;
  const innerR = 96;

  const total = Math.max(summary.totalShows, 1);
  const omniFrac = summary.omnichannelCount / total;
  const omniAngle = omniFrac * Math.PI * 2;
  const start = -Math.PI / 2;

  // Segment 1: Omnichannel (Green)
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, start, start + omniAngle);
  ctx.arc(cx, cy, innerR, start + omniAngle, start, true);
  ctx.closePath();
  ctx.fillStyle = "#10B981";
  ctx.fill();

  // Segment 2: YouTube-only (Slate)
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, start + omniAngle, start + Math.PI * 2);
  ctx.arc(cx, cy, innerR, start + Math.PI * 2, start + omniAngle, true);
  ctx.closePath();
  ctx.fillStyle = "#CBD5E1";
  ctx.fill();

  // Center KPI
  ctx.textAlign = "center";
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 42px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(`${(omniFrac * 100).toFixed(1)}%`, cx, cy + 8);
  ctx.fillStyle = "#64748B";
  ctx.font = "17px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Omnichannel", cx, cy + 36);

  // Right-side breakdown callouts
  const rx = 560;
  ctx.textAlign = "left";

  const callouts = [
    {
      color: "#10B981",
      label: "YouTube + Audio Mapped (Spotify / Apple)",
      value: `${summary.omnichannelCount.toLocaleString()} shows`,
      note: "Ready for video + dynamic audio sponsorship bundles",
    },
    {
      color: "#CBD5E1",
      label: "YouTube Video-First Only",
      value: `${summary.youtubeOnlyCount.toLocaleString()} shows`,
      note: "Audio RSS/Spotify enrichment opportunity via Admin",
    },
    {
      color: "#FF5333",
      label: "Avg Ecosystem Engagement",
      value: `${(summary.avgAudEff * 100).toFixed(2)}% Aud Eff`,
      note: `Like Rate ${(summary.avgLikeRate * 100).toFixed(2)}% · Comment Rate ${(summary.avgCommentRate * 100).toFixed(2)}%`,
    },
  ];

  callouts.forEach((c, idx) => {
    const y = 205 + idx * 120;
    ctx.fillStyle = c.color;
    ctx.fillRect(rx, y, 16, 68);

    ctx.fillStyle = "#64748B";
    ctx.font = "bold 16px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(c.label, rx + 30, y + 18);

    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 28px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(c.value, rx + 30, y + 48);

    ctx.fillStyle = "#475569";
    ctx.font = "15px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(c.note, rx + 30, y + 72);
  });

  return {
    key: "omnichannel",
    title: "Omnichannel Distribution",
    pngBytes: await canvasToUint8Array(canvas),
    width: CHART_WIDTH,
    height: CHART_HEIGHT,
  };
}

export async function renderStrategyChartPngs(
  summary: StrategySummary
): Promise<RenderedChartImage[]> {
  return Promise.all([
    renderTierRoiChart(summary),
    renderLanguageChart(summary),
    renderGenreWhitespaceChart(summary),
    renderOmnichannelChart(summary),
  ]);
}

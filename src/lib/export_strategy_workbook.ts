import {
  buildStrategySummary,
  computeRowMetrics,
  type StrategyPlaylistRow,
} from "./strategy_insights";
import { renderStrategyChartPngs, type RenderedChartImage } from "./strategy_charts";

export interface ExportScopeFilters {
  tier: string;
  language: string;
  genre: string;
  trend: string;
  searchTerm: string;
}

export interface StrategyWorkbookBuildOptions {
  filteredRows: StrategyPlaylistRow[];
  allRows: StrategyPlaylistRow[];
  filters: ExportScopeFilters;
  exportedAt?: Date;
  charts?: RenderedChartImage[];
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function formatExportTimestampIst(date: Date): string {
  try {
    const formatted = new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(date);
    return `${formatted} IST`;
  } catch {
    return date.toISOString();
  }
}

export function describeFilterScope(filters: ExportScopeFilters): string {
  const parts: string[] = [];
  parts.push(`Tier: ${filters.tier || "All"}`);
  parts.push(`Language: ${filters.language || "All"}`);
  parts.push(`Genre: ${filters.genre || "All"}`);
  parts.push(`Trend: ${filters.trend || "All"}`);
  if (filters.searchTerm?.trim()) {
    parts.push(`Search: "${filters.searchTerm.trim()}"`);
  }
  return parts.join("  |  ");
}

export async function buildStrategyWorkbookBuffer(
  options: StrategyWorkbookBuildOptions
): Promise<Uint8Array> {
  const ExcelJSModule = await import("exceljs");
  const ExcelJS = (ExcelJSModule as any).default || ExcelJSModule;
  const workbook = new ExcelJS.Workbook();

  const exportedAt = options.exportedAt || new Date();
  const timestampStr = formatExportTimestampIst(exportedAt);
  const scopeStr = describeFilterScope(options.filters);

  workbook.creator = "Dentsu Podcast Network (dpnranker.com)";
  workbook.created = exportedAt;
  workbook.modified = exportedAt;

  const fullSummary = buildStrategySummary(options.allRows);
  const summary = buildStrategySummary(options.filteredRows, fullSummary);

  // =========================================================================
  // SHEET 1: EXECUTIVE SUMMARY & STRATEGY INSIGHTS
  // =========================================================================
  const wsSummary = workbook.addWorksheet("Executive Summary & Insights", {
    views: [{ showGridLines: false }],
  });

  wsSummary.columns = [
    { width: 28 }, // A
    { width: 22 }, // B
    { width: 16 }, // C
    { width: 16 }, // D
    { width: 18 }, // E
    { width: 18 }, // F
    { width: 18 }, // G
    { width: 20 }, // H
  ];

  // Branded Title Block
  wsSummary.mergeCells("A1:H1");
  const titleCell = wsSummary.getCell("A1");
  titleCell.value = "DENTSU PODCAST NETWORK — INDIA PODCAST STRATEGY & ECOSYSTEM REPORT";
  titleCell.font = { name: "Segoe UI", size: 15, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  wsSummary.getRow(1).height = 36;

  // Accent bar row 2
  wsSummary.mergeCells("A2:H2");
  const subTitleCell = wsSummary.getCell("A2");
  subTitleCell.value =
    "Advertiser Media-Planning Intelligence · Reach, Engagement Efficiency & Vernacular Growth Signals";
  subTitleCell.font = { name: "Segoe UI", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
  subTitleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFF5333" } };
  subTitleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  wsSummary.getRow(2).height = 22;

  // Export Date & Time + Active Filter Scope
  wsSummary.mergeCells("A4:B4");
  wsSummary.getCell("A4").value = "Exported Date & Time:";
  wsSummary.getCell("A4").font = { name: "Segoe UI", size: 10, bold: true, color: { argb: "FF475569" } };
  wsSummary.mergeCells("C4:H4");
  wsSummary.getCell("C4").value = timestampStr;
  wsSummary.getCell("C4").font = { name: "Segoe UI", size: 10, bold: true, color: { argb: "FF0F172A" } };

  wsSummary.mergeCells("A5:B5");
  wsSummary.getCell("A5").value = "Active Report Scope:";
  wsSummary.getCell("A5").font = { name: "Segoe UI", size: 10, bold: true, color: { argb: "FF475569" } };
  wsSummary.mergeCells("C5:H5");
  wsSummary.getCell("C5").value = `${scopeStr}  (${summary.totalShows.toLocaleString()} shows matched out of ${fullSummary.totalShows.toLocaleString()} indexed)`;
  wsSummary.getCell("C5").font = { name: "Segoe UI", size: 10, color: { argb: "FF334155" } };

  for (const rNum of [4, 5]) {
    wsSummary.getRow(rNum).height = 20;
    for (let c = 1; c <= 8; c++) {
      wsSummary.getRow(rNum).getCell(c).fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF8FAFC" },
      };
      wsSummary.getRow(rNum).getCell(c).border = {
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
    }
  }

  // Executive KPI Scorecards (Rows 7-8)
  const kpis: Array<{
    startCol: string;
    endCol: string;
    label: string;
    value: number;
    numFmt: string;
  }> = [
    { startCol: "A", endCol: "B", label: "VERIFIED PODCASTS", value: summary.totalShows, numFmt: "#,##0" },
    { startCol: "C", endCol: "D", label: "COMBINED AVG VIEWS / EP", value: Math.round(summary.totalAvgViewsReach), numFmt: "#,##0" },
    { startCol: "E", endCol: "E", label: "AVG DPN SCORE", value: Number(summary.avgDpnScore.toFixed(1)), numFmt: "0.0" },
    { startCol: "F", endCol: "F", label: "AVG LIKE RATE", value: summary.avgLikeRate, numFmt: "0.00%" },
    { startCol: "G", endCol: "G", label: "AVG COMMENT RATE", value: summary.avgCommentRate, numFmt: "0.00%" },
    { startCol: "H", endCol: "H", label: "AVG AUDIENCE EFF.", value: summary.avgAudEff, numFmt: "0.00%" },
  ];

  wsSummary.getRow(7).height = 18;
  wsSummary.getRow(8).height = 28;
  for (const kpi of kpis) {
    if (kpi.startCol !== kpi.endCol) {
      wsSummary.mergeCells(`${kpi.startCol}7:${kpi.endCol}7`);
      wsSummary.mergeCells(`${kpi.startCol}8:${kpi.endCol}8`);
    }
    const lblCell = wsSummary.getCell(`${kpi.startCol}7`);
    lblCell.value = kpi.label;
    lblCell.font = { name: "Segoe UI", size: 8.5, bold: true, color: { argb: "FF64748B" } };
    lblCell.alignment = { horizontal: "center", vertical: "middle" };
    lblCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    lblCell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };

    const valCell = wsSummary.getCell(`${kpi.startCol}8`);
    valCell.value = kpi.value;
    valCell.numFmt = kpi.numFmt;
    valCell.font = { name: "Segoe UI", size: 14, bold: true, color: { argb: "FF0F172A" } };
    valCell.alignment = { horizontal: "center", vertical: "middle" };
    valCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    valCell.border = {
      bottom: { style: "medium", color: { argb: "FFFF5333" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  }

  // Strategic Narrative Section
  let curRow = 10;
  wsSummary.mergeCells(`A${curRow}:H${curRow}`);
  const thesisHdr = wsSummary.getCell(`A${curRow}`);
  thesisHdr.value = "STRATEGIC ADVERTISER & ECOSYSTEM INSIGHTS (DYNAMICALLY COMPUTED)";
  thesisHdr.font = { name: "Segoe UI", size: 11, bold: true, color: { argb: "FF0F172A" } };
  thesisHdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
  thesisHdr.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  wsSummary.getRow(curRow).height = 24;
  curRow += 1;

  for (const bullet of summary.strategicTakeaways) {
    wsSummary.mergeCells(`A${curRow}:H${curRow}`);
    const cell = wsSummary.getCell(`A${curRow}`);
    cell.value = `•  ${bullet}`;
    cell.font = { name: "Segoe UI", size: 10, color: { argb: "FF1E293B" } };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFBEB" } };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FFFDE68A" } },
      left: { style: "medium", color: { argb: "FFFF5333" } },
    };
    wsSummary.getRow(curRow).height = 34;
    curRow += 1;
  }

  // Embedded Visual Charts Grid (2x2 non-overlapping anchors)
  const charts = options.charts || [];
  if (charts.length > 0) {
    curRow += 1;
    wsSummary.mergeCells(`A${curRow}:H${curRow}`);
    const chartHdr = wsSummary.getCell(`A${curRow}`);
    chartHdr.value = "VISUAL INTELLIGENCE — ECOSYSTEM SCALE, LINGUISTIC SHIFT & ENGAGEMENT ROI";
    chartHdr.font = { name: "Segoe UI", size: 11, bold: true, color: { argb: "FF0F172A" } };
    chartHdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    chartHdr.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    wsSummary.getRow(curRow).height = 24;
    curRow += 1;

    const topChartRow = curRow;
    const rowSpan = 16;
    charts.forEach((chart, idx) => {
      const imageId = workbook.addImage({
        base64: uint8ToBase64(chart.pngBytes),
        extension: "png",
      });
      const isRight = idx % 2 === 1;
      const gridRowOffset = Math.floor(idx / 2) * (rowSpan + 1);
      const anchorRow = topChartRow - 1 + gridRowOffset;
      const anchorCol = isRight ? 4 : 0; // Col A (0) or Col E (4)

      wsSummary.addImage(imageId, {
        tl: { col: anchorCol, row: anchorRow },
        ext: { width: 530, height: 284 },
        editAs: "oneCell",
      });
    });

    curRow = topChartRow + Math.ceil(charts.length / 2) * (rowSpan + 1);
  } else {
    curRow += 1;
  }

  const writeSummaryTable = (
    title: string,
    headers: string[],
    tableRows: Array<(string | number)[]>,
    numFmts: Array<string | null>
  ) => {
    wsSummary.mergeCells(`A${curRow}:H${curRow}`);
    const secCell = wsSummary.getCell(`A${curRow}`);
    secCell.value = title;
    secCell.font = { name: "Segoe UI", size: 11, bold: true, color: { argb: "FF0F172A" } };
    secCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    secCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    wsSummary.getRow(curRow).height = 24;
    curRow += 1;

    const hdrRow = wsSummary.getRow(curRow);
    hdrRow.height = 22;
    headers.forEach((h, idx) => {
      const c = hdrRow.getCell(idx + 1);
      c.value = h;
      c.font = { name: "Segoe UI", size: 9.5, bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
      c.alignment = { vertical: "middle", horizontal: idx === 0 ? "left" : "right" };
    });
    curRow += 1;

    tableRows.forEach((rVals, rIdx) => {
      const row = wsSummary.getRow(curRow);
      row.height = 20;
      const bg = rIdx % 2 === 0 ? "FFFFFFFF" : "FFF8FAFC";
      rVals.forEach((val, idx) => {
        const c = row.getCell(idx + 1);
        c.value = val;
        if (numFmts[idx]) c.numFmt = numFmts[idx]!;
        c.font = { name: "Segoe UI", size: 9.5, bold: idx === 0, color: { argb: "FF0F172A" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
        c.alignment = { vertical: "middle", horizontal: idx === 0 || typeof val === "string" ? "left" : "right" };
        c.border = { bottom: { style: "thin", color: { argb: "FFE2E8F0" } } };
      });
      curRow += 1;
    });
    curRow += 1;
  };

  // Summary Breakdown Tables
  writeSummaryTable(
    "TIER BREAKDOWN — SCALE VS ENGAGEMENT EFFICIENCY",
    ["Tier", "Criteria", "Shows", "Share", "Avg Views / Ep", "Avg DPN Score", "Avg Like Rate", "Avg Aud Eff."],
    summary.tiers.map((t) => [
      t.tier,
      t.tier === "Heavyweights" ? "500k+ Avg Views" : t.tier === "Mainstream" ? "100k-500k Avg Views" : "<100k Avg Views",
      t.count,
      t.share,
      Math.round(t.avgViewsPerShow),
      Number(t.avgScore.toFixed(1)),
      t.avgLikeRate,
      t.avgAudEff,
    ]),
    [null, null, "#,##0", "0.0%", "#,##0", "0.0", "0.00%", "0.00%"]
  );

  writeSummaryTable(
    "INDIA LANGUAGE BREAKDOWN (TOP 15 LANGUAGES)",
    ["Language", "Classification", "Shows", "Share", "Avg Views / Ep", "Avg DPN Score", "Audio Mapped", "Avg Aud Eff."],
    summary.languages.slice(0, 15).map((l) => [
      l.name,
      ["Hindi", "English"].includes(l.name) ? "National" : l.name === "Unknown" ? "Unclassified" : "Regional / Vernacular",
      l.count,
      l.share,
      Math.round(l.avgViewsPerShow),
      Number(l.avgScore.toFixed(1)),
      l.audioCoverage,
      l.avgAudEff,
    ]),
    [null, null, "#,##0", "0.0%", "#,##0", "0.0", "0.0%", "0.00%"]
  );

  writeSummaryTable(
    "GENRE BREAKDOWN — CATEGORY SUPPLY & ENGAGEMENT (TOP 15 GENRES)",
    ["Genre", "Tier Focus", "Shows", "Share", "Avg Views / Ep", "Avg DPN Score", "Audio Mapped", "Avg Aud Eff."],
    summary.genres.slice(0, 15).map((g) => [
      g.name,
      g.count <= 25 ? "Low Clutter / Whitespace" : "High Volume Category",
      g.count,
      g.share,
      Math.round(g.avgViewsPerShow),
      Number(g.avgScore.toFixed(1)),
      g.audioCoverage,
      g.avgAudEff,
    ]),
    [null, null, "#,##0", "0.0%", "#,##0", "0.0", "0.0%", "0.00%"]
  );

  // =========================================================================
  // SHEET 2: FULL RANKINGS DATA
  // =========================================================================
  const wsData = workbook.addWorksheet("Full Rankings Data", {
    views: [{ state: "frozen", ySplit: 2 }],
  });

  wsData.mergeCells("A1:O1");
  const dataBanner = wsData.getCell("A1");
  dataBanner.value = `DPN Ranker Export · Exported: ${timestampStr} · Scope: ${scopeStr}`;
  dataBanner.font = { name: "Segoe UI", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
  dataBanner.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
  dataBanner.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  wsData.getRow(1).height = 24;

  const dataHeaders = [
    "Rank",
    "Show Name",
    "Tier",
    "DPN Score",
    "Subscribers",
    "Avg Views / Ep",
    "Episodes",
    "Like Rate",
    "Comment Rate",
    "Audience Efficiency",
    "Language",
    "Genre",
    "YouTube Playlist URL",
    "Spotify URL",
    "Apple Podcasts URL",
  ];

  wsData.columns = [
    { width: 8 },  // Rank
    { width: 38 }, // Show Name
    { width: 16 }, // Tier
    { width: 12 }, // DPN Score
    { width: 15 }, // Subscribers
    { width: 16 }, // Avg Views
    { width: 11 }, // Episodes
    { width: 13 }, // Like Rate
    { width: 15 }, // Comment Rate
    { width: 19 }, // Aud Eff
    { width: 15 }, // Language
    { width: 26 }, // Genre
    { width: 44 }, // YouTube URL
    { width: 36 }, // Spotify URL
    { width: 36 }, // Apple URL
  ];

  const headerRow = wsData.getRow(2);
  headerRow.height = 26;
  dataHeaders.forEach((hdr, idx) => {
    const c = headerRow.getCell(idx + 1);
    c.value = hdr;
    c.font = { name: "Segoe UI", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    c.alignment = {
      vertical: "middle",
      horizontal: idx >= 3 && idx <= 9 ? "right" : idx === 0 ? "center" : "left",
    };
    c.border = { bottom: { style: "medium", color: { argb: "FFFF5333" } } };
  });

  wsData.autoFilter = "A2:O2";

  const tierFillMap: Record<string, { bg: string; fg: string }> = {
    Heavyweights: { bg: "FFFEF3C7", fg: "FF92400E" },
    Mainstream: { bg: "FFDBEAFE", fg: "FF1E40AF" },
    "Rising Stars": { bg: "FFD1FAE5", fg: "FF065F46" },
  };

  options.filteredRows.forEach((row, index) => {
    const m = computeRowMetrics(row);
    const ytUrl = `https://www.youtube.com/playlist?list=${row.playlist_id}`;
    const spotifyUrl = row.spotify_url?.trim() || "";
    const appleUrl = row.apple_url?.trim() || "";

    const excelRow = wsData.addRow([
      index + 1,
      row.show_name || "Untitled Show",
      m.tier,
      Number((row.final_score || 0).toFixed(1)),
      m.subscribers,
      Math.round(m.avgViews),
      Number(row.total_episodes || 0),
      m.likeRate,
      m.commentRate,
      m.audEff,
      row.primary_language || "Unknown",
      row.genre || "General",
      { text: ytUrl, hyperlink: ytUrl },
      spotifyUrl ? { text: spotifyUrl, hyperlink: spotifyUrl } : "—",
      appleUrl ? { text: appleUrl, hyperlink: appleUrl } : "—",
    ]);

    excelRow.height = 22;
    const zebraBg = index % 2 === 0 ? "FFFFFFFF" : "FFF8FAFC";

    excelRow.eachCell((cell: any, colNum: number) => {
      cell.font = { name: "Segoe UI", size: 9.5, color: { argb: "FF0F172A" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zebraBg } };
      cell.border = { bottom: { style: "thin", color: { argb: "FFE2E8F0" } } };
      cell.alignment = {
        vertical: "middle",
        horizontal: colNum === 1 ? "center" : colNum >= 4 && colNum <= 10 ? "right" : "left",
      };
    });

    // Tier pill highlight
    const tierStyle = tierFillMap[m.tier];
    if (tierStyle) {
      const tierCell = excelRow.getCell(3);
      tierCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: tierStyle.bg } };
      tierCell.font = { name: "Segoe UI", size: 9.5, bold: true, color: { argb: tierStyle.fg } };
      tierCell.alignment = { vertical: "middle", horizontal: "center" };
    }

    // Numeric & percentage formats
    excelRow.getCell(1).numFmt = "#,##0";
    excelRow.getCell(2).font = { name: "Segoe UI", size: 9.5, bold: true, color: { argb: "FF0F172A" } };
    excelRow.getCell(4).numFmt = "0.0";
    excelRow.getCell(4).font = { name: "Segoe UI", size: 9.5, bold: true, color: { argb: "FF059669" } };
    excelRow.getCell(5).numFmt = "#,##0";
    excelRow.getCell(6).numFmt = "#,##0";
    excelRow.getCell(7).numFmt = "#,##0";
    excelRow.getCell(8).numFmt = "0.00%";
    excelRow.getCell(9).numFmt = "0.00%";
    excelRow.getCell(10).numFmt = "0.00%";
    excelRow.getCell(10).font = { name: "Segoe UI", size: 9.5, bold: true, color: { argb: "FFC2410C" } };

    // Hyperlink styling
    excelRow.getCell(13).font = { name: "Segoe UI", size: 9, underline: true, color: { argb: "FF2563EB" } };
    if (spotifyUrl) {
      excelRow.getCell(14).font = { name: "Segoe UI", size: 9, underline: true, color: { argb: "FF16A34A" } };
    }
    if (appleUrl) {
      excelRow.getCell(15).font = { name: "Segoe UI", size: 9, underline: true, color: { argb: "FF9333EA" } };
    }
  });

  const out = await workbook.xlsx.writeBuffer();
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

export async function exportStrategyWorkbook(options: {
  filteredRows: StrategyPlaylistRow[];
  allRows: StrategyPlaylistRow[];
  filters: ExportScopeFilters;
}) {
  const exportedAt = new Date();
  const fullSummary = buildStrategySummary(options.allRows);
  const summary = buildStrategySummary(options.filteredRows, fullSummary);
  const charts = await renderStrategyChartPngs(summary);

  const bytes = await buildStrategyWorkbookBuffer({
    ...options,
    exportedAt,
    charts,
  });

  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([arrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;

  const langStr =
    options.filters.language !== "All"
      ? `_${options.filters.language.replace(/\s+/g, "")}`
      : "";
  const genreStr =
    options.filters.genre !== "All"
      ? `_${options.filters.genre.replace(/\s+/g, "")}`
      : "";
  const tierStr =
    options.filters.tier !== "All"
      ? `_${options.filters.tier.replace(/\s+/g, "")}`
      : "";
  const dateStr = exportedAt.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  link.download = `dpn_podcast_strategy_report${tierStr}${langStr}${genreStr}_${dateStr}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

"use client";

import { useState } from "react";
import { deleteLabsPlaylist, fetchPlaylistSampleVideos, updateLabsPlaylistGenre, updateLabsPlaylistLanguage, addOrUpdatePlaylistRank, getLabsPlaylists, updateLabsPlaylistBoost, updateLabsPlaylistPlatformLinks } from "@/app/actions/labs";
import { Award, Trash2, ChevronDown, ChevronUp, Search, TrendingUp, ArrowUpDown, Eye, Heart, MessageSquare, Lock, Info, FileSpreadsheet } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { MobileSortFab } from "@/components/ui/mobile-sort-fab";
import { PODCAST_GENRES } from "@/lib/constants";
import { calculateHistoricalMetrics } from "@/lib/history_utils";

export default function LabsClient({ initialPlaylists, isAdmin, isLabs = false, isSignedIn = false }: { initialPlaylists: any[], isAdmin: boolean, isLabs?: boolean, isSignedIn?: boolean }) {
  const [playlists, setPlaylists] = useState(initialPlaylists);
  const [loading, setLoading] = useState(false);
  const [isSortSheetOpen, setIsSortSheetOpen] = useState(false);

  // White-Glove Onboarding & Boost Panel states
  const [isAdminPanelOpen, setIsAdminPanelOpen] = useState(false);
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [customDescription, setCustomDescription] = useState("");
  const [overrideLanguage, setOverrideLanguage] = useState("");
  const [overrideGenre, setOverrideGenre] = useState("");
  const [overrideCountry, setOverrideCountry] = useState("");
  const [spotifyUrl, setSpotifyUrl] = useState("");
  const [appleUrl, setAppleUrl] = useState("");
  const [isIncluded, setIsIncluded] = useState(true);
  const [ingestLoading, setIngestLoading] = useState(false);
  const [successResult, setSuccessResult] = useState<{ show_name: string; final_score: number; globalRank: number | null; is_disqualified: boolean; was_updated: boolean } | null>(null);

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessResult(null);
    if (!playlistUrl) return alert("Please enter a playlist URL or ID");
    setIngestLoading(true);
    try {
      const res = await addOrUpdatePlaylistRank({
        playlistUrlOrId: playlistUrl,
        title: customTitle || undefined,
        description: customDescription || undefined,
        language: overrideLanguage || undefined,
        genre: overrideGenre || undefined,
        country: overrideCountry || undefined,
        spotifyUrl: spotifyUrl.trim() || undefined,
        appleUrl: appleUrl.trim() || undefined,
        isIncluded
      });
      
      if (res.success) {
        // Refresh local playlist state
        const updated = await getLabsPlaylists();
        setPlaylists(updated);
        
        setSuccessResult({
          show_name: res.show_name || 'Playlist',
          final_score: res.final_score || 0,
          globalRank: res.global_rank || null,
          is_disqualified: res.is_disqualified || false,
          was_updated: res.was_updated || false
        });

        // Reset form fields
        setPlaylistUrl("");
        setCustomTitle("");
        setCustomDescription("");
        setOverrideLanguage("");
        setOverrideGenre("");
        setOverrideCountry("");
        setSpotifyUrl("");
        setAppleUrl("");
        setIsIncluded(true);
      } else {
        alert(`Failed to ingest playlist: ${res.error}`);
      }
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    } finally {
      setIngestLoading(false);
    }
  };
  
  const [searchTerm, setSearchTerm] = useState("");
  const [sortColumn, setSortColumn] = useState<string>("final_score");
  const [sortDirection, setSortDirection] = useState<"desc" | "asc">("desc");
  const [languageFilter, setLanguageFilter] = useState("All");
  const [genreFilter, setGenreFilter] = useState("All");
  const [trendFilter, setTrendFilter] = useState<"All" | "Gainers" | "Losers">("All");
  const [activeTier, setActiveTier] = useState<"All" | "Heavyweights" | "Mainstream" | "Rising Stars">("All");

  const uniqueLanguages = Array.from(new Set(initialPlaylists.map(p => p.primary_language || 'Unknown'))).filter(Boolean);
  const uniqueGenres = Array.from(new Set(initialPlaylists.map(p => p.genre || 'General'))).filter(Boolean);

  const handleSort = (col: string) => {
    if (sortColumn === col) {
      setSortDirection(prev => prev === "desc" ? "asc" : "desc");
    } else {
      setSortColumn(col);
      setSortDirection(col === "show_name" || col === "genre" ? "asc" : "desc");
    }
  };

  const playlistsWithGlobalRank = [...playlists]
    .sort((a, b) => (b.final_score || 0) - (a.final_score || 0))
    .map((p, index) => ({ ...p, globalRank: index + 1 }));

  // Filter by tier, category and language first to establish the contextual rank
  const categorizedPlaylists = playlistsWithGlobalRank
    .filter(p => {
      const matchesLanguage = languageFilter === "All" || (p.primary_language || 'Unknown') === languageFilter;
      const matchesGenre = genreFilter === "All" || (p.genre || 'General') === genreFilter;
      
      let matchesTier = true;
      const avgViews = p.average_views_per_episode || 0;
      if (activeTier === "Heavyweights") matchesTier = avgViews >= 500000;
      else if (activeTier === "Mainstream") matchesTier = avgViews >= 100000 && avgViews < 500000;
      else if (activeTier === "Rising Stars") matchesTier = avgViews < 100000;

      return matchesLanguage && matchesGenre && matchesTier;
    })
    .map((p, index) => ({ ...p, displayRank: index + 1 }));

  // Then apply search on top of the contextually ranked playlists
  const baseFilteredAndRankedPlaylists = categorizedPlaylists
    .filter(p => {
      if (!searchTerm) return true;
      const lowerSearch = searchTerm.toLowerCase();
      
      const inShowName = p.show_name?.toLowerCase().includes(lowerSearch);
      const inDesc = p.description?.toLowerCase().includes(lowerSearch);
      const inChannelDesc = p.channel_description?.toLowerCase().includes(lowerSearch);
      const inGenre = p.genre?.toLowerCase().includes(lowerSearch);
      const inLang = p.primary_language?.toLowerCase().includes(lowerSearch);
      
      return inShowName || inDesc || inChannelDesc || inGenre || inLang;
    });

  let filteredAndRankedPlaylists = baseFilteredAndRankedPlaylists;
  if (trendFilter !== "All") {
    const withMetrics = baseFilteredAndRankedPlaylists.map(p => {
      const metrics = calculateHistoricalMetrics(p.podcast_history || [], p.displayRank);
      return { ...p, metrics };
    });

    if (trendFilter === "Gainers") {
      filteredAndRankedPlaylists = withMetrics
        .filter(p => p.displayRank <= 100 && ((p.metrics.rankChange !== null && p.metrics.rankChange > 0) || p.metrics.isNew))
        .sort((a, b) => {
          const getEffectiveGain = (p: any) => p.metrics.isNew && p.metrics.rankChange === null ? 101 - p.displayRank : (p.metrics.rankChange || 0);
          return getEffectiveGain(b) - getEffectiveGain(a);
        })
        .slice(0, 20);
    } else if (trendFilter === "Losers") {
      filteredAndRankedPlaylists = withMetrics
        .filter(p => p.displayRank <= 100 && p.metrics.rankChange !== null && p.metrics.rankChange < 0)
        .sort((a, b) => (a.metrics.rankChange || 0) - (b.metrics.rankChange || 0)) // Most negative first
        .slice(0, 20);
    }
  }

  const sortedPlaylists = [...filteredAndRankedPlaylists].sort((a, b) => {
    // Maintain Gainers/Losers sort order if default sorting is active
    if (trendFilter !== "All" && sortColumn === "final_score" && sortDirection === "desc") {
      return 0; 
    }

    const aBlurred = !isSignedIn && !isLabs && a.globalRank > 10;
    const bBlurred = !isSignedIn && !isLabs && b.globalRank > 10;
    
    if (aBlurred && !bBlurred) return 1;
    if (!aBlurred && bBlurred) return -1;
    if (aBlurred && bBlurred) return a.globalRank - b.globalRank;

    let valA = (a as any)[sortColumn];
    let valB = (b as any)[sortColumn];

    if (valA < valB) return sortDirection === "asc" ? -1 : 1;
    if (valA > valB) return sortDirection === "asc" ? 1 : -1;
    return 0;
  });

  const exportToCSV = () => {
    const headers = ["Rank", "Show Name", "Tier", "Subscribers", "DPN Score", "Avg Views", "Episodes", "Playlist URL", "Language", "Genre"];
    const rows = sortedPlaylists.map((p, index) => {
      const avgViews = p.average_views_per_episode || 0;
      const tier = avgViews >= 500000 ? "Heavyweights" : avgViews >= 100000 ? "Mainstream" : "Rising Stars";
      return [
        index + 1,
        `"${(p.show_name || '').replace(/"/g, '""')}"`,
        tier,
        p.subscriber_count || 0,
        p.final_score?.toFixed(1) || '0',
        avgViews,
        p.total_episodes || 0,
        `https://www.youtube.com/playlist?list=${p.playlist_id}`,
        p.primary_language || '',
        p.genre || ''
      ];
    });

    const csvContent = [
      headers.join(","),
      ...rows.map(r => r.join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    const langStr = languageFilter !== 'All' ? `_${languageFilter.replace(/\\s+/g, '')}` : '';
    const genreStr = genreFilter !== 'All' ? `_${genreFilter.replace(/\\s+/g, '')}` : '';
    const dateStr = new Date().toISOString().replace(/[:.]/g, '-');
    link.setAttribute("download", `dpn_ranker_export${langStr}${genreStr}_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this test playlist?")) return;
    setLoading(true);
    try {
      const res = await deleteLabsPlaylist(id);
      if (res.success) {
        setPlaylists(prev => prev.filter(p => p.playlist_id !== id));
      } else {
        alert(res.error || "Failed to delete");
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`min-h-screen bg-background text-foreground ${!isLabs ? 'pb-24' : ''}`}>
      {/* Header matching main site */}
      {isLabs && (
        <div className="bg-dentsu w-full py-20 px-4 md:px-8 border-b border-border shadow-2xl relative overflow-hidden">
          <div className="absolute inset-0 opacity-10 bg-[radial-gradient(circle_at_50%_120%,rgba(255,255,255,0.8),transparent)] pointer-events-none"></div>
          <div className="max-w-7xl mx-auto relative z-10 flex flex-col items-center text-center">
            <span className="inline-block px-3 py-1 mb-6 text-xs font-bold uppercase tracking-widest text-white/80 bg-black/20 rounded-full backdrop-blur-sm border border-white/10">
              Internal Alpha
            </span>
            <h1 className="text-4xl md:text-6xl lg:text-7xl font-heading font-black text-white tracking-tight leading-[1.1] mb-6 drop-shadow-lg">
              Labs Ranking Engine
            </h1>
            <p className="text-lg md:text-xl text-white/90 max-w-2xl mx-auto font-medium leading-relaxed drop-shadow">
              Isolated environment testing the new playlist-based ranking logic. Changes here do not affect the main DPN Ranker.
            </p>
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto py-12 px-4 md:px-8 flex flex-col gap-6">
        
        {isAdmin && (
          <div className="bg-card border border-border rounded-xl p-6 shadow-md">
            <div className="flex items-center justify-between cursor-pointer" onClick={() => setIsAdminPanelOpen(!isAdminPanelOpen)}>
              <h2 className="font-heading text-lg font-bold flex items-center text-foreground gap-2">
                <Award className="w-5 h-5 text-dentsu" />
                White-Glove Onboarding & Boost Controls
              </h2>
              <Button variant="ghost" size="sm">
                {isAdminPanelOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </Button>
            </div>
            
            {isAdminPanelOpen && (
              <div className="border-t border-border mt-6 pt-4">
                {successResult && (
                  <div className={`mb-4 p-4 rounded-xl flex flex-col gap-2 animate-in fade-in zoom-in duration-300 ${successResult.is_disqualified ? 'bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900' : 'bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900'}`}>
                    <h3 className={`font-bold ${successResult.is_disqualified ? 'text-amber-800 dark:text-amber-400' : 'text-green-800 dark:text-green-400'}`}>
                      {successResult.is_disqualified ? 'Playlist Ingested, but Disqualified' : successResult.was_updated ? 'Playlist Successfully Updated!' : 'Playlist Successfully Ingested!'}
                    </h3>
                    <p className={`text-sm ${successResult.is_disqualified ? 'text-amber-700 dark:text-amber-500' : 'text-green-700 dark:text-green-500'}`}>
                      <strong>{successResult.show_name}</strong> was {successResult.was_updated ? 'updated in' : 'added to'} the database. {successResult.is_disqualified && "However, it does not qualify for the active ranker because it hasn't released a new episode in the last 90 days."}
                    </p>
                    <div className="flex items-center gap-4 mt-2">
                      <div className="bg-white dark:bg-background px-3 py-1.5 rounded-lg shadow-sm border border-border flex items-center gap-2">
                        <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Score</span>
                        <span className="font-mono font-bold text-lg text-dentsu">{successResult.final_score.toFixed(1)}</span>
                      </div>
                      {!successResult.is_disqualified && (
                        <div className="bg-white dark:bg-background px-3 py-1.5 rounded-lg shadow-sm border border-border flex items-center gap-2">
                          <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Rank</span>
                          <span className="font-mono font-bold text-lg">#{successResult.globalRank || '?'}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <form onSubmit={handleIngest} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 col-span-1 md:col-span-2">
                  <label className="text-sm font-semibold text-foreground">YouTube Playlist URL or ID *</label>
                  <Input 
                    placeholder="https://www.youtube.com/playlist?list=..." 
                    value={playlistUrl}
                    onChange={e => setPlaylistUrl(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-foreground">Custom Title (Optional)</label>
                  <Input 
                    placeholder="Override show name" 
                    value={customTitle}
                    onChange={e => setCustomTitle(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-foreground">Custom Description (Optional)</label>
                  <Input 
                    placeholder="Override description" 
                    value={customDescription}
                    onChange={e => setCustomDescription(e.target.value)}
                  />
                </div>



                <div className="space-y-2">
                  <label className="text-sm font-semibold text-foreground">Genre Override</label>
                  <select 
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-foreground"
                    value={overrideGenre}
                    onChange={e => setOverrideGenre(e.target.value)}
                  >
                    <option value="">Detect automatically</option>
                    {PODCAST_GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-foreground">Language Override</label>
                  <Input 
                    placeholder="e.g. English, Hindi, Tamil" 
                    value={overrideLanguage}
                    onChange={e => setOverrideLanguage(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-foreground">Country Override</label>
                  <Input 
                    placeholder="e.g. India, United States" 
                    value={overrideCountry}
                    onChange={e => setOverrideCountry(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-foreground">Spotify Show URL (Optional)</label>
                  <Input 
                    placeholder="https://open.spotify.com/show/..." 
                    value={spotifyUrl}
                    onChange={e => setSpotifyUrl(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-foreground">Apple Podcasts URL (Optional)</label>
                  <Input 
                    placeholder="https://podcasts.apple.com/..." 
                    value={appleUrl}
                    onChange={e => setAppleUrl(e.target.value)}
                  />
                </div>

                <div className="flex items-center space-x-2 pt-8">
                  <input 
                    type="checkbox"
                    id="isIncluded"
                    className="h-4 w-4 rounded border-gray-300 text-dentsu focus:ring-dentsu"
                    checked={isIncluded}
                    onChange={e => setIsIncluded(e.target.checked)}
                  />
                  <label htmlFor="isIncluded" className="text-sm font-semibold text-foreground">
                    Include in Ranker list
                  </label>
                </div>

                <div className="col-span-1 md:col-span-2 flex justify-end gap-2 pt-4 border-t border-border mt-2">
                  <Button 
                    type="submit" 
                    className="bg-dentsu hover:bg-dentsu/90 text-white font-bold"
                    disabled={ingestLoading}
                  >
                    {ingestLoading ? "Processing YouTube Data..." : "Onboard & Recalculate"}
                  </Button>
                </div>
              </form>
              </div>
            )}
          </div>
        )}

        {/* Tiered Navigation Tabs */}
        <div className="flex w-full border-b border-border bg-card/60 backdrop-blur-sm rounded-xl overflow-x-auto shadow-sm">
          {(["All", "Heavyweights", "Mainstream", "Rising Stars"] as const).map((tier) => (
            <button
              key={tier}
              onClick={() => setActiveTier(tier)}
              className={`flex-1 min-w-[140px] py-3.5 px-4 text-xs md:text-sm font-semibold transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                activeTier === tier 
                  ? 'border-dentsu text-dentsu bg-dentsu/5' 
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/40'
              }`}
            >
              {tier === "All" && "🌐 All Podcasts"}
              {tier === "Heavyweights" && "🏆 Heavyweights (500k+)"}
              {tier === "Mainstream" && "🚀 Mainstream (100k-500k)"}
              {tier === "Rising Stars" && "🌟 Rising Stars (<100k)"}
            </button>
          ))}
        </div>

        {/* Filters Bar */}
        <div className="flex flex-col md:flex-row gap-4 mb-4 bg-card border border-border p-4 rounded-xl shadow-sm">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder="Search playlists..." 
              className="pl-9 h-10 bg-background"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-4">
            <select className="flex h-10 w-full md:w-48 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={languageFilter} onChange={e => setLanguageFilter(e.target.value)}>
              <option value="All">All Languages</option>
              {uniqueLanguages.map(l => <option key={l as string} value={l as string}>{l as React.ReactNode}</option>)}
            </select>
            <select className="flex h-10 w-full md:w-48 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={genreFilter} onChange={e => setGenreFilter(e.target.value)}>
              <option value="All">All Genres</option>
              {uniqueGenres.map(g => <option key={g as string} value={g as string}>{g as React.ReactNode}</option>)}
            </select>
            <select className="flex h-10 w-full md:w-48 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={trendFilter} onChange={e => setTrendFilter(e.target.value as any)}>
              <option value="All">All Trends</option>
              <option value="Gainers">Top 20 Gainers</option>
              <option value="Losers">Top 20 Losers</option>
            </select>
            {isAdmin && (
              <button 
                onClick={exportToCSV}
                title="Export to Excel"
                className="flex items-center justify-center w-10 h-10 bg-green-100 hover:bg-green-200 text-green-700 rounded-md border border-green-200 transition-colors flex-shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
        
        <div className="w-full overflow-hidden rounded-2xl border border-border bg-card shadow-xl relative">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse hidden md:table">
              <thead>
                <tr className="bg-muted/50 border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="p-4 w-40 text-center font-bold">Rank</th>
                  <th className="p-4 font-bold cursor-pointer hover:bg-muted/80 transition-colors select-none" onClick={() => handleSort('show_name')}>
                    <div className="flex items-center gap-1">Creator <ArrowUpDown className="w-3 h-3 text-muted-foreground" /></div>
                  </th>
                  <th className="p-4 font-bold cursor-pointer hover:bg-muted/80 transition-colors select-none" onClick={() => handleSort('total_episodes')}>
                    <div className="flex items-center gap-1">Episodes <ArrowUpDown className="w-3 h-3 text-muted-foreground" /></div>
                  </th>
                  <th className="p-4 font-bold text-right cursor-pointer hover:bg-muted/80 transition-colors select-none" onClick={() => handleSort('average_views_per_episode')}>
                    <div className="flex items-center justify-end gap-1">Avg Views <ArrowUpDown className="w-3 h-3 text-muted-foreground" /></div>
                  </th>
                  <th className="p-4 font-bold cursor-pointer hover:bg-muted/80 transition-colors select-none" onClick={() => handleSort('genre')}>
                    <div className="flex items-center gap-1">Category <ArrowUpDown className="w-3 h-3 text-muted-foreground" /></div>
                  </th>
                  <th className="p-4 font-bold text-right cursor-pointer hover:bg-muted/80 transition-colors select-none" onClick={() => handleSort('final_score')}>
                    <div className="flex items-center justify-end gap-2">
                      <span className="flex items-center gap-1">DPN Score <ArrowUpDown className="w-3 h-3 text-muted-foreground" /></span>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger onClick={(e) => e.stopPropagation()}>
                            <Info className="w-4 h-4 text-muted-foreground hover:text-foreground transition-colors" />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-sm p-4 bg-slate-950 border border-slate-800 shadow-2xl rounded-xl animate-in fade-in zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=closed]:zoom-out-95 text-slate-200 text-left">
                            <p className="text-slate-300 text-xs leading-relaxed">
                              DPN Score is a proprietary quality score that combines audience engagement, publishing activity, content depth, and overall podcast reliability into a single rating.
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                  </th>
                  <th className="w-16"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sortedPlaylists.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-12 text-center text-muted-foreground">
                      No playlists match the current filters.
                    </td>
                  </tr>
                ) : (
                  sortedPlaylists.map((p, idx) => {
                    const isBlurred = !isSignedIn && !isLabs && p.globalRank > 10;
                    return (
                      <PlaylistTableRow 
                        key={p.playlist_id} 
                        p={p} 
                        rank={(p as any).displayRank || p.globalRank} 
                        isBlurred={isBlurred} 
                        handleDelete={handleDelete} 
                        isAdmin={isAdmin} 
                        onGenreChange={(id, newGenre) => {
                          setPlaylists(prev => prev.map(item => item.playlist_id === id ? { ...item, genre: newGenre } : item));
                        }}
                        onLanguageChange={(id, newLang) => {
                          setPlaylists(prev => prev.map(item => item.playlist_id === id ? { ...item, primary_language: newLang } : item));
                        }}
                        onLinksChange={(channelId, newSpotify, newApple) => {
                          setPlaylists(prev => prev.map(item => item.channel_id === channelId ? { ...item, spotify_url: newSpotify, apple_url: newApple } : item));
                        }}
                      />
                    );
                  })
                )}
              </tbody>
            </table>
            
            {/* Mobile Tiles View */}
            <div className="flex flex-col md:hidden divide-y divide-border">
              {sortedPlaylists.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground">
                  No playlists match the current filters.
                </div>
              ) : (
                sortedPlaylists.map((p, idx) => {
                  const isBlurred = !isSignedIn && !isLabs && p.globalRank > 10;
                  return (
                    <PlaylistMobileTile 
                      key={p.playlist_id} 
                      p={p} 
                      rank={(p as any).displayRank || p.globalRank} 
                      isBlurred={isBlurred} 
                      handleDelete={handleDelete} 
                      isAdmin={isAdmin} 
                      onGenreChange={(id, newGenre) => {
                        setPlaylists(prev => prev.map(item => item.playlist_id === id ? { ...item, genre: newGenre } : item));
                      }}
                      onLanguageChange={(id, newLang) => {
                        setPlaylists(prev => prev.map(item => item.playlist_id === id ? { ...item, primary_language: newLang } : item));
                      }}
                    />
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
      
      <MobileSortFab onClick={() => setIsSortSheetOpen(true)} />
      
      <BottomSheet isOpen={isSortSheetOpen} onClose={() => setIsSortSheetOpen(false)} title="Sort Rankings">
        <div className="flex flex-col gap-6 pb-6">
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-muted-foreground uppercase tracking-wider">Sort By</h4>
            <div className="grid grid-cols-1 gap-2">
              {[
                { id: 'final_score', label: 'DPN Score' },
                { id: 'show_name', label: 'Creator Name' },
                { id: 'total_episodes', label: 'Total Episodes' },
                { id: 'average_views_per_episode', label: 'Average Views' },
                { id: 'genre', label: 'Category' }
              ].map(opt => (
                <label key={opt.id} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${sortColumn === opt.id ? 'bg-dentsu/10 border-dentsu text-foreground' : 'bg-background border-border text-foreground hover:bg-muted'}`}>
                  <input type="radio" name="sortColumn" value={opt.id} checked={sortColumn === opt.id} onChange={() => setSortColumn(opt.id)} className="w-4 h-4 text-dentsu focus:ring-dentsu" />
                  <span className="font-medium">{opt.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-muted-foreground uppercase tracking-wider">Order</h4>
            <div className="grid grid-cols-2 gap-2">
              <label className={`flex items-center justify-center gap-2 p-3 rounded-xl border cursor-pointer transition-colors ${sortDirection === 'desc' ? 'bg-dentsu/10 border-dentsu text-foreground' : 'bg-background border-border text-foreground hover:bg-muted'}`}>
                <input type="radio" name="sortDirection" value="desc" checked={sortDirection === 'desc'} onChange={() => setSortDirection('desc')} className="sr-only" />
                <span className="font-medium">Descending</span>
              </label>
              <label className={`flex items-center justify-center gap-2 p-3 rounded-xl border cursor-pointer transition-colors ${sortDirection === 'asc' ? 'bg-dentsu/10 border-dentsu text-foreground' : 'bg-background border-border text-foreground hover:bg-muted'}`}>
                <input type="radio" name="sortDirection" value="asc" checked={sortDirection === 'asc'} onChange={() => setSortDirection('asc')} className="sr-only" />
                <span className="font-medium">Ascending</span>
              </label>
            </div>
          </div>
          <Button onClick={() => setIsSortSheetOpen(false)} className="w-full bg-dentsu hover:bg-dentsu/90 text-white font-bold h-12 rounded-xl mt-2">
            Apply Sort
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}

function PlaylistTableRow({ rank, p, handleDelete, isAdmin, isBlurred = false, onGenreChange, onLanguageChange, onLinksChange }: { rank: number, p: any, handleDelete: (id: string) => void, isAdmin: boolean, isBlurred?: boolean, onGenreChange: (id: string, genre: string) => void, onLanguageChange: (id: string, lang: string) => void, onLinksChange: (channelId: string, spotifyUrl: string | null, appleUrl: string | null) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [videos, setVideos] = useState<any[]>([]);
  const [hasFetched, setHasFetched] = useState(false);
  const [boostVal, setBoostVal] = useState(p.manual_boost?.toString() || "0");
  const [penaltyVal, setPenaltyVal] = useState(p.manual_penalty?.toString() || "0");
  const [saveLoading, setSaveLoading] = useState(false);
  const [spotifyUrlVal, setSpotifyUrlVal] = useState(p.spotify_url || "");
  const [appleUrlVal, setAppleUrlVal] = useState(p.apple_url || "");
  const [linksSaveLoading, setLinksSaveLoading] = useState(false);

  const decodeHTML = (html: string) => {
    if (!html) return '';
    return html.replace(/&amp;/g, '&')
               .replace(/&quot;/g, '"')
               .replace(/&#39;/g, "'")
               .replace(/&lt;/g, '<')
               .replace(/&gt;/g, '>');
  };

  const toggleExpand = async () => {
    if (isBlurred) {
      window.location.href = '/login';
      return;
    }
    if (!expanded && !hasFetched) {
      setLoading(true);
      const res = await fetchPlaylistSampleVideos(p.playlist_id);
      if (res.success) {
        setVideos(res.videos);
        setHasFetched(true);
      }
      setLoading(false);
    }
    setExpanded(!expanded);
  };

  if (isBlurred) {
    return (
      <tr className="bg-card border-b border-border/50 group relative hover:bg-muted/30 transition-colors">
        <td className="p-4 text-center border-r border-border/50">
          <span className="font-mono font-bold text-xl text-foreground opacity-40 blur-[3px] select-none">{rank}</span>
        </td>
        <td className="p-4">
          <div className="flex items-center space-x-4 opacity-60 blur-[3px] select-none pointer-events-none">
            <div className="relative w-12 h-12 rounded-full overflow-hidden border border-border shadow-sm flex-shrink-0">
              {p.thumbnail_url ? (
                <img src={p.thumbnail_url} alt="thumbnail" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-indigo-500/20 to-purple-500/20 flex items-center justify-center text-primary font-bold">
                  {(Array.from(decodeHTML(p.show_name).trim())[0] || '?').toUpperCase()}
                </div>
              )}
            </div>
            <div>
              <div className="font-bold text-base text-foreground">{decodeHTML(p.show_name)}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{p.channel_name || 'YouTube Channel'}</div>
            </div>
          </div>
        </td>
        <td colSpan={5} className="p-4 relative h-[88px]">
          <div className="absolute inset-0 flex items-center justify-end z-10 w-full h-full pr-12">
            <Button onClick={(e) => { e.stopPropagation(); window.location.href = '/login'; }} className="bg-dentsu hover:bg-dentsu/90 text-white rounded-full shadow-lg font-bold px-6 animate-in fade-in zoom-in duration-300 flex items-center gap-2">
              <Lock className="w-4 h-4" /> Unlock
            </Button>
          </div>
          <div className="flex items-center justify-between w-full opacity-60 blur-[3px] select-none pointer-events-none">
            <div>
              <div className="font-mono font-bold">{p.total_episodes}</div>
              <div className="text-xs text-muted-foreground">Episodes</div>
            </div>
            <div className="text-right">
              <div className="font-mono font-bold text-green-600 flex items-center justify-end gap-1">
                <TrendingUp className="w-3 h-3" />
                {p.average_views_per_episode !== null && p.average_views_per_episode !== undefined ? (p.average_views_per_episode > 1000000 ? (p.average_views_per_episode / 1000000).toFixed(1) + 'M' : p.average_views_per_episode > 1000 ? (p.average_views_per_episode / 1000).toFixed(1) + 'k' : Math.round(p.average_views_per_episode)) : 'N/A'}
              </div>
            </div>
            <div>
              <span className="text-xs font-semibold tracking-wide text-foreground uppercase block">{p.genre || 'General'}</span>
              <span className="text-[11px] font-medium text-muted-foreground">{p.primary_language || 'English'}</span>
            </div>
            <div className="inline-flex items-center space-x-1 px-3 py-1 rounded-lg bg-spotify/10">
              <TrendingUp className="w-4 h-4 text-spotify" />
              <span className="text-spotify font-mono font-bold text-lg">{p.dpn_score || 'N/A'}</span>
            </div>
            <ChevronDown className="w-5 h-5 text-muted-foreground" />
          </div>
        </td>
      </tr>
    );
  }

  return (
    <>
      <tr className={`transition-colors group hover:bg-muted/30 cursor-pointer ${expanded ? 'bg-muted/10' : 'bg-card'}`} onClick={toggleExpand}>
        <td className="p-4 text-center border-r border-border/50">
          <div className="flex flex-col items-center justify-center gap-2">
            <div className="flex items-center gap-2">
              {rank <= 3 ? (
                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${
                  rank === 1 ? 'bg-yellow-500/20 text-yellow-600 dark:text-yellow-400' :
                  rank === 2 ? 'bg-slate-400/20 text-slate-600 dark:text-slate-300' :
                  'bg-amber-700/20 text-amber-700 dark:text-amber-500'
                }`}>
                  <Award className="w-4 h-4 mr-0.5"/>{rank}
                </div>
              ) : (
                <span className="font-mono font-bold text-xl text-foreground">{rank}</span>
              )}
              {(() => {
                const metrics = p.metrics || calculateHistoricalMetrics(p.podcast_history || [], rank);
                if (metrics.isNew && rank <= 100) {
                  return (
                    <span className="text-[10px] font-bold mt-1 text-amber-500 uppercase tracking-widest w-6 text-center">
                      NEW
                    </span>
                  );
                }
                return metrics.rankChange !== null ? (
                  <span className={`text-xs font-bold w-6 text-center ${metrics.rankChange > 0 ? 'text-green-500' : metrics.rankChange < 0 ? 'text-red-500' : 'text-muted-foreground'}`}>
                    {metrics.rankChange > 0 ? `+${metrics.rankChange}` : metrics.rankChange < 0 ? `${metrics.rankChange}` : '-'}
                  </span>
                ) : (
                  <span className="text-xs font-bold w-6 text-center text-muted-foreground">-</span>
                );
              })()}
            </div>
          </div>
        </td>
        <td className="p-4">
          <div className="flex items-center space-x-4 transition-all duration-300">
            <div className="relative w-12 h-12 rounded-full overflow-hidden border border-border shadow-sm group-hover:border-dentsu transition-colors flex-shrink-0">
              {p.thumbnail_url ? (
                <img src={p.thumbnail_url} alt="thumbnail" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-indigo-500/20 to-purple-500/20 flex items-center justify-center text-primary font-bold">
                  {(Array.from(decodeHTML(p.show_name).trim())[0] || '?').toUpperCase()}
                </div>
              )}
            </div>
            <div>
              <div className="font-bold text-base text-foreground group-hover:text-dentsu transition-colors flex items-center gap-2">
                {decodeHTML(p.show_name)}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
                <span>{p.channel_name || 'YouTube Channel'}</span>
                
                {/* Smart Spotify Badge */}
                {p.spotify_url && (
                  <a 
                    href={p.spotify_url} 
                    target="_blank" 
                    rel="noreferrer" 
                    title="Listen on Spotify"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center justify-center text-[#1DB954] hover:scale-110 transition-transform"
                  >
                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/>
                    </svg>
                  </a>
                )}

                {/* Smart Apple Podcasts Badge */}
                {p.apple_url && (
                  <a 
                    href={p.apple_url} 
                    target="_blank" 
                    rel="noreferrer" 
                    title="Listen on Apple Podcasts"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center justify-center text-[#B150E2] hover:scale-110 transition-transform"
                  >
                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                      <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.61-.75 1.04-1.8 1.01-2.87-.96.04-2.07.65-2.73 1.42-.56.64-1.06 1.7-1 2.76 1.07.08 2.11-.56 2.72-1.31z"/>
                    </svg>
                  </a>
                )}
              </div>
            </div>
          </div>
        </td>
        <td className="p-4">
          <div className="transition-all duration-300">
            <div className="font-mono font-bold">
              {p.total_episodes}
            </div>
            <div className="text-xs text-muted-foreground">Episodes</div>
          </div>
        </td>
        <td className="p-4 text-right">
          <div className="transition-all duration-300">
            <div className="font-mono font-bold text-green-600 flex items-center justify-end gap-1">
              <TrendingUp className="w-3 h-3" />
              {p.average_views_per_episode !== null && p.average_views_per_episode !== undefined ? (p.average_views_per_episode > 1000000 ? (p.average_views_per_episode / 1000000).toFixed(1) + 'M' : p.average_views_per_episode > 1000 ? (p.average_views_per_episode / 1000).toFixed(1) + 'k' : Math.round(p.average_views_per_episode)) : 'N/A'}
            </div>
          </div>
        </td>
        <td className="p-4">
          <div className="flex flex-col gap-2 items-start transition-all duration-300">
            {isAdmin ? (
              <select
                className="text-xs px-2 py-1.5 rounded border border-input bg-background max-w-[140px] focus:outline-none focus:ring-1 focus:ring-ring shadow-sm text-foreground"
                value={p.genre || 'General'}
                onChange={async (e) => {
                  const newGenre = e.target.value;
                  onGenreChange(p.playlist_id, newGenre);
                  await updateLabsPlaylistGenre(p.playlist_id, newGenre);
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <option value="" disabled>Select...</option>
                {PODCAST_GENRES.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-semibold tracking-wide text-foreground uppercase mt-0.5">
                {p.genre || 'General'}
              </span>
            )}
            
            {isAdmin ? (
              <input
                type="text"
                className="text-xs px-2 py-1.5 rounded border border-input bg-background w-[140px] focus:outline-none focus:ring-1 focus:ring-ring shadow-sm text-foreground"
                defaultValue={p.primary_language || 'English'}
                onBlur={async (e) => {
                  if (e.target.value !== p.primary_language) {
                    onLanguageChange(p.playlist_id, e.target.value);
                    await updateLabsPlaylistLanguage(p.playlist_id, e.target.value);
                  }
                }}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <span className="text-[11px] font-medium text-muted-foreground">
                {p.primary_language || 'English'}
              </span>
            )}
          </div>
        </td>
        <td className="p-4 text-right">
          <div className="flex items-center justify-end space-x-3">
            <div className="inline-flex items-center space-x-1 px-3 py-1 rounded-lg bg-spotify/10">
              <TrendingUp className="w-4 h-4 text-spotify" />
              <span className="text-spotify font-mono font-bold text-lg">
                {p.final_score.toFixed(1) || 'N/A'}
              </span>
            </div>
          </div>
        </td>
        <td className="p-4 text-right">
          <button 
            className="p-1 hover:bg-muted rounded-full transition-colors text-muted-foreground"
          >
            {expanded ? <ChevronUp className="w-5 h-5 text-muted-foreground" /> : <ChevronDown className="w-5 h-5 text-muted-foreground" />}
          </button>
        </td>
      </tr>

      {expanded && (
        <tr className="bg-muted/10 border-b border-border">
          <td colSpan={7} className="p-6">
            <div className="flex flex-col gap-6">
              
              <div className="flex flex-col gap-8">
                {/* Chart History Stats */}
                <div className="grid grid-cols-3 bg-background/50 border border-border rounded-xl p-4 md:p-6 shadow-sm mx-auto w-full max-w-4xl mt-2">
                  <div className="flex flex-col items-center justify-center border-r border-border/60">
                    <span className="text-[10px] md:text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2">Last Week</span>
                    <span className="font-heading font-black text-2xl md:text-3xl text-foreground drop-shadow-sm">
                      {(() => {
                        const m = calculateHistoricalMetrics(p.podcast_history || [], rank);
                        return m.lastWeekRank ? m.lastWeekRank : '-';
                      })()}
                    </span>
                  </div>
                  <div className="flex flex-col items-center justify-center border-r border-border/60">
                    <span className="text-[10px] md:text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2">Peak Rank</span>
                    <span className="font-heading font-black text-2xl md:text-3xl text-foreground drop-shadow-sm">
                      {(() => {
                        const m = calculateHistoricalMetrics(p.podcast_history || [], rank);
                        return m.peakRank ? m.peakRank : rank;
                      })()}
                    </span>
                  </div>
                  <div className="flex flex-col items-center justify-center">
                    <span className="text-[10px] md:text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2">Weeks in Top 20</span>
                    <span className="font-heading font-black text-2xl md:text-3xl text-foreground drop-shadow-sm">
                      {(() => {
                        const m = calculateHistoricalMetrics(p.podcast_history || [], rank);
                        return m.weeksInTop20;
                      })()}
                    </span>
                  </div>
                </div>

                {/* About the Creator & Playlist Stats */}
                <div className="flex flex-col md:flex-row gap-8">
                  <div className="flex-1 flex flex-col gap-3">
                    <h4 className="font-bold text-lg text-foreground font-heading">About the Creator</h4>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {p.description?.trim() ? (
                        <>
                          {decodeHTML(p.description).length > 300 ? (
                            <>
                              {decodeHTML(p.description).substring(0, 300)}... <a href={`https://www.youtube.com/playlist?list=${p.playlist_id}`} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">more</a>
                            </>
                          ) : (
                            decodeHTML(p.description)
                          )}
                        </>
                      ) : p.channel_description?.trim() ? (
                        <>
                          {decodeHTML(p.channel_description).length > 300 ? (
                            <>
                              {decodeHTML(p.channel_description).substring(0, 300)}... <a href={`https://www.youtube.com/channel/${p.channel_id}`} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">more</a>
                            </>
                          ) : (
                            decodeHTML(p.channel_description)
                          )}
                        </>
                      ) : (
                        "No description available for this playlist."
                      )}
                    </p>

                    {isAdmin && (
                      <div className="mt-4 flex flex-wrap gap-4">
                        <div className="p-4 border border-border rounded-xl bg-background/50 flex flex-col gap-3 w-full max-w-sm">
                          <h5 className="font-bold text-xs text-foreground uppercase tracking-wider">Manual Adjustment (Admin)</h5>
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Boost (0-100)</span>
                              <input 
                                type="number"
                                min="0"
                                max="100"
                                className="text-xs px-2.5 py-1.5 rounded border border-input bg-background w-full focus:outline-none focus:ring-1 focus:ring-ring text-foreground font-mono"
                                value={boostVal}
                                onChange={e => setBoostVal(e.target.value)}
                              />
                            </div>
                            <div className="space-y-1">
                              <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Penalty (0-100)</span>
                              <input 
                                type="number"
                                min="0"
                                max="100"
                                className="text-xs px-2.5 py-1.5 rounded border border-input bg-background w-full focus:outline-none focus:ring-1 focus:ring-ring text-foreground font-mono"
                                value={penaltyVal}
                                onChange={e => setPenaltyVal(e.target.value)}
                              />
                            </div>
                          </div>
                          <Button 
                            size="sm" 
                            className="bg-dentsu hover:bg-dentsu/90 text-white font-bold text-xs h-8 mt-1"
                            disabled={saveLoading}
                            onClick={async (e) => {
                              e.stopPropagation();
                              setSaveLoading(true);
                              try {
                                const res = await updateLabsPlaylistBoost(p.playlist_id, parseFloat(boostVal || "0"), parseFloat(penaltyVal || "0"));
                                if (res.success) {
                                  alert("Manual adjustments successfully saved!");
                                  window.location.reload();
                                } else {
                                  alert(res.error || "Failed to save adjustments");
                                }
                              } catch (err: any) {
                                alert(err.message);
                              } finally {
                                setSaveLoading(false);
                              }
                            }}
                          >
                            {saveLoading ? "Saving..." : "Save Adjustments"}
                          </Button>
                        </div>

                        <div className="p-4 border border-border rounded-xl bg-background/50 flex flex-col gap-3 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
                          <h5 className="font-bold text-xs text-foreground uppercase tracking-wider">Platform Links (Admin)</h5>
                          <div className="space-y-2.5">
                            <div className="space-y-1">
                              <span className="text-[10px] text-[#1DB954] font-semibold uppercase tracking-wider block">Spotify Show URL</span>
                              <div className="flex gap-1.5">
                                <input 
                                  type="url"
                                  placeholder="https://open.spotify.com/show/..."
                                  className="text-xs px-2.5 py-1.5 rounded border border-input bg-background w-full focus:outline-none focus:ring-1 focus:ring-ring text-foreground"
                                  value={spotifyUrlVal}
                                  onChange={e => setSpotifyUrlVal(e.target.value)}
                                />
                                {spotifyUrlVal && (
                                  <button type="button" onClick={() => setSpotifyUrlVal("")} title="Clear Spotify URL" className="px-2 text-xs text-muted-foreground hover:text-destructive border border-input rounded bg-background">×</button>
                                )}
                              </div>
                            </div>
                            <div className="space-y-1">
                              <span className="text-[10px] text-[#B150E2] font-semibold uppercase tracking-wider block">Apple Podcasts URL</span>
                              <div className="flex gap-1.5">
                                <input 
                                  type="url"
                                  placeholder="https://podcasts.apple.com/..."
                                  className="text-xs px-2.5 py-1.5 rounded border border-input bg-background w-full focus:outline-none focus:ring-1 focus:ring-ring text-foreground"
                                  value={appleUrlVal}
                                  onChange={e => setAppleUrlVal(e.target.value)}
                                />
                                {appleUrlVal && (
                                  <button type="button" onClick={() => setAppleUrlVal("")} title="Clear Apple URL" className="px-2 text-xs text-muted-foreground hover:text-destructive border border-input rounded bg-background">×</button>
                                )}
                              </div>
                            </div>
                          </div>
                          <Button 
                            size="sm" 
                            className="bg-dentsu hover:bg-dentsu/90 text-white font-bold text-xs h-8 mt-1"
                            disabled={linksSaveLoading}
                            onClick={async (e) => {
                              e.stopPropagation();
                              setLinksSaveLoading(true);
                              try {
                                const res = await updateLabsPlaylistPlatformLinks(p.channel_id, spotifyUrlVal, appleUrlVal);
                                if (res.success) {
                                  onLinksChange(p.channel_id, res.spotifyUrl ?? null, res.appleUrl ?? null);
                                  alert("Platform links updated!");
                                } else {
                                  alert(res.error || "Failed to update platform links");
                                }
                              } catch (err: any) {
                                alert(err.message);
                              } finally {
                                setLinksSaveLoading(false);
                              }
                            }}
                          >
                            {linksSaveLoading ? "Saving..." : "Save Links"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex-shrink-0 grid grid-cols-2 gap-4 h-fit border border-border rounded-xl p-4 bg-background/50">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Avg Views/Ep</span>
                      <span className="font-mono font-bold text-foreground text-sm">{Math.round(p.average_views_per_episode || 0).toLocaleString()}</span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Like Rate</span>
                      <span className="font-mono font-bold text-foreground text-sm">{p.average_views_per_episode ? ((p.average_likes_per_episode / p.average_views_per_episode) * 100).toFixed(2) : '0.00'}%</span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Comment Rate</span>
                      <span className="font-mono font-bold text-foreground text-sm">{p.average_views_per_episode ? ((p.average_comments_per_episode / p.average_views_per_episode) * 100).toFixed(2) : '0.00'}%</span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Aud Eff.</span>
                      <span className="font-mono font-bold text-primary text-sm">{p.average_views_per_episode ? (((p.average_likes_per_episode + p.average_comments_per_episode) / p.average_views_per_episode) * 100).toFixed(2) : '0.00'}%</span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Subscribers</span>
                      <span className="font-mono font-bold text-foreground text-sm">{p.subscriber_count ? Number(p.subscriber_count).toLocaleString() : 'N/A'}</span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Tier</span>
                      <span className="font-mono font-bold text-foreground text-sm">{(p.average_views_per_episode || 0) >= 500000 ? 'Heavyweights' : (p.average_views_per_episode || 0) >= 100000 ? 'Mainstream' : 'Rising Stars'}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-4">
                  <h4 className="font-bold text-sm text-foreground uppercase tracking-wider">Sample Videos</h4>
                  {isAdmin && (
                    <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => handleDelete(p.playlist_id)}>
                      <Trash2 className="w-4 h-4 mr-2" /> Delete Playlist
                    </Button>
                  )}
                </div>
                
                <div className="flex flex-col gap-3">
                  {loading && <div className="text-sm text-muted-foreground text-center py-4">Loading sample videos...</div>}
                  {!loading && videos.length === 0 && <div className="text-sm text-muted-foreground text-center py-4 border border-dashed border-border rounded-xl">No videos found or failed to fetch.</div>}
                  {!loading && (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {videos.map((video, vIdx) => (
                        <div key={vIdx} className="flex flex-col gap-2 bg-background p-3 rounded-xl border border-border shadow-sm group">
                          <iframe
                            width="100%"
                            height="180"
                            src={`https://www.youtube.com/embed/${video.videoId}`}
                            title={video.title}
                            frameBorder="0"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                            className="rounded-lg bg-muted"
                          ></iframe>
                          <div className="flex flex-col mt-1 px-1 gap-1">
                            <a href={`https://www.youtube.com/watch?v=${video.videoId}`} target="_blank" rel="noopener noreferrer" className="text-sm font-bold hover:text-primary transition-colors line-clamp-2 leading-snug">
                              {decodeHTML(video.title)}
                            </a>
                            <div className="flex items-center gap-3 text-[10px] text-muted-foreground font-mono mt-1">
                              <span>{new Date(video.publishedAt).toLocaleDateString()}</span>
                              {video.views && (
                                <span className="flex items-center gap-1" title="Views">
                                  <Eye className="w-3 h-3" /> {(video.views > 1000000 ? (video.views/1000000).toFixed(1) + 'M' : video.views > 1000 ? (video.views/1000).toFixed(1) + 'k' : video.views)}
                                </span>
                              )}
                              {video.likes && (
                                <span className="flex items-center gap-1" title="Likes">
                                  <Heart className="w-3 h-3" /> {(video.likes > 1000000 ? (video.likes/1000000).toFixed(1) + 'M' : video.likes > 1000 ? (video.likes/1000).toFixed(1) + 'k' : video.likes)}
                                </span>
                              )}
                              {video.comments && (
                                <span className="flex items-center gap-1" title="Comments">
                                  <MessageSquare className="w-3 h-3" /> {(video.comments > 1000000 ? (video.comments/1000000).toFixed(1) + 'M' : video.comments > 1000 ? (video.comments/1000).toFixed(1) + 'k' : video.comments)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function PlaylistMobileTile({ rank, p, handleDelete, isAdmin, isBlurred = false, onGenreChange, onLanguageChange }: { rank: number, p: any, handleDelete: (id: string) => void, isAdmin: boolean, isBlurred?: boolean, onGenreChange: (id: string, genre: string) => void, onLanguageChange: (id: string, lang: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [videos, setVideos] = useState<any[]>([]);
  const [hasFetched, setHasFetched] = useState(false);

  const decodeHTML = (html: string) => {
    if (!html) return '';
    return html.replace(/&amp;/g, '&')
               .replace(/&quot;/g, '"')
               .replace(/&#39;/g, "'")
               .replace(/&lt;/g, '<')
               .replace(/&gt;/g, '>');
  };

  const toggleExpand = async () => {
    if (isBlurred) {
      window.location.href = '/login';
      return;
    }
    if (!expanded && !hasFetched) {
      setLoading(true);
      const res = await fetchPlaylistSampleVideos(p.playlist_id);
      if (res.success) {
        setVideos(res.videos);
        setHasFetched(true);
      }
      setLoading(false);
    }
    setExpanded(!expanded);
  };

  if (isBlurred) {
    return (
      <div className="bg-card p-4 group relative hover:bg-muted/30 transition-colors border-b border-border/50">
         <div className="absolute top-4 right-4 z-20">
           <Button onClick={(e) => { e.stopPropagation(); window.location.href = '/login'; }} className="bg-dentsu hover:bg-dentsu/90 text-white rounded-full shadow-lg font-bold px-4 h-8 animate-in fade-in zoom-in duration-300 flex items-center gap-2 text-xs">
             <Lock className="w-3 h-3" /> Unlock
           </Button>
         </div>
         <div className="flex gap-4 opacity-60 blur-[3px] select-none pointer-events-none">
           <div className="font-mono font-bold text-2xl text-foreground opacity-40">{rank}</div>
           <div className="relative w-16 h-16 rounded-xl overflow-hidden border border-border shadow-sm flex-shrink-0">
             {p.thumbnail_url ? (
               <img src={p.thumbnail_url} alt="thumbnail" className="w-full h-full object-cover" />
             ) : (
               <div className="w-full h-full bg-gradient-to-br from-indigo-500/20 to-purple-500/20 flex items-center justify-center text-primary font-bold text-lg">
                 {(Array.from(decodeHTML(p.show_name).trim())[0] || '?').toUpperCase()}
               </div>
             )}
           </div>
           <div className="flex-1 min-w-0">
             <div className="font-bold text-base text-foreground line-clamp-1">{decodeHTML(p.show_name)}</div>
             <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{p.channel_name || 'YouTube Channel'}</div>
             <div className="mt-2 flex items-center justify-between">
               <span className="text-[10px] font-semibold uppercase">{p.genre || 'General'}</span>
               <div className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-spotify/10">
                 <TrendingUp className="w-3 h-3 text-spotify" />
                 <span className="text-spotify font-mono font-bold text-sm">{p.dpn_score || 'N/A'}</span>
               </div>
             </div>
           </div>
         </div>
      </div>
    );
  }

  return (
    <div className={`transition-colors cursor-pointer border-b border-border/50 ${expanded ? 'bg-muted/10' : 'bg-card'}`} onClick={toggleExpand}>
      <div className="p-4 flex gap-4">
        <div className="flex flex-col items-center min-w-[2rem] pt-1">
          {rank <= 3 ? (
            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${
              rank === 1 ? 'bg-yellow-500/20 text-yellow-600 dark:text-yellow-400' :
              rank === 2 ? 'bg-slate-400/20 text-slate-600 dark:text-slate-300' :
              'bg-amber-700/20 text-amber-700 dark:text-amber-500'
            }`}>
              <Award className="w-4 h-4 mr-0.5"/>{rank}
            </div>
          ) : (
            <span className="font-mono font-bold text-xl text-foreground">{rank}</span>
          )}
          {(() => {
            const metrics = p.metrics || calculateHistoricalMetrics(p.podcast_history || [], rank);
            if (metrics.isNew && rank <= 100) {
              return (
                <span className="text-[10px] font-bold mt-1 text-amber-500 uppercase tracking-widest">
                  NEW
                </span>
              );
            }
            return metrics.rankChange !== null ? (
              <span className={`text-[10px] font-bold mt-1 ${metrics.rankChange > 0 ? 'text-green-500' : metrics.rankChange < 0 ? 'text-red-500' : 'text-muted-foreground'}`}>
                {metrics.rankChange > 0 ? `+${metrics.rankChange}` : metrics.rankChange < 0 ? `${metrics.rankChange}` : '-'}
              </span>
            ) : (
              <span className="text-[10px] font-bold mt-1 text-muted-foreground">-</span>
            );
          })()}
        </div>

        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex gap-3">
            <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-border shadow-sm flex-shrink-0">
              {p.thumbnail_url ? (
                <img src={p.thumbnail_url} alt="thumbnail" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-indigo-500/20 to-purple-500/20 flex items-center justify-center text-primary font-bold">
                  {(Array.from(decodeHTML(p.show_name).trim())[0] || '?').toUpperCase()}
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0 pr-2">
              <div className="font-bold text-sm md:text-base text-foreground line-clamp-2 leading-tight">
                {decodeHTML(p.show_name)}
              </div>
              <div className="text-xs text-muted-foreground mt-1 flex items-center gap-2">
                <span className="line-clamp-1">{p.channel_name || 'YouTube Channel'}</span>
                
                {/* Smart Spotify Badge */}
                {p.spotify_url && (
                  <a 
                    href={p.spotify_url} 
                    target="_blank" 
                    rel="noreferrer" 
                    title="Listen on Spotify"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center justify-center text-[#1DB954] hover:scale-110 transition-transform flex-shrink-0"
                  >
                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/>
                    </svg>
                  </a>
                )}

                {/* Smart Apple Podcasts Badge */}
                {p.apple_url && (
                  <a 
                    href={p.apple_url} 
                    target="_blank" 
                    rel="noreferrer" 
                    title="Listen on Apple Podcasts"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center justify-center text-[#B150E2] hover:scale-110 transition-transform flex-shrink-0"
                  >
                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                      <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.61-.75 1.04-1.8 1.01-2.87-.96.04-2.07.65-2.73 1.42-.56.64-1.06 1.7-1 2.76 1.07.08 2.11-.56 2.72-1.31z"/>
                    </svg>
                  </a>
                )}
              </div>
            </div>
          </div>
          
          <div className="grid grid-cols-2 gap-2 mt-4 pt-4 border-t border-border/50">
             <div>
               <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Avg Views</div>
               <div className="font-mono font-bold text-green-600 text-sm mt-0.5 flex items-center gap-1">
                 <TrendingUp className="w-3 h-3" />
                 {p.average_views_per_episode !== null && p.average_views_per_episode !== undefined ? (p.average_views_per_episode > 1000000 ? (p.average_views_per_episode / 1000000).toFixed(1) + 'M' : p.average_views_per_episode > 1000 ? (p.average_views_per_episode / 1000).toFixed(1) + 'k' : Math.round(p.average_views_per_episode)) : 'N/A'}
               </div>
             </div>
             <div className="text-right">
               <div className="text-[10px] text-muted-foreground uppercase tracking-wider">DPN Score</div>
               <div className="inline-flex items-center space-x-1 px-2 py-0.5 mt-0.5 rounded-md bg-spotify/10">
                 <TrendingUp className="w-3 h-3 text-spotify" />
                 <span className="text-spotify font-mono font-bold text-sm">
                   {p.final_score.toFixed(1) || 'N/A'}
                 </span>
               </div>
             </div>
          </div>
          
          <div className="flex items-center justify-center mt-2 text-muted-foreground">
             {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </div>
      </div>

      {expanded && (
        <div className="px-4 pb-6 pt-2 border-t border-border/50 bg-background/30">
          <div className="flex flex-col gap-6 mt-4">
             <div className="grid grid-cols-3 bg-background border border-border rounded-xl p-3 shadow-sm mx-auto w-full">
               <div className="flex flex-col items-center justify-center border-r border-border/60">
                 <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-1 text-center">Last Week</span>
                 <span className="font-heading font-black text-xl text-foreground">
                   {(() => {
                     const m = calculateHistoricalMetrics(p.podcast_history || [], rank);
                     return m.lastWeekRank ? m.lastWeekRank : '-';
                   })()}
                 </span>
               </div>
               <div className="flex flex-col items-center justify-center border-r border-border/60">
                 <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-1 text-center">Peak Rank</span>
                 <span className="font-heading font-black text-xl text-foreground">
                   {(() => {
                     const m = calculateHistoricalMetrics(p.podcast_history || [], rank);
                     return m.peakRank ? m.peakRank : rank;
                   })()}
                 </span>
               </div>
               <div className="flex flex-col items-center justify-center">
                 <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-1 text-center">In Top 20</span>
                 <span className="font-heading font-black text-xl text-foreground">
                   {(() => {
                     const m = calculateHistoricalMetrics(p.podcast_history || [], rank);
                     return m.weeksInTop20;
                   })()}
                 </span>
               </div>
             </div>
             
             <div className="flex flex-col gap-2">
                <h4 className="font-bold text-sm text-foreground font-heading">About the Creator</h4>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {p.description?.trim() ? (
                    <>
                      {decodeHTML(p.description).length > 200 ? (
                        <>
                          {decodeHTML(p.description).substring(0, 200)}... <a href={`https://www.youtube.com/playlist?list=${p.playlist_id}`} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline" onClick={e => e.stopPropagation()}>more</a>
                        </>
                      ) : (
                        decodeHTML(p.description)
                      )}
                    </>
                  ) : p.channel_description?.trim() ? (
                    <>
                      {decodeHTML(p.channel_description).length > 200 ? (
                        <>
                          {decodeHTML(p.channel_description).substring(0, 200)}... <a href={`https://www.youtube.com/channel/${p.channel_id}`} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline" onClick={e => e.stopPropagation()}>more</a>
                        </>
                      ) : (
                        decodeHTML(p.channel_description)
                      )}
                    </>
                  ) : (
                    "No description available."
                  )}
                </p>
             </div>
             
             {isAdmin && (
               <div className="flex flex-col gap-2">
                 <select
                   className="text-xs px-2 py-1.5 rounded border border-input bg-background w-full focus:outline-none focus:ring-1 focus:ring-ring shadow-sm text-foreground"
                   value={p.genre || 'General'}
                   onChange={async (e) => {
                     const newGenre = e.target.value;
                     onGenreChange(p.playlist_id, newGenre);
                     await updateLabsPlaylistGenre(p.playlist_id, newGenre);
                   }}
                   onClick={(e) => e.stopPropagation()}
                 >
                   <option value="" disabled>Select...</option>
                   {PODCAST_GENRES.map((g) => (
                     <option key={g} value={g}>{g}</option>
                   ))}
                 </select>
                 <Button variant="outline" size="sm" className="w-full text-destructive border-destructive/20 hover:bg-destructive/10" onClick={(e) => { e.stopPropagation(); handleDelete(p.playlist_id); }}>
                    <Trash2 className="w-4 h-4 mr-2" /> Delete Playlist
                 </Button>
               </div>
             )}
             
             <div>
                <h4 className="font-bold text-sm text-foreground uppercase tracking-wider mb-3">Sample Videos</h4>
                <div className="flex flex-col gap-3">
                  {loading && <div className="text-xs text-muted-foreground text-center py-2">Loading videos...</div>}
                  {!loading && videos.length === 0 && <div className="text-xs text-muted-foreground text-center py-2 border border-dashed border-border rounded-lg">No videos found.</div>}
                  {!loading && (
                    <div className="flex flex-col gap-4">
                      {videos.slice(0, 3).map((video, vIdx) => (
                        <div key={vIdx} className="flex flex-col gap-2 bg-card p-2 rounded-xl border border-border shadow-sm">
                          <iframe
                            width="100%"
                            height="160"
                            src={`https://www.youtube.com/embed/${video.videoId}`}
                            title={video.title}
                            frameBorder="0"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                            className="rounded-lg bg-muted"
                          ></iframe>
                          <div className="flex flex-col px-1 gap-1">
                            <a href={`https://www.youtube.com/watch?v=${video.videoId}`} target="_blank" rel="noopener noreferrer" className="text-xs font-bold hover:text-primary transition-colors line-clamp-2" onClick={e => e.stopPropagation()}>
                              {decodeHTML(video.title)}
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
             </div>
          </div>
        </div>
      )}
    </div>
  );
}

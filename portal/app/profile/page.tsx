"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/AuthContext";
import { UserAvatar } from "@/components/layout/UserAccountMenu";
import type { DownloadItem } from "@/lib/models/download";

type FileTypeFilter = "ALL" | "PNG" | "CSV";

function formatTimestamp(dateStr: string): string {
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return "";

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);

  if (diffSec < 60) return "Just now";
  if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? "minute" : "minutes"} ago`;

  const isToday =
    now.getDate() === date.getDate() &&
    now.getMonth() === date.getMonth() &&
    now.getFullYear() === date.getFullYear();

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday =
    yesterday.getDate() === date.getDate() &&
    yesterday.getMonth() === date.getMonth() &&
    yesterday.getFullYear() === date.getFullYear();

  const timeStr = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });

  if (isToday) return `Today, ${timeStr}`;
  if (isYesterday) return `Yesterday, ${timeStr}`;

  return date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) + ` · ${timeStr}`;
}

export default function ProfilePage() {
  const { user, loading: authLoading, openAuthModal } = useAuth();

  const [activeTab, setActiveTab] = useState<"downloads" | "account">("downloads");
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Filters & Search
  const [fileTypeFilter, setFileTypeFilter] = useState<FileTypeFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Clear confirmation modal
  const [showClearModal, setShowClearModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  const fetchDownloads = useCallback(
    async (fileType: FileTypeFilter, search: string, skip = 0, append = false) => {
      if (!user) return;
      if (!append) setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams();
        if (fileType !== "ALL") params.set("fileType", fileType);
        if (search) params.set("search", search);
        params.set("limit", "25");
        params.set("skip", String(skip));

        const res = await fetch(`/api/downloads?${params.toString()}`);
        if (!res.ok) {
          throw new Error("Unable to retrieve download history.");
        }

        const data = await res.json();
        if (append) {
          setDownloads((prev) => [...prev, ...data.downloads]);
        } else {
          setDownloads(data.downloads || []);
        }
        setTotalCount(data.totalCount || 0);
        setHasMore(Boolean(data.hasMore));
      } catch (err: any) {
        setError(err.message || "Failed to load downloads.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (user) {
      const timer = setTimeout(() => {
        fetchDownloads(fileTypeFilter, searchQuery, 0, false);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [user, fileTypeFilter, searchQuery, fetchDownloads]);

  const handleLoadMore = () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    fetchDownloads(fileTypeFilter, searchQuery, downloads.length, true);
  };

  const handleClearHistory = async () => {
    setIsClearing(true);
    try {
      const res = await fetch("/api/downloads", { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to clear downloads.");
      setDownloads([]);
      setTotalCount(0);
      setHasMore(false);
      setShowClearModal(false);
    } catch (err: any) {
      setError(err.message || "Failed to clear download history.");
    } finally {
      setIsClearing(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-3 border-orange-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-gray-400 font-medium">Verifying session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center px-4 text-center">
        <div className="w-16 h-16 rounded-2xl bg-[#1A1D27] border border-[#2D3148] flex items-center justify-center mb-4 text-orange-400 shadow-xl">
          <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-white mb-2">Sign in to view Profile & Downloads</h2>
        <p className="text-sm text-gray-400 max-w-sm mb-6">
          Access your personal profile, download history, and export records securely across devices.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal("login")}
          className="px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold transition-all shadow-lg shadow-orange-600/20 cursor-pointer"
        >
          Sign In Now
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0F1117] text-gray-200 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Breadcrumb Navigation */}
        <nav className="flex items-center gap-2 text-xs text-gray-400">
          <Link href="/" className="hover:text-white transition-colors">
            Home
          </Link>
          <span>/</span>
          <span className="text-orange-400 font-medium">Profile & Downloads</span>
        </nav>

        {/* User Profile Header Card */}
        <div className="bg-[#1A1D27] border border-[#2D3148] rounded-2xl p-6 sm:p-8 shadow-xl">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4 sm:gap-5">
              <UserAvatar user={user} size="lg" className="w-16 h-16 sm:w-20 sm:h-20 text-xl" />
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                    {user.name || "Portal User"}
                  </h1>
                  {user.emailVerified && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                      Verified
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-gray-400 mt-1">{user.email}</p>
                {user.username && (
                  <p className="text-xs text-orange-400/90 font-mono mt-0.5">@{user.username}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-col items-start sm:items-end gap-2 w-full sm:w-auto pt-4 sm:pt-0 border-t sm:border-t-0 border-[#2D3148]/60">
              <span className="text-[11px] text-gray-400 font-medium">
                Authentication:{" "}
                <strong className="text-gray-200 capitalize">
                  {user.provider === "google" ? "Google OAuth" : "Email & Password"}
                </strong>
              </span>
              <Link
                href="/activity"
                className="text-xs font-semibold text-orange-400 hover:text-orange-300 hover:underline inline-flex items-center gap-1.5 transition-colors"
              >
                <span>View Browsing Activity</span>
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-2 mt-8 pt-6 border-t border-[#2D3148]/70">
            <button
              type="button"
              onClick={() => setActiveTab("downloads")}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === "downloads"
                  ? "bg-orange-500/15 text-orange-400 border border-orange-500/40 shadow-sm"
                  : "text-gray-400 hover:text-white hover:bg-[#242838]"
              }`}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              <span>Download History</span>
              <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-[#0F1117] text-gray-300 font-mono">
                {totalCount}
              </span>
            </button>
          </div>
        </div>

        {/* Download History Section */}
        {activeTab === "downloads" && (
          <div className="bg-[#1A1D27] border border-[#2D3148] rounded-2xl p-6 sm:p-8 space-y-6 shadow-xl">
            {/* Controls Bar: Filters, Search, Clear */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-[#2D3148]/70">
              {/* Format Filter Tabs */}
              <div className="flex items-center gap-1.5 bg-[#0F1117] border border-[#2D3148] p-1 rounded-xl self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setFileTypeFilter("ALL")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    fileTypeFilter === "ALL"
                      ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  All Formats
                </button>
                <button
                  type="button"
                  onClick={() => setFileTypeFilter("PNG")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    fileTypeFilter === "PNG"
                      ? "bg-[#1A1D27] text-emerald-400 border border-[#2D3148] shadow-sm"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  PNG Images
                </button>
                <button
                  type="button"
                  onClick={() => setFileTypeFilter("CSV")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    fileTypeFilter === "CSV"
                      ? "bg-[#1A1D27] text-sky-400 border border-[#2D3148] shadow-sm"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                  CSV Tables
                </button>
              </div>

              {/* Search + Clear Action */}
              <div className="flex items-center gap-3 w-full md:w-auto">
                <div className="relative flex-1 md:w-64">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by indicator, district, file..."
                    className="w-full bg-[#0F1117] text-white text-xs pl-8 pr-8 py-2 rounded-xl border border-[#2D3148] focus:border-orange-500 focus:outline-none transition-colors placeholder:text-gray-500"
                  />
                  <svg
                    className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white text-xs"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {downloads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowClearModal(true)}
                    className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Clear History
                  </button>
                )}
              </div>
            </div>

            {/* Error Message */}
            {error && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {error}
              </div>
            )}

            {/* Loading State */}
            {loading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3">
                <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs text-gray-400 font-medium">Loading download records...</p>
              </div>
            ) : downloads.length === 0 ? (
              /* Empty State */
              <div className="py-16 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-[#0F1117] border border-[#2D3148] flex items-center justify-center mx-auto text-gray-500 shadow-inner">
                  <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                </div>
                <div className="max-w-md mx-auto space-y-1">
                  <h3 className="text-base font-bold text-white">No download history found</h3>
                  <p className="text-xs text-gray-400 leading-relaxed">
                    {searchQuery || fileTypeFilter !== "ALL"
                      ? "No records match your selected filters. Try resetting the search or format filter."
                      : "When you export visualizations or data tables as PNG or CSV across the portal, your export records will automatically appear here."}
                  </p>
                </div>
                <div className="pt-2">
                  <Link
                    href="/search"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold transition-all shadow-md shadow-orange-600/20"
                  >
                    <span>Explore District Visualizations</span>
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                  </Link>
                </div>
              </div>
            ) : (
              /* Download Records List */
              <div className="space-y-3">
                {downloads.map((item) => {
                  const isPng = item.fileType === "PNG";
                  return (
                    <div
                      key={item.id}
                      className="p-4 sm:p-5 rounded-xl bg-[#0F1117]/80 border border-[#2D3148] hover:border-[#3D4260] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 group"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        {/* Format Badge Icon */}
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                            isPng
                              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                              : "bg-sky-500/10 border-sky-500/30 text-sky-400"
                          }`}
                        >
                          {isPng ? (
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" strokeWidth={2} />
                              <circle cx="8.5" cy="8.5" r="1.5" strokeWidth={2} />
                              <polyline points="21 15 16 10 5 21" strokeWidth={2} />
                            </svg>
                          ) : (
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                              <polyline points="14 2 14 8 20 8" strokeWidth={2} />
                              <line x1="8" y1="13" x2="16" y2="13" strokeWidth={2} />
                              <line x1="8" y1="17" x2="16" y2="17" strokeWidth={2} />
                            </svg>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-bold text-white truncate">
                              {item.indicatorName}
                            </h4>
                            <span
                              className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border ${
                                isPng
                                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                  : "bg-sky-500/15 text-sky-400 border-sky-500/30"
                              }`}
                            >
                              {item.fileType}
                            </span>
                            {item.surveyPeriod && (
                              <span className="text-[10px] text-gray-400 font-semibold bg-[#1A1D27] border border-[#2D3148] px-2 py-0.5 rounded">
                                {item.surveyPeriod}
                              </span>
                            )}
                          </div>

                          {/* District / Geography Context */}
                          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-gray-400">
                            {item.comparisonType === "geographic" ? (
                              <span className="font-medium text-gray-300">
                                {item.districtName} ({item.stateName}) vs{" "}
                                <strong className="text-orange-400">
                                  {item.comparedDistricts?.length || 0} Bordering Neighbours
                                </strong>
                              </span>
                            ) : item.comparisonType === "manual" && item.comparedDistricts?.length ? (
                              <span className="font-medium text-gray-300">
                                {item.districtName} vs{" "}
                                <strong className="text-sky-400">{item.comparedDistricts[0]}</strong>
                              </span>
                            ) : item.districtName ? (
                              <span className="font-medium text-gray-300">
                                {item.districtName}
                                {item.stateName ? `, ${item.stateName}` : ""}
                              </span>
                            ) : item.stateName ? (
                              <span className="font-medium text-gray-300">{item.stateName} (State Overview)</span>
                            ) : null}

                            <span className="text-gray-600">&bull;</span>
                            <span className="font-mono text-[11px] text-gray-400 truncate max-w-xs">
                              {item.filename}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Timestamp & Direct Link */}
                      <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#2D3148]/60">
                        <span className="text-[11px] text-gray-400 font-medium">
                          {formatTimestamp(item.createdAt)}
                        </span>
                        {item.districtId && (
                          <Link
                            href={`/district/${item.districtId}`}
                            className="text-xs font-semibold text-orange-400 hover:text-orange-300 hover:underline transition-colors"
                          >
                            View District &rarr;
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Pagination / Load More */}
                {hasMore && (
                  <div className="pt-4 text-center">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={handleLoadMore}
                      className="px-5 py-2 rounded-xl bg-[#0F1117] hover:bg-[#242838] border border-[#2D3148] text-xs font-bold text-gray-300 hover:text-white transition-all disabled:opacity-50 cursor-pointer"
                    >
                      {loadingMore ? "Loading more..." : "Load Older Downloads"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Clear Confirmation Modal */}
        {showClearModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
            <div className="bg-[#1A1D27] border border-[#2D3148] rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-2xl">
              <div className="w-12 h-12 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </div>
              <div>
                <h4 className="text-base font-bold text-white">Clear download history?</h4>
                <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                  Are you sure you want to delete all download records? Your exported files on your device will remain untouched, but your history list on the portal will be permanently wiped.
                </p>
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={isClearing}
                  onClick={() => setShowClearModal(false)}
                  className="px-4 py-2 rounded-xl bg-[#0F1117] hover:bg-[#242838] border border-[#2D3148] text-xs font-bold text-gray-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isClearing}
                  onClick={handleClearHistory}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/30 cursor-pointer disabled:opacity-50"
                >
                  {isClearing ? "Clearing..." : "Yes, Clear History"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

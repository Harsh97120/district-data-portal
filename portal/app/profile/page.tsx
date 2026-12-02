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
      <div className="min-h-[65vh] flex flex-col items-center justify-center gap-3">
        <div className="w-7 h-7 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-gray-400">Loading profile...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-[65vh] flex flex-col items-center justify-center px-4 text-center">
        <h2 className="text-lg font-semibold text-white mb-2">Sign in to view your Profile</h2>
        <p className="text-sm text-gray-400 max-w-sm mb-5">
          Sign in to view your account details and saved chart/CSV download history.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal("login")}
          className="px-5 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-sm font-medium transition-colors cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0F1117] text-gray-200 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-xs text-gray-400">
          <Link href="/" className="hover:text-white transition-colors">
            Home
          </Link>
          <span>/</span>
          <span className="text-orange-400">Profile</span>
        </nav>

        {/* User Profile Section */}
        <section className="bg-[#1A1D27] border border-[#2D3148] rounded-lg p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <UserAvatar user={user} size="lg" className="w-14 h-14 text-lg" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg sm:text-xl font-bold text-white truncate">
                    {user.name || "Portal User"}
                  </h1>
                  {user.emailVerified && (
                    <span className="text-xs font-medium text-emerald-400">
                      · Verified
                    </span>
                  )}
                </div>
                <p className="text-sm text-gray-400 mt-0.5 truncate">{user.email}</p>
                <p className="text-xs text-gray-500 mt-1">
                  Signed in with {user.provider === "google" ? "Google" : "Email & Password"}
                </p>
              </div>
            </div>

            <div className="pt-3 sm:pt-0 border-t sm:border-t-0 border-[#2D3148]">
              <Link
                href="/activity"
                className="text-xs font-medium text-orange-400 hover:text-orange-300 hover:underline transition-colors"
              >
                View Browsing Activity →
              </Link>
            </div>
          </div>
        </section>

        {/* Download History Section */}
        <section className="bg-[#1A1D27] border border-[#2D3148] rounded-lg p-5 sm:p-6 space-y-5">
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#2D3148]">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">Download History</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                {totalCount} {totalCount === 1 ? "download" : "downloads"} recorded
              </p>
            </div>

            {downloads.length > 0 && (
              <button
                type="button"
                onClick={() => setShowClearModal(true)}
                className="self-start sm:self-auto px-3 py-1.5 rounded-md border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 text-xs font-medium transition-colors cursor-pointer"
              >
                Clear History
              </button>
            )}
          </div>

          {/* Filter & Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center rounded-md border border-[#2D3148] bg-[#0F1117] p-0.5 self-start">
              {(["ALL", "PNG", "CSV"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setFileTypeFilter(type)}
                  className={`px-3 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                    fileTypeFilter === type
                      ? "bg-[#242838] text-orange-400"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  {type === "ALL" ? "All" : type}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search indicator, district, file..."
                className="w-full bg-[#0F1117] text-white text-xs px-3 py-2 pr-7 rounded-md border border-[#2D3148] focus:border-orange-500 focus:outline-none placeholder:text-gray-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white text-xs cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Error Notice */}
          {error && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* Records Content */}
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5">
              <div className="w-5 h-5 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-gray-400">Loading download history...</p>
            </div>
          ) : downloads.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-medium text-white">No download history found</p>
              <p className="text-xs text-gray-400 max-w-md mx-auto">
                {searchQuery || fileTypeFilter !== "ALL"
                  ? "No downloads match your current search or format filter."
                  : "Charts and tables you export as PNG or CSV will appear here."}
              </p>
              <div className="pt-1">
                <Link
                  href="/search"
                  className="inline-block text-xs font-medium text-orange-400 hover:underline"
                >
                  Browse District Data →
                </Link>
              </div>
            </div>
          ) : (
            <div className="border border-[#2D3148] rounded-md divide-y divide-[#2D3148] bg-[#0F1117]">
              {downloads.map((item) => {
                const locationText =
                  item.comparisonType === "geographic"
                    ? `${item.districtName}${item.stateName ? ` (${item.stateName})` : ""} vs ${item.comparedDistricts?.length || 0} neighbouring districts`
                    : item.comparisonType === "manual" && item.comparedDistricts?.length
                    ? `${item.districtName} vs ${item.comparedDistricts[0]}`
                    : item.districtName
                    ? `${item.districtName}${item.stateName ? `, ${item.stateName}` : ""}`
                    : item.stateName
                    ? `${item.stateName} (State Overview)`
                    : "";

                return (
                  <div
                    key={item.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#161923] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-white">
                          {item.indicatorName}
                        </span>
                        <span
                          className={`text-[11px] font-semibold uppercase px-1.5 py-0.5 rounded border ${
                            item.fileType === "PNG"
                              ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
                              : "text-sky-400 border-sky-500/30 bg-sky-500/10"
                          }`}
                        >
                          {item.fileType}
                        </span>
                        {item.surveyPeriod && (
                          <span className="text-xs text-gray-400">
                            {item.surveyPeriod}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-400">
                        {locationText && <span className="text-gray-300">{locationText}</span>}
                        {locationText && <span className="text-gray-600">·</span>}
                        <span className="font-mono text-[11px] text-gray-400 truncate max-w-xs sm:max-w-sm">
                          {item.filename}
                        </span>
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 text-xs">
                      <span className="text-gray-400">{formatTimestamp(item.createdAt)}</span>
                      {item.districtId && (
                        <Link
                          href={`/district/${item.districtId}`}
                          className="text-orange-400 hover:text-orange-300 hover:underline font-medium"
                        >
                          View District →
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {hasMore && (
            <div className="pt-1 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="px-4 py-1.5 rounded-md border border-[#2D3148] bg-[#0F1117] hover:bg-[#242838] text-xs font-medium text-gray-300 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loadingMore ? "Loading..." : "Load Older Downloads"}
              </button>
            </div>
          )}
        </section>

        {/* Clear Confirmation Modal */}
        {showClearModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70">
            <div className="bg-[#1A1D27] border border-[#2D3148] rounded-lg p-6 max-w-sm w-full space-y-4">
              <div>
                <h3 className="text-base font-bold text-white">Clear download history?</h3>
                <p className="text-xs text-gray-400 mt-1.5 leading-relaxed">
                  Are you sure you want to delete all download records? Files already saved on your device will not be affected.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={isClearing}
                  onClick={() => setShowClearModal(false)}
                  className="px-3.5 py-1.5 rounded-md border border-[#2D3148] bg-[#0F1117] hover:bg-[#242838] text-xs font-medium text-gray-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isClearing}
                  onClick={handleClearHistory}
                  className="px-3.5 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isClearing ? "Clearing..." : "Clear History"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

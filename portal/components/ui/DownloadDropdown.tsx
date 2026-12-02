"use client";

import React, { useState, useRef, useEffect } from "react";
import { useAuth } from "@/lib/AuthContext";

export interface DownloadDropdownProps {
  onDownloadPng: () => void | Promise<void>;
  onDownloadCsv: () => void | Promise<void>;
  label?: string;
  disabled?: boolean;
  className?: string;
  align?: "left" | "right";
}

export default function DownloadDropdown({
  onDownloadPng,
  onDownloadCsv,
  label = "Download",
  disabled = false,
  className = "",
  align = "right",
}: DownloadDropdownProps) {
  const { user, openAuthModal } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isExporting, setIsExporting] = useState<"png" | "csv" | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const handleAction = async (format: "png" | "csv") => {
    setIsOpen(false);

    // Authentication gating
    if (!user) {
      openAuthModal("login");
      return;
    }

    try {
      setIsExporting(format);
      if (format === "png") {
        await onDownloadPng();
      } else {
        await onDownloadCsv();
      }
    } catch (err) {
      console.error("Export failed:", err);
    } finally {
      setIsExporting(null);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative inline-block text-left ${className}`}
      data-export-hide="true"
    >
      <button
        type="button"
        disabled={disabled || isExporting !== null}
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#1e2230] hover:bg-[#272d42] active:bg-[#1a1e2b] text-[#e2e8f0] border border-[#2d3148] transition-all shadow-sm focus:outline-none focus:ring-1 focus:ring-orange-500/50 disabled:opacity-50 disabled:cursor-not-allowed select-none"
        title="Download visualization as PNG or CSV"
      >
        {isExporting ? (
          <>
            <svg
              className="w-3.5 h-3.5 animate-spin text-orange-400"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
              />
            </svg>
            <span className="text-[11px] text-slate-300">Exporting...</span>
          </>
        ) : (
          <>
            <svg
              className="w-3.5 h-3.5 text-slate-300"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span className="text-xs">{label}</span>
            <svg
              className={`w-3 h-3 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </>
        )}
      </button>

      {isOpen && (
        <div
          className={`absolute ${
            align === "right" ? "right-0" : "left-0"
          } mt-1.5 w-40 rounded-lg bg-[#161922] border border-[#2d3148] shadow-2xl py-1 z-50 ring-1 ring-black/40 backdrop-blur-sm`}
        >
          <button
            type="button"
            onClick={() => handleAction("png")}
            className="w-full text-left px-3 py-2 text-xs flex items-center gap-2.5 text-slate-200 hover:bg-[#212638] hover:text-white transition-colors"
          >
            <svg
              className="w-4 h-4 text-emerald-400 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
            <div className="flex flex-col">
              <span className="font-medium">Download PNG</span>
              <span className="text-[10px] text-slate-400">High-res chart image</span>
            </div>
          </button>

          <div className="h-px bg-[#262b3d] my-1" />

          <button
            type="button"
            onClick={() => handleAction("csv")}
            className="w-full text-left px-3 py-2 text-xs flex items-center gap-2.5 text-slate-200 hover:bg-[#212638] hover:text-white transition-colors"
          >
            <svg
              className="w-4 h-4 text-sky-400 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="8" y1="13" x2="16" y2="13" />
              <line x1="8" y1="17" x2="16" y2="17" />
              <line x1="10" y1="9" x2="8" y2="9" />
            </svg>
            <div className="flex flex-col">
              <span className="font-medium">Download CSV</span>
              <span className="text-[10px] text-slate-400">Spreadsheet table data</span>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}

"use client";

export interface DownloadHistoryMeta {
  indicatorName: string;
  districtName?: string;
  districtId?: string;
  stateName?: string;
  stateCode?: string;
  comparisonType?: "manual" | "geographic" | string;
  comparedDistricts?: string[];
  surveyPeriod?: string;
}

/**
 * Async helper to persist download record to MongoDB via /api/downloads.
 * Fails silently so it never interrupts or prevents the user's client file download.
 */
export async function recordDownload(
  meta: DownloadHistoryMeta & { filename: string; fileType: "PNG" | "CSV" }
): Promise<void> {
  try {
    await fetch("/api/downloads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(meta),
    });
  } catch (err) {
    console.warn("Failed to record download history:", err);
  }
}

/**
 * Escapes a single CSV cell value according to RFC-4180 rules.
 */
function escapeCsvCell(cell: string | number | boolean | null | undefined): string {
  if (cell === null || cell === undefined) return "";
  const str = String(cell);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates and triggers a CSV download with UTF-8 BOM in the user's browser.
 */
export function downloadCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][],
  meta?: DownloadHistoryMeta
): void {
  const cleanFilename = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  const headerLine = headers.map(escapeCsvCell).join(",");
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  const csvContent = "\uFEFF" + [headerLine, ...dataLines].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", cleanFilename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  if (meta) {
    recordDownload({
      ...meta,
      filename: cleanFilename,
      fileType: "CSV",
    });
  }
}

interface SavedContainerStyle {
  element: HTMLElement;
  maxHeight: string;
  overflow: string;
  overflowY: string;
  overflowX: string;
  height: string;
  width: string;
  scrollTop: number;
  scrollLeft: number;
}

/**
 * Captures an HTML element as a high-fidelity PNG image using html-to-image.
 * Handles scrollable child containers by temporarily unconstraining their dimensions,
 * snapshots the full visual content including bars, gradients, values, labels, typography,
 * and dark theme, then restores the original styling and scroll positions.
 */
export async function captureAndDownloadPng(
  targetElement: HTMLElement | null,
  filename: string,
  meta?: DownloadHistoryMeta
): Promise<boolean> {
  if (!targetElement) {
    console.error("captureAndDownloadPng: Target element is null or undefined.");
    return false;
  }

  const cleanFilename = filename.endsWith(".png") ? filename : `${filename}.png`;

  // Wait for web fonts and layout to be completely ready
  if (typeof document !== "undefined" && "fonts" in document) {
    try {
      await (document as any).fonts.ready;
    } catch {
      // Continue if fonts.ready is unsupported or throws
    }
  }

  // Dynamically import html-to-image to avoid SSR issues
  const { toPng } = await import("html-to-image");

  // Determine element's computed background color or default to rich black/dark
  const computed = window.getComputedStyle(targetElement);
  const targetBg =
    computed.backgroundColor &&
    computed.backgroundColor !== "rgba(0, 0, 0, 0)" &&
    computed.backgroundColor !== "transparent"
      ? computed.backgroundColor
      : "#000000";

  // Identify scrollable containers within target element that might clip content
  const scrollableElements: HTMLElement[] = [];
  const allChildren = targetElement.querySelectorAll<HTMLElement>("*");
  allChildren.forEach((child) => {
    const childComputed = window.getComputedStyle(child);
    const hasVerticalScroll =
      child.scrollHeight > child.clientHeight &&
      (childComputed.overflowY === "auto" ||
        childComputed.overflowY === "scroll" ||
        child.classList.contains("overflow-y-auto") ||
        child.getAttribute("data-scroll-container") === "true");

    const hasHorizontalScroll =
      child.scrollWidth > child.clientWidth &&
      (childComputed.overflowX === "auto" ||
        childComputed.overflowX === "scroll" ||
        child.classList.contains("overflow-x-auto"));

    if (hasVerticalScroll || hasHorizontalScroll) {
      scrollableElements.push(child);
    }
  });

  // Save current styles & scroll positions
  const savedStyles: SavedContainerStyle[] = scrollableElements.map((el) => ({
    element: el,
    maxHeight: el.style.maxHeight,
    overflow: el.style.overflow,
    overflowY: el.style.overflowY,
    overflowX: el.style.overflowX,
    height: el.style.height,
    width: el.style.width,
    scrollTop: el.scrollTop,
    scrollLeft: el.scrollLeft,
  }));

  try {
    // Unconstrain scrollable containers so all rows/items render in the snapshot
    scrollableElements.forEach((el) => {
      if (el.scrollHeight > el.clientHeight) {
        el.style.maxHeight = "none";
        el.style.overflowY = "visible";
        el.style.height = "auto";
      }
      if (el.scrollWidth > el.clientWidth) {
        el.style.overflowX = "visible";
      }
    });

    // Short delay for DOM layout reflow
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Capture using toPng with skipFonts: true and fontEmbedCSS: ''
    // Supported html-to-image library options to avoid cross-origin CSSStyleSheet.cssRules SecurityError
    const dataUrl = await toPng(targetElement, {
      pixelRatio: 2,
      backgroundColor: targetBg,
      skipFonts: true,
      fontEmbedCSS: "",
      filter: (node) => {
        if (node instanceof HTMLElement && node.getAttribute("data-export-hide") === "true") {
          return false;
        }
        return true;
      },
      cacheBust: true,
    });

    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = cleanFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    if (meta) {
      recordDownload({
        ...meta,
        filename: cleanFilename,
        fileType: "PNG",
      });
    }

    return true;
  } catch (error) {
    console.error("Error generating PNG export:", error);
    return false;
  } finally {
    // Restore original styles & scroll offsets
    savedStyles.forEach((saved) => {
      saved.element.style.maxHeight = saved.maxHeight;
      saved.element.style.overflow = saved.overflow;
      saved.element.style.overflowY = saved.overflowY;
      saved.element.style.overflowX = saved.overflowX;
      saved.element.style.height = saved.height;
      saved.element.style.width = saved.width;
      saved.element.scrollTop = saved.scrollTop;
      saved.element.scrollLeft = saved.scrollLeft;
    });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { Filter } from "mongodb";
import { getSession } from "@/lib/session";
import {
  getDownloadsCollection,
  toDownloadItem,
  type DownloadDocument,
  type DownloadFileType,
} from "@/lib/models/download";

/**
 * GET /api/downloads
 * Returns paginated download history for the authenticated user.
 */
export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || !session.id) {
      return NextResponse.json(
        { error: "Authentication required to view download history." },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const fileTypeParam = (searchParams.get("fileType") || "all").toUpperCase();
    const searchQuery = (searchParams.get("search") || "").trim();
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "25", 10)));
    const skip = Math.max(0, parseInt(searchParams.get("skip") || "0", 10));

    const collection = await getDownloadsCollection();

    // Strict multi-tenant isolation: always enforce userId
    const filter: Filter<DownloadDocument> = { userId: session.id };

    if (fileTypeParam === "PNG" || fileTypeParam === "CSV") {
      filter.fileType = fileTypeParam as DownloadFileType;
    }

    if (searchQuery) {
      const regex = new RegExp(searchQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [
        { filename: regex },
        { indicatorName: regex },
        { districtName: regex },
        { stateName: regex },
        { comparedDistricts: { $in: [regex] } },
      ];
    }

    const [totalCount, docs] = await Promise.all([
      collection.countDocuments(filter),
      collection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
    ]);

    const downloads = docs.map(toDownloadItem);
    const hasMore = skip + downloads.length < totalCount;

    return NextResponse.json({
      downloads,
      totalCount,
      hasMore,
    });
  } catch (error) {
    console.error("GET /api/downloads error:", error);
    return NextResponse.json(
      { error: "Failed to retrieve download history." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/downloads
 * Records a successful download for the authenticated user.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || !session.id) {
      return NextResponse.json(
        { error: "Authentication required to record download." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const {
      filename,
      fileType,
      indicatorName,
      districtName,
      districtId,
      stateName,
      stateCode,
      comparisonType,
      comparedDistricts,
      surveyPeriod,
    } = body;

    if (!filename || typeof filename !== "string") {
      return NextResponse.json({ error: "Missing filename." }, { status: 400 });
    }

    const upperFileType = (fileType || "").toUpperCase();
    if (upperFileType !== "PNG" && upperFileType !== "CSV") {
      return NextResponse.json({ error: "Invalid fileType. Must be PNG or CSV." }, { status: 400 });
    }

    if (!indicatorName || typeof indicatorName !== "string") {
      return NextResponse.json({ error: "Missing indicatorName." }, { status: 400 });
    }

    const collection = await getDownloadsCollection();
    const newDoc: DownloadDocument = {
      userId: session.id,
      filename: filename.trim(),
      fileType: upperFileType as DownloadFileType,
      indicatorName: indicatorName.trim(),
      districtName: districtName ? String(districtName).trim() : undefined,
      districtId: districtId ? String(districtId).trim() : undefined,
      stateName: stateName ? String(stateName).trim() : undefined,
      stateCode: stateCode ? String(stateCode).trim() : undefined,
      comparisonType: comparisonType ? String(comparisonType).trim() : undefined,
      comparedDistricts: Array.isArray(comparedDistricts)
        ? comparedDistricts.map((d: any) => String(d).trim()).filter(Boolean)
        : undefined,
      surveyPeriod: surveyPeriod ? String(surveyPeriod).trim() : undefined,
      createdAt: new Date(),
    };

    const result = await collection.insertOne(newDoc);
    newDoc._id = result.insertedId;

    return NextResponse.json({
      success: true,
      download: toDownloadItem(newDoc),
    });
  } catch (error) {
    console.error("POST /api/downloads error:", error);
    return NextResponse.json(
      { error: "Failed to record download." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/downloads
 * Clears all download history for the authenticated user.
 */
export async function DELETE() {
  try {
    const session = await getSession();
    if (!session || !session.id) {
      return NextResponse.json(
        { error: "Authentication required to clear download history." },
        { status: 401 }
      );
    }

    const collection = await getDownloadsCollection();
    const result = await collection.deleteMany({ userId: session.id });

    return NextResponse.json({
      success: true,
      deletedCount: result.deletedCount,
    });
  } catch (error) {
    console.error("DELETE /api/downloads error:", error);
    return NextResponse.json(
      { error: "Failed to clear download history." },
      { status: 500 }
    );
  }
}

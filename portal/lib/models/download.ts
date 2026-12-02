import { ObjectId, Collection } from "mongodb";
import { getDb } from "@/lib/mongodb";

export type DownloadFileType = "PNG" | "CSV";

export interface DownloadDocument {
  _id?: ObjectId;
  userId: string;
  filename: string;
  fileType: DownloadFileType;
  indicatorName: string;
  districtName?: string;
  districtId?: string;
  stateName?: string;
  stateCode?: string;
  comparisonType?: "manual" | "geographic" | string;
  comparedDistricts?: string[];
  surveyPeriod?: string;
  createdAt: Date;
}

export interface DownloadItem {
  id: string;
  filename: string;
  fileType: DownloadFileType;
  indicatorName: string;
  districtName?: string;
  districtId?: string;
  stateName?: string;
  stateCode?: string;
  comparisonType?: string;
  comparedDistricts?: string[];
  surveyPeriod?: string;
  createdAt: string; // ISO string
}

export function toDownloadItem(doc: DownloadDocument): DownloadItem {
  return {
    id: doc._id?.toString() || "",
    filename: doc.filename,
    fileType: doc.fileType,
    indicatorName: doc.indicatorName,
    districtName: doc.districtName,
    districtId: doc.districtId,
    stateName: doc.stateName,
    stateCode: doc.stateCode,
    comparisonType: doc.comparisonType,
    comparedDistricts: doc.comparedDistricts,
    surveyPeriod: doc.surveyPeriod,
    createdAt: (doc.createdAt || new Date()).toISOString(),
  };
}

export async function getDownloadsCollection(): Promise<Collection<DownloadDocument>> {
  const db = await getDb();
  return db.collection<DownloadDocument>("downloads");
}

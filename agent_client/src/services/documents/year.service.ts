import API from "@/lib/axios";
import { logger } from "@/lib/logger";

export default async function getYears() {
  try {
    const res = await API.get("/api/documents/years/");
    return res.data.body;
  } catch (error) {
    logger.error('years', "Error fetching years:", error);
    return [];
  }
}
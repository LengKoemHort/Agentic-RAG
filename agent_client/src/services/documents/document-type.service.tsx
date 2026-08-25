import API from "@/lib/axios";
import { logger } from "@/lib/logger";

export default async function getDocumentTypes() {
  try {
    const res = await API.get("/api/document-types/");
    return res.data.body;
  } catch (error: any) {
    // Handle 401 authentication errors gracefully
    if (error.response?.status === 401) {
      logger.warn('document-types', "[DocumentTypes] Authentication failed. User may need to log in again.");
      return [];
    }
    logger.error('document-types', "Error fetching document types:", error);
    return [];
  }
}

export async function createDocumentType(name: string) {
  try {
    const res = await API.post("/api/document-types/create/", { name });
    return res.data.body;
  } catch (error) {
    logger.error('document-types', "Error creating document type:", error);
    throw error;
  }
}

export async function updateDocumentType(id: string, name: string) {
  try {
    const res = await API.put(`/api/document-types/${id}/update/`, { name });
    return res.data.body;
  } catch (error) {
    logger.error('document-types', "Error updating document type:", error);
    throw error;
  }
}

export async function deleteDocumentType(id: string) {
  try {
    await API.delete(`/api/document-types/${id}/delete/`);
  } catch (error) {
    logger.error('document-types', "Error deleting document type:", error);
    throw error;
  }
}

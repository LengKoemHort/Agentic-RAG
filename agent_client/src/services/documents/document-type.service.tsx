import API from "@/lib/axios";

export default async function getDocumentTypes() {
  try {
    const res = await API.get("/api/document-types/");
    return res.data.body;
  } catch (error: any) {
    // Handle 401 authentication errors gracefully
    if (error.response?.status === 401) {
      console.warn("[DocumentTypes] Authentication failed. User may need to log in again.");
      return [];
    }
    console.error("Error fetching document types:", error);
    return [];
  }
}

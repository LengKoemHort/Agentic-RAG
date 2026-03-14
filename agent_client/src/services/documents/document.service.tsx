import API from "@/lib/axios";
import { normalizeDocumentsDepartments } from "@/lib/document-utils";
import { is404Error } from "@/lib/error-handler";
import { DocumentPayload } from "@/types/document-type";

export const getUserProfile = async () => {
  const res = await API.get("/whoami/");
  return res.data;
};

export async function getAllDocuments() {
  try {
    const res = await API.get("/api/documents/list/");
    const docs = res.data.body.results;
    return normalizeDocumentsDepartments(docs);
  } catch (error) {
    console.error("Error fetching documents:", error);
    return [];
  }
}

export async function getDocumentDetail(document_id: string) {
  try {
    const res = await API.get(`/api/documents/${document_id}/`);
    return res.data.body;
  } catch (error) {
    console.error("Error fetching documents:", error);
    throw error;
  }
}

/**
 * Soft delete a document (mark as inactive)
 * @param document_id - Document ID to delete
 * @param skipReload - If true, doesn't reload the page (for use with React Query invalidation)
 */
export async function softDeleteDocument(document_id: string, skipReload = false) {
  try {
    await API.delete(`/api/documents/${document_id}/delete/`);

    if (!skipReload) {
      window.location.reload();
    }
  } catch (error) {
    console.error("Error deleting document:", error);
    throw error;
  }
}

export async function hardDeleteDocument(document_id: string, skipReload = false) {
  try {
    await API.delete(`/api/documents/${document_id}/delete/?hard=true`);

    if (!skipReload) {
      window.location.reload();
    }
  } catch (error) {
    console.error("Error permanently deleting document:", error);
    throw error;
  }
}

export async function uploadDocument(payload: { file_name: string; file_data: string; title: string }, retries = 3) {
  let lastError: any;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      console.log(`[Upload] Attempt ${attempt}/${retries}`);
      const res = await API.post("/api/documents/upload/", payload);
      return res.data;
    } catch (error: any) {
      lastError = error;
      const isConnectionError = error.code === 'ECONNRESET' || 
                                error.message?.includes('Connection reset') ||
                                error.response?.status === 0 ||
                                error.message?.includes('ERR_CONNECTION_RESET');
      if (isConnectionError && attempt < retries) {
        console.warn(`[Upload] Connection reset, retrying... (${attempt}/${retries})`);
        await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        continue;
      }
      console.error(`[Upload] Error uploading document:`, error);
      throw error;
    }
  }
  throw lastError;
}

export async function updateDocument(document: any, id: string) {
  try {
    const res = await API.post(
      `/api/documents/${id}/upload-version/`,
      document
    );
    return res.data;
  } catch (error) {
    console.error("Error updating document:", error);
    throw error;
  }
}

interface DocumentFilters {
  department?: string;
  docType?: string;
  year?: string;
  search?: string;
  searchType?: string;
}

/**
 * Build query string from filters
 */
function buildFilterQuery(filters?: DocumentFilters): string {
  if (!filters) return "";

  const params = [];

  if (filters.department && filters.department !== 'all') {
    params.push(`department_id=${filters.department}`);
  }
  if (filters.docType && filters.docType !== 'all') {
    params.push(`type_id=${filters.docType}`);
  }
  if (filters.year && filters.year !== 'all') {
    params.push(`year=${filters.year}`);
  }
  if (filters.search && filters.search.trim()) {
    if (filters.searchType === 'title') {
      params.push(`title=${encodeURIComponent(filters.search.trim())}`);
    } else if (filters.searchType === 'memos') {
      params.push(`description=${encodeURIComponent(filters.search.trim())}`);
    }
  }

  return params.length > 0 ? '&' + params.join('&') : '';
}

export async function getDocumentsByPage(page: number, filters?: DocumentFilters) {
  try {
    const filterQuery = buildFilterQuery(filters);
    const url = `/api/documents/list/?page=${page}${filterQuery}`;

    const res = await API.get(url);
    const { results, next, previous } = res.data.body;

    const normalizedDocs = normalizeDocumentsDepartments(results);
    const hasNextPage = next !== null;
    const hasPreviousPage = previous !== null;

    return {
      documents: normalizedDocs,
      hasNextPage,
      hasPreviousPage,
    };
  } catch (error) {
    console.error("Error fetching paginated documents:", error);
    return {
      documents: [],
      hasNextPage: false,
      hasPreviousPage: false,
    };
  }
}

export async function viewDocument(documentId: string) {
  try {
    const token = sessionStorage.getItem('access_token');
    const response = await API.get(`/api/documents/${documentId}/download/?view=true`, {
      responseType: "arraybuffer",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

    if (response.status !== 200) {
      throw new Error(`Server returned status ${response.status}`);
    }

    const contentType = response.headers['content-type'];
    if (!contentType) {
      throw new Error(`Missing content type in response`);
    }

    if (!response.data || response.data.byteLength === 0) {
      throw new Error("Received empty or invalid file data");
    }

    const uint8Array = new Uint8Array(response.data);
    return { data: uint8Array, contentType };
  } catch (error: unknown) {
    // Handle 404 errors specifically
    if (is404Error(error)) {
      throw new Error("Document not found. It may have been deleted or moved.");
    }
    console.error("Error viewing document:", error);
    throw error;
  }
}

export async function viewDocumentDownloadPrivilege(documentId: string) {
  try {
    // Get a one-time download token from the backend
    const tokenResponse = await API.get(`/api/documents/${documentId}/download-token/`);
    const { download_url } = tokenResponse.data;
    
    // Use the token-based download URL directly - no blob needed
    const baseURL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
    const fullDownloadUrl = `${baseURL}${download_url}`;
    
    // Use hidden iframe for download - works better than window.open
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.src = fullDownloadUrl;
    document.body.appendChild(iframe);
    
    // Remove iframe after download completes
    setTimeout(() => {
      document.body.removeChild(iframe);
    }, 30000); // 30 seconds should be enough for download to start
  } catch (error) {
    console.error("[Download] Error viewing document:", error);

    // Handle 404 errors specifically
    if (is404Error(error)) {
      alert("Document not found. It may have been deleted or moved.");
      return;
    }

    const errorMessage = error instanceof Error ? error.message : String(error);
    alert(`Failed to download document: ${errorMessage}`);
  }
}

export async function uploadDocumentNewVersion(
  document: any,
  document_id: string
) {
  try {
    const res = await API.post(
      `/api/documents/${document_id}/upload-version/`,
      document
    );
    return res.data;
  } catch (error) {
    console.error("Error updating document:", error);
    throw error;
  }
}

export async function updateDocumentVersion(
  document: any,
  document_id: string
) {
  try {
    const res = await API.patch(
      `/api/documents/${document_id}/update-version/`,
      document
    );
    return res.data;
  } catch (error) {
    console.error("Error updating document version:", error);
    throw error;
  }
}

export async function getInactiveDocumentsByPage(page: number, filters?: DocumentFilters) {
  const pageSize = 10;
  const currentPage = page;

  try {
    const filterQuery = buildFilterQuery(filters);
    const url = `/api/documents/list/?is_active=false&page_size=${pageSize}&page=${currentPage}${filterQuery}`;

    const res = await API.get(url);
    const { results, count, next, previous } = res.data.body;

    const normalizedDocs = normalizeDocumentsDepartments(results);
    const hasNextPage = next !== null;
    const hasPreviousPage = previous !== null;

    return {
      documents: normalizedDocs,
      hasNextPage,
      hasPreviousPage,
      total: count,
      currentPage: page,
      totalPages: Math.ceil(count / pageSize),
    };
  } catch (error) {
    console.error("Error fetching inactive documents:", error);
    return {
      documents: [],
      hasNextPage: false,
      hasPreviousPage: false,
      total: 0,
      currentPage: page,
      totalPages: 0,
    };
  }
}

/**
 * Restore a soft-deleted document
 * @param document_id - Document ID to restore
 * @param skipReload - If true, doesn't reload the page (for use with React Query invalidation)
 */
export async function restoreDocument(document_id: string, skipReload = false) {
  try {
    await API.post(`/api/documents/${document_id}/restore/`);

    if (!skipReload) {
      window.location.reload();
    }
  } catch (error) {
    console.error("Error restoring document:", error);
    throw error;
  }
}

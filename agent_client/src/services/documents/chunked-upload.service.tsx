import API from "@/lib/axios";

const CHUNK_SIZE = 5 * 1024 * 1024; // 5MB per chunk

export interface ChunkedUploadSession {
    sessionId: string;
    totalChunks: number;
    uploadedChunks: number;
}

export async function startChunkedUpload(formData: Record<string, any>) {
    const res = await API.post("/api/documents/chunked-upload/start/", {
        ...formData,
        total_chunks: Math.ceil(formData.file_size / CHUNK_SIZE),
    });
    return res.data.body;
}

export async function uploadChunk(
    sessionId: string,
    chunkIndex: number,
    chunkData: Blob,
    onProgress?: (progress: number) => void
) {
    const formData = new FormData();
    formData.append("session_id", sessionId);
    formData.append("chunk_index", chunkIndex.toString());
    formData.append("file", chunkData);

    const res = await API.post("/api/documents/chunked-upload/chunk/", formData, {
        onUploadProgress: (progressEvent) => {
            if (onProgress && progressEvent.total) {
                const progress = (progressEvent.loaded / progressEvent.total) * 100;
                onProgress(progress);
            }
        },
    });
    return res.data.body;
}

export async function completeChunkedUpload(sessionId: string) {
    const res = await API.post("/api/documents/chunked-upload/complete/", {
        session_id: sessionId,
    });
    return res.data.body;
}

export function splitFile(file: File): Blob[] {
    const chunks: Blob[] = [];
    for (let i = 0; i < file.size; i += CHUNK_SIZE) {
        chunks.push(file.slice(i, i + CHUNK_SIZE));
    }
    return chunks;
}

"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { getInactiveDocumentsByPage, restoreDocument } from "@/services/documents/document.service";
import { DocumentProps } from "@/types/document-type";
import { Button } from "@/components/ui/button";
import { logger } from "@/lib/logger";

export default function DocumentArchivePage() {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentProps[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPreviousPage, setHasPreviousPage] = useState(false);

  const fetchDocuments = async (page: number) => {
    try {
      setLoading(true);
      const result = await getInactiveDocumentsByPage(page);
      setDocuments(result.documents as DocumentProps[]);
      setHasNextPage(result.hasNextPage);
      setHasPreviousPage(result.hasPreviousPage);
      setCurrentPage(page);
    } catch (error) {
      logger.error('archive', "Error fetching archived documents:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDocuments(1);
  }, []);

  const handleRestore = async (documentId: string) => {
    try {
      await restoreDocument(documentId);
      // Refresh the list
      fetchDocuments(currentPage);
    } catch (error) {
      logger.error('archive', "Error restoring document:", error);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="loading loading-spinner loading-lg"></div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-8">
        <h1 className="text-3xl font-bold">Archived Documents</h1>
        <Button onClick={() => router.push("/d")}>
          Back to Documents
        </Button>
      </div>

      <div className="grid gap-4">
        {documents.map((doc) => (
          <div key={doc.id} className="card bg-base-100 shadow-xl">
            <div className="card-body">
              <h2 className="card-title">{doc.title}</h2>
              <p>{doc.code}</p>
              <div className="card-actions justify-end">
                <Button
                  variant="outline"
                  onClick={() => handleRestore(doc.id)}
                >
                  Restore
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex justify-center gap-4 mt-8">
        <Button
          disabled={!hasPreviousPage}
          onClick={() => fetchDocuments(currentPage - 1)}
        >
          Previous
        </Button>
        <span className="self-center">Page {currentPage}</span>
        <Button
          disabled={!hasNextPage}
          onClick={() => fetchDocuments(currentPage + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

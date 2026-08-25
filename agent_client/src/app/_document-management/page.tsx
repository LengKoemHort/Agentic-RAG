"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { getAllDocuments } from "@/services/documents/document.service";
import { DocumentProps } from "@/types/document-type";
import { Button } from "@/components/ui/button";
import { logger } from "@/lib/logger";

export default function DocumentManagementPage() {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentProps[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDocuments = async () => {
      try {
        const docs = await getAllDocuments();
        setDocuments(docs as DocumentProps[]);
      } catch (error) {
        logger.error('documents', "Error fetching documents:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchDocuments();
  }, []);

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
        <h1 className="text-3xl font-bold">Document Management</h1>
        <Button onClick={() => router.push("/d/upload")}>
          Upload Document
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
                  onClick={() => router.push(`/d/update/${doc.id}`)}
                >
                  Update
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

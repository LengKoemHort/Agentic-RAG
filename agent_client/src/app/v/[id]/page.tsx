'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useUser } from '@/context/UserContext';
import { getErrorMessage } from '@/lib/error-handler';
import API from '@/lib/axios';

export default function PDFViewPage() {
  const params = useParams();
  const id = params.id as string;
  const { hasDownloadPrivilege } = useUser();
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (id) {
      // Get a token for viewing the document with view=true for inline display
      API.get(`/api/documents/${id}/download-token/`)
        .then((response) => {
          const { download_url } = response.data;
          const baseURL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
          // Add view=true to make it inline (for viewing PDFs)
          const fullUrl = `${baseURL}${download_url}&view=true`;
          setPdfUrl(fullUrl);
        })
        .catch((err: unknown) => {
          setError(getErrorMessage(err));
        })
        .finally(() => {
          setLoading(false);
        });
    }
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-lg">Loading PDF...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="bg-white dark:bg-gray-800 p-8 rounded shadow-lg max-w-md w-full text-center">
          <h2 className="text-xl font-bold text-red-600 mb-4">Document Unavailable</h2>
          <p className="text-gray-700 dark:text-gray-300 mb-6">{error}</p>
          <div className="text-sm text-gray-500 dark:text-gray-400 mb-6">
            This document may have been deleted or you don't have permission to view it.
          </div>
          <div className="flex gap-4 justify-center">
            <button
              onClick={() => window.history.back()}
              className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded hover:bg-gray-300 dark:hover:bg-gray-600"
            >
              Go Back
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!pdfUrl) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-lg">No PDF data available</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <iframe
        src={`${pdfUrl}#toolbar=${hasDownloadPrivilege ? '1' : '0'}`}
        className="w-full h-screen border-0"
        title="PDF Viewer"
      />
    </div>
  );
}

'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useUser } from '@/context/UserContext';
import { getErrorMessage } from '@/lib/error-handler';
import API from '@/lib/axios';

export default function PDFViewPage() {
  const params = useParams();
  const id = params.id as string;
  const { user, hasDownloadPrivilege } = useUser();
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (id) {
      // The backend returns a role-aware view_url for preview-only users.
      API.get(`/api/documents/${id}/download-token/`)
        .then((response) => {
          const { view_url, download_url } = response.data;
          const resolvedPath = view_url || download_url;

          if (!resolvedPath) {
            throw new Error("Document preview URL is unavailable.");
          }

          // Use the frontend's own origin so the iframe goes through the Next.js proxy,
          // avoiding mixed-content blocking when the frontend is served over HTTPS.
          const fullUrl = new URL(resolvedPath, window.location.origin);

          if (!view_url) {
            fullUrl.searchParams.set('view', 'true');
          }

          const resolvedUrl = fullUrl.toString();

          // Let download-capable roles use the browser's native PDF viewer so
          // built-in shortcuts like Ctrl+S and Ctrl+P work against the document.
          if (hasDownloadPrivilege) {
            window.location.replace(resolvedUrl);
            return;
          }

          setPdfUrl(resolvedUrl);
        })
        .catch((err: unknown) => {
          setError(getErrorMessage(err));
        })
        .finally(() => {
          setLoading(false);
        });
    }
  }, [hasDownloadPrivilege, id]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-lg">
          {hasDownloadPrivilege ? 'Opening PDF viewer...' : 'Loading PDF...'}
        </div>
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

  const pdfViewerUrl = `${pdfUrl}#toolbar=${hasDownloadPrivilege ? '1' : '0'}&view=FitH&zoom=page-width&navpanes=0&pagemode=none`;

  return (
    <div className="min-h-screen bg-base-200">
      <iframe
        src={pdfViewerUrl}
        className="w-full h-screen border-0 bg-white"
        title="PDF Viewer"
      />
    </div>
  );
}

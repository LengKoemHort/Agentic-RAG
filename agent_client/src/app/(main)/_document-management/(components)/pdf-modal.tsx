"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/context/UserContext";
import PDFViewer from "@/components/PDFViewer/PDFViewerBlob";
import { viewDocument, getDocumentDetail } from "@/services/documents/document.service";
import { getErrorMessage } from "@/lib/error-handler";

interface PDFModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentId: string;
}

export default function PDFModal({
  isOpen,
  onClose,
  documentId,
}: PDFModalProps) {
  const [pdfBlob, setPdfBlob] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const [loading, setLoading] = useState(false);
  const [docInfo, setDocInfo] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const { hasDownloadPrivilege } = useUser();

  useEffect(() => {
    if (isOpen && documentId) {
      setLoading(true);
      setError(null);

      // Get document details first to check file type
      getDocumentDetail(documentId)
        .then((info) => {
          setDocInfo(info);
          const fileFormat = info.file_format?.toLowerCase() || '';

          // Check if we can view directly (PDFs and images)
          const isPdfOrImage = fileFormat === 'pdf' ||
            ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tiff', 'svg'].includes(fileFormat);

          if (isPdfOrImage) {
            // Load PDF/image for direct viewing
            return viewDocument(documentId);
          } else {
            // For office docs, we'll use Google Docs Viewer in JSX
            return null;
          }
        })
        .then((response) => {
          if (response) {
            // response is now { data, contentType }
            setPdfBlob(response.data);
          }
        })
        .catch((err: unknown) => {
          console.error("Error loading document:", err);
          setError(getErrorMessage(err));
        })
        .finally(() => {
          setLoading(false);
        });
    } else {
      setPdfBlob(null);
      setDocInfo(null);
      setError(null);
    }
  }, [isOpen, documentId]);

  if (!isOpen) return null;

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
        <div className="bg-white rounded shadow-lg p-8">
          <div className="flex flex-col items-center gap-4">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
            <p className="text-gray-700">Loading document...</p>
          </div>
        </div>
      </div>
    );
  }

  // Check if this is an Office document
  const fileFormat = docInfo?.file_format?.toLowerCase() || '';
  const isOfficeDoc = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'rtf'].includes(fileFormat);

  if (isOfficeDoc) {
    // Check if running on localhost (Google Docs Viewer won't work)
    const isLocalhost = window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.includes('localhost') ||
      window.location.hostname.includes('192.168.112.86');

    if (isLocalhost) {
      // For localhost, show download option instead
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50" onClick={onClose}>
          <div
            className="bg-white rounded-lg shadow-xl max-w-2xl p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-4 mb-6">
              <span className="text-5xl">📄</span>
              <div>
                <h2 className="text-2xl font-semibold text-gray-800">
                  {docInfo?.title || 'Office Document'}
                </h2>
                <p className="text-sm text-gray-500 mt-1">{fileFormat.toUpperCase()} file</p>
              </div>
            </div>

            <div className="bg-blue-50 border-l-4 border-blue-500 p-4 mb-6">
              <div className="flex items-start">
                <span className="text-2xl mr-3">ℹ️</span>
                <div>
                  <h3 className="font-semibold text-blue-800 mb-2">
                    Preview Not Available on Localhost
                  </h3>
                  <p className="text-sm text-blue-700 mb-2">
                    Office document preview requires a publicly accessible URL.
                    Please download the file to view it.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex gap-3">
              {hasDownloadPrivilege && (
              <button
                onClick={() => {
                  const link = document.createElement('a');
                  link.href = `/api/documents/${documentId}/download/`;
                  link.click();
                }}
                className="flex-1 px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium text-center"
              >
                📥 Download {fileFormat.toUpperCase()}
              </button>
              )}
              <button onClick={onClose} className="px-6 py-3 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition font-medium">
                Close
              </button>
            </div>
          </div>
        </div>
      );
    }

    // For production, use Google Docs Viewer
    const downloadUrl = `${window.location.origin}/api/documents/${documentId}/download/`;
    const googleViewerUrl = `https://docs.google.com/gview?url=${encodeURIComponent(downloadUrl)}&embedded=true`;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50" onClick={onClose}>
        <div className="bg-white rounded-lg shadow-xl w-11/12 h-5/6 flex flex-col max-w-6xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex justify-between items-center p-4 border-b bg-gray-50">
            <div className="flex items-center gap-3">
              <span className="text-2xl">📄</span>
              <div>
                <h2 className="text-lg font-semibold text-gray-800">{docInfo?.title || 'Document Preview'}</h2>
                <p className="text-sm text-gray-500">{fileFormat.toUpperCase()} • Google Docs Viewer</p>
              </div>
            </div>
            <button onClick={onClose} className="text-gray-500 hover:text-gray-700 text-2xl font-bold px-3 py-1 hover:bg-gray-200 rounded transition">✕</button>
          </div>
          <div className="flex-1 p-2 bg-gray-100">
            <iframe src={googleViewerUrl} className="w-full h-full border-0 bg-white rounded" title="Document Preview" />
          </div>
        </div>
      </div>
    );
  }

  // For PDFs and images, use existing PDF viewer
  if (error || !pdfBlob) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
        <div className="bg-white rounded shadow-lg p-8 max-w-md">
          <div className="text-center">
            <div className="text-4xl mb-4">⚠️</div>
            <p className="text-gray-700 mb-4">
              {error || "Failed to load document."}
            </p>
            <button
              onClick={onClose}
              className="px-6 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  const blob = new Blob([pdfBlob], { type: "application/pdf" });
  const pdfUrl = URL.createObjectURL(blob);

  return (
    <PDFViewer
      isOpen={isOpen}
      onClose={onClose}
      pdfUrl={pdfUrl}
      fileName={`${documentId}.pdf`}
      showToolbar={hasDownloadPrivilege}
    />
  );
}

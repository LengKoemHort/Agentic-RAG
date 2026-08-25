'use client';

import { X } from 'lucide-react';
import { useEffect } from 'react';
import { logger } from "@/lib/logger";

interface PDFViewerProps {
    isOpen: boolean;
    onClose: () => void;
    pdfUrl: string;
    fileName: string;
    showToolbar?: boolean;
}

export default function PDFViewer({
    isOpen,
    onClose,
    pdfUrl,
    fileName,
    showToolbar = true,
}: PDFViewerProps) {

    useEffect(() => {
        return () => {
            if (pdfUrl && pdfUrl.startsWith('blob:')) {
                window.URL.revokeObjectURL(pdfUrl);
            }
        };
    }, [pdfUrl]);


    useEffect(() => {
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };

        if (isOpen) {
            document.addEventListener('keydown', handleEscape);
            document.body.style.overflow = 'hidden'; // Prevent background scrolling
        }

        return () => {
            document.removeEventListener('keydown', handleEscape);
            document.body.style.overflow = 'unset';
        };
    }, [isOpen, onClose]);

    const handleDownload = async () => {
        try {

            if (pdfUrl.startsWith('blob:')) {
                const link = document.createElement('a');
                link.href = pdfUrl;
                link.download = fileName.endsWith('.pdf') ? fileName : fileName + '.pdf';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                return;
            }
        } catch (error) {
            logger.error('pdf', 'Error downloading PDF', error);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-60 backdrop-blur-sm">
            <div className="relative w-full h-full flex flex-col max-w-full max-h-screen shadow-xl overflow-hidden">
                {/* PDF Content */}
                <div className="flex-1 overflow-hidden">
                    <iframe
                        src={`${pdfUrl}#toolbar=${showToolbar ? "1" : "0"}`}
                        className="w-full h-full border-0"
                        title={fileName}
                    />
                </div>
            </div>
        </div>
    );
}

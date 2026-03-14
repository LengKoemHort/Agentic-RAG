import React from 'react';
import { ReferenceItem } from '@/types/message-type';
import ScrollArea from "@/components/ui/scroll-area";

interface DocumentReferencesProps {
  references: ReferenceItem[];
  fileName?: string;
  onDocumentClick?: () => void;
}

export default function DocumentReferences({ references, fileName, onDocumentClick }: DocumentReferencesProps) {
  if (!references || references.length === 0) {
    return null;
  }

  const handleClick = () => {
    if (onDocumentClick) {
      onDocumentClick();
    }
  };

  return (
    <div className="mt-4 space-y-2">
      <div className="flex items-center gap-2 mb-3">
        <img
          alt="PDF"
          loading="lazy"
          width="24"
          height="24"
          className="w-6 h-6"
          src="/PDFicon.svg"
          style={{ color: 'transparent' }}
        />
        <h4 className="text-sm font-semibold text-base-content">References:</h4>
        {fileName && (
          <span className="text-sm text-base-content/70 truncate">
            {fileName}
          </span>
        )}
      </div>

      <ScrollArea
        direction="vertical"
        containerClassName="max-h-64"
        className="space-y-1 pr-1"
      >
        {references.map((reference, index) => (
          <div
            key={`${reference.acronym}-${index}`}
            className="flex items-start gap-2 p-2 rounded-lg hover:bg-base-200 transition-colors cursor-pointer"
            onClick={handleClick}
          >
            <div className="flex-1 min-w-0">
              <p className="text-sm text-base-content leading-relaxed">
                <span className="font-medium">{reference.fullName}</span>
                <span className="text-base-content/70">/{reference.acronym}</span>
                <span className="text-xs text-base-content/60 ml-2">
                  (Source: Page {reference.sourcePage})
                </span>
              </p>
            </div>
          </div>
        ))}
      </ScrollArea>
    </div>
  );
}

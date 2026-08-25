"use client";
import Loading from "@/app/(main)/_document-management/(components)/loading";
import PDFModal from "@/app/(main)/_document-management/(components)/pdf-modal";
import { DocumentProps } from "@/types/document-type";
import { MoreVertical } from "lucide-react";
import Image from "next/image";

import { useState } from "react";

interface Props
  extends Pick<
    DocumentProps,
    "title" | "code" | "id" | "indexing_stage" | "indexing_message"
  > {
  onOptionsClick: () => void;
  disableViewFile: boolean;
  isVectorProcessed?: boolean;
}

export default function MobileDocumentCard({
  id,
  title,
  code,
  onOptionsClick,
  disableViewFile,
  isVectorProcessed,
  indexing_stage,
  indexing_message,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex gap-3">
      <div className="flex w-full items-center justify-between rounded-lg bg-base-100 p-2.5 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              setOpen(true);
            }}
            className="hover:cursor-pointer"
            disabled={disableViewFile}
          >
            <Image src="/PDFicon.svg" alt="PDF" width={20} height={28} />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{title}</p>
            <p className="truncate text-xs text-gray-500">{code}</p>
          </div>
        </div>
        <button onClick={onOptionsClick} className="rounded-md p-1">
          <MoreVertical className="h-4 w-4" />
        </button>

        <PDFModal isOpen={open} onClose={() => setOpen(false)} documentId={id} />
      </div>
      <Loading
        isVectorProcessed={isVectorProcessed}
        indexingStage={indexing_stage}
        indexingMessage={indexing_message}
      />
    </div>
  );
}

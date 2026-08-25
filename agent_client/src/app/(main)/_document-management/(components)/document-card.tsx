"use client";

import {
  restoreDocument,
  softDeleteDocument,
  hardDeleteDocument,
} from "@/services/documents/document.service";
import { DocumentProps, formatDocumentTypeLabel } from "@/types/document-type";
import { formatDocumentDateForDisplay } from "@/lib/document-date";
import { logger } from "@/lib/logger";

import React, { useRef, useState } from "react";
import Image from "next/image";
import ConfirmDialog from "./confirm-delete";
import { documentCardGrid } from "./table-grid";
import ActionMenu from "./action-menu";



const departmentColorMap: Record<string, string> = {
  HR: "bg-yellow-500",
  Finance: "bg-orange-500",
  IT: "bg-indigo-500",
  Marketing: "bg-green-500",
  Sales: "bg-blue-500",
  default: "bg-violet-500",
};

interface DocumentCardProps extends Omit<DocumentProps, "file_size"> {
  disableViewFile?: boolean;
  showDeleteButton?: boolean;
  showRestoreButton?: boolean;
  showUpdateButton?: boolean;
  hardDelete?: boolean;  // Add this prop
  onRestore?: () => void;
  onDelete?: () => void;  // Add this callback
  isVectorProcessed?: boolean;
  showIsVectorProcessed?: boolean;
  status?: string;
}

export default function DocumentCard({
  id,
  title,
  code,
  version,
  department,
  document_type,
  effective_date,
  status,
  indexing_message,
  memos,
  showDeleteButton = true,
  showRestoreButton = false,
  showUpdateButton = false,
  hardDelete = false,  // Add default value
  onRestore,
  onDelete,  // Add callback
  disableViewFile = false,
  isVectorProcessed,
}: DocumentCardProps) {
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isRestoreDialogOpen, setIsRestoreDialogOpen] = useState(false);
  const isDeletingRef = useRef(false);

  const handleDelete = async () => {
    if (isDeletingRef.current) return;
    isDeletingRef.current = true;

    try {
      if (hardDelete) {
        await hardDeleteDocument(id, !!onDelete);
      } else {
        await softDeleteDocument(id);
      }
      
      if (onDelete) {
        onDelete();
      }
    } catch (error) {
      logger.error('document-card', "Failed to delete document", error);
    } finally {
      isDeletingRef.current = false;
      setIsDeleteDialogOpen(false);
    }
  };

  const handleRestore = async () => {
    if (isDeletingRef.current) return;
    isDeletingRef.current = true;

    try {
      await restoreDocument(id, !!onRestore);
      onRestore?.();
    } catch (error) {
      logger.error('document-card', "Failed to restore document", error);
    } finally {
      isDeletingRef.current = false;
      setIsRestoreDialogOpen(false);
    }
  };

  const handleOpenDocument = async () => {
    window.open(`/v/${id}`, '_blank');
  };

  return (
    <>
      <div className="w-full rounded-md bg-base-100 px-2.5 py-2 shadow-sm">
        <div className={`grid items-center gap-2 ${documentCardGrid}`}>
          <div className="flex items-center gap-2">
            <div className="h-7 w-5 flex-shrink-0">
              <button
                onClick={handleOpenDocument}
                disabled={disableViewFile}
                className="hover:cursor-pointer"
              >
                <Image src="/PDFicon.svg" alt="PDF" width={20} height={28} />
              </button>
            </div>

            <div className="min-w-0 flex-1">
              <div
                className="max-w-full truncate font-sans text-xs font-medium sm:text-[13px]"
                title={title}
              >
                {title}
              </div>
            </div>
          </div>

          <div className="w-full flex items-center justify-center">
            <div className="flex items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-medium text-white">
              v{version}
            </div>
          </div>
          <div className="flex w-full items-center justify-center truncate px-0.5 text-[11px] font-medium">
            <div className="truncate max-w-full text-center" title={memos || "-"}>
              {memos || "-"}
            </div>
          </div>

          <div className="flex w-full items-center justify-center truncate px-0.5 text-[11px] font-medium">
            <div className="truncate text-center" title={formatDocumentDateForDisplay(effective_date)}>
              {formatDocumentDateForDisplay(effective_date)}
            </div>
          </div>

          <div className="flex w-full items-center justify-center self-center truncate px-0.5 text-[11px] font-medium">
            <div className="truncate rounded-md px-1.5 py-0.5 text-center" title={formatDocumentTypeLabel(document_type)}>
              {formatDocumentTypeLabel(document_type)}
            </div>
          </div>

          <div className="w-full flex items-center justify-center">
            <span
              className={`truncate rounded-full px-1.5 py-0.5 text-center text-[10px] font-medium text-white ${
                departmentColorMap[department] || departmentColorMap.default
              }`}
              title={department}
            >
              {department}
            </span>
          </div>

          <div className="flex w-full items-center justify-center truncate px-0.5 text-[11px] font-medium">
            <div className={`truncate rounded-full px-1.5 py-0.5 text-center text-[10px] font-medium ${
              status === 'Ready'
                ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                : status === 'Failed'
                  ? 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
                  : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200'
            }`} title={indexing_message || status || 'Processing'}>
              {status || 'Processing'}
            </div>
          </div>

          <div className="flex w-full items-center justify-center">
            <button
              type="button"
              onClick={handleOpenDocument}
              disabled={disableViewFile}
              className={`h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                disableViewFile
                  ? 'cursor-not-allowed bg-base-300 text-base-content/50'
                  : 'bg-primary text-primary-content hover:bg-primary/90'
              }`}
            >
              View
            </button>
          </div>

          <div className="flex w-full items-center justify-center">
            <ActionMenu
              id={id}
              showUpdateButton={showUpdateButton}
              showDeleteButton={showDeleteButton}
              showRestoreButton={showRestoreButton}
              onDelete={() => setIsDeleteDialogOpen(true)}
              onRestore={() => setIsRestoreDialogOpen(true)}
              isVectorProcessed={isVectorProcessed}
              showIsVectorProcessed={false}
              status={status}
            />
          </div>
        </div>
      </div>
      <ConfirmDialog
        cls={"btn btn-error text-white bg-red-500 hover:bg-red-600"}
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        onDelete={handleDelete}
        title={hardDelete ? "Permanently Delete Document" : "Delete Document"}
        message={
          hardDelete 
            ? "Are you sure you want to PERMANENTLY delete this document from the database?" 
            : "Are you sure you want to delete this document?"
        }
        warning={
          hardDelete 
            ? "⚠️ WARNING: This action CANNOT be undone! The document will be completely removed from the database." 
            : "This document will be moved to the archive and can be restored later."
        }
        btnLabel={hardDelete ? "Delete Permanently" : "Move to Archive"}
      />
      <ConfirmDialog
        cls={
          "btn btn-warn text-white bg-green-700 hover:bg-green-800 rounded-sm"
        }
        isOpen={isRestoreDialogOpen}
        onClose={() => setIsRestoreDialogOpen(false)}
        onDelete={handleRestore}
        title={"Restore Document"}
        message={"Are you sure you want to restore this document?"}
        btnLabel={"Restore"}
      />
    </>
  );
}

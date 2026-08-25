"use client";

import {
  hardDeleteDocument,
  restoreDocument,
  softDeleteDocument,
} from "@/services/documents/document.service";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useUser } from "@/context/UserContext";
import { hasDocumentManagementPrivilege } from "@/services/users/user-helper";
import { logger } from "@/lib/logger";

interface MobileDocumentOptionsProps {
  isOpen: boolean;
  selectedDocId: string | null;
  onClose: () => void;
  onView: (id: string) => void;
  showDeleteButton?: boolean;
  showRestoreButton?: boolean;
  showUpdateButton?: boolean;
  hardDelete?: boolean;
  onDelete?: () => void;
  onRestore?: () => void;
}

export default function MobileDocumentOptions({
  isOpen,
  selectedDocId,
  onClose,
  onView,
  showDeleteButton = true,
  showRestoreButton = false,
  showUpdateButton = true,
  hardDelete = false,
  onDelete,
  onRestore,
}: MobileDocumentOptionsProps) {
  const { user } = useUser();
  const hasDocumentManagement = user && hasDocumentManagementPrivilege(user);
  const panelRef = useRef<HTMLDivElement>(null);
  const isProcessingRef = useRef(false);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(event.target as Node)
      ) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !selectedDocId) return null;

  const deleteDocument = async () => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;

    try {
      if (hardDelete) {
        await hardDeleteDocument(selectedDocId, !!onDelete);
      } else {
        await softDeleteDocument(selectedDocId, !!onDelete);
      }
      onDelete?.();
    } catch (error) {
      logger.error('mobile-documents', "Failed to delete document", error);
    } finally {
      isProcessingRef.current = false;
    }
  };

  const handleRestore = async () => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;

    try {
      await restoreDocument(selectedDocId, !!onRestore);
      onRestore?.();
    } catch (error) {
      logger.error('mobile-documents', "Failed to restore document", error);
    } finally {
      isProcessingRef.current = false;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-gray-500/30">
      <div
        ref={panelRef}
        className="bg-base-100 w-full max-w-md p-4 rounded-t-2xl shadow-xl animate-slide-up"
      >
        <p className="text-lg font-bold mb-2 ml-2">Options</p>
        <ul className="space-y-2">
          <li className="w-fit">
            <button
              className="w-full text-left"
              onClick={() => {
                onView(selectedDocId);
                onClose();
              }}
            >
              View Details
            </button>
          </li>
          {showUpdateButton && (
            <li className="w-fit">
              <Link href={`/d/update/${selectedDocId}`}>
                <button
                  className="w-full text-left"
                  onClick={() => {
                    onClose();
                  }}
                >
                  Update
                </button>
              </Link>
            </li>
          )}

          <li className="w-fit">
            {showDeleteButton && (
              <button
                className="w-full text-left text-red-600"
                onClick={() => {
                  deleteDocument();
                  onClose();
                }}
              >
                {hardDelete ? "Delete Permanently" : "Delete"}
              </button>
            )}

            {showRestoreButton && (
              <button
                className="w-full text-left text-green-600"
                onClick={() => {
                  handleRestore();
                  onClose();
                }}
              >
                Restore
              </button>
            )}
          </li>
        </ul>
        <button onClick={onClose} className="w-full text-base-content/50 mt-4">
          Cancel
        </button>
      </div>
    </div>
  );
}

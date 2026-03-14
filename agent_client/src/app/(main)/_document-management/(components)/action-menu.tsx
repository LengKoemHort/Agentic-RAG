"use client";

import { Button } from "@/components/ui/button";
import { Trash2, MoreVertical } from "lucide-react";
import Link from "next/link";
import React, { useState, useEffect } from "react";
import Loading from "./loading";
import { useRouter } from "next/navigation";

interface ActionMenuProps {
  id: string;
  showUpdateButton?: boolean;
  showDeleteButton?: boolean;
  showRestoreButton?: boolean;
  onDelete?: () => void;
  onRestore?: () => void;
  isVectorProcessed?: boolean;
  showIsVectorProcessed?: boolean;
  status?: string;
}

export default function ActionMenu({
  id,
  showUpdateButton = false,
  showDeleteButton = false,
  showRestoreButton = false,
  onDelete,
  onRestore,
  isVectorProcessed,
  showIsVectorProcessed = false,
  status,
}: ActionMenuProps) {
  const router = useRouter();
  const [showActions, setShowActions] = useState(false);
  const [mode, setMode] = useState("buttons-right");

  useEffect(() => {
    const handleResize = () => {
      const width = window.innerWidth;
      if (width >= 1100) {
        setMode("buttons-right");
      } else if (width >= 1024 && width < 1100) {
        setMode("dropdown");
      } else {
        setMode("buttons-left");
      }
    };

    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return (
    <div className="relative">
      {mode === "buttons-right" && (
        <div className="flex items-center justify-end gap-1.5">
          {showUpdateButton && (
            <Button
              size="sm"
              onClick={() => router.push(`/d/update/${id}`)}
              className="h-7 bg-primary px-2.5 text-[11px]"
            >
              Update
            </Button>
          )}
          {showDeleteButton && (
            <Button size="sm" onClick={onDelete} className="h-7 bg-red-600 px-2 hover:bg-red-800">
              <Trash2 size={14} color="white" />
            </Button>
          )}
          {showRestoreButton && (
            <Button
              size="sm"
              onClick={onRestore}
              className="h-7 bg-green-600 px-2.5 text-[11px] hover:bg-green-800"
            >
              Restore
            </Button>
          )}
          {showIsVectorProcessed && (
            <Loading isVectorProcessed={isVectorProcessed} />
          )}
        </div>
      )}

      {mode === "dropdown" && (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            size="sm"
            className="flex h-7 w-7 items-center justify-center bg-gray-400/75 p-0 dark:bg-gray-700"
            onClick={() => setShowActions(!showActions)}
          >
            <MoreVertical size={16} />
          </Button>
          {showActions && (
            <div className="absolute right-0 top-8 z-20 flex w-24 flex-col gap-1.5 rounded bg-base-100 p-1.5 shadow-lg">
              {showUpdateButton && (
                <Link href={`/d/update/${id}`}>
                  <Button size="sm" className="h-7 w-full bg-primary text-[11px]">Update</Button>
                </Link>
              )}
              {showDeleteButton && (
                <Button
                  size="sm"
                  onClick={onDelete}
                  className="h-7 w-full bg-red-600 hover:bg-red-800"
                >
                  <Trash2 size={14} color="white" />
                </Button>
              )}
              {showRestoreButton && (
                <Button
                  size="sm"
                  onClick={onRestore}
                  className="h-7 w-full bg-green-600 text-[11px] hover:bg-green-800"
                >
                  Restore
                </Button>
              )}
            </div>
          )}
          {showIsVectorProcessed && (
            <Loading isVectorProcessed={isVectorProcessed} />
          )}
        </div>
      )}

      {mode === "buttons-left" && (
        <div className="flex items-center justify-start gap-1.5">
          {showUpdateButton && (
            <Link href={`/d/update/${id}`}>
              <Button size="sm" className="h-7 bg-primary px-2.5 text-[11px]">Update</Button>
            </Link>
          )}
          {showDeleteButton && (
            <Button size="sm" onClick={onDelete} className="h-7 bg-red-600 px-2 hover:bg-red-800">
              <Trash2 size={14} color="white" />
            </Button>
          )}
          {showRestoreButton && (
            <Button
              size="sm"
              onClick={onRestore}
              className="h-7 bg-green-600 px-2.5 text-[11px] hover:bg-green-800"
            >
              Restore
            </Button>
          )}
          {showIsVectorProcessed && (
            <Loading isVectorProcessed={isVectorProcessed} />
          )}
        </div>
      )}
    </div>
  );
}

import React from "react";

interface PignationProps {
  currentPage: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  onPageChange: (page: number) => void;
}

export default function Pignation({
  currentPage,
  hasNextPage,
  hasPreviousPage,
  onPageChange,
}: PignationProps) {
  return (
    <div className="my-4 flex justify-center space-x-1.5">
      <button
        disabled={!hasPreviousPage}
        className={`rounded-full bg-gray-300 px-3 py-1 text-xs dark:bg-gray-400 ${
          hasPreviousPage
            ? "hover:bg-gray-400 dark:hover:bg-gray-500"
            : "opacity-50 cursor-not-allowed"
        }`}
        onClick={() => {
          if (hasPreviousPage) onPageChange(currentPage - 1);
        }}
      >
        Previous
      </button>

      <span className="px-3 py-1 text-xs font-semibold">{currentPage}</span>

      <button
        disabled={!hasNextPage}
        className={`rounded-full bg-gray-300 px-3 py-1 text-xs dark:bg-gray-400 ${
          hasNextPage
            ? "hover:bg-gray-400 dark:hover:bg-gray-500"
            : "opacity-50 cursor-not-allowed"
        }`}
        onClick={() => {
          if (hasNextPage) onPageChange(currentPage + 1);
        }}
      >
        Next
      </button>
    </div>
  );
}

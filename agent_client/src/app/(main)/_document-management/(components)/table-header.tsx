"use client";

import { documentCardGrid } from "./table-grid";

interface TableHeaderProps {
  headers: string[];
}

export default function TableHeader({ headers }: TableHeaderProps) {
  return (
    <div
      className={`sticky top-0 hidden lg:grid ${documentCardGrid}
      items-center gap-2 px-2.5 py-2 text-[11px] font-semibold
      bg-base-100 border-b border-base-300 z-10
      `}
    >
      {headers.map((header, idx) => {
        const isEmptyHeader = header.trim().length === 0;
        const isTitleColumn = idx === 0;

        return (
          <div
            key={idx}
            className={`flex w-full items-center px-0.5 ${
              isTitleColumn ? "justify-start" : "justify-center"
            }`}
          >
            <div
              className={`flex h-7 w-full items-center truncate rounded-md px-1.5 py-0.5 ${
                isTitleColumn ? "justify-start pl-7 text-left" : "justify-center text-center"
              } ${idx === headers.length - 1 && isEmptyHeader ? "min-w-[3rem]" : ""}`}
              title={isEmptyHeader ? "" : header}
            >
              {header}
            </div>
          </div>
        );
      })}
    </div>
  );
}

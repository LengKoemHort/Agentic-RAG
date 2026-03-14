"use client";

import { documentCardGrid } from "./table-grid";

interface TableHeaderProps {
  headers: string[];
}

export default function TableHeader({ headers }: TableHeaderProps) {
  return (
    <div
      className={`sticky top-0 pb-2 hidden lg:grid ${documentCardGrid}
      place-items-center items-center gap-2.5 px-2 py-2 text-[11px] font-semibold
      bg-base-100 border-b border-base-300 z-10 cursor-pointer
      `}
    >
      {headers.map((header, idx) => (
        <div
          key={idx}
          className={`truncate px-1 py-0.5 text-center ${
            idx === headers.length - 1 ? "min-w-[3rem]" : ""
          }`}
          title={header}
        >
          {header}
        </div>
      ))}
    </div>
  );
}

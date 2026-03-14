import SelectDropdown from "@/app/(main)/_document-management/(components)/drop-down";
import { Button } from "../ui/button";
import Link from "next/link";
import React from "react";
import { useUser } from "@/context/UserContext";
import { hasDocumentManagementPrivilege } from "@/services/users/user-helper";

interface Option {
  label: string;
  value: string;
}

interface MobileDocumentHeaderProps {
  setSearch: (value: string) => void;
  search: string;
  documentTypes: Option[];
  departments: { id: string; name: string }[];
  setDepartment: (value: string) => void;
  buildOptions: (input: { id: string | number; name?: string; presentation?: string; year?: number }[]) => Option[];

  department: string;
  docType: string;
  setYear: (value: string) => void;
  setDocType: (value: string) => void;
  year: string;
  years: { id: string; year: number }[];
}

export default function MobileDocumentHeader({
  setSearch,
  search,
  documentTypes,
  departments,
  setDepartment,
  buildOptions,
  department,
  docType,
  setYear,
  setDocType,
  year,
  years,
}: MobileDocumentHeaderProps) {
  const { user } = useUser();
  const hasDocumentManagement = user && hasDocumentManagementPrivilege(user);
  return (
    <div className="bg-base-200">
      {/* Fixed header section */}
      <div className="sticky top-0 z-10 bg-base-200 px-3 pb-3">
        {/* Search and Upload */}
        <div className="mb-4 flex justify-start gap-2 md:flex-row md:items-center lg:justify-between">
          <input
            type="text"
            placeholder="Search for document"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-md bg-base-100 px-3 text-sm shadow-sm outline-none ring-1 ring-border/70 transition focus:ring-primary/30"
          />

          {hasDocumentManagement && (
            <Link href="/d/upload">
              <Button className="h-9 w-full bg-primary px-4 text-sm md:w-24">Upload</Button>
            </Link>
          )}
        </div>

        {/* filters */}
        <div className="mb-3 flex w-full flex-col justify-start gap-2 sm:flex-row">
          <SelectDropdown
            onValueChange={setDepartment}
            options={buildOptions(departments)}
            placeholder="Departments"
            value={department}
          />



          <SelectDropdown
            onValueChange={setDocType}
            placeholder={`File type`}
            options={documentTypes}
            value={docType}
          />

          <SelectDropdown
            onValueChange={setYear}
            placeholder="Filter by Year"
            options={buildOptions(years.map((y: any) => ({ id: y.id, name: y.year.toString() })))}
            value={year}
          />
        </div>
      </div>
    </div>
  );
}

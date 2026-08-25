"use client";

import Pignation from "@/app/(main)/_chatbot/(components)/Pignation";
import MobileDocumentCard from "@/components/mobile/mobile-document-card";
import MobileDocumentDetail from "@/components/mobile/mobile-document-detail";
import MobileDocumentHeader from "@/components/mobile/mobile-document-header";
import MobileDocumentOptions from "@/components/mobile/mobile-document-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import useIsMobile from "@/context/IsMobileContext";
import getDepartments from "@/services/documents/department.service";
import getYears from "@/services/documents/year.service";
import getDocumentTypes from "@/services/documents/document-type.service";
import { departmentShortMap, DocumentProps } from "@/types/document-type";
import { hasDocumentManagementPrivilege } from "@/services/users/user-helper";
import { getDocumentDateTimestamp } from "@/lib/document-date";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import SelectDropdown from "../(components)/drop-down";
import DocumentCard from "../(components)/document-card";
import { getInactiveDocumentsByPage } from "@/services/documents/document.service";
import TableHeader from "../(components)/table-header";
import { documentTableMinWidthClass } from "../(components)/table-grid";
import { useUser } from "@/context/UserContext";
const table_headers = [
  "Title",
  "Version",
  "Memos",
  "Effective Date",
  "Document Type",
  "Department",
  "Status",
  "View",
  "Actions",
];

interface Option {
  label: string;
  value: string;
}

interface FilteredDocument extends DocumentProps {}

export default function DocumentManagement() {
  const { user, hasDownloadPrivilege, hasAdminPrivilege } = useUser();
  const hasDocumentManagement = !!user && hasDocumentManagementPrivilege(user);
  const queryClient = useQueryClient();

  const [currentPage, setCurrentPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchType, setSearchType] = useState<"title" | "memos">("title");
  const [department, setDepartment] = useState("all");
  const [docType, setDocType] = useState("all");
  const [year, setYear] = useState("all");
  const [period, setPeriod] = useState<"latest" | "oldest">("latest");


  const { data, isLoading } = useQuery({
    queryKey: ["documents", "archive", currentPage, department, docType, year, search, searchType],
    queryFn: () => getInactiveDocumentsByPage(currentPage, {
      department: department !== 'all' ? department : undefined,
      docType: docType !== 'all' ? docType : undefined,
      year: year !== 'all' ? year : undefined,
      search: search.trim() || undefined,
      searchType: searchType,
    }),
  });

  const documents = data?.documents || [];
  const hasNextPage = data?.hasNextPage ?? false;
  const hasPreviousPage = data?.hasPreviousPage ?? false;

  const { data: departments = [] } = useQuery({
    queryKey: ["departments"],
    queryFn: getDepartments,
  });

  const { data: documentTypes = [] } = useQuery({
    queryKey: ["documentTypes"],
    queryFn: getDocumentTypes,
  });

  const { data: years = [] } = useQuery({
    queryKey: ["years"],
    queryFn: getYears,
  });



  const buildOptions = (
    source: { id: string | number; name?: string; year?: number }[]
  ): Option[] => {
    if (!Array.isArray(source)) {
      return [{ label: "All", value: "all" }];
    }
    const baseOptions = source.map((item) => ({
      label: item.name || item.year?.toString() || '',
      value: String(item.id),
    }));
    return [{ label: "All", value: "all" }, ...baseOptions];
  };

  // Optimistic delete handler
  const handleOptimisticDelete = (documentId: string) => {
    const queryKey = ["documents", "archive", currentPage, department, docType, year, search, searchType];

    queryClient.setQueryData(queryKey, (previous: any) => {
      if (!previous?.documents) {
        return previous;
      }

      return {
        ...previous,
        documents: previous.documents.filter((doc: DocumentProps) => doc.id !== documentId),
      };
    });

    queryClient.invalidateQueries({ queryKey: ["documents"] });
  };

  // Remove client-side filtering since we're using server-side filtering
  const filteredDocs: FilteredDocument[] = React.useMemo(() => {
    let filtered = (documents as DocumentProps[]) ?? [];

    // Apply sorting only (filtering is done server-side)
    filtered.sort((a: DocumentProps, b: DocumentProps) => {
      const dateA = getDocumentDateTimestamp(a.effective_date || a.published_date);
      const dateB = getDocumentDateTimestamp(b.effective_date || b.published_date);
      return period === "latest"
        ? dateB - dateA
        : dateA - dateB;
    });

    return filtered;
  }, [documents, period]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, department, docType, year, searchType]);

  // mobile
  const isMobile = useIsMobile();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [selectedDocument, setSelectedDocument] =
    useState<DocumentProps | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  const handleOpenOptions = (id: string) => {
    setSelectedDocId(id);
    setShowOptions(true);
  };

  const handleCloseOptions = () => {
    setShowOptions(false);
    setSelectedDocId(null);
  };

  const handleView = (docId: string) => {
    const doc = documents.find((d: any) => d.id === docId) as DocumentProps | undefined;
    setSelectedDocument(doc || null);
    setShowDetailModal(true);
  };

  useEffect(() => {
    if (showOptions) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }

    return () => {
      document.body.style.overflow = "";
    };
  }, [showOptions]);

  // hydration, remember mobile state
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    setIsHydrated(true);
  }, []);

  if (!isHydrated) return null;

  return (
    <>
      {/* Mobile layout */}
      {isMobile ? (
        <div className="h-full flex flex-col bg-base-200 pt-16 md:pt-6">
          {/* Fixed header */}
          <MobileDocumentHeader
            setSearch={setSearch}
            search={search}
            documentTypes={documentTypes}
            departments={departments}
            setDepartment={setDepartment}
            department={department}
            setDocType={setDocType}
            docType={docType}
            setYear={setYear}
            year={year}
            buildOptions={buildOptions}
            years={years}
          />

          {/* Scrollable content */}
          <div className="flex-1 overflow-y-auto space-y-4">
            {filteredDocs.map((document) => (
              <MobileDocumentCard
                key={document.id}
                id={document.id}
                title={document.title}
                code={document.code}
                onOptionsClick={() => handleOpenOptions(document.id)}
                disableViewFile={false}
              />
            ))}
            <Pignation
              currentPage={currentPage}
              hasNextPage={hasNextPage}
              hasPreviousPage={hasPreviousPage}
              onPageChange={(page) => setCurrentPage(page)}
            />
          </div>

          {/* options box */}
          <MobileDocumentOptions
            isOpen={showOptions}
            selectedDocId={selectedDocId}
            onView={handleView}
            onClose={handleCloseOptions}
            showDeleteButton={hasDocumentManagement}
            showRestoreButton={hasAdminPrivilege}
            showUpdateButton={false}
            hardDelete={true}
            onDelete={() => selectedDocId && handleOptimisticDelete(selectedDocId)}
            onRestore={() => queryClient.invalidateQueries({ queryKey: ["documents"] })}
          />
          <MobileDocumentDetail
            isOpen={showDetailModal}
            document={selectedDocument}
            onClose={() => setShowDetailModal(false)}
          />
        </div>
      ) : (
        <div className="h-full flex flex-col bg-base-200">
          {/* Desktop layout */}
          <div className="flex-shrink-0">
            <div className="p-4 sm:p-6 max-w-7xl mx-auto">
              {/* Search and Upload - Fixed */}
              <div className="flex flex-col lg:justify-between gap-4 justify-start md:flex-row md:items-center bg-base-200 sticky top-16 md:top-0 z-5 py-4">
                <div className="flex flex-col gap-2 w-full md:w-96">
                  <input
                    type="text"
                    placeholder="Search for document"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full py-2 px-4 rounded-lg drop-shadow-xs bg-base-100"
                  />
                  <div className="flex gap-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="searchType"
                        value="title"
                        checked={searchType === "title"}
                        onChange={(e) => setSearchType(e.target.value as "title")}
                        className="radio radio-primary radio-sm"
                      />
                      Search via Title
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="searchType"
                        value="memos"
                        checked={searchType === "memos"}
                        onChange={(e) => setSearchType(e.target.value as "memos")}
                        className="radio radio-primary radio-sm"
                      />
                      Search via Memos
                    </label>
                  </div>
                </div>

                <Link href="/d/upload">
                  {hasDocumentManagement && (
                    <Button className="bg-primary w-full md:w-28">Upload</Button>
                  )}
                </Link>
              </div>

              {/* filters - Fixed */}
              <div className="flex flex-col sm:flex-row flex-wrap gap-4 bg-base-200 sticky top-36 md:top-20 z-5 pb-4">
                <SelectDropdown
                  onValueChange={setDepartment}
                  options={buildOptions(departments)}
                  value={department}
                  placeholder="All Departments"
                />



                <SelectDropdown
                  onValueChange={setDocType}
                  placeholder={`File type`}
                  options={buildOptions(documentTypes)}
                />

                <SelectDropdown
                  onValueChange={setYear}
                  placeholder="Filter by Year"
                  options={buildOptions(years.map((y: any) => ({ id: y.id, name: y.year.toString() })))}
                />


              </div>
            </div>
          </div>

          {/* Scrollable content area */}
          <div className="flex-1 min-h-0 overflow-y-auto min-w-0">
            <div className="max-w-7xl mx-auto px-4 sm:px-6">
              <div className="overflow-x-auto pb-2">
                <div className={documentTableMinWidthClass}>
                  {/* Table header, Sticky within scroll container */}
                  <div className="sticky top-0 bg-base-100 z-1">
                    <TableHeader headers={table_headers} />
                  </div>

                  {/* documents */}
                  <div className="space-y-4 mt-4">
                {filteredDocs.map((document) => (
                  <DocumentCard
                    key={document.id}
                    id={document.id}
                    document_type={document.document_type}
                    title={document.title}
                    code={document.code}
                    version={document.version}
                    publisher_name={document.publisher_name}
                    published_date={document.published_date}
                    effective_date={document.effective_date}
                    department={document.department}
                    memos={document.memos}
                    total_versions={document.total_versions}
                    showDeleteButton={hasDocumentManagement}
                    showRestoreButton={hasAdminPrivilege}
                    showUpdateButton={false}
                    hardDelete={true}
                    onDelete={() => handleOptimisticDelete(document.id)}
                    onRestore={() => queryClient.invalidateQueries({ queryKey: ["documents"] })}
                    disableViewFile={false}
                    showIsVectorProcessed={false}
                  />
                ))}

                  <Pignation
                    currentPage={currentPage}
                    hasNextPage={hasNextPage}
                    hasPreviousPage={hasPreviousPage}
                    onPageChange={(page) => setCurrentPage(page)}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      )}
    </>
  );
}

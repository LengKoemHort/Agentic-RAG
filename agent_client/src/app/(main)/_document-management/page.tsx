"use client";

import DocumentCard from "./(components)/document-card";
import SelectDropdown from "./(components)/drop-down";
import MobileDocumentCard from "@/components/mobile/mobile-document-card";
import MobileDocumentDetail from "@/components/mobile/mobile-document-detail";
import MobileDocumentHeader from "@/components/mobile/mobile-document-header";
import MobileDocumentOptions from "@/components/mobile/mobile-document-options";
import { Button } from "@/components/ui/button";
import useIsMobile from "@/context/IsMobileContext";
import getDepartments from "@/services/documents/department.service";
import getYears from "@/services/documents/year.service";
import getDocumentTypes from "@/services/documents/document-type.service";
import { getDocumentsByPage } from "@/services/documents/document.service";
import { DocumentProps } from "@/types/document-type";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import TableHeader from "./(components)/table-header";
import { documentTableMinWidthClass } from "./(components)/table-grid";
import Pignation from "../_chatbot/(components)/Pignation";
import { useUser } from "@/context/UserContext";
import { hasDocumentManagementPrivilege } from "@/services/users/user-helper";
import { getDocumentDateTimestamp } from "@/lib/document-date";

interface Option {
  label: string;
  value: string;
}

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

type DocumentListPageData = Awaited<ReturnType<typeof getDocumentsByPage>>;

function shouldPollDocumentStatuses(data?: DocumentListPageData): boolean {
  const documents = data?.documents as DocumentProps[] | undefined;
  if (!documents || documents.length === 0) {
    return false;
  }

  return documents.some((document) => {
    if (document.is_vector_processed) {
      return false;
    }

    const status = (document.status || "").trim().toLowerCase();
    if (status === "ready" || status === "failed" || status === "error") {
      return false;
    }
    if (status) {
      return true;
    }

    const indexingStage = (document.indexing_stage || "").trim().toLowerCase();
    if (indexingStage === "ready" || indexingStage === "completed" || indexingStage === "done") {
      return false;
    }
    if (indexingStage === "failed" || indexingStage === "error") {
      return false;
    }
    if (indexingStage) {
      return true;
    }

    return /process|index|queue|embed|vector|running|wait|deactivat/i.test(
      document.indexing_message || "",
    );
  });
}

export default function DocumentManagement() {
  const { user, hasAdminPrivilege } = useUser();
  
  // Use the new permission check for document management
  // Show upload button if user is authenticated or if user data is still loading
  const hasDocumentManagement = user ? hasDocumentManagementPrivilege(user) : false;

  // Debug logging
  React.useEffect(() => {
    if (typeof window !== "undefined") {
      console.log("[DocumentManagement] User:", user?.username || "null");
      console.log("[DocumentManagement] User Groups:", user?.groups || []);
      console.log("[DocumentManagement] hasDocumentManagement:", hasDocumentManagement);
      console.log("[DocumentManagement] hasAdminPrivilege:", hasAdminPrivilege);
    }
  }, [user, hasDocumentManagement, hasAdminPrivilege]);

  const [search, setSearch] = useState("");
  const [searchType, setSearchType] = useState<"title" | "memos">("title");
  const [department, setDepartment] = useState("all");
  const [docType, setDocType] = useState("all");
  const [year, setYear] = useState("all");
  
  const [currentPage, setCurrentPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ["documents", "active", currentPage, department, docType, year, search, searchType],
    queryFn: () => getDocumentsByPage(currentPage, {
      department: department !== 'all' ? department : undefined,
      docType: docType !== 'all' ? docType : undefined,
      year: year !== 'all' ? year : undefined,
      search: search.trim() || undefined,
      searchType: searchType,
    }),
    refetchInterval: (query) => {
      const queryData = query.state.data as DocumentListPageData | undefined;
      return shouldPollDocumentStatuses(queryData) ? 3000 : false;
    },
    refetchIntervalInBackground: true,
  });

  const documents = (data?.documents as DocumentProps[]) || [];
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
    source: { id: string | number; name?: string; presentation?: string; year?: number }[]
  ): Option[] => {
    if (!Array.isArray(source)) {
      return [{ label: "All", value: "all" }];
    }
    const baseOptions = source.map((item) => ({
      label: item.presentation || item.name || item.year?.toString() || '',
      value: String(item.id),
    }));
    return [{ label: "All", value: "all" }, ...baseOptions];
  };

  const sortedDocs = React.useMemo(() => {
    const docs = [...documents];
    docs.sort((a, b) => {
      const dateA = getDocumentDateTimestamp(a.effective_date || a.published_date);
      const dateB = getDocumentDateTimestamp(b.effective_date || b.published_date);
      return dateB - dateA;
    });
    return docs;
  }, [documents]);

  const handleFilterChange = (filter: string, value: string) => {
    setCurrentPage(1);
    switch (filter) {
      case "department":
        setDepartment(value);
        break;
      case "docType":
        setDocType(value);
        break;

      case "year":
        setYear(value);
        break;

      default:
        break;
    }
  };

  // mobile
  const isMobile = useIsMobile();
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
    const doc = documents.find((d: any) => d.id === docId);
    setSelectedDocument(doc as DocumentProps || null);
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
        <div className="flex h-full flex-col bg-base-200 pt-16 md:pt-4">
          {/* Fixed header */}
          <MobileDocumentHeader
            setSearch={setSearch}
            search={search}
            documentTypes={documentTypes}
            departments={departments}
            setDepartment={setDepartment}
            setDocType={setDocType}
            docType={docType}
            setYear={setYear}
            buildOptions={buildOptions}
            department={department}
            year={year}
            years={years}
          />

          {/* Scrollable content */}
          <div className="flex-1 space-y-3 overflow-y-auto px-3 pb-3">
            {sortedDocs.map((document) => (
              <MobileDocumentCard
                key={document.id}
                id={document.id}
                title={document.title}
                code={document.code}
                onOptionsClick={() => handleOpenOptions(document.id)}
                disableViewFile={false}
                isVectorProcessed={document.is_vector_processed}
                indexing_stage={document.indexing_stage}
                indexing_message={document.indexing_message}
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
            showRestoreButton={false}
          />
          <MobileDocumentDetail
            isOpen={showDetailModal}
            document={selectedDocument}
            onClose={() => setShowDetailModal(false)}
          />
        </div>
      ) : (
        <div className="flex h-full flex-col bg-base-200 text-[13px]">
          {/* Desktop layout */}
          <div className="flex-shrink-0">
            <div className="mx-auto max-w-5xl p-2.5 sm:p-3">
              {/* Search and Upload */}
              <div className="sticky top-16 flex flex-col justify-start gap-2.5 py-2.5 md:top-0 md:flex-row md:items-center lg:justify-between">
                <div className="flex w-full flex-col gap-1.5 md:w-72">
                  <input
                    type="text"
                    placeholder="Search for document"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-8 w-full rounded-md bg-base-100 px-2.5 text-xs shadow-sm outline-none ring-1 ring-border/70 transition focus:ring-primary/30"
                  />
                  <div className="flex gap-2">
                    <label className="flex items-center gap-1.5 text-xs">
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
                    <label className="flex items-center gap-1.5 text-xs">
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

                {hasDocumentManagement && (
                  <div className="flex items-center gap-2">
                    <Link href="/d/upload-multiple" className="link text-xs whitespace-nowrap">
                      Upload multiple
                    </Link>
                    <Link href="/d/upload">
                      <Button size="sm" className="h-8 w-full bg-primary px-3 text-xs md:w-20">
                        Upload
                      </Button>
                    </Link>
                  </div>
                )}
              </div>

              {/* filters */}
              <div className="sticky top-28 relative z-30 flex flex-col flex-wrap gap-2.5 pb-2.5 sm:flex-row md:top-14">
                <SelectDropdown
                  onValueChange={(value) => handleFilterChange("department", value)}
                  options={buildOptions(departments)}
                  value={department}
                  placeholder="All Departments"
                />



                <SelectDropdown
                  onValueChange={(value) => handleFilterChange("docType", value)}
                  value={docType}
                  placeholder="All Document Type"
                  options={buildOptions(documentTypes)}
                />

                <SelectDropdown
                  onValueChange={(value) => handleFilterChange("year", value)}
                  value={year}
                  placeholder="Filter by Year"
                  options={buildOptions(years.map((y: any) => ({ id: y.id, name: y.year.toString() })))}
                />


              </div>
            </div>
          </div>

          {/* Scrollable content area */}
          <div className="flex-1 min-h-0 overflow-y-auto min-w-0">
            <div className="mx-auto max-w-5xl px-2.5 sm:px-3">
              <div className="overflow-x-auto pb-2">
                <div className={documentTableMinWidthClass}>
                  {/* Table header - Sticky within scroll container */}
                  <div className="sticky top-0 z-10 bg-base-100 shadow-sm">
                    <TableHeader headers={table_headers} />
                  </div>

                  {/* documents */}
                  <div className="mt-2.5 space-y-2">
                {isLoading ? (
                  <div className="flex justify-center items-center py-12">
                    <span className="loading loading-spinner loading-lg"></span>
                  </div>
                ) : sortedDocs.length === 0 ? (
                  <div className="alert alert-info">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" className="stroke-current shrink-0 w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                    <span>No documents found. {hasDocumentManagement && <Link href="/d/upload" className="link">Upload a new document</Link>}</span>
                  </div>
                ) : (
                  <>
                    {sortedDocs.map((document) => (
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
                        expiry_date={document.expiry_date}
                        department={document.department}
                        status={document.status}
                        indexing_stage={document.indexing_stage}
                        indexing_message={document.indexing_message}
                        memos={document.memos}
                        total_versions={document.total_versions}
                        showDeleteButton={hasDocumentManagement}
                        showRestoreButton={false}
                        showUpdateButton={hasDocumentManagement}
                        isVectorProcessed={document.is_vector_processed}
                      />
                    ))}
                  </>
                )}

                  {sortedDocs.length > 0 && (
                    <Pignation
                      currentPage={currentPage}
                      hasNextPage={hasNextPage}
                      hasPreviousPage={hasPreviousPage}
                      onPageChange={(page) => setCurrentPage(page)}
                    />
                  )}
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

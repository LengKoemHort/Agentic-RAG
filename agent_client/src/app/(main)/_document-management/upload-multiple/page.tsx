"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, FileText, X, ChevronDown, ChevronRight, Check } from "lucide-react";
import DatePicker, { registerLocale } from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { enGB } from "date-fns/locale";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import SelectDropdown from "../(components)/drop-down";
import { Button } from "@/components/ui/button";
import getDepartments from "@/services/documents/department.service";
import getDocumentTypes from "@/services/documents/document-type.service";
import { uploadDocumentsBatch, BatchUploadFile } from "@/services/documents/document.service";
import { useUser } from "@/context/UserContext";
import { hasDocumentManagementPrivilege } from "@/services/users/user-helper";
import { getAccessToken } from "@/lib/token-store";
import { formatDocumentDateForApi } from "@/lib/document-date";
import { logger } from "@/lib/logger";

registerLocale("en-GB", enGB);

const DOCX_ONLY_ACCEPT =
  ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

interface PendingFile {
  id: string;
  file: File;
  title: string;
  memos: string;
  departmentId: string;
  docTypeId: string;
  effectiveDate: Date | null;
  expiryDate: Date | null;
  expanded: boolean;
}

function stripExt(name: string) {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(0, idx) : name;
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result?.toString().split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function UploadMultipleDocumentsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useUser();
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!getAccessToken()) router.push("/login");
  }, [router]);

  useEffect(() => {
    if (user && !hasDocumentManagementPrivilege(user)) router.push("/d");
  }, [user, router]);

  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const [documentTypes, setDocumentTypes] = useState<
    { id: string; name: string; presentation: string }[]
  >([]);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [resultSummary, setResultSummary] = useState<string | null>(null);

  useEffect(() => {
    async function fetchData() {
      try {
        setDepartments((await getDepartments()) as { id: string; name: string }[]);
        setDocumentTypes(await getDocumentTypes());
      } catch (error) {
        logger.error("upload-multiple", "Error fetching data:", error);
      }
    }
    fetchData();
  }, []);

  const uploadMutation = useMutation({
    mutationFn: (payload: BatchUploadFile[]) => uploadDocumentsBatch(payload),
    onSuccess: async (results) => {
      const okCount = results.filter((r) => r.success).length;
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      await queryClient.invalidateQueries({ queryKey: ["years"] });
      if (okCount === results.length) {
        router.push("/d");
        return;
      }
      // Partial failure: keep only the files that failed so the user can fix and retry.
      setFiles((prev) =>
        prev.filter((f) => {
          const result = results.find((r) => r.file_name === f.file.name);
          return result && !result.success;
        })
      );
      setResultSummary(
        `${okCount} of ${results.length} file(s) uploaded. Fix the remaining file(s) below and try again.`
      );
    },
    onError: () => {
      alert("Upload failed, please try again.");
    },
  });

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    let skipped = 0;
    const added: PendingFile[] = [];
    Array.from(fileList).forEach((file) => {
      const isDocx = file.name.toLowerCase().endsWith(".docx");
      const dup =
        files.some((f) => f.file.name === file.name && f.file.size === file.size) ||
        added.some((f) => f.file.name === file.name && f.file.size === file.size);
      if (!isDocx || dup) {
        if (!isDocx) skipped++;
        return;
      }
      added.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
        file,
        title: stripExt(file.name),
        memos: "",
        departmentId: "",
        docTypeId: "",
        effectiveDate: null,
        expiryDate: null,
        expanded: true,
      });
    });
    setFiles((prev) => [...prev, ...added]);
    if (skipped > 0) {
      setErrorMessage(`Only DOCX files are allowed - ${skipped} file(s) skipped.`);
      setTimeout(() => setErrorMessage(""), 3500);
    }
  };

  const updateFile = (id: string, patch: Partial<PendingFile>) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const applyToAll = (sourceId: string) => {
    const source = files.find((f) => f.id === sourceId);
    if (!source) return;
    setFiles((prev) =>
      prev.map((f) =>
        f.id === sourceId
          ? f
          : {
              ...f,
              departmentId: source.departmentId,
              docTypeId: source.docTypeId,
              effectiveDate: source.effectiveDate,
              expiryDate: source.expiryDate,
            }
      )
    );
  };

  const isFileComplete = (f: PendingFile) => !!f.departmentId && !!f.docTypeId && !!f.effectiveDate;
  const incompleteCount = files.filter((f) => !isFileComplete(f)).length;

  const handleSubmit = async () => {
    if (files.length === 0) return;
    if (incompleteCount > 0) {
      alert("Please fill in Document Type, Department and Effective Date for every file.");
      return;
    }
    setResultSummary(null);
    const payload: BatchUploadFile[] = await Promise.all(
      files.map(async (f) => ({
        file_name: f.file.name,
        file_data: await fileToBase64(f.file),
        title: f.title,
        department_id: f.departmentId,
        type_id: f.docTypeId,
        memos: f.memos,
        effective_date: formatDocumentDateForApi(f.effectiveDate),
        expiry_date: formatDocumentDateForApi(f.expiryDate),
      }))
    );
    uploadMutation.mutate(payload);
  };

  return (
    <div className="w-full sm:max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div className="h-16 md:hidden"></div>
      <div className="flex items-center justify-between">
        <Link href="/d/">
          <ArrowLeft />
        </Link>
        <h2 className="text-xl font-semibold text-center">Upload Documents</h2>
        <div></div>
      </div>
      <p className="text-center text-sm">
        Select one or more DOCX files, then add each one&apos;s details below.
      </p>

      {errorMessage && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2">
          {errorMessage}
        </div>
      )}
      {resultSummary && (
        <div className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-4 py-2">
          {resultSummary}
        </div>
      )}

      <div
        className={`border-2 border-dashed rounded-lg py-8 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors ${
          isDragging ? "border-primary bg-primary/10" : "border-primary/30 bg-primary/5"
        }`}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        <Button
          type="button"
          className="bg-primary text-white"
          onClick={(e) => {
            e.stopPropagation();
            fileInputRef.current?.click();
          }}
        >
          Browse files
        </Button>
        <span className="text-sm">Drag &amp; drop DOCX files here, or click to browse</span>
        <span className="text-xs text-base-content/60">DOCX only &middot; multiple files supported</span>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={DOCX_ONLY_ACCEPT}
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {files.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-bold">Selected files ({files.length})</div>
              <div className="text-xs text-base-content/60">
                Each file keeps its own type, department and dates — fill in one and apply it to the rest.
              </div>
            </div>
            <button
              type="button"
              className="text-xs text-base-content/60 underline"
              onClick={() => setFiles([])}
            >
              Clear all
            </button>
          </div>

          <div className="space-y-2">
            {files.map((f) => {
              const complete = isFileComplete(f);
              return (
                <div key={f.id} className="border border-base-300 rounded-lg bg-base-100">
                  <div
                    className="flex items-center gap-3 px-4 py-3 cursor-pointer rounded-t-lg"
                    onClick={() => updateFile(f.id, { expanded: !f.expanded })}
                  >
                    {f.expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                      <FileText size={18} />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="text-sm font-medium truncate">{f.file.name}</span>
                        <span className="text-xs text-base-content/60 flex-shrink-0">{formatSize(f.file.size)}</span>
                      </div>
                      <input
                        className="input input-bordered input-xs w-full"
                        value={f.title}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateFile(f.id, { title: e.target.value })}
                        placeholder="Document title"
                      />
                    </div>
                    <div className="w-20 text-right flex-shrink-0">
                      {complete ? (
                        <span className="inline-flex items-center gap-1 text-xs text-green-600">
                          <Check size={12} /> Ready
                        </span>
                      ) : (
                        <span className="text-xs text-red-500">Add details</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="p-1 text-base-content/60 hover:text-red-500 flex-shrink-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFile(f.id);
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {f.expanded && (
                    <div className="border-t border-base-300 bg-base-200/40 px-4 py-4 pl-14 space-y-3 rounded-b-lg">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-base-content/60 uppercase tracking-wide">
                          Details for this file
                        </span>
                        <button
                          type="button"
                          className="text-xs text-primary underline font-semibold"
                          onClick={() => applyToAll(f.id)}
                        >
                          Apply type, department &amp; dates to all files
                        </button>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium">Memos</label>
                        <textarea
                          className="w-full min-h-[64px] px-3 py-2 bg-base-100 border border-base-300 rounded-lg text-sm resize-vertical"
                          placeholder="Notes for this document."
                          value={f.memos}
                          onChange={(e) => updateFile(f.id, { memos: e.target.value })}
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                          <label className="text-xs font-medium flex gap-1">
                            Document Type <span className="text-red-500">*</span>
                          </label>
                          <SelectDropdown
                            className="w-full"
                            options={documentTypes.map((dt) => ({
                              label: dt.presentation || dt.name,
                              value: dt.id,
                            }))}
                            value={f.docTypeId}
                            onValueChange={(value) => updateFile(f.id, { docTypeId: value })}
                            placeholder="-Select document type-"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-xs font-medium flex gap-1">
                            Department <span className="text-red-500">*</span>
                          </label>
                          <SelectDropdown
                            className="w-full"
                            options={departments.map((d) => ({ label: d.name, value: d.id }))}
                            value={f.departmentId}
                            onValueChange={(value) => updateFile(f.id, { departmentId: value })}
                            placeholder="-Select department-"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                          <label className="text-xs font-medium flex gap-1">
                            Effective Date <span className="text-red-500">*</span>
                          </label>
                          <DatePicker
                            selected={f.effectiveDate}
                            onChange={(date: Date | null) => {
                              const localDate = date
                                ? new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0)
                                : null;
                              updateFile(f.id, { effectiveDate: localDate });
                            }}
                            dateFormat="dd-MM-yyyy"
                            placeholderText="dd-mm-yyyy"
                            locale="en-GB"
                            className="w-full bg-base-100 px-3 py-2 rounded-md text-sm"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-xs font-medium">Expiry Date</label>
                          <DatePicker
                            selected={f.expiryDate}
                            minDate={f.effectiveDate ?? undefined}
                            onChange={(date: Date | null) => {
                              const localDate = date
                                ? new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0)
                                : null;
                              updateFile(f.id, { expiryDate: localDate });
                            }}
                            dateFormat="dd-MM-yyyy"
                            placeholderText="dd-mm-yyyy"
                            locale="en-GB"
                            className="w-full bg-base-100 px-3 py-2 rounded-md text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col items-center gap-2">
        {files.length > 0 && (
          <span className="text-xs text-base-content/60">
            {incompleteCount > 0
              ? `${incompleteCount} of ${files.length} file(s) still need Document Type, Department & Effective Date.`
              : `${files.length} file(s) will be uploaded with their own details above.`}
          </span>
        )}
        <Button
          type="button"
          className="w-1/3 min-w-40 bg-primary text-white"
          disabled={files.length === 0 || incompleteCount > 0 || uploadMutation.isPending}
          onClick={handleSubmit}
        >
          {uploadMutation.isPending ? (
            <div className="flex gap-1">
              <span className="font-bold">Uploading</span>
              <span className="loading loading-dots loading-xs mt-1"></span>
            </div>
          ) : (
            "Upload files"
          )}
        </Button>
      </div>
    </div>
  );
}

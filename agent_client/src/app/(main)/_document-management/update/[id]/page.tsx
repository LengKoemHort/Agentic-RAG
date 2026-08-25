"use client";

import SelectDropdown from "../../(components)/drop-down";
import FormInput from "../../(components)/form-input";
import { Button } from "@/components/ui/button";
import getDepartments from "@/services/documents/department.service";
import getDocumentTypes from "@/services/documents/document-type.service";

import {
  getAllDocuments,
  getDocumentDetail,
  restoreDocument,
  softDeleteDocument,
  updateDocumentVersion,
  uploadDocumentNewVersion,
} from "@/services/documents/document.service";
import { DocumentProps } from "@/types/document-type";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, useEffect, useRef, use } from "react";
import DatePicker, { registerLocale } from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { enGB } from "date-fns/locale";
import { formatDocumentDateForApi, parseDocumentDate } from "@/lib/document-date";
import { logger } from "@/lib/logger";

registerLocale('en-GB', enGB);

const DOCX_ONLY_ACCEPT =
  ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

type Params = Promise<{ id: string }>;

export default function UploadDocumentPage(props: {
  params: Params;
}) {
  const router = useRouter();
  const params = use(props.params);
  const documentId = params.id;

  // All hooks must be declared before any early returns
  const { data: documents = [] } = useQuery({
    queryKey: ["documents"],
    queryFn: getAllDocuments,
  });

  const { data: documentDetail = [] } = useQuery({
    queryKey: ["document_id", documentId],
    queryFn: () => getDocumentDetail(documentId),
    enabled: !!documentId,
  });

  const [file, setFile] = useState<File | null>(null);
  const [currentFileName, setCurrentFileName] = useState<string>("");
  const [departments, setDepartments] = useState<
    { id: string; name: string }[]
  >([]);
  const [documentTypes, setDocumentTypes] = useState<
    { id: string; name: string }[]
  >([]);


  const [selectedDepartmentId, setSelectedDepartmentId] = useState("");
  const [selectedDocTypeId, setSelectedDocTypeId] = useState("");


  const [branch, setBranch] = useState("");
  const [effectiveDate, setEffectiveDate] = useState<Date | null>(null);
  const [expiryDate, setExpiryDate] = useState<Date | null>(null);
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [version, setVersion] = useState("");
  const [unit, setUnit] = useState("");
  const [memos, setMemos] = useState("");
  const [isActive, setIsActive] = useState<boolean>(false);
  const originalActive = useRef<boolean | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const queryClient = useQueryClient();

  const uploadFileNewVersion = useMutation({
    mutationFn: (payload: any) =>
      uploadDocumentNewVersion(payload, documentId),
    onSuccess: () => {
      // Refresh document list and document detail caches so UI shows updated dates
      try {
        queryClient.invalidateQueries({ queryKey: ['documents'] });
        queryClient.invalidateQueries({ queryKey: ['document_id', documentId] });
      } catch (e) {
        logger.warn('update', 'Failed to invalidate queries', e);
      }
      router.back();
    },
    onError: () => {
      alert("Uploading a Document new Version failed, please try again.");
    },
  });

  const updateMutationWithoutFile = useMutation({
    mutationFn: (payload: any) =>
      updateDocumentVersion(payload, documentId),
    onSuccess: () => {
      try {
        queryClient.invalidateQueries({ queryKey: ['documents'] });
        queryClient.invalidateQueries({ queryKey: ['document_id', documentId] });
      } catch (e) {
        logger.warn('update', 'Failed to invalidate queries', e);
      }
      router.back();
    },
    onError: () => {
      alert("Updating Document failed, please try again.");
    },
  });

  const documentData = (documents as DocumentProps[]).find(
    (doc) => doc.id === documentId
  );

  useEffect(() => {
    if (documentData) {
      setTitle(documentData.title);
      setVersion(documentData.version || "");
      setMemos(documentData.memos || "");

      setEffectiveDate(parseDocumentDate((documentData as DocumentProps).effective_date));
      setExpiryDate(parseDocumentDate((documentData as DocumentProps).expiry_date));
    }
  }, [documentData]);

  useEffect(() => {
    if (documentDetail?.is_active !== undefined) {
      setIsActive(documentDetail.is_active);
      originalActive.current = documentDetail.is_active;
    }

    if (documentDetail?.department_id) {
      setSelectedDepartmentId(documentDetail.department_id);
    }

    if (documentDetail?.memos !== undefined) {
      setMemos(documentDetail.memos || "");
    }

    if (documentDetail?.original_filename) {
      setCurrentFileName(documentDetail.original_filename);
    }
  }, [documentDetail]);

  useEffect(() => {
    async function fetchData() {
      const deps = await getDepartments();
      setDepartments(deps);

      const docTypes = await getDocumentTypes();
      setDocumentTypes(docTypes);


    }
    fetchData();
  }, []);

  if (!documentId || typeof documentId !== "string") {
    return <div>Loading...</div>;
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!documentData) return;

    const formData = new FormData();

    if (file) formData.append("file", file);
    if (title) formData.append("title", title);
    if (code) formData.append("code", code);
    if (version) formData.append("version", version);
    if (unit) formData.append("unit", unit);
    if (branch) formData.append("branch", branch);
    if (memos) formData.append("memos", memos);

    // Department and Document Type are not updatable
    // if (selectedDepartmentId) {
    //   formData.append("department_id", selectedDepartmentId);
    // } else if (documentDetail && documentDetail.department) {
    //   formData.append("department_id", documentDetail.department);
    // }

    // if (selectedDocTypeId) {
    //   formData.append("type_id", selectedDocTypeId);
    // } else if (documentDetail && documentDetail.type) {
    //   formData.append("type_id", documentDetail.type);
    // }

    if (effectiveDate) {
      formData.append("effective_date", formatDocumentDateForApi(effectiveDate) || "");
    }

    if (expiryDate && effectiveDate && expiryDate < effectiveDate) {
      alert("Expiry Date must be on or after Effective Date.");
      return;
    }

    formData.append("expiry_date", formatDocumentDateForApi(expiryDate) || "");

    const hasFile =
      formData.has("file") && formData.get("file") instanceof File;

    if (isActive !== originalActive.current) {
      try {
        if (!isActive) {
          await softDeleteDocument(documentId, true);
          router.back();
          return;
        } else {
          await restoreDocument(documentId, true);
          router.push("/d");
          return;
        }
      } catch (err) {
        logger.warn('update', "[UpdatePage] Status change failed:", err);
      }
    }

    if (hasFile) {
      uploadFileNewVersion.mutate(formData);
    } else {
      updateMutationWithoutFile.mutate(formData);
    }
  };

  return (
    <div className="w-full sm:max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between mt-16 md:mt-14">
        <button onClick={() => router.back()}>
          <ArrowLeft />
        </button>
        <h2 className="text-xl font-semibold text-center">Update Document</h2>
        <div></div>
      </div>
      <p className="text-center text-sm">
        Please upload your document here to store and manage it directly from
        the dashboard.
      </p>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* File Upload */}
        <div className="border rounded-lg bg-primary/15 py-6 flex flex-col items-center justify-center">
          <Button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="xl:w-36 mb-2 bg-primary text-white"
            disabled={
              uploadFileNewVersion.isPending ||
              updateMutationWithoutFile.isPending
            }
          >
            Upload file
          </Button>

          <input
            required={false}
            ref={fileInputRef}
            type="file"
            accept={DOCX_ONLY_ACCEPT}
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                const selectedFile = e.target.files[0];
                const isDocx = selectedFile.name.toLowerCase().endsWith(".docx");
                if (!isDocx) {
                  alert("Only DOCX files are allowed right now.");
                  e.target.value = "";
                  setFile(null);
                  return;
                }
                setFile(selectedFile);
              } else {
                setFile(null);
              }
            }}
            disabled={
              uploadFileNewVersion.isPending ||
              updateMutationWithoutFile.isPending
            }
          />

          {file && <span className="text-sm mt-2">{file.name}</span>}
          {!file && currentFileName && <span className="text-sm mt-2">{currentFileName}</span>}
          {!file && !currentFileName && <span className="text-sm">or drag file into here</span>}
        </div>

        {/* Title and Version */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormInput
            label="Title"
            name="title"
            placeholder="Please input title of the document."
            required={false}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium flex">
              <div className="flex gap-x-2">
                <div>Version</div>
                <div className="text-red-500">*</div>
              </div>
            </label>
            <input
              type="text"
              name="version"
              placeholder="Please input document's version."
              required
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="w-full px-4 py-3 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-base-content/50"
            />
          </div>
        </div>

        {/* Memos */}
        <div className="flex flex-col gap-1">
          <label className="text-sm font-bold text-base-content">
            Memos
          </label>
          <textarea
            className="w-full min-h-[100px] px-4 py-3 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent resize-vertical placeholder:text-base-content/50"
            placeholder="Please input memos/notes."
            rows={4}
            value={memos}
            onChange={(e) => setMemos(e.target.value)}
          />
        </div>

        {/* Document Type */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium flex">
              <div className="flex gap-x-2">
                <div>Document Type</div>
                <div className="text-red-500">*</div>
              </div>
            </label>

            <SelectDropdown
              className="w-full"
              options={documentTypes.map((d) => ({
                label: d.name,
                value: d.id,
              }))}
              value={selectedDocTypeId}
              onValueChange={setSelectedDocTypeId}
              placeholder={documentDetail.type_name || "-Select department-"}
              disabled={true}
            />
          </div>

          {/* Department */}
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">
              <div className="flex gap-x-2">
                <div>Department</div>
                <div className="text-red-500">*</div>
              </div>
            </label>
            <SelectDropdown
              className="w-full"
              options={departments.map((d) => ({ label: d.name, value: d.id }))}
              value={selectedDepartmentId}
              onValueChange={setSelectedDepartmentId}
              placeholder={
                documentDetail.department_name || "-Select department-"
              }
              disabled={true}
            />
          </div>
        </div>



        {/* Effective Date */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">
              <div className="flex gap-x-2">
                <div>Effective Date</div>
                <div className="text-red-500">*</div>
              </div>
            </label>

            <DatePicker
              selected={effectiveDate}
              onChange={(date: Date | null) => {
                if (date) {
                  const localDate = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
                  setEffectiveDate(localDate);
                } else {
                  setEffectiveDate(null);
                }
              }}
              dateFormat="dd-MM-yyyy"
              placeholderText="dd-mm-yyyy"
              locale={enGB}
              className="w-full bg-base-100 px-3 py-2 rounded-md"
              required
              disabled={
                uploadFileNewVersion.isPending ||
                updateMutationWithoutFile.isPending
              }
            />
          </div>
          {/* Expiry Date */}
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">
              <div className="flex gap-x-2">
                <div>Expiry Date</div>
              </div>
            </label>

            <DatePicker
              selected={expiryDate}
              minDate={effectiveDate ?? undefined}
              onChange={(date: Date | null) => {
                if (date) {
                  const localDate = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
                  setExpiryDate(localDate);
                } else {
                  setExpiryDate(null);
                }
              }}
              dateFormat="dd-MM-yyyy"
              placeholderText="dd-mm-yyyy"
              locale={enGB}
              className="w-full bg-base-100 px-3 py-2 rounded-md"
              disabled={
                uploadFileNewVersion.isPending ||
                updateMutationWithoutFile.isPending
              }
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={isActive}
            className="toggle toggle-secondary w-10 border rounded-2xl"
            onChange={(e) => setIsActive(e.target.checked)}
          />

          <legend className="fieldset-legend">
            {isActive ? "Active" : "Inactive"}
          </legend>
        </div>

        <div className="flex justify-center">
          <Button
            type="submit"
            className="w-1/4 min-w-16 bg-primary text-white"
            disabled={
              uploadFileNewVersion.isPending ||
              updateMutationWithoutFile.isPending
            }
          >
            {uploadFileNewVersion.isPending ||
            updateMutationWithoutFile.isPending ? (
              <div className="flex gap-1">
                <span className="font-bold">Loading</span>
                <span className="loading loading-dots loading-xs mt-1"></span>
              </div>
            ) : (
              "Confirm"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

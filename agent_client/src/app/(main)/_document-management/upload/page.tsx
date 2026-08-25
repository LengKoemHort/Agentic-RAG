"use client";

import SelectDropdown from "../(components)/drop-down";
import FormInput from "../(components)/form-input";
import { Button } from "@/components/ui/button";
import getDepartments from "@/services/documents/department.service";
import getDocumentTypes from "@/services/documents/document-type.service";
import { uploadDocument } from "@/services/documents/document.service";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import DatePicker, { registerLocale } from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { enGB } from "date-fns/locale";
import { useUser } from "@/context/UserContext";
import { hasDocumentManagementPrivilege } from "@/services/users/user-helper";

registerLocale('en-GB', enGB);
import { getAccessToken } from "@/lib/token-store";
import { formatDocumentDateForApi } from "@/lib/document-date";
import { logger } from "@/lib/logger";

const DOCX_ONLY_ACCEPT =
  ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export default function UploadDocumentPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useUser();

  useEffect(() => {
    const accessToken = getAccessToken();
    if (!accessToken) {
      router.push("/login");
    }
  }, [router]);

  useEffect(() => {
    // Check if user has upload permission
    if (user && !hasDocumentManagementPrivilege(user)) {
      router.push("/d");
    }
  }, [user, router]);

  const uploadMutation = useMutation<any, Error, { file_name: string; file_data: string; title: string }>({
    mutationFn: (payload) => uploadDocument(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      await queryClient.invalidateQueries({ queryKey: ["years"] });
      router.push("/d");
    },
    onError: () => {
      alert("Upload failed, please try again.");
    },
  });

  const [file, setFile] = useState<File | null>(null);
  const [departments, setDepartments] = useState<
    { id: string; name: string }[]
  >([]);
  const [documentTypes, setDocumentTypes] = useState<
    { id: string; name: string; presentation: string }[]
  >([]);


  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>("");
  const [selectedDocTypeId, setSelectedDocTypeId] = useState<string>("");


  // Reset selections on successful upload
  useEffect(() => {
    if (uploadMutation.isSuccess) {
      setSelectedDepartmentId("");
      setSelectedDocTypeId("");
      setFile(null);
      setTitle("");
      setCode("");
      setVersion("");
      setUnit("");
      setMemos("");
      setEffectiveDate(null);
      setExpiryDate(null);
      setBranch("");
    }
  }, [uploadMutation.isSuccess]);




  const [branch, setBranch] = useState("");
  const [effectiveDate, setEffectiveDate] = useState<Date | null>(null);
  const [expiryDate, setExpiryDate] = useState<Date | null>(null);
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [version, setVersion] = useState("");
  const [unit, setUnit] = useState("");
  const [memos, setMemos] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function fetchData() {
      try {
        const deps = await getDepartments();
        setDepartments(deps as { id: string; name: string }[]);

        const docTypes = await getDocumentTypes();
        setDocumentTypes(docTypes);
      } catch (error) {
        logger.error('upload', "Error fetching data:", error);
      }
    }
    fetchData();
  }, []);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!file) {
      alert("Please upload a file.");
      return;
    }

    if (!selectedDepartmentId || !selectedDocTypeId) {
      logger.error('upload', 'Validation failed', {
        selectedDepartmentId,
        selectedDocTypeId
      });
      alert(`Please select department and document type. Department: ${selectedDepartmentId}, DocType: ${selectedDocTypeId}`);
      return;
    }

    if (!effectiveDate) {
      alert("Please select effective date.");
      return;
    }

    if (expiryDate && effectiveDate && expiryDate < effectiveDate) {
      alert("Expiry Date must be on or after Effective Date.");
      return;
    }

    // Read file as base64 and send as JSON
    const reader = new FileReader();
    reader.onload = () => {
      const fileData = reader.result?.toString().split(",")[1] || "";
      const payload = {
        file_name: file.name,
        file_data: fileData,
        title: title,
        code: code,
        version: version,
        unit: unit,
        branch: branch,
        memos: memos,
        department_id: selectedDepartmentId,
        type_id: selectedDocTypeId,
        effective_date: formatDocumentDateForApi(effectiveDate),
        expiry_date: formatDocumentDateForApi(expiryDate),
      };
      uploadMutation.mutate(payload);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="w-full sm:max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div className="h-16 md:hidden"></div>
      <div className="flex items-center justify-between">
        <Link href={"/d/"}>
          <ArrowLeft />
        </Link>
        <h2 className="text-xl font-semibold text-center">Upload Document</h2>
        <div></div>
      </div>
      <p className="text-center text-sm">
        Please upload your document here to store and manage it directly from
        the dashboard.
      </p>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* File Upload */}
        <div className="border rounded-lg bg-primary/15 py-6 flex flex-col items-center justify-center">
          <Button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="xl:w-36 mb-2 bg-primary text-white"
            disabled={uploadMutation.isPending}
          >
            Upload file
          </Button>

          <input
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
            disabled={uploadMutation.isPending}
          />

          {file && <span className="text-sm mt-2">{file.name}</span>}
          {!file && <span className="text-sm">or drag file into here</span>}
        </div>

        {/* Title */}
        <FormInput
          label="Title"
          name="title"
          placeholder="Please input title of the document."
          required
          onChange={(e) => setTitle(e.target.value)}
        // disabled={uploadMutation.isPending}
        />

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

        {/* Document Type and Department */}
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
              options={documentTypes.map((dt) => ({
                label: dt.presentation || dt.name,
                value: dt.id,
              }))}
              value={selectedDocTypeId}
              onValueChange={setSelectedDocTypeId}
              placeholder="-Select document type-"
              disabled={uploadMutation.isPending}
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
              options={departments.map((d) => ({
                label: d.name,
                value: d.id,
              }))}
              value={selectedDepartmentId}
              onValueChange={setSelectedDepartmentId}
              placeholder="-Select department-"
              disabled={uploadMutation.isPending}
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
              locale="en-GB"
              className="w-full bg-base-100 px-3 py-2 rounded-md"
              required
              disabled={uploadMutation.isPending}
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
              locale="en-GB"
              className="w-full bg-base-100 px-3 py-2 rounded-md"
              disabled={uploadMutation.isPending}
            />
          </div>
        </div>

        <div className="flex justify-center">
          <Button
            type="submit"
            className="w-1/4 min-w-16 mt-4 bg-primary text-white"
            disabled={uploadMutation.isPending}
          >
            {uploadMutation.isPending ? (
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

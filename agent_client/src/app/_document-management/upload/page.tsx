"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import getDepartments from "@/services/documents/department.service";
import getDocumentTypes from "@/services/documents/document-type.service";
import API from "@/lib/axios";
import DatePicker, { registerLocale } from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { enGB } from "date-fns/locale";

registerLocale('en-GB', enGB);
import { ArrowLeft } from "lucide-react";
import { formatDocumentDateForApi } from "@/lib/document-date";
import { logger } from "@/lib/logger";

export default function UploadDocumentPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const [documentTypes, setDocumentTypes] = useState<{ id: string; name: string }[]>([]);

  const [selectedDepartmentId, setSelectedDepartmentId] = useState("");
  const [selectedDocTypeId, setSelectedDocTypeId] = useState("");
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [version, setVersion] = useState("");
  const [unit, setUnit] = useState("");
  const [branch, setBranch] = useState("");
  const [effectiveDate, setEffectiveDate] = useState<Date | null>(null);
  const [expiryDate, setExpiryDate] = useState<Date | null>(null);
  const [memos, setMemos] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isUploading, setIsUploading] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!file) {
      alert("Please select a file");
      return;
    }

    if (expiryDate && effectiveDate && expiryDate < effectiveDate) {
      alert("Expiry Date must be on or after Effective Date.");
      return;
    }

    try {
      setIsUploading(true);
      
      // Read file as base64 to avoid multipart parsing issues
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          // Extract base64 part after "data:...;base64,"
          const base64 = result.split(',')[1];
          resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      // Send as JSON instead of FormData
      const payload = {
        file_name: file.name,
        file_data: fileBase64,
        file_type: file.type,
        title: title,
        code: code,
        version: version || "1.0",
        unit: unit,
        branch: branch,
        memos: memos,
        department_id: selectedDepartmentId,
        type_id: selectedDocTypeId,
        effective_date: formatDocumentDateForApi(effectiveDate) || null,
        expiry_date: formatDocumentDateForApi(expiryDate) || null,
      };

      const result = await API.post("/api/documents/upload/", payload);
      console.log("Upload successful:", result.data);
      router.push("/d");
    } catch (error) {
      logger.error('upload', "Error uploading document:", error);
      alert("Failed to upload document");
    } finally {
      setIsUploading(false);
    }
  };

  useEffect(() => {
    const fetchData = async () => {
      const deps = await getDepartments();
      setDepartments(deps);

      const docTypes = await getDocumentTypes();
      setDocumentTypes(docTypes);
    };
    fetchData();
  }, []);

  return (
    <div className="w-full sm:max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between mt-16 md:mt-14">
        <button onClick={() => router.back()}>
          <ArrowLeft />
        </button>
        <h2 className="text-xl font-semibold text-center">Upload Document</h2>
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
            disabled={isUploading}
          >
            Upload file
          </Button>

          <input
            required
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                setFile(e.target.files[0]);
              } else {
                setFile(null);
              }
            }}
            disabled={isUploading}
          />

          {file && <span className="text-sm mt-2">{file.name}</span>}
          {!file && <span className="text-sm">or drag file into here</span>}
        </div>

        {/* Title and Code */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">
              <div className="flex gap-x-2">
                <div>Title</div>
                <div className="text-red-500">*</div>
              </div>
            </label>
            <input
              type="text"
              className="w-full px-3 py-2 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              placeholder="Please input title of the document."
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">
              <div className="flex gap-x-2">
                <div>Code</div>
                <div className="text-red-500">*</div>
              </div>
            </label>
            <input
              type="text"
              className="w-full px-3 py-2 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              placeholder="Please input document code."
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
        </div>

        {/* Version and Unit */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Version</label>
            <input
              type="text"
              className="w-full px-3 py-2 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              placeholder="Please input document's version."
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Unit</label>
            <input
              type="text"
              className="w-full px-3 py-2 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              placeholder="Please input unit."
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </div>
        </div>

        {/* Branch */}
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium">Branch</label>
          <input
            type="text"
            className="w-full px-3 py-2 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
            placeholder="Please input branch."
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
          />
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

            <select
              className="w-full px-3 py-2 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              value={selectedDocTypeId}
              onChange={(e) => setSelectedDocTypeId(e.target.value)}
              required
            >
              <option value="">-Select document type-</option>
              {documentTypes.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {/* Department */}
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">
              <div className="flex gap-x-2">
                <div>Department</div>
                <div className="text-red-500">*</div>
              </div>
            </label>
            <select
              className="w-full px-3 py-2 bg-base-100 border border-base-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              value={selectedDepartmentId}
              onChange={(e) => setSelectedDepartmentId(e.target.value)}
              required
            >
              <option value="">-Select department-</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Effective Date and Expiry Date */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-1">
          <label className="text-sm font-medium">
            <div className="flex gap-x-2">
              <div>Effective Date</div>
              <div className="text-red-500">*</div>
            </div>
          </label>

          <DatePicker
            selected={effectiveDate}
            onChange={(date: Date | null) => setEffectiveDate(date)}
            dateFormat="dd-MM-yyyy"
            placeholderText="dd-mm-yyyy"
            locale={enGB}
            className="w-full bg-base-100 px-3 py-2 rounded-md"
            required
            disabled={isUploading}
          />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">
              <div className="flex gap-x-2">
                <div>Expiry Date</div>
              </div>
            </label>

            <DatePicker
              selected={expiryDate}
              onChange={(date: Date | null) => setExpiryDate(date)}
              minDate={effectiveDate ?? undefined}
              dateFormat="dd-MM-yyyy"
              placeholderText="dd-mm-yyyy"
              locale={enGB}
              className="w-full bg-base-100 px-3 py-2 rounded-md"
              disabled={isUploading}
            />
          </div>
        </div>

        <div className="flex justify-center">
          <Button
            type="submit"
            className="w-1/4 min-w-16 bg-primary text-white"
            disabled={isUploading}
          >
            {isUploading ? (
              <div className="flex gap-1">
                <span className="font-bold">Uploading</span>
                <span className="loading loading-dots loading-xs mt-1"></span>
              </div>
            ) : (
              "Upload"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

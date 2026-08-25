export interface DocumentProps {
  id: string;
  title: string;
  department: string;
  document_type: string;
  file_size: string;

  code?: string;
  version: string;
  publisher_name?: string;
  published_date: string;
  created_at?: string;
  branch?: string;

  total_versions?: number;
  file?: any;

  is_vector_processed?: boolean;
  effective_date?: string;
  expiry_date?: string;
  status?: string;
  indexing_stage?: string;
  indexing_error?: string | null;
  indexing_message?: string | null;
  memos?: string;
}

export interface DocumentPayload {
  file: any;
  title: string;
  code: string;
  version?: string;
  document_type: string;
  department: string;
  unit: string;
  branch: string;
  issueDate: string;
}

export const departmentShortMap: Record<string, string> = {
  "Human Resources": "HR",
  Finance: "Finance",
  Marketing: "Marketing",
  Legal: "Legal",
  Sales: "Sales",
  "Information Technology": "IT",
};

export function formatDocumentTypeLabel(value?: string): string {
  if (!value) {
    return "";
  }

  const acronyms = new Set(["api", "faq", "hr", "it", "kpi", "pdf", "qa", "sla", "sop", "ui", "ux"]);
  const smallWords = new Set(["a", "an", "and", "for", "in", "of", "on", "or", "the", "to"]);

  return value
    .split("_")
    .filter(Boolean)
    .map((part, index) => {
      const lower = part.toLowerCase();

      if (acronyms.has(lower)) {
        return lower.toUpperCase();
      }

      if (index > 0 && smallWords.has(lower)) {
        return lower;
      }

      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

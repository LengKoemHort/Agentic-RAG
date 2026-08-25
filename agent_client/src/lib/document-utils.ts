import { departmentShortMap } from "@/types/document-type";

/**
 * Normalize department names to their short form
 */
export function normalizeDepartmentName(departmentName: string): string {
    return departmentShortMap[departmentName] || departmentName;
}

/**
 * Normalize an array of documents with department names
 */
export function normalizeDocumentsDepartments<T extends { department: string }>(
    docs: T[]
): T[] {
    return docs.map((doc) => ({
        ...doc,
        department: normalizeDepartmentName(doc.department),
    }));
}

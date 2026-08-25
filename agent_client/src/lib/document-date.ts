export function parseDocumentDate(value?: string | null): Date | null {
  if (!value) return null;

  const parts = value.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const [first, second, third] = parts;
  const date = String(first).length === 4
    ? new Date(first, second - 1, third, 12, 0, 0)
    : new Date(third, second - 1, first, 12, 0, 0);

  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDocumentDateForApi(value: Date | null): string | undefined {
  if (!value) return undefined;

  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDocumentDateForDisplay(value?: string | null): string {
  const parsed = parseDocumentDate(value);
  if (!parsed) return "No date";

  const day = String(parsed.getDate()).padStart(2, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const year = parsed.getFullYear();
  return `${day}-${month}-${year}`;
}

export function getDocumentDateTimestamp(value?: string | null): number {
  return parseDocumentDate(value)?.getTime() ?? 0;
}

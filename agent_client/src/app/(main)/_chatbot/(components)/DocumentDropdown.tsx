import { Loader2 } from "lucide-react";

interface FilterableItem {
  id: string;
  key: string;
  typeName: string;
  label: string;
  fileName: string;
  isSpecialCommand?: boolean;
}

interface DocumentDropdownProps {
  show: boolean;
  documents: FilterableItem[];
  filteredDocuments: FilterableItem[];
  isLoading: boolean;
  onSelect: (doc: FilterableItem) => void;
  position?: "up" | "down";
}

export default function DocumentDropdown({
  show,
  documents,
  filteredDocuments,
  isLoading,
  onSelect,
  position = "up",
}: DocumentDropdownProps) {
  if (!show) return null;

  const getDisplayLabel = (doc: FilterableItem) => {
    if (doc.label === "@list") {
      return "All documents";
    }

    if (doc.id.startsWith("type-")) {
      return doc.typeName || doc.key;
    }

    return doc.fileName || doc.label.replace("@", "");
  };

  return (
    <div
      className={`surface-panel absolute left-0 right-0 z-50 max-h-[8.75rem] overflow-y-auto overscroll-contain rounded-xl border border-primary/20 ${
        position === "down" ? "top-full mt-1.5" : "bottom-full mb-1.5"
      }`}
      onWheel={(event) => event.stopPropagation()}
    >
      {isLoading ? (
        <div className="flex items-center gap-2 px-3 py-2.5 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading documents...
        </div>
      ) : filteredDocuments.length > 0 ? (
        filteredDocuments.map((doc, index) => (
          <div
            key={`${doc.id}-${index}`}
            className="cursor-pointer border-b border-border/60 px-3 py-2.5 text-sm transition-colors duration-200 last:border-b-0 first:rounded-t-xl last:rounded-b-xl hover:bg-primary/10"
            onClick={() => onSelect(doc)}
          >
            <span className="font-medium text-primary">{getDisplayLabel(doc)}</span>
          </div>
        ))
      ) : (
        <div className="px-3 py-2.5 text-sm text-muted-foreground">
          {documents.length === 0
            ? "No documents available"
            : "No documents found"}
        </div>
      )}
    </div>
  );
}
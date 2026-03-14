import { Loader2 } from "lucide-react";
import ScrollArea from "@/components/ui/scroll-area";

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
}

export default function DocumentDropdown({
  show,
  documents,
  filteredDocuments,
  isLoading,
  onSelect,
}: DocumentDropdownProps) {
  if (!show) return null;

  return (
    <ScrollArea
      direction="vertical"
      containerClassName="surface-panel absolute bottom-full left-0 right-0 z-50 mb-1.5 max-h-44 rounded-xl border border-primary/20"
      className="rounded-xl"
    >
      {isLoading ? (
        <div className="flex items-center gap-2 px-3 py-2.5 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading documents...
        </div>
      ) : filteredDocuments.length > 0 ? (
        filteredDocuments.map((doc, index) => (
          <div
            key={`${doc.id}-${index}`}
            className="cursor-pointer border-b border-border/60 px-3 py-2.5 text-sm transition-colors duration-200 last:border-b-0 first:rounded-t-xl last:rounded-b-xl hover:bg-primary/10"
            onClick={() => onSelect(doc)}
          >
            <span className="font-medium text-primary">{doc.label}</span>
            {doc.fileName && doc.label !== "@list" && (
              <span className="ml-2 text-xs text-muted-foreground">
                ({doc.fileName})
              </span>
            )}
            {doc.label === "@list" && (
              <span className="ml-2 text-xs text-muted-foreground">
                (show all documents)
              </span>
            )}
          </div>
        ))
      ) : (
        <div className="px-3 py-2.5 text-sm text-muted-foreground">
          {documents.length === 0
            ? "No documents available"
            : "No documents found"}
        </div>
      )}
    </ScrollArea>
  );
}

export type Sender = "user" | "bot";

export interface ReferenceItem {
  fullName: string;
  acronym: string;
  sourcePage: number;
}

export interface DocumentReference {
  doc_id: string;
  file_name: string;
  file_url: string;
  chunks_count: number;
  max_score: number;
  scores_str?: string;       // Formatted scores string "0.69, 0.72"
  pages?: number[];          // Array of page numbers [1, 3, 5, 7]
  page_display?: string;     // Formatted string "pp. 1, 3, 5, 7"
  html_card?: string;        // Optional HTML card for rendering
  html?: string;
}

export interface ChatMessage {
  sender: "user" | "bot";
  id: string;
  content: string;
  timestamp: string;
  isTyping?: boolean;
  answer?: string;
  combinedAnswer?: string;  // NEW: Combined answer with <hr> separators and references

  docId?: string;
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  published_date?: string;
  hasReferences?: boolean;
  references?: ReferenceItem[];
  documentReferences?: DocumentReference[];
  suggestions?: string[];  // Follow-up questions/suggestions

  voiceBlob?: Blob;
  voiceUrl?: string;
  voiceDuration?: number;
  isVoice?: boolean;
}

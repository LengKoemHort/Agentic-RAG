export interface ChatSession {
  id: string;
  title: string;
  user: string;
  is_archived?: boolean;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
  message_count: number;
}


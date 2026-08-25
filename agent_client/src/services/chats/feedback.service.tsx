import API from "@/lib/axios";
import { logger } from "@/lib/logger";

export interface FeedbackPayload {
  message_id: string;
  rating: 1 | -1;
  feedback_text?: string;
  question?: string;
  answer?: string;
}

export interface FeedbackResponse {
  id: string;
  rating: number;
  created: boolean;
}

export async function submitFeedback(payload: FeedbackPayload): Promise<FeedbackResponse | null> {
  try {
    const res = await API.post("/api/chats/feedback/", payload);
    return res.data?.body ?? null;
  } catch (error) {
    logger.error('feedback', "Error submitting feedback:", error);
    return null;
  }
}

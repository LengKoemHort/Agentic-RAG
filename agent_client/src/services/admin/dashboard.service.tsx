import API from "@/lib/axios";
import { logger } from "@/lib/logger";

export interface HealthCheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

async function checkHealth(name: string, path: string): Promise<HealthCheckResult> {
  try {
    const res = await API.get(path);
    const body = res.data?.body ?? {};
    return { name, ok: true, detail: body.status ?? body.mode ?? "up" };
  } catch (error: any) {
    logger.error('admin-dashboard', `Health check failed for ${name}:`, error);
    const detail = error?.response?.data?.result_message ?? "Unavailable";
    return { name, ok: false, detail };
  }
}

export async function getSystemHealth(): Promise<HealthCheckResult[]> {
  return Promise.all([
    checkHealth("LDAP", "/api/ldap/health/"),
    checkHealth("Qdrant", "/api/qdrant/health/"),
    checkHealth("Reranker", "/api/reranker/health/"),
  ]);
}

export interface QueueStats {
  activeTasks: number;
  reservedTasks: number;
  scheduledTasks: number;
  workers: string[];
}

export async function getQueueStats(): Promise<QueueStats> {
  try {
    const res = await API.get("/api/chats/queue/stats/");
    const body = res.data?.body ?? {};
    return {
      activeTasks: body.active_tasks ?? 0,
      reservedTasks: body.reserved_tasks ?? 0,
      scheduledTasks: body.scheduled_tasks ?? 0,
      workers: Array.isArray(body.workers) ? body.workers : [],
    };
  } catch (error) {
    logger.error('admin-dashboard', "Error fetching queue stats:", error);
    return { activeTasks: 0, reservedTasks: 0, scheduledTasks: 0, workers: [] };
  }
}

export interface FeedbackSummary {
  total: number;
  positive: number;
  negative: number;
}

export async function getFeedbackSummary(): Promise<FeedbackSummary> {
  try {
    const res = await API.get("/api/chats/feedback/list/");
    const items: any[] = res.data?.body?.results ?? [];
    const negative = items.filter((item) => item.feedback_type === "negative").length;
    return { total: items.length, positive: items.length - negative, negative };
  } catch (error) {
    logger.error('admin-dashboard', "Error fetching feedback summary:", error);
    return { total: 0, positive: 0, negative: 0 };
  }
}

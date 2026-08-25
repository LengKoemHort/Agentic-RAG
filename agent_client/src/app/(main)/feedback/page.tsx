"use client";

import React, { useState, useEffect } from "react";
import { MessageSquare, Download, X, Trash2 } from "lucide-react";
import { useUser } from "@/context/UserContext";
import { hasAdminPrivilege } from "@/services/users/user-helper";
import API from "@/lib/axios";
import { logger } from "@/lib/logger";

interface FeedbackItem {
  message_id: string;
  question: string;
  answer: string;
  feedback_type: string;
  feedback: string;
  timestamp: string;
  user_name?: string;
  user_email?: string;
}

function escapeCsvValue(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return /[",\n\r]/.test(value) ? `"${escaped}"` : escaped;
}

export default function FeedbackLogsPage() {
  const [feedbackList, setFeedbackList] = useState<FeedbackItem[]>([]);
  const [selectedFeedback, setSelectedFeedback] = useState<FeedbackItem | null>(null);
  const [filter, setFilter] = useState<"all" | "negative">("all");
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const { user, loading } = useUser();

  const canAccess = hasAdminPrivilege(user);

  useEffect(() => {
    if (loading) return;
    if (!canAccess) {
      return;
    }
    loadFeedback();
  }, [canAccess, loading]);

  if (loading) return null;
  if (!canAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <h1 className="text-6xl font-bold text-gray-900 mb-4">404</h1>
          <p className="text-xl text-gray-600 mb-2">That&apos;s an error.</p>
          <p className="text-gray-500">
            You don&apos;t have the permission to access that web page.
          </p>
        </div>
      </div>
    );
  }

  const loadFeedback = async () => {
    setLoadingFeedback(true);
    try {
      const res = await API.get("/api/chats/feedback/list/");
      const apiItems = res.data?.body?.results ?? [];
      const items: FeedbackItem[] = apiItems.map((item: any) => ({
        message_id: item.message_id,
        question: item.question,
        answer: item.answer,
        feedback_type: item.feedback_type,
        feedback: item.feedback_text,
        timestamp: item.timestamp,
        user_name: item.user_name,
        user_email: item.user_email,
      }));
      setFeedbackList(items.reverse());
    } catch (e) {
      logger.error('feedback', "Error fetching feedback from API:", e);
    }
    setLoadingFeedback(false);
  };

  const exportFeedback = () => {
    const headers = ["Date", "User", "Email", "Question", "Answer", "Type", "Feedback"];
    const rows = feedbackList.map((item) => [
      new Date(item.timestamp).toLocaleString(),
      item.user_name || "Unknown",
      item.user_email || "Unknown",
      item.question,
      item.answer,
      item.feedback_type,
      item.feedback,
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => escapeCsvValue(String(cell ?? ""))).join(","))
      .join("\r\n");
    // Leading BOM so Excel opens the UTF-8 CSV correctly (Khmer/accented names, etc.)
    const blob = new Blob([String.fromCharCode(0xfeff) + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `feedback_logs_${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const clearAllFeedback = async () => {
    if (!window.confirm("Are you sure you want to delete all feedback? This action cannot be undone.")) {
      return;
    }
    setLoadingFeedback(true);
    try {
      await API.post("/api/chats/feedback/clear/");
      setFeedbackList([]);
    } catch (e) {
      logger.error('feedback', "Error clearing feedback:", e);
    }
    setLoadingFeedback(false);
  };

  const filteredList = filter === "all" 
    ? feedbackList 
    : feedbackList.filter(f => f.feedback_type === "negative");

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">User Feedback Logs</h1>
            <p className="text-sm text-gray-600 mt-1">
              Total feedback: {feedbackList.length}
            </p>
          </div>
          <div className="flex gap-3">
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as "all" | "negative")}
              className="px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="all">All Feedback</option>
              <option value="negative">Negative Only</option>
            </select>
            <button
              onClick={exportFeedback}
              disabled={feedbackList.length === 0}
              className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <button
              onClick={clearAllFeedback}
              disabled={feedbackList.length === 0}
              className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              Clear All
            </button>
          </div>
        </div>

        {filteredList.length === 0 ? (
          <div className="bg-white rounded-xl p-12 text-center">
            <MessageSquare className="w-12 h-12 text-gray-300 mx-auto mb-4" />
            <p className="text-gray-500">No feedback yet</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Date
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      User
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Question
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Feedback
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Type
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-semibold text-gray-600 uppercase tracking-wider">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {filteredList.map((item, index) => (
                    <tr key={index} className="hover:bg-gray-50">
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600">
                        {new Date(item.timestamp).toLocaleString()}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        <div className="font-medium">{item.user_name || "Unknown"}</div>
                        {item.user_email && item.user_email !== "Unknown" && (
                          <div className="text-xs text-gray-500">{item.user_email}</div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-900 max-w-xs truncate">
                        {item.question}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600 max-w-md">
                        <p className="truncate">{item.feedback}</p>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`px-2 py-1 text-xs font-medium rounded-full ${
                          item.feedback_type === "negative" 
                            ? "bg-red-100 text-red-700" 
                            : "bg-green-100 text-green-700"
                        }`}>
                          {item.feedback_type}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <button
                          onClick={() => setSelectedFeedback(item)}
                          className="text-primary hover:text-primary/80 text-sm font-medium"
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {selectedFeedback && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b">
              <h2 className="text-lg font-semibold text-gray-900">Feedback Details</h2>
              <button
                onClick={() => setSelectedFeedback(null)}
                className="p-2 hover:bg-gray-100 rounded-lg"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-500 uppercase">Date</label>
                <p className="text-sm text-gray-900">{new Date(selectedFeedback.timestamp).toLocaleString()}</p>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 uppercase">User</label>
                <p className="text-sm text-gray-900">{selectedFeedback.user_name || "Unknown"}</p>
                {selectedFeedback.user_email && selectedFeedback.user_email !== "Unknown" && (
                  <p className="text-xs text-gray-500">{selectedFeedback.user_email}</p>
                )}
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 uppercase">Question</label>
                <p className="text-sm text-gray-900 bg-gray-50 p-3 rounded-lg mt-1">
                  {selectedFeedback.question}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 uppercase">Answer</label>
                <p className="text-sm text-gray-900 bg-gray-50 p-3 rounded-lg mt-1 whitespace-pre-wrap">
                  {selectedFeedback.answer}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 uppercase">Feedback</label>
                <p className="text-sm text-gray-900 bg-red-50 p-3 rounded-lg mt-1 border border-red-100">
                  {selectedFeedback.feedback}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
